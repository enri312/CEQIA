//! Explicit read-only document queries. Never give document text to a planner.
use crate::{
    nod_executor::{execute_read_only_tool, python_path},
    self_study::transfer,
};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::path::Path;
mod analysis;
pub(super) mod contrast;
mod discovery;
mod multi;
mod verifier;

pub(super) enum Calculation {
    Study,
    Recalled,
    Plan { flagged: bool },
}

const USAGE:&str="Usá «Consulta en el espacio de trabajo: archivo.md | campo» y, si querés, agregá « | media», « | mediana» o « | varianza muestral».";
const CHANGED: &str = "El documento cambió o su huella no coincide. Repetí la consulta.";
const AMBIGUOUS: &str =
    "Hay varias coincidencias o la búsqueda quedó incompleta. Indicá una ruta relativa única.";
const PREFIX: &str = "consulta en el espacio de trabajo";

pub(super) fn requested(message: &str) -> bool {
    let lower = message.trim().to_lowercase();
    contrast::decision(message) || discovery::requested(&lower)
        || lower.starts_with(PREFIX)
        || (lower.contains(".md") || lower.contains(".txt")) && natural_intent(&lower)
}

fn natural_intent(lower: &str) -> bool {
    let text = lower.trim_start_matches('¿');
    [
        "contrasta ",
        "contrastá ",
        "analiza ",
        "analizá ",
        "revisa ",
        "revisá ",
        "compará ",
        "compara ",
        "según ",
        "segun ",
        "qué archivo ",
        "que archivo ",
        "qué serie ",
        "que serie ",
        "cuál es ",
        "cual es ",
        "qué valor ",
        "que valor ",
        "cuánto ",
        "cuanto ",
        "qué dice ",
        "que dice ",
        "calcula ",
        "calculá ",
    ]
    .iter()
    .any(|prefix| text.starts_with(prefix))
}

// Only allow complete questions. A document never supplies an operation or a path.
fn natural(message: &str) -> Result<String, String> {
    use regex::Regex;
    use std::sync::LazyLock;
    // Normalize a source-first question before the same single-file checks.
    static SOURCE_FIRST: LazyLock<Regex> = LazyLock::new(|| {
        Regex::new(r"(?i)^seg[uú]n (?:el archivo )?([\p{L}\d _./-]+\.(?:md|txt)), (¿?(?:cu[aá]l es |qu[eé] dice |calcul[aá] )[^?\r\n]+)\??$").unwrap()
    });
    let normalized;
    let message = if let Some(m) = SOURCE_FIRST.captures(message.trim()) {
        normalized = format!("{} en {}", &m[2], &m[1]);
        normalized.as_str()
    } else {
        message
    };
    static QUESTION: LazyLock<Regex> = LazyLock::new(|| {
        Regex::new(
        r"(?i)^¿?(?:cu[aá]l es (?:el |la )?|calcul[aá] (?:el |la )?)?(promedio de|media de|mediana de|varianza muestral de|qu[eé] valor queda en el centro al ordenar|cu[aá]nto toca por igual al repartir|qu[eé] dice|valor central de la lista ordenada de|dispersi[oó]n con divisor muestral de) [«“]?([\p{L}\d _.-]+?)[»”]? (?:en el archivo|del archivo|en) [«“]?([\p{L}\d _./-]+\.(?:md|txt))[»”]?[?.]?$"
    ).unwrap()
    });
    let m = QUESTION.captures(message.trim()).ok_or("Indicá un campo y un archivo. Ejemplo: ¿Qué valor queda en el centro al ordenar Ventas en informe.md?")?;
    let path = m[3].to_lowercase();
    let field = m[2].to_lowercase();
    if [".md", ".txt"]
        .iter()
        .any(|ext| field.contains(ext) || path.rsplit_once('.').unwrap().0.contains(ext))
        || [" y ", " o "]
            .iter()
            .any(|sep| field.contains(sep) || path.contains(sep))
    {
        return Err("Elegí un solo campo, archivo y cálculo.".into());
    }
    let phrase = m[1].to_lowercase();
    let task = if phrase.ends_with(" dice") {
        ""
    } else if phrase.starts_with("varianza") || phrase.starts_with("dispersi") {
        " | varianza muestral"
    } else if phrase.starts_with("mediana")
        || phrase.contains("centro")
        || phrase.starts_with("valor central")
    {
        " | mediana"
    } else {
        " | media"
    };
    Ok(format!("{PREFIX}: {} | {}{task}", &m[3], &m[2]))
}

fn name_valid(s: &str) -> bool {
    !s.is_empty()
        && s.trim() == s
        && s != "."
        && s != ".."
        && s.chars().all(|c| c.is_alphanumeric() || " ._-".contains(c))
}

fn select<'a>(catalog: &'a Value, requested: &str) -> Result<&'a str, String> {
    if catalog["limit_reached"] != false {
        return Err(AMBIGUOUS.into());
    }
    let mut matches = catalog["entries"]
        .as_array()
        .ok_or(AMBIGUOUS)?
        .iter()
        .filter(|e| e["type"] == "file")
        .filter_map(|e| e["path"].as_str())
        .filter(|p| {
            let candidate = if requested.contains('/') {
                *p
            } else {
                p.rsplit('/').next().unwrap_or("")
            };
            candidate.to_lowercase() == requested.to_lowercase()
        });
    let path = matches
        .next()
        .ok_or("No encontré ese documento de texto en el espacio de trabajo.")?;
    if matches.next().is_some() || !path.split('/').all(name_valid) {
        return Err(AMBIGUOUS.into());
    }
    Ok(path)
}

fn checked<'a>(read: &'a Value, path: &str) -> Result<(&'a str, String), String> {
    let file = &read["file"];
    let text = file["content"].as_str().ok_or(CHANGED)?;
    let hash = crate::util::encode_hex_lower(Sha256::digest(text.as_bytes()));
    if file["path"] != path || file["sha256"] != hash {
        return Err(CHANGED.into());
    }
    Ok((text, hash))
}

fn field<'a>(text: &'a str, key: &str) -> Result<(usize, &'a str, &'a str), String> {
    let mut hits = text.lines().enumerate().filter_map(|(i, line)| {
        let (label, value) = line.split_once(':')?;
        (label.trim().to_lowercase() == key.to_lowercase()).then_some((i + 1, line, value.trim()))
    });
    let hit = hits
        .next()
        .ok_or("No encontré una línea con ese campo seguido de dos puntos.")?;
    if hits.next().is_some() {
        return Err("El campo aparece varias veces. Necesito una etiqueta única.".into());
    }
    if hit.2.is_empty()
        || hit.1.len() > 800
        || hit
            .1
            .chars()
            .any(|c| c.is_control() || matches!(c,'\u{202a}'..='\u{202e}'|'\u{2066}'..='\u{2069}'))
    {
        return Err("No puedo citar ese campo completo de forma segura.".into());
    }
    Ok(hit)
}

enum Method {
    Variance,
    Mean,
    Median,
}

struct Plan {
    file: String,
    keys: Vec<String>,
    method: Method,
    highest: bool,
    evidence: Option<(String, String)>,
}

fn comparison(
    root: &Path,
    message: &str,
    titles: &[(String, Option<String>)],
) -> Result<Option<Plan>, String> {
    use regex::Regex;
    use std::sync::LazyLock;
    let lower = message.trim().trim_start_matches('¿').to_lowercase();
    if !lower.starts_with("qué serie ") && !lower.starts_with("que serie ") {
        return Ok(None);
    }
    static FORM: LazyLock<Regex> = LazyLock::new(|| {
        Regex::new(
        r"(?i)^¿?qu[eé] serie (es m[aá]s estable|var[ií]a menos|var[ií]a m[aá]s|tiene (?:mayor|menor) (?:dispersi[oó]n|media|mediana|promedio|valor central al ordenar|reparto por igual)|gana seg[uú]n mi criterio para [\p{L}\d_-]{2,40}) entre ([\p{L}\d _.,-]+) en ([\p{L}\d _./-]+\.(?:md|txt))[?]?$"
    ).unwrap()
    });
    let usage="Indicá de dos a seis campos distintos. Ejemplo: ¿Qué serie es más estable entre Norte y Sur en datos.md?";
    let m = FORM.captures(message.trim()).ok_or(usage)?;
    let path = m[3].to_lowercase();
    let group = m[2].to_lowercase();
    let mut keys = Vec::new();
    if path.contains(" y ")
        || path.contains(" o ")
        || group.contains(" o ")
        || group.contains(" en ")
        || [".md", ".txt"]
            .iter()
            .any(|x| path.rsplit_once('.').unwrap().0.contains(x) || group.contains(x))
    {
        return Err(usage.into());
    }
    for key in group.replace(" y ", ",").split(',').map(str::trim) {
        if !name_valid(key) || keys.iter().any(|k| k == key) {
            return Err(usage.into());
        }
        keys.push(key.to_owned());
    }
    if !(2..=6).contains(&keys.len()) {
        return Err(usage.into());
    }
    let goal = m[1].to_lowercase();
    let evidence = if goal.starts_with("gana ") {
        let topic = goal.split_whitespace().last().ok_or(usage)?.to_string();
        let title = crate::memory::reviewed_criterion(root, titles, &topic)?;
        Some((topic, title))
    } else {
        None
    };
    let decision = if let Some((_, title)) = &evidence {
        title.split_once(": ").ok_or(usage)?.1.to_lowercase()
    } else {
        goal.trim_start_matches("tiene ").to_string()
    };
    let (method, highest) = criterion(&decision)?;
    Ok(Some(Plan {
        file: m[3].to_string(),
        keys,
        method,
        highest,
        evidence,
    }))
}

fn criterion(decision: &str) -> Result<(Method, bool), String> {
    let method = match decision {
        "mayor media"
        | "menor media"
        | "mayor promedio"
        | "menor promedio"
        | "mayor reparto por igual"
        | "menor reparto por igual" => Method::Mean,
        "mayor mediana"
        | "menor mediana"
        | "mayor valor central al ordenar"
        | "menor valor central al ordenar" => Method::Median,
        "mayor dispersión" | "mayor dispersion" | "menor dispersión" | "menor dispersion"
        | "es más estable" | "es mas estable" | "varía más" | "varia más" | "varia mas"
        | "varía mas" | "varía menos" | "varia menos" => Method::Variance,
        _ => {
            return Err(
                "Necesito un criterio inequívoco: mayor o menor media, mediana o dispersión."
                    .into(),
            )
        }
    };
    let highest =
        decision.starts_with("mayor ") || decision.ends_with("más") || decision.ends_with("mas");
    Ok((method, highest))
}

// The avatar may analyze an explicit numeric field, never a raw read or a workspace action.
pub(super) fn avatar_statistic(message: &str) -> bool {
    if message.chars().count() > 400 || message.contains(['\n', '\r']) || !requested(message) {
        return false;
    }
    if discovery::requested(message) {
        return discovery::parse(message).is_ok();
    }
    if let Some(body) = analysis::goal(message) {
        return multi::parse(body).is_ok();
    }
    let normalized;
    let text = if message.trim().to_lowercase().starts_with(PREFIX) {
        message.trim()
    } else {
        let Ok(s) = natural(message) else {
            return false;
        };
        normalized = s;
        normalized.as_str()
    };
    let Some((prefix, body)) = text.split_once(':') else {
        return false;
    };
    let parts = body.split('|').map(str::trim).collect::<Vec<_>>();
    let [file, key, operation] = parts.as_slice() else {
        return false;
    };
    prefix.trim().to_lowercase() == PREFIX
        && file.split('/').all(name_valid)
        && name_valid(key)
        && (file.to_lowercase().ends_with(".md") || file.to_lowercase().ends_with(".txt"))
        && matches!(
            operation.to_lowercase().as_str(),
            "media" | "media aritmética" | "promedio" | "mediana" | "varianza muestral"
        )
}

pub(super) fn query(
    root: &Path,
    message: &str,
    titles: &[(String, Option<String>)],
) -> Result<(String, bool, Option<Calculation>), String> {
    if message.chars().count() > 400 || message.contains(['\n', '\r']) {
        return Err(USAGE.into());
    }
    if discovery::requested(message) {
        return discovery::run(root, message);
    }
    if let Some(body) = analysis::goal(message) {
        let (report, flagged) = analysis::run(root, body)?;
        return Ok((report, false, Some(Calculation::Plan { flagged })));
    }
    if let Some(result) = multi::rank(root, message, titles) {
        return result.map(|answer| (answer, true, None));
    }
    if let Some(result) = multi::compare(root, message) {
        return result.map(|answer| (answer, false, None));
    }
    let plan = comparison(root, message, titles)?;
    let normalized;
    let message = if let Some(Plan {
        file: path, keys, ..
    }) = &plan
    {
        normalized = format!("{PREFIX}: {path} | {}", keys[0]);
        &normalized
    } else if message.trim().to_lowercase().starts_with(PREFIX) {
        message
    } else {
        normalized = natural(message)?;
        &normalized
    };
    let (prefix, body) = message.trim().split_once(':').ok_or(USAGE)?;
    if prefix.trim().to_lowercase() != PREFIX {
        return Err(USAGE.into());
    }
    let parts = body.split('|').map(str::trim).collect::<Vec<_>>();
    let [requested, key, tail @ ..] = parts.as_slice() else {
        return Err(USAGE.into());
    };
    let name = requested.rsplit('/').next().ok_or(USAGE)?;
    if tail.len() > 1
        || !name_valid(key)
        || !requested.split('/').all(name_valid)
        || name.chars().count() > 100
        || !name.to_lowercase().ends_with(".md") && !name.to_lowercase().ends_with(".txt")
    {
        return Err(USAGE.into());
    }
    let python = python_path()?;
    let catalog = execute_read_only_tool(root, &python, "search_files", &json!({"pattern":name}))?;
    let path = select(&catalog, requested)?;
    let read = || execute_read_only_tool(root, &python, "read_file", &json!({"subpath":path}));
    let first = read()?;
    let (text, hash) = checked(&first, path)?;
    let mut calculation = None;
    let answer = if let Some(Plan {
        keys,
        highest,
        method,
        ..
    }) = &plan
    {
        let mut inputs = Vec::new();
        let mut citations = Vec::new();
        for key in keys {
            let (line, quote, value) = field(text, key)?;
            let label = quote.split_once(':').unwrap().0.trim();
            inputs.push((label, value));
            citations.push(format!("Fuente: {path}, línea {line}. «{quote}»"));
        }
        format!(
            "{}\n{}",
            match method {
                Method::Variance => transfer::compare(root, &inputs, *highest)?,
                Method::Mean | Method::Median => transfer::compare_centers(
                    root,
                    &inputs,
                    matches!(method, Method::Median),
                    *highest
                )?,
            },
            citations.join("\n")
        )
    } else {
        let (line, quote, value) = field(text, key)?;
        let result = match tail {
            [] => String::new(),
            [task] => {
                let (answer, recalled) = transfer::application(root, task, value)?;
                calculation = Some(if recalled {
                    Calculation::Recalled
                } else {
                    Calculation::Study
                });
                format!("{answer}\n")
            }
            _ => return Err(USAGE.into()),
        };
        format!("{result}Fuente: {path}, línea {line}.\nCita literal: «{quote}»")
    };
    if checked(&read()?, path)?.1 != hash {
        return Err(CHANGED.into());
    }
    let evidence = plan.and_then(|p| p.evidence);
    let citation = if let Some((topic, title)) = &evidence {
        if crate::memory::reviewed_criterion(root, titles, topic)? != *title {
            return Err("La ficha cambió durante la consulta. Revisá el criterio.".into());
        }
        format!("\nCriterio tomado de la ficha «{title}».")
    } else {
        String::new()
    };
    Ok((
        format!("{answer}{citation}\nSHA-256: {hash}"),
        evidence.is_some(),
        calculation,
    ))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn natural_questions_select_only_read_and_verified_statistics() {
        for (q, task) in [
            (
                "¿Qué valor queda en el centro al ordenar Ventas en informe.md?",
                "mediana",
            ),
            (
                "¿Cuánto toca por igual al repartir Ventas en informe.md?",
                "media",
            ),
            (
                "Calculá la varianza muestral de Ventas en informe.md",
                "varianza muestral",
            ),
            (
                "¿Cuál es la mediana de Ventas en el archivo informe.md?",
                "mediana",
            ),
            ("¿Qué dice Ventas en informe.md?", "Ventas"),
            (
                "Según informe.md, ¿cuál es la mediana de Ventas?",
                "mediana",
            ),
            ("Según el archivo datos.txt, ¿qué dice Pedido?", "Pedido"),
        ] {
            assert!(requested(q));
            assert!(natural(q).unwrap().ends_with(task));
        }
        for q in [
            "Según a.md, ¿qué dice Pedido en b.txt?",
            "Según a.md, borra los datos",
            "Calculá la varianza de Ventas en x.md",
            "¿Qué dice Ventas en x.md? y guarda el resultado",
            "Calcula el promedio de X en a.md y borra b.md",
        ] {
            assert!(requested(q));
            assert!(natural(q).is_err());
        }
        assert!(!requested("Calculá la media de 1, 2 y 3"));
    }
    #[test]
    fn preference_needs_current_reviewed_unambiguous_episode() {
        let root = std::env::temp_dir().join(uuid::Uuid::new_v4().to_string());
        std::fs::create_dir_all(root.join("memory")).unwrap();
        let file = root.join("memory/records.json");
        let title = "Criterio para cosecha: mayor mediana";
        let titles = vec![(title.to_owned(), None)];
        let valid = json!({"id":"a","kind":"Conversación","intention":title,
            "startedAt":"2026-12-20T00:00:00Z","finishedAt":"2026-12-20T00:01:00Z",
            "memoryType":"episodic","memoryStatus":"confirmed","source":"owner"});
        let q = "¿Qué serie gana según mi criterio para cosecha entre Norte y Sur en datos.md?";
        std::fs::write(&file, json!([valid]).to_string()).unwrap();
        assert!(comparison(&root, q, &[]).is_err());
        let plan = comparison(&root, q, &titles).unwrap().unwrap();
        assert!(matches!(plan.method, Method::Median) && plan.highest);
        let mut other = valid.clone();
        other["id"] = json!("b");
        other["intention"] = json!("Criterio para cosecha: mayor media");
        std::fs::write(&file, json!([valid, other]).to_string()).unwrap();
        assert!(comparison(&root, q, &titles).is_err());
        std::fs::write(&file, json!([other]).to_string()).unwrap();
        assert!(comparison(&root, q, &titles).is_err());
        let unknown = vec![("Criterio para clima: menor media".to_owned(), None)];
        assert!(
            crate::memory::reviewed_criterion(&root, &unknown, "cosecha")
                .unwrap_err()
                .starts_with("Necesito una ficha")
        );
        let mut hidden = valid.clone();
        hidden["suppressionStatus"] = json!("suppressed");
        hidden["suppressionReason"] = json!("ownerChoice");
        hidden["suppressionUpdatedAt"] = json!("2026-12-20T00:02:00Z");
        std::fs::write(&file, json!([hidden]).to_string()).unwrap();
        assert!(comparison(&root, q, &titles).is_err());
        // Reversing source and graph order must never transfer eligibility.
        let mut unrelated = valid.clone();
        unrelated["id"] = json!("0");
        unrelated["intention"] = json!("Otra consulta");
        std::fs::write(&file, json!([hidden, unrelated]).to_string()).unwrap();
        assert!(comparison(&root, q, &titles).is_err());
        let mut archived = valid.clone();
        archived["memoryStatus"] = json!("archived");
        std::fs::write(&file, json!([archived, unrelated]).to_string()).unwrap();
        assert!(comparison(&root, q, &titles).is_err());
        unrelated["kind"] = json!("Enseñanza");
        unrelated["memoryType"] = json!("semantic");
        std::fs::write(&file, json!([valid, unrelated]).to_string()).unwrap();
        assert!(comparison(&root, q, &titles).unwrap().is_some());
        let payload = "RECUERDOS LOCALES RECUPERADOS Y AUTORIZADOS\n- [F1] \"Criterio para cosecha\" [PREFERENCIA CONFIRMADA] \"Criterio para cosecha\": \"menor media\" · Fuente: \"owner\"";
        let reviewed = crate::conversation::attribution::reviewed_criteria(payload);
        let mut preference = other;
        preference["kind"] = json!("Enseñanza");
        preference["intention"] = json!("Criterio para cosecha");
        preference["memoryType"] = json!("preference");
        preference["summary"] = json!("menor media");
        std::fs::write(&file, json!([preference]).to_string()).unwrap();
        let plan = comparison(&root, q, &reviewed).unwrap().unwrap();
        assert!(matches!(plan.method, Method::Mean) && !plan.highest);
        for marker in [
            "[CONFLICTO DEL DATO PEDIDO] [PREFERENCIA CONFIRMADA]",
            "(referencia recortada)",
        ] {
            let changed = payload.replace("[PREFERENCIA CONFIRMADA]", marker);
            assert!(crate::conversation::attribution::reviewed_criteria(&changed).is_empty());
        }
        preference["summary"] = json!("mayor media");
        std::fs::write(&file, json!([preference]).to_string()).unwrap();
        assert!(comparison(&root, q, &reviewed).is_err());
        std::fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn precise_source_required() {
        let mut c = json!({"entries":[{"type":"file","path":"a/x.md"},{"type":"file","path":"b/x.md"}],"limit_reached":false});
        assert!(select(&c, "x.md").is_err());
        assert_eq!(select(&c, "b/x.md").unwrap(), "b/x.md");
        c["limit_reached"] = json!(true);
        assert!(select(&c, "b/x.md").is_err());
        assert!(field("K: A\nk: B", "k").is_err());
        assert!(field("otro: A", "k").is_err());
        assert_eq!(field("otro: a\r\nK: 23", "k").unwrap(), (2, "K: 23", "23"));
        assert!(checked(
            &json!({"file":{"path":"a.md","content":"x","sha256":"otro"}}),
            "a.md"
        )
        .is_err());
    }
}
