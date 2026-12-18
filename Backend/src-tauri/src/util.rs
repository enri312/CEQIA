use std::ffi::OsString;
use std::fs;
use std::path::PathBuf;
use std::time::{SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Manager};

pub(crate) fn encode_hex_lower(bytes: impl AsRef<[u8]>) -> String {
    encode_hex(bytes.as_ref(), b"0123456789abcdef")
}

pub(crate) fn encode_hex_upper(bytes: impl AsRef<[u8]>) -> String {
    encode_hex(bytes.as_ref(), b"0123456789ABCDEF")
}

fn encode_hex(bytes: &[u8], alphabet: &[u8; 16]) -> String {
    let mut encoded = String::with_capacity(bytes.len() * 2);
    for byte in bytes {
        encoded.push(alphabet[(byte >> 4) as usize] as char);
        encoded.push(alphabet[(byte & 0x0f) as usize] as char);
    }
    encoded
}

pub(crate) fn timestamp_ms() -> Result<u128, String> {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|duration| duration.as_millis())
        .map_err(|error| error.to_string())
}

pub(crate) fn ceqia_data_root(app: &AppHandle) -> Result<PathBuf, String> {
    let directory = ceqia_data_root_path(app)?;
    fs::create_dir_all(&directory)
        .map_err(|error| format!("No se pudo crear la carpeta de datos de CEQIA: {error}"))?;
    Ok(directory)
}

pub(crate) fn ceqia_data_root_path(app: &AppHandle) -> Result<PathBuf, String> {
    match configured_data_root(
        std::env::var_os("CEQIA_DATA_DIR"),
        std::env::var_os("NYXIA_DATA_DIR"),
        std::env::var_os("ALICE_DATA_DIR"),
    )? {
        Some(directory) => Ok(directory),
        None => app.path().app_data_dir().map_err(|error| error.to_string()),
    }
}

fn configured_data_root(
    ceqia: Option<OsString>,
    nyxia: Option<OsString>,
    alice: Option<OsString>,
) -> Result<Option<PathBuf>, String> {
    let Some((name, value)) = [
        ("CEQIA_DATA_DIR", ceqia),
        ("NYXIA_DATA_DIR", nyxia),
        ("ALICE_DATA_DIR", alice),
    ]
    .into_iter()
    .find_map(|(name, value)| value.filter(|v| !v.is_empty()).map(|v| (name, v))) else {
        return Ok(None);
    };
    let root = PathBuf::from(value);
    if !root.is_absolute() {
        return Err(format!("{name} debe contener una ruta absoluta"));
    }
    Ok(Some(root))
}

#[cfg(test)]
mod tests {
    use super::{configured_data_root, encode_hex_lower, encode_hex_upper};

    #[test]
    fn hexadecimal_encoding_preserves_every_nibble_and_case() {
        let bytes = [0x00, 0x0f, 0x10, 0xab, 0xcd, 0xef, 0xff];

        assert_eq!(encode_hex_lower(bytes), "000f10abcdefff");
        assert_eq!(encode_hex_upper(bytes), "000F10ABCDEFFF");
    }

    #[test]
    fn data_root_uses_ceqia_first_and_preserves_both_legacy_aliases() {
        let base = std::env::temp_dir();
        let current = base.join("current data");
        let legacy = base.join("legacy data");
        let older = base.join("older data");
        let nyxia = || Some(legacy.clone().into_os_string());
        let alice = || Some(older.clone().into_os_string());
        assert_eq!(
            configured_data_root(Some(current.clone().into_os_string()), nyxia(), alice()).unwrap(),
            Some(current)
        );
        assert_eq!(
            configured_data_root(Some("".into()), nyxia(), alice()).unwrap(),
            Some(legacy.clone())
        );
        assert_eq!(
            configured_data_root(None, Some("".into()), alice()).unwrap(),
            Some(older.clone())
        );
        assert_eq!(configured_data_root(None, None, None).unwrap(), None);
        assert!(
            configured_data_root(Some("relative".into()), nyxia(), alice())
                .unwrap_err()
                .contains("CEQIA_DATA_DIR")
        );
        assert!(configured_data_root(None, Some("relative".into()), alice())
            .unwrap_err()
            .contains("NYXIA_DATA_DIR"));
    }
}
