//! Python facts from syntax alone. No import or decorator is executed. Resolve only
//! local names, named imports and calls on self. Leave dynamic dispatch to the gaps.
use super::{Analyzer, Budget};
use crate::facts::{
    Argument, Call, CallKind, Comparison, DeclaredBy, Entry, EntryKind, Facts, Guard, Module,
    Outcome, Parameter, Place, Symbol, SymbolKind, Target, TestFact, Transition, token,
};
use crate::sweep;
use crate::typescript::{Declaration, File, Import, Test, Unread, parse_tree};
use std::collections::{BTreeMap, BTreeSet};
use tree_sitter::Node;

const NAME: &str = "python";

/// A reader of Python modules and their named imports.
#[derive(Debug, Default)]
pub struct Python {
    /// Declarations used by the code diagram.
    pub files: BTreeMap<String, File>,
}

fn children(n: Node<'_>) -> Vec<Node<'_>> {
    n.named_children(&mut n.walk())
        .filter(|c| c.kind() != "comment")
        .collect()
}

struct Reader<'a> {
    path: &'a str,
    text: &'a str,
    tests: bool,
    facts: &'a mut Facts,
}

fn place(path: &str, n: Node<'_>) -> Place {
    Place {
        path: path.into(),
        line: n.start_position().row + 1,
        end: n.end_position().row + 1,
    }
}

impl Reader<'_> {
    fn text(&self, n: Node<'_>) -> &str {
        &self.text[n.byte_range()]
    }

    fn literal(&self, n: Node<'_>) -> Option<String> {
        if n.kind() != "string" {
            return None;
        }
        let raw = self.text(n);
        let quote = raw.chars().next()?;
        if !matches!(quote, '\'' | '"') {
            return None;
        }
        token(raw.strip_prefix(quote)?.strip_suffix(quote)?)
    }

    fn arg(&self, n: Node<'_>) -> Argument {
        match n.kind() {
            "identifier" | "attribute" => token(self.text(n)).map(Argument::Name),
            "integer" | "float" => token(self.text(n)).map(Argument::Number),
            "string" => self.literal(n).map(Argument::Text),
            _ => None,
        }
        .unwrap_or(Argument::Other)
    }

    fn imports(&self, n: Node<'_>, file: &mut File) {
        let Some(module) = n.child_by_field_name("module_name") else {
            return;
        };
        let module = self.text(module);
        let rest = module.trim_start_matches('.');
        if token(module).is_none() || rest.is_empty() {
            return;
        }
        let depth = module.len() - rest.len();
        let prefix = if depth == 0 {
            self.path.matches('/').count()
        } else {
            depth - 1
        };
        if prefix > self.path.matches('/').count() {
            return;
        }
        let from = format!("./{}{}.py", "../".repeat(prefix), rest.replace('.', "/"));
        for item in n.children_by_field_name("name", &mut n.walk()) {
            let Some(imported) = token(self.text(item.child_by_field_name("name").unwrap_or(item)))
            else {
                continue;
            };
            let local = item
                .child_by_field_name("alias")
                .map_or_else(|| imported.clone(), |a| self.text(a).into());
            file.imports.push(Import {
                from: from.clone(),
                local,
                imported,
            });
        }
    }

    fn route(&self, n: Node<'_>, handler: &str) -> Option<Entry> {
        let call = n.named_child(0)?;
        let function = call.child_by_field_name("function")?;
        let receiver = self.text(function.child_by_field_name("object")?);
        if !matches!(receiver, "app" | "router" | "api" | "blueprint") {
            return None;
        }
        let method = self.text(function.child_by_field_name("attribute")?);
        if !matches!(
            method,
            "get" | "post" | "patch" | "put" | "delete" | "head" | "options"
        ) {
            return None;
        }
        let path = self.literal(call.child_by_field_name("arguments")?.named_child(0)?)?;
        if !path.starts_with('/') {
            return None;
        }
        Some(Entry {
            id: format!("{}:{}~route", self.path, n.start_byte()),
            kind: EntryKind::Http,
            method: Some(method.to_ascii_uppercase()),
            path: Some(path),
            name: None,
            handler: Some(handler.into()),
            declared_by: DeclaredBy::Code,
            analyzer: NAME,
            place: place(self.path, n),
        })
    }

    fn parameters(&self, n: Node<'_>) -> Vec<Parameter> {
        n.child_by_field_name("parameters")
            .into_iter()
            .flat_map(children)
            .filter_map(|p| {
                let name = p
                    .child_by_field_name("name")
                    .or_else(|| {
                        (p.kind() == "typed_parameter")
                            .then(|| p.named_child(0))
                            .flatten()
                    })
                    .unwrap_or(p);
                (name.kind() == "identifier").then(|| Parameter {
                    name: self.text(name).into(),
                    kind: p
                        .child_by_field_name("type")
                        .and_then(|t| token(self.text(t))),
                })
            })
            .collect()
    }

    fn declaration(
        &mut self,
        outer: Node<'_>,
        class: Option<&str>,
        file: &mut File,
    ) -> Option<Declaration> {
        let n = outer.child_by_field_name("definition").unwrap_or(outer);
        let is_class = n.kind() == "class_definition";
        if n.kind() != "function_definition" && (!is_class || class.is_some()) {
            return None;
        }
        let local = token(self.text(n.child_by_field_name("name")?))?;
        let name = class.map_or_else(|| local.clone(), |c| format!("{c}.{local}"));
        let id = format!("{}#{name}", self.path);
        let body = n.child_by_field_name("body")?;
        let location = place(self.path, n);
        let exported = class.is_none() && !self.tests && !name.starts_with('_');
        let parameters = self.parameters(n);
        self.facts.symbols.push(Symbol {
            id: id.clone(),
            name: name.clone(),
            module: self.path.into(),
            kind: if is_class {
                SymbolKind::Class
            } else if class.is_some() {
                SymbolKind::Method
            } else {
                SymbolKind::Function
            },
            exported,
            parameters,
            returns: n
                .child_by_field_name("return_type")
                .and_then(|t| token(self.text(t))),
            within: class.map(|c| format!("{}#{c}", self.path)),
            analyzer: NAME,
            place: location.clone(),
        });
        let mut decl = Declaration {
            name: name.clone(),
            class: is_class,
            exported,
            lines: (location.line, location.end),
            calls: vec![],
            methods: vec![],
        };
        if is_class {
            for child in children(body) {
                if let Some(method) = self.declaration(child, Some(&local), file) {
                    decl.calls.extend(method.calls);
                    decl.methods.push((
                        method
                            .name
                            .strip_prefix(&format!("{local}."))
                            .unwrap_or(&method.name)
                            .to_owned(),
                        method.lines,
                    ));
                }
            }
        } else {
            if !self.tests && class.is_none() && outer.kind() == "decorated_definition" {
                for decorator in children(outer)
                    .into_iter()
                    .filter(|d| d.kind() == "decorator")
                {
                    if let Some(entry) = self.route(decorator, &id) {
                        self.facts.entries.push(entry);
                    }
                }
            }
            decl.calls = self.body(body, &id);
            if self.tests && local.starts_with("test_") {
                let names = vec![name];
                file.tests.push(Test {
                    names: names.clone(),
                    line: location.line,
                    calls: decl.calls.clone(),
                });
                self.facts.tests.push(TestFact {
                    id: format!("{id}~test"),
                    quoted: names,
                    covers: vec![],
                    requests: vec![],
                    analyzer: NAME,
                    place: location,
                });
            }
        }
        Some(decl)
    }

    fn guard(&self, n: Node<'_>, within: &str, blocks: &[u32]) -> Option<Guard> {
        let cond = n.child_by_field_name("condition")?;
        let compares = (|| {
            if cond.kind() != "comparison_operator" || cond.child_count() != 3 {
                return None;
            }
            let left = token(self.text(cond.child(0)?))?;
            let right = cond.child(2)?;
            let operator = self.text(cond.child(1)?);
            // Normalize singleton checks to the common absence predicate of the recipes.
            let operator = match (operator, right.kind()) {
                ("is", "none") => "==",
                ("is not", "none") => "!=",
                _ => operator,
            };
            let value = self.arg(right);
            if value == Argument::Other && right.kind() != "none" {
                return None;
            }
            Some(Comparison {
                left,
                operator: operator.into(),
                right: value,
            })
        })();
        let first = children(n.child_by_field_name("consequence")?)
            .into_iter()
            .next()?;
        let outcome = if first.kind() == "raise_statement" {
            let raised = first.named_child(0);
            let error = raised
                .and_then(|r| token(self.text(r.child_by_field_name("function").unwrap_or(r))));
            let code = raised
                .and_then(|r| self.literal(r.child_by_field_name("arguments")?.named_child(0)?));
            Outcome::Error {
                error,
                code,
                status: None,
            }
        } else {
            Outcome::Branch
        };
        let reads = compares.iter().map(|c| c.left.clone()).collect();
        Some(Guard {
            id: format!("{within}:{}~guard", n.start_byte()),
            within: within.into(),
            reads,
            compares,
            outcome,
            block: u32::try_from(n.start_byte()).ok()?,
            blocks: blocks.into(),
            analyzer: NAME,
            place: place(self.path, cond),
        })
    }

    fn transition(&self, n: Node<'_>, within: &str, blocks: &[u32]) -> Option<Transition> {
        let left = n.child_by_field_name("left")?;
        let field = token(self.text(left.child_by_field_name("attribute")?))?;
        if !matches!(field.as_str(), "status" | "state" | "phase") {
            return None;
        }
        let owner = token(self.text(left.child_by_field_name("object")?))?;
        let to = self.literal(n.child_by_field_name("right")?)?;
        Some(Transition {
            id: format!("{within}:{}~transition", n.start_byte()),
            within: within.into(),
            owner: Some(owner),
            field,
            from: None,
            to,
            when: None,
            blocks: blocks.into(),
            analyzer: NAME,
            place: place(self.path, n),
        })
    }

    fn call(&self, n: Node<'_>, within: &str, blocks: &[u32]) -> Option<Call> {
        let function = n.child_by_field_name("function")?;
        let (callee, receiver, kind) = match function.kind() {
            "identifier" => (token(self.text(function))?, None, CallKind::Direct),
            "attribute" => (
                token(self.text(function.child_by_field_name("attribute")?))?,
                Some(token(self.text(function.child_by_field_name("object")?))?),
                CallKind::Member,
            ),
            _ => ("dynamic".into(), None, CallKind::Callback),
        };
        let arguments = children(n.child_by_field_name("arguments")?)
            .into_iter()
            .map(|arg| self.arg(arg))
            .collect();
        Some(Call {
            id: format!("{within}:{}~call", n.start_byte()),
            within: within.into(),
            callee,
            receiver,
            arguments,
            kind,
            target: Target::Unresolved,
            blocks: blocks.into(),
            order: self.facts.calls.len(),
            analyzer: NAME,
            place: place(self.path, n),
        })
    }

    // Post-order puts an argument's call before the call receiving it. Scope boundaries
    // stop the walk. A nested function is not run just because its parent is called.
    fn body(&mut self, body: Node<'_>, id: &str) -> Vec<String> {
        let mut names = vec![];
        let mut work = vec![(body, false, None)];
        let mut blocks = vec![];
        while let Some((n, exit, block)) = work.pop() {
            if exit {
                if n.kind() == "call"
                    && let Some(call) = self.call(n, id, &blocks)
                {
                    if call.receiver.is_none() {
                        names.push(call.callee.clone());
                    }
                    self.facts.calls.push(call);
                }
                if block.is_some() {
                    blocks.pop();
                }
                continue;
            }
            if let Some(block) = block {
                blocks.push(block);
            }
            let mut branch = None;
            match n.kind() {
                "function_definition"
                | "class_definition"
                | "decorated_definition"
                | "lambda"
                | "comment" => continue,
                "if_statement" | "elif_clause" => {
                    if let Some(guard) = self.guard(n, id, &blocks) {
                        branch = Some(guard.block);
                        self.facts.guards.push(guard);
                    }
                }
                "assignment" => {
                    if let Some(change) = self.transition(n, id, &blocks) {
                        self.facts.transitions.push(change);
                    }
                }
                _ => {}
            }
            work.push((n, true, block));
            for child in children(n).into_iter().rev() {
                let inner = branch.filter(|_| Some(child) == n.child_by_field_name("consequence"));
                work.push((child, false, inner));
            }
        }
        names
    }
}

impl Analyzer for Python {
    fn name(&self) -> &'static str {
        NAME
    }
    fn claims(&self, file: &sweep::File) -> bool {
        file.language == Some(NAME)
    }
    fn read(
        &mut self,
        file: &sweep::File,
        text: &str,
        facts: &mut Facts,
        budget: &mut Budget,
    ) -> Result<(), Unread> {
        let tree = parse_tree(
            text.as_bytes(),
            budget.parse_time,
            &tree_sitter_python::LANGUAGE.into(),
        )?;
        let root = tree.root_node();
        if !budget.take_nodes(root.descendant_count()) {
            return Err(Unread::Budget);
        }
        let tests = file.kind == sweep::Kind::Test;
        facts.modules.push(Module {
            path: file.path.clone(),
            language: NAME,
            test: tests,
            component: None,
        });
        let mut reader = Reader {
            path: &file.path,
            text,
            tests,
            facts,
        };
        let mut module = File {
            broken: root.has_error(),
            ..File::default()
        };
        for n in children(root) {
            if n.kind() == "import_from_statement" {
                reader.imports(n, &mut module);
            } else if let Some(d) = reader.declaration(n, None, &mut module) {
                module.declarations.push(d);
            }
        }
        self.files.insert(file.path.clone(), module);
        Ok(())
    }

    fn link(&mut self, facts: &mut Facts) {
        let symbols: BTreeSet<_> = facts
            .symbols
            .iter()
            .filter(|s| s.analyzer == NAME)
            .map(|s| s.id.as_str())
            .collect();
        let mut imports = BTreeMap::new();
        for (path, file) in &self.files {
            for import in &file.imports {
                if let Some(module) =
                    crate::relative(path, &import.from, &|p| self.files.contains_key(p))
                {
                    imports.insert(
                        (path.as_str(), import.local.as_str()),
                        format!("{module}#{}", import.imported),
                    );
                }
            }
        }
        let mut hits: BTreeMap<&str, BTreeSet<String>> = BTreeMap::new();
        for call in facts.calls.iter_mut().filter(|c| c.analyzer == NAME) {
            let path = call.place.path.as_str();
            let name = call.callee.as_str();
            let target = match call.receiver.as_deref() {
                Some("self") => call
                    .within
                    .rsplit_once('.')
                    .map(|(class, _)| format!("{class}.{name}")),
                None if call.kind == CallKind::Direct => Some(
                    imports
                        .get(&(path, name))
                        .cloned()
                        .unwrap_or_else(|| format!("{path}#{name}")),
                ),
                _ => None,
            };
            if let Some(symbol) = target.filter(|s| symbols.contains(s.as_str())) {
                hits.entry(&call.within).or_default().insert(symbol.clone());
                call.target = Target::Symbol(symbol);
            } else if call.kind == CallKind::Direct
                && matches!(
                    name,
                    "ValueError"
                        | "TypeError"
                        | "KeyError"
                        | "Exception"
                        | "RuntimeError"
                        | "len"
                        | "str"
                        | "float"
                        | "int"
                        | "dict"
                        | "bool"
                        | "list"
                        | "range"
                        | "print"
                        | "isinstance"
                )
            {
                call.target = Target::Library(format!("builtins.{name}"));
            }
        }
        for test in facts.tests.iter_mut().filter(|t| t.analyzer == NAME) {
            if let Some(covered) = hits.remove(test.id.trim_end_matches("~test")) {
                test.covers = covered.into_iter().collect();
            }
        }
    }
}
