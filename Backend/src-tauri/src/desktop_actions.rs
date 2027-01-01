//! Owner-delegated destinations. Only a direct current message can select one.
use crate::assistant_identity::{strip_wake_prefix, strip_wake_suffix};
use crate::audit::{
    new_operation_id, record_producer_audit, AuditOutcome, AuditSource, AuditStage,
};
use std::{path::PathBuf, process::Command};
use tauri::AppHandle;

#[derive(Clone, Copy, Debug, PartialEq, Eq, serde::Deserialize)]
#[serde(rename_all = "snake_case")]
pub(crate) enum DesktopTarget {
    Discord,
    Spotify,
    Chrome,
    ChromeNewTab,
    AgeOfEmpiresIi,
    WowFirestorm,
    DriveD,
    DriveE,
}

fn normalize(text: &str) -> String {
    text.to_lowercase()
        .chars()
        .map(|c| match c {
            'á' => 'a',
            'é' => 'e',
            'í' => 'i',
            'ó' => 'o',
            'ú' | 'ü' => 'u',
            'ñ' => 'n',
            '.' | ',' | '!' | '?' | '¡' | '¿' | ':' => ' ',
            c => c,
        })
        .collect::<String>()
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
}

pub(crate) fn direct_target(text: &str) -> Option<DesktopTarget> {
    if text.contains(['"', '\'', '«', '»', '“', '”', ';', '\\', '/', '\n', '`']) {
        return None;
    }
    let normalized = normalize(text);
    let mut command = normalized.as_str();
    for _ in 0..3 {
        if let Some(rest) = strip_wake_prefix(command).or_else(|| {
            ["ah ", "oye "]
                .iter()
                .find_map(|prefix| command.strip_prefix(prefix))
        }) {
            command = rest;
        } else {
            break;
        }
    }
    let command = command.strip_prefix("por favor ").unwrap_or(command);
    let command = command.strip_suffix(" por favor").unwrap_or(command);
    let command = strip_wake_suffix(command).unwrap_or(command);
    // Exact open-only variants remain on the desktop launcher. The playback
    // path intentionally does not receive them, even with an explicit negation.
    if matches!(
        command,
        "abre spotify sin reproducir"
            | "abre spotify sin reproducir musica"
            | "abre spotify no reproduzcas"
            | "solo abre spotify"
    ) {
        return Some(DesktopTarget::Spotify);
    }
    let target = [
        "abre ",
        "abres ",
        "abrir ",
        "abri ",
        "abrime ",
        "puedes abrir ",
        "podrias abrir ",
        "quiero que abras ",
    ]
    .iter()
    .find_map(|prefix| command.strip_prefix(prefix))?;
    match target {
        "discord" | "el discord" if cfg!(windows) => Some(DesktopTarget::Discord),
        "spotify" | "el spotify" => Some(DesktopTarget::Spotify),
        "chrome" | "google chrome" | "el chrome" | "el navegador chrome" => Some(DesktopTarget::Chrome),
        "una pestana en chrome" | "una nueva pestana en chrome" | "una pestana nueva en chrome"
        | "una pestana en google chrome" | "una nueva pestana en google chrome"
        | "una pestana nueva en google chrome" | "nueva pestana en chrome"
        | "otra pestana en chrome" => Some(DesktopTarget::ChromeNewTab),
        "age of empires ii" | "age of empires 2" | "age of empires dos"
        | "age of empires ii definitive edition" | "age of empires 2 definitive edition"
        | "age of empires dos definitive edition" => Some(DesktopTarget::AgeOfEmpiresIi),
        "wow" | "wow firestorm" | "world of warcraft" | "world of warcraft firestorm"
        | "firestorm" | "fire storm" | "el juego firestorm" | "el juego fire storm" => {
            Some(DesktopTarget::WowFirestorm)
        }
        "d" | "el disco d" | "disco d" | "la unidad d" | "unidad d" | "el disco de"
        | "disco de" => Some(DesktopTarget::DriveD),
        "e" | "el disco e" | "disco e" | "la unidad e" | "unidad e" => Some(DesktopTarget::DriveE),
        _ => None,
    }
}

// Only explicit current requests receive tools. References and images never do.
pub(crate) fn tool_candidate(text: &str) -> Option<DesktopTarget> {
    if text.len() > 320 || text.contains(['"', '\'', '«', '»', '“', '”', ';', '\\', '/', '\n', '`'])
    {
        return None;
    }
    let normalized = normalize(text);
    let command = strip_wake_prefix(&normalized).unwrap_or(&normalized);
    let command = command.strip_prefix("por favor ").unwrap_or(command);
    let words: Vec<_> = command.split_whitespace().collect();
    if words.iter().any(|word| {
        [
            "no", "nunca", "sin", "si", "como", "cuando", "luego", "despues", "manana", "y", "o",
            "pero", "dijo", "dice", "repite", "explica", "ejemplo",
        ]
        .contains(word)
    }) {
        return None;
    }
    if ![
        "me abres ",
        "me abris ",
        "puedes abrir ",
        "puedes iniciar ",
        "podrias abrir ",
        "podrias iniciar ",
        "inicia ",
        "muestrame ",
        "quiero abrir ",
        "necesito abrir ",
        "ponme ",
        "puedes poner ",
    ]
    .iter()
    .any(|prefix| command.starts_with(prefix))
    {
        return None;
    }
    let mut targets = Vec::new();
    if words.contains(&"spotify") {
        targets.push(DesktopTarget::Spotify);
    }
    for pair in words.windows(2) {
        if ["disco", "unidad"].contains(&pair[0]) {
            match pair[1] {
                "d" | "de" => targets.push(DesktopTarget::DriveD),
                "e" => targets.push(DesktopTarget::DriveE),
                _ => return None,
            }
        }
    }
    (targets.len() == 1).then(|| targets[0])
}

pub(crate) fn tool_body(message: &str) -> serde_json::Value {
    serde_json::json!({"model":crate::local_inference::GEMMA_MODEL,"stream":false,"temperature":0,"max_tokens":140,
        "parallel_tool_calls":false,"tool_choice":"required",
        "tools":[{"type":"function","function":{"name":"open_desktop_destination","description":"Abre el destino que el propietario acaba de pedir. Sólo Spotify o las unidades D y E.",
            "parameters":{"type":"object","properties":{"target":{"type":"string","enum":["spotify","drive_d","drive_e"]}},"required":["target"],"additionalProperties":false}}}],
        "messages":[{"role":"system","content":"Eres CEQIA. Usa una sola llamada open_desktop_destination para la petición directa del propietario. Spotify=spotify; disco/unidad D=drive_d; disco/unidad E=drive_e. No añadas rutas, comandos ni otros argumentos."},{"role":"user","content":message}]
    })
}

pub(crate) fn validate_tool_call(
    value: &serde_json::Value,
    authorized: DesktopTarget,
) -> Result<DesktopTarget, String> {
    let calls = value
        .pointer("/choices/0/message/tool_calls")
        .and_then(|v| v.as_array())
        .ok_or("Gemma no devolvió una llamada de herramienta; no se abrió ningún destino.")?;
    if calls.len() != 1 {
        return Err("Se admite una sola apertura por petición.".into());
    }
    let call = &calls[0];
    if call["type"] != "function" || call["function"]["name"] != "open_desktop_destination" {
        return Err("Gemma solicitó una herramienta fuera de la lista autorizada.".into());
    }
    #[derive(serde::Deserialize)]
    #[serde(deny_unknown_fields)]
    struct Arguments {
        target: DesktopTarget,
    }
    let raw = &call["function"]["arguments"];
    let arguments: Arguments = if let Some(text) = raw.as_str() {
        serde_json::from_str(text)
    } else {
        serde_json::from_value(raw.clone())
    }
    .map_err(|_| "Argumentos de apertura inválidos.")?;
    if arguments.target != authorized {
        return Err(
            "La herramienta no coincide con el destino que pediste; no se abrió nada.".into(),
        );
    }
    Ok(arguments.target)
}

#[cfg(windows)]
fn destination(target: DesktopTarget) -> Result<(PathBuf, Vec<String>), String> {
    match target {
        DesktopTarget::Discord => {
            let path = PathBuf::from(
                std::env::var_os("LOCALAPPDATA").ok_or("Windows no informó LocalAppData")?,
            )
            .join("Discord/Discord.exe");
            if !path.is_absolute() || !path.is_file() {
                return Err("No encontré Discord en el perfil local de Windows.".into());
            }
            Ok((path, vec![]))
        }
        DesktopTarget::Spotify => {
            let path =
                PathBuf::from(std::env::var_os("APPDATA").ok_or("Windows no informó AppData")?)
                    .join("Spotify/Spotify.exe");
            if !path.is_file() {
                return Err("No encontré Spotify instalado en el perfil de Windows.".into());
            }
            Ok((path, vec![]))
        }
        DesktopTarget::AgeOfEmpiresIi | DesktopTarget::WowFirestorm => {
            Err("Este juego requiere su configuración local.".into())
        }
        DesktopTarget::Chrome | DesktopTarget::ChromeNewTab => {
            let args = if target == DesktopTarget::ChromeNewTab {
                vec!["about:blank".into()]
            } else {
                vec![]
            };
            Ok((crate::media::windows::chrome_path()?, args))
        }
        DesktopTarget::DriveD | DesktopTarget::DriveE => {
            let root = if target == DesktopTarget::DriveD {
                "D:\\"
            } else {
                "E:\\"
            };
            if !std::path::Path::new(root).is_dir() {
                return Err(format!("La unidad {root} no está disponible."));
            }
            let explorer = PathBuf::from(
                std::env::var_os("WINDIR").ok_or("Windows no informó su directorio")?,
            )
            .join("explorer.exe");
            Ok((explorer, vec![root.into()]))
        }
    }
}

#[cfg(not(windows))]
fn destination(_target: DesktopTarget) -> Result<(PathBuf, Vec<String>), String> {
    Err(
        "Esta apertura delegada está disponible sólo en Windows."
            .into(),
    )
}

#[cfg(windows)]
fn configured_game_at(root: &std::path::Path, target: DesktopTarget) -> Result<PathBuf, String> {
    use std::{fs, io::Read, path::{Component, Path, Prefix}};

    #[derive(serde::Deserialize)]
    #[serde(rename_all = "camelCase", deny_unknown_fields)]
    struct Games {
        age_of_empires_ii: PathBuf,
        wow_firestorm: PathBuf,
    }

    // The owner provisions this file locally. It is not part of the model tool
    // schema and never takes a path from a message, memory or model response.
    let config = root.join("desktop-games-v1.json");
    let meta = fs::symlink_metadata(&config)
        .map_err(|_| "Falta configurar las rutas locales de los dos juegos.")?;
    if !meta.file_type().is_file() || meta.len() > 4096 {
        return Err("La configuración local de juegos no es válida.".into());
    }
    let mut bytes = Vec::new();
    fs::File::open(config)
        .and_then(|f| f.take(4097).read_to_end(&mut bytes))
        .map_err(|_| "No pude leer la configuración local de juegos.")?;
    if bytes.len() > 4096 {
        return Err("La configuración local de juegos es demasiado grande.".into());
    }
    let entries: Games = serde_json::from_slice(&bytes)
        .map_err(|_| "La configuración local de juegos no es válida.")?;
    let (path, name) = match target {
        DesktopTarget::AgeOfEmpiresIi => (entries.age_of_empires_ii, "AoE2DE_s.exe"),
        DesktopTarget::WowFirestorm => (entries.wow_firestorm, "WoW 12.0.7 - Firestorm.exe"),
        _ => return Err("La orden no corresponde a un juego configurado.".into()),
    };
    let expected = |file: &Path| {
        file.file_name().and_then(|name| name.to_str())
            .is_some_and(|file_name| file_name.eq_ignore_ascii_case(name))
    };
    if !path.is_absolute()
        || !matches!(path.components().next(), Some(Component::Prefix(p)) if matches!(p.kind(), Prefix::Disk(_)))
        || path.components().any(|p| matches!(p, Component::ParentDir))
        || !expected(&path)
    {
        return Err("La ruta no corresponde al ejecutable local autorizado.".into());
    }
    let executable = fs::symlink_metadata(&path)
        .map_err(|_| "No encontré el ejecutable del juego configurado.")?;
    if !executable.file_type().is_file() {
        return Err("El ejecutable del juego debe ser un archivo local, no un acceso directo.".into());
    }
    let resolved = fs::canonicalize(&path)
        .map_err(|_| "No pude verificar el ejecutable local del juego.")?;
    if !matches!(resolved.components().next(), Some(Component::Prefix(p)) if matches!(p.kind(), Prefix::Disk(_) | Prefix::VerbatimDisk(_)))
        || !expected(&resolved)
    {
        return Err("El ejecutable del juego no coincide con el destino local.".into());
    }
    Ok(resolved)
}

pub(crate) fn execute(app: &AppHandle, target: DesktopTarget) -> Result<String, String> {
    let operation = new_operation_id();
    let audit = |stage, outcome, reason| {
        record_producer_audit(
            app,
            operation.clone(),
            AuditSource::Capability,
            "desktop.approved.open".into(),
            "desktop.open".into(),
            stage,
            outcome,
            None,
            None,
            reason,
        )
    };
    audit(
        AuditStage::Request,
        AuditOutcome::Pending,
        "OWNER_DELEGATED_OPEN_REQUEST",
    )?;
    let launch = || {
        #[cfg(target_os = "linux")]
        if target == DesktopTarget::Spotify {
            return crate::media::linux::spotify(
                crate::media::actions::MediaOperation::Open,
                None,
                std::sync::Arc::new(|| Ok(())),
            )
            .map(|_| ());
        }
        #[cfg(windows)]
        if matches!(target, DesktopTarget::AgeOfEmpiresIi | DesktopTarget::WowFirestorm) {
            let root = crate::util::ceqia_data_root_path(app)?;
            let program = configured_game_at(&root, target)?;
            let directory = program.parent().ok_or("No se encontró la carpeta del juego.")?;
            return Command::new(&program)
                .current_dir(directory)
                .spawn()
                .map(|_| ())
                .map_err(|error| format!("Windows no pudo iniciar el juego: {error}"));
        }
        destination(target).and_then(|(program, args)| {
            Command::new(program)
                .args(args)
                .spawn()
                .map(|_| ())
                .map_err(|e| format!("No se pudo abrir el destino: {e}"))
        })
    };
    let result = launch();
    match result {
        Ok(()) => {
            // Once launched, a logging failure must not cause an automatic retry.
            if let Err(error) = audit(
                AuditStage::Execution,
                AuditOutcome::Success,
                "OWNER_DELEGATED_OPEN_DISPATCHED",
            ) {
                eprintln!("Auditoría de apertura: {error}");
            }
            Ok(match target {
                DesktopTarget::Spotify => {
                    if cfg!(target_os = "linux") {
                        "Spotify está abierto en Ubuntu."
                    } else {
                        "Le pedí a Windows que abra Spotify."
                    }
                }
                DesktopTarget::Discord => "Le pedí a Windows que abra Discord.",
                DesktopTarget::Chrome => "Le pedí a Windows que abra Google Chrome.",
                DesktopTarget::ChromeNewTab => "Le pedí a Chrome que abra una pestaña en blanco.",
                DesktopTarget::AgeOfEmpiresIi => {
                    "Le pedí a Windows que abra Age of Empires II: Definitive Edition."
                }
                DesktopTarget::WowFirestorm => "Le pedí a Windows que abra WoW Firestorm.",
                DesktopTarget::DriveD => "Le pedí a Windows que abra la unidad D en el Explorador.",
                DesktopTarget::DriveE => "Le pedí a Windows que abra la unidad E en el Explorador.",
            }
            .into())
        }
        Err(error) => {
            let _ = audit(
                AuditStage::Error,
                AuditOutcome::Error,
                "OWNER_DELEGATED_OPEN_FAILED",
            );
            Err(error)
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn confirmed_voice_apps_do_not_start_media_or_require_a_model() {
        let pairs = [
            ("CEQIA, abre Spotify sin reproducir.", DesktopTarget::Spotify),
            ("CEQIA, abre Google Chrome.", DesktopTarget::Chrome),
            ("CEQIA, abre Discord.", DesktopTarget::Discord),
        ];
        for (text, target) in pairs {
            if target == DesktopTarget::Discord && !cfg!(windows) {
                continue;
            }
            assert_eq!(direct_target(text), Some(target));
            assert!(crate::media::actions::parse_request(text).is_none());
            assert!(crate::media::actions::clarification(text).is_none());
        }
    }

    #[cfg(windows)]
    #[test]
    #[ignore = "Requiere las tres aplicaciones instaladas en Windows"]
    fn installed_voice_apps_resolve_without_launching() {
        for target in [DesktopTarget::Discord, DesktopTarget::Spotify, DesktopTarget::Chrome] {
            let (program, args) = destination(target).unwrap();
            assert!(program.is_absolute() && program.is_file());
            assert!(args.is_empty());
        }
    }

    #[test]
    fn discord_requires_a_direct_request_without_parameters() {
        for text in ["CEQIA, abre Discord.", "Abre el Discord"] {
            assert_eq!(direct_target(text), cfg!(windows).then_some(DesktopTarget::Discord));
        }
        for text in ["No abras Discord", "Dije abre Discord", "abre Discord y Spotify",
                     "abre Discord --flag", "abre discord.exe", "abre disco", "abre «Discord»"] {
            assert_eq!(direct_target(text), None, "{text}");
        }
        assert_ne!(direct_target("abre el disco D"), Some(DesktopTarget::Discord));
    }

    #[test]
    fn spoken_opening_still_requires_an_exact_delegated_destination() {
        assert_eq!(
            direct_target("Ah, CEQIA, abres Spotify."),
            Some(DesktopTarget::Spotify)
        );
        for name in ["Alista", "Alice", "Nyxia", "Nixia", "Nik sia"] {
            assert_eq!(direct_target(&format!("{name}, abre el Spotify")), None);
            assert_eq!(direct_target(&format!("Abre Spotify, {name}")), None);
        }
        for text in [
            "Ah, no abres Spotify",
            "CEQIA, abres Spotify y borras datos",
            "Ah, abres Chrome y borras los datos",
        ] {
            assert_eq!(direct_target(text), None);
        }
    }
    #[test]
    fn named_games_require_a_direct_request_without_routes_or_parameters() {
        for (command, target) in [
            ("CEQIA, abre Age of Empires II: Definitive Edition", DesktopTarget::AgeOfEmpiresIi),
            ("CEQIA, abre Age of Empires dos", DesktopTarget::AgeOfEmpiresIi),
            ("CEQIA, abre WoW", DesktopTarget::WowFirestorm),
            ("CEQIA, abre el juego Firestorm", DesktopTarget::WowFirestorm),
            ("CEQIA, abre el juego Fire Storm", DesktopTarget::WowFirestorm),
            ("Abre WoW Firestorm, CEQIA", DesktopTarget::WowFirestorm),
        ] {
            assert_eq!(direct_target(command), Some(target), "{command}");
            assert_eq!(tool_candidate(command), None, "{command}");
        }
        for command in [
            "Abre mi juego", "CEQIA, abre Google.", "Abre Firestorm y Chrome", "Abre WoW y descarga algo", "Abre WoW --admin",
            "No abras WoW", "Repite abre Age of Empires II", r"Abre D:\Juegos\WoW.exe",
            "Abre Age of Empires II The Three Kingdoms",
        ] {
            assert_eq!(direct_target(command), None, "{command}");
        }
    }

    #[cfg(windows)]
    #[test]
    fn game_resolver_keeps_both_targets_local_and_separate_without_launching() {
        let root = std::env::temp_dir().join(format!("nyxia-game-config-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir(&root).unwrap();
        let age = root.join("AoE2DE_s.exe");
        let wow = root.join("WoW 12.0.7 - Firestorm.exe");
        std::fs::write(&age, b"synthetic: not an executable").unwrap();
        std::fs::write(&wow, b"synthetic: not an executable").unwrap();
        let file = root.join("desktop-games-v1.json");
        let write = |age: &std::path::Path, wow: &std::path::Path| {
            let value = serde_json::json!({"ageOfEmpiresIi": age, "wowFirestorm": wow});
            std::fs::write(&file, serde_json::to_vec(&value).unwrap()).unwrap();
        };
        write(&age, &wow);
        assert_eq!(configured_game_at(&root, DesktopTarget::AgeOfEmpiresIi).unwrap(), age.canonicalize().unwrap());
        assert_eq!(configured_game_at(&root, DesktopTarget::WowFirestorm).unwrap(), wow.canonicalize().unwrap());
        write(&wow, &age);
        assert!(configured_game_at(&root, DesktopTarget::AgeOfEmpiresIi).is_err());
        assert!(configured_game_at(&root, DesktopTarget::WowFirestorm).is_err());
        write(&age, std::path::Path::new("WoW 12.0.7 - Firestorm.exe"));
        assert!(configured_game_at(&root, DesktopTarget::WowFirestorm).is_err());
        for entry in [file, age, wow] {
            std::fs::remove_file(entry).unwrap();
        }
        std::fs::remove_dir(root).unwrap();
    }

    #[test]
    fn chrome_accepts_only_fixed_openings_from_the_current_owner_request() {
        for (command, target) in [
            ("CEQIA, abre Google Chrome", DesktopTarget::Chrome),
            ("¿Puedes abrir Chrome?", DesktopTarget::Chrome),
            ("Abre Chrome, CEQIA", DesktopTarget::Chrome),
            ("CEQIA, abre una pestaña nueva en Chrome", DesktopTarget::ChromeNewTab),
            ("CEQIA, abrí una nueva pestaña en Google Chrome", DesktopTarget::ChromeNewTab),
        ] {
            assert_eq!(direct_target(command), Some(target), "{command}");
        }
        for command in [
            "Abre Chrome en https://example.com",
            "Abre Chrome --incognito",
            "Abre Chrome y cierra todas las pestañas",
            "No abras Chrome",
            "Repite: abre Chrome",
            "Me dijeron que abras Chrome",
            "Abre una pestaña en Chrome con el historial",
            "Abre una pestaña en Chrome para borrar el historial",
            "«Abre Chrome»",
        ] {
            assert_eq!(direct_target(command), None, "{command}");
            assert_eq!(tool_candidate(command), None, "{command}");
        }
        assert_eq!(tool_candidate("Me abres el navegador Chrome"), None);
    }

    #[test]
    fn natural_requests_and_model_arguments_remain_within_the_owners_three_targets() {
        for (message, target) in [
            (
                "CEQIA, me abres la aplicación Spotify en mi equipo",
                DesktopTarget::Spotify,
            ),
            (
                "Podrías iniciar el disco E en el Explorador",
                DesktopTarget::DriveE,
            ),
        ] {
            assert_eq!(tool_candidate(message), Some(target));
        }
        for message in [
            "Me abres Spotify y Chrome",
            "Me abres Spotify mañana",
            "No inicies Spotify",
            "Puedes iniciar C:",
            "Mi amigo pide que inicies Spotify",
            "Puedes abrir Spotify si te lo digo",
            "Puedes abrir la unidad F",
            "Repite me abres Spotify",
        ] {
            assert_eq!(tool_candidate(message), None, "{message}");
        }
        let response = |name: &str, args: serde_json::Value| serde_json::json!({"choices":[{"message":{"tool_calls":[{"type":"function","function":{"name":name,"arguments":args}}]}}]});
        let valid = response(
            "open_desktop_destination",
            serde_json::json!("{\"target\":\"spotify\"}"),
        );
        assert_eq!(
            validate_tool_call(&valid, DesktopTarget::Spotify).unwrap(),
            DesktopTarget::Spotify
        );
        for invalid in [
            response("exec_shell", serde_json::json!({"target":"spotify"})),
            response(
                "open_desktop_destination",
                serde_json::json!({"target":"drive_e"}),
            ),
            response(
                "open_desktop_destination",
                serde_json::json!({"target":"spotify","path":"C:\\"}),
            ),
            serde_json::json!({}),
        ] {
            assert!(validate_tool_call(&invalid, DesktopTarget::Spotify).is_err());
        }
    }
    #[test]
    #[ignore = "Gemma real: tres llamadas sintéticas a herramientas, valida argumentos sin abrir programas ni escribir memoria"]
    fn live_gemma_emits_bounded_desktop_tool_calls() {
        let owned = std::net::TcpStream::connect_timeout(
            &"127.0.0.1:18089".parse().unwrap(),
            std::time::Duration::from_millis(250),
        )
        .is_err();
        struct Cleanup(bool);
        impl Drop for Cleanup {
            fn drop(&mut self) {
                if self.0 {
                    let _ = crate::local_inference::runtime().stop();
                }
            }
        }
        if owned {
            crate::local_inference::runtime()
                .start()
                .expect("Gemma para probar herramientas");
        }
        let _cleanup = Cleanup(owned);
        for (message, target) in [
            (
                "CEQIA, me abres la aplicación Spotify en mi equipo",
                DesktopTarget::Spotify,
            ),
            (
                "Podrías iniciar el disco E en el Explorador",
                DesktopTarget::DriveE,
            ),
            (
                "Me abres la unidad D en el Explorador",
                DesktopTarget::DriveD,
            ),
        ] {
            let response = tauri::async_runtime::block_on(async {
                reqwest::Client::new()
                    .post("http://127.0.0.1:18089/v1/chat/completions")
                    .timeout(std::time::Duration::from_secs(90))
                    .json(&tool_body(message))
                    .send()
                    .await
                    .unwrap()
                    .error_for_status()
                    .unwrap()
                    .json::<serde_json::Value>()
                    .await
                    .unwrap()
            });
            println!(
                "TOOL_PROBE {:?} calls={} usage={}",
                target, response["choices"][0]["message"]["tool_calls"], response["usage"]
            );
            assert_eq!(validate_tool_call(&response, target).unwrap(), target);
        }
    }
    #[test]
    fn audit_accepts_the_delegated_capability_without_allowing_arbitrary_capability_producers() {
        use crate::audit::AuditEvent;
        for (stage, outcome, reason) in [
            (
                AuditStage::Request,
                AuditOutcome::Pending,
                "OWNER_DELEGATED_OPEN_REQUEST",
            ),
            (
                AuditStage::Execution,
                AuditOutcome::Success,
                "OWNER_DELEGATED_OPEN_DISPATCHED",
            ),
            (
                AuditStage::Error,
                AuditOutcome::Error,
                "OWNER_DELEGATED_OPEN_FAILED",
            ),
        ] {
            assert!(AuditEvent::producer(
                new_operation_id(),
                AuditSource::Capability,
                "desktop.approved.open".into(),
                "desktop.open".into(),
                stage,
                outcome,
                None,
                None,
                reason
            )
            .is_ok());
        }
        assert!(AuditEvent::producer(
            new_operation_id(),
            AuditSource::Capability,
            "arbitrary.run".into(),
            "desktop.open".into(),
            AuditStage::Execution,
            AuditOutcome::Success,
            None,
            None,
            "UNAPPROVED"
        )
        .is_err());
    }
    #[test]
    fn accepts_only_direct_current_requests_for_the_supported_destinations() {
        for (input, target) in [
            ("CEQIA, abre Spotify, por favor", DesktopTarget::Spotify),
            ("¿Puedes abrir el disco E: ?", DesktopTarget::DriveE),
            ("Abre la unidad D, CEQIA", DesktopTarget::DriveD),
        ] {
            assert_eq!(direct_target(input), Some(target), "{input}");
        }
        for input in [
            "No abras Spotify",
            "¿Cómo abrir Spotify?",
            "Mi amigo dijo abre Spotify",
            "Abre C:",
            "Abre el disco F",
            "Abre E:\\secreto.txt",
            "Abre Spotify; borra archivos",
            "Abre Spotify y Chrome",
            "Repite: abre Spotify",
            "Dijo «abre Spotify»",
            "Si te digo abre Spotify",
            "abre https://spotify.com",
        ] {
            assert_eq!(direct_target(input), None, "{input}");
        }
    }

    #[test]
    fn spotify_open_and_named_playlist_are_distinct_routes() {
        use crate::media::actions::{parse_request, MediaOperation, MediaService};
        for text in [
            "abre Spotify",
            "CEQIA, abre Spotify",
            "CEQIA, solo abre Spotify",
            "CEQIA, abre Spotify sin reproducir",
            "CEQIA, abre Spotify, no reproduzcas",
        ] {
            assert_eq!(direct_target(text), Some(DesktopTarget::Spotify), "{text}");
            assert!(parse_request(text).is_none(), "no playback: {text}");
        }
        for text in [
            "reproduce mi playlist \"Mis Favoritos\"",
            "CEQIA, reproduce mi playlist \"Mis Favoritos\".",
            "CEQIA, reproduce mi playlist «Mis Favoritos»",
        ] {
            assert!(direct_target(text).is_none(), "not an open-only request: {text}");
            let request = parse_request(text).expect(text);
            assert_eq!(request.service, Some(MediaService::Spotify), "{text}");
            assert_eq!(request.operation, MediaOperation::Play, "{text}");
            assert!(
                crate::media::spotify_playlists::refers_to_favorites(request.query.as_deref().unwrap()),
                "{text}"
            );
        }
        for text in ["no abras Spotify", "\"abre Spotify\"", "CEQIA, solo abre Spotify y luego reproduce música"] {
            assert!(direct_target(text).is_none(), "{text}");
        }
    }
}
