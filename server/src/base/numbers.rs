//! Sums and rounding that do not drift with the order or number of values.

/// A sum that carries the part lost to rounding along (Neumaier), so 0.1 ten times is 1.
pub fn sum(values: impl IntoIterator<Item = f64>) -> f64 {
    let (mut total, mut lost) = (0.0_f64, 0.0_f64);
    for value in values {
        let next = total + value;
        lost += if total.abs() >= value.abs() {
            (total - next) + value
        } else {
            (value - next) + total
        };
        total = next;
    }
    if lost != 0.0 && lost.is_finite() {
        total + lost
    } else {
        total
    }
}

pub fn mean(values: &[f64]) -> Option<f64> {
    (!values.is_empty()).then(|| sum(values.iter().copied()) / values.len() as f64)
}

/// To whole numbers, a half going to the even side.
pub fn rounded(value: f64) -> i64 {
    value.round_ties_even() as i64
}

/// To `digits` decimals, judged on the exact value (so 2.675 gives 2.67).
pub fn fixed(value: f64, digits: usize) -> f64 {
    format!("{value:.digits$}").parse().unwrap_or(value)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sums_and_rounding() {
        assert_eq!(sum([0.1; 10]), 1.0);
        assert_eq!(sum([]), 0.0);
        assert_eq!(rounded(0.5), 0);
        assert_eq!(rounded(1.5), 2);
        assert_eq!(fixed(2.675, 2), 2.67);
        assert_eq!(fixed(0.5, 0), 0.0);
    }
}
