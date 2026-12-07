use base64::{engine::general_purpose::STANDARD as BASE64, Engine};
use serde::{Deserialize, Serialize};
use std::{
    collections::{BTreeMap, HashMap},
    fs::{self, OpenOptions},
    path::{Path, PathBuf},
    process::Command,
    sync::{atomic::{AtomicU64, Ordering}, Mutex},
};
use notify::Watcher;
use tauri::{Emitter, Manager, State, WebviewUrl, WebviewWindowBuilder};

#[derive(Serialize, Default, Clone)]
#[serde(rename_all = "camelCase")]

struct CommandResult {
    ok: bool,
    code: i32,
    stdout: String,
    stderr: String,
}


fn run_command(program: &str, args: &[String]) -> CommandResult {
    match Command::new(program)
        .args(args)
        .env("GIT_TERMINAL_PROMPT", "0")
        .output() {
        Ok(out) => CommandResult {
            ok: out.status.success(),
            code: out.status.code().unwrap_or(-1),
            stdout: String::from_utf8_lossy(&out.stdout).to_string(),
            stderr: String::from_utf8_lossy(&out.stderr).to_string(),
        },
        Err(err) => CommandResult {
            ok: false,
            code: -1,
            stdout: String::new(),
            stderr: err.to_string(),
        },
    }
}


fn git_in<S: AsRef<str>>(root: &Path, args: &[S]) -> CommandResult {
    let mut full = vec![
        "-C".to_string(),
        root.to_string_lossy().to_string(),
        "-c".to_string(),
        "core.quotepath=false".to_string(),
    ];
    full.extend(args.iter().map(|s| s.as_ref().to_string()));
    run_command("git", &full)
}

#[tauri::command]

fn git_version() -> CommandResult {
    run_command("git", &["--version".to_string()])
}

#[derive(Serialize, Default, Clone)]
#[serde(rename_all = "camelCase")]

pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .setup(|app| {
            #[cfg(target_os = "macos")]
            app.set_activation_policy(tauri::ActivationPolicy::Regular);

            let builder = WebviewWindowBuilder::new(app, "main", WebviewUrl::App("index.html".into()))
                .title("Gits")
                .inner_size(1440.0, 900.0)
                .min_inner_size(1080.0, 680.0)
                .center()
                .resizable(true)
                .visible(true);

            #[cfg(target_os = "macos")]
            let builder = builder
                .title_bar_style(tauri::TitleBarStyle::Overlay)
                .hidden_title(true);

            let window = builder.build()?;
            window.show()?;
            window.set_focus()?;
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            git_version
        ])
        .run(tauri::generate_context!())
        .expect("error while running Gits");
}

