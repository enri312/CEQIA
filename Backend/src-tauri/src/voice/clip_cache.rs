//! Bounded cache for a closed list of generic synthesis clips, never chat audio.
use std::fs::{self, File, OpenOptions};
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};

const PHRASES: [&str; 3] = ["Te escucho.", "No entendí la orden.", "¿Podés repetirlo?"];
const CUES: [&str; 5] = [
    "",
    "[confident, conversational] ",
    "[warm, conversational] ",
    "[calm, gentle] ",
    "[gently cheerful] ",
];
const MAX_CLIP: usize = 256 * 1024;
static NEXT_TEMP: AtomicU64 = AtomicU64::new(0);

pub(super) fn slot(text: &str) -> Option<(usize, usize)> {
    CUES.iter().enumerate().find_map(|(style, cue)| {
        let plain = text.strip_prefix(cue)?;
        PHRASES
            .iter()
            .position(|phrase| *phrase == plain)
            .map(|phrase| (phrase, style))
    })
}

pub(super) struct Clip {
    path: PathBuf,
    fingerprint: [u8; 32],
}

fn plain_dir(path: &Path) -> bool {
    fs::symlink_metadata(path).is_ok_and(|info| info.file_type().is_dir())
}

impl Clip {
    pub(super) fn new(root: &Path, (phrase, style): (usize, usize), fingerprint: [u8; 32]) -> Self {
        Self {
            path: root
                .join("voice-fixed-clips-v1")
                .join(format!("{phrase}-{style}.clip")),
            fingerprint,
        }
    }

    pub(super) fn read(&self) -> Option<Vec<u8>> {
        if !plain_dir(self.path.parent()?)
            || !fs::symlink_metadata(&self.path).ok()?.file_type().is_file()
        {
            return None;
        }
        let file = File::open(&self.path).ok()?;
        let mut buf = Vec::new();
        file.take((32 + MAX_CLIP + 1) as u64)
            .read_to_end(&mut buf)
            .ok()?;
        let (key, audio) = buf.split_at_checked(32)?;
        (key == self.fingerprint && looks_like_mp3(audio)).then(|| audio.to_vec())
    }

    pub(super) fn save(&self, audio: &[u8]) -> bool {
        if !looks_like_mp3(audio) {
            return false;
        }
        let Some(parent) = self.path.parent() else {
            return false;
        };
        if !plain_dir(parent) {
            let _ = fs::create_dir(parent);
            if !plain_dir(parent) {
                return false;
            }
        }
        let temp = parent.join(format!(
            ".{}-{}.tmp",
            std::process::id(),
            NEXT_TEMP.fetch_add(1, Ordering::Relaxed)
        ));
        let Ok(mut file) = OpenOptions::new().create_new(true).write(true).open(&temp) else {
            return false;
        };
        let written = file
            .write_all(&self.fingerprint)
            .and_then(|_| file.write_all(audio))
            .and_then(|_| file.sync_all());
        drop(file);
        let ok = written.is_ok() && fs::rename(&temp, &self.path).is_ok();
        if !ok {
            let _ = fs::remove_file(&temp);
        }
        ok
    }
}

fn looks_like_mp3(audio: &[u8]) -> bool {
    if audio.len() > MAX_CLIP {
        return false;
    }
    let offset = if audio.starts_with(b"ID3") {
        let Some(size) = audio.get(6..10) else {
            return false;
        };
        if size.iter().any(|n| *n > 127) {
            return false;
        }
        let tag_len = size
            .iter()
            .fold(0usize, |acc, n| (acc << 7) | usize::from(*n));
        10 + tag_len
            + if audio[3] == 4 && audio[5] & 0x10 != 0 {
                10
            } else {
                0
            }
    } else {
        0
    };
    let Some(header) = audio.get(offset..offset + 4) else {
        return false;
    };
    audio.len() >= offset + 24
        && header[0] == 0xff
        && header[1] & 0xe0 == 0xe0
        && header[1] & 0x18 != 0x08
        && header[1] & 0x06 == 0x02
        && !matches!(header[2] >> 4, 0 | 15)
        && header[2] & 0x0c != 0x0c
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn only_exact_fixed_audio_can_get_a_slot() {
        assert_eq!(slot("Te escucho."), Some((0, 0)));
        assert_eq!(slot("[warm, conversational] Te escucho."), Some((0, 2)));
        for text in [
            "Te escucho. Soy Carlos.",
            "Te escucho",
            "[arbitrary] Te escucho.",
            "El saldo es 25.",
        ] {
            assert!(slot(text).is_none());
        }
    }

    #[test]
    fn reopens_the_same_bytes_without_reusing_another_voice_or_writing_bad_audio() {
        let root = std::env::temp_dir().join(format!(
            "nyxia-cache-test-{}-{}",
            std::process::id(),
            NEXT_TEMP.fetch_add(1, Ordering::Relaxed)
        ));
        fs::create_dir(&root).unwrap();
        let first = Clip::new(&root, (0, 1), [1; 32]);
        assert!(first.read().is_none());
        assert!(!first.save(br#"{"error":"not audio"}"#));
        let mut fixture = vec![0; 417];
        fixture[..4].copy_from_slice(&[0xff, 0xfb, 0x90, 0x00]);
        assert!(first.save(&fixture));
        assert_eq!(
            Clip::new(&root, (0, 1), [1; 32]).read(),
            Some(fixture.clone())
        );
        assert!(Clip::new(&root, (0, 2), [1; 32]).read().is_none());
        let second = Clip::new(&root, (0, 1), [2; 32]);
        assert!(second.read().is_none());
        assert!(second.save(&fixture));
        assert!(first.read().is_none());
        assert_eq!(second.read(), Some(fixture));
        fs::remove_file(&second.path).unwrap();
        fs::remove_dir(second.path.parent().unwrap()).unwrap();
        fs::remove_dir(root).unwrap();
    }
}
