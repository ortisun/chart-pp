//! An author's document reads a generated layer and overrides it by identifier (decision
//! record 34): what the fixtures 46 to 50 do not show.

use lcl::diagnostic::Severity;
use lcl::resolution::{Package, Text};

/// A package of files given with their text, as the command line or the studio gives them.
struct Files(Vec<(&'static str, Vec<u8>)>);

impl Package for Files {
    fn contains(&self, path: &str) -> bool {
        self.0.iter().any(|(given, _)| *given == path)
    }

    fn text(&self, path: &str, limit: usize) -> Text {
        self.0
            .iter()
            .find(|(given, _)| *given == path)
            .map_or(Text::NotGiven, |(_, bytes)| Text::of(bytes, limit))
    }
}

/// A package that knows its paths and gives no text.
struct Listed(&'static [&'static str]);

impl Package for Listed {
    fn contains(&self, path: &str) -> bool {
        self.0.contains(&path)
    }
}

/// The layer of fixture 46, which discovery writes in XML.
const XML_LAYER: &str = include_str!(
    "../../../tests/fixtures/valid/46-generated-layer/generated/payment-platform.lcl.xml"
);
const XML_PATH: &str = "generated/payment-platform.lcl.xml";

/// The same layer in YAML, as discovery wrote it before decision record 43: a story's folder
/// may still hold one, and the tests below change its text line by line.
fn layer() -> String {
    lcl::convert::convert(XML_LAYER, lcl::Syntax::Xml, lcl::Syntax::Yaml).expect("it converts")
}
const PATH: &str = "generated/payment-platform.lcl";

fn author(rest: &str) -> String {
    format!(
        "lcl: 1.0\ndocument:\n  id: lifecycle\n  title: Lifecycle\ngenerated:\n  - repository: payment-platform\n{rest}"
    )
}

fn codes(compilation: &lcl::Compilation) -> Vec<(&'static str, String)> {
    compilation
        .diagnostics
        .iter()
        .map(|d| (d.code, d.message.clone()))
        .collect()
}

#[test]
fn a_layer_that_was_not_read_says_why() {
    let source = author("");
    let alone = lcl::compile(&source);
    assert_eq!(
        codes(&alone),
        [("LCL-R048", "The generated layer `generated/payment-platform.lcl.xml` was not read: this compiler was given the document without its folder. `lonely-chart validate` reads it.".to_owned())]
    );
    let listed = lcl::compile_in(&source, &Listed(&[PATH]));
    assert_eq!(
        listed.diagnostics[0].message,
        "The generated layer `generated/payment-platform.lcl` was not read: this compiler was given its path and not its text. `lonely-chart validate` reads it."
    );
    let broken = lcl::compile_in(&source, &Files(vec![(PATH, b"lcl: 1.0\n\xff\n".to_vec())]));
    assert_eq!(broken.diagnostics[0].code, "LCL-R048");
    assert!(
        broken.diagnostics[0]
            .message
            .contains("it cannot be read: it is not UTF-8"),
        "{}",
        broken.diagnostics[0].message
    );
}

#[test]
fn a_layer_of_another_repository_is_refused() {
    let other = layer()
        .replace("- id: payment-platform\n", "- id: shop\n")
        .replace("repository: payment-platform", "repository: shop");
    let compilation = lcl::compile_in(&author(""), &Files(vec![(PATH, other.into_bytes())]));
    assert_eq!(
        codes(&compilation),
        [("LCL-R049", "The generated layer `generated/payment-platform.lcl` declares no repository `payment-platform`, so it is not the layer of `payment-platform`. Run `lonely-chart validate generated/payment-platform.lcl`.".to_owned())]
    );
}

#[test]
fn a_problem_found_in_the_layer_is_reported_at_its_item_with_its_line() {
    // A record nothing cites: the resolution pass warns, in the generated layer.
    let crowded = layer().replace(
        "model:\n",
        "  - id: readme\n    kind: document\n    claim: documented\n    repository: payment-platform\n    path: README.md\nmodel:\n",
    );
    let source = author("");
    let compilation = lcl::compile_in(&source, &Files(vec![(PATH, crowded.into_bytes())]));
    assert!(compilation.plan.is_some());
    assert_eq!(
        compilation.diagnostics.len(),
        1,
        "{:?}",
        compilation.diagnostics
    );
    assert_eq!(compilation.diagnostics[0].code, "LCL-R046");
    for diagnostic in &compilation.diagnostics {
        assert!(
            diagnostic
                .message
                .starts_with("In `generated/payment-platform.lcl`, line "),
            "{}",
            diagnostic.message
        );
        assert_eq!(diagnostic.span.text(&source), "payment-platform");
        assert!(diagnostic.fix.is_none());
    }
}

#[test]
fn an_object_of_the_document_with_a_generated_identifier_is_a_duplicate() {
    let source = author("model:\n  entities:\n    - {id: capture-payment, title: Mine}\n");
    let compilation = lcl::compile_in(&source, &Files(vec![(PATH, layer().into())]));
    let duplicate = compilation
        .diagnostics
        .iter()
        .find(|d| d.code == "LCL-R002")
        .expect("a duplicate");
    assert_eq!(duplicate.severity, Severity::Error);
    assert_eq!(duplicate.span.text(&source), "capture-payment");
}

#[test]
fn a_hidden_entity_leaves_its_view_its_relations_and_the_generated_story() {
    let source = author(
        "overrides:\n  views:\n    - id: code\n      appearances:\n        - {entity: authorize-payment, hidden: true}\n",
    );
    let compilation = lcl::compile_in(&source, &Files(vec![(PATH, layer().into())]));
    assert!(
        compilation
            .diagnostics
            .iter()
            .all(|d| d.severity != Severity::Error),
        "{:?}",
        compilation.diagnostics
    );
    let plan = compilation.plan.expect("a plan");
    let shown: Vec<&str> = plan.views[0]
        .appearances
        .iter()
        .map(|a| a.name.as_str())
        .collect();
    assert_eq!(shown, ["capture-payment", "get-payment"]);
    let json = serde_json::to_value(&plan.stories[0]).unwrap().to_string();
    assert!(!json.contains("authorize-payment"), "{json}");
    // The entity stays in the model: an override hides, it never deletes.
    assert!(
        plan.model
            .entities
            .iter()
            .any(|entity| entity.id == "authorize-payment")
    );
}

#[test]
fn an_override_wins_over_the_generated_value_and_adds_a_key_it_lacks() {
    let source = author(
        "overrides:\n  model:\n    entities:\n      - id: authorize-payment\n        description: Asks the issuer.\n",
    );
    let plan = lcl::compile_in(&source, &Files(vec![(PATH, layer().into())]))
        .plan
        .expect("a plan");
    let entity = plan
        .model
        .entities
        .iter()
        .find(|entity| entity.id == "authorize-payment")
        .unwrap();
    assert_eq!(entity.title.as_deref(), Some("authorizePayment"));
    assert_eq!(entity.description.as_deref(), Some("Asks the issuer."));
}

#[test]
fn an_entity_can_be_drawn_as_a_store_in_every_canvas() {
    let source = author(
        "overrides:\n  model:\n    entities:\n      - {id: capture-payment, shape: cylinder}\n",
    );
    let plan = lcl::compile_in(&source, &Files(vec![(PATH, layer().into())]))
        .plan
        .expect("a plan");
    let capture = plan.views[0]
        .appearances
        .iter()
        .find(|appearance| appearance.entity.as_deref() == Some("capture-payment"))
        .expect("capture is shown");
    assert_eq!(
        capture
            .properties
            .iter()
            .find(|(key, _)| key == "shape")
            .map(|(_, value)| value),
        Some(&lcl::lowering::PropertyValue::Text("cylinder".to_owned()))
    );
}

#[test]
fn merging_boxes_keeps_the_model_and_evidence_and_combines_the_generated_drawing() {
    // Let an easing and two appearances in another view have the same names as merged
    // objects: only targets in the view whose boxes changed follow the merge.
    let renamed_layer = layer().replace("authorize-payment", "linear");
    let source = author(
        "overrides:\n  model:\n    entities:\n      - {id: linear, merge-into: capture-payment}\n      - {id: capture-payment, merge-into: get-payment}\nviews:\n  - id: unrelated\n    kind: drawio\n    source: unrelated.drawio\nstories:\n  - id: authored\n    scenes:\n      - id: merged\n        view: code\n        actions:\n          - reveal: {target: [linear, capture-payment, capture-payment-calls-linear], duration: 100ms, easing: linear}\n      - id: names-in-another-view\n        view: unrelated\n        actions:\n          - reveal: [linear, capture-payment-calls-linear]\n",
    );
    let drawing = br#"<mxfile><diagram name="Page-1"><mxGraphModel><root>
<mxCell id="0"/><mxCell id="1" parent="0"/>
<mxCell id="linear" value="Linear" vertex="1" parent="1"><mxGeometry x="0" y="0" width="100" height="80" as="geometry"/></mxCell>
<mxCell id="capture-payment-calls-linear" value="Relation" vertex="1" parent="1"><mxGeometry x="200" y="0" width="100" height="80" as="geometry"/></mxCell>
</root></mxGraphModel></diagram></mxfile>"#
        .to_vec();
    let compilation = lcl::compile_in(
        &source,
        &Files(vec![
            (PATH, renamed_layer.into()),
            ("unrelated.drawio", drawing),
        ]),
    );
    assert!(
        compilation
            .diagnostics
            .iter()
            .all(|diagnostic| diagnostic.severity != Severity::Error),
        "{:?}",
        compilation.diagnostics
    );
    let plan = compilation.plan.expect("a plan");
    let get = plan
        .model
        .entities
        .iter()
        .find(|entity| entity.id == "get-payment")
        .expect("the receiving entity stays");
    assert_eq!(
        get.evidence,
        [
            "openapi-get-payments-id",
            "src-payments-capture-payment",
            "src-payments-linear"
        ]
    );
    assert!(
        plan.model
            .entities
            .iter()
            .any(|entity| entity.id == "linear"),
        "merging boxes does not delete the discovered entity"
    );
    assert!(
        plan.model
            .relations
            .iter()
            .any(|relation| relation.id == "capture-payment-calls-linear"),
        "merging boxes does not delete the discovered relation and its evidence"
    );
    let shown: Vec<&str> = plan.views[0]
        .appearances
        .iter()
        .map(|appearance| appearance.name.as_str())
        .collect();
    assert_eq!(shown, ["get-payment"]);
    assert_eq!(
        plan.views[0].appearances[0]
            .properties
            .iter()
            .find(|(key, _)| key == "text")
            .map(|(_, value)| value),
        Some(&lcl::lowering::PropertyValue::Text(
            "GET /payments/{id}".to_owned()
        ))
    );
    let authored_story = serde_json::to_value(&plan.stories[0])
        .expect("the authored story serializes")
        .to_string();
    assert!(authored_story.contains("get-payment"), "{authored_story}");
    assert!(
        authored_story.contains("\"easing\":\"linear\""),
        "an easing equal to an entity is not redirected: {authored_story}"
    );
    assert_eq!(
        authored_story
            .matches("capture-payment-calls-linear")
            .count(),
        1,
        "the drawing part in another view keeps the internal relation's name: {authored_story}"
    );
    assert_eq!(
        authored_story.matches("\"linear\"").count(),
        2,
        "the easing and the drawing part in another view keep their name: {authored_story}"
    );
    let generated_story = serde_json::to_value(&plan.stories[1])
        .expect("the generated story serializes")
        .to_string();
    assert!(!generated_story.contains("linear"), "{generated_story}");
    assert!(generated_story.contains("get-payment"), "{generated_story}");
}

#[test]
fn a_merge_target_must_be_a_different_generated_entity() {
    for (target, message) in [
        (
            "ghost",
            "No generated layer has the merge target entity `ghost`.",
        ),
        (
            "capture-payment",
            "The entity `capture-payment` cannot merge into itself.",
        ),
    ] {
        let source = author(&format!(
            "overrides:\n  model:\n    entities:\n      - {{id: capture-payment, merge-into: {target}}}\n"
        ));
        let compilation = lcl::compile_in(&source, &Files(vec![(PATH, layer().into())]));
        assert_eq!(compilation.diagnostics[0].code, "LCL-R050");
        assert_eq!(compilation.diagnostics[0].message, message);
    }
}

#[test]
fn merged_entities_cannot_form_a_cycle() {
    let source = author(
        "overrides:\n  model:\n    entities:\n      - {id: capture-payment, merge-into: authorize-payment}\n      - {id: authorize-payment, merge-into: capture-payment}\n",
    );
    let compilation = lcl::compile_in(&source, &Files(vec![(PATH, layer().into())]));
    assert!(compilation.plan.is_none());
    assert!(compilation.diagnostics.iter().all(|diagnostic| {
        diagnostic.code == "LCL-R050" && diagnostic.message.contains("reaches a cycle")
    }));
}

#[test]
fn overrides_with_no_layer_name_nothing() {
    let source = "lcl: 1.0\ndocument: {id: x, title: y}\noverrides:\n  model:\n    entities:\n      - {id: ghost, title: Ghost}\n";
    let compilation = lcl::compile(source);
    assert_eq!(compilation.diagnostics.len(), 1);
    assert_eq!(compilation.diagnostics[0].code, "LCL-R050");
}

#[test]
fn a_document_without_layers_compiles_as_before() {
    let source = "lcl: 1.0\ndocument: {id: x, title: y}\n";
    assert!(lcl::compile(source).diagnostics.is_empty());
}

#[test]
fn a_layer_of_xml_and_one_of_yaml_give_the_same_plan() {
    let source = author(
        "overrides:\n  model:\n    entities:\n      - {id: capture-payment, title: Capture the payment}\n",
    );
    let in_xml = lcl::compile_in(&source, &Files(vec![(XML_PATH, XML_LAYER.into())]));
    let in_yaml = lcl::compile_in(&source, &Files(vec![(PATH, layer().into())]));
    assert!(in_xml.diagnostics.is_empty(), "{:?}", in_xml.diagnostics);
    assert_eq!(
        in_xml.plan.expect("a plan").to_json(),
        in_yaml.plan.expect("a plan").to_json()
    );
    // A text of YAML under the name of XML is read as the name says, and refused.
    let misnamed = lcl::compile_in(&source, &Files(vec![(XML_PATH, layer().into())]));
    assert_eq!(misnamed.diagnostics[0].code, "LCL-R049");
    assert!(
        misnamed.diagnostics[0].message.contains("LCL-P018"),
        "{}",
        misnamed.diagnostics[0].message
    );
}
