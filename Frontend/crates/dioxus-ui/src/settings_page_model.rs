use serde::{Deserialize, Serialize};

#[derive(Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Provider {
    pub id: String,
    pub label: String,
    pub configured: bool,
    pub default_model: String,
    pub protocol: String,
    pub retention_mode: String,
}

#[derive(Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Settings {
    pub desktop_app: bool,
    pub providers: Vec<Provider>,
    pub provider: String,
    pub model: String,
    pub show_full_history: bool,
    pub self_study_enabled: Option<bool>,
    pub automatic_learning_enabled: Option<bool>,
}

#[derive(Clone, Deserialize)]
#[serde(tag = "type", rename_all = "camelCase", deny_unknown_fields)]
pub enum Payload {
    Configure {
        settings: Settings,
    },
    Runtime {
        runtime: Runtime,
    },
    Learning {
        operation: LearningOperation,
    },
    AudioInput {
        #[serde(rename = "audioInput")]
        audio_input: AudioInput,
    },
}

#[derive(Clone, Default, Deserialize)]
pub struct LearningOperation {
    pub pending: bool,
    pub error: String,
}

#[derive(Clone, PartialEq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Microphone {
    pub id: String,
    pub label: String,
}

#[derive(Clone, PartialEq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AudioInput {
    pub devices: Vec<Microphone>,
    pub device: String,
    pub sensitivity: String,
    pub direct_signal: bool,
    pub duck_spotify: bool,
    pub spotify_ducking_available: bool,
    pub message: String,
}

impl Payload {
    pub fn parse(raw: &str) -> Result<Self, String> {
        serde_json::from_str(raw).map_err(|error| error.to_string())
    }
}

#[derive(Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Runtime {
    pub running: bool,
    #[serde(default)]
    pub text_only: bool,
    pub pending: Option<RuntimeOperation>,
    pub message: String,
}

#[derive(Clone, Copy, PartialEq, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum RuntimeOperation {
    Start,
    Stop,
}

impl Runtime {
    pub fn can_start(&self, desktop: bool) -> bool {
        desktop && !self.running && self.pending.is_none()
    }
    pub fn can_stop(&self, desktop: bool) -> bool {
        desktop
            && (self.running || self.pending == Some(RuntimeOperation::Start))
            && self.pending != Some(RuntimeOperation::Stop)
    }
}
