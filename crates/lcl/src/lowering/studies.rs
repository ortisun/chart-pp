//! Typed studies attached to a canvas. The compiler checks the input and units before
//! the player samples the signals. Only data crosses the plan boundary.
use super::{Diagnostic, JsonSchema, Node, Serialize, list, number, text};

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

pub(crate) fn check(root: &Node) -> Vec<Diagnostic> {
    let signals = root.get("model").map_or(&[][..], |m| list(m, "signals"));
    let input = |name: &str| {
        signals.iter().any(|s| {
            text(s, "id") == Some(name) && s.get("initial").is_some() && s.get("value").is_none()
        })
    };
    let mut diagnostics = vec![];
    for view in list(root, "views") {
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
