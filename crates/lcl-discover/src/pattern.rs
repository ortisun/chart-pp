//! Turn the drawings of design 29 into a path through the repository. Each detour
//! has an explicit return, so a viewer can skip it without skipping the evidence.
use std::collections::{BTreeMap, BTreeSet};
use std::fmt::Write as _;

use crate::facts::Facts;
use crate::flows::{Flow, FlowKind, Flows, Match, StepKind};
use crate::names::{plain, quoted};
use crate::recipes::{Drawn, Part};
use crate::sweep::Inventory;
use crate::{Options, Refusal, secrets};

pub(super) struct Presentation<'a> {
    inventory: &'a Inventory,
    facts: &'a Facts,
    flows: &'a Flows,
    views: &'a [Drawn],
    budget: usize,
    pub(super) overview: bool,
}

struct Slide {
    id: String,
    title: String,
    view: String,
    targets: Vec<String>,
    group: Option<usize>,
}

impl Slide {
    fn card(text: &mut String, id: &str, title: &str, lines: &[String]) -> Self {
        let view = format!("card-{id}");
        let _ = writeln!(
            text,
            "  - id: {view}\n    kind: canvas\n    size: [1920, 1080]\n    appearances:"
        );
        let mut targets = Vec::new();
        for (i, line) in std::iter::once(title)
            .chain(lines.iter().map(String::as_str))
            .enumerate()
        {
            let label = format!("{view}-line-{i}");
            let y = 480 + 65 * i * 2 - 65 * lines.len();
            let size = if i == 0 {
                54
            } else if line.chars().count() > 68 {
                30
            } else {
                36
            };
            let _ = writeln!(
                text,
                "      - {{id: {label}, shape: text, at: [80, {y}], size: [1760, 120], font-size: {size}, text: {}}}",
                quoted(&plain(line, 96))
            );
            targets.push(label);
        }
        Self {
            id: format!("show-{id}"),
            title: title.into(),
            view,
            targets,
            group: None,
        }
    }

    fn write(&self, text: &mut String, groups: &[String], morph: bool) {
        let _ = writeln!(
            text,
            "      - id: {}\n        title: {}",
            self.id,
            quoted(&plain(&self.title, 160))
        );
        let covers = self
            .group
            .map_or_else(|| groups.join(", "), |i| groups[i].clone());
        let _ = writeln!(text, "        covers: [{covers}]");
        if !morph {
            let _ = writeln!(text, "        view: {}", self.view);
        }
        let _ = writeln!(text, "        actions:");
        if morph {
            let _ = writeln!(
                text,
                "          - transition: {{to: {}, effect: morph, duration: 600ms}}",
                self.view
            );
        }
        if !self.targets.is_empty() {
            let _ = writeln!(text, "          - reveal: [{}]", self.targets.join(", "));
        }
        let _ = writeln!(text, "          - wait: 2s");
    }
}

impl<'a> Presentation<'a> {
    pub(super) fn new(
        options: &Options,
        inventory: &'a Inventory,
        facts: &'a Facts,
        flows: &'a Flows,
        views: &'a [Drawn],
    ) -> Result<Option<Self>, Refusal> {
        let overview = match options.form.as_deref() {
            Some("overview") => true,
            Some("walkthrough") | None => false,
            _ => {
                return Err(Refusal::Option(
                    "Give overview or walkthrough for the form.".into(),
                ));
            }
        };
        let max = if overview { 8 } else { 100 };
        let budget = options.slides.unwrap_or(if overview { 8 } else { 20 });
        if !(4..=max).contains(&budget) {
            return Err(Refusal::Option(format!(
                "Give a slide count from 4 to {max} for this form."
            )));
        }
        let explicit = options.form.is_some() || options.slides.is_some();
        match options.pattern.as_deref() {
            Some("code") if !explicit => return Ok(None),
            Some("code") => {
                return Err(Refusal::Option(
                    "Only the flows pattern takes a form or slide count.".into(),
                ));
            }
            Some("flows") | None => (),
            _ => {
                return Err(Refusal::Option(
                    "Give flows or code for the pattern.".into(),
                ));
            }
        }
        if !flows.flows.iter().any(|f| f.kind == FlowKind::Operation)
            || !views.iter().any(|v| v.id == "map")
        {
            if explicit || options.pattern.is_some() {
                return Err(Refusal::Option(
                    "No operation with a module map was found. Use the code pattern.".into(),
                ));
            }
            return Ok(None);
        }
        Ok(Some(Self {
            inventory,
            facts,
            flows,
            views,
            budget,
            overview,
        }))
    }

    fn evidence(&self, text: &mut String) -> Slide {
        let gaps: usize = self.flows.flows.iter().map(|f| f.gaps.len()).sum();
        let inferred = self
            .flows
            .flows
            .iter()
            .filter(|f| f.matched == Match::Inferred)
            .count();
        let unread: Vec<_> = self
            .inventory
            .coverage
            .kinds
            .iter()
            .filter(|k| k.files.read < k.files.total)
            .map(|k| format!("{:?} ({})", k.kind, k.files.total - k.files.read))
            .collect();
        let mut lines = vec![
            format!(
                "{} gaps in calls, {} unmatched operations, {inferred} inferred matches",
                gaps,
                self.flows.unmatched.len()
            ),
            format!(
                "{} embedded {} outside the analysis",
                self.facts.embedded.len(),
                if self.facts.embedded.len() == 1 {
                    "script"
                } else {
                    "scripts"
                }
            ),
            format!(
                "Unread files ({})",
                if unread.is_empty() {
                    "none".into()
                } else {
                    unread.join(", ")
                }
            ),
        ];
        lines
            .push("Select a module to inspect its source. Discovery does not run the code.".into());
        Slide::card(text, "evidence", "What the story rests on", &lines)
    }

    pub(super) fn write(
        &self,
        text: &mut String,
        ids: &BTreeMap<String, String>,
    ) -> Result<(), Refusal> {
        let start = text.len();
        let mut story = String::new();
        let files = self.inventory.coverage.files;
        let groups = self.groups();
        let objectives: Vec<_> = (1..=groups.len())
            .map(|n| format!("follow-group-{n}"))
            .collect();
        let form = if self.overview {
            "Overview"
        } else {
            "Walkthrough"
        };
        let title = format!("{} flows", self.inventory.repository);
        let _ = writeln!(
            story,
            "stories:\n  - id: flows\n    title: {}\n    objectives:",
            quoted(&title)
        );
        for (id, (name, _)) in objectives.iter().zip(&groups) {
            let _ = writeln!(
                story,
                "      - id: {id}\n        statement: {}",
                quoted(&format!("Follow the operations for {name}."))
            );
        }
        let _ = writeln!(story, "    scenes:");
        let mut path = vec![Slide::card(
            text,
            "opening",
            &title,
            &[
                format!("{form} at revision {}", &self.inventory.revision[..7]),
                format!("Analyzers read {} of {} files", files.read, files.total),
                groups
                    .iter()
                    .map(|(g, fs)| format!("{g} ({})", fs.len()))
                    .collect::<Vec<_>>()
                    .join(" / "),
            ],
        )];
        let extras = self.arrange(&groups, ids, text, &mut path);
        let end = self.evidence(text);
        let agenda = path
            .iter()
            .rposition(|s| s.view.starts_with("states-"))
            .unwrap_or(path.len() - 1);
        for (i, slide) in path.iter().enumerate() {
            slide.write(
                &mut story,
                &objectives,
                slide.view.starts_with("sequence-")
                    && i != agenda + 1
                    && i > 0
                    && path[i - 1].view != slide.view
                    && self.shares_entity(&path[i - 1].view, &slide.view),
            );
            if i == agenda && !extras.is_empty() {
                let return_to = path.get(i + 1).unwrap_or(&end);
                detours(text, &mut story, &objectives, &extras, &return_to.id);
            }
        }
        end.write(&mut story, &objectives, false);
        if let Some(kind) = secrets::found(&story).or_else(|| secrets::found(&text[start..])) {
            return Err(Refusal::Secret {
                place: "the presentation of the flows".into(),
                kind,
            });
        }
        text.push_str(&story);
        Ok(())
    }

    fn shares_entity(&self, from: &str, to: &str) -> bool {
        let view = |id: &str| self.views.iter().find(|v| v.id == id);
        match (view(from), view(to)) {
            (Some(a), Some(b)) => a
                .entities
                .iter()
                .any(|e| b.entities.iter().any(|other| e.id == other.id)),
            _ => false,
        }
    }

    fn arrange(
        &self,
        groups: &[(String, Vec<&Flow>)],
        ids: &BTreeMap<String, String>,
        text: &mut String,
        path: &mut Vec<Slide>,
    ) -> Vec<Vec<Slide>> {
        let mut extras = Vec::new();
        let mut reads = Vec::new();
        let mut details = Vec::new();
        let mut later = Vec::new();
        let mut shared = Vec::new();
        for view in self
            .views
            .iter()
            .filter(|v| !v.id.starts_with("decision-") && !v.id.starts_with("sequence-"))
        {
            let title = match view.id.as_str() {
                "map" => "Modules and calls".into(),
                "every-request" => "What every request shares".into(),
                id if id.starts_with("record-") => {
                    format!("The {} record", id[7..].replace('-', " "))
                }
                id => format!("Changes to {}", id[7..].replace('-', " ")),
            };
            shared.push(draw(view, &title, None, ids));
        }
        let by_id: BTreeMap<_, _> = self.views.iter().map(|v| (v.id.as_str(), v)).collect();
        for (i, (_, flows)) in groups.iter().enumerate() {
            let mut shown: Vec<&Flow> = Vec::new();
            for flow in flows {
                let name = flow.id.trim_start_matches("flow-");
                let view = |kind: &str| by_id.get(format!("{kind}-{name}").as_str()).copied();
                let sequence = view("sequence");
                let decision = view("decision");
                let label = label_of(flow);
                if sequence.is_none() && decision.is_none() {
                    reads.push(label);
                    continue;
                }
                let similar = shown.iter().copied().find(|other| overlaps(flow, other));
                let mut slides = Vec::new();
                if let Some(seq) = sequence {
                    let drawing = draw(seq, &format!("Follow {label}"), Some(i), ids);
                    if (similar.is_some() || self.overview) && decision.is_some() {
                        extras.push(drawing);
                    } else {
                        slides.extend(drawing);
                    }
                }
                if let Some(branch) = decision {
                    let title = similar.map_or_else(
                        || format!("Decisions in {label}"),
                        |other| format!("How {label} differs from {}", other.name),
                    );
                    slides.extend(draw(branch, &title, Some(i), ids));
                }
                if similar.is_none() {
                    shown.push(*flow);
                }
                if groups.len() > 1 && (shown.len() > 1 || similar.is_some()) {
                    later.push(slides);
                } else {
                    details.push(slides);
                }
            }
        }
        let other = other_operations(text, &reads, &mut extras);
        let room = self.budget - 1 - usize::from(other.is_some());
        let mut add = |slides: Vec<Slide>, reserve: usize| {
            if path.len() + slides.len() + reserve <= room {
                path.extend(slides);
            } else {
                extras.push(slides);
            }
        };
        for slides in shared {
            add(slides, usize::from(!details.is_empty()));
        }
        for slides in details.into_iter().chain(later) {
            add(slides, 0);
        }
        path.extend(other);
        extras
    }

    fn groups(&self) -> Vec<(String, Vec<&'a Flow>)> {
        let mut groups: Vec<(String, Vec<&Flow>)> = Vec::new();
        let many = self.flows.flows.len() > 8;
        let owners: BTreeMap<_, _> = self
            .facts
            .transitions
            .iter()
            .filter_map(|t| Some((t.id.as_str(), t.owner.as_deref()?)))
            .collect();
        let records: BTreeSet<_> = owners
            .values()
            .copied()
            .filter(|name| {
                crate::names::identifier(name)
                    .is_some_and(|id| self.views.iter().any(|v| v.id == format!("record-{id}")))
            })
            .collect();
        for flow in self
            .flows
            .flows
            .iter()
            .filter(|f| f.kind == FlowKind::Operation)
        {
            let path = flow
                .path
                .as_deref()
                .unwrap_or_default()
                .trim_start_matches('/');
            let root = path
                .split('/')
                .next()
                .filter(|s| !s.is_empty())
                .unwrap_or("operations");
            let changed: BTreeSet<&str> = flow
                .steps
                .iter()
                .flat_map(|s| &s.transitions)
                .filter_map(|id| owners.get(id.as_str()).copied())
                .filter(|owner| records.contains(owner))
                .collect();
            // A loan can also change a book. Prefer the owner named in the route,
            // then a single unambiguous change, then the common route prefix.
            let named = records.iter().copied().find(|name| {
                root.eq_ignore_ascii_case(name)
                    || root
                        .strip_suffix('s')
                        .is_some_and(|r| r.eq_ignore_ascii_case(name))
            });
            let fallback = if many && !path.contains('/') && rank(flow) == 0 {
                "operations"
            } else {
                root
            };
            let mut group = if changed.len() == 1 {
                *changed.first().unwrap()
            } else {
                named.unwrap_or(fallback)
            };
            let mut index = groups.iter().position(|(name, _)| name == group);
            if index.is_none() && groups.len() >= 6 {
                group = "other operations";
                index = groups.iter().position(|(name, _)| name == group);
            }
            if let Some(i) = index {
                groups[i].1.push(flow);
            } else {
                groups.push((plain(group, 48), vec![flow]));
            }
        }
        if many {
            for (_, group) in &mut groups {
                group.sort_by_key(|f| std::cmp::Reverse(rank(f)));
            }
        }
        groups
    }
}

fn other_operations(
    text: &mut String,
    reads: &[String],
    extras: &mut Vec<Vec<Slide>>,
) -> Option<Slide> {
    let mut pages = reads.chunks(6);
    let first = pages.next()?;
    for (i, lines) in pages.enumerate() {
        extras.push(vec![Slide::card(
            text,
            &format!("operations-{}", i + 2),
            &format!("Other operations ({})", i + 2),
            lines,
        )]);
    }
    Some(Slide::card(
        text,
        "other-operations",
        "Other operations",
        first,
    ))
}

/// Keep the next action first and never offer a wall of route names. Following
/// more choices is optional and every page returns to the same main scene.
fn detours(
    text: &mut String,
    story: &mut String,
    objectives: &[String],
    extras: &[Vec<Slide>],
    return_to: &str,
) {
    const PAGE: usize = 5;
    for (i, page) in extras.chunks(PAGE).enumerate() {
        if i > 0 {
            let titles: Vec<String> = page.iter().map(|d| d[0].title.clone()).collect();
            Slide::card(text, &format!("menu-{i}"), "More diagrams", &titles)
                .write(story, objectives, false);
        }
        let _ = writeln!(
            story,
            "        choices:\n          - {{label: Continue, scene: {return_to}}}"
        );
        for detour in page {
            let _ = writeln!(
                story,
                "          - {{label: {}, scene: {}}}",
                quoted(&plain(&detour[0].title, 120)),
                detour[0].id
            );
        }
        if (i + 1) * PAGE < extras.len() {
            let _ = writeln!(
                story,
                "          - {{label: More diagrams, scene: show-menu-{}}}",
                i + 1
            );
        }
        for detour in page {
            for part in detour {
                part.write(story, objectives, false);
            }
            let _ = writeln!(story, "        next: {return_to}");
        }
    }
}

fn rank(flow: &Flow) -> usize {
    let has = |kind| flow.steps.iter().any(|s| s.kind == kind);
    usize::from(
        has(StepKind::Store)
            || matches!(
                flow.method.as_deref(),
                Some("POST" | "PUT" | "PATCH" | "DELETE")
            ),
    ) + usize::from(has(StepKind::Outside))
        + usize::from(flow.steps.iter().any(|s| !s.transitions.is_empty()))
        + usize::from(flow.steps.iter().any(|s| !s.guards.is_empty()))
}

fn overlaps(flow: &Flow, other: &Flow) -> bool {
    !flow.steps.is_empty()
        && flow
            .steps
            .iter()
            .filter(|s| other.steps.iter().any(|t| s.from == t.from && s.to == t.to))
            .count()
            * 2
            >= flow.steps.len()
}

fn label_of(flow: &Flow) -> String {
    let mut label = flow.name.clone();
    if flow.matched == Match::Inferred {
        label.push_str(" (inferred)");
    }
    if let Some(gap) = flow.gaps.first() {
        let _ = write!(label, " (gap at {})", gap.callee);
    }
    label
}

/// Split a view only between ideas. Relations with the same label count as one.
/// Endpoints always precede connectors, including along an optional path.
fn draw(
    view: &Drawn,
    title: &str,
    group: Option<usize>,
    ids: &BTreeMap<String, String>,
) -> Vec<Slide> {
    let mut seen = BTreeSet::new();
    let mut chunks = vec![Vec::new()];
    for appearance in &view.appearances {
        let (want, key) = match &appearance.part {
            Part::Entity(id) => (id, (false, id.as_str())),
            Part::Relation(id) => (
                id,
                (
                    true,
                    view.relations
                        .iter()
                        .find(|r| r.id == *id)
                        .map_or(id.as_str(), |r| r.label.as_str()),
                ),
            ),
        };
        let Some(id) = ids.get(want) else { continue };
        if seen.insert(key) && seen.len() > crate::SCENE {
            seen.clear();
            seen.insert(key);
            chunks.push(Vec::new());
        }
        chunks.last_mut().unwrap().push(id.clone());
    }
    chunks
        .into_iter()
        .enumerate()
        .map(|(i, targets)| {
            let mut id = format!("show-{}", view.id);
            if i > 0 {
                let _ = write!(id, "-part-{}", i + 1);
            }
            Slide {
                id,
                view: view.id.clone(),
                title: title.into(),
                targets,
                group,
            }
        })
        .collect()
}
