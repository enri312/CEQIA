use serde::Serialize;
use std::io::{BufRead, BufReader, Read, Write};
use std::path::Path;
use std::process::{Command, Stdio};
use std::sync::{mpsc, Mutex};
use std::time::Duration;
use std::time::Instant;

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
    Confirm,
}

fn verdict(bytes: &[u8]) -> Result<OwnerVoice, String> {
    match bytes.trim_ascii() {
        b"confirm" => Ok(OwnerVoice::Confirm),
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
struct Request {
    wav: Vec<u8>,
    confirmation: bool,
    reply: mpsc::Sender<Result<OwnerVoice, String>>,
}

pub(crate) struct OwnerWorker {
    requests: mpsc::SyncSender<Request>,
    child: Mutex<std::process::Child>,
}

const FAILED: &str = "No pude comprobar tu voz. Reiniciá la sesión de voz.";

impl OwnerWorker {
    pub(crate) fn start(profile: &Path) -> Result<Self, String> {
        let home = crate::runtime_paths::inference_home()?.join("runtimes/owner-voice");
        let mut command = Command::new(home.join(".venv/Scripts/python.exe"));
        command
            .args(["-I", "-B", "-c", ADAPTER, "serve"])
            .arg(&home)
            .arg(profile)
            .env_remove("FISH_API_KEY")
            .env_remove("CEQIA_FISH_REFERENCE_ID")
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::null());
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            command.creation_flags(0x0800_0000);
        }
        let mut child = command.spawn().map_err(|_| FAILED)?;
        let mut input = child.stdin.take().ok_or(FAILED)?;
        let mut output = BufReader::new(child.stdout.take().ok_or(FAILED)?);
        let (requests, queue) = mpsc::sync_channel::<Request>(1);
        std::thread::spawn(move || {
            let lifetime = super::super::session::VOICE_SESSION_LIMIT;
            let start = Instant::now();
            while let Ok(request) = queue.recv_timeout(lifetime.saturating_sub(start.elapsed())) {
                if start.elapsed() >= lifetime {
                    break;
                }
                let mut response = Vec::new();
                let size = (request.wav.len() as u32).to_le_bytes();
                if input
                    .write_all(&[u8::from(request.confirmation)])
                    .and_then(|_| input.write_all(&size))
                    .and_then(|_| input.write_all(&request.wav))
                    .and_then(|_| input.flush())
                    .and_then(|_| output.by_ref().take(32).read_until(b'\n', &mut response))
                    .is_err()
                    || !response.ends_with(b"\n")
                {
                    break;
                }
                let _ = request.reply.send(verdict(&response));
            }
        });
        Ok(Self {
            requests,
            child: Mutex::new(child),
        })
    }

    pub(crate) fn verify(
        &self,
        wav: &[u8],
        confirmation: bool,
        cancelled: impl Fn() -> bool,
    ) -> Result<OwnerVoice, String> {
        let (reply, result) = mpsc::channel();
        self.requests
            .try_send(Request {
                wav: wav.to_vec(),
                confirmation,
                reply,
            })
            .map_err(|_| FAILED)?;
        let started = Instant::now();
        loop {
            if cancelled() {
                return Err(FAILED.into());
            }
            match result.recv_timeout(Duration::from_millis(40)) {
                Ok(verdict) => return verdict,
                Err(mpsc::RecvTimeoutError::Timeout)
                    if started.elapsed() < Duration::from_secs(15) =>
                {
                    continue
                }
                _ => {
                    if let Ok(mut child) = self.child.lock() {
                        let _ = child.kill();
                    }
                    return Err(FAILED.into());
                }
            }
        }
    }
}

impl Drop for OwnerWorker {
    fn drop(&mut self) {
        if let Ok(child) = self.child.get_mut() {
            let _ = child.kill();
            let _ = child.wait();
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn only_explicit_verdicts_are_accepted() {
        assert_eq!(verdict(b"confirm"), Ok(OwnerVoice::Confirm));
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
