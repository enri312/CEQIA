//! Explicit read-only document queries. Never give document text to a planner.
use crate::{
    nod_executor::{execute_read_only_tool, python_path},
    self_study::transfer,
};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::path::Path;

const USAGE:&str="Usá «Consulta en el espacio de trabajo: archivo.md | campo» y, si querés, agregá « | media», « | mediana» o « | varianza muestral».";
const CHANGED: &str = "El documento cambió o su huella no coincide. Repetí la consulta.";
const AMBIGUOUS: &str =
    "Hay varias coincidencias o la búsqueda quedó incompleta. Indicá una ruta relativa única.";
const PREFIX: &str = "consulta en el espacio de trabajo";

pub(super) fn requested(message: &str) -> bool {
    message.trim().to_lowercase().starts_with(PREFIX)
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

pub(super) fn query(root: &Path, message: &str) -> Result<String, String> {
    let (prefix, body) = message.trim().split_once(':').ok_or(USAGE)?;
    if prefix.trim().to_lowercase() != PREFIX
        || message.chars().count() > 400
        || message.contains(['\n', '\r'])
    {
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
    let (line, quote, value) = field(text, key)?;
    let answer = match tail {
        [] => String::new(),
        [task] => format!("{}\n", transfer::apply(root, task, value)?),
        _ => return Err(USAGE.into()),
    };
    if checked(&read()?, path)?.1 != hash {
        return Err(CHANGED.into());
    }
    Ok(format!(
        "{answer}Fuente: {path}, línea {line}.\nCita literal: «{quote}»\nSHA-256: {hash}"
    ))
}

#[cfg(test)]
mod tests {
    use super::*;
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
