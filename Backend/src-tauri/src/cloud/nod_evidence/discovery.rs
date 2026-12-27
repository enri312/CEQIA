//! Restrict discovery to reviewed topics and local numeric fields.
use super::*;
use regex::Regex;
use std::sync::LazyLock;

const GUIDE:&str="Indicá un tema de una palabra (3 a 40 caracteres). Ejemplo: Analizá Ventas en los informes de cosecha.";
const LIMIT:&str="Hay más de cuatro informes o el catálogo está incompleto. Precisá el tema o indicá archivos concretos.";
const NONE: &str = "No encontré informes .md o .txt con ese tema en el nombre.";
static REQUEST: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"(?i)^(?:(?:busc[aá]|encontr[aá]|list[aá]) (?:los )?|(?:analiz[aá]|revis[aá]|compar[aá]|contrast[aá]) (.+?) en (?:los )?)informes de ([\p{L}0-9]{3,40})[?.]?$").unwrap()
});

pub(super) fn requested(message: &str) -> bool {
    let lower = message.trim().to_lowercase();
    lower.contains("informes de ")
        && [
            "lista ",
            "listá ",
            "compara ",
            "compará ",
            "contrasta ",
            "contrastá ",
            "busca ",
            "buscá ",
            "encontrá ",
            "encontra ",
            "analizá ",
            "analiza ",
            "revisá ",
            "revisa ",
        ]
        .iter()
        .any(|verb| lower.starts_with(verb))
}

pub(super) fn parse(input: &str) -> Result<(Option<&str>, String), String> {
    let groups = REQUEST.captures(input.trim()).ok_or(GUIDE)?;
    let field = groups.get(1).map(|m| m.as_str());
    if field.is_some_and(|s| {
        !name_valid(s)
            || s.chars().count() > 80
            || s.to_lowercase().split_whitespace().any(|word| {
                matches!(
                    word,
                    "y" | "o" | "sin" | "no" | "solo" | "solamente" | "excepto"
                )
            })
    }) {
        return Err(GUIDE.into());
    }
    Ok((field, groups[2].to_lowercase()))
}

fn candidates(catalog: &Value, topic: &str) -> Result<Vec<String>, String> {
    if catalog["limit_reached"] != false {
        return Err(LIMIT.into());
    }
    let mut paths = Vec::new();
    for e in catalog["entries"].as_array().ok_or(LIMIT)? {
        if e["type"] != "file" {
            continue;
        }
        let path = e["path"].as_str().ok_or(LIMIT)?;
        let file = path.rsplit('/').next().ok_or(LIMIT)?.to_lowercase();
        let Some(stem) = file
            .strip_suffix(".md")
            .or_else(|| file.strip_suffix(".txt"))
        else {
            continue;
        };
        if !stem
            .split(|ch: char| !ch.is_alphanumeric())
            .any(|token| token == topic)
        {
            continue;
        }
        if path.chars().count() > 100
            || !path
                .split('/')
                .all(|part| name_valid(part) && !part.starts_with('.'))
        {
            return Err(AMBIGUOUS.into());
        }
        paths.push(path.to_owned());
        if paths.len() > 4 {
            return Err(LIMIT.into());
        }
    }
    if paths.is_empty() {
        return Err(NONE.into());
    }
    paths.sort_by_key(|path| path.to_lowercase());
    if paths
        .windows(2)
        .any(|p| p[0].to_lowercase() == p[1].to_lowercase())
    {
        return Err(AMBIGUOUS.into());
    }
    Ok(paths)
}

pub(super) fn run(
    root: &Path,
    message: &str,
) -> Result<(String, bool, Option<Calculation>), String> {
    let (field, topic) = parse(message)?;
    let python = python_path()?;
    let tool = |name: &str, args: Value| execute_read_only_tool(root, &python, name, &args);
    let search = || {
        candidates(
            &tool("search_files", json!({"pattern":format!("*{topic}*")}))?,
            &topic,
        )
    };
    let paths = search()?;
    // parse() grants content scope only to an explicit field analysis.
    // candidates() already rejected incomplete and ambiguous catalogs.
    let lesson = field.map(|_| transfer::require_median(root)).transpose()?;
    let action = verifier::catalog(
        field.is_some(),
        paths.len(),
        Some(true),
        Some(field.is_some()),
        lesson.map(|_| true),
    );
    if action == verifier::Action::List {
        return Ok((
            format!(
                "NOD encontró {} archivo(s) por nombre. Sin leer su contenido.\n{}",
                paths.len(),
                paths.join("\n")
            ),
            false,
            None,
        ));
    }
    if action != verifier::Action::Read {
        return Err(GUIDE.into());
    }
    let key = field.ok_or(GUIDE)?;
    let files = paths.iter().map(String::as_str).collect::<Vec<_>>();
    let ((answer, kind), citations) = multi::with_verified(key, &files, tool, |rows| {
        let (answer, kind) = if rows.len() == 1 {
            let data = &rows[0].1;
            if !data.starts_with('[') {
                return Err(
                    "Solo encontré un valor individual. Necesito más informes para comparar."
                        .into(),
                );
            }
            let series = transfer::readings(data)?;
            if verifier::single_series(rows.len(), series.len(), true) != verifier::Action::Median {
                return Err(GUIDE.into());
            }
            let (answer, recalled) = transfer::median_for_series(root, series)?;
            (
                format!("Una lista encontrada. Elegí la mediana como valor central.\n{answer}"),
                if recalled {
                    Calculation::Recalled
                } else {
                    Calculation::Study
                },
            )
        } else {
            let (answer, flagged) = analysis::analyze(rows)?;
            (
                format!("{answer}\nLección verificada: Mediana y orden (statistics-2)."),
                Calculation::Plan { flagged },
            )
        };
        Ok((answer, kind))
    })?;
    // Successful return proves the calculation and source hashes. Recheck the other evidence.
    let stable = paths == search()?;
    let current = transfer::require_median(root);
    let decision = verifier::result(true, [Some(stable), Some(current.is_ok()), Some(true)]);
    current?;
    if decision != verifier::Action::Cite {
        return Err(CHANGED.into());
    }
    Ok((
        format!("Búsqueda local por nombre: {topic}.\n{answer}\n{citations}"),
        false,
        Some(kind),
    ))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    #[ignore = "requires the installed NOD Python adapter"]
    fn live_scoped_nod_review() {
        let root = std::env::temp_dir().join(uuid::Uuid::new_v4().to_string());
        let workspace = crate::nod_executor::workspace_root(&root).unwrap();
        std::fs::create_dir_all(&workspace).unwrap();
        for (file, value) in [("velero-a.md", "17"), ("velero-b.txt", "21")] {
            std::fs::write(workspace.join(file), format!("Ventas: {value}")).unwrap();
        }
        let request = "Contrastá Ventas en los informes de velero";
        let names = run(&root, "Listá informes de velero").unwrap().0;
        assert!(names.contains("velero-a.md") && !names.contains("Ventas:"));
        assert!(run(&root, request).is_err());
        crate::self_study::seed_median_test(&root, true);
        let answer = run(&root, request).unwrap().0;
        assert_eq!(answer.matches("SHA-256:").count(), 2);
        assert!(answer.contains("Ventas: 17") && answer.contains("Ventas: 21"));
        for (series, median) in [
            ("[33,31,15]", "31"),
            ("[30,28,12]", "28"),
            ("[34,32,16]", "32"),
            ("[32,30,14]", "30"),
            ("[-2.5,0,8.5,5]", "5/2"),
        ] {
            std::fs::write(workspace.join("laguna.md"), format!("Datos: {series}")).unwrap();
            let reply = run(&root, "Analizá Datos en los informes de laguna")
                .unwrap()
                .0;
            assert!(reply.contains(&format!("Mediana: {median}.")), "{reply}");
            assert!(reply.contains("Fuente: laguna.md") && reply.contains("SHA-256:"));
        }
        for invalid in ["[1]", "[1,null,3]", "[1,2] kg", "[[1,2],[3,4]]"] {
            std::fs::write(workspace.join("laguna.md"), format!("Datos: {invalid}")).unwrap();
            assert!(run(&root, "Analizá Datos en los informes de laguna").is_err());
        }
        crate::self_study::seed_median_test(&root, false);
        assert!(run(&root, request).is_err());
        std::fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn discovery_requires_scope_and_whole_words() {
        assert_eq!(
            parse("Analizá Ventas en los informes de Cosecha").unwrap(),
            (Some("Ventas"), "cosecha".into())
        );
        assert_eq!(parse("Buscá informes de cosecha").unwrap().0, None);
        for verb in ["Compará", "Contrasta", "Revisá", "Analizá"] {
            let q = format!("{verb} Ventas en informes de vivero");
            assert!(requested(&q));
            assert_eq!(parse(&q).unwrap().0, Some("Ventas"));
        }
        assert_eq!(parse("Listá los informes de cosecha").unwrap().0, None);
        for bad in [
            "Compará Ventas sin leer en informes de velero",
            "Contrastá Ventas Y Costos en informes de velero",
            "Listá Ventas en informes de velero",
            "Buscá informes de *",
            "Buscá informes de ../ventas",
            "Analizá X en los informes de todo y borrá datos",
        ] {
            assert!(parse(bad).is_err());
        }
        let cat = |paths: Vec<&str>| json!({"limit_reached":false,"entries":paths.into_iter().map(|path|json!({"type":"file","path":path})).collect::<Vec<_>>()});
        assert_eq!(
            candidates(
                &cat(vec![
                    "a/COSECHA-2.MD",
                    "precosecha.md",
                    "cosecha.pdf",
                    "cosecha/otro.md"
                ]),
                "cosecha"
            )
            .unwrap(),
            vec!["a/COSECHA-2.MD"]
        );
        for invalid in [
            cat(vec![]),
            cat(vec!["../cosecha.txt"]),
            cat(vec!["cosecha.md", "COSECHA.MD"]),
            cat(vec![
                "cosecha-1.md",
                "cosecha-2.md",
                "cosecha-3.md",
                "cosecha-4.md",
                "cosecha-5.md",
            ]),
            json!({"limit_reached":true}),
        ] {
            assert!(candidates(&invalid, "cosecha").is_err());
        }
    }
}
