use super::process;
use serde::Serialize;
use std::path::Path;
use std::process::{Command, Stdio};
use std::time::Duration;

const ADAPTER: &str = include_str!("../../../../adapters/owner_voice.py");

#[derive(Serialize, Debug, PartialEq, Clone, Copy)]
#[serde(rename_all = "camelCase")]
pub(crate) enum OwnerVoice {
    Match,
    Wake,
    Uncertain,
    Discord,
    Spotify,
    Chrome,
}

fn verdict(bytes: &[u8]) -> Result<OwnerVoice, String> {
    match bytes.trim_ascii() {
        b"match" => Ok(OwnerVoice::Match),
        b"discord" => Ok(OwnerVoice::Discord),
        b"spotify" => Ok(OwnerVoice::Spotify),
        b"chrome" => Ok(OwnerVoice::Chrome),
        b"wake" => Ok(OwnerVoice::Wake),
        b"uncertain" => Ok(OwnerVoice::Uncertain),
        _ => Err("Respuesta del perfil de voz inválida.".into()),
    }
}

// The adapter is embedded in the executable, never loaded from the profile.
// Only a verdict crosses the process boundary, never an embedding or a score.
pub(crate) fn verify_owner(
    profile: &Path,
    wav: &[u8],
    cancelled: impl Fn() -> bool,
) -> Result<OwnerVoice, String> {
    let home = crate::runtime_paths::inference_home()?.join("runtimes/owner-voice");
    let mut command = Command::new(home.join(".venv/Scripts/python.exe"));
    command
        .args(["-I", "-B", "-c", ADAPTER, "check"])
        .arg(&home)
        .arg(profile)
        .env_remove("FISH_API_KEY")
        .env_remove("CEQIA_FISH_REFERENCE_ID")
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(0x0800_0000);
    }
    let bytes = process::run(command, wav.to_vec(), cancelled, Duration::from_secs(15))
        .map_err(|_| "No pude comprobar tu perfil de voz local. Se descartó la toma.")?;
    verdict(&bytes)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn only_explicit_verdicts_are_accepted() {
        assert_eq!(verdict(b"wake\r\n"), Ok(OwnerVoice::Wake));
        assert_eq!(verdict(b"match"), Ok(OwnerVoice::Match));
        assert_eq!(verdict(b"uncertain"), Ok(OwnerVoice::Uncertain));
        assert_eq!(verdict(b"discord"), Ok(OwnerVoice::Discord));
        assert_eq!(verdict(b"spotify"), Ok(OwnerVoice::Spotify));
        assert_eq!(verdict(b"chrome"), Ok(OwnerVoice::Chrome));
        assert!(verdict(b"chrome --flag").is_err());
        for invalid in [b"".as_slice(), b"true", b"match wake", b"error\nmatch"] {
            assert!(verdict(invalid).is_err());
        }
    }
}
