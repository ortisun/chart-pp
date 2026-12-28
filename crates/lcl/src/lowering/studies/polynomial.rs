//! Canonical nonzero terms. A gap between powers costs no storage or multiplication.
//! A single budget covers the curve, its translation and every proof on the canvas.
use std::collections::BTreeMap;

use crate::expression::Expression;

const MAX_TERMS: usize = 1024;
const MAX_POWER: u64 = (1 << 53) - 1;

#[derive(Clone, Debug, Default, PartialEq)]
pub(super) struct Polynomial(BTreeMap<u64, f64>);

pub(super) struct Budget(usize);

impl Budget {
    pub(super) fn new() -> Self {
        Self(1 << 20)
    }
}

impl Polynomial {
    fn add_term(&mut self, power: u64, value: f64) -> Option<()> {
        let sum = self.coefficient(power) + value;
        if !sum.is_finite() || power > MAX_POWER {
            return None;
        }
        if sum == 0.0 {
            self.0.remove(&power);
        } else {
            self.0.insert(power, sum);
        }
        (self.0.len() <= MAX_TERMS).then_some(())
    }

    fn constant(value: f64) -> Option<Self> {
        let mut out = Self::default();
        out.add_term(0, value)?;
        Some(out)
    }

    fn scalar(&self) -> Option<f64> {
        self.0
            .last_key_value()
            .is_none_or(|(&power, _)| power == 0)
            .then(|| self.coefficient(0))
    }

    fn coefficient(&self, power: u64) -> f64 {
        self.0.get(&power).copied().unwrap_or_default()
    }

    fn product(&self, other: &Self, budget: &mut Budget) -> Option<Self> {
        budget.0 = budget.0.checked_sub(self.0.len() * other.0.len())?;
        let mut out = Self::default();
        for (&i, &a) in &self.0 {
            for (&j, &b) in &other.0 {
                let product = a * b;
                // Underflow must not turn a nonzero term into a proved zero.
                if product == 0.0 {
                    return None;
                }
                out.add_term(i + j, product)?;
            }
        }
        Some(out)
    }

    fn power(mut self, mut n: u64, budget: &mut Budget) -> Option<Self> {
        let mut result = Self::constant(1.0)?;
        while n > 0 {
            if n % 2 == 1 {
                result = result.product(&self, budget)?;
            }
            n >>= 1;
            if n > 0 {
                self = self.product(&self, budget)?;
            }
        }
        Some(result)
    }

    pub(super) fn read(
        expression: &Expression,
        variable: &str,
        budget: &mut Budget,
    ) -> Option<Self> {
        Self::substitute(expression, variable, 0.0, budget)
    }

    // Only exactly representable integer exponents may cross the JSON boundary.
    #[allow(
        clippy::cast_possible_truncation,
        clippy::cast_sign_loss,
        clippy::cast_precision_loss
    )]
    fn substitute(
        expression: &Expression,
        variable: &str,
        offset: f64,
        budget: &mut Budget,
    ) -> Option<Self> {
        match expression {
            Expression::Number { number } => Self::constant(*number),
            Expression::Signal { signal } if signal == variable => {
                let mut x = Self::constant(offset)?;
                x.add_term(1, 1.0)?;
                Some(x)
            }
            Expression::Apply { op, args } if op == "neg" && args.len() == 1 => {
                let mut out = Self::substitute(&args[0], variable, offset, budget)?;
                for value in out.0.values_mut() {
                    *value = -*value;
                }
                Some(out)
            }
            Expression::Apply { op, args } if args.len() == 2 => {
                let mut left = Self::substitute(&args[0], variable, offset, budget)?;
                let right = Self::substitute(&args[1], variable, offset, budget)?;
                match op.as_str() {
                    "+" | "-" => {
                        for (degree, value) in right.0 {
                            left.add_term(degree, if op == "+" { value } else { -value })?;
                        }
                        Some(left)
                    }
                    "*" => left.product(&right, budget),
                    "/" => {
                        let divisor = right.scalar()?;
                        if divisor == 0.0 {
                            return None;
                        }
                        for value in left.0.values_mut() {
                            *value /= divisor;
                            if !value.is_finite() || *value == 0.0 {
                                return None;
                            }
                        }
                        Some(left)
                    }
                    "^" => {
                        let exponent = right.scalar()?;
                        if exponent.fract() != 0.0 || !(0.0..=MAX_POWER as f64).contains(&exponent)
                        {
                            return None;
                        }
                        left.power(exponent as u64, budget)
                    }
                    _ => None,
                }
            }
            _ => None,
        }
    }

    // Translate by Horner's rule over gaps. At the origin no expansion is needed.
    fn rise(&self, point: f64, budget: &mut Budget) -> Option<Self> {
        let mut result = if point == 0.0 {
            self.clone()
        } else {
            let mut shift = Self::constant(point)?;
            shift.add_term(1, 1.0)?;
            let mut out = Self::default();
            let mut previous = 0;
            for (&degree, &value) in self.0.iter().rev() {
                if previous > degree {
                    let factor = shift.clone().power(previous - degree, budget)?;
                    out = out.product(&factor, budget)?;
                }
                out.add_term(0, value)?;
                previous = degree;
            }
            if previous > 0 {
                out = out.product(&shift.power(previous, budget)?, budget)?;
            }
            out
        };
        result.0.remove(&0);
        Some(result)
    }

    fn slope(&self) -> Self {
        Self(
            self.0
                .range(1..)
                .map(|(&power, &value)| (power - 1, value))
                .collect(),
        )
    }

    pub(super) fn close_to(&self, other: &Self) -> bool {
        self.0.keys().chain(other.0.keys()).all(|&power| {
            let actual = self.coefficient(power);
            let expected = other.coefficient(power);
            let scale = actual.abs().max(expected.abs()).max(1.0);
            (actual - expected).abs() <= 64.0 * f64::EPSILON * scale
        })
    }

    // Bound the function and its derivative across the entire domain, including
    // intermediate powers. The player checks the same envelope before sampling.
    #[allow(clippy::cast_precision_loss)]
    pub(super) fn fits(&self, domain: [f64; 2]) -> bool {
        let radius = domain[0].abs().max(domain[1].abs()).max(1.0);
        let mut bound = 0.0;
        for (&degree, &coefficient) in &self.0 {
            if coefficient.abs() > 1e9 {
                return false;
            }
            let power = degree as f64;
            bound += coefficient.abs() * radius.powf(power) * power.max(1.0);
        }
        bound.is_finite()
    }

    // Keep the existing dense form for small curves, including the zero polynomial.
    pub(super) fn encode(self) -> (Vec<f64>, Vec<(u64, f64)>) {
        let degree = self.0.last_key_value().map_or(0, |(&power, _)| power);
        if degree >= MAX_TERMS as u64 || (degree > 32 && degree > 2 * self.0.len() as u64) {
            (vec![], self.0.into_iter().collect())
        } else {
            (
                (0..=degree).map(|power| self.coefficient(power)).collect(),
                vec![],
            )
        }
    }
}

// Work in h by default. When expanding (p+h)^n would exceed the term budget,
// keep the curve in x and substitute h = x-p into the authored identity instead.
pub(super) struct Proof {
    rise: Polynomial,
    offset: f64,
}

impl Proof {
    pub(super) fn new(curve: &Polynomial, point: f64, budget: &mut Budget) -> Option<Self> {
        if point == 0.0
            || curve
                .0
                .last_key_value()
                .is_none_or(|(&degree, _)| degree < MAX_TERMS as u64)
        {
            return Some(Self {
                rise: curve.rise(point, budget)?,
                offset: 0.0,
            });
        }
        let mut rise = curve.clone();
        rise.0.remove(&0);
        let base = Polynomial::constant(point)?;
        for (&degree, &value) in curve.0.range(1..) {
            let at = base.clone().power(degree, budget)?.scalar()?;
            if value * at == 0.0 {
                return None;
            }
            rise.add_term(0, -value * at)?;
        }
        Some(Self {
            rise,
            offset: -point,
        })
    }

    pub(super) fn check(
        &self,
        tree: &Expression,
        variable: &str,
        target: &str,
        budget: &mut Budget,
    ) -> Option<&'static str> {
        // An explicitly conditional quotient may keep its final division by h.
        if target == "slope"
            && let Expression::Apply { op, args } = tree
            && op == "/"
            && let [numerator, Expression::Signal { signal }] = args.as_slice()
            && signal == variable
        {
            let numerator = Polynomial::substitute(numerator, variable, self.offset, budget)?;
            return Some(super::formula_status(&numerator, &self.rise, target));
        }
        let mut actual = Polynomial::substitute(tree, variable, self.offset, budget)?;
        if target == "slope" {
            if self.offset == 0.0 {
                return Some(super::formula_status(&actual, &self.rise.slope(), target));
            }
            let mut h = Polynomial::constant(self.offset)?;
            h.add_term(1, 1.0)?;
            actual = actual.product(&h, budget)?;
        }
        Some(super::formula_status(&actual, &self.rise, target))
    }
}

#[cfg(test)]
mod tests {
    use super::super::formula_status;
    use super::{Budget, Polynomial};
    use crate::expression::Binding;

    fn read(text: &str) -> Polynomial {
        Polynomial::read(&Binding::of(text).unwrap().tree, "x", &mut Budget::new()).unwrap()
    }

    #[test]
    fn exact_numerical_and_false_identities_have_different_statuses() {
        let expected = read("=x + x^64 / 2");
        assert_eq!(formula_status(&expected, &expected, "rise"), "verified");
        assert_eq!(
            formula_status(&read("=x + x^64 * 0.500000000000001"), &expected, "rise"),
            "numerical"
        );
        assert_eq!(
            formula_status(&read("=x + x^64 * 0.5000000005"), &expected, "rise"),
            "unverified"
        );
        assert_eq!(
            formula_status(&read("=x + x^65 / 2"), &expected, "rise"),
            "unverified"
        );
    }

    #[test]
    fn translate_powers_and_cancel_the_constant_before_dividing() {
        let rise = read("=x^12 + 2*x^3 + 3")
            .rise(-1.0, &mut Budget::new())
            .unwrap();
        assert_eq!(rise, read("=(x - 1)^12 + 2*(x - 1)^3 + 1"));
        assert_eq!(rise.slope().coefficient(0).to_bits(), (-6.0_f64).to_bits());
        assert_eq!(read("=x^12 - x^12").encode(), (vec![0.0], vec![]));
        assert_eq!(read("=x^0"), read("=1"));
        assert_eq!(read("=(x^1000)^1000"), read("=x^1000000"));
        assert!(read("=x^1000000").rise(1.0, &mut Budget::new()).is_none());
        assert!(read("=1 + x").power(10, &mut Budget(2)).is_none());
    }
}
