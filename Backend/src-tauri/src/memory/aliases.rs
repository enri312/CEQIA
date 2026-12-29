//! Local alias resolution for text chat and avatar. Never treats the model's words as evidence.
use super::model::{
    MemoryAccessibilityState, MemoryGraphEvidenceUse, MemoryRetentionState, MemorySession,
};
use regex::Regex;
use std::{
    collections::{BTreeSet, HashMap},
    fs,
    io::Read,
    path::{Path, PathBuf},
    sync::LazyLock,
};
static QUERY: LazyLock<Regex> = LazyLock::new(|| {
    let source: String = serde_json::from_str(include_str!(
        "../../../../Frontend/src/core/conversation/alias-query.json"
    ))
    .unwrap();
    Regex::new(&format!("(?i){source}")).unwrap()
});
struct Forms {
    name: Regex,
    label: Regex,
    explicit: Regex,
}
static FORMS: LazyLock<Forms> = LazyLock::new(|| {
    let forms: HashMap<String, String> = serde_json::from_str(include_str!(
        "../../../../Frontend/src/core/memory/alias-forms.json"
    ))
    .unwrap();
    let pattern = |key: &str| Regex::new(&format!("(?i){}", &forms[key])).unwrap();
    Forms {
        name: Regex::new(&forms["name"]).unwrap(),
        label: pattern("label"),
        explicit: pattern("explicit"),
    }
});
static RECENT: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"^(?i:(?:ayer |hoy )?(?:habl[eé] con|vi a|llam[eé] a|estuve con|me reun[ií] con)) (\p{Lu}[\p{L}'-]{1,39}(?: (?:de |del |de la )?\p{Lu}[\p{L}'-]{1,39}){0,3})[.!]?$").unwrap()
});
static TAUGHT: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r#"(?i)^(?:apodo|alias)(?:: | es )[«"“]?([\p{L}][\p{L}'-]{1,39})[»"”]?[.!]?$"#)
        .unwrap()
});
pub(crate) fn is_question(text: &str) -> bool {
    QUERY.is_match(text.trim())
}
fn subject(message: &str, history: &[String]) -> Option<String> {
    for text in std::iter::once(message).chain(history.iter().rev().map(String::as_str)) {
        let Some(query) = QUERY.captures(text.trim()) else {
            return RECENT.captures(text.trim()).map(|c| c[1].to_lowercase());
        };
        if let Some(name) = query.get(1).or_else(|| query.get(2)) {
            let name = name.as_str().to_lowercase();
            if !matches!(name.as_str(), "él" | "el" | "ella" | "esa persona") {
                return Some(name);
            }
        }
    }
    None
}
#[derive(Debug)]
struct Card {
    id: String,
    title: String,
    summary: Option<String>,
    person: String,
    alias: String,
}
fn declaration(title: &str, value: Option<&str>) -> Option<(String, String)> {
    let (person, alias) = if let Some(value) = value {
        (
            title.to_string(),
            TAUGHT.captures(value.trim())?[1].to_string(),
        )
    } else {
        let c = FORMS
            .label
            .captures(title.trim())
            .or_else(|| FORMS.explicit.captures(title.trim()))?;
        (c[1].to_string(), c[2].to_string())
    };
    FORMS.name.is_match(&person).then_some((person, alias))
}
fn candidates(root: &Path, key: &str) -> Result<Vec<Card>, ()> {
    let path = root.join("memory/records.json");
    if !fs::symlink_metadata(&path).map_err(|_| ())?.is_file() {
        return Err(());
    }
    let mut raw = String::new();
    fs::File::open(path)
        .map_err(|_| ())?
        .take(8 * 1024 * 1024 + 1)
        .read_to_string(&mut raw)
        .map_err(|_| ())?;
    if raw.len() > 8 * 1024 * 1024 {
        return Err(());
    }
    let records: Vec<MemorySession> = serde_json::from_str(&raw).map_err(|_| ())?;
    let refs = super::graph_references_from_source(&raw).map_err(|_| ())?;
    let index: HashMap<_, _> = refs
        .iter()
        .map(|r| (r.lifecycle.record_id.as_str(), r))
        .collect();
    let mut result = vec![];
    for row in records {
        if row.memory_status.as_deref() != Some("confirmed") {
            continue;
        }
        let node = index.get(row.id.as_str()).ok_or(())?;
        let life = &node.lifecycle;
        if life.suppressed
            || life.archived
            || life.accessibility == MemoryAccessibilityState::Dormant
            || life.retention == MemoryRetentionState::DeletionScheduled
        {
            continue;
        }
        let summary = match row.kind.as_str() {
            "Conversación" if node.evidence_use == MemoryGraphEvidenceUse::EpisodeOnly => None,
            "Enseñanza"
                if row.memory_type.as_deref() == Some("semantic")
                    && node.evidence_use == MemoryGraphEvidenceUse::OwnerConfirmedContent =>
            {
                Some(row.summary.ok_or(())?)
            }
            _ => continue,
        };
        let Some((person, alias)) = declaration(&row.intention, summary.as_deref()) else {
            continue;
        };
        let full = person.to_lowercase();
        if full == key || alias.to_lowercase() == key || full.split_whitespace().next() == Some(key)
        {
            result.push(Card {
                id: row.id,
                title: row.intention,
                summary,
                person,
                alias,
            });
            if result.len() > 4 {
                break;
            }
        }
    }
    Ok(result)
}
#[tauri::command]
pub(crate) fn alias_preview(
    app: tauri::AppHandle,
    message: String,
    history: Vec<String>,
) -> Result<Vec<String>, String> {
    if history.len() > 10 || !is_question(&message) {
        return Ok(vec![]);
    }
    let Some(key) = subject(&message, &history) else {
        return Ok(vec![]);
    };
    let cards = candidates(&crate::util::ceqia_data_root_path(&app)?, &key).unwrap_or_default();
    if cards.len() > 4 {
        return Ok(vec![]);
    }
    Ok(cards.into_iter().map(|c| c.id).collect())
}
pub(crate) struct Answer {
    pub text: String,
    pub kind: &'static str,
    pub used: bool,
}
fn ask(text: &str) -> Answer {
    Answer {
        text: text.into(),
        kind: "alias-uncertain",
        used: false,
    }
}
pub(crate) fn answer(
    message: &str,
    payload: &str,
    history_count: usize,
    memory_count: usize,
    reviewed: Vec<(String, Option<String>)>,
    root: impl FnOnce() -> Result<PathBuf, String>,
) -> Answer {
    let history: Vec<String> = payload
        .split("\n\n")
        .next()
        .and_then(|s| {
            s.strip_prefix("HISTORIAL LOCAL AUTORIZADO · SOLO MENSAJES DEL PROPIETARIO\n")
        })
        .and_then(|s| {
            s.lines()
                .map(|line| {
                    serde_json::from_str::<String>(line.strip_prefix("Carlos Nuñez: ")?).ok()
                })
                .collect::<Option<Vec<_>>>()
        })
        .filter(|h| h.len() == history_count)
        .unwrap_or_default();
    let Some(key) = subject(message, &history) else {
        return ask("¿A quién te referís? Decime su nombre completo o apodo. No tengo un referente claro en el historial autorizado.");
    };
    if reviewed.is_empty() || reviewed.len() != memory_count {
        return ask("No tengo una coincidencia suficientemente precisa en las fichas autorizadas. ¿Podés indicar el nombre completo y revisar los recuerdos incluidos?");
    }
    let Some(cards) = root().ok().and_then(|p| candidates(&p, &key).ok()) else {
        return ask("No pude verificar las fichas actuales. ¿Podés revisar los recuerdos?");
    };
    if cards.len() != reviewed.len()
        || !cards
            .iter()
            .zip(&reviewed)
            .all(|(c, (t, s))| c.title == *t && c.summary == *s)
    {
        return ask("Las fichas disponibles no coinciden con la revisión. Volvé a revisar el mensaje antes de identificar a la persona.");
    }
    let people: BTreeSet<_> = cards.iter().map(|c| c.person.as_str()).collect();
    let aliases: BTreeSet<_> = cards.iter().map(|c| c.alias.to_lowercase()).collect();
    let lines = cards
        .iter()
        .enumerate()
        .map(|(i, c)| format!("{} figura como «{}» [F{}].", c.person, c.alias, i + 1))
        .collect::<Vec<_>>()
        .join(" ");
    let (text, kind) = if people.len() > 1 {
        (format!("Hay varias coincidencias. {lines} ¿A quién te referís? Respondé «Me refiero a» y su nombre completo."),"alias-choice")
    } else if aliases.len() > 1 {
        (
            format!("{lines} No sé qué apodo preferís usar. ¿Cuál corresponde acá?"),
            "alias-choice",
        )
    } else {
        (
            format!("Según las fichas que revisaste, {lines}"),
            "alias-resolved",
        )
    };
    Answer {
        text,
        kind,
        used: true,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn history_is_scoped_to_the_current_person() {
        assert_eq!(
            subject("¿Y ella?", &["Ayer hablé con Majo".into()]).as_deref(),
            Some("majo")
        );
        assert_eq!(
            declaration("El apodo de María López es Majo.", None)
                .unwrap()
                .1,
            "Majo"
        );
        assert!(declaration("¿A Luis Campos le dicen Lucho?", None).is_none());
        assert!(declaration("Luis Campos no se llama Lucho", None).is_none());
        let previous = vec![
            "¿Quién es Lucho?".to_string(),
            "Me refiero a Luis Campos".into(),
        ];
        assert_eq!(subject("¿Y él?", &previous).as_deref(), Some("luis campos"));
        assert_eq!(subject("¿De quién hablábamos?", &[]), None);
        assert_eq!(
            subject(
                "¿Y ella?",
                &["¿Quién es Majo?".into(), "Cambiemos de tema".into()]
            ),
            None
        );
        assert_eq!(
            subject("¿Qué recuerdas de Majo?", &previous).as_deref(),
            Some("majo")
        );
        assert!(!is_question("¿Quién es el responsable del pedido?"));
    }

    #[test]
    fn reviewed_aliases_only_and_conflicts_are_not_resolved_by_order() {
        let root = std::env::temp_dir().join(uuid::Uuid::new_v4().to_string());
        std::fs::create_dir_all(root.join("memory")).unwrap();
        let labels = [
            "A Luis Fernández le dicen Lucho",
            "Luis Campos, alias Lucho",
        ];
        let records=labels.map(|title|serde_json::json!({"id":title.split_whitespace().next().unwrap(),"kind":"Conversación","memoryType":"episodic","memoryStatus":"confirmed","intention":title,"summary":"alias inventado","startedAt":"2026-11-01T00:00:00Z","source":"owner"}));
        let path = root.join("memory/records.json");
        std::fs::write(&path, serde_json::to_vec(&records).unwrap()).unwrap();
        let cards = labels.map(|t| (t.to_string(), None)).to_vec();
        let ask = |cards: Vec<(String, Option<String>)>| {
            answer("¿Quién es Lucho?", "", 0, cards.len(), cards, || {
                Ok(root.clone())
            })
        };
        assert_eq!(ask(cards.clone()).kind, "alias-choice");
        assert_eq!(ask(cards[..1].to_vec()).kind, "alias-uncertain");
        assert!(candidates(&root, "inventado").unwrap().is_empty());
        let mut changed = records;
        changed[0]["memoryStatus"] = serde_json::json!("archived");
        std::fs::write(&path, serde_json::to_vec(&changed).unwrap()).unwrap();
        assert!(!ask(cards.clone()).used);
        assert_eq!(ask(cards[1..].to_vec()).kind, "alias-resolved");
        assert!(
            !answer("¿Quién es Lucho?", "", 0, 0, vec![], || panic!(
                "no access"
            ))
            .used
        );
        std::fs::remove_dir_all(root).unwrap();
    }
}
