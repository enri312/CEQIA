//! Replay synthetic decisions through the same pure policy used by NOD.
#[path = "../../Backend/src-tauri/src/cloud/nod_evidence/verifier.rs"]
mod verifier;
use std::io::{self, BufRead};
use verifier::Action;

fn flag(value: &str) -> Option<bool> {
    match value {
        "1" => Some(true),
        "0" => Some(false),
        "-" => None,
        _ => panic!("bad flag"),
    }
}

fn main() {
    for line in io::stdin().lock().lines() {
        let line = line.unwrap();
        let v: Vec<_> = line.split_whitespace().collect();
        let action = match v.as_slice() {
            ["catalog", scope, count, complete, permission, current] => verifier::catalog(
                *scope == "analysis",
                count.parse().unwrap(),
                flag(complete),
                flag(permission),
                flag(current),
            ),
            ["series", count, size, compatible] => verifier::single_series(
                count.parse().unwrap(),
                size.parse().unwrap(),
                flag(compatible) == Some(true),
            ),
            ["result", ranks, catalog, lesson, sources] => verifier::result(
                flag(ranks) == Some(true),
                [flag(catalog), flag(lesson), flag(sources)],
            ),
            ["pass", action] => {
                println!("{action}");
                continue;
            }
            _ => panic!("bad request"),
        };
        println!(
            "{}",
            match action {
                Action::Stop => "abstener",
                Action::Narrow => "acotar",
                Action::List => "listar",
                Action::Read => "read_file",
                Action::Median => "mediana",
                Action::Verify => "verificar",
                Action::Cite => "citar",
            }
        );
    }
}
