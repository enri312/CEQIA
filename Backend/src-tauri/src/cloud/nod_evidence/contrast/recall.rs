//! Natural questions reuse only explicit owner decisions. No model output,
//! previous assistant message or document instruction can approve a value.
use super::{claim, compare, execute_read_only_tool, json, name_valid, LazyLock, Regex, Verdict};
use crate::{
    cloud::{verify, CloudRequest},
    memory::contrast_decisions::{candidates, Candidates},
};
use std::path::Path;

const MISSING: &str = "Necesito las fichas autorizadas del asunto y un único documento asociado. Podés repetir el contraste indicando el archivo.";
const MULTIPLE: &str =
    "Hay varias versiones posibles. Indicá el proyecto y el documento en un contraste.";

pub(in crate::cloud) struct Lookup {
    subject: String,
    key: String,
    files: Candidates,
    cards: Vec<(String, String)>,
}
pub(in crate::cloud) type Pending = Option<Result<Lookup, String>>;

fn question(text: &str) -> Option<(String, String)> {
    static ASK: LazyLock<Regex> = LazyLock::new(|| {
        Regex::new(
        r"(?i)^¿?(?:(?:cu[aá]l (?:es|era)|decime|dime|recordame|recu[eé]rdame|me record[aá]s|me recuerdas|sab[eé]s) (?:el |la )?|qu[eé] )(c[oó]digo(?: del pedido)?|fecha(?: de entrega)?|estado|sala|cantidad) (?:de|del) ([\p{L}0-9 _-]{1,80})[?.]?$"
    ).unwrap()
    });
    let m = ASK.captures(text.trim())?;
    let subject = m[2].trim().to_owned();
    if !name_valid(&subject) {
        return None;
    }
    Some((m[1].to_lowercase().replace("codigo", "código"), subject))
}

// A short reference must identify a single project and field in this turn.
// Keep the precise field in the answer even when the question abbreviates it.
fn project(cards: &[(String, String)], key: &str) -> Result<(String, String), String> {
    let mut found = None;
    for (title, summary) in cards {
        if !title.to_lowercase().starts_with("proyecto ") {
            continue;
        }
        let field = if claim(key, summary).is_some() {
            key
        } else if key == "código" && claim("código del pedido", summary).is_some() {
            "código del pedido"
        } else {
            continue;
        };
        let pair = (title.clone(), field.to_owned());
        if found.as_ref().is_some_and(|previous| previous != &pair) {
            return Err(MULTIPLE.into());
        }
        found = Some(pair);
    }
    found.ok_or_else(|| MISSING.to_owned())
}

fn followup(text: &str) -> Option<(Option<String>, Option<String>)> {
    static FOLLOW: LazyLock<Regex> = LazyLock::new(|| {
        Regex::new(
        r"(?i)^¿?(?:qu[eé] corregimos|(?:recordame|recu[eé]rdame|decime|dime|cu[aá]l (?:es|era|fue)) (?:lo|el|la)(?: (c[oó]digo(?: del pedido)?|fecha(?: de entrega)?|estado|sala|cantidad))? que corregimos)(?: (hoy|ayer))?[?.]?$"
    ).unwrap()
    });
    let m = FOLLOW.captures(text.trim())?;
    Some((
        m.get(1)
            .map(|v| v.as_str().to_lowercase().replace("codigo", "código")),
        m.get(2).map(|v| v.as_str().to_lowercase()),
    ))
}

fn contextual(
    root: &Path,
    cards: Vec<(String, String)>,
    field: Option<String>,
    when: Option<String>,
) -> Result<Lookup, String> {
    let missing="No puedo identificar una corrección aprobada en las fichas de este turno para ese período. Indicá el asunto y el campo.";
    let day = match when.as_deref() {
        None => None,
        Some(w) => Some(
            crate::memory::contrast_decisions::local_day().ok_or(missing)? - i32::from(w == "ayer"),
        ),
    };
    let mut found: Option<(String, String, Candidates)> = None;
    for (title, text) in &cards {
        for key in [
            "código",
            "código del pedido",
            "fecha",
            "fecha de entrega",
            "estado",
            "sala",
            "cantidad",
        ] {
            if field.as_deref().is_some_and(|v| v != key) || claim(key, text).is_none() {
                continue;
            }
            if found
                .as_ref()
                .is_some_and(|(t, k, _)| t == title && k == key)
            {
                continue;
            }
            let files = candidates(root, title, key)?;
            if !files.approved(day) {
                continue;
            }
            if found.is_some() {
                return Err(MULTIPLE.into());
            }
            found = Some((title.clone(), key.to_owned(), files));
        }
    }
    let (subject, key, files) = found.ok_or(missing)?;
    Ok(Lookup {
        subject,
        key,
        files,
        cards,
    })
}

pub(in crate::cloud) async fn prepare(
    request: &CloudRequest,
    root: impl FnOnce() -> Result<std::path::PathBuf, String>,
) -> Pending {
    if request.provider != "llamacpp"
        || request.vision.is_some()
        || request.voice_session_id.is_some()
        || !request.local_versions.is_empty()
    {
        return None;
    }
    let context = followup(&request.message);
    let explicit = question(&request.message);
    if context.is_none() && explicit.is_none() {
        return None;
    }
    let cards = verify::cards(&request.payload, request.memory_count).unwrap_or_default();
    let root = root();
    tauri::async_runtime::spawn_blocking(move || {
        if let Some((field, when)) = context {
            return Some(root.and_then(|r| contextual(&r, cards, field, when)));
        }
        let (key, subject) = explicit?;
        let (subject, key) = if matches!(
            subject.to_lowercase().as_str(),
            "nuestro proyecto" | "mi proyecto" | "proyecto"
        ) {
            match project(&cards, &key) {
                Ok(t) => t,
                Err(e) => return Some(Err(e)),
            }
        } else {
            (subject, key)
        };
        let files = match root.and_then(|r| candidates(&r, &subject, &key)) {
            Ok(files) if files.is_empty() => return None,
            Ok(files) => files,
            Err(e) => return Some(Err(e)),
        };
        Some(Ok(Lookup {
            subject,
            key,
            files,
            cards,
        }))
    })
    .await
    .unwrap_or_else(|_| Some(Err(MISSING.into())))
}

pub(in crate::cloud) fn run(
    root: &Path,
    lookup: Result<Lookup, String>,
) -> Result<(String, Verdict), String> {
    let lookup = lookup?;
    let result = compare(
        root,
        &lookup.cards,
        &lookup.subject,
        &lookup.key,
        super::Mode::Recall(&lookup.files),
    )?;
    if candidates(root, &lookup.subject, &lookup.key)? != lookup.files {
        return Err(MISSING.into());
    }
    Ok(result)
}

pub(super) fn locate(
    root: &Path,
    python: &Path,
    subject: &str,
    key: &str,
    files: &Candidates,
) -> Result<String, String> {
    let catalog = execute_read_only_tool(root, python, "search_files", &json!({"pattern":"*"}))?;
    if catalog["limit_reached"] != false {
        return Err(MISSING.into());
    }
    let mut matched = None;
    for entry in catalog["entries"].as_array().ok_or(MISSING)? {
        if entry["type"] != "file" {
            continue;
        }
        let path = entry["path"].as_str().ok_or(MISSING)?;
        if !matches!(
            path.rsplit_once('.')
                .map(|(_, ext)| ext.to_lowercase())
                .as_deref(),
            Some("md" | "txt")
        ) || !path.split('/').all(name_valid)
        {
            continue;
        }
        if files.matches(subject, key, path) == Some(true) && matched.replace(path).is_some() {
            return Err(MULTIPLE.into());
        }
    }
    matched.map(str::to_owned).ok_or_else(|| MISSING.into())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn natural_questions_do_not_authorize_writes_or_historical_guesses() {
        assert_eq!(
            followup("¿Qué corregimos ayer?"),
            Some((None, Some("ayer".into())))
        );
        assert_eq!(
            followup("Recordame el código que corregimos"),
            Some((Some("código".into()), None))
        );
        assert!(followup("Recordame lo que corregimos y guardalo").is_none());
        for q in [
            "¿Cuál era el código del pedido del Proyecto Mirlo?",
            "Recordame el codigo del pedido de Proyecto Mirlo",
            "Decime el código del pedido de Proyecto Mirlo.",
        ] {
            assert_eq!(
                question(q),
                Some(("código del pedido".into(), "Proyecto Mirlo".into()))
            );
        }
        for q in [
            "Apruebo guardar AA-11",
            "Contrastá el estado de Proyecto Mirlo con nota.md",
            "¿Cuál es la fecha de entrega de Mirlo? Guardala",
            "¿Qué pasó ayer?",
        ] {
            assert!(question(q).is_none());
        }
        let mut cards = vec![("Proyecto Mirlo".into(), "El código es AA-11.".into())];
        assert_eq!(project(&cards, "código").unwrap().0, "Proyecto Mirlo");
        cards.push(("Proyecto Delta".into(), "El código es BB-22.".into()));
        assert!(project(&cards, "código").is_err());
        assert!(project(&cards, "cantidad").is_err());
        let mut order = vec![(
            "Proyecto Mirlo".into(),
            "El código del pedido es BB-22.".into(),
        )];
        assert_eq!(project(&order, "código").unwrap().1, "código del pedido");
        order.push(cards[0].clone());
        assert!(project(&order, "código").is_err());
    }
}
