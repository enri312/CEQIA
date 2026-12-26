//! Bounded procedures for generated exercises only. Never execute model text.
use super::model::Lesson;
use serde::{Deserialize, Serialize};

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(super) enum Method {
    Precedence,
    Mean,
    Median,
    Truth,
    Contraposition,
    Argument,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(super) struct Solution {
    pub(super) method: Method,
    pub(super) work: String,
}

fn list(question: &str, prefix: &str) -> Option<[usize; 4]> {
    let raw = question.strip_prefix(prefix)?.strip_suffix("]?")?;
    let items = raw
        .split(", ")
        .map(str::parse::<usize>)
        .collect::<Result<Vec<_>, _>>()
        .ok()?;
    items.try_into().ok()
}

pub(super) fn solve(task: &Lesson, remembered: Option<Method>) -> Option<Solution> {
    use Method::*;
    let required = match task.id.as_str() {
        "arithmetic-1" => Precedence,
        "statistics-1" => Mean,
        "statistics-2" => Median,
        "logic-2" => Truth,
        "logic-3" => Contraposition,
        "critical-thinking-2" => Argument,
        _ => return None,
    };
    let method = remembered.unwrap_or(required);
    if method != required {
        return None;
    }
    let q = task.question.as_str();
    let (steps, work) = match method {
        Precedence => {
            let (x, factors) = q
                .strip_prefix("¿Cuánto vale ")?
                .strip_suffix('?')?
                .split_once(" + ")?;
            let (y, z) = factors.split_once(" × ")?;
            let product = y.parse::<usize>().ok()?.checked_mul(z.parse().ok()?)?;
            let result = x.parse::<usize>().ok()?.checked_add(product)?;
            (
                vec![product, result],
                format!("{y} × {z} = {product}, {x} + {product} = {result}"),
            )
        }
        Mean => {
            let data = list(q, "¿Cuál es la media de [")?;
            let total = data.iter().copied().try_fold(0usize, usize::checked_add)?;
            if total % data.len() != 0 {
                return None;
            }
            let value = total / data.len();
            (
                vec![total, data.len(), value],
                format!("{data:?} → {total} ÷ 4 = {value}"),
            )
        }
        Median => {
            let mut data = list(q, "¿Cuál es la mediana de [")?;
            data.sort_unstable();
            let sum = data[1].checked_add(data[2])?;
            if sum % 2 != 0 {
                return None;
            }
            let value = sum / 2;
            let mut steps = data.to_vec();
            steps.push(value);
            (
                steps,
                format!("{data:?} → ({} + {}) ÷ 2 = {value}", data[1], data[2]),
            )
        }
        Truth => {
            let (p, q) = q
                .strip_prefix("P es ")?
                .strip_suffix(
                    ". En ese orden, ¿qué valores tienen la conjunción y la disyunción inclusiva?",
                )?
                .split_once(" y Q es ")?;
            let bit = |s| match s {
                "verdadera" => Some(1usize),
                "falsa" => Some(0),
                _ => None,
            };
            let (p, q) = (bit(p)?, bit(q)?);
            (
                vec![p, q, p.min(q), p.max(q)],
                format!(
                    "P={p}, Q={q} → conjunción {}, disyunción {}",
                    p.min(q),
                    p.max(q)
                ),
            )
        }
        Contraposition => {
            let (a, b) = q
                .strip_prefix("¿Cuál es la contraposición de «si ")?
                .strip_suffix("»?")?
                .split_once(" entonces ")?;
            (vec![], format!("Si no {b} entonces no {a}"))
        }
        Argument => {
            let (text, role) = q
                .strip_prefix("En el argumento «")?
                .split_once("», ¿cuál es la ")?;
            let answer = match role {
                "premisa expresada?" => text.split_once(" porque ")?.1,
                "conclusión expresada?" => text.split_once(", por eso ")?.1,
                _ => return None,
            };
            (vec![], answer.to_owned())
        }
    };
    // Compute from the question first. The independent generator's key is only a check.
    let verified = match &task.steps {
        Some((_, expected)) if method == Median && expected.len() == 1 => {
            steps.last() == expected.first()
        }
        Some((_, expected)) => steps == *expected,
        None => {
            task.exact_text
                && steps.is_empty()
                && task.options.get(task.correct_option) == Some(&work)
        }
    };
    verified.then_some(Solution { method, work })
}
