//! Protect factual actor questions from importing the interlocutor's name from the persona.
use regex::Regex;
use std::sync::LazyLock;

const MEMORY_HEADER: &str = "RECUERDOS LOCALES RECUPERADOS Y AUTORIZADOS\n";
pub(crate) const NO_SUPPORTED_ACTOR: &str =
    "No consta una fuente que respalde esa atribución en los recuerdos disponibles.";

static ACTOR_QUESTION: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"(?i)(?:^|¿|[,;:]\s*)qui[eé]n\s+(?:hizo|dijo|pidió|solicitó|ordenó|autorizó|encargó|corrigió|revisó|entregó|realizó|(?:tiene|tenía|debe|debía)\s+que|(?:es|era)\s+(?:el|la)\s+responsable)\b")
        .expect("direct actor question")
});
static OWNER_NAME: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"(?i)\bcarlos\b").expect("interlocutor name"));
static JSON_STRING: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r#""(?:[^"\\]|\\.)*""#).expect("serialized reference string"));

pub(crate) fn unsupported_owner_name(question: &str, payload: &str, answer: &str) -> bool {
    if !ACTOR_QUESTION.is_match(question.trim()) || !OWNER_NAME.is_match(answer) {
        return false;
    }
    let memory = payload
        .split("\n\n")
        .take_while(|section| !section.starts_with("MENSAJE ACTUAL\n"))
        .find_map(|section| section.strip_prefix(MEMORY_HEADER));
    memory.is_some_and(|memory| !memory.lines().any(memory_text_mentions_owner))
}

fn memory_text_mentions_owner(line: &str) -> bool {
    let Some((_, body)) = line
        .strip_prefix("- [")
        .and_then(|line| line.split_once("] "))
    else {
        return false;
    };
    // A generic memory starts with a quoted title and then the quoted evidence.
    // Reported conversation starts with an unquoted speaker label and then its evidence.
    let evidence_index = usize::from(body.starts_with('"'));
    JSON_STRING
        .find_iter(body)
        .nth(evidence_index)
        .and_then(|value| serde_json::from_str::<String>(value.as_str()).ok())
        .is_some_and(|text| OWNER_NAME.is_match(&text))
}

#[cfg(test)]
mod tests {
    use super::*;

    const QUESTION: &str = "En el proyecto Fósforo, ¿quién pidió la revisión del acta?";

    fn payload(note: &str) -> String {
        format!("{MEMORY_HEADER}{note}\n\nMENSAJE ACTUAL\nCarlos Nuñez → Nyxia:\n{QUESTION}")
    }

    #[test]
    fn attribution_blocks_the_captured_responses_without_using_the_message_speaker_label() {
        let payload = payload(
            r#"- [RECUERDO LOCAL] "Solicitud de Fósforo": "Todavía no consta quién la pidió"."#,
        );
        for response in [
            "Carlos pidió la revisión del acta del proyecto Fósforo.",
            "Carlos Nuñez pidió la revisión del acta del proyecto Fósforo.",
            "Carlos pidió saber quién solicitó la revisión. Según el recuerdo, Nicolás la pidió.",
        ] {
            assert!(
                unsupported_owner_name(QUESTION, &payload, response),
                "{response}"
            );
        }
        assert!(!unsupported_owner_name(QUESTION, &payload, "No consta."));
        assert!(!unsupported_owner_name(
            QUESTION,
            &payload,
            "Raquel pidió la revisión."
        ));
    }

    #[test]
    fn names_in_titles_source_labels_and_window_text_do_not_count_as_evidence() {
        let mut text = payload(
            r#"- [RECUERDO LOCAL] "Carpeta de Carlos": "Todavía no consta" · Fuente: "Notas de Carlos""#,
        );
        text.insert_str(
            text.find("\n\nMENSAJE ACTUAL").unwrap(),
            "\n\nVENTANA AUTORIZADA\nTítulo: \"Carlos pidió revisarla\"",
        );
        assert!(unsupported_owner_name(
            QUESTION,
            &text,
            "Carlos la solicitó."
        ));
    }

    #[test]
    fn an_explicit_name_in_the_reference_is_preserved() {
        for note in [
            r#"- [RECUERDO LOCAL] "Acta": "Carlos solicitó la revisión del acta"."#,
            r#"- [DECLARACIÓN DE CARLOS] Carlos declaró: "Carlos pidió la revisión"."#,
            r#"- [RECUERDO LOCAL] "Acta": "El autor escribió: \"Carlos pidió la revisión\".""#,
        ] {
            assert!(
                !unsupported_owner_name(QUESTION, &payload(note), "Carlos la pidió."),
                "{note}"
            );
        }
    }

    #[test]
    fn ordinary_conversation_and_questions_without_a_memory_section_keep_their_path() {
        assert!(!unsupported_owner_name(
            "¿Quién fue Carlos III?",
            "MENSAJE ACTUAL\nPregunta",
            "Carlos III fue rey."
        ));
        assert!(!unsupported_owner_name(
            "¿Quién fue Carlos III?",
            &payload("Sin evidencia"),
            "Carlos III fue rey."
        ));
        assert!(!unsupported_owner_name(
            QUESTION,
            "MENSAJE ACTUAL\nPregunta",
            "Carlos pidió la revisión."
        ));
    }
}
