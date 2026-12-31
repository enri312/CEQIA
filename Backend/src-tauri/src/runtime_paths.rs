//! Local resources are private and configurable; Windows executables are never
//! reused on Linux. Defaults preserve this notebook's evaluated installation.
use std::path::{Path, PathBuf};

pub(crate) fn local_dir() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR"))
        .parent()
        .and_then(Path::parent)
        .expect("src-tauri has a project root")
        .join("runtime")
}

fn configured(
    value: Option<std::ffi::OsString>,
    name: &str,
    fallback: PathBuf,
) -> Result<PathBuf, String> {
    let path = value
        .filter(|v| !v.is_empty())
        .map(PathBuf::from)
        .unwrap_or(fallback);
    if !path.is_absolute() {
        return Err(format!("{name} debe contener una ruta absoluta"));
    }
    Ok(path)
}

fn resource(name: &str, fallback: PathBuf) -> Result<PathBuf, String> {
    configured(std::env::var_os(name), name, fallback)
}

pub(crate) fn inference_home() -> Result<PathBuf, String> {
    let windows_roots: &[&str] = if cfg!(windows) {
        &["D:/CEQIA-model-evaluation"]
    } else {
        &[]
    };
    resolve_inference_home(
        std::env::var_os("CEQIA_INFERENCE_HOME"),
        local_dir().join("inference"),
        windows_roots.iter().map(Path::new),
    )
}

fn resolve_inference_home<'a>(
    explicit: Option<std::ffi::OsString>,
    portable: PathBuf,
    windows_roots: impl IntoIterator<Item = &'a Path>,
) -> Result<PathBuf, String> {
    if explicit.as_ref().is_some_and(|value| !value.is_empty()) {
        return configured(explicit, "CEQIA_INFERENCE_HOME", portable);
    }
    // Prefer the renamed Windows installation and still recognize the old one.
    if let Some(root) = windows_roots.into_iter().find(|root| root.is_dir()) {
        return Ok(root.to_path_buf());
    }
    match std::fs::metadata(&portable) {
        Ok(metadata) if metadata.is_dir() => return Ok(portable),
        Ok(_) => return Err("runtime/inference debe ser una carpeta".into()),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => {}
        Err(_) => return Err("No se pudo consultar runtime/inference".into()),
    }
    Ok(portable)
}

fn windows_llama_server(home: &Path) -> PathBuf {
    home.join("runtimes/llama-b13368/bin/llama-server.exe")
}

pub(crate) fn llama_server() -> Result<PathBuf, String> {
    let home = inference_home()?;
    let default = if cfg!(windows) {
        windows_llama_server(&home)
    } else {
        home.join("runtimes/llama/bin/llama-server")
    };
    resource("CEQIA_LLAMA_SERVER", default)
}

pub(crate) fn gemma_model() -> Result<PathBuf, String> {
    resolve_gemma_model(std::env::var_os("CEQIA_GEMMA_MODEL"), &inference_home()?)
}

fn resolve_gemma_model(value: Option<std::ffi::OsString>, home: &Path) -> Result<PathBuf, String> {
    configured(
        value,
        "CEQIA_GEMMA_MODEL",
        home.join("models/gemma4-e2b/gemma-4-E2B-it-Q4_K_M.gguf"),
    )
}

pub(crate) fn gemma_projector() -> Result<PathBuf, String> {
    resource(
        "CEQIA_GEMMA_PROJECTOR",
        inference_home()?.join("models/gemma4-e2b/mmproj-F16.gguf"),
    )
}

pub(crate) fn lfm_model() -> Result<PathBuf, String> {
    resource("CEQIA_LFM3_MODEL", inference_home()?.join("models/lfm3-1.7b/LFM3-1.7B-Q4_K_M.gguf"))
}

pub(crate) fn qwen_model() -> Result<PathBuf, String> {
    resource("CEQIA_QWEN_MODEL", inference_home()?.join("models/qwen3.5-4b/Qwen3.5-4B-Q4_K_M.gguf"))
}

pub(crate) fn whisper_bin() -> Result<PathBuf, String> {
    if let Some(value) = std::env::var_os("CEQIA_WHISPER_BIN").filter(|value| !value.is_empty()) {
        return configured(Some(value), "CEQIA_WHISPER_BIN", PathBuf::new());
    }
    configured(
        None,
        "CEQIA_WHISPER_BIN",
        inference_home()?.join(if cfg!(windows) {
            "runtimes/whisper-v1.9.2/bin/Release/whisper-cli.exe"
        } else {
            "runtimes/whisper/bin/whisper-cli"
        }),
    )
}

pub(crate) fn whisper_model() -> Result<PathBuf, String> {
    resolve_whisper_model(std::env::var_os("CEQIA_WHISPER_MODEL"), inference_home)
}

fn resolve_whisper_model(
    value: Option<std::ffi::OsString>,
    home: impl FnOnce() -> Result<PathBuf, String>,
) -> Result<PathBuf, String> {
    if let Some(value) = value.filter(|value| !value.is_empty()) {
        // An explicit model must not depend on the default installation root.
        return configured(Some(value), "CEQIA_WHISPER_MODEL", PathBuf::new());
    }
    let directory = home()?.join("models/whisper");
    let small = directory.join("ggml-small.bin");
    let fallback = match std::fs::metadata(&small) {
        Ok(metadata) if metadata.is_file() => small,
        Ok(_) => return Err("El modelo Whisper small no es un archivo válido".into()),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => {
            directory.join("ggml-base.bin")
        }
        Err(_) => return Err("No se pudo consultar el modelo Whisper small instalado".into()),
    };
    configured(None, "CEQIA_WHISPER_MODEL", fallback)
}

pub(crate) fn python() -> Result<PathBuf, String> {
    resource(
        "CEQIA_PYTHON_BIN",
        local_dir().join(if cfg!(windows) {
            "venv/Scripts/python.exe"
        } else {
            "venv-linux/bin/python"
        }),
    )
}

pub(crate) fn gpu_layers() -> Result<String, String> {
    let value = std::env::var("CEQIA_GPU_LAYERS")
        .unwrap_or_else(|_| if cfg!(windows) { "24" } else { "0" }.into());
    value
        .parse::<u32>()
        .map_err(|_| "CEQIA_GPU_LAYERS debe ser un entero positivo o cero")?;
    Ok(value)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn windows_llama_selects_current_build_even_if_only_old_build_exists() {
        let home = std::env::temp_dir().join(format!("ceqia-llama-{}", uuid::Uuid::new_v4()));
        let previous = home.join("runtimes/llama-b10809/bin/llama-server.exe");
        let current = home.join("runtimes/llama-b13368/bin/llama-server.exe");
        assert_eq!(windows_llama_server(&home), current);
        for file in [&previous, &current] {
            std::fs::create_dir_all(file.parent().unwrap()).unwrap();
            std::fs::write(file, b"fixture").unwrap();
            assert_eq!(windows_llama_server(&home), current);
        }
        assert!(previous.is_file());
        std::fs::remove_dir_all(home).unwrap();
    }

    #[test]
    fn inference_root_preserves_existing_windows_installations_and_new_defaults() {
        let root =
            std::env::temp_dir().join(format!("alice-inference-paths-{}", uuid::Uuid::new_v4()));
        let portable = root.join("runtime/inference");
        let renamed = root.join("nyxia");
        let legacy = root.join("legacy");
        let windows_roots = [renamed.as_path(), legacy.as_path()];
        let resolve = || resolve_inference_home(None, portable.clone(), windows_roots).unwrap();
        assert_eq!(resolve(), portable);
        std::fs::create_dir_all(&legacy).unwrap();
        assert_eq!(resolve(), legacy);
        std::fs::create_dir_all(&portable).unwrap();
        assert_eq!(resolve(), legacy);
        std::fs::create_dir(&renamed).unwrap();
        assert_eq!(resolve(), renamed);
        assert_eq!(
            resolve_inference_home(None, portable.clone(), []).unwrap(),
            portable
        );
        let explicit = root.join("explicit-not-installed");
        assert_eq!(
            resolve_inference_home(
                Some(explicit.clone().into_os_string()),
                portable.clone(),
                windows_roots
            )
            .unwrap(),
            explicit
        );
        assert!(
            resolve_inference_home(Some("relative".into()), portable.clone(), windows_roots)
                .is_err()
        );
        std::fs::remove_dir(&portable).unwrap();
        std::fs::write(&portable, b"invalid-directory").unwrap();
        assert!(resolve_inference_home(None, portable.clone(), []).is_err());
        assert_eq!(std::fs::read(&portable).unwrap(), b"invalid-directory");
        std::fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn local_resources_resolve_to_the_project_root_after_backend_move() {
        let root = Path::new(env!("CARGO_MANIFEST_DIR"))
            .parent()
            .unwrap()
            .parent()
            .unwrap();
        assert_eq!(local_dir(), root.join("runtime"));
        assert!(root.join("package.json").is_file());
        assert!(root.join("Backend/adapters/document_reader.py").is_file());
    }
    #[test]
    fn rejects_relative_configuration_without_mutating_global_environment() {
        assert!(configured(Some("../private".into()), "TEST_PATH", local_dir()).is_err());
        let path = local_dir().join("directory with spaces/á-model.gguf");
        assert_eq!(
            configured(
                Some(path.clone().into_os_string()),
                "TEST_PATH",
                local_dir()
            )
            .unwrap(),
            path
        );
        assert_eq!(
            configured(None, "TEST_PATH", local_dir()).unwrap(),
            local_dir()
        );
    }

    #[test]
    fn downloaded_qwen_variants_do_not_replace_the_default_gemma_model() {
        let root = std::env::temp_dir().join(format!("nyxia-gemma-path-{}", uuid::Uuid::new_v4()));
        let expected = root.join("models/gemma4-e2b/gemma-4-E2B-it-Q4_K_M.gguf");
        for relative in [
            "models/qwen/qwen2.5-coder-3b-instruct-q4_k_m.gguf",
            "models/qwen3.5-4b/Qwen3.5-4B-Q4_K_M.gguf",
        ] {
            let qwen = root.join(relative);
            let directory = qwen.parent().unwrap();
            std::fs::create_dir_all(directory).unwrap();
            std::fs::write(&qwen, b"qwen-fixture").unwrap();
            let selected = resolve_gemma_model(None, &root).unwrap();
            std::fs::remove_file(&qwen).unwrap();
            std::fs::remove_dir(directory).unwrap();
            assert_eq!(selected, expected, "{relative}");
        }
        std::fs::remove_dir(root.join("models")).unwrap();
        std::fs::remove_dir(root).unwrap();
    }

    #[test]
    fn whisper_prefers_small_without_removing_the_base_fallback() {
        let root =
            std::env::temp_dir().join(format!("alice-whisper-paths-{}", uuid::Uuid::new_v4()));
        let directory = root.join("models/whisper");
        std::fs::create_dir_all(&directory).unwrap();
        let base = directory.join("ggml-base.bin");
        let small = directory.join("ggml-small.bin");
        let resolve = || resolve_whisper_model(None, || Ok(root.clone())).unwrap();
        assert_eq!(resolve(), base);
        std::fs::write(&base, b"base-fixture").unwrap();
        assert_eq!(resolve(), base);
        std::fs::write(&small, b"small-fixture").unwrap();
        assert_eq!(resolve(), small);
        assert_eq!(std::fs::read(&base).unwrap(), b"base-fixture");
        let explicit = resolve_whisper_model(Some(base.clone().into_os_string()), || {
            panic!("the explicit override must not resolve defaults")
        })
        .unwrap();
        assert_eq!(explicit, base);
        std::fs::remove_file(small).unwrap();
        assert_eq!(resolve(), base);
        std::fs::remove_file(base).unwrap();
        std::fs::remove_dir(&directory).unwrap();
        std::fs::remove_dir(root.join("models")).unwrap();
        std::fs::remove_dir(root).unwrap();
    }

    #[test]
    fn an_explicit_whisper_model_is_not_replaced_by_a_default() {
        let missing = local_dir().join("test-not-installed/explicit-model.bin");
        assert_eq!(
            resolve_whisper_model(Some(missing.clone().into_os_string()), || panic!(
                "explicit override resolves no defaults"
            ))
            .unwrap(),
            missing
        );
        assert!(
            resolve_whisper_model(Some("relative-model.bin".into()), || panic!(
                "invalid override must not use defaults"
            ))
            .is_err()
        );
    }

    #[test]
    fn an_invalid_installed_small_model_does_not_silently_select_base() {
        let root =
            std::env::temp_dir().join(format!("alice-whisper-invalid-{}", uuid::Uuid::new_v4()));
        let small = root.join("models/whisper/ggml-small.bin");
        std::fs::create_dir_all(&small).unwrap();
        assert!(resolve_whisper_model(None, || Ok(root.clone())).is_err());
        std::fs::remove_dir(&small).unwrap();
        std::fs::remove_dir(root.join("models/whisper")).unwrap();
        std::fs::remove_dir(root.join("models")).unwrap();
        std::fs::remove_dir(root).unwrap();
    }
}
