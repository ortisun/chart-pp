//! Typed studies attached to a canvas. The compiler checks the input and units before
//! the player samples the signals. Only data crosses the plan boundary.
use std::collections::{BTreeMap, BTreeSet};

use super::{Diagnostic, JsonSchema, Node, Serialize, list, number, text};
use crate::expression::Binding;

mod polynomial;
use polynomial::{Budget, Polynomial, Proof};

/// A declarative mathematics canvas made from the official `lonely-chart/math` components.
#[derive(Clone, Debug, PartialEq, Serialize, JsonSchema)]
pub struct Math {
    /// Coordinate axes.
    pub axes: MathAxes,
    /// The function plotted on the axes.
    pub function: MathFunction,
    /// The secant driven by an input signal.
    pub secant: MathSecant,
    /// The number that reads the secant's slope.
    pub number: MathNumber,
    /// Formula stages with stable occurrence identifiers.
    pub formulas: Vec<MathFormula>,
}

/// Coordinate ranges and the rectangle in which they are drawn.
#[derive(Clone, Debug, PartialEq, Serialize, JsonSchema)]
pub struct MathAxes {
    /// Entity identifier.
    pub id: String,
    /// Lowest value, highest value and tick interval of x.
    pub x: [f64; 3],
    /// Lowest value, highest value and tick interval of y.
    pub y: [f64; 3],
    /// Top-left corner in scene units.
    pub at: [f64; 2],
    /// Width and height in scene units.
    pub size: [f64; 2],
}

/// One bounded polynomial function of one variable.
#[derive(Clone, Debug, PartialEq, Serialize, JsonSchema)]
pub struct MathFunction {
    /// Entity identifier.
    pub id: String,
    /// Identifier of its axes.
    pub on: String,
    /// Bound variable.
    pub variable: String,
    /// Source expression and tree. Playback uses the checked coefficients.
    pub value: Binding,
    /// Coefficients from the constant upward, empty for a sparse polynomial.
    pub coefficients: Vec<f64>,
    /// Nonzero (power, coefficient) pairs in strictly ascending order, only for sparse curves.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub sparse: Vec<(u64, f64)>,
    /// Lowest and highest sampled input.
    pub domain: [f64; 2],
    /// Label beside the curve.
    pub label: String,
}

/// A secant that becomes the limiting tangent at a zero run.
#[derive(Clone, Debug, PartialEq, Serialize, JsonSchema)]
pub struct MathSecant {
    /// Entity identifier.
    pub id: String,
    /// Identifier of the axes.
    pub on: String,
    /// Identifier of the function.
    pub curve: String,
    /// Input at which the derivative is studied.
    pub at: f64,
    /// Input signal for the horizontal displacement.
    pub run: String,
    /// Input signal that chooses the formula stage.
    pub stage: String,
}

/// A numeric readout of another mathematical object.
#[derive(Clone, Debug, PartialEq, Serialize, JsonSchema)]
pub struct MathNumber {
    /// Entity identifier.
    pub id: String,
    /// Mathematical object whose value it shows.
    pub source: String,
    /// Words before the number.
    pub prefix: String,
    /// Decimal places from zero through six.
    pub decimals: u8,
}

/// A displayed formula, its identified terms and the compiler's check.
#[derive(Clone, Debug, PartialEq, Serialize, JsonSchema)]
#[serde(rename_all = "camelCase")]
pub struct MathFormula {
    /// Entity identifier.
    pub id: String,
    /// Formula stage from zero through seven.
    pub stage: u8,
    /// Name of the checker that produced `status`.
    pub checker: String,
    /// `rise` or `slope`, the polynomial this formula is equivalent to.
    pub equivalent_to: String,
    /// Expression assembled from the identified terms and checked by the compiler.
    pub value: Binding,
    /// `verified`, `conditional`, `numerical` or `unverified`.
    pub status: String,
    /// Condition of a conditional step.
    pub condition: Option<String>,
    /// Displayed terms in order.
    pub terms: Vec<MathTerm>,
}

/// One occurrence of a term in a formula.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, JsonSchema)]
pub struct MathTerm {
    /// Identifier that survives a morph between formulas.
    pub id: String,
    /// Text drawn for this occurrence.
    pub text: String,
}

/// A quadratic at one point, driven by the run and the derivation stage.
#[derive(Clone, Debug, PartialEq, Serialize, JsonSchema)]
pub struct Derivative {
    /// Input signal for the horizontal displacement.
    pub run: String,
    /// Signal for expansion and cancellation.
    pub stage: String,
    /// Coefficient of x squared.
    pub coefficient: f64,
    /// Fixed abscissa of the secant.
    pub point: f64,
}

/// A synthetic market clock, provenance and execution assumptions.
#[derive(Clone, Debug, PartialEq, Serialize, JsonSchema)]
pub struct Market {
    /// Input signal counting completed candles.
    pub clock: String,
    /// Instrument.
    pub instrument: String,
    /// Venue.
    pub venue: String,
    /// Currency.
    pub currency: String,
    /// Zone.
    pub zone: String,
    /// Calendar.
    pub calendar: String,
    /// Seconds per candle.
    pub interval: f64,
    /// License.
    pub license: String,
    /// Only explicitly synthetic data is supported.
    pub source: String,
    /// Distance to the stop.
    pub risk: f64,
    /// Distance to the target.
    pub reward: f64,
    /// Fee per fill.
    pub fee: f64,
    /// Adverse price movement per fill.
    pub slippage: f64,
    /// Candles in strictly increasing time order.
    pub candles: Vec<Candle>,
}

/// A completed price interval, identified by its closing Unix second.
#[derive(Clone, Debug, PartialEq, Serialize, JsonSchema)]
pub struct Candle {
    /// UTC closing time in seconds.
    pub time: f64,
    /// Open.
    pub open: f64,
    /// High.
    pub high: f64,
    /// Low.
    pub low: f64,
    /// Close.
    pub close: f64,
}

fn value(node: &Node, key: &str) -> f64 {
    node.get(key).and_then(number).unwrap_or(f64::NAN)
}
fn whole_u8(node: &Node, key: &str) -> Option<u8> {
    let value = node.get(key).and_then(number)?;
    (0..=u8::MAX).find(|candidate| (value - f64::from(*candidate)).abs() < f64::EPSILON)
}
fn word(node: &Node, key: &str) -> String {
    text(node, key).unwrap_or_default().into()
}
pub(super) fn derivative(n: &Node) -> Derivative {
    Derivative {
        run: word(n, "run"),
        stage: word(n, "stage"),
        coefficient: value(n, "coefficient"),
        point: value(n, "point"),
    }
}
pub(super) fn market(n: &Node) -> Market {
    Market {
        clock: word(n, "clock"),
        instrument: word(n, "instrument"),
        venue: word(n, "venue"),
        currency: word(n, "currency"),
        zone: word(n, "zone"),
        calendar: word(n, "calendar"),
        interval: value(n, "interval"),
        license: word(n, "license"),
        source: word(n, "source"),
        risk: value(n, "risk"),
        reward: value(n, "reward"),
        fee: value(n, "fee"),
        slippage: value(n, "slippage"),
        candles: list(n, "candles")
            .iter()
            .map(|bar| Candle {
                time: value(bar, "time"),
                open: value(bar, "open"),
                high: value(bar, "high"),
                low: value(bar, "low"),
                close: value(bar, "close"),
            })
            .collect(),
    }
}

fn words(node: &Node, key: &str) -> Vec<String> {
    list(node, key)
        .iter()
        .filter_map(Node::scalar)
        .map(|word| word.value.clone())
        .collect()
}

fn figures<const N: usize>(node: &Node, key: &str) -> Option<[f64; N]> {
    list(node, key)
        .iter()
        .map(number)
        .collect::<Option<Vec<_>>>()?
        .try_into()
        .ok()
}

fn formula_status(actual: &Polynomial, expected: &Polynomial, equivalent_to: &str) -> &'static str {
    if actual == expected {
        if equivalent_to == "slope" {
            "conditional"
        } else {
            "verified"
        }
    } else if actual.close_to(expected) {
        "numerical"
    } else {
        "unverified"
    }
}

/// Lower the official math components of one view. A partial set gives no plan and is
/// reported by [`check`].
pub(super) fn math(root: &Node, view: &Node) -> Option<Math> {
    let entities: BTreeMap<&str, &str> = list(root.get("model")?, "entities")
        .iter()
        .filter_map(|entity| Some((text(entity, "id")?, text(entity, "component")?)))
        .collect();
    let appearances: BTreeMap<&str, &Node> = list(view, "appearances")
        .iter()
        .filter_map(|appearance| Some((text(appearance, "entity")?, appearance)))
        .collect();
    let typed: Vec<(&str, &str, &Node)> = entities
        .iter()
        .filter_map(|(&id, &component)| Some((id, component, *appearances.get(id)?)))
        .collect();
    let one = |component: &str| {
        typed
            .iter()
            .find(|(_, found, _)| *found == component)
            .map(|(id, _, node)| (*id, *node))
    };
    let (axes_id, axes) = one("math.axes")?;
    let (function_id, function) = one("math.function")?;
    let (secant_id, secant) = one("math.secant")?;
    let (number_id, number_node) = one("math.number")?;
    let variable = text(function, "variable")?;
    let binding = Binding::of(text(function, "curve")?)?;
    let mut budget = Budget::new();
    let curve = Polynomial::read(&binding.tree, variable, &mut budget)?;
    let domain = figures(function, "domain")?;
    if !curve.fits(domain) {
        return None;
    }
    let proof = Proof::new(&curve, value(secant, "at-x"), &mut budget)?;
    let (coefficients, sparse) = curve.encode();
    let run = word(secant, "run");
    let formulas = checked_formulas(&typed, &run, &proof, &mut budget)?;
    Some(Math {
        axes: MathAxes {
            id: axes_id.to_owned(),
            x: figures(axes, "x-range")?,
            y: figures(axes, "y-range")?,
            at: figures(axes, "at")?,
            size: figures(axes, "size")?,
        },
        function: MathFunction {
            id: function_id.to_owned(),
            on: word(function, "on"),
            variable: variable.to_owned(),
            value: binding,
            coefficients,
            sparse,
            domain,
            label: word(function, "label"),
        },
        secant: MathSecant {
            id: secant_id.to_owned(),
            on: word(secant, "on"),
            curve: word(secant, "curve-ref"),
            at: value(secant, "at-x"),
            run,
            stage: word(secant, "stage"),
        },
        number: MathNumber {
            id: number_id.to_owned(),
            source: word(number_node, "source"),
            prefix: word(number_node, "prefix"),
            decimals: whole_u8(number_node, "decimals")?,
        },
        formulas,
    })
}

fn checked_formulas(
    typed: &[(&str, &str, &Node)],
    run: &str,
    proof: &Proof,
    budget: &mut Budget,
) -> Option<Vec<MathFormula>> {
    let nodes = typed
        .iter()
        .filter(|(_, component, _)| *component == "math.formula");
    if !(1..=8).contains(&nodes.clone().count()) {
        return None;
    }
    let mut formulas: Vec<MathFormula> = nodes
        .map(|(id, _, formula)| {
            let terms = words(formula, "terms");
            let ids = words(formula, "term-ids");
            if ids.len() != terms.len() || !(1..=24).contains(&terms.len()) {
                return None;
            }
            let condition = text(formula, "condition").map(str::to_owned);
            let value = Binding::of(&format!("={}", terms.join(" ")))?;
            let equivalent_to = text(formula, "equivalent-to")?;
            let status = proof.check(&value.tree, run, equivalent_to, budget)?;
            Some(MathFormula {
                id: (*id).to_owned(),
                stage: whole_u8(formula, "formula-stage")?,
                checker: text(formula, "checker")?.to_owned(),
                equivalent_to: equivalent_to.to_owned(),
                value,
                status: status.to_owned(),
                condition,
                terms: ids
                    .into_iter()
                    .zip(terms)
                    .map(|(id, text)| MathTerm { id, text })
                    .collect(),
            })
        })
        .collect::<Option<_>>()?;
    formulas.sort_by_key(|formula| formula.stage);
    Some(formulas)
}

fn valid_series(m: &Market) -> bool {
    (4..=120).contains(&m.candles.len())
        && (1.0..=86400.0).contains(&m.interval)
        && m.interval.fract() == 0.0
        && [m.risk, m.reward].iter().all(|v| *v > 0.0 && *v <= 1e6)
        && [m.fee, m.slippage].iter().all(|v| (0.0..=1e6).contains(v))
        && [
            &m.instrument,
            &m.venue,
            &m.currency,
            &m.calendar,
            &m.license,
        ]
        .iter()
        .all(|s| !s.trim().is_empty() && s.chars().count() <= 32)
        && m.candles.iter().all(|bar| {
            (0.0..=253_402_300_799.0).contains(&bar.time)
                && bar.time.fract() == 0.0
                && bar.low > 0.0
                && bar.high <= 1e9
                && bar.high >= bar.low
                && (bar.low..=bar.high).contains(&bar.open)
                && (bar.low..=bar.high).contains(&bar.close)
        })
        && m.candles
            .windows(2)
            .all(|w| (w[1].time - w[0].time - m.interval).abs() < f64::EPSILON)
}

#[allow(clippy::too_many_lines)]
pub(crate) fn check(root: &Node) -> Vec<Diagnostic> {
    let signals = root.get("model").map_or(&[][..], |m| list(m, "signals"));
    let input = |name: &str| {
        signals.iter().any(|s| {
            text(s, "id") == Some(name) && s.get("initial").is_some() && s.get("value").is_none()
        })
    };
    let input_range = |name: &str| {
        signals
            .iter()
            .find(|signal| text(signal, "id") == Some(name))
            .and_then(|signal| figures::<2>(signal, "range"))
    };
    let mut diagnostics = vec![];
    for view in list(root, "views") {
        let entities: BTreeMap<&str, &str> = list(root.get("model").unwrap_or(root), "entities")
            .iter()
            .filter_map(|entity| Some((text(entity, "id")?, text(entity, "component")?)))
            .collect();
        let math_nodes: Vec<&Node> = list(view, "appearances")
            .iter()
            .filter(|appearance| {
                text(appearance, "entity")
                    .and_then(|id| entities.get(id))
                    .is_some_and(|component| component.starts_with("math."))
            })
            .collect();
        if !math_nodes.is_empty() {
            let math = math(root, view);
            #[cfg(test)]
            let _ = &math;
            let counts = ["axes", "function", "secant", "number"].map(|kind| {
                math_nodes
                    .iter()
                    .filter(|appearance| {
                        text(appearance, "entity")
                            .and_then(|id| entities.get(id))
                            .is_some_and(|component| *component == format!("math.{kind}"))
                    })
                    .count()
            });
            let valid = math.as_ref().is_some_and(|study| {
                counts == [1, 1, 1, 1]
                    && (1..=8).contains(&study.formulas.len())
                    && study.formulas.iter().enumerate().all(|(index, formula)| {
                        formula.stage as usize == index
                            && (1..=24).contains(&formula.terms.len())
                            && formula
                                .terms
                                .iter()
                                .map(|term| term.id.as_str())
                                .collect::<BTreeSet<_>>()
                                .len()
                                == formula.terms.len()
                            && ((formula.equivalent_to == "rise"
                                && formula.condition.is_none()
                                && matches!(formula.status.as_str(), "verified" | "numerical"))
                                || (formula.equivalent_to == "slope"
                                    && formula
                                        .condition
                                        .as_deref()
                                        .is_some_and(|condition| !condition.trim().is_empty())
                                    && matches!(
                                        formula.status.as_str(),
                                        "conditional" | "numerical"
                                    )))
                    })
                    && input(&study.secant.run)
                    && input(&study.secant.stage)
                    && study.secant.run != study.secant.stage
                    && input_range(&study.secant.run).is_some_and(|range| {
                        range[0] >= 0.0
                            && range[0] < range[1]
                            && range[1] <= study.function.domain[1] - study.secant.at
                    })
                    && input_range(&study.secant.stage).is_some_and(|range| {
                        range[0].abs() < f64::EPSILON
                            && range[1]
                                >= f64::from(
                                    study.formulas.last().map_or(0, |formula| formula.stage),
                                )
                    })
                    && study.function.on == study.axes.id
                    && study.secant.on == study.axes.id
                    && study.secant.curve == study.function.id
                    && study.number.source == study.secant.id
                    && study.number.decimals <= 6
                    && study.axes.x[0] < study.axes.x[1]
                    && study.axes.y[0] < study.axes.y[1]
                    && study.axes.x[2] > 0.0
                    && study.axes.y[2] > 0.0
                    && (study.axes.x[1] - study.axes.x[0]) / study.axes.x[2] <= 256.0
                    && (study.axes.y[1] - study.axes.y[0]) / study.axes.y[2] <= 256.0
                    && study
                        .axes
                        .size
                        .iter()
                        .all(|value| (100.0..=1920.0).contains(value))
                    && study.function.domain[0] < study.function.domain[1]
                    && study.function.domain[0] >= study.axes.x[0]
                    && study.function.domain[1] <= study.axes.x[1]
                    && (study.function.domain[0]..=study.function.domain[1])
                        .contains(&study.secant.at)
            });
            if !valid || view.get("derivative").is_some() || view.get("market").is_some() {
                diagnostics.push(Diagnostic::error(
                    "LCL-R097",
                    view.span,
                    "Use one axes, function, secant and number from `lonely-chart/math`, followed by 1 to 8 formula stages whose identified terms equal the rise or conditional slope. Use nonnegative integer powers, keep each expansion within 1,024 nonzero terms and each axis within 256 tick intervals, and use two distinct bounded inputs.".to_owned(),
                ));
            }
        }
        if let Some(n) = view.get("derivative") {
            let d = derivative(n);
            if !input(&d.run)
                || !input(&d.stage)
                || d.run == d.stage
                || !(0.01..=10.0).contains(&d.coefficient)
                || !(0.0..=2.0).contains(&d.point)
                || view.get("market").is_some()
            {
                diagnostics.push(Diagnostic::error("LCL-R097",n.span,"A derivative needs distinct input signals for run and stage, a coefficient from 0.01 to 10 and a point from 0 to 2. Give the market a separate canvas."));
            }
        }
        if let Some(n) = view.get("market") {
            let m = market(n);
            if !input(&m.clock) || !valid_series(&m) {
                diagnostics.push(Diagnostic::error("LCL-R098",n.span,"Give the market an input clock, short provenance fields, positive risk and reward, nonnegative costs and 4 to 120 valid candles one interval apart."));
            }
        }
    }
    diagnostics
}
