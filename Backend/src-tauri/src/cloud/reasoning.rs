//! Bounded, text-only exercises. No tool execution or access to the user's files.
use super::{local_conversation_response, CloudRequest, CloudResponse};
use regex::Regex;
use std::collections::BTreeMap;
use std::sync::LazyLock;

const GUIDE: &str = "No puedo comprobar ese formato. Usá frases cortas separadas por puntos y una sola pregunta final.";

// Only commit to an implicit route when the entire exercise parses.
fn infer(input: &str) -> Option<(&'static str, String)> {
    if input.len() > 1800 || input.contains([':', '\n', '\r']) {
        return None;
    }
    let lower = input.to_lowercase();
    static PRIORITY: LazyLock<Regex> = LazyLock::new(|| {
        Regex::new(r"^¿cu[aá]nto (?:vale|es) ([0-9]{1,9}) *\+ *([0-9]{1,9}) *[×*] *([0-9]{1,9})\?$")
            .unwrap()
    });
    if let Some(m) = PRIORITY.captures(&lower) {
        let a = m[1].parse::<u64>().ok()?;
        let b = m[2].parse::<u64>().ok()?;
        let c = m[3].parse::<u64>().ok()?;
        let product = b * c;
        let result = a + product;
        return Some(("Orden de operaciones", format!("Resultado: {result}. Primero {b} × {c} = {product}. Después {a} + {product} = {result}.")));
    }
    if let Some((context, goal)) = question(&lower) {
        if let Some(text) = argument(input).or_else(|| reading(input)) {
            return Some(("Lectura literal", text));
        }
        let opposite_goal = opposite(&goal);
        if lines(context)?.iter().any(|s| {
            s.starts_with("si ")
                && s.split_once(" entonces ").is_some_and(|(a, b)| {
                    [a.trim_end_matches(',').trim_start_matches("si "), b]
                        .iter()
                        .any(|&x| x == goal || x == opposite_goal)
                })
        }) {
            return Some(("Implicaciones", logic(input)?));
        }
    }
    let tasks = input
        .strip_suffix("¿En qué orden?")
        .or_else(|| input.strip_suffix("¿Cómo las ordeno?"))
        .unwrap_or(input)
        .trim();
    if !tasks.to_lowercase().contains(" después de ") {
        return None;
    }
    static TASK: LazyLock<Regex> =
        LazyLock::new(|| Regex::new(r"^(?:[A-Z]|(?i:\p{L}+(?:ar|er|ir)))(?: |$)").unwrap());
    if !lines(tasks)?.iter().all(|s| TASK.is_match(s)) {
        return None;
    }
    Some(("Dependencias", plan(tasks)?))
}

pub(super) fn answer(r: &CloudRequest) -> Option<CloudResponse> {
    if r.provider != "llamacpp" || r.voice_session_id.is_some() || r.vision.is_some() {
        return None;
    }
    if !r.message.contains(':') {
        let (label, text) = infer(r.message.trim())?;
        return Some(local_conversation_response(
            text,
            "Razonamiento local",
            label,
            "reasoning",
        ));
    }
    let (prefix, body) = r.message.trim().split_once(':')?;
    let (name, solve): (&str, fn(&str) -> Option<String>) =
        match prefix.trim().to_lowercase().as_str() {
            "lógica" | "logica" => ("Implicaciones", logic),
            "planifica" | "planificá" | "planificar" => ("Dependencias", plan),
            "texto" if body.contains('¿') => ("Lectura literal", reading),
            _ => return None,
        };
    let result = (body.len() <= 1800).then(|| solve(body.trim())).flatten();
    Some(local_conversation_response(
        result.unwrap_or_else(|| match name {
            "Dependencias" => "Separá las tareas con puntos y escribí los requisitos de cada una con «después de». Por ejemplo, «Revisar después de escribir. Escribir.»".into(),
            "Lectura literal" => "Para comprobar una cita, usá frases simples y preguntá quién realizó o recibió una acción. Para una lectura abierta, repetí la consulta sin el prefijo «Texto:».".into(),
            _ => GUIDE.into(),
        }),
        "Razonamiento local",
        name,
        "reasoning",
    ))
}

fn lines(input: &str) -> Option<Vec<&str>> {
    let parts: Vec<_> = input
        .trim_end_matches('.')
        .split('.')
        .map(str::trim)
        .collect();
    (parts.len() <= 24
        && parts
            .iter()
            .all(|p| !p.is_empty() && p.chars().count() <= 140))
    .then_some(parts)
}

fn question(input: &str) -> Option<(&str, String)> {
    let (context, ask) = input.strip_suffix('?')?.split_once('¿')?;
    if !context.trim_end().ends_with('.') || ask.contains(['¿', '?', '.']) {
        return None;
    }
    Some((context.trim(), ask.trim().to_lowercase()))
}

fn phrase(s: &str) -> bool {
    !s.is_empty()
        && s.split_whitespace().count() <= 12
        && s.chars()
            .all(|ch| ch.is_alphanumeric() || matches!(ch, ' ' | '-' | '_'))
}

fn opposite(s: &str) -> String {
    s.strip_prefix("no ")
        .map(str::to_string)
        .unwrap_or_else(|| format!("no {s}"))
}

fn argument(body: &str) -> Option<String> {
    let (context, goal) = question(body)?;
    let line = context.strip_suffix('.')?;
    let lower = line.to_lowercase();
    let (premise, conclusion) = if let Some((a, b)) = lower.split_once(" porque ") {
        (b, a)
    } else {
        lower.split_once(", por eso ")?
    };
    if ![premise, conclusion].iter().all(|s| {
        phrase(s)
            && !s
                .split_whitespace()
                .any(|w| matches!(w, "porque" | "entonces" | "si"))
            && !s.contains(" por eso ")
    }) {
        return None;
    }
    let (role, value) = match goal.as_str() {
        "cuál es la premisa" | "cual es la premisa" => ("premisa", premise),
        "cuál es la conclusión" | "cual es la conclusion" => ("conclusión", conclusion),
        _ => return None,
    };
    Some(format!("La {role} expresada es «{value}». Texto: «{line}». Esto identifica su función en el argumento, sin confirmar su veracidad."))
}

fn logic(body: &str) -> Option<String> {
    let (context, goal) = question(body)?;
    let valid = |s: &str| {
        phrase(s)
            && !s
                .split_whitespace()
                .any(|w| matches!(w, "y" | "o" | "si" | "entonces" | "ni"))
            && !s.starts_with("no no ")
    };
    if !valid(&goal) {
        return None;
    }
    let mut proof = BTreeMap::new();
    let mut rules = Vec::new();
    let lower = context.to_lowercase();
    for part in lines(&lower)? {
        if let Some(rule) = part.strip_prefix("si ") {
            let (a, b) = rule.split_once(" entonces ")?;
            let a = a.trim_end_matches(',');
            if !valid(a) || !valid(b) {
                return None;
            }
            rules.push((a.to_owned(), b.to_owned(), false));
            // Modus tollens requires explicit evidence for the negated consequent.
            rules.push((opposite(b), opposite(a), true));
        } else if valid(part) {
            proof.insert(part.to_string(), part.to_string());
        } else {
            return None;
        }
    }
    // Fixed point. Unknown premises and unsupported cycles do not imply false.
    loop {
        let size = proof.len();
        for (a, b, reversed) in &rules {
            if proof.contains_key(b) {
                continue;
            }
            if let Some(path) = proof.get(a) {
                let arrow = if *reversed {
                    " → por contraposición, "
                } else {
                    " → "
                };
                proof.insert(b.clone(), format!("{path}{arrow}{b}"));
            }
        }
        if size == proof.len() {
            break;
        }
    }
    for (key, path) in &proof {
        if let Some(other) = proof.get(opposite(key).as_str()) {
            return Some(format!(
                "Conflicto. Las premisas permiten «{path}» y «{other}». No confirmo «{goal}»."
            ));
        }
    }
    Some(if let Some(path) = proof.get(goal.as_str()) {
        format!("Sí. Se deduce «{path}».")
    } else if let Some(path) = proof.get(opposite(&goal).as_str()) {
        format!("No. Se deduce «{path}».")
    } else {
        format!("No consta. Falta una premisa que permita deducir «{goal}» o su negación.")
    })
}

fn plan(body: &str) -> Option<String> {
    let mut tasks = Vec::new();
    let mut display = BTreeMap::new();
    let originals = lines(body)?;
    let lower = body.to_lowercase();
    for (part, original) in lines(&lower)?.into_iter().zip(originals) {
        let (name, needs) = match part.split_once(" después de ") {
            Some((task, deps)) => (task, deps.split(" y ").collect::<Vec<_>>()),
            None => (part, vec![]),
        };
        if std::iter::once(&name).chain(needs.iter()).any(|s| {
            !phrase(s)
                || s.contains(" después ")
                || s.contains(" antes ")
                || s.contains(" o ")
                || s.contains(" y ")
        }) {
            return None;
        }
        if tasks.iter().any(|(key, _)| *key == name) {
            return Some(format!(
                "La tarea «{name}» está repetida. Unificá sus requisitos."
            ));
        }
        let mut chars = original.chars().take(name.chars().count());
        display.insert(
            name,
            format!(
                "{}{}",
                chars.next()?.to_uppercase(),
                chars.collect::<String>()
            ),
        );
        tasks.push((name, needs));
    }
    for (name, needs) in &tasks {
        for dep in needs {
            if !tasks.iter().any(|(key, _)| key == dep) {
                return Some(format!("Falta declarar «{dep}» antes de «{name}»."));
            }
        }
    }
    let mut order = Vec::new();
    while order.len() < tasks.len() {
        let next = tasks
            .iter()
            .find(|(task, deps)| !order.contains(task) && deps.iter().all(|d| order.contains(d)));
        let Some((task, _)) = next else {
            let blocked = tasks
                .iter()
                .filter(|(t, _)| !order.contains(t))
                .map(|(t, _)| display[t].as_str())
                .collect::<Vec<_>>();
            return Some(format!(
                "Ciclo de dependencias. Quedan bloqueadas {}.",
                blocked.join(", ")
            ));
        };
        order.push(*task);
    }
    let mut labels = Vec::new();
    for (i, key) in order.iter().enumerate() {
        let (_, deps) = tasks.iter().find(|(t, _)| t == key)?;
        if !deps.iter().all(|d| order[..i].contains(d)) {
            return None;
        }
        labels.push(display[key].as_str());
    }
    Some(format!("{} tareas en un orden válido. {}. Comprobé los requisitos de cada paso. No ejecuté las tareas.",labels.len(),labels.join(" → ")))
}

fn reading(body: &str) -> Option<String> {
    static ACTIVE: LazyLock<Regex> = LazyLock::new(|| {
        Regex::new(r"^(\p{Lu}\p{Ll}+) (entregó|envió|revisó|firmó|aprobó) ((?:el|la) [\p{L}\d_-]+)(?: a (\p{Lu}\p{Ll}+))?$").unwrap()
    });
    static PASSIVE: LazyLock<Regex> = LazyLock::new(|| {
        Regex::new(r"^((?:El|La) [\p{L}\d_-]+) fue (entregad|enviad|revisad|firmad|aprobad)[oa] por (\p{Lu}\p{Ll}+)$").unwrap()
    });
    static ASK: LazyLock<Regex> = LazyLock::new(|| {
        Regex::new(r"^(a )?qui[eé]n (entregó|envió|revisó|firmó|aprobó) ((?:el|la) [\p{L}\d_-]+)$")
            .unwrap()
    });
    let (context, q) = question(body)?;
    let ask = ASK.captures(&q)?;
    let mut people = Vec::new();
    let mut quotes = Vec::new();
    for sentence in lines(context)? {
        let (verb, item, who) = if let Some(m) = ACTIVE.captures(sentence) {
            let person = if ask.get(1).is_some() {
                m.get(4)
            } else {
                m.get(1)
            };
            (
                m[2].to_string(),
                m[3].to_lowercase(),
                person.map(|v| v.as_str().to_string()),
            )
        } else {
            let m = PASSIVE.captures(sentence)?;
            let verb = match &m[2] {
                "entregad" => "entregó",
                "enviad" => "envió",
                "revisad" => "revisó",
                "firmad" => "firmó",
                "aprobad" => "aprobó",
                _ => return None,
            };
            (
                verb.to_owned(),
                m[1].to_lowercase(),
                ask.get(1).is_none().then(|| m[3].to_owned()),
            )
        };
        if verb == ask[2] && item == ask[3] {
            if let Some(person) = who {
                if !people.contains(&person) {
                    people.push(person)
                }
                quotes.push(format!("«{sentence}»"));
            }
        }
    }
    Some(match people.len() {
        0 => format!("No consta. El texto no responde a «¿{q}?»."),
        1 => format!("{}. El texto dice {}.", people[0], quotes.join(" ")),
        _ => format!(
            "Varias personas aparecen en el texto. {}. {}",
            people.join(", "),
            quotes.join(" ")
        ),
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn local_bank_preserves_expected_evidence() {
        let bank: Vec<[String; 4]> = serde_json::from_str(include_str!(
            "../../../../evals/fixtures/razonamiento-local.json"
        ))
        .unwrap();
        for [kind, input, a, b] in bank {
            let body = input.split_once(':').unwrap().1.trim();
            assert!(
                infer(body).is_some_and(|(_, t)| t.contains(&a) && t.contains(&b)),
                "{body}"
            );
            let text = match kind.as_str() {
                "logic" => logic(body),
                "plan" => plan(body),
                "text" => reading(body),
                _ => None,
            }
            .unwrap();
            assert!(text.contains(&a) && text.contains(&b), "{text}");
        }
    }
    #[test]
    fn logical_transfer_needs_explicit_negation() {
        assert!(logic("Si A entonces B. Si B entonces C. No C. ¿A?")
            .unwrap()
            .starts_with("No."));
        assert!(logic("Si A entonces B. B. ¿A?")
            .unwrap()
            .starts_with("No consta"));
        assert!(logic("Si A entonces B. No A. ¿B?")
            .unwrap()
            .starts_with("No consta"));
        assert!(logic("Si A entonces B. A. No B. ¿B?")
            .unwrap()
            .starts_with("Conflicto"));
        assert!(argument("A porque B porque C. ¿Cuál es la premisa?").is_none());
        assert!(infer("¿Cuánto vale 2 + 4 × 8? Explicá otro ejemplo").is_none());
    }
    #[test]
    fn leaves_ordinary_requests_alone() {
        for q in [
            "Me siento mejor después de dormir.",
            "¿Quién firmó el acta?",
            "Si llueve entonces hay agua. ¿Qué hora es?",
            "Abrí la carpeta después de comer.",
            "Contame un cuento.",
        ] {
            assert!(infer(q).is_none(), "{q}");
        }
    }
    #[test]
    fn rejects_partial_or_unsupported_exercises() {
        assert!(logic("si hay frío entonces nieva. ¿Nieva y llueve?").is_none());
        assert!(plan("A antes de B. B.").is_none());
        assert!(reading("Ana no firmó el acta. ¿Quién firmó el acta?").is_none());
        assert!(
            reading("Eva aprobó el informe. ¿A quién aprobó el informe?")
                .unwrap()
                .starts_with("No consta")
        );
        assert!(logic("Si b entonces c. Si a entonces b. A. ¿C?")
            .unwrap()
            .contains("a → b → c"));
        assert!(plan("A. A.").unwrap().contains("repetida"));
    }
}
