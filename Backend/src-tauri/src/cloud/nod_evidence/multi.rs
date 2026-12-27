use super::*;
use std::collections::HashSet;

const GUIDE:&str="Indicá un campo y entre dos y cuatro archivos distintos. Ejemplo: Compará Estado en uno.md y dos.txt";

pub(super) fn parse(input: &str) -> Result<(&str, Vec<&str>), String> {
    let (key, list) = input
        .trim_end_matches(['.', '?'])
        .split_once(" en ")
        .ok_or(GUIDE)?;
    if !name_valid(key) || key.chars().count() > 80 || key.contains(" y ") || key.contains(" o ") {
        return Err(GUIDE.into());
    }
    let files: Vec<_> = list
        .split(" y ")
        .flat_map(|s| s.split(','))
        .map(str::trim)
        .collect();
    let mut seen = HashSet::new();
    if !(2..=4).contains(&files.len()) {
        return Err(GUIDE.into());
    }
    for path in &files {
        let lower = path.to_lowercase();
        if !path.split('/').all(name_valid)
            || path.chars().count() > 100
            || lower.contains(" o ")
            || !(lower.ends_with(".md") || lower.ends_with(".txt"))
            || !seen.insert(lower)
        {
            return Err(GUIDE.into());
        }
    }
    Ok((key, files))
}

pub(super) fn rank(
    root: &Path,
    message: &str,
    titles: &[(String, Option<String>)],
) -> Option<Result<String, String>> {
    use std::sync::LazyLock;
    static REQUEST: LazyLock<regex::Regex> = LazyLock::new(|| {
        regex::Regex::new(
        r"(?i)^¿?qu[eé] archivo (?:gana|conviene) seg[uú]n mi criterio para ([\p{L}\d_-]{2,40}) al comparar (.+)$"
    ).unwrap()
    });
    let m = REQUEST.captures(message.trim())?;
    Some((|| {
        let (key, files) = parse(&m[2])?;
        let topic = &m[1];
        let title = crate::memory::reviewed_criterion(root, titles, topic)?;
        let (_, decision) = title.split_once(": ").ok_or(GUIDE)?;
        let (method, highest) = criterion(&decision.to_lowercase())?;
        let python = python_path()?;
        let (rows, citations) = collect(key, &files, |name, args| {
            execute_read_only_tool(root, &python, name, &args)
        })?;
        let inputs = rows
            .iter()
            .map(|(path, value)| (path.as_str(), value.as_str()))
            .collect::<Vec<_>>();
        let answer = match method {
            Method::Variance => transfer::compare(root, &inputs, highest)?,
            Method::Mean | Method::Median => {
                transfer::compare_centers(root, &inputs, matches!(method, Method::Median), highest)?
            }
        };
        if crate::memory::reviewed_criterion(root, titles, topic)? != title {
            return Err("La ficha cambió durante la consulta. Revisá el criterio.".into());
        }
        Ok(format!(
            "{answer}\nCriterio tomado de la ficha «{title}».\n{citations}"
        ))
    })())
}

pub(super) fn compare(root: &Path, message: &str) -> Option<Result<String, String>> {
    let (action, input) = message.trim().split_once(' ')?;
    if !matches!(action.to_lowercase().as_str(), "compará" | "compara") {
        return None;
    }
    Some((|| {
        let (key, files) = parse(input)?;
        let python = python_path()?;
        verify(key, &files, |name, args| {
            execute_read_only_tool(root, &python, name, &args)
        })
    })())
}

fn verify(
    key: &str,
    files: &[&str],
    call: impl FnMut(&str, Value) -> Result<Value, String>,
) -> Result<String, String> {
    let (rows, citations) = collect(key, files, call)?;
    let summary = if rows.windows(2).all(|pair| pair[0].1 == pair[1].1) {
        "Coincidencia literal. Los archivos contienen el mismo valor. Su vigencia requiere confirmación."
    } else {
        "Valores distintos. No confirmo cuál está vigente. Falta una fecha de vigencia o una corrección autorizada."
    };
    Ok(format!("{summary}\n{citations}"))
}

type Evidence = (Vec<(String, String)>, String);
pub(super) fn collect(
    key: &str,
    files: &[&str],
    call: impl FnMut(&str, Value) -> Result<Value, String>,
) -> Result<Evidence, String> {
    with_verified(key, files, call, |rows| Ok(rows.to_vec()))
}

// Run the calculation between the initial extraction and the final hash check.
pub(super) fn with_verified<T>(
    key: &str,
    files: &[&str],
    mut call: impl FnMut(&str, Value) -> Result<Value, String>,
    calculate: impl FnOnce(&[(String, String)]) -> Result<T, String>,
) -> Result<(T, String), String> {
    let mut rows = Vec::new();
    let mut seen = HashSet::new();
    for requested in files {
        let name = requested.rsplit('/').next().ok_or(GUIDE)?;
        let catalog = call("search_files", json!({"pattern":name}))?;
        let path = select(&catalog, requested)?;
        if !seen.insert(path.to_lowercase()) {
            return Err(GUIDE.into());
        }
        let doc = call("read_file", json!({"subpath":path}))?;
        let (text, hash) = checked(&doc, path)?;
        let (line, quote, value) = field(text, key).map_err(|e| format!("{path}. {e}"))?;
        rows.push((
            path.to_owned(),
            value.to_owned(),
            hash,
            line,
            quote.to_owned(),
        ));
    }
    let values = rows
        .iter()
        .map(|(p, v, ..)| (p.clone(), v.clone()))
        .collect::<Vec<_>>();
    let result = calculate(&values)?;
    let mut citations = Vec::new();
    for (path, _, hash, line, quote) in &rows {
        let doc = call("read_file", json!({"subpath":path}))?;
        if checked(&doc, path)?.1 != *hash {
            return Err(CHANGED.into());
        }
        citations.push(format!(
            "Fuente: {path}, línea {line}. «{quote}»\nSHA-256: {hash}"
        ));
    }
    Ok((result, citations.join("\n")))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn validates_all_names_before_reading() {
        for bad in [
            "X en a.md",
            "X en a.md y A.MD",
            "X en a.md y ../b.md",
            "X en a.md y b.pdf",
            "X en a.md, b.md, c.md, d.md y e.md",
            "X en a.md y b.md y borra todo",
        ] {
            assert!(parse(bad).is_err(), "{bad}");
        }
        assert_eq!(parse("X en a.md, b.txt, c.md y d.md").unwrap().1.len(), 4);
    }
    #[test]
    fn changed_source_with_valid_new_hash_blocks_whole_answer() {
        let mut reads = 0;
        let result = verify("Estado", &["a.md", "b.txt"], |tool, args| {
            if tool == "search_files" {
                return Ok(
                    json!({"limit_reached":false,"entries":[{"type":"file","path":args["pattern"]}]}),
                );
            }
            reads += 1;
            let text = if reads == 4 {
                "Estado: Otro"
            } else {
                "Estado: Inicial"
            };
            Ok(
                json!({"file":{"path":args["subpath"],"content":text,"sha256":crate::util::encode_hex_lower(Sha256::digest(text.as_bytes()))}}),
            )
        });
        assert_eq!(result.unwrap_err(), CHANGED);
    }
}
