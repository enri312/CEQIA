pub(crate) const WAKE_NAME: &str = "ceqia";

pub(crate) fn strip_wake_prefix(text: &str) -> Option<&str> {
    text.strip_prefix(WAKE_NAME)?.strip_prefix(' ')
}

pub(crate) fn strip_wake_suffix(text: &str) -> Option<&str> {
    text.strip_suffix(WAKE_NAME)?.strip_suffix(' ')
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ceqia_is_the_only_bounded_wake_name() {
        assert_eq!(strip_wake_prefix("ceqia abre chrome"), Some("abre chrome"));
        assert_eq!(strip_wake_suffix("abre chrome ceqia"), Some("abre chrome"));
        assert_eq!(strip_wake_prefix("ceqiadora abre chrome"), None);
        assert_eq!(strip_wake_suffix("abre chrome naceqia"), None);

        for name in ["alice", "nyxia", "nixia", "niksia", "nik sia", "nik-sia", "alista"] {
            assert_eq!(strip_wake_prefix(&format!("{name} abre chrome")), None);
            assert_eq!(strip_wake_suffix(&format!("abre chrome {name}")), None);
        }
    }
}
