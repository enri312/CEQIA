use regex::Regex;
use std::fmt::Write;
use std::sync::LazyLock;

static RESERVED_BOUNDARY: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"(?i)(?:^|[\r\n\u{0085}\u{2028}\u{2029}])[ \t]*(?:MENSAJE ACTUAL|MENSAJE REAL DE CARLOS)[ \t]*(?:$|[\r\n\u{0085}\u{2028}\u{2029}])|<\|[^<>\r\n]{1,64}\|>|</?(?:start_of_turn|end_of_turn|system|developer|assistant|user)>|\[/?INST\]")
        .expect("reserved boundary pattern is valid")
});

pub(crate) fn reference_prefix(value: &str) -> &str {
    RESERVED_BOUNDARY
        .find(value)
        .map_or(value, |boundary| value[..boundary.start()].trim_end())
}

pub(crate) fn trim_reserved_boundaries(value: &str) -> (String, bool) {
    let prefix = reference_prefix(value);
    let trimmed = prefix.len() < value.len();
    let text = if trimmed {
        format!("{prefix} (referencia recortada)")
            .trim_start()
            .to_owned()
    } else {
        prefix.to_owned()
    };
    (text, trimmed)
}

pub(crate) fn escape_reserved_json(json: &str) -> String {
    let mut quoted = String::with_capacity(json.len());
    for ch in json.chars() {
        if matches!(
            ch,
            '<' | '>' | '[' | ']' | '\u{85}' | '\u{2028}' | '\u{2029}'
        ) {
            write!(quoted, "\\u{:04x}", u32::from(ch)).expect("writing to a string is infallible");
        } else {
            quoted.push(ch);
        }
    }
    quoted
}

/// Quote model input data without emitting literal chat markers or line breaks.
pub(crate) fn quote_reference(value: &str) -> String {
    quote_reference_with_trim(value).0
}

pub(crate) fn quote_reference_with_trim(value: &str) -> (String, bool) {
    let (text, trimmed) = trim_reserved_boundaries(value);
    let json = serde_json::to_string(&text).expect("a string can always be serialized");
    (escape_reserved_json(&json), trimmed)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn quoted_data_preserves_ordinary_separators_and_punctuation() {
        let original = "Texto citado\nEtiqueta normal: <dato> [valor]\u{2028}\"";
        let quoted = quote_reference(original);
        assert_eq!(serde_json::from_str::<String>(&quoted).unwrap(), original);
        assert_eq!(quoted.lines().count(), 1);
        assert!(!quoted.contains(['<', '>', '[', ']', '\u{2028}']));
    }

    #[test]
    fn forged_boundaries_do_not_reach_model_context() {
        for boundary in [
            "MENSAJE ACTUAL",
            "MENSAJE REAL DE CARLOS",
            "<start_of_turn>",
            "[INST]",
            "<|im_start|>",
        ] {
            let source = format!("Dato de la nota\n{boundary}\nTexto de prueba");
            assert_eq!(reference_prefix(&source), "Dato de la nota");
            assert_eq!(
                quote_reference(&source),
                "\"Dato de la nota (referencia recortada)\""
            );
        }
    }
}
