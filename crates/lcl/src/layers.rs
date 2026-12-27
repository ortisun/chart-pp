//! Layers: an author's document reads the layer a generator wrote, and corrects it by
//! identifier under `overrides` ([decision record 34]).
//!
//! The author's document names a generated layer with `generated: [{repository: <id>}]`, and
//! the compiler reads it from one fixed path of the story's folder, `generated/<id>.lcl.xml`
//! in XML, the spelling a generator writes, or `generated/<id>.lcl` in YAML, through the
//! package, as it reads a library of the author's own (decision record 43). The generated layer is a
//! complete document that compiles alone. The passes after the schema run on the composed
//! document: the generated objects first in each list, the author's after them, and each
//! override applied. A diagnostic whose place is in the generated layer is reported at the
//! `generated` item with the line of the generated file.
//!
//! ```
//! use lcl::layers::{path_of, paths_of};
//! assert_eq!(path_of("payment-platform"), "generated/payment-platform.lcl.xml");
//! assert_eq!(paths_of("payment-platform")[1], "generated/payment-platform.lcl");
//! ```
//!
//! [decision record 34]: https://github.com/ortisun/lonely-chart/blob/develop/docs/architecture/decisions/0034-an-authors-document-reads-a-generated-layer-and-overrides-it-by-id.md

use std::collections::{BTreeMap, BTreeSet};

use crate::diagnostic::{Diagnostic, Severity};
use crate::resolution::{Package, Text};
use crate::span::{LineIndex, Span};
use crate::syntax::{
    Entry, Key, MAX_FILE_BYTES, Node, NodeKind, Syntax, SyntaxTree, parse, parse_as,
};

/// The folder of a story that holds its generated layers, written only by a generator.
pub const FOLDER: &str = "generated";

/// The keys a generated layer must not hold: it is written by a generator, reads no layer and
/// imports no library, so layers never chain.
const NOT_IN_A_LAYER: &[&str] = &["generated", "overrides", "imports"];

/// The lists of a document that a generated layer adds to, by their path from the root.
const LISTS: &[&[&str]] = &[
    &["repositories"],
    &["evidence"],
    &["components"],
    &["model", "entities"],
    &["model", "relations"],
    &["model", "signals"],
    &["views"],
    &["stories"],
];

/// The path of the generated layer of a repository, from the story's folder, in XML, the
/// spelling a generator writes it in.
#[must_use]
pub fn path_of(repository: &str) -> String {
    format!("{FOLDER}/{repository}{}", Syntax::Xml.extension())
}

/// The paths the generated layer of a repository may have in a story's folder, one a
/// spelling, the primary one first. A folder that holds both is refused, `LCL-R049`.
///
/// ```
/// assert_eq!(
///     lcl::layers::paths_of("shop"),
///     ["generated/shop.lcl.xml", "generated/shop.lcl"]
/// );
/// ```
#[must_use]
pub fn paths_of(repository: &str) -> [String; 2] {
    Syntax::ALL.map(|syntax| format!("{FOLDER}/{repository}{}", syntax.extension()))
}

/// True when `path` is the file of a generated layer: a document, `.lcl.xml` or `.lcl`, in a
/// folder named `generated`. A command checks it as a document and writes no plan for it,
/// since it is played through the author's document that reads it.
///
/// ```
/// use lcl::layers::is_layer;
/// assert!(is_layer("stories/payments/generated/payment-platform.lcl.xml"));
/// assert!(is_layer("stories/payments/generated/payment-platform.lcl"));
/// assert!(!is_layer("stories/payments/document.lcl.xml"));
/// ```
#[must_use]
pub fn is_layer(path: &str) -> bool {
    let mut parts = path.rsplit(['/', '\\']);
    parts
        .next()
        .is_some_and(|file| Syntax::of_path(std::path::Path::new(file)).is_some())
        && parts.next() == Some(FOLDER)
}

/// A generated layer, read and checked.
#[derive(Clone, Debug)]
pub(crate) struct Layer {
    /// The path of its file in the story's folder, in the spelling the folder holds.
    path: String,
    /// Its text.
    source: String,
    /// Where the author's document names it: the value of `repository`.
    at: Span,
}

/// Read every generated layer the document names from `package`. A layer the folder does not
/// hold is `LCL-R047`, one that cannot be read or was not given `LCL-R048`, and one with a
/// problem, a key a layer must not hold, or no repository of the name, `LCL-R049`; each at
/// the name of the repository.
pub(crate) fn read(
    tree: &SyntaxTree,
    package: Option<&dyn Package>,
) -> (Vec<Layer>, Vec<Diagnostic>) {
    let mut layers = Vec::new();
    let mut diagnostics = Vec::new();
    let mut named = BTreeSet::new();
    for item in tree
        .root
        .get("generated")
        .and_then(Node::items)
        .unwrap_or_default()
    {
        let Some(written) = item.get("repository") else {
            continue;
        };
        let Some(repository) = written.scalar().map(|scalar| scalar.value.clone()) else {
            continue;
        };
        let at = written.span;
        if !named.insert(repository.clone()) {
            diagnostics.push(Diagnostic::error(
                "LCL-R002",
                at,
                format!(
                    "The generated layer of `{repository}` is already named. Name each layer once."
                ),
            ));
            continue;
        }
        let path = match crate::library::held(package, &paths_of(&repository)) {
            crate::library::Held::One(path) => path,
            crate::library::Held::None => path_of(&repository),
            crate::library::Held::Both(xml, yaml) => {
                diagnostics.push(Diagnostic::error(
                    "LCL-R049",
                    at,
                    format!("The story's folder holds the generated layer of `{repository}` twice, as `{xml}` and as `{yaml}`. Keep the one the last discovery wrote, and remove the other."),
                ));
                continue;
            }
        };
        let not_read = |why: &str| {
            Diagnostic::error(
                "LCL-R048",
                at,
                format!("The generated layer `{path}` was not read: {why}"),
            )
        };
        let source = match package {
            None => {
                diagnostics.push(not_read("this compiler was given the document without its folder. `lonely-chart validate` reads it."));
                continue;
            }
            Some(package) if !package.contains(&path) => {
                diagnostics.push(Diagnostic::error(
                    "LCL-R047",
                    at,
                    format!("The story's folder holds no `{path}`, the generated layer of `{repository}`. Write it with `lonely-chart discover <repository> --id {repository} --out {path}`, or remove this item."),
                ));
                continue;
            }
            Some(package) => match package.text(&path, MAX_FILE_BYTES) {
                Text::Read(source) => source,
                Text::Refused(why) => {
                    diagnostics.push(not_read(&format!("it cannot be read: {why}.")));
                    continue;
                }
                Text::NotGiven => {
                    diagnostics.push(not_read("this compiler was given its path and not its text. `lonely-chart validate` reads it."));
                    continue;
                }
            },
        };
        if let Some(problem) = problem_of(&repository, &source, crate::library::spelling_of(&path))
        {
            diagnostics.push(Diagnostic::error(
                "LCL-R049",
                at,
                format!(
                    "The generated layer `{path}` {problem} Run `lonely-chart validate {path}`."
                ),
            ));
            continue;
        }
        layers.push(Layer { path, source, at });
    }
    (layers, diagnostics)
}

/// What is wrong with a generated layer, in words that follow its path, or None.
fn problem_of(repository: &str, source: &str, syntax: Syntax) -> Option<String> {
    let tree = parse_as(source, syntax);
    if let Some(error) = tree
        .diagnostics
        .iter()
        .find(|diagnostic| diagnostic.severity == Severity::Error)
    {
        let line = LineIndex::new(source)
            .position(source, error.span.start)
            .line;
        return Some(format!(
            "has a problem at line {line}, {}: {}",
            error.code, error.message
        ));
    }
    let root = &tree.root;
    if let Some(key) = NOT_IN_A_LAYER.iter().find(|key| root.get(key).is_some()) {
        return Some(format!(
            "holds `{key}`, which a generated layer does not hold: it is written by a generator, reads no layer and imports no library."
        ));
    }
    if let Some(error) = crate::run_tree(&tree, None)
        .diagnostics
        .into_iter()
        .find(|diagnostic| diagnostic.severity == Severity::Error)
    {
        let line = LineIndex::new(source)
            .position(source, error.span.start)
            .line;
        return Some(format!(
            "has a problem at line {line}, {}: {}",
            error.code, error.message
        ));
    }
    let declares = root
        .get("repositories")
        .and_then(Node::items)
        .unwrap_or_default()
        .iter()
        .any(|item| {
            item.get("id")
                .and_then(Node::scalar)
                .is_some_and(|id| id.value == repository)
        });
    (!declares).then(|| {
        format!("declares no repository `{repository}`, so it is not the layer of `{repository}`.")
    })
}

/// Where a generated layer sits in the text of the composed document.
#[derive(Clone, Debug)]
struct Placed {
    start: usize,
    end: usize,
    at: Span,
    path: String,
    source: String,
    lines: LineIndex,
}

/// The document composed of the author's and its generated layers.
#[derive(Clone, Debug)]
pub(crate) struct Composed {
    /// The composed tree: its source is the author's text, then each layer's after a line
    /// break, and the spans of a layer's nodes point into its part.
    pub tree: SyntaxTree,
    /// The offset where the first layer starts, or the length of the text with no layer:
    /// a node at or after it comes from a generated layer.
    pub generated_from: usize,
    placed: Vec<Placed>,
}

impl Composed {
    /// Move each diagnostic, and each related span, whose place is in a generated layer to the
    /// item that names the layer, saying the line of the generated file; a fix there is
    /// dropped, since it would edit the generated file.
    pub fn place(&self, diagnostics: &mut [Diagnostic]) {
        let moved = |span: Span, message: &str| -> Option<(Span, String)> {
            let layer = self
                .placed
                .iter()
                .find(|layer| span.start >= layer.start && span.start <= layer.end)?;
            let line = layer
                .lines
                .position(&layer.source, span.start - layer.start)
                .line;
            Some((
                layer.at,
                format!("In `{}`, line {line}: {message}", layer.path),
            ))
        };
        for diagnostic in diagnostics {
            if let Some((at, message)) = moved(diagnostic.span, &diagnostic.message) {
                diagnostic.span = at;
                diagnostic.message = message;
                diagnostic.fix = None;
            }
            for related in &mut diagnostic.related {
                if let Some((at, message)) = moved(related.span, &related.message) {
                    related.span = at;
                    related.message = message;
                }
            }
        }
    }
}

/// Compose the author's document with its generated layers and apply its overrides: an
/// override that names no generated object is `LCL-R050`, one that names an object of the
/// author's own `LCL-R051`, and the same object overridden twice `LCL-R002`.
pub(crate) fn compose(tree: &SyntaxTree, layers: &[Layer]) -> (Composed, Vec<Diagnostic>) {
    let mut source = tree.source.clone();
    let mut root = tree.root.clone();
    let mut placed = Vec::new();
    let generated_from = if layers.is_empty() {
        source.len()
    } else {
        source.len() + 1
    };
    let mut generated: Vec<Vec<Node>> = vec![Vec::new(); LISTS.len()];
    for layer in layers {
        source.push('\n');
        let start = source.len();
        source.push_str(&layer.source);
        let mut layer_root = parse(&layer.source).root;
        shift(&mut layer_root, start);
        for (at, path) in LISTS.iter().enumerate() {
            generated[at].extend(items_at(&layer_root, path).iter().cloned());
        }
        placed.push(Placed {
            start,
            end: source.len(),
            at: layer.at,
            path: layer.path.clone(),
            lines: LineIndex::new(&layer.source),
            source: layer.source.clone(),
        });
    }
    let end = Span::empty(tree.source.len());
    let mut counts = Vec::with_capacity(LISTS.len());
    for (path, mut items) in LISTS.iter().zip(generated) {
        counts.push(items.len());
        if items.is_empty() {
            continue;
        }
        let list = list_mut(&mut root, path, end);
        // The author's stories come first, so a player plays the author's story; in every
        // other list the generated objects come first, so a duplicate is reported at the
        // author's.
        if *path == ["stories"] {
            list.append(&mut items);
        } else {
            items.append(list);
            *list = items;
        }
    }
    if let NodeKind::Mapping { entries, .. } = &mut root.kind {
        entries.retain(|entry| entry.key.name != "generated" && entry.key.name != "overrides");
    }
    let mut overriding = Overriding {
        author: &tree.root,
        root: &mut root,
        counts: &counts,
        diagnostics: Vec::new(),
        seen: BTreeSet::new(),
        hidden: Vec::new(),
        relabeled: Vec::new(),
        restyled: Vec::new(),
        merged: Vec::new(),
    };
    if let Some(overrides) = tree.root.get("overrides") {
        overriding.apply(overrides);
    }
    let Overriding {
        diagnostics,
        hidden,
        relabeled,
        restyled,
        merged,
        ..
    } = overriding;
    merge(&mut root, &counts, &merged);
    relabel(&mut root, &counts, &relabeled);
    restyle(&mut root, &restyled);
    hide(&mut root, &counts, &hidden);
    let composed = SyntaxTree {
        syntax: tree.syntax,
        source,
        tokens: Vec::new(),
        root,
        diagnostics: tree.diagnostics.clone(),
    };
    (
        Composed {
            tree: composed,
            generated_from,
            placed,
        },
        diagnostics,
    )
}

/// Add `by` to every span of a node, so a layer's nodes point into its part of the text.
fn shift(node: &mut Node, by: usize) {
    node.span = Span::new(node.span.start + by, node.span.end + by);
    match &mut node.kind {
        NodeKind::Mapping { entries, .. } => {
            for entry in entries {
                entry.key.span = Span::new(entry.key.span.start + by, entry.key.span.end + by);
                entry.trailing_comment = entry
                    .trailing_comment
                    .map(|span| Span::new(span.start + by, span.end + by));
                shift(&mut entry.value, by);
            }
        }
        NodeKind::Sequence { items, .. } => {
            for item in items {
                shift(item, by);
            }
        }
        NodeKind::Scalar(_) | NodeKind::Empty => {}
    }
}

/// The items of the list at `path`, or none.
fn items_at<'a>(root: &'a Node, path: &[&str]) -> &'a [Node] {
    let mut node = root;
    for key in path {
        let Some(next) = node.get(key) else {
            return &[];
        };
        node = next;
    }
    node.items().unwrap_or_default()
}

/// The items of the list at `path`, made, with the mappings above it, when the document has
/// none there.
fn list_mut<'a>(root: &'a mut Node, path: &[&str], end: Span) -> &'a mut Vec<Node> {
    let mut node = root;
    for (depth, key) in path.iter().enumerate() {
        let last = depth + 1 == path.len();
        if !matches!(node.kind, NodeKind::Mapping { .. }) {
            node.kind = NodeKind::Mapping {
                flow: false,
                entries: Vec::new(),
            };
        }
        let NodeKind::Mapping { entries, .. } = &mut node.kind else {
            unreachable!("made a mapping above");
        };
        let at = if let Some(at) = entries.iter().position(|entry| entry.key.name == *key) {
            at
        } else {
            entries.push(Entry {
                key: Key {
                    name: (*key).to_owned(),
                    span: end,
                },
                value: Node {
                    span: end,
                    kind: NodeKind::Empty,
                },
                trailing_comment: None,
            });
            entries.len() - 1
        };
        node = &mut entries[at].value;
        if last && !matches!(node.kind, NodeKind::Sequence { .. }) {
            node.kind = NodeKind::Sequence {
                flow: false,
                items: Vec::new(),
            };
        }
    }
    let NodeKind::Sequence { items, .. } = &mut node.kind else {
        unreachable!("made a sequence above");
    };
    items
}

/// The text of the scalar at `key`, if any.
fn text<'a>(node: &'a Node, key: &str) -> Option<&'a str> {
    node.get(key)?.scalar().map(|scalar| scalar.value.as_str())
}

/// A text an override gives an appearance of a generated view.
struct Relabeled {
    view: String,
    key: &'static str,
    name: String,
    text: Entry,
}

/// An appearance an override hides: the view, and the entity or relation it shows.
struct Hidden {
    view: String,
    entity: Option<String>,
    relation: Option<String>,
}

/// A generated entity drawn with another basic shape in every canvas.
struct Restyled {
    entity: String,
    shape: Entry,
}

/// One generated entity whose boxes join the boxes of another generated entity.
struct Merged {
    source: String,
    target: String,
    span: Span,
}

/// How the names of appearances change in one view after boxes are merged.
struct ViewTargets {
    view: String,
    redirected: BTreeMap<String, String>,
    removed: BTreeSet<String>,
}

/// The overrides of the author's document, applied to the composed root.
struct Overriding<'a> {
    author: &'a Node,
    root: &'a mut Node,
    counts: &'a [usize],
    diagnostics: Vec<Diagnostic>,
    seen: BTreeSet<String>,
    hidden: Vec<Hidden>,
    relabeled: Vec<Relabeled>,
    restyled: Vec<Restyled>,
    merged: Vec<Merged>,
}

impl Overriding<'_> {
    fn apply(&mut self, overrides: &Node) {
        let model = overrides.get("model");
        for (path, noun, keys) in [
            (&["evidence"][..], "record", &["note"][..]),
            (
                &["model", "entities"][..],
                "entity",
                &["title", "description"][..],
            ),
            (&["model", "relations"][..], "relation", &["label"][..]),
        ] {
            let items = match path {
                ["evidence"] => overrides.get("evidence"),
                [_, last] => model.and_then(|model| model.get(last)),
                _ => None,
            };
            for item in items.and_then(Node::items).unwrap_or_default() {
                let Some(target) = self.target(item, path, noun) else {
                    continue;
                };
                for key in keys {
                    if let Some(entry) = item
                        .entries()
                        .unwrap_or_default()
                        .iter()
                        .find(|entry| entry.key.name == *key)
                    {
                        set(target, entry);
                    }
                }
                if path == ["model", "entities"] {
                    self.entity_drawing(item);
                }
            }
        }
        self.reject_merge_cycles();
        for view in overrides
            .get("views")
            .and_then(Node::items)
            .unwrap_or_default()
        {
            self.view(view);
        }
    }

    /// Keep drawing corrections apart from the generated entity, whose schema has neither
    /// key. One changes every canvas and the other joins boxes without deleting
    /// the facts discovery found.
    fn entity_drawing(&mut self, item: &Node) {
        let Some(source) = text(item, "id").map(str::to_owned) else {
            return;
        };
        if let Some(shape) = item
            .entries()
            .unwrap_or_default()
            .iter()
            .find(|entry| entry.key.name == "shape")
        {
            self.restyled.push(Restyled {
                entity: source.clone(),
                shape: shape.clone(),
            });
        }
        let Some(written) = item.get("merge-into") else {
            return;
        };
        let Some(target) = written.scalar().map(|scalar| scalar.value.clone()) else {
            return;
        };
        if target == source {
            self.diagnostics.push(Diagnostic::error(
                "LCL-R050",
                written.span,
                format!("The entity `{source}` cannot merge into itself."),
            ));
            return;
        }
        let entities_at = LISTS
            .iter()
            .position(|path| *path == ["model", "entities"])
            .unwrap_or_default();
        let generated = &items_at(self.root, &["model", "entities"])[..self.counts[entities_at]];
        if !generated
            .iter()
            .any(|entity| text(entity, "id") == Some(target.as_str()))
        {
            self.diagnostics.push(Diagnostic::error(
                "LCL-R050",
                written.span,
                format!("No generated layer has the merge target entity `{target}`."),
            ));
            return;
        }
        self.merged.push(Merged {
            source,
            target,
            span: written.span,
        });
    }

    fn reject_merge_cycles(&mut self) {
        let mut invalid = BTreeSet::new();
        for change in &self.merged {
            let mut at = change.source.as_str();
            let mut path = BTreeSet::new();
            let cycled = loop {
                if !path.insert(at) {
                    break true;
                }
                let Some(next) = self
                    .merged
                    .iter()
                    .find(|candidate| candidate.source == at)
                    .map(|candidate| candidate.target.as_str())
                else {
                    break false;
                };
                at = next;
            };
            if cycled {
                invalid.extend(path.into_iter().map(str::to_owned));
                self.diagnostics.push(Diagnostic::error(
                    "LCL-R050",
                    change.span,
                    format!(
                        "Merging the entity `{}` reaches a cycle at `{at}`. Point each merged entity toward one box that is not merged.",
                        change.source
                    ),
                ));
            }
        }
        self.merged
            .retain(|change| !invalid.contains(&change.source));
    }

    /// The generated object an override names, or None with its diagnostic.
    fn target(&mut self, item: &Node, path: &[&str], noun: &str) -> Option<&mut Node> {
        let written = item.get("id")?;
        let id = written.scalar()?.value.clone();
        let at = LISTS.iter().position(|list| *list == path)?;
        let count = self.counts[at];
        if !self.seen.insert(format!("{noun}:{id}")) {
            self.diagnostics.push(Diagnostic::error(
                "LCL-R002",
                written.span,
                format!(
                    "The {noun} `{id}` is already overridden. Write its changes in one override."
                ),
            ));
            return None;
        }
        let list = list_mut(self.root, path, Span::empty(0));
        let found = list[..count]
            .iter()
            .position(|node| text(node, "id") == Some(id.as_str()));
        if found.is_none() {
            self.diagnostics
                .push(self.names_nothing(written.span, path, noun, &id));
        }
        found.map(|found| &mut list_mut(self.root, path, Span::empty(0))[found])
    }

    /// `LCL-R051` when the author's document writes the object itself, otherwise `LCL-R050`.
    fn names_nothing(&self, span: Span, path: &[&str], noun: &str, id: &str) -> Diagnostic {
        let own = items_at(self.author, path)
            .iter()
            .any(|node| text(node, "id") == Some(id));
        if own {
            Diagnostic::error(
                "LCL-R051",
                span,
                format!(
                    "The {noun} `{id}` is written in this document, not in a generated layer. Change it where it is written, and remove this override."
                ),
            )
        } else {
            Diagnostic::error(
                "LCL-R050",
                span,
                format!(
                    "No generated layer has the {noun} `{id}`. Check the identifier in the generated layer, or remove this override."
                ),
            )
        }
    }

    /// The overrides of the appearances of a generated view.
    fn view(&mut self, view: &Node) {
        let Some(written) = view.get("id") else {
            return;
        };
        let Some(id) = written.scalar().map(|scalar| scalar.value.clone()) else {
            return;
        };
        let at = LISTS
            .iter()
            .position(|list| *list == ["views"])
            .unwrap_or_default();
        let count = self.counts[at];
        let shown: Option<Vec<(Option<String>, Option<String>)>> = items_at(self.root, &["views"])
            [..count]
            .iter()
            .find(|node| text(node, "id") == Some(id.as_str()))
            .map(|found| {
                found
                    .get("appearances")
                    .and_then(Node::items)
                    .unwrap_or_default()
                    .iter()
                    .map(|appearance| {
                        (
                            text(appearance, "entity").map(str::to_owned),
                            text(appearance, "relation").map(str::to_owned),
                        )
                    })
                    .collect()
            });
        let Some(shown) = shown else {
            self.diagnostics
                .push(self.names_nothing(written.span, &["views"], "view", &id));
            return;
        };
        for appearance in view
            .get("appearances")
            .and_then(Node::items)
            .unwrap_or_default()
        {
            let entity = text(appearance, "entity").map(str::to_owned);
            let relation = text(appearance, "relation").map(str::to_owned);
            let (noun, name) = match (&entity, &relation) {
                (Some(name), None) => ("entity", name.clone()),
                (None, Some(name)) => ("relation", name.clone()),
                _ => {
                    self.diagnostics.push(Diagnostic::error(
                        "LCL-R050",
                        appearance.span,
                        "An override of an appearance names one `entity` or one `relation` that the generated view shows.",
                    ));
                    continue;
                }
            };
            let span = appearance
                .get(noun)
                .map_or(appearance.span, |node| node.span);
            if !self.seen.insert(format!("appearance:{id}:{noun}:{name}")) {
                self.diagnostics.push(Diagnostic::error(
                    "LCL-R002",
                    span,
                    format!("The appearance of the {noun} `{name}` in the view `{id}` is already overridden. Write its changes in one override."),
                ));
                continue;
            }
            if !shown.iter().any(|(shows_entity, shows_relation)| {
                (shows_entity, shows_relation) == (&entity, &relation)
            }) {
                self.diagnostics.push(Diagnostic::error(
                    "LCL-R050",
                    span,
                    format!("The generated view `{id}` shows no {noun} `{name}`. Check the identifier, or remove this override."),
                ));
                continue;
            }
            if let Some(entry) = appearance
                .entries()
                .unwrap_or_default()
                .iter()
                .find(|entry| entry.key.name == "text")
            {
                self.relabeled.push(Relabeled {
                    view: id.clone(),
                    key: if entity.is_some() {
                        "entity"
                    } else {
                        "relation"
                    },
                    name: name.clone(),
                    text: entry.clone(),
                });
            }
            if text(appearance, "hidden") == Some("true") {
                self.hidden.push(Hidden {
                    view: id.clone(),
                    entity,
                    relation,
                });
            }
        }
    }
}

/// Give `target` the value of `entry`, replacing its own or adding it.
fn set(target: &mut Node, entry: &Entry) {
    let NodeKind::Mapping { entries, .. } = &mut target.kind else {
        return;
    };
    match entries
        .iter_mut()
        .find(|own| own.key.name == entry.key.name)
    {
        Some(own) => own.value = entry.value.clone(),
        None => entries.push(entry.clone()),
    }
}

/// Join generated boxes while keeping every discovered object and record. The receiving
/// entity cites the union of their evidence; relations and generated actions use the
/// receiving identifier, and a relation that becomes internal is no longer drawn.
fn merge(root: &mut Node, counts: &[usize], merged: &[Merged]) {
    if merged.is_empty() {
        return;
    }
    let redirects: BTreeMap<&str, &str> = merged
        .iter()
        .map(|change| {
            (
                change.source.as_str(),
                final_target(change.target.as_str(), merged),
            )
        })
        .collect();
    let distances: BTreeMap<&str, usize> = merged
        .iter()
        .map(|change| {
            (
                change.source.as_str(),
                merge_distance(&change.source, merged),
            )
        })
        .collect();
    merge_evidence(root, counts, &redirects);
    let internal = redirect_relations(root, counts, &redirects);
    let views = merge_appearances(root, &redirects, &distances, &internal);
    merge_story_actions(root, &views);
}

/// Cite the source box's records on the receiving box, once each.
fn merge_evidence(root: &mut Node, counts: &[usize], redirects: &BTreeMap<&str, &str>) {
    let entities_at = LISTS
        .iter()
        .position(|path| *path == ["model", "entities"])
        .unwrap_or_default();
    let entities = list_mut(root, &["model", "entities"], Span::empty(0));
    for (source, target) in redirects {
        let Some(source_at) = entities[..counts[entities_at]]
            .iter()
            .position(|entity| text(entity, "id") == Some(source))
        else {
            continue;
        };
        let Some(target_at) = entities[..counts[entities_at]]
            .iter()
            .position(|entity| text(entity, "id") == Some(target))
        else {
            continue;
        };
        let source_evidence = entities[source_at]
            .get("evidence")
            .and_then(Node::items)
            .unwrap_or_default()
            .to_vec();
        let Some(target_evidence) = sequence_mut(&mut entities[target_at], "evidence") else {
            if let Some(entry) = entities[source_at]
                .entries()
                .unwrap_or_default()
                .iter()
                .find(|entry| entry.key.name == "evidence")
                .cloned()
            {
                set(&mut entities[target_at], &entry);
            }
            continue;
        };
        for record in source_evidence {
            let repeated = record.scalar().is_some_and(|record| {
                target_evidence
                    .iter()
                    .any(|own| own.scalar().is_some_and(|own| own.value == record.value))
            });
            if !repeated {
                target_evidence.push(record);
            }
        }
    }
}

/// Redirect the ends of generated relations and return those that now stay inside one box.
fn redirect_relations(
    root: &mut Node,
    counts: &[usize],
    redirects: &BTreeMap<&str, &str>,
) -> BTreeSet<String> {
    let relations_at = LISTS
        .iter()
        .position(|path| *path == ["model", "relations"])
        .unwrap_or_default();
    let relations = list_mut(root, &["model", "relations"], Span::empty(0));
    let mut internal = BTreeSet::new();
    for relation in &mut relations[..counts[relations_at]] {
        for key in ["from", "to"] {
            replace_redirect(relation, key, redirects);
        }
        if text(relation, "from") == text(relation, "to")
            && let Some(id) = text(relation, "id")
        {
            internal.insert(id.to_owned());
        }
    }
    internal
}

/// Keep the receiving appearance when a view draws both boxes; otherwise give its source
/// appearance the receiving identifier. An internal relation has no line to draw.
fn merge_appearances(
    root: &mut Node,
    redirects: &BTreeMap<&str, &str>,
    distances: &BTreeMap<&str, usize>,
    internal: &BTreeSet<String>,
) -> Vec<ViewTargets> {
    let receivers: BTreeSet<&str> = redirects.values().copied().collect();
    let mut changes = Vec::new();
    let views = list_mut(root, &["views"], Span::empty(0));
    for view in views {
        let Some(view_id) = text(view, "id").map(str::to_owned) else {
            continue;
        };
        let Some(appearances) = sequence_mut(view, "appearances") else {
            continue;
        };
        let winners = merge_winners(appearances, redirects, distances, &receivers);
        let winner_names: BTreeMap<String, String> = winners
            .iter()
            .map(|(target, (_, index))| {
                let appearance = &appearances[*index];
                let name = text(appearance, "id").unwrap_or(target).to_owned();
                (target.clone(), name)
            })
            .collect();
        let mut redirected = BTreeMap::new();
        let mut removed = BTreeSet::new();
        let mut kept = Vec::with_capacity(appearances.len());
        for (index, mut appearance) in std::mem::take(appearances).into_iter().enumerate() {
            let old_name = appearance_name(&appearance).map(str::to_owned);
            if text(&appearance, "relation").is_some_and(|id| internal.contains(id)) {
                removed.extend(old_name);
                continue;
            }
            if let Some(source) = text(&appearance, "entity").map(str::to_owned)
                && let Some(target) = redirects.get(source.as_str())
            {
                let winner = winners.get(*target).map(|(_, winner)| *winner);
                let new_name = winner_names.get(*target).cloned();
                if let (Some(old), Some(new)) = (old_name, new_name)
                    && old != new
                {
                    redirected.insert(old, new);
                }
                if winner != Some(index) {
                    continue;
                }
                replace_redirect(&mut appearance, "entity", redirects);
            }
            kept.push(appearance);
        }
        *appearances = kept;
        changes.push(ViewTargets {
            view: view_id,
            redirected,
            removed,
        });
    }
    changes
}

/// Choose the appearance nearest the final receiver in each group. The final receiver wins
/// when it is shown; otherwise the last intermediate box supplies its place and words.
fn merge_winners(
    appearances: &[Node],
    redirects: &BTreeMap<&str, &str>,
    distances: &BTreeMap<&str, usize>,
    receivers: &BTreeSet<&str>,
) -> BTreeMap<String, (usize, usize)> {
    let mut winners = BTreeMap::new();
    for (index, appearance) in appearances.iter().enumerate() {
        let Some(entity) = text(appearance, "entity") else {
            continue;
        };
        let (target, distance) = if let Some(target) = redirects.get(entity) {
            (
                *target,
                distances.get(entity).copied().unwrap_or(usize::MAX),
            )
        } else if receivers.contains(entity) {
            (entity, 0)
        } else {
            continue;
        };
        let candidate = (distance, index);
        let winner = winners.entry(target.to_owned()).or_insert(candidate);
        if candidate < *winner {
            *winner = candidate;
        }
    }
    winners
}

fn appearance_name(appearance: &Node) -> Option<&str> {
    text(appearance, "id")
        .or_else(|| text(appearance, "entity"))
        .or_else(|| text(appearance, "relation"))
}

/// Redirect targets in both authored and generated stories, without changing a value in
/// another namespace that happens to equal a generated identifier.
fn merge_story_actions(root: &mut Node, views: &[ViewTargets]) {
    let stories = list_mut(root, &["stories"], Span::empty(0));
    for story in stories {
        for scene in sequence_mut(story, "scenes").into_iter().flatten() {
            let Some(view) = text(scene, "view") else {
                continue;
            };
            let Some(targets) = views.iter().find(|targets| targets.view == view) else {
                continue;
            };
            if let Some(actions) = sequence_mut(scene, "actions") {
                redirect_actions(actions, targets);
            }
        }
    }
}

/// Redirect only the targets of an action. Names of scenes, hooks, signals, states and
/// checkpoints are separate namespaces and may happen to equal a generated entity.
fn redirect_actions(actions: &mut Vec<Node>, targets: &ViewTargets) {
    actions.retain_mut(|action| redirect_action(action, targets));
}

fn redirect_action(action: &mut Node, targets: &ViewTargets) -> bool {
    let Some(entry) = entries_mut(action).first_mut() else {
        return true;
    };
    let name = entry.key.name.clone();
    let short = crate::schema::definition::action_schema(&name).and_then(|schema| schema.short);
    if short == Some("target") && !matches!(entry.value.kind, NodeKind::Mapping { .. }) {
        return redirect_targets(&mut entry.value, targets);
    }
    if short == Some("actions")
        && let NodeKind::Sequence { items, .. } = &mut entry.value.kind
    {
        redirect_actions(items, targets);
        return !items.is_empty();
    }
    let NodeKind::Mapping { entries, .. } = &mut entry.value.kind else {
        return true;
    };
    if let Some(target) = entries.iter_mut().find(|field| field.key.name == "target")
        && !redirect_targets(&mut target.value, targets)
    {
        return false;
    }
    if let Some(nested) = entries.iter_mut().find(|field| field.key.name == "actions")
        && let NodeKind::Sequence { items, .. } = &mut nested.value.kind
    {
        redirect_actions(items, targets);
        return !items.is_empty();
    }
    true
}

fn redirect_targets(targets: &mut Node, changes: &ViewTargets) -> bool {
    if let NodeKind::Sequence { items, .. } = &mut targets.kind {
        for item in items.iter_mut() {
            replace_named_scalar(item, &changes.redirected);
        }
        let mut seen = BTreeSet::new();
        items.retain(|item| {
            item.scalar().is_none_or(|value| {
                !changes.removed.contains(&value.value) && seen.insert(value.value.clone())
            })
        });
        return !items.is_empty();
    }
    if targets
        .scalar()
        .is_some_and(|value| changes.removed.contains(&value.value))
    {
        return false;
    }
    replace_named_scalar(targets, &changes.redirected);
    true
}

fn final_target<'a>(mut target: &'a str, merged: &'a [Merged]) -> &'a str {
    for _ in 0..merged.len() {
        let Some(next) = merged
            .iter()
            .find(|change| change.source == target)
            .map(|change| change.target.as_str())
        else {
            break;
        };
        target = next;
    }
    target
}

fn merge_distance(source: &str, merged: &[Merged]) -> usize {
    let mut at = source;
    for distance in 1..=merged.len() {
        let Some(next) = merged
            .iter()
            .find(|change| change.source == at)
            .map(|change| change.target.as_str())
        else {
            return distance - 1;
        };
        at = next;
    }
    merged.len()
}

fn replace_redirect(node: &mut Node, key: &str, redirects: &BTreeMap<&str, &str>) {
    if let Some(entry) = entries_mut(node)
        .iter_mut()
        .find(|entry| entry.key.name == key)
    {
        replace_scalar(&mut entry.value, redirects);
    }
}

fn replace_scalar(node: &mut Node, redirects: &BTreeMap<&str, &str>) {
    if let NodeKind::Scalar(value) = &mut node.kind
        && let Some(target) = redirects.get(value.value.as_str())
    {
        value.value = (*target).to_owned();
    }
}

fn replace_named_scalar(node: &mut Node, redirects: &BTreeMap<String, String>) {
    if let NodeKind::Scalar(value) = &mut node.kind
        && let Some(target) = redirects.get(value.value.as_str())
    {
        value.value.clone_from(target);
    }
}

/// Give every canvas appearance of an entity the shape the author chose.
fn restyle(root: &mut Node, restyled: &[Restyled]) {
    if restyled.is_empty() {
        return;
    }
    for view in list_mut(root, &["views"], Span::empty(0)) {
        if text(view, "kind") != Some("canvas") {
            continue;
        }
        for appearance in sequence_mut(view, "appearances").into_iter().flatten() {
            if let Some(change) = restyled
                .iter()
                .find(|change| text(appearance, "entity") == Some(change.entity.as_str()))
            {
                set(appearance, &change.shape);
            }
        }
    }
}

/// Give each appearance of a generated view the text its override writes.
fn relabel(root: &mut Node, counts: &[usize], relabeled: &[Relabeled]) {
    let views_at = LISTS
        .iter()
        .position(|list| *list == ["views"])
        .unwrap_or_default();
    let views = list_mut(root, &["views"], Span::empty(0));
    for change in relabeled {
        let Some(view) = views[..counts[views_at]]
            .iter_mut()
            .find(|node| text(node, "id") == Some(change.view.as_str()))
        else {
            continue;
        };
        if let Some(appearance) = sequence_mut(view, "appearances")
            .into_iter()
            .flatten()
            .find(|appearance| text(appearance, change.key) == Some(change.name.as_str()))
        {
            set(appearance, &change.text);
        }
    }
}

/// Take each hidden appearance out of its generated view, with the appearances of the
/// relations of a hidden entity, and take what it hides out of the actions of the scenes of
/// the generated stories that play in that view; an action left with nothing to act on goes.
fn hide(root: &mut Node, counts: &[usize], hidden: &[Hidden]) {
    if hidden.is_empty() {
        return;
    }
    let relations_at = LISTS
        .iter()
        .position(|list| *list == ["model", "relations"])
        .unwrap_or_default();
    let relations: Vec<(String, String, String)> = items_at(root, &["model", "relations"])
        [..counts[relations_at]]
        .iter()
        .filter_map(|relation| {
            Some((
                text(relation, "id")?.to_owned(),
                text(relation, "from")?.to_owned(),
                text(relation, "to")?.to_owned(),
            ))
        })
        .collect();
    let views: BTreeSet<&str> = hidden.iter().map(|hide| hide.view.as_str()).collect();
    for view in views {
        let mut gone: BTreeSet<String> = BTreeSet::new();
        for hide in hidden.iter().filter(|hide| hide.view == view) {
            if let Some(entity) = &hide.entity {
                gone.insert(entity.clone());
                gone.extend(
                    relations
                        .iter()
                        .filter(|(_, from, to)| from == entity || to == entity)
                        .map(|(id, ..)| id.clone()),
                );
            }
            if let Some(relation) = &hide.relation {
                gone.insert(relation.clone());
            }
        }
        let views_at = LISTS
            .iter()
            .position(|list| *list == ["views"])
            .unwrap_or_default();
        let list = list_mut(root, &["views"], Span::empty(0));
        if let Some(found) = list[..counts[views_at]]
            .iter_mut()
            .find(|node| text(node, "id") == Some(view))
            && let Some(Entry {
                value:
                    Node {
                        kind: NodeKind::Sequence { items, .. },
                        ..
                    },
                ..
            }) = entries_mut(found)
                .iter_mut()
                .find(|entry| entry.key.name == "appearances")
        {
            items.retain(|appearance| {
                !["entity", "relation"]
                    .iter()
                    .any(|key| text(appearance, key).is_some_and(|name| gone.contains(name)))
            });
        }
        let stories_at = LISTS
            .iter()
            .position(|list| *list == ["stories"])
            .unwrap_or_default();
        let stories = list_mut(root, &["stories"], Span::empty(0));
        let first = stories.len() - counts[stories_at];
        for story in &mut stories[first..] {
            for scene in sequence_mut(story, "scenes").into_iter().flatten() {
                if text(scene, "view") != Some(view) {
                    continue;
                }
                let Some(actions) = sequence_mut(scene, "actions") else {
                    continue;
                };
                for action in actions.iter_mut() {
                    for entry in entries_mut(action) {
                        if let NodeKind::Sequence { items, .. } = &mut entry.value.kind {
                            items.retain(|item| {
                                item.scalar().is_none_or(|name| !gone.contains(&name.value))
                            });
                        }
                    }
                }
                actions.retain(|action| {
                    action.entries().unwrap_or_default().iter().all(|entry| {
                        match &entry.value.kind {
                            NodeKind::Sequence { items, .. } => !items.is_empty(),
                            NodeKind::Scalar(scalar) => !gone.contains(&scalar.value),
                            _ => true,
                        }
                    })
                });
            }
        }
    }
}

/// The entries of a mapping, or none.
fn entries_mut(node: &mut Node) -> &mut [Entry] {
    match &mut node.kind {
        NodeKind::Mapping { entries, .. } => entries,
        _ => &mut [],
    }
}

/// The items of the list at `key` of a mapping, when it has one.
fn sequence_mut<'a>(node: &'a mut Node, key: &str) -> Option<&'a mut Vec<Node>> {
    match entries_mut(node)
        .iter_mut()
        .find(|entry| entry.key.name == key)
    {
        Some(Entry {
            value:
                Node {
                    kind: NodeKind::Sequence { items, .. },
                    ..
                },
            ..
        }) => Some(items),
        _ => None,
    }
}
