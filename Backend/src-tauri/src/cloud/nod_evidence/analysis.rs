//! Plan only over the field and explicit paths chosen in a reviewed text request.
use super::*;
use crate::tools::arithmetic::fraction;
use transfer::SCALE;

const GUIDE:&str="Indicá el mismo campo numérico en dos a cuatro documentos. Ejemplo: Analizá Ventas en enero.md, febrero.md y marzo.md";
const INVALID: &str = "No pude verificar la mediana y las distancias. No confirmo el análisis.";

pub(super) fn goal(message: &str) -> Option<&str> {
    let (action, body) = message.trim().split_once(' ')?;
    let body = body.trim_end_matches(['?', '.']);
    match action.to_lowercase().as_str() {
        "analiza" | "analizá" | "revisa" | "revisá" => Some(body),
        "compara" | "compará" => body
            .strip_suffix(" y detectá anomalías")
            .or_else(|| body.strip_suffix(" y detecta anomalías")),
        _ => None,
    }
}

pub(super) fn run(root: &Path, body: &str) -> Result<(String, bool), String> {
    let (key, files) = multi::parse(body).map_err(|_| GUIDE)?;
    transfer::require_median(root)?;
    let python = python_path()?;
    let ((report, flagged), cites) = multi::with_verified(
        key,
        &files,
        |name, args| execute_read_only_tool(root, &python, name, &args),
        analyze,
    )?;
    transfer::require_median(root)?;
    Ok((
        format!("{report}\nLección verificada: Mediana y orden (statistics-2).\n{cites}"),
        flagged,
    ))
}

// Twice the median. Verify both order statistics by ranks in the original data.
fn middle(xs: &[i128]) -> Result<i128, String> {
    if xs.is_empty() {
        return Err(INVALID.into());
    }
    let mut sorted = xs.to_vec();
    sorted.sort_unstable();
    let mut sum = 0;
    for index in [(xs.len() - 1) / 2, xs.len() / 2] {
        let v = sorted[index];
        let below = xs.iter().filter(|&&x| x < v).count();
        let above = xs.iter().filter(|&&x| x > v).count();
        if below > index || above >= xs.len() - index {
            return Err(INVALID.into());
        }
        sum += v;
    }
    Ok(sum)
}

// Each input is in units of 1/scale. Work entirely in bounded integers.
fn inspect(xs: &[i128], scale: i128, labels: &[String]) -> Result<(String, bool), String> {
    if xs.len() != labels.len() {
        return Err(INVALID.into());
    }
    if xs.len() < 3 {
        return Ok((
            "Menos de tres observaciones. Sin diagnóstico de anomalías.".into(),
            false,
        ));
    }
    let mid = middle(xs)?;
    let distances: Vec<_> = xs.iter().map(|&x| (2 * x - mid).abs()).collect();
    let mad = middle(&distances)?;
    let mut alerts = Vec::new();
    for ((&x, &distance), label) in xs.iter().zip(&distances).zip(labels) {
        let outside = 2 * distance > 3 * mad;
        // Recheck via the interval around the median, including the boundary.
        if outside != (4 * x < 2 * mid - 3 * mad || 4 * x > 2 * mid + 3 * mad) {
            return Err(INVALID.into());
        }
        if outside {
            alerts.push(format!("{label} = {}", fraction(x, scale)));
        }
    }
    let flagged = !alerts.is_empty();
    let note = if !flagged {
        "Sin alertas con esta regla.".to_string()
    } else if mad == 0 {
        format!(
            "Desviación mediana nula. Diferencias para revisar: {}.",
            alerts.join(", ")
        )
    } else {
        format!("Posible anomalía: {}.", alerts.join(", "))
    };
    Ok((
        format!(
            "Mediana {} · desviación absoluta mediana {}. {note}",
            fraction(mid, 2 * scale),
            fraction(mad, 4 * scale)
        ),
        flagged,
    ))
}

pub(super) fn analyze(rows: &[(String, String)]) -> Result<(String, bool), String> {
    if !(2..=4).contains(&rows.len()) {
        return Err(GUIDE.into());
    }
    let lists = rows[0].1.starts_with('[');
    let mut centers = Vec::new();
    let mut labels = Vec::new();
    let mut lines = Vec::new();
    let mut flagged = false;
    for (file, data) in rows {
        if data.starts_with('[') != lists {
            return Err("Hay listas y valores individuales. Usá un mismo formato y unidad en todos los documentos.".into());
        }
        labels.push(file.clone());
        if lists {
            let xs = transfer::readings(data).map_err(|e| format!("{file}: {e}"))?;
            let items: Vec<_> = (1..=xs.len()).map(|i| format!("posición {i}")).collect();
            let (detail, alert) = inspect(&xs, SCALE, &items)?;
            flagged |= alert;
            let center = middle(&xs)?;
            centers.push(center);
            lines.push(format!(
                "{file} · {} datos · centro {}. {detail}",
                xs.len(),
                fraction(center, 2 * SCALE)
            ));
        } else {
            let x = transfer::scalar(data).map_err(|_| {
                format!(
                    "{file}: necesito un número con hasta tres decimales entre −1000000 y 1000000."
                )
            })?;
            centers.push(2 * x);
            lines.push(format!("{file} · valor {}", fraction(x, SCALE)));
        }
    }
    let (summary, alert) = inspect(&centers, 2 * SCALE, &labels)?;
    flagged |= alert;
    let plan = if lists {
        "revisar cada lista y comparar las medianas"
    } else {
        "comparar los valores individuales"
    };
    let min = *centers.iter().min().ok_or(INVALID)?;
    let max = *centers.iter().max().ok_or(INVALID)?;
    let range = fraction(max - min, 2 * SCALE);
    Ok((format!("Plan: verificar {} fuentes con NOD, {plan} y comprobar los rangos en Rust.\n{}\nEntre documentos · amplitud {range}. {summary}\nRegla exploratoria: distancia superior a tres desviaciones absolutas medianas. Con dispersión nula solo marco diferencias. Supongo unidades comparables. No confirmo errores ni causas.",rows.len(),lines.join("\n")),flagged))
}

#[cfg(test)]
mod tests {
    use super::*;
    fn rows(inputs: &[&str]) -> Vec<(String, String)> {
        inputs
            .iter()
            .enumerate()
            .map(|(i, s)| (format!("f{i}.md"), s.to_string()))
            .collect()
    }
    #[test]
    fn chooses_scalar_or_list_and_preserves_exact_boundaries() {
        let (s, alert) = analyze(&rows(&["10", "11", "99"])).unwrap();
        assert!(alert && s.contains("f2.md = 99") && s.contains("individuales"));
        assert!(!analyze(&rows(&["-1", "0", "3"])).unwrap().1);
        assert!(analyze(&rows(&["-1", "0", "3.001"])).unwrap().1);
        let (s, alert) = analyze(&rows(&["[1,2,3,70]", "[-0.5,1.5]"])).unwrap();
        assert!(alert && s.contains("posición 4 = 70") && s.contains("Menos de tres"));
        assert!(analyze(&rows(&["1", "[2,3]"])).is_err());
        assert!(analyze(&rows(&["1", "2.0001"])).is_err());
        assert!(!analyze(&rows(&["2", "2", "2"])).unwrap().1);
        let (s, alert) = analyze(&rows(&["2", "2", "8"])).unwrap();
        assert!(alert && s.contains("nula") && !s.contains("Posible anomalía"));
    }
}
