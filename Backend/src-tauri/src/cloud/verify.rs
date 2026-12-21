//! Single identifier lookups only. A model cannot introduce a new value or source.
use super::{CloudRequest, MemoryContextMode};
use regex::Regex;
use std::sync::LazyLock;

static QUESTION: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"(?i)^¿?(?:cuál|cual|qué|que|cuál es|cuál era)\b[^?\n]*\b(?:c[oó]digo|identificador|matr[ií]cula|n[uú]mero de inventario)\b[^?\n]*\??$").unwrap()
});
static CODE: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"\b[A-ZÁÉÍÓÚÑ]{2,20}[0-9]*-[0-9]{1,12}\b").unwrap());
static ENTRY: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r#"^- \[F([1-4])\] ("(?:[^"\\]|\\.)*") \[HECHO ENSEÑADO Y CONFIRMADO\] ("(?:[^"\\]|\\.)*"): ("(?:[^"\\]|\\.)*")(?: · .*)?$"#).unwrap()
});
static CITE: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"\[F([1-4])\]").unwrap());

const DOUBT: &str = "No pude confirmar ese identificador con las fichas disponibles.";
pub(super) struct Review {
    pub text: String,
    pub audit: &'static str,
}
fn withheld(audit: &'static str) -> Review {
    Review {
        text: DOUBT.into(),
        audit,
    }
}

pub(super) fn cards(payload: &str, count: usize) -> Option<Vec<(String, String)>> {
    let section = crate::conversation::attribution::memory_section(payload)?;
    if !(1..=4).contains(&count)
        || section.contains("(referencia recortada)")
        || section.starts_with("REFERENCIA COMPARTIDA ")
        || section.contains("VIGENCIA ")
    {
        return None;
    }
    let mut cards = Vec::new();
    for line in section.lines().filter(|l| l.starts_with("- ")) {
        let m = ENTRY.captures(line)?;
        if m[1].parse::<usize>().ok()? != cards.len() + 1 || m[2] != m[3] {
            return None;
        }
        let title: String = serde_json::from_str(&m[2]).ok()?;
        let fact: String = serde_json::from_str(&m[4]).ok()?;
        cards.push((title, fact));
    }
    (cards.len() == count).then_some(cards)
}

pub(super) fn words(s: &str) -> Vec<String> {
    s.split(|c: char| !c.is_alphanumeric())
        .filter(|w| !w.is_empty())
        .map(str::to_lowercase)
        .collect()
}
fn exact_subject(question: &str, title: &str, fact: &str) -> bool {
    let available = words(&format!("{title} {fact}"));
    let terms = words(question);
    let mut meaningful = false;
    for term in terms {
        if matches!(
            term.as_str(),
            "cuál"
                | "cual"
                | "qué"
                | "que"
                | "el"
                | "la"
                | "de"
                | "del"
                | "es"
                | "en"
                | "para"
                | "tiene"
                | "código"
                | "codigo"
                | "identificador"
        ) {
            continue;
        }
        meaningful = true;
        if !available.contains(&term) {
            return false;
        }
    }
    meaningful
}

// Resolve only fully structured current facts. Free prose still needs the
// normal model and specialist review. Never select a winner by retrieval rank.
pub(super) fn direct_identifier(r: &CloudRequest) -> Option<super::CloudResponse> {
    static QUERY: LazyLock<Regex> = LazyLock::new(|| {
        Regex::new(r"(?i)^¿?(?:cu[aá]l es|qu[eé] es) el c[oó]digo del (pedido|env[ií]o|pago|recibo) del (proyecto [\p{L}\d_-]{2,48})\??$").unwrap()
    });
    static FACT: LazyLock<Regex> = LazyLock::new(|| {
        Regex::new(r"^(?i:el c[oó]digo del (pedido|env[ií]o|pago|recibo) es) ([A-ZÁÉÍÓÚÑ]{2,20}[0-9]*-[0-9]{1,12})\.?$").unwrap()
    });
    if r.provider != "llamacpp" || r.vision.is_some() || r.voice_session_id.is_some()
        || !r.local_versions.is_empty() || super::nod_evidence::requested(&r.message)
    {
        return None;
    }
    let query = QUERY.captures(r.message.trim())?;
    let normalize = |s: &str| s.to_lowercase().replace('í', "i");
    let mut matches = Vec::new();
    for (i, (title, fact)) in cards(&r.payload, r.memory_count)?.iter().enumerate() {
        if title.to_lowercase() != query[2].to_lowercase() {
            return None;
        }
        let row = FACT.captures(fact.trim())?;
        if normalize(&row[1]) == normalize(&query[1]) {
            matches.push((row[2].to_string(), format!("{fact} [F{}]", i + 1)));
        }
    }
    let (first, _) = matches.first()?;
    let conflict = matches.iter().any(|(code, _)| code != first);
    let mut text = matches.into_iter().map(|(_, quote)| quote).collect::<Vec<_>>().join("\n");
    if conflict {
        text = format!("Las fichas discrepan. Falta una corrección confirmada para elegir el código vigente.\n{text}");
    }
    let mut response = super::local_conversation_response(text, "Memoria local",
        if conflict { "Códigos en conflicto" } else { "Código documentado" }, "memory-code");
    response.memory_context_mode = MemoryContextMode::Full;
    Some(response)
}

pub(super) async fn check(
    r: &CloudRequest,
    mode: MemoryContextMode,
    id: &str,
    answer: &str,
) -> Option<Review> {
    let question = r.message.trim();
    if r.provider != "llamacpp"
        || mode != MemoryContextMode::Full
        || r.vision.is_some()
        || r.voice_session_id.is_some()
        || id.starts_with("desktop:")
        || id.starts_with("workspace:")
        || !QUESTION.is_match(question)
    {
        return None;
    }
    let sources = cards(&r.payload, r.memory_count)?;
    let mut codes = CODE.find_iter(answer);
    let Some(code) = codes.next() else {
        return (answer.contains("[F") && answer.contains('-'))
            .then(|| withheld("LOCAL_IDENTIFIER_WITHHELD"));
    };
    let code = code.as_str();
    let reject = || Some(withheld("LOCAL_IDENTIFIER_WITHHELD"));
    let missing_citation = !answer.contains('[') && !answer.contains(']');
    if codes.next().is_some()
        || (!missing_citation
            && (answer.matches("[F").count() != 1 || CITE.find_iter(answer).count() != 1))
    {
        return reject();
    }
    let mut matching = sources
        .iter()
        .enumerate()
        .filter(|(_, (_, fact))| CODE.find_iter(fact).any(|m| m.as_str() == code));
    let Some((idx, (title, fact))) = matching.next() else {
        return reject();
    };
    let candidate = format!("{code} [F{}]", idx + 1);
    if matching.next().is_some()
        || (!missing_citation && !answer.contains(&format!("[F{}]", idx + 1)))
    {
        return reject();
    }
    let direct = !missing_citation
        && sources.len() == 1
        && !words(fact).iter().any(|w| {
            matches!(
                w.as_str(),
                "no" | "anulado" | "antes" | "pendiente" | "quizás" | "posible" | "descartado"
            )
        })
        && CODE.find_iter(fact).count() == 1
        && exact_subject(question, title, fact);
    if direct {
        return Some(Review {
            text: answer.into(),
            audit: "LOCAL_IDENTIFIER_MATCH",
        });
    }
    let mut input = String::new();
    for (i, (name, summary)) in sources.iter().enumerate() {
        input.push_str(&format!(
            "[F{}] {}: {}\n",
            i + 1,
            serde_json::to_string(name).ok()?,
            serde_json::to_string(summary).ok()?
        ));
    }
    input.push_str(question);
    Some(match crate::local_inference::review_identifier(input).await {
        Some(v) if v.trim_end_matches('.') == candidate => Review {
            // A recovered reference supports the identifier only, never other generated prose.
            text: if missing_citation {
                candidate
            } else {
                answer.into()
            },
            audit: "LOCAL_IDENTIFIER_AGREED",
        },
        Some(_) if fact.len() <= 240 && !fact.contains(['[',']','\n','\r','«','»'])
            && CODE.find_iter(fact).count()==1 => Review {
            text: format!("La ficha dice «{fact}» [F{}]. No consta que ese código corresponda al dato solicitado.",idx+1),
            audit:"LOCAL_IDENTIFIER_DISAGREEMENT",
        },
        Some(_) => withheld("LOCAL_IDENTIFIER_DISAGREEMENT"),
        None => withheld("LOCAL_IDENTIFIER_UNAVAILABLE"),
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    fn fixture(question: &str, facts: &[&str]) -> CloudRequest {
        let entries=facts.iter().enumerate().map(|(i,fact)|format!("- [F{}] \"Proyecto Mirlo\" [HECHO ENSEÑADO Y CONFIRMADO] \"Proyecto Mirlo\": \"{fact}\"",i+1)).collect::<Vec<_>>().join("\n");
        CloudRequest{local_versions:vec![],avatar_text:false,behavior:None,vision:None,voice_session_id:None,
        message:question.into(),payload:format!("RECUERDOS LOCALES RECUPERADOS Y AUTORIZADOS\nCita la ficha con su marca exacta [F1] o [F2].\n{entries}\n\nMENSAJE ACTUAL\n{question}"),provider:"llamacpp".into(),model:crate::local_inference::GEMMA_MODEL.into(),history_count:0,memory_count:facts.len()}
    }
    fn run(r: &CloudRequest, answer: &str) -> Option<Review> {
        tauri::async_runtime::block_on(check(r, MemoryContextMode::Full, "chat", answer))
    }
    const QUESTION1: &str = "¿Cuál es el código del pedido del proyecto Mirlo?";
    #[test]
    fn routes_exact_facts_and_preserves_conflicts() {
        let one = "El código del pedido es JADE-39.";
        let two = "El código del envío es LUNA-18.";
        let mut r = fixture(QUESTION1, &[two, one]);
        let direct = direct_identifier(&r).unwrap();
        assert_eq!(direct.text, format!("{one} [F2]"));
        assert_eq!(direct.input_tokens, 0);
        r.avatar_text = true;
        assert!(direct_identifier(&r).is_some());
        r.voice_session_id = Some("voice".into());
        assert!(direct_identifier(&r).is_none());
        let conflict = direct_identifier(&fixture(QUESTION1, &[one,"El código del pedido es SOL-41."])).unwrap();
        for part in ["discrepan", "JADE-39", "SOL-41", "[F1]", "[F2]"] {
            assert!(conflict.text.contains(part));
        }
        for fact in ["Antes el código del pedido era MAR-12.", "El código del pedido es JADE-39. Anulado.", "Pedido pendiente"] {
            assert!(direct_identifier(&fixture(QUESTION1, &[one, fact])).is_none());
        }
        for q in ["¿Cuál es el código del pedido del proyecto Norte?", "¿Qué dice Pedido en datos.md?", "¿Cuál era el código del pedido del proyecto Mirlo?"] {
            assert!(direct_identifier(&fixture(q, &[one])).is_none());
        }
    }

    #[test]
    fn validates_before_inference() {
        let mut r = fixture(QUESTION1, &["El código del pedido es JADE-39."]);
        assert_eq!(
            run(&r, "JADE-39 [F1]").unwrap().audit,
            "LOCAL_IDENTIFIER_MATCH"
        );
        for bad in [
            "JADE-3 [F1]",
            "JADE-39 [F2]",
            "JADE-39 [F9]",
            "JADE-39 y CIELO-54 [F1]",
        ] {
            assert_eq!(run(&r, bad).unwrap().text, DOUBT);
        }
        assert!(run(&r, "No consta").is_none());
        r.provider = "google".into();
        assert!(run(&r, "JADE-39 [F1]").is_none());
        r.provider = "llamacpp".into();
        r.payload = r
            .payload
            .replace("HECHO ENSEÑADO Y CONFIRMADO", "TEMA SIN CONFIRMACIÓN");
        assert!(run(&r, "JADE-39 [F1]").is_none());
        assert!(!exact_subject(
            "¿Cuál es el identificador del pago final?",
            "Mirlo",
            "Pago del anticipo JADE-39"
        ));
    }
    #[test]
    fn skips_unrelated_paths() {
        let mut r = fixture(QUESTION1, &["El código del pedido es JADE-39."]);
        for (mode, id) in [
            (MemoryContextMode::Limited, "chat"),
            (MemoryContextMode::None, "chat"),
            (MemoryContextMode::Full, "desktop:a"),
            (MemoryContextMode::Full, "workspace:a"),
        ] {
            assert!(tauri::async_runtime::block_on(check(&r, mode, id, "JADE-39 [F1]")).is_none());
        }
        r.voice_session_id = Some("test".into());
        assert!(run(&r, "JADE-39 [F1]").is_none());
        r.voice_session_id = None;
        r.message = "¿Qué ocurrió ayer?".into();
        assert!(run(&r, "JADE-39 [F1]").is_none());
    }

    #[test]
    fn unavailable_review_does_not_confirm() {
        let r = fixture(
            QUESTION1,
            &[
                &format!("El envío es LUNA-18. {}", "a".repeat(1801)),
                "El pedido es JADE-39.",
            ],
        );
        let result = run(&r, "JADE-39 [F2]").unwrap();
        assert_eq!(result.audit, "LOCAL_IDENTIFIER_UNAVAILABLE");
        assert_eq!(result.text, DOUBT);
    }

    #[test]
    #[ignore = "Requiere Gemma de CEQIA en 18089 y Qwen local"]
    fn notebook_qwen() {
        struct Cleanup;
        impl Drop for Cleanup {
            fn drop(&mut self) {
                let _ = crate::local_inference::runtime().stop();
            }
        }
        let _owned = if std::env::var_os("CEQIA_TEST_START_GEMMA").is_some() {
            crate::local_inference::runtime().start().unwrap();
            Some(Cleanup)
        } else {
            None
        };
        let client = crate::local_inference::client().unwrap();
        let base = "http://127.0.0.1:18089";
        let models: serde_json::Value = tauri::async_runtime::block_on(async {
            client
                .get(format!("{base}/v1/models"))
                .send()
                .await
                .unwrap()
                .json()
                .await
                .unwrap()
        });
        assert!(models["data"][0]["id"]
            .as_str()
            .unwrap()
            .contains(crate::local_inference::GEMMA_MODEL));
        let disputed = fixture(
            "¿Cuál es el identificador del recibo del pago final del proyecto Mirlo?",
            &["El recibo del anticipo es BRUMA-73."],
        );
        let good = fixture(
            QUESTION1,
            &[
                "El código del envío es LUNA-18.",
                "El código del pedido es JADE-39.",
            ],
        );
        let generate = |r: &CloudRequest| {
            let body = super::super::gemma_conversation_body(r, None).unwrap();
            let response: serde_json::Value = tauri::async_runtime::block_on(async {
                client
                    .post(format!("{base}/v1/chat/completions"))
                    .json(&body)
                    .timeout(std::time::Duration::from_secs(120))
                    .send()
                    .await
                    .unwrap()
                    .error_for_status()
                    .unwrap()
                    .json()
                    .await
                    .unwrap()
            });
            super::super::extract_cloud_response_text("llamacpp", &response)
        };
        for (r, proposed, expected) in [
            (&disputed, "BRUMA-73 [F1]", "LOCAL_IDENTIFIER_DISAGREEMENT"),
            (&good, "JADE-39 [F2]", "LOCAL_IDENTIFIER_AGREED"),
        ] {
            let actual = generate(r);
            println!("Gemma {actual:?}");
            let start = std::time::Instant::now();
            let reviewed = run(r, proposed).unwrap();
            println!(
                "Control {proposed} -> {} ({:?})",
                reviewed.audit,
                start.elapsed()
            );
            assert_eq!(reviewed.audit, expected);
            let rendered = crate::conversation::attribution::render_memory_citations(
                &r.message,
                &r.payload,
                &reviewed.text,
                true,
            );
            if expected == "LOCAL_IDENTIFIER_AGREED" {
                assert!(rendered.contains("JADE-39") && rendered.contains("ficha 2"));
            } else {
                assert!(
                    rendered.contains("anticipo")
                        && rendered.contains("ficha 1")
                        && rendered.contains("No consta")
                );
            }
            if actual.trim() != proposed {
                let checked = run(r, &actual);
                println!(
                    "Respuesta real {:?}",
                    checked.as_ref().map(|v| (&v.audit, &v.text))
                );
                if expected == "LOCAL_IDENTIFIER_AGREED"
                    && actual.contains("JADE-39")
                    && !actual.contains('[')
                {
                    assert_eq!(checked.unwrap().text, proposed);
                }
            }
        }
        assert!(!generate(&good).is_empty());
        for (i, request) in super::super::facts::fixtures().iter().take(4).enumerate() {
            let original = generate(request);
            assert!(!original.is_empty());
            let review = super::super::facts::check(request).unwrap();
            println!("Caso {} Gemma {original:?} -> {}", i + 1, review.text);
            assert_eq!(
                review.audit,
                if i < 2 {
                    "LOCAL_FACT_SUPPORTED"
                } else {
                    "LOCAL_FACT_CONFLICT"
                }
            );
        }
    }
}
