//! A second language must pass through the same tracer, drawings and presentation.
use lcl_discover::facts::Target;
use lcl_discover::{Limits, Options, discover};
use std::path::Path;

#[test]
fn python_sample_has_two_routes_with_evidence_and_no_comment() {
    let root =
        Path::new(env!("CARGO_MANIFEST_DIR")).join("../../examples/repositories/parcel-service");
    let options = Options {
        revision: Some("781f349e50f73d613f7d0bcceb9edc22203ec875".into()),
        pattern: Some("flows".into()),
        form: Some("overview".into()),
        ..Options::default()
    };
    let found = discover(&root, &options, &Limits::default()).unwrap();
    assert_eq!(
        found,
        discover(&root, &options, &Limits::default()).unwrap()
    );
    assert_eq!(found.flows.flows.len(), 2);
    assert!(
        found
            .facts
            .modules
            .iter()
            .any(|m| m.path == "test_parcels.py" && m.test && m.language == "python")
    );
    assert_eq!(found.facts.tests.len(), 3);
    assert!(found.facts.tests.iter().all(|t| !t.covers.is_empty()));
    assert!(found.facts.calls.iter().any(|c| c.callee == "accept"
        && c.target == Target::Symbol("parcels/service.py#register".into())));
    let delivery = found
        .flows
        .flows
        .iter()
        .find(|f| f.path.as_deref() == Some("/deliver"))
        .unwrap();
    assert_eq!(delivery.method.as_deref(), Some("POST"));
    assert_eq!(
        delivery
            .steps
            .iter()
            .map(|s| s.to.as_str())
            .collect::<Vec<_>>(),
        ["parcels/service.py#deliver", "parcels/store.py#find"]
    );
    // A helper in the same module folds into its caller and contributes its guard.
    assert!(
        found
            .facts
            .calls
            .iter()
            .any(|c| c.target == Target::Symbol("parcels/service.py#lookup".into()))
    );
    assert_eq!(delivery.steps[0].guards.len(), 2);
    assert!(delivery.gaps.is_empty());
    assert!(
        found
            .facts
            .transitions
            .iter()
            .any(|t| t.to == "delivered" && t.from.as_deref() == Some("accepted"))
    );
    assert_eq!(found.diagrams.len(), 3);
    assert!(found.diagrams.iter().any(|(path, contents)| {
        path.ends_with("decision-deliver-parcel.mmd")
            && contents.contains("parcel exists")
            && contents.contains("already_delivered")
    }));
    for flow in &found.flows.flows {
        for step in &flow.steps {
            let call = found
                .facts
                .calls
                .iter()
                .find(|c| c.id == step.call)
                .unwrap();
            let source = std::fs::read_to_string(root.join(&step.place.path)).unwrap();
            assert!(
                source
                    .lines()
                    .nth(step.place.line - 1)
                    .unwrap()
                    .contains(&call.callee)
            );
        }
    }
    assert!(!format!("{found:?}").contains("PARCEL_TRAP"));
    let folder = Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/parcel-overview");
    for (path, contents) in
        std::iter::once(("document.lcl.xml".to_owned(), found.document)).chain(found.diagrams)
    {
        let file = folder.join(path);
        if std::env::var_os("LCL_WRITE_DISCOVERY").is_some() {
            std::fs::create_dir_all(file.parent().unwrap()).unwrap();
            std::fs::write(&file, &contents).unwrap();
        }
        assert_eq!(std::fs::read_to_string(file).unwrap(), contents);
    }
}

#[test]
fn a_module_obeys_the_budget_and_leaves_dynamic_calls_unresolved() {
    use lcl_discover::analyzers::{Analyzer, Budget, python::Python};
    use lcl_discover::facts::Facts;
    use lcl_discover::sweep::{File, Kind};
    use lcl_discover::typescript::Unread;
    let file = File {
        path: "routes.py".into(),
        kind: Kind::Source,
        language: Some("python"),
        lines: None,
        read: None,
        reason: None,
        modified: false,
    };
    let text = r#"
@router.get(f"/{name}")
async def fetch(name: str) -> str:
    def nested():
        unreachable()
    return await client.read(name)

@app.get("/safe")
def safe():
    return fetch("safe")

def unfinished(
"#;
    let mut analyzer = Python::default();
    let mut facts = Facts::default();
    let mut budget = Budget {
        nodes: 0,
        parse_time: std::time::Duration::from_secs(2),
    };
    assert_eq!(
        analyzer.read(&file, text, &mut facts, &mut budget),
        Err(Unread::Budget)
    );
    assert!(facts.modules.is_empty());
    budget.nodes = 1000;
    analyzer.read(&file, text, &mut facts, &mut budget).unwrap();
    analyzer.link(&mut facts);
    assert!(analyzer.files["routes.py"].broken);
    assert_eq!(facts.entries.len(), 1);
    assert_eq!(facts.entries[0].path.as_deref(), Some("/safe"));
    let fetch = facts.symbol("routes.py#fetch").unwrap();
    assert_eq!(fetch.parameters[0].kind.as_deref(), Some("str"));
    assert_eq!(fetch.returns.as_deref(), Some("str"));
    assert_eq!(facts.calls.len(), 2);
    assert_eq!(facts.calls[0].target, Target::Unresolved);
    assert_eq!(facts.calls[1].target, Target::Symbol(fetch.id.clone()));
}
