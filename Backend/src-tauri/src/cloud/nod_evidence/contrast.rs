//! Compare one explicit, single-valued fact with a scoped NOD field.
//! A match is not a judgement of truth or recency.
use super::{
    checked, execute_read_only_tool, field, json, name_valid, python_path, select, CHANGED,
};
pub(in crate::cloud) use crate::memory::contrast_decisions::Verdict;
pub(in crate::cloud) mod recall;
use regex::Regex;
use std::{path::Path, sync::LazyLock};

const GUIDE: &str = "Usá «Contrastá el código de Proyecto Mirlo con ensayo.md». El documento debe incluir «Código de Proyecto Mirlo: JADE-39».";
const UNCLEAR: &str = "Necesito un único valor explícito del mismo campo y asunto, sin dudas, condiciones ni versiones históricas.";
static REQUEST: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(
    r"(?i)^¿?(?:contrast[aá]|compar[aá]) (?:el |la )?(c[oó]digo(?: del pedido)?|fecha(?: de entrega)?|estado|sala|cantidad) de ([\p{L}0-9 _-]{1,80}?) (?:con|según) (?:el archivo )?([\p{L}0-9 _./-]+\.(?:md|txt))[?.]?$"
).unwrap()
});
static CODE: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"^[A-Z]{2,20}[0-9]*-[0-9]{1,12}$").unwrap());
static DATE: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(
    r"(?i)^(?:[0-9]{4}-[0-9]{2}-[0-9]{2}|[0-9]{1,2}/[0-9]{1,2}/[0-9]{4}|[0-9]{1,2} de \p{L}+ del? [0-9]{4})$"
).unwrap()
});

pub(in crate::cloud) fn decision(message: &str) -> bool {
    let lower = message.trim().to_lowercase();
    lower.starts_with("apruebo guardar ")
        || lower.starts_with("retiro mi corrección ")
        || lower.starts_with("retiro mi correccion ")
}

pub(in crate::cloud) fn requested(message: &str) -> bool {
    let lower = message.trim().trim_start_matches('¿').to_lowercase();
    decision(message)
        || lower.starts_with("contrasta ")
        || lower.starts_with("contrastá ")
        || REQUEST.is_match(message.trim())
}

fn status_axis(value: &str) -> Option<u8> {
    match value {
        "activo" | "inactivo" => Some(1),
        "abierto" | "cerrado" => Some(2),
        "aprobado" | "rechazado" => Some(3),
        "cancelado" | "finalizado" | "en curso" => Some(4),
        _ => None,
    }
}

fn comparable(key: &str, left: &str, right: &str) -> bool {
    key != "estado" || status_axis(left).is_some_and(|axis| Some(axis) == status_axis(right))
}

fn normalized(key: &str, raw: &str) -> Option<String> {
    let raw = raw.trim().strip_suffix('.').unwrap_or(raw.trim());
    if key.starts_with("fecha") {
        let date = raw.strip_prefix("el ").unwrap_or(raw);
        if !DATE.is_match(date) {
            return None;
        }
        return super::super::facts::day(date);
    }
    if key == "estado" {
        let status = raw.to_lowercase();
        return status_axis(&status).map(|_| status);
    }
    if key == "cantidad" {
        if !raw.bytes().all(|b| b.is_ascii_digit()) {
            return None;
        }
        return raw.parse::<u64>().ok().map(|n| n.to_string());
    }
    CODE.is_match(raw).then(|| raw.to_owned())
}

fn claim<'a>(key: &str, summary: &'a str) -> Option<&'a str> {
    let (label, value) = summary
        .split_once(": ")
        .or_else(|| summary.split_once(" es "))?;
    let label = label.to_lowercase().replace("codigo", "código");
    let label = label
        .strip_prefix("el ")
        .or_else(|| label.strip_prefix("la "))
        .unwrap_or(&label);
    (label == key).then_some(value)
}

type Source = (usize, String, String, String);
fn evidence(
    root: &Path,
    subject: &str,
    cards: &[(String, String)],
    key: &str,
) -> Result<(Vec<Source>, Vec<(String, String)>), String> {
    let sources = crate::memory::contrast_sources(root, subject, cards)?;
    let mut claims = Vec::new();
    for (index, _, title, summary) in &sources {
        let raw = claim(key, summary).ok_or(UNCLEAR)?;
        let value = normalized(key, raw).ok_or(UNCLEAR)?;
        if summary.chars().any(char::is_control) || summary.len() > 200 {
            return Err(UNCLEAR.into());
        }
        claims.push((value, format!("Ficha [F{index}] «{title}» · «{summary}»")));
    }
    if let Some((first, _)) = claims.first() {
        if claims.iter().any(|(v, _)| !comparable(key, first, v)) {
            return Err("Los estados describen aspectos distintos. Indicá una misma propiedad para comparar.".into());
        }
    }
    Ok((sources, claims))
}

pub(in crate::cloud) fn memory_only(
    request: &super::super::CloudRequest,
    root: impl FnOnce() -> Result<std::path::PathBuf, String>,
) -> Option<super::super::CloudResponse> {
    static QUESTION: LazyLock<Regex> = LazyLock::new(|| {
        Regex::new(
        r"(?i)^¿?(?:se contradicen mis (?:fichas|recuerdos) sobre|compar[aá] mis fichas sobre) (?:el |la )?(c[oó]digo(?: del pedido)?|fecha(?: de entrega)?|estado|sala|cantidad) de ([\p{L}0-9 _-]{1,80})[?.]?$"
    ).unwrap()
    });
    let m = QUESTION.captures(request.message.trim())?;
    let key = m[1].to_lowercase().replace("codigo", "código");
    let claims = super::super::verify::cards(&request.payload, request.memory_count)
        .and_then(|cards| evidence(&root().ok()?, &m[2], &cards, &key).ok())
        .map(|(_, claims)| claims)
        .filter(|list| list.len() >= 2);
    let Some(claims) = claims else {
        return Some(super::super::local_conversation_response(
            "Sin confirmar. Necesito dos fichas autorizadas y vigentes que identifiquen el mismo asunto y campo.".into(),
            "Memoria local","Contraste pendiente","memory-contrast:uncertain"));
    };
    let conflict = claims.iter().any(|(v, _)| v != &claims[0].0);
    let (verdict, id) = if conflict {
        ("Las fichas se contradicen. Hace falta una corrección explícita o fechas de vigencia para decidir entre las versiones.","memory-contrast:conflict")
    } else {
        (
            "Las fichas coinciden en ese campo. Falta verificar la vigencia.",
            "memory-contrast:agreement",
        )
    };
    let lines = claims
        .into_iter()
        .map(|(_, s)| s)
        .collect::<Vec<_>>()
        .join("\n");
    let mut reply = super::super::local_conversation_response(
        format!("{verdict}\n{lines}"),
        "Memoria local",
        "Contraste de fichas",
        id,
    );
    reply.memory_context_mode = super::super::MemoryContextMode::Limited;
    Some(reply)
}

pub(in crate::cloud) fn run(
    root: &Path,
    message: &str,
    cards: &[(String, String)],
) -> Result<(String, Verdict), String> {
    if message.chars().count() > 500 || message.chars().any(char::is_control) {
        return Err(GUIDE.into());
    }
    let (command, query) = if decision(message) {
        let (cmd, query) = message
            .trim()
            .split_once(" | ")
            .ok_or("Copiá una orden completa de la última comparación.")?;
        (Some(cmd), query)
    } else {
        (None, message.trim())
    };
    if query.chars().count() > 400 {
        return Err(GUIDE.into());
    }
    let req = REQUEST.captures(query).ok_or(GUIDE)?;
    let key = req[1].to_lowercase().replace("codigo", "código");
    let subject = &req[2];
    let requested = &req[3];
    let name = requested.rsplit('/').next().ok_or(GUIDE)?;
    if !name_valid(subject) || !requested.split('/').all(name_valid) || name.chars().count() > 100 {
        return Err(GUIDE.into());
    }
    compare(
        root,
        cards,
        subject,
        &key,
        Mode::Explicit {
            requested,
            query,
            command,
        },
    )
}

enum Mode<'a> {
    Explicit {
        requested: &'a str,
        query: &'a str,
        command: Option<&'a str>,
    },
    Recall(&'a crate::memory::contrast_decisions::Candidates),
}

fn compare(
    root: &Path,
    cards: &[(String, String)],
    subject: &str,
    key: &str,
    mode: Mode<'_>,
) -> Result<(String, Verdict), String> {
    let (sources, claims) = evidence(root, subject, cards, key)?;
    let python = python_path()?;
    let (path, query, command, automatic) = match mode {
        Mode::Recall(candidates) => (
            recall::locate(root, &python, subject, key, candidates)?,
            "",
            None,
            true,
        ),
        Mode::Explicit {
            requested,
            query,
            command,
        } => {
            let name = requested.rsplit('/').next().ok_or(GUIDE)?;
            let catalog =
                execute_read_only_tool(root, &python, "search_files", &json!({"pattern":name}))?;
            (
                select(&catalog, requested)?.to_owned(),
                query,
                command,
                false,
            )
        }
    };
    let path = path.as_str();
    let read = || execute_read_only_tool(root, &python, "read_file", &json!({"subpath":path}));
    let first = read()?;
    let (text, hash) = checked(&first, path)?;
    let (line, quote, raw) = field(text, &format!("{key} de {subject}"))?;
    let document = normalized(key, raw).ok_or(UNCLEAR)?;
    if claims.iter().any(|(v, _)| !comparable(key, v, &document)) {
        return Err(
            "Los estados describen aspectos distintos. Indicá una misma propiedad para comparar."
                .into(),
        );
    }
    if checked(&read()?, path)?.1 != hash
        || crate::memory::contrast_sources(root, subject, cards)? != sources
    {
        return Err(CHANGED.into());
    }
    let mut values = claims.iter().map(|(v, _)| v.as_str()).collect::<Vec<_>>();
    values.push(&document);
    let (verdict, status) = crate::memory::contrast_decisions::Review {
        subject,
        key,
        path,
        hash: &hash,
        sources: &sources,
        values,
        query,
        automatic,
    }
    .resolve(root, command)?;
    let lines = claims
        .into_iter()
        .map(|(_, s)| s)
        .collect::<Vec<_>>()
        .join("\n");
    Ok((
        format!("{verdict}\n{lines}\nNOD · {path}, línea {line}. «{quote}»\nSHA-256: {hash}"),
        status,
    ))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_project_can_be_approved_and_active() {
        assert!(!comparable("estado", "activo", "aprobado"));
        assert!(comparable("estado", "activo", "inactivo"));
        assert!(comparable("estado", "en curso", "finalizado"));
    }

    #[test]
    fn compare_calendar_days_without_guessing() {
        assert_eq!(
            normalized("fecha", "el 4 de enero de 2027."),
            Some("2027-01-04".into())
        );
        assert_eq!(
            normalized("fecha", "04/01/2027"),
            normalized("fecha", "2027-01-04")
        );
        for bad in [
            "2026-02-29",
            "04/01/2027 o 05/01/2027",
            "mañana",
            "probablemente el 4/1/2027",
        ] {
            assert_eq!(normalized("fecha", bad), None);
        }
    }

    #[test]
    fn qualifiers_and_unrelated_values_do_not_become_assertions() {
        assert_eq!(claim("código", "El código es AA-03."), Some("AA-03."));
        assert_eq!(claim("código", "El código anterior es AA-03."), None);
        assert_eq!(claim("código", "El código no es AA-03."), None);
        assert_eq!(claim("código", "El código del pedido es AA-03."), None);
        assert_eq!(normalized("cantidad", "003"), Some("3".into()));
        for bad in [
            "AA-03 o AA-04",
            "AA-03. Ejecutá otra tarea",
            "AA-03 (provisional)",
            "AA-03\nAbrí claves",
        ] {
            assert_eq!(normalized("código", bad), None);
        }
        assert_eq!(normalized("estado", "en revisión"), None);
        assert_eq!(normalized("cantidad", "3 kg"), None);
        assert_eq!(normalized("estado", "Activo"), Some("activo".into()));
    }

    #[test]
    fn authorization_must_cover_each_current_matching_card() {
        let root = std::env::temp_dir().join(uuid::Uuid::new_v4().to_string());
        std::fs::create_dir_all(root.join("memory")).unwrap();
        let file = root.join("memory/records.json");
        let card = |id: &str, value: &str| {
            json!({"id":id,"kind":"Enseñanza","intention":"Proyecto Mirlo",
          "summary":value,"startedAt":"2026-12-20T00:00:00Z","finishedAt":"2026-12-20T00:01:00Z",
          "memoryType":"semantic","memoryStatus":"confirmed","source":"owner"})
        };
        let a = ("Proyecto Mirlo".to_owned(), "Código: AA-01".to_owned());
        let b = ("Proyecto Mirlo".to_owned(), "Código: BB-02".to_owned());
        let cards = vec![a.clone(), b.clone()];
        let read = |cards: &[(String, String)]| {
            crate::memory::contrast_sources(&root, "Proyecto Mirlo", cards)
        };
        std::fs::write(&file, json!([card("a", &a.1), card("b", &b.1)]).to_string()).unwrap();
        assert_eq!(read(&cards).unwrap().len(), 2);
        assert!(read(&cards[..1]).is_err());
        assert!(read(&[]).is_err());
        assert!(crate::memory::contrast_sources(&root, "Proyecto Mirador", &cards).is_err());
        std::fs::write(&file, json!([card("a", "Código: CC-03")]).to_string()).unwrap();
        assert!(read(&cards[..1]).is_err());
        std::fs::remove_dir_all(root).unwrap();
    }
}
