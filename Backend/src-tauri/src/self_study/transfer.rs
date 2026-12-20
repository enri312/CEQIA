//! Apply a currently approved lesson without grading it or changing study history.
use super::read_at;
use crate::tools::arithmetic::fraction;
use std::path::Path;

const CHECK: &str = "No pude comprobar todos los pasos. No confirmo el resultado.";
const DATA: &str = "Necesito una lista JSON de 2 a 64 enteros entre −1000000 y 1000000.";

pub(crate) fn apply(root: &Path, task: &str, data: &str) -> Result<String, String> {
    let id = match task.to_lowercase().as_str() {
        "media" | "promedio" | "media aritmética" => "statistics-1",
        "mediana" => "statistics-2",
        "varianza muestral" => "statistics-3",
        _ => return Err("Elegí media, mediana o varianza muestral.".into()),
    };
    let values = serde_json::from_str::<Vec<i64>>(data).map_err(|_| DATA)?;
    if !(2..=64).contains(&values.len()) || values.iter().any(|v| v.unsigned_abs() > 1_000_000) {
        return Err(DATA.into());
    }
    let lesson = read_at(root)?
        .records
        .into_iter()
        .find(|r| r.lesson_id == id && r.active && r.last_passed)
        .ok_or("La lección solicitada no tiene una aprobación vigente en Autoestudio.")?;
    let xs: Vec<i128> = values.into_iter().map(i128::from).collect();
    let n = xs.len() as i128;
    let sum: i128 = xs.iter().sum();
    let result = match id {
        "statistics-1" => {
            if !balanced(&xs, sum) {
                return Err(CHECK.into());
            }
            format!("Suma: {sum}. Cantidad: {n}. Media: {}.", fraction(sum, n))
        }
        "statistics-2" => {
            let mut sorted = xs.clone();
            sorted.sort_unstable();
            let left = sorted[(xs.len() - 1) / 2];
            let right = sorted[xs.len() / 2];
            for (rank, v) in [((xs.len() - 1) / 2, left), (xs.len() / 2, right)] {
                if xs.iter().filter(|&&x| x < v).count() > rank
                    || xs.iter().filter(|&&x| x <= v).count() <= rank
                {
                    return Err(CHECK.into());
                }
            }
            format!("Orden: {sorted:?}. Mediana: {}.", fraction(left + right, 2))
        }
        _ => {
            let work = Variance::compute(&xs);
            if !work.valid(&xs) {
                return Err(CHECK.into());
            }
            format!("Media: {}. Suma de cuadrados de las desviaciones: {}. Divisor: {}. Varianza muestral: {}.\nComprobación por diferencias entre pares: {} / ({} × {}).",
                fraction(work.sum,n),fraction(work.squares,n*n),work.divisor,fraction(work.numerator,n*n*work.divisor),pairs(&xs),n,work.divisor)
        }
    };
    Ok(format!(
        "{result}\nLección: {} ({id}) · {}.",
        lesson.title, lesson.source_title
    ))
}

fn balanced(xs: &[i128], sum: i128) -> bool {
    xs.iter().map(|x| x * xs.len() as i128 - sum).sum::<i128>() == 0
}

fn pairs(xs: &[i128]) -> i128 {
    xs.iter()
        .enumerate()
        .map(|(i, x)| xs[..i].iter().map(|y| (x - y).pow(2)).sum::<i128>())
        .sum()
}

// Exact fixed denominators n for the mean and n² for squared deviations.
struct Variance {
    sum: i128,
    squares: i128,
    divisor: i128,
    numerator: i128,
}
impl Variance {
    fn compute(xs: &[i128]) -> Self {
        let n = xs.len() as i128;
        let sum = xs.iter().sum::<i128>();
        let squares = xs.iter().map(|x| (x * n - sum).pow(2)).sum();
        Self {
            sum,
            squares,
            divisor: n - 1,
            numerator: squares,
        }
    }
    fn valid(&self, xs: &[i128]) -> bool {
        let n = xs.len() as i128;
        n > 1
            && balanced(xs, self.sum)
            && self.divisor == n - 1
            && self.squares == n * pairs(xs)
            && self.numerator == self.squares
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn rejects_wrong_steps_even_with_correct_final_value() {
        let xs = [-2, 0, 6, 9];
        for key in 0..4 {
            let mut w = Variance::compute(&xs);
            assert!(w.valid(&xs));
            match key {
                0 => w.sum += 1,
                1 => w.squares += 1,
                2 => w.divisor += 1,
                _ => w.numerator += 1,
            }
            assert!(!w.valid(&xs));
        }
    }
    #[test]
    fn requires_current_approval_and_preserves_attempts() {
        use crate::self_study::{
            domain::{apply_answer, curriculum},
            model::StudySnapshot,
            storage::write_at,
        };
        let tmp = std::env::temp_dir().join(uuid::Uuid::new_v4().to_string());
        let mut state = StudySnapshot::default();
        let lesson = curriculum()
            .unwrap()
            .into_iter()
            .find(|l| l.id == "statistics-3")
            .unwrap();
        assert!(apply(&tmp, "varianza muestral", "[0,1]").is_err());
        for passed in [true, false] {
            apply_answer(&mut state, &lesson, passed, "2026-12-20T00:00:00Z").unwrap();
            write_at(&tmp, &state).unwrap();
            let result = apply(&tmp, "varianza muestral", "[0,1]");
            if passed {
                assert!(result.unwrap().contains("Varianza muestral: 1/2."));
            } else {
                assert!(result.is_err());
            }
            assert_eq!(
                read_at(&tmp).unwrap().records[0].attempts,
                state.records[0].attempts
            );
        }
        std::fs::remove_dir_all(tmp).unwrap();
    }
}
