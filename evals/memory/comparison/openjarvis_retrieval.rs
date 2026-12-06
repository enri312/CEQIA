//! Run the real OpenJarvis SQLite retriever against the synthetic comparison corpus.
use openjarvis_tools::storage::{sqlite::SQLiteMemory, traits::MemoryBackend};
use serde_json::Value;
use std::io::{self, Read};

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let mut input = String::new();
    io::stdin().read_to_string(&mut input)?;
    let corpus: Value = serde_json::from_str(&input)?;
    let storage = SQLiteMemory::in_memory()?;
    for record in corpus["records"].as_array().ok_or("missing records")? {
        let id = record["id"].as_str().ok_or("missing id")?;
        let title = record["title"].as_str().ok_or("missing title")?;
        let body = record["text"].as_str().ok_or("missing body")?;
        storage.store(
            &format!("{title}\n{body}"),
            "fixture",
            Some(&serde_json::json!({ "id": id })),
        )?;
    }
    let mut results = serde_json::Map::new();
    for query in corpus["queries"].as_array().ok_or("missing queries")? {
        let id = query["id"].as_str().ok_or("missing query id")?;
        let text = query["text"].as_str().ok_or("missing query text")?;
        let matches = storage.retrieve(text, 3)?;
        let ids = matches
            .iter()
            .map(|result| {
                result
                    .metadata
                    .get("id")
                    .and_then(Value::as_str)
                    .ok_or("missing result id")
            })
            .collect::<Result<Vec<_>, _>>()?;
        results.insert(id.into(), serde_json::to_value(ids)?);
    }
    println!("{}", Value::Object(results));
    Ok(())
}
