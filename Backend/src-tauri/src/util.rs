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

pub(crate) fn alice_data_root(app: &AppHandle) -> Result<PathBuf, String> {
    let directory = alice_data_root_path(app)?;
    fs::create_dir_all(&directory)
        .map_err(|error| format!("No se pudo crear la carpeta de datos de Alice: {error}"))?;
    Ok(directory)
}

pub(crate) fn alice_data_root_path(app: &AppHandle) -> Result<PathBuf, String> {
    match configured_data_root(
        std::env::var_os("NYXIA_DATA_DIR"),
        std::env::var_os("ALICE_DATA_DIR"),
    )? {
        Some(directory) => Ok(directory),
        None => app.path().app_data_dir().map_err(|error| error.to_string()),
    }
}

fn configured_data_root(
    nyxia: Option<OsString>,
    alice: Option<OsString>,
) -> Result<Option<PathBuf>, String> {
    let Some((name, value)) = [("NYXIA_DATA_DIR", nyxia), ("ALICE_DATA_DIR", alice)]
        .into_iter()
        .find_map(|(name, value)| value.filter(|v| !v.is_empty()).map(|v| (name, v)))
    else {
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
    fn data_root_uses_nyxia_first_and_preserves_the_alice_alias() {
        let base = std::env::temp_dir();
        let nyxia = base.join("nyxia data");
        let alice = base.join("alice data");
        let legacy = || Some(alice.clone().into_os_string());
        assert_eq!(
            configured_data_root(Some(nyxia.clone().into_os_string()), legacy()).unwrap(),
            Some(nyxia)
        );
        assert_eq!(
            configured_data_root(Some("".into()), legacy()).unwrap(),
            Some(alice.clone())
        );
        assert_eq!(configured_data_root(None, None).unwrap(), None);
        assert!(configured_data_root(Some("relative".into()), legacy())
            .unwrap_err()
            .contains("NYXIA_DATA_DIR"));
    }
}
