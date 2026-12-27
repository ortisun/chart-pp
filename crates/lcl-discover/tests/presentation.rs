//! The expected presentation of the flows of the sample repositories (design 29, Build step
//! 1): the flows the tracer follows, their steps, answers and gaps. The slides of the
//! presentation join this test with the pattern `flows` (Build step 7).

use std::path::{Path, PathBuf};

use lcl_discover::facts::{Argument, Facts, Target};
use lcl_discover::flows::{Flow, FlowKind, Flows, GapKind, Match, StepKind};
use lcl_discover::{Limits, Options, discover};

/// The commit the payment platform was added at, so the flows do not change with each commit.
const REVISION: &str = "076d833c88aebe2da6ed245dddd7b36daf2badcd";

fn sample(name: &str) -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("../../examples/repositories")
        .join(name)
}

fn read(name: &str) -> (Facts, Flows) {
    let options = Options {
        revision: Some(REVISION.to_owned()),
        ..Options::default()
    };
    let found = discover(&sample(name), &options, &Limits::default()).unwrap();
    (found.facts, found.flows)
}

/// The steps of a flow, each as `<from> -> <to>` by the names of the symbols.
fn path(flow: &Flow) -> Vec<String> {
    let name = |id: &str| id.rsplit('#').next().unwrap_or(id).to_owned();
    flow.steps
        .iter()
        .map(|step| format!("{} -> {}", name(&step.from), name(&step.to)))
        .collect()
}

#[test]
fn every_request_reads_the_body_finds_the_route_and_answers_the_errors() {
    let (_, flows) = read("payment-platform");
    let every = &flows.flows[0];
    assert_eq!(every.id, "flow-every-request");
    assert_eq!(every.kind, FlowKind::EveryRequest);
    assert_eq!(
        path(every),
        [
            "anonymous@34:23 -> readBody",
            "anonymous@41:13 -> route",
            "anonymous@34:23 -> answerError",
            "anonymous@43:13 -> send",
        ]
    );
    // The body too large or not JSON, the method not allowed, the operation that does not
    // exist, and each error by its class.
    assert_eq!(every.answers, [413, 400, 405, 404, 422, 409, 500]);
    assert!(every.gaps.is_empty());
}

#[test]
fn each_operation_is_a_flow_from_its_branch_of_the_dispatch() {
    let (_, flows) = read("payment-platform");
    let ids: Vec<(&str, Match)> = flows
        .flows
        .iter()
        .skip(1)
        .map(|f| (f.id.as_str(), f.matched))
        .collect();
    assert_eq!(
        ids,
        [
            ("flow-create-payment", Match::Matched),
            ("flow-get-payment", Match::Matched),
            ("flow-authorize", Match::Matched),
            ("flow-capture", Match::Matched),
            ("flow-refund", Match::Matched),
        ]
    );
    assert!(flows.unmatched.is_empty());
    // Capture is reached through the dispatch of `change`, and keeps the store and the
    // answers in the flow.
    let capture = flows.flow("flow-capture").unwrap();
    assert_eq!(
        path(capture),
        [
            "anonymous@41:13 -> route",
            "route -> PaymentStore.find",
            "route -> change",
            "change -> capturePayment",
            "route -> PaymentStore.save",
        ]
    );
    assert_eq!(capture.answers, [404, 409, 422]);
    // Create is a branch of `route` on the method, with its store calls in the order they
    // run.
    let create = flows.flow("flow-create-payment").unwrap();
    assert_eq!(
        path(create),
        [
            "anonymous@41:13 -> route",
            "route -> PaymentStore.nextId",
            "route -> createPayment",
            "createPayment -> money",
            "route -> PaymentStore.save",
        ]
    );
    // Reading a payment is an inline branch of `route`, with no function of its own.
    let get = flows.flow("flow-get-payment").unwrap();
    assert_eq!(
        path(get),
        ["anonymous@41:13 -> route", "route -> PaymentStore.find"]
    );
    assert_eq!(get.answers, [404]);
}

#[test]
fn a_guard_reads_the_literal_the_flow_passes() {
    let (facts, flows) = read("payment-platform");
    let capture = flows.flow("flow-capture").unwrap();
    let step = capture
        .steps
        .iter()
        .find(|s| s.to.ends_with("#capturePayment"))
        .unwrap();
    // `requireStatus(payment, "authorized", "capture")` folds into the step of
    // `capturePayment`, and reads "authorized" where its parameter was.
    assert!(step.guards.iter().any(|g| {
        g.compares.as_ref().is_some_and(|c| {
            c.left == "payment.status" && c.right == Argument::Text("authorized".to_owned())
        })
    }));
    // Authorize branches to `failed` or `authorized`.
    let authorize = flows.flow("flow-authorize").unwrap();
    let states: Vec<&str> = authorize
        .steps
        .iter()
        .flat_map(|s| s.transitions.iter())
        .filter_map(|id| facts.transitions.iter().find(|t| t.id == *id))
        .filter(|t| t.field == "status")
        .map(|t| t.to.as_str())
        .collect();
    assert_eq!(states, ["failed", "authorized"]);
}

#[test]
fn the_store_is_a_component_and_the_page_script_a_gap_of_the_coverage() {
    let (facts, flows) = read("payment-platform");
    // `PaymentStore`, a class over a `Map`, is code: no step is a store by rule.
    assert!(
        flows
            .flows
            .iter()
            .flat_map(|f| f.steps.iter())
            .all(|s| s.kind == StepKind::Call)
    );
    assert!(facts.stores.is_empty());
    // The script of the checkout page is written in a string, and no analyzer reads it.
    assert_eq!(facts.embedded.len(), 1);
    assert_eq!(facts.embedded[0].language, "javascript");
    assert_eq!(facts.embedded[0].place.path, "src/page.ts");
}

#[test]
fn the_routes_of_the_library_are_forty_flows_with_no_gap() {
    let (_, flows) = read("lending-library");
    assert_eq!(flows.flows.len(), 41);
    let every = &flows.flows[0];
    assert_eq!(every.kind, FlowKind::EveryRequest);
    // The router hands each request to the handler of its route.
    assert!(every.steps.iter().any(|s| s.kind == StepKind::Routes));
    assert!(
        flows
            .flows
            .iter()
            .skip(1)
            .all(|f| f.matched == Match::Code && f.gaps.is_empty())
    );
    let returned = flows.flow("flow-give-back").unwrap();
    assert_eq!(returned.path.as_deref(), Some("/loans/{id}/return"));
    assert_eq!(
        path(returned),
        [
            "giveBack -> Library.findLoan",
            "giveBack -> returnLoan",
            "giveBack -> Library.findBook",
            "giveBack -> receiveBook",
            "giveBack -> Library.saveBook",
            "giveBack -> Library.findMember",
            "giveBack -> chargeFine",
            "giveBack -> Library.saveMember",
            "giveBack -> Library.saveLoan",
        ]
    );
    assert_eq!(returned.answers, [404, 409]);
}

#[test]
fn a_walk_ends_in_a_gap_where_it_cannot_go_on() {
    let folder = std::env::temp_dir()
        .join(format!("lcl-discover-gaps-{}", std::process::id()))
        .join("gaps");
    let _ = std::fs::remove_dir_all(&folder);
    std::fs::create_dir_all(folder.join("src")).unwrap();
    std::fs::write(
        folder.join("src/app.ts"),
        r#"import { render } from "./view.js";
import { Router } from "./router.ts";

const app = new Router();

export function first(handlers: Record<string, () => void>): void {
  handlers.get();
  render();
  second();
}

export function second(): void {
  first({});
}

app.get("/first", first);
"#,
    )
    .unwrap();
    std::fs::write(
        folder.join("src/router.ts"),
        "export class Router {\n  get(path: string, handler: unknown): void {}\n}\n",
    )
    .unwrap();
    let options = Options {
        revision: Some(REVISION.to_owned()),
        ..Options::default()
    };
    let found = discover(&folder, &options, &Limits::default()).unwrap();
    let flow = found.flows.flow("flow-first").unwrap();
    let gaps: Vec<(GapKind, &str)> = flow
        .gaps
        .iter()
        .map(|g| (g.kind, g.callee.as_str()))
        .collect();
    assert_eq!(
        gaps,
        [
            (GapKind::Unresolved, "get"),
            (GapKind::OutsideCoverage, "render"),
            (GapKind::Cycle, "first"),
        ]
    );
    // The call into a file no analyzer read is a library of a relative path.
    assert!(
        found.facts.calls.iter().any(|c| c.callee == "render"
            && matches!(&c.target, Target::Library(l) if l.starts_with("./")))
    );
}

#[test]
fn the_flows_of_the_sample_are_kept_beside_this_test() {
    let (_, flows) = read("payment-platform");
    let kept = Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/payment-platform/flows.json");
    let text = flows.to_json();
    if std::env::var_os("LCL_WRITE_DISCOVERY").is_some() {
        std::fs::write(&kept, &text).unwrap();
    }
    let expected = std::fs::read_to_string(&kept).unwrap();
    assert_eq!(
        text, expected,
        "run with LCL_WRITE_DISCOVERY=1 to write it again"
    );
}

#[test]
fn payments_play_in_lifecycle_order_and_name_the_limits_of_the_sweep() {
    let found = discover(
        &sample("payment-platform"),
        &Options::default(),
        &Limits::default(),
    )
    .unwrap();
    let story = found.document.split("<stories>").nth(1).unwrap();
    let mut rest = story;
    for id in [
        "opening",
        "map",
        "record-payment",
        "states-payment-status",
        "every-request",
        "sequence-create-payment",
        "sequence-authorize",
        "decision-authorize",
        "decision-capture",
        "decision-refund",
        "other-operations",
        "evidence",
    ] {
        rest = rest
            .split_once(&format!("<scene id=\"show-{id}\""))
            .unwrap_or_else(|| panic!("missing {id} in {story}"))
            .1;
    }
    assert!(story.contains("effect=\"morph\""));
    assert!(found.document.contains("14 of 15 files"));
    assert!(found.document.contains("getPayment"));
    assert!(found.document.contains("1 embedded"));
}

#[test]
fn both_forms_keep_their_budget_and_every_detour_returns() {
    for repo in ["payment-platform", "lending-library"] {
        for (form, slides, budget) in [
            ("overview", None, 8),
            ("walkthrough", None, 20),
            ("walkthrough", Some(4), 4),
        ] {
            let options = Options {
                revision: Some(REVISION.to_owned()),
                form: Some(form.to_owned()),
                slides,
                ..Options::default()
            };
            let found = discover(&sample(repo), &options, &Limits::default())
                .unwrap_or_else(|e| panic!("{repo} {form}: {e}"));
            let compiled = lcl::compile(&found.document);
            assert!(
                compiled.diagnostics.is_empty(),
                "{:?}",
                compiled.diagnostics
            );
            let plan = compiled.plan.unwrap();
            let story = &plan.stories[0];
            assert_eq!(story.id, "flows");
            let scenes = &story.scenes;
            let scene = |id: &str| scenes.iter().find(|s| s.id == id).unwrap();
            assert!(scenes.iter().all(|s| s.choices.len() <= 7));
            if repo == "lending-library" {
                for record in ["Book", "Member", "Loan"] {
                    assert!(
                        found
                            .document
                            .contains(&format!("Follow the operations for {record}."))
                    );
                }
                assert!(found.document.contains("getCard"));
            }
            let mut current = &scenes[0];
            let mut length = 1;
            let mut detours = 0;
            while let Some(next) = current.next.first() {
                for choice in current.choices.iter().skip(1) {
                    detours += 1;
                    let mut step = scene(&choice.scene);
                    for _ in 0..scenes.len() {
                        if step.id == *next {
                            break;
                        }
                        step = scene(&step.next[0]);
                    }
                    assert_eq!(&step.id, next);
                }
                current = scene(next);
                length += 1;
                assert!(length <= budget, "{repo} exceeds {budget}");
            }
            assert_eq!(current.id, "show-evidence");
            assert!(detours > 0);
        }
    }
}

#[test]
fn code_remains_available_and_an_invalid_budget_is_refused() {
    let mut options = Options {
        pattern: Some("code".into()),
        ..Options::default()
    };
    let repo = sample("payment-platform");
    assert!(
        discover(&repo, &options, &Limits::default())
            .unwrap()
            .document
            .contains("<scene id=\"part-1\" view=\"code\"")
    );
    options.form = Some("overview".into());
    assert!(discover(&repo, &options, &Limits::default()).is_err());
    options.pattern = Some("flows".into());
    for n in [0, 3, 9, usize::MAX] {
        options.slides = Some(n);
        assert!(matches!(
            discover(&repo, &options, &Limits::default()),
            Err(lcl_discover::Refusal::Option(_))
        ));
    }
}

#[test]
fn the_showroom_overview_and_the_golden_layer_follow_discovery() {
    let mut options = Options {
        revision: Some(REVISION.to_owned()),
        url: Some("https://github.com/ortisun/lonely-chart".to_owned()),
        ..Options::default()
    };
    let source = sample("payment-platform");
    let golden = source.join("../../golden/payment-lifecycle/generated/payment-platform.lcl.xml");
    let layer = discover(&source, &options, &Limits::default()).unwrap();
    assert_eq!(
        std::fs::read_to_string(golden).unwrap(),
        layer.document.replace(
            lcl::xml::SCHEMA_LOCATION,
            "../../../../packages/contracts/lcl-1.0.xsd"
        )
    );
    options.form = Some("overview".into());
    let overview = discover(&source, &options, &Limits::default()).unwrap();
    let folder = Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/payment-overview");
    let document = folder.join("document.lcl.xml");
    if std::env::var_os("LCL_WRITE_DISCOVERY").is_some() {
        std::fs::create_dir_all(&folder).unwrap();
        std::fs::write(&document, &overview.document).unwrap();
        for (path, contents) in &overview.diagrams {
            let file = folder.join(path);
            std::fs::create_dir_all(file.parent().unwrap()).unwrap();
            std::fs::write(file, contents).unwrap();
        }
    }
    assert_eq!(
        std::fs::read_to_string(document).unwrap(),
        overview.document
    );
    for (path, contents) in &overview.diagrams {
        assert_eq!(
            &std::fs::read_to_string(folder.join(path)).unwrap(),
            contents
        );
    }
}
