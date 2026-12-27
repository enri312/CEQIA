//! Apply a currently approved lesson without grading it or changing study history.
use super::read_at;
use crate::tools::arithmetic::fraction;
use std::path::Path;

const CHECK: &str = "No pude comprobar todos los pasos. No confirmo el resultado.";
const DATA: &str = "Necesito una lista JSON de 2 a 64 números entre −1000000 y 1000000, con punto y hasta tres decimales.";
// Fixed thousandths keep cross-series comparisons exact. With 64 observations
// and |x| <= 10^9 scaled, even the variance cross-products fit in i128.
pub(crate) const SCALE: i128 = 1000;
const SQUARED: i128 = SCALE * SCALE;

pub(crate) fn readings(data: &str) -> Result<Vec<i128>, String> {
    // Validate the JSON syntax, but convert the original digits, never an f64.
    let values = serde_json::from_str::<Vec<serde_json::Number>>(data).map_err(|_| DATA)?;
    if !(2..=64).contains(&values.len()) {
        return Err(DATA.into());
    }
    let body = data
        .trim()
        .strip_prefix('[')
        .and_then(|s| s.strip_suffix(']'))
        .ok_or(DATA)?;
    body.split(',').map(fixed).collect()
}

pub(crate) fn scalar(data: &str) -> Result<i128, String> {
    serde_json::from_str::<serde_json::Number>(data).map_err(|_| DATA)?;
    fixed(data)
}

fn fixed(raw: &str) -> Result<i128, String> {
    let token = raw.trim();
    let unsigned = token.strip_prefix('-').unwrap_or(token);
    let (whole, digits) = unsigned.split_once('.').unwrap_or((unsigned, ""));
    if digits.len() > 3 || !unsigned.bytes().all(|b| b.is_ascii_digit() || b == b'.') {
        return Err(DATA.into());
    }
    let units = whole.parse::<u32>().map_err(|_| DATA)?;
    let part = if digits.is_empty() {
        0
    } else {
        digits.parse::<i128>().map_err(|_| DATA)?
    };
    let value = i128::from(units) * SCALE + part * 10i128.pow(3 - digits.len() as u32);
    if value > 1_000_000 * SCALE {
        return Err(DATA.into());
    }
    Ok(if token.starts_with('-') {
        -value
    } else {
        value
    })
}

#[cfg(test)]
fn apply(root: &Path, task: &str, data: &str) -> Result<String, String> {
    application(root, task, data).map(|(text, _)| text)
}

pub(crate) fn application(root: &Path, task: &str, data: &str) -> Result<(String, bool), String> {
    let id = match task.to_lowercase().as_str() {
        "media" | "promedio" | "media aritmética" => "statistics-1",
        "mediana" => "statistics-2",
        "varianza muestral" => "statistics-3",
        _ => return Err("Elegí media, mediana o varianza muestral.".into()),
    };
    apply_readings(root, id, readings(data)?)
}

pub(crate) fn median_for_series(root: &Path, xs: Vec<i128>) -> Result<(String, bool), String> {
    if !(2..=64).contains(&xs.len()) || xs.iter().any(|x| !(-1_000_000_000..=1_000_000_000).contains(x)) {
        return Err(DATA.into());
    }
    apply_readings(root, "statistics-2", xs)
}

fn apply_readings(root: &Path, id: &str, xs: Vec<i128>) -> Result<(String, bool), String> {
    let lesson = read_at(root)?
        .records
        .into_iter()
        .find(|r| r.lesson_id == id && r.active && r.last_passed)
        .ok_or("La lección solicitada no tiene una aprobación vigente en Autoestudio.")?;

    // read_at replays the original proof. Never reuse its operands or answer.
    use super::resolver::Method;
    let method = lesson
        .repair
        .as_ref()
        .and_then(|r| r.solution.as_ref())
        .map(|s| s.method);
    let n = xs.len() as i128;
    let result = match id {
        "statistics-1" | "statistics-2" => {
            let median = match (id, method) {
                ("statistics-1", None | Some(Method::Mean)) => false,
                ("statistics-2", None | Some(Method::Median)) => true,
                _ => return Err(CHECK.into()),
            };
            let (_, _, answer) = center(&xs, median)?;
            let check = if median {
                "rango de las posiciones centrales"
            } else {
                "suma de las desviaciones igual a cero"
            };
            format!("{answer}\nComprobación en Rust: {check}.")
        }
        _ => {
            let work = Variance::compute(&xs);
            if !work.valid(&xs) {
                return Err(CHECK.into());
            }
            format!("Media: {}. Suma de cuadrados de las desviaciones: {}. Divisor: {}. Varianza muestral: {}.\nComprobación por diferencias entre pares: {} / ({} × {}).",
                fraction(work.sum,n*SCALE),fraction(work.squares,n*n*SQUARED),work.divisor,fraction(work.numerator,n*n*work.divisor*SQUARED),fraction(pairs(&xs),SQUARED),n,work.divisor)
        }
    };
    let origin = if method.is_some() {
        "Procedimiento recuperado de una corrección verificada de Autoestudio."
    } else {
        "Método de la lección aprobada en Autoestudio."
    };
    Ok((
        format!(
            "{result}\n{origin}\nLección: {} ({id}) · {}.",
            lesson.title, lesson.source_title
        ),
        method.is_some(),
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
                "Suma: {}. Cantidad: {n}. Media: {}.",
                fraction(sum, SCALE),
                fraction(sum, n as i128 * SCALE)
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
        format!(
            "Orden: [{}]. Mediana: {}.",
            sorted
                .iter()
                .map(|x| fraction(*x, SCALE))
                .collect::<Vec<_>>()
                .join(", "),
            fraction(left + right, 2 * SCALE)
        ),
    ))
}

pub(crate) fn require_median(root: &Path) -> Result<(), String> {
    let state = read_at(root)?;
    if state
        .records
        .iter()
        .any(|r| r.lesson_id == "statistics-2" && r.active && r.last_passed)
    {
        Ok(())
    } else {
        Err("Necesito una aprobación vigente de Mediana y orden en Autoestudio.".into())
    }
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

// A recurring mistake calls for a second derivation around the first
// observation, independent of the computed mean and pairwise differences.
fn recheck(xs: &[i128], work: &Variance) -> bool {
    let Some(&origin) = xs.first() else {
        return false;
    };
    let n = xs.len() as i128;
    let offset = xs.iter().map(|x| x - origin).sum::<i128>();
    let energy = xs.iter().map(|x| (x - origin).pow(2)).sum::<i128>();
    let divisor = xs.iter().skip(1).count() as i128;
    let squares = n * (n * energy - offset * offset);
    n > 1
        && work.sum == origin * n + offset
        && work.squares == squares
        && work.divisor == divisor
        && work.numerator == squares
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
    let focus = super::prompts::recurring_error(&lesson.practice);
    let correction = example.len() as i128 - reference.divisor;
    let mut scores = Vec::new();
    let mut steps = Vec::new();
    for &(label, data) in inputs {
        let xs = readings(data)?;
        let n = xs.len() as i128;
        let work = Variance::compute(&xs);
        if !work.valid(&xs)
            || work.divisor != n - correction
            || (focus.is_some() && !recheck(&xs, &work))
        {
            return Err(CHECK.into());
        }
        let denominator = n * n * work.divisor;
        let independent = pairs(&xs);
        steps.push(format!(
            "{label}: media {}, suma de cuadrados {}, divisor {}, varianza {}.",
            fraction(work.sum, n * SCALE),
            fraction(work.squares, n * n * SQUARED),
            work.divisor,
            fraction(work.numerator, denominator * SQUARED)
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
    if let Some(step) = focus {
        use super::model::Step;
        let label = match step {
            Step::Format => "formato",
            Step::Mean => "media",
            Step::Squares => "suma de cuadrados",
            Step::Divisor => "divisor",
            Step::Quotient => "cociente",
        };
        steps.push(format!("Por errores previos en {label}, repetí el cálculo tomando el primer valor como referencia y conté los datos restantes para verificar el divisor."));
    }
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
    fn median_is_exact_for_all_supported_lengths() {
        // A frequency table supplies an independent order statistic without sorting.
        let choices = [-1_000_000_000_i128, -1, 0, 2501, 1_000_000_000];
        for length in 2..=64 {
            let mut series = (0..length)
                .map(|i| choices[(i * i + 3 * i + length) % choices.len()])
                .collect::<Vec<_>>();
            let at = |rank: usize| {
                let mut seen = 0;
                for value in choices {
                    seen += series.iter().filter(|&&n| n == value).count();
                    if seen > rank { return value; }
                }
                unreachable!()
            };
            let twice = at((length - 1) / 2) + at(length / 2);
            for _ in 0..2 {
                let (sum, divisor, _) = center(&series, true).unwrap();
                assert_eq!(2 * sum, twice * divisor);
                series.reverse();
            }
        }
    }

    #[test]
    fn independent_check_rejects_bad_divisor_and_squares() {
        let xs = [-1000000000, 1000000000, 7, 15];
        let mut work = Variance::compute(&xs);
        assert!(recheck(&xs, &work));
        work.divisor += 1;
        assert!(!recheck(&xs, &work));
        work.divisor -= 1;
        work.squares += 1;
        assert!(!recheck(&xs, &work));
    }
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
                    let mixed = [("A", "[-0.125,1.125]"), ("B", "[0,0.5,1]")];
                    let tie = compare_centers(&tmp, &mixed, median, true).unwrap();
                    assert!(tie.contains("(empate): A, B."));
                    assert!(tie.contains("1/2."));
                    for invalid in [
                        "[1]",
                        "[1.2345,2]",
                        "[1e2,2]",
                        "[1000000.001,1]",
                        "[1,2,]",
                        "[1,1000001]",
                        "[1,null]",
                    ] {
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
                let decimal = apply(&tmp, "varianza muestral", "[-0.1,0.1]").unwrap();
                assert!(decimal.contains("Varianza muestral: 1/50."));
                assert!(decimal.contains("1/25 / (2 × 1)"));
                let limit = format!("[{}]", ["-1000000,1000000"].repeat(32).join(","));
                assert!(apply(&tmp, "varianza muestral", &limit).is_ok());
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
