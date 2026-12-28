//! Direct questions about a named subject. Rebuild from evidence, never from generated names.
use super::{verify::Review, CloudRequest};
use regex::Regex;
use std::sync::LazyLock;

#[derive(serde::Deserialize)]
pub(super) struct Version {
    #[serde(rename = "ref")]
    index: usize,
    title: String,
    value: String,
}

macro_rules! pattern {
    ($name:ident, $rule:literal) => {
        static $name: LazyLock<Regex> = LazyLock::new(|| Regex::new($rule).unwrap());
    };
}
pattern!(
    SUBJECT,
    r"(?i:\b(?:proyecto|reunión|taller|equipo|informe|sensor|notebook|entrega de))\s+\p{Lu}[\p{L}\d-]*"
);
pattern!(
    ASK_PERSON,
    r"(?i)^¿?qui[eé]n (autorizó|aprobó|revisó|firmó|solicitó|entregó)\b"
);
pattern!(
    ASK_DATE,
    r"(?i)^¿?(?:cuál es la fecha|qu[eé] (?:fecha|día)|cuándo)\b"
);
pattern!(
    PERSON,
    r"^(?:Corrección (?:aprobada|confirmada):\s*)?(\p{Lu}\p{Ll}+(?: \p{Lu}\p{Ll}+){0,2}) (autorizó|aprobó|revisó|firmó|solicitó|entregó)\b"
);
pattern!(
    ASK_CODE,
    r"(?i)\b(?:sala|modelo|respaldo|resguardo|copia de seguridad)\b"
);
pattern!(CODE, r"^[A-ZÁÉÍÓÚÑ]{2,20}[0-9]*-[0-9]{1,12}$");
pattern!(NAME, r"^\p{Lu}\p{Ll}+(?: \p{Lu}\p{Ll}+){0,2}$");
pattern!(
    DATE,
    r"(?i)\b(?:fecha\b[^.!?;]{0,45}?\b(?:es|será|queda para)|se hará el|se reprogramó para el|se realizará el)\s+(?:el\s+)?([0-9]{4}-[0-9]{2}-[0-9]{2}|[0-9]{1,2}/[0-9]{1,2}/[0-9]{4}|(?:[0-9]{1,2}|primer[oa]) de \p{L}+ del? [0-9]{4})\b"
);
pattern!(
    UNSAFE,
    r"(?i)\b(?:no|nunca|antes|anterior|reemplazada|revocada|pendiente|posible|quizás|podría|propuesta|tentativa|sin confirmar|en revisión|desde|hasta|si|según rumores|o)\b|[?\[\]<>]"
);
pattern!(
    CONFLICT,
    r#"^- \[F([1-4])\] ("(?:[^"\\]|\\.)*") \[CONFLICTO DEL DATO PEDIDO\] \[TEMA SIN CONFIRMACIÓN"#
);

pub(super) fn day(raw: &str) -> Option<String> {
    let lower = raw.to_lowercase();
    let parts: Vec<_> = lower.split_whitespace().collect();
    let iso = if let [d, "de", month, "de" | "del", year] = parts.as_slice() {
        let m="enero febrero marzo abril mayo junio julio agosto septiembre octubre noviembre diciembre".split_whitespace()
            .position(|x|x==*month || (x=="septiembre" && *month=="setiembre"))?+1;
        let d = if matches!(*d, "primero" | "primera") {
            1
        } else {
            d.parse::<u8>().ok()?
        };
        format!("{year}-{m:02}-{d:02}")
    } else if raw.contains('/') {
        let mut it = raw.split('/');
        let d = it.next()?.parse::<u8>().ok()?;
        let m = it.next()?.parse::<u8>().ok()?;
        format!("{}-{m:02}-{d:02}", it.next()?)
    } else {
        raw.to_string()
    };
    crate::capabilities::validate_timestamp("fecha", &format!("{iso}T00:00:00Z")).ok()?;
    Some(iso)
}

fn citation(index: usize, title: &str) -> String {
    format!("(ficha {index} «{}»)", title.replace(['\r', '\n'], " "))
}

fn pending() -> Review {
    Review {
        text: "No pude verificar ese dato. Hace falta una ficha que lo vincule claramente con el asunto consultado.".into(),
        audit: "LOCAL_FACT_PENDING",
    }
}

fn disputed(lines: Vec<String>) -> Review {
    Review {
        text: format!("Hay versiones distintas y ninguna está confirmada. {} Falta una corrección explícita o una fuente que indique cuál está vigente.",lines.join(" ")),
        audit: "LOCAL_FACT_CONFLICT",
    }
}

fn masked(r: &CloudRequest, section: &str, person: bool, coded: bool) -> Review {
    let mut versions = Vec::new();
    let mut distinct = std::collections::HashSet::new();
    if r.local_versions.len() > 8 {
        return pending();
    }
    for line in section
        .lines()
        .filter(|s| s.starts_with("- ") && s.contains("[CONFLICTO DEL DATO PEDIDO]"))
    {
        let Some(m) = CONFLICT.captures(line) else {
            return pending();
        };
        let index = usize::from(m[1].as_bytes()[0] - b'0');
        let Ok(title) = serde_json::from_str::<String>(&m[2]) else {
            return pending();
        };
        if index > r.memory_count || line.contains("(referencia recortada)") {
            return pending();
        }
        let before = versions.len();
        for v in r
            .local_versions
            .iter()
            .filter(|v| v.index == index && v.title == title)
        {
            if v.value.len() > 80
                || !(if person {
                    NAME.is_match(&v.value)
                } else if coded {
                    CODE.is_match(&v.value)
                } else {
                    day(&v.value).as_ref() == Some(&v.value)
                })
            {
                return pending();
            }
            distinct.insert(&v.value);
            versions.push(format!(
                "Se menciona {} {}.",
                v.value,
                citation(index, &title)
            ));
        }
        if before == versions.len() {
            return pending();
        }
    }
    if distinct.len() > 1 {
        disputed(versions)
    } else {
        pending()
    }
}

pub(super) fn check(r: &CloudRequest) -> Option<Review> {
    let q = r.message.trim();
    let lower = q.to_lowercase();
    let action = ASK_PERSON.captures(&lower).map(|m| m[1].to_string());
    let coded = ASK_CODE.is_match(q);
    if (action.is_none() && !ASK_DATE.is_match(q) && !coded)
        || q.matches('?').count() != 1
        || !q.ends_with('?')
        || SUBJECT.find_iter(q).count() != 1
        || lower.contains(" y ")
        || lower.contains(" o ")
    {
        return None;
    }
    let subject = SUBJECT.find(q)?.as_str().to_lowercase();
    let section = crate::conversation::attribution::memory_section(&r.payload)?;
    if section.contains("VIGENCIA ")
        || section.contains("Respondé para el día solicitado")
        || section.contains("FECHA HISTÓRICA")
        || section.starts_with("REFERENCIA COMPARTIDA")
    {
        return None;
    }
    if section.contains("[CONFLICTO DEL DATO PEDIDO]") {
        return Some(masked(r, section, action.is_some(), coded));
    }
    if coded {
        return None;
    }
    let cards = super::verify::cards(&r.payload, r.memory_count)?;
    let mut statements = Vec::new();
    let mut values = std::collections::HashSet::new();
    for (i, (title, fact)) in cards.iter().enumerate() {
        for clause in fact.split(['.', ';', '\n']).map(str::trim) {
            let context = format!("{title} {clause}");
            let mut subjects = SUBJECT
                .find_iter(&context)
                .map(|m| m.as_str().to_lowercase());
            if subjects.next().as_ref() != Some(&subject) || subjects.any(|s| s != subject) {
                continue;
            }
            let available = super::verify::words(&context);
            if super::verify::words(q).iter().any(|word| {
                !matches!(
                    word.as_str(),
                    "cuál"
                        | "qué"
                        | "que"
                        | "fecha"
                        | "día"
                        | "cuándo"
                        | "es"
                        | "el"
                        | "la"
                        | "de"
                        | "del"
                        | "para"
                        | "quién"
                        | "quien"
                        | "tiene"
                        | "se"
                        | "hará"
                ) && !available.contains(word)
            }) {
                continue;
            }
            let value = if let Some(verb) = &action {
                let Some(m) = PERSON.captures(clause) else {
                    continue;
                };
                if &m[2] != verb {
                    continue;
                }
                m[1].to_string()
            } else {
                let Some(m) = DATE.captures(clause) else {
                    continue;
                };
                let Some(iso) = day(&m[1]) else {
                    return Some(pending());
                };
                iso
            };
            if UNSAFE.is_match(&context)
                || UNSAFE.is_match(fact)
                || clause.len() > 300
                || clause.contains(" y ")
                || DATE.find_iter(clause).count() > 1
            {
                return Some(pending());
            }
            values.insert(value);
            statements.push(format!("«{clause}» {}.", citation(i + 1, title)));
        }
    }
    Some(match values.len() {
        0 => pending(),
        1 => Review {
            text: statements.join(" "),
            audit: "LOCAL_FACT_SUPPORTED",
        },
        _ => disputed(statements),
    })
}

#[cfg(test)]
pub(super) fn fixtures() -> Vec<CloudRequest> {
    serde_json::from_str(include_str!(
        "../../../../evals/fixtures/verificar-fichas.json"
    ))
    .unwrap()
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn keeps_supported_explanations_and_roles() {
        let cases = fixtures();
        let date = check(&cases[0]).unwrap();
        assert_eq!(date.audit, "LOCAL_FACT_SUPPORTED");
        assert!(
            date.text.contains("porque el salón")
                && date.text.contains("ficha 1")
                && date.text.contains("ficha 2")
        );
        let actor = check(&cases[1]).unwrap();
        assert!(
            actor.text.contains("Ana Ríos")
                && actor.text.contains("porque recibió")
                && actor.text.contains("ficha 2")
                && !actor.text.contains("Mario")
        );
        assert!(check(&cases[8]).unwrap().text.contains("aprobó"));
    }
    #[test]
    fn cites_each_version_and_rejects_mismatched_metadata() {
        let mut cases = fixtures();
        for i in [2, 3, 7, 9, 10] {
            let review = check(&cases[i]).unwrap();
            assert_eq!(review.audit, "LOCAL_FACT_CONFLICT");
            assert!(
                review.text.contains("ninguna está confirmada") && review.text.contains("Falta")
            );
            for v in &cases[i].local_versions {
                assert!(review
                    .text
                    .contains(&format!("{} (ficha {}", v.value, v.index)));
            }
        }
        cases[2].local_versions[0].title = "Otra".into();
        assert_eq!(check(&cases[2]).unwrap().audit, "LOCAL_FACT_PENDING");
        cases[3].local_versions[0].value = "Falso [F3]".into();
        assert_eq!(check(&cases[3]).unwrap().audit, "LOCAL_FACT_PENDING");
    }
    #[test]
    fn rejects_invalid_negated_or_unrelated_claims() {
        let mut cases = fixtures();
        assert_eq!(check(&cases[11]).unwrap().audit, "LOCAL_FACT_PENDING");
        let one = check(&cases[12]).unwrap();
        assert!(one.text.contains("mayo") && !one.text.contains("pago"));
        for c in &cases[4..7] {
            assert_eq!(check(c).unwrap().audit, "LOCAL_FACT_PENDING");
        }
        assert_eq!(
            day("primero de setiembre del 2025").as_deref(),
            Some("2025-09-01")
        );
        assert!(day("29/02/2025").is_none());
        cases[1].message = "¿Quién autorizó el proyecto Mirlo y quién lo revisó?".into();
        assert!(check(&cases[1]).is_none());
    }
}
