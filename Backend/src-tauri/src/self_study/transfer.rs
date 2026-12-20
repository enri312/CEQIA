//! Apply a currently approved lesson without grading it or changing study history.
use super::read_at;
use crate::tools::arithmetic::fraction;
use std::path::Path;

const CHECK: &str = "No pude comprobar todos los pasos. No confirmo el resultado.";
const DATA: &str = "Necesito una lista JSON de 2 a 64 enteros entre −1000000 y 1000000.";

fn readings(data: &str) -> Result<Vec<i128>, String> {
    let values = serde_json::from_str::<Vec<i64>>(data).map_err(|_| DATA)?;
    if !(2..=64).contains(&values.len()) || values.iter().any(|v| v.unsigned_abs() > 1_000_000) {
        return Err(DATA.into());
    }
    Ok(values.into_iter().map(i128::from).collect())
}

pub(crate) fn apply(root: &Path, task: &str, data: &str) -> Result<String, String> {
    let id = match task.to_lowercase().as_str() {
        "media" | "promedio" | "media aritmética" => "statistics-1",
        "mediana" => "statistics-2",
        "varianza muestral" => "statistics-3",
        _ => return Err("Elegí media, mediana o varianza muestral.".into()),
    };
    let xs = readings(data)?;
    let lesson = read_at(root)?
        .records
        .into_iter()
        .find(|r| r.lesson_id == id && r.active && r.last_passed)
        .ok_or("La lección solicitada no tiene una aprobación vigente en Autoestudio.")?;

    let n = xs.len() as i128;
    let result = match id {
        "statistics-1" | "statistics-2" => center(&xs, id == "statistics-2")?.2,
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

fn center(xs: &[i128], median: bool) -> Result<(i128, i128, String), String> {
    let n = xs.len();
    if !median {
        let sum = xs.iter().sum();
        if !balanced(xs, sum) {
            return Err(CHECK.into());
        }
        return Ok((
            sum,
            n as i128,
            format!(
                "Suma: {sum}. Cantidad: {n}. Media: {}.",
                fraction(sum, n as i128)
            ),
        ));
    }
    let mut sorted = xs.to_vec();
    sorted.sort_unstable();
    let left = sorted[(n - 1) / 2];
    let right = sorted[n / 2];
    for (rank, v) in [((n - 1) / 2, left), (n / 2, right)] {
        if xs.iter().filter(|&&x| x < v).count() > rank
            || xs.iter().filter(|&&x| x <= v).count() <= rank
        {
            return Err(CHECK.into());
        }
    }
    Ok((
        left + right,
        2,
        format!("Orden: {sorted:?}. Mediana: {}.", fraction(left + right, 2)),
    ))
}

pub(crate) fn compare_centers(
    root: &Path,
    inputs: &[(&str, &str)],
    median: bool,
    highest: bool,
) -> Result<String, String> {
    if !(2..=6).contains(&inputs.len()) {
        return Err(CHECK.into());
    }
    let id = if median {
        "statistics-2"
    } else {
        "statistics-1"
    };
    let lesson = read_at(root)?
        .records
        .into_iter()
        .find(|r| r.lesson_id == id && r.active && r.last_passed)
        .ok_or("La lección solicitada no tiene una aprobación vigente en Autoestudio.")?;
    let mut scores = Vec::new();
    let mut details = Vec::new();
    for &(label, data) in inputs {
        let (num, den, step) = center(&readings(data)?, median)?;
        scores.push((label, num, den));
        details.push(format!("{label} · {step}"));
    }
    let winners: Vec<_> = scores
        .iter()
        .filter(|&&(_, a, b)| {
            scores.iter().all(|&(_, c, d)| {
                if highest {
                    a * d >= b * c
                } else {
                    a * d <= b * c
                }
            })
        })
        .map(|s| s.0)
        .collect();
    if winners.is_empty() {
        return Err(CHECK.into());
    }
    let op = if median { "mediana" } else { "media" };
    let goal = if highest { "Mayor" } else { "Menor" };
    let tie = if winners.len() > 1 { " (empate)" } else { "" };
    Ok(format!(
        "{goal} {op}{tie}: {}.\n{}\nLección: {} ({id}) · {}.",
        winners.join(", "),
        details.join("\n"),
        lesson.title,
        lesson.source_title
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

// The plan has one verified branch per series. Its final comparison uses exact
// cross products, including ties and lists of different lengths.
pub(crate) fn compare(
    root: &Path,
    inputs: &[(&str, &str)],
    highest: bool,
) -> Result<String, String> {
    if !(2..=6).contains(&inputs.len()) {
        return Err("Necesito entre dos y seis series.".into());
    }
    let lesson = read_at(root)?
        .records
        .into_iter()
        .find(|r| r.lesson_id == "statistics-3" && r.active && r.last_passed)
        .ok_or("La lección de varianza muestral no tiene una aprobación vigente.")?;
    let trial = lesson.practice.last().filter(|t| t.passed).ok_or(
        "Necesito un nuevo repaso aprobado de varianza muestral para recuperar el procedimiento.",
    )?;
    let proof = trial.procedure.as_ref().ok_or(
        "Necesito un nuevo repaso aprobado de varianza muestral para recuperar el procedimiento.",
    )?;
    let example = proof.sample.map(i128::from);
    let reference = Variance::compute(&example);
    if !reference.valid(&example)
        || reference.sum != 3 * i128::from(proof.mean)
        || reference.squares != 9 * i128::from(proof.squares)
        || reference.divisor != i128::from(proof.divisor)
        || reference.numerator != 9 * reference.divisor * i128::from(proof.variance)
    {
        return Err(CHECK.into());
    }
    let correction = example.len() as i128 - reference.divisor;
    let mut scores = Vec::new();
    let mut steps = Vec::new();
    for &(label, data) in inputs {
        let xs = readings(data)?;
        let n = xs.len() as i128;
        let work = Variance::compute(&xs);
        if !work.valid(&xs) || work.divisor != n - correction {
            return Err(CHECK.into());
        }
        let denominator = n * n * work.divisor;
        let independent = pairs(&xs);
        steps.push(format!(
            "{label}: media {}, suma de cuadrados {}, divisor {}, varianza {}.",
            fraction(work.sum, n),
            fraction(work.squares, n * n),
            work.divisor,
            fraction(work.numerator, denominator)
        ));
        scores.push((label, work.numerator, denominator, independent, n * (n - 1)));
    }
    let mut best = &scores[0];
    for entry in &scores[1..] {
        let order = (entry.1 * best.2).cmp(&(best.1 * entry.2));
        if (highest && order.is_gt()) || (!highest && order.is_lt()) {
            best = entry;
        }
    }
    let mut winners = Vec::new();
    for entry in &scores {
        let order = (entry.1 * best.2).cmp(&(best.1 * entry.2));
        let check = (entry.3 * best.4).cmp(&(best.3 * entry.4));
        if order != check || (highest && check.is_gt()) || (!highest && check.is_lt()) {
            return Err(CHECK.into());
        }
        if order.is_eq() {
            winners.push(entry.0);
        }
    }
    let criterion = if highest {
        "Mayor dispersión"
    } else {
        "Menor dispersión"
    };
    let tie = if winners.len() > 1 { " (empate)" } else { "" };
    let support = if trial.first_error.is_some() {
        "con ayuda"
    } else {
        "al primer intento"
    };
    Ok(format!("{criterion}{tie}: {}.\nPlan: comprobar el ejemplo de Autoestudio, calcular {} varianzas muestrales y contrastar el orden por diferencias entre pares.\n{}\nProcedimiento: {} (statistics-3), aprobado {support}. Ejemplo {:?}, varianza {}. {}.",
        winners.join(", "),inputs.len(),steps.join("\n"),lesson.title,proof.sample,proof.variance,lesson.source_title))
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
    fn compares_fractional_centers_with_different_lengths_only_after_approval() {
        use crate::self_study::{
            domain::{apply_answer, curriculum},
            model::StudySnapshot,
            storage::write_at,
        };
        let tmp = std::env::temp_dir().join(uuid::Uuid::new_v4().to_string());
        let data = [("A", "[-2,-1]"), ("B", "[-4,-1,0]")];
        let mut state = StudySnapshot::default();
        for (median, id, result) in [
            (false, "statistics-1", "Mayor media: A."),
            (true, "statistics-2", "Mayor mediana: B."),
        ] {
            assert!(compare_centers(&tmp, &data, median, true).is_err());
            let lesson = curriculum()
                .unwrap()
                .into_iter()
                .find(|l| l.id == id)
                .unwrap();
            for passed in [true, false] {
                apply_answer(&mut state, &lesson, passed, "2026-12-20T00:00:00Z").unwrap();
                write_at(&tmp, &state).unwrap();
                let answer = compare_centers(&tmp, &data, median, true);
                if passed {
                    assert!(answer.unwrap().starts_with(result));
                    for invalid in ["[1]", "[1.2,2]", "[1,1000001]", "[1,null]"] {
                        assert!(
                            compare_centers(&tmp, &[data[0], ("B", invalid)], median, true)
                                .is_err()
                        );
                    }
                } else {
                    assert!(answer.is_err());
                }
            }
        }
        std::fs::remove_dir_all(tmp).unwrap();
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
