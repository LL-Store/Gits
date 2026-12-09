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
struct ChangeEntry {
    path: String,
    orig_path: Option<String>,
    status: String,
    stage: String,
    staged: bool,
    unstaged: bool,
    untracked: bool,
    ignored: bool,
    conflict: bool,
}

#[derive(Serialize, Default, Clone)]
#[serde(rename_all = "camelCase")]
struct GitStatus {
    is_repo: bool,
    root: Option<String>,
    branch: String,
    has_upstream: bool,
    compare_ref: Option<String>,
    ahead: i64,
    behind: i64,
    entries: Vec<ChangeEntry>,
    error: Option<String>,
}

#[derive(Serialize, Default, Clone)]
#[serde(rename_all = "camelCase")]
struct GitIdentity {
    name: String,
    email: String,
    configured: bool,
}

#[derive(Serialize, Default, Clone)]
#[serde(rename_all = "camelCase")]
struct SyncState {
    has_upstream: bool,
    upstream: String,
    ahead: i64,
    behind: i64,
    fast_forward: bool,
    operation: String,
    conflicts: Vec<String>,
}

fn git_dir_of(root: &Path) -> Option<PathBuf> {
    let out = git_in(root, &["rev-parse", "--git-dir"]);
    if !out.ok {
        return None;
    }
    let raw = out.stdout.trim();
    if raw.is_empty() {
        return None;
    }
    let path = PathBuf::from(raw);
    Some(if path.is_absolute() { path } else { root.join(path) })
}

fn git_operation(root: &Path) -> String {
    let Some(git_dir) = git_dir_of(root) else {
        return "none".into();
    };
    if git_dir.join("MERGE_HEAD").exists() {
        return "merge".into();
    }
    if git_dir.join("rebase-merge").exists() || git_dir.join("rebase-apply").exists() {
        return "rebase".into();
    }
    if git_dir.join("CHERRY_PICK_HEAD").exists() {
        return "cherry-pick".into();
    }
    if git_dir.join("REVERT_HEAD").exists() {
        return "revert".into();
    }
    "none".into()
}

fn git_conflict_paths(root: &Path) -> Vec<String> {
    let out = git_in(root, &["diff", "--name-only", "--diff-filter=U"]);
    if !out.ok {
        return Vec::new();
    }
    out.stdout
        .lines()
        .map(str::trim)
        .filter(|line| !line.is_empty())
        .map(str::to_string)
        .collect()
}

#[tauri::command]
fn git_sync_state(root: String) -> SyncState {
    let path = Path::new(&root);
    if !path.is_dir() {
        return SyncState::default();
    }
    let branch = git_in(path, &["rev-parse", "--abbrev-ref", "HEAD"]);
    if !branch.ok || branch.stdout.trim().is_empty() || branch.stdout.trim() == "HEAD" {
        return SyncState {
            operation: git_operation(path),
            conflicts: git_conflict_paths(path),
            ..SyncState::default()
        };
    }
    let upstream = git_in(
        path,
        &["rev-parse", "--abbrev-ref", "--symbolic-full-name", "@{u}"],
    );
    let mut state = SyncState {
        operation: git_operation(path),
        conflicts: git_conflict_paths(path),
        ..SyncState::default()
    };
    if !upstream.ok || upstream.stdout.trim().is_empty() {
        return state;
    }
    state.has_upstream = true;
    state.upstream = upstream.stdout.trim().to_string();
    let counts = git_in(
        path,
        &["rev-list", "--left-right", "--count", "HEAD...@{u}"],
    );
    if counts.ok {
        let mut parts = counts.stdout.split_whitespace();
        let ahead = parts.next().and_then(|value| value.parse::<i64>().ok()).unwrap_or(0);
        let behind = parts.next().and_then(|value| value.parse::<i64>().ok()).unwrap_or(0);
        state.ahead = ahead;
        state.behind = behind;
        state.fast_forward = ahead == 0 && behind > 0;
    }
    state
}

fn status_letter(x: char, y: char) -> String {
    if x == 'R' || y == 'R' {
        return "R".into();
    }
    if x == 'D' || y == 'D' {
        return "D".into();
    }
    if x == 'A' || y == 'A' {
        return "A".into();
    }
    "M".into()
}

fn make_entry(
    path: String,
    orig_path: Option<String>,
    x: char,
    y: char,
    untracked: bool,
    ignored: bool,
    conflict: bool,
) -> ChangeEntry {
    let staged = !untracked && !ignored && x != '.';
    let unstaged = !ignored && (untracked || y != '.');
    let stage = if untracked || ignored {
        "none"
    } else if staged && unstaged {
        "both"
    } else if staged {
        "staged"
    } else {
        "unstaged"
    };

    ChangeEntry {
        path,
        orig_path,
        status: if untracked {
            "U".into()
        } else if ignored {
            "!".into()
        } else if conflict {
            "C".into()
        } else {
            status_letter(x, y)
        },
        stage: stage.into(),
        staged,
        unstaged,
        untracked,
        ignored,
        conflict,
    }
}

#[tauri::command]
fn git_fetch(root: String) -> CommandResult {
    let path = Path::new(&root);
    if !path.is_dir() {
        return CommandResult { ok: false, code: -1, stdout: String::new(), stderr: "仓库目录不存在".into() };
    }
    git_in(path, &["fetch", "--all", "--prune"])
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct TagEntry {
    name: String,
    sha: String,
    subject: String,
    date: String,
}

#[tauri::command]
fn git_tags(root: String) -> Vec<TagEntry> {
    let out = git_in(
        &PathBuf::from(root),
        &[
            "for-each-ref",
            "--format=%(refname:short)%00%(objectname)%00%(subject)%00%(creatordate:short)",
            "refs/tags",
        ],
    );
    if !out.ok {
        return Vec::new();
    }
    out.stdout
        .lines()
        .filter_map(|line| {
            let fields: Vec<&str> = line.split('\0').collect();
            if fields.len() < 4 {
                return None;
            }
            Some(TagEntry {
                name: fields[0].to_string(),
                sha: fields[1].to_string(),
                subject: fields[2].to_string(),
                date: fields[3].to_string(),
            })
        })
        .collect()
}

#[tauri::command]
fn git_pull(
    root: String,
    strategy: Option<String>,
    remote: Option<String>,
    branch: Option<String>,
    set_upstream: Option<bool>,
) -> CommandResult {
    let path = Path::new(&root);
    if !path.is_dir() {
        return CommandResult { ok: false, code: -1, stdout: String::new(), stderr: "仓库目录不存在".into() };
    }
    let strategy = strategy.unwrap_or_else(|| "ff-only".into());
    if !matches!(strategy.as_str(), "ff-only" | "rebase" | "merge") {
        return CommandResult { ok: false, code: -1, stdout: String::new(), stderr: "未知的拉取策略".into() };
    }
    let remote = remote.unwrap_or_default();
    let branch = branch.unwrap_or_default();
    if (!remote.trim().is_empty() && branch.trim().is_empty())
        || (remote.trim().is_empty() && !branch.trim().is_empty())
    {
        return CommandResult { ok: false, code: -1, stdout: String::new(), stderr: "远程名和分支名必须同时提供".into() };
    }
    if remote.trim().starts_with('-') || branch.trim().starts_with('-') {
        return CommandResult { ok: false, code: -1, stdout: String::new(), stderr: "远程名和分支名不能以 - 开头".into() };
    }

    let mut args = vec!["pull".to_string()];
    match strategy.as_str() {
        "rebase" => args.push("--rebase".into()),
        "merge" => args.push("--no-rebase".into()),
        _ => args.push("--ff-only".into()),
    }
    if !remote.trim().is_empty() {
        args.push(remote.trim().to_string());
        args.push(branch.trim().to_string());
    }
    let result = git_in(path, &args);
    if result.ok && set_upstream.unwrap_or(false) && !remote.trim().is_empty() {
        let tracking_ref = format!("--set-upstream-to={}/{}", remote.trim(), branch.trim());
        let tracking = git_in(path, &["branch", tracking_ref.as_str()]);
        if !tracking.ok {
            return CommandResult {
                ok: true,
                code: result.code,
                stdout: format!("{}\n已拉取，但设置上游失败：{}", result.stdout.trim(), tracking.stderr.trim()),
                stderr: String::new(),
            };
        }
    }
    result
}

#[derive(Serialize, Default, Clone)]
#[serde(rename_all = "camelCase")]
struct StashEntry {
    index: usize,
    selector: String,
    message: String,
    branch: String,
    date: String,
}

#[derive(Serialize, Default, Clone)]
#[serde(rename_all = "camelCase")]
struct ConflictSides {
    ours: String,
    base: String,
    theirs: String,
    working: String,
    binary: bool,
    too_large: bool,
    error: Option<String>,
}

fn invalid_repo_path(path: &str) -> bool {
    path.is_empty()
        || path.starts_with('/')
        || path.starts_with(".git/")
        || path == ".git"
        || path.split('/').any(|part| part == "..")
}

fn truncate_text(value: &str) -> (String, bool) {
    const LIMIT: usize = 300_000;
    if value.len() <= LIMIT {
        return (value.to_string(), false);
    }
    let mut cut = LIMIT;
    while cut > 0 && !value.is_char_boundary(cut) {
        cut -= 1;
    }
    (value[..cut].to_string(), true)
}

#[tauri::command]
fn git_stash_list(root: String) -> Vec<StashEntry> {
    let path = Path::new(&root);
    if !path.is_dir() {
        return Vec::new();
    }
    let out = git_in(path, &["stash", "list", "--format=%gd%x09%gs%x09%ci"]);
    if !out.ok {
        return Vec::new();
    }
    out.stdout
        .lines()
        .filter_map(|line| {
            let mut fields = line.split('\t');
            let selector = fields.next()?.trim().to_string();
            let message = fields.next().unwrap_or("").trim().to_string();
            let date = fields.next().unwrap_or("").trim().to_string();
            let index = selector
                .trim_start_matches("stash@{")
                .trim_end_matches('}')
                .parse::<usize>()
                .ok()?;
            let branch = message
                .strip_prefix("WIP on ")
                .or_else(|| message.strip_prefix("On "))
                .and_then(|rest| rest.split(':').next())
                .unwrap_or("")
                .to_string();
            Some(StashEntry { index, selector, message, branch, date })
        })
        .collect()
}

#[tauri::command]
fn git_stash_save(root: String, message: String) -> CommandResult {
    let path = Path::new(&root);
    if !path.is_dir() {
        return CommandResult { ok: false, code: -1, stdout: String::new(), stderr: "仓库目录不存在".into() };
    }
    let message = message.trim();
    let message = if message.is_empty() { "WIP" } else { message };
    git_in(path, &["stash", "push", "--include-untracked", "-m", message])
}

#[tauri::command]
fn git_stash_apply(root: String, index: usize) -> CommandResult {
    let path = Path::new(&root);
    if !path.is_dir() {
        return CommandResult { ok: false, code: -1, stdout: String::new(), stderr: "仓库目录不存在".into() };
    }
    let selector = format!("stash@{{{}}}", index);
    git_in(path, &["stash", "apply", selector.as_str()])
}

#[tauri::command]
fn git_stash_pop(root: String, index: usize) -> CommandResult {
    let path = Path::new(&root);
    if !path.is_dir() {
        return CommandResult { ok: false, code: -1, stdout: String::new(), stderr: "仓库目录不存在".into() };
    }
    let selector = format!("stash@{{{}}}", index);
    git_in(path, &["stash", "pop", selector.as_str()])
}

#[tauri::command]
fn git_stash_drop(root: String, index: usize) -> CommandResult {
    let path = Path::new(&root);
    if !path.is_dir() {
        return CommandResult { ok: false, code: -1, stdout: String::new(), stderr: "仓库目录不存在".into() };
    }
    let selector = format!("stash@{{{}}}", index);
    git_in(path, &["stash", "drop", selector.as_str()])
}

#[tauri::command]
fn git_conflict_sides(root: String, path: String) -> ConflictSides {
    let root_path = PathBuf::from(&root);
    let path = path.trim();
    if invalid_repo_path(path) {
        return ConflictSides { error: Some("冲突文件路径不合法".into()), ..ConflictSides::default() };
    }
    let show_stage = |stage: u8| {
        let rev = format!(":{}:{}", stage, path);
        let out = git_in(&root_path, &["show", rev.as_str()]);
        (out.stdout, out.ok)
    };
    let (mut ours, ours_ok) = show_stage(2);
    let (mut base, base_ok) = show_stage(1);
    let (mut theirs, theirs_ok) = show_stage(3);
    if !ours_ok && !theirs_ok && !base_ok {
        return ConflictSides { error: Some("这个文件没有可读取的冲突阶段".into()), ..ConflictSides::default() };
    }
    if !ours_ok { ours = "（这个版本没有此文件）".into(); }
    if !base_ok { base = "（没有共同祖先版本）".into(); }
    if !theirs_ok { theirs = "（这个版本没有此文件）".into(); }
    let (working, binary, read_error) = match fs::read(root_path.join(path)) {
        Ok(bytes) => {
            let binary = bytes.iter().take(8192).any(|byte| *byte == 0);
            (String::from_utf8_lossy(&bytes).to_string(), binary, None)
        }
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => {
            ("（这个文件在工作区已被删除）".to_string(), false, None)
        }
        Err(error) => (String::new(), false, Some(error.to_string())),
    };
    let (ours, ours_cut) = truncate_text(&ours);
    let (base, base_cut) = truncate_text(&base);
    let (theirs, theirs_cut) = truncate_text(&theirs);
    let (working, working_cut) = truncate_text(&working);
    ConflictSides {
        ours,
        base,
        theirs,
        working,
        binary,
        too_large: ours_cut || base_cut || theirs_cut || working_cut,
        error: read_error,
    }
}

#[tauri::command]
fn git_resolve_conflict(root: String, path: String, side: String) -> CommandResult {
    let root_path = PathBuf::from(&root);
    let path = path.trim();
    if invalid_repo_path(path) {
        return CommandResult {
            ok: false,
            code: 1,
            stdout: String::new(),
            stderr: "冲突文件路径不合法".into(),
        };
    }
    let side = side.trim();
    if side != "ours" && side != "theirs" {
        return CommandResult {
            ok: false,
            code: 1,
            stdout: String::new(),
            stderr: "只能选择当前版本或对方版本".into(),
        };
    }
    let side_arg = format!("--{}", side);
    let checkout = git_in(&root_path, &["checkout", side_arg.as_str(), "--", path]);
    if !checkout.ok {
        return checkout;
    }
    git_in(&root_path, &["add", "--", path])
}

#[tauri::command]
fn git_operation_continue(root: String) -> CommandResult {
    let root_path = PathBuf::from(&root);
    let state = git_sync_state(root.clone());
    if !state.conflicts.is_empty() {
        return CommandResult {
            ok: false,
            code: 1,
            stdout: String::new(),
            stderr: format!("还有 {} 个文件未解决冲突", state.conflicts.len()),
        };
    }
    match state.operation.as_str() {
        "merge" => git_in(&root_path, &["commit", "--no-edit"]),
        "rebase" => git_in(&root_path, &["-c", "core.editor=true", "rebase", "--continue"]),
        "cherry-pick" => git_in(&root_path, &["-c", "core.editor=true", "cherry-pick", "--continue"]),
        "revert" => git_in(&root_path, &["-c", "core.editor=true", "revert", "--continue"]),
        _ => CommandResult {
            ok: false,
            code: 1,
            stdout: String::new(),
            stderr: "当前没有正在进行的合并或变基".into(),
        },
    }
}

#[tauri::command]
fn git_operation_abort(root: String) -> CommandResult {
    let root_path = PathBuf::from(&root);
    let state = git_sync_state(root.clone());
    let op = match state.operation.as_str() {
        "merge" => "merge",
        "rebase" => "rebase",
        "cherry-pick" => "cherry-pick",
        "revert" => "revert",
        _ => {
            return CommandResult {
                ok: false,
                code: 1,
                stdout: String::new(),
                stderr: "当前没有正在进行的合并或变基".into(),
            }
        }
    };
    git_in(&root_path, &[op, "--abort"])
}

#[tauri::command]
fn open_terminal(root: String) -> CommandResult {
    let path = PathBuf::from(&root);
    if !path.is_dir() {
        return CommandResult {
            ok: false,
            code: -1,
            stdout: String::new(),
            stderr: "仓库目录不存在".into(),
        };
    }
    let target = fs::canonicalize(&path).unwrap_or(path);

    #[cfg(target_os = "macos")]
    {
        return run_command(
            "open",
            &[
                "-a".into(),
                "Terminal".into(),
                target.to_string_lossy().to_string(),
            ],
        );
    }

    #[cfg(target_os = "windows")]
    {
        let mut cmd = Command::new("cmd");
        cmd.current_dir(&target).args(["/C", "start", "cmd.exe"]);
        return match cmd.output() {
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
        };
    }

    #[cfg(target_os = "linux")]
    {
        let mut candidates: Vec<(String, String)> = Vec::new();
        if let Ok(term) = std::env::var("TERMINAL") {
            if !term.trim().is_empty() {
                candidates.push((term, "--working-directory".into()));
            }
        }
        candidates.push(("x-terminal-emulator".into(), String::new()));
        candidates.push(("gnome-terminal".into(), "--working-directory".into()));
        candidates.push(("konsole".into(), "--workdir".into()));
        candidates.push(("xfce4-terminal".into(), format!("--working-directory={}", target.to_string_lossy())));
        candidates.push(("alacritty".into(), "--working-directory".into()));
        candidates.push(("kitty".into(), format!("--directory={}", target.to_string_lossy())));
        candidates.push(("xterm".into(), String::new()));

        let mut last_error = String::new();
        for (program, flag) in candidates {
            let mut cmd = Command::new(&program);
            cmd.current_dir(&target);
            if !flag.is_empty() {
                if flag.starts_with("--working-directory=") || flag.starts_with("--directory=") {
                    cmd.arg(&flag);
                } else {
                    cmd.arg(&flag).arg(&target);
                }
            }
            match cmd.output() {
                Ok(out) if out.status.success() => {
                    return CommandResult {
                        ok: true,
                        code: 0,
                        stdout: String::new(),
                        stderr: String::new(),
                    };
                }
                Ok(out) => {
                    last_error = String::from_utf8_lossy(&out.stderr).to_string();
                }
                Err(err) => {
                    last_error = err.to_string();
                }
            }
        }
        return CommandResult {
            ok: false,
            code: -1,
            stdout: String::new(),
            stderr: if last_error.is_empty() {
                "没有找到可用终端；安装 gnome-terminal、konsole、xterm 或设置 $TERMINAL".into()
            } else {
                last_error
            },
        };
    }
}

#[tauri::command]
fn git_push(root: String) -> CommandResult {
    let path = Path::new(&root);
    if !path.is_dir() {
        return CommandResult { ok: false, code: -1, stdout: String::new(), stderr: "仓库目录不存在".into() };
    }
    let branch = git_in(path, &["rev-parse", "--abbrev-ref", "HEAD"]);
    if !branch.ok || branch.stdout.trim().is_empty() || branch.stdout.trim() == "HEAD" {
        return CommandResult { ok: false, code: branch.code, stdout: branch.stdout, stderr: "当前是分离 HEAD，无法推送；先检出分支".into() };
    }
    let upstream = git_in(path, &["rev-parse", "--abbrev-ref", "--symbolic-full-name", "@{u}"]);
    if upstream.ok && !upstream.stdout.trim().is_empty() {
        return git_in(path, &["push"]);
    }
    let remotes = git_in(path, &["remote"]);
    let names: Vec<&str> = remotes.stdout.lines().map(str::trim).filter(|name| !name.is_empty()).collect();
    let remote = if names.contains(&"origin") {
        "origin"
    } else if names.len() == 1 {
        names[0]
    } else if names.is_empty() {
        return CommandResult {
            ok: false,
            code: 1,
            stdout: String::new(),
            stderr: "当前分支没有上游，仓库也没有配置远程".into(),
        };
    } else {
        return CommandResult {
            ok: false,
            code: 1,
            stdout: String::new(),
            stderr: "当前分支没有上游，且存在多个远程；请先在分支视图推送并设置上游".into(),
        };
    };
    git_in(path, &["push", "-u", remote, branch.stdout.trim()])
}

#[tauri::command]
fn git_push_force_with_lease(root: String) -> CommandResult {
    let path = Path::new(&root);
    if !path.is_dir() {
        return CommandResult { ok: false, code: -1, stdout: String::new(), stderr: "仓库目录不存在".into() };
    }
    let upstream = git_in(path, &["rev-parse", "--abbrev-ref", "--symbolic-full-name", "@{u}"]);
    if !upstream.ok || upstream.stdout.trim().is_empty() {
        return CommandResult {
            ok: false,
            code: 1,
            stdout: String::new(),
            stderr: "强制推送要求当前分支已有上游；先推送一次并设置上游".into(),
        };
    }
    git_in(path, &["push", "--force-with-lease"])
}

#[tauri::command]
fn git_checkout_tag(root: String, name: String) -> CommandResult {
    let path = Path::new(&root);
    if !path.is_dir() {
        return CommandResult { ok: false, code: -1, stdout: String::new(), stderr: "仓库目录不存在".into() };
    }
    git_in(path, &["-c", "advice.detachedHead=false", "switch", "--detach", name.as_str()])
}

#[tauri::command]
fn git_rebase(root: String, upstream: String) -> CommandResult {
    let path = Path::new(&root);
    if !path.is_dir() {
        return CommandResult { ok: false, code: -1, stdout: String::new(), stderr: "仓库目录不存在".into() };
    }
    if upstream.trim().is_empty() {
        return CommandResult { ok: false, code: -1, stdout: String::new(), stderr: "变基目标不能为空".into() };
    }
    git_in(path, &["-c", "core.editor=true", "rebase", upstream.as_str()])
}

#[tauri::command]
fn git_tag_create(root: String, name: String, sha: String) -> CommandResult {
    let path = Path::new(&root);
    if !path.is_dir() {
        return CommandResult { ok: false, code: -1, stdout: String::new(), stderr: "仓库目录不存在".into() };
    }
    git_in(path, &["tag", name.as_str(), sha.as_str()])
}

#[tauri::command]
fn git_tag_delete(root: String, name: String) -> CommandResult {
    let path = Path::new(&root);
    if !path.is_dir() {
        return CommandResult { ok: false, code: -1, stdout: String::new(), stderr: "仓库目录不存在".into() };
    }
    git_in(path, &["tag", "-d", name.as_str()])
}

#[tauri::command]
fn git_stage(root: String, paths: Vec<String>) -> CommandResult {
    let path = Path::new(&root);
    if !path.is_dir() {
        return CommandResult { ok: false, code: -1, stdout: String::new(), stderr: "仓库目录不存在".into() };
    }
    let mut args = vec!["add".to_string(), "-A".to_string(), "--".to_string()];
    if paths.is_empty() {
        args.push(".".to_string());
    } else {
        args.extend(paths);
    }
    git_in(path, &args)
}

#[tauri::command]
fn git_unstage(root: String, paths: Vec<String>) -> CommandResult {
    let path = Path::new(&root);
    if !path.is_dir() {
        return CommandResult { ok: false, code: -1, stdout: String::new(), stderr: "仓库目录不存在".into() };
    }
    let has_head = git_in(path, &["rev-parse", "--verify", "HEAD"]).ok;
    let mut args = if has_head {
        vec!["reset".to_string(), "-q".to_string(), "HEAD".to_string(), "--".to_string()]
    } else {
        vec!["rm".to_string(), "--cached".to_string(), "-r".to_string(), "-q".to_string(), "--".to_string()]
    };
    if paths.is_empty() {
        args.push(".".to_string());
    } else {
        args.extend(paths);
    }
    git_in(path, &args)
}

#[tauri::command]
fn git_discard(root: String, paths: Vec<String>) -> CommandResult {
    let path = Path::new(&root);
    if !path.is_dir() {
        return CommandResult { ok: false, code: -1, stdout: String::new(), stderr: "仓库目录不存在".into() };
    }
    let mut args = vec!["restore".to_string(), "--worktree".to_string(), "--".to_string()];
    if paths.is_empty() {
        args.push(".".to_string());
    } else {
        args.extend(paths);
    }
    git_in(path, &args)
}

#[tauri::command]
fn git_commit(root: String, message: String, name: Option<String>, email: Option<String>) -> CommandResult {
    let path = Path::new(&root);
    if !path.is_dir() {
        return CommandResult { ok: false, code: -1, stdout: String::new(), stderr: "仓库目录不存在".into() };
    }
    if message.trim().is_empty() {
        return CommandResult { ok: false, code: -1, stdout: String::new(), stderr: "提交说明不能为空".into() };
    }
    let mut args: Vec<String> = vec![
        "-c".into(),
        "commit.gpgsign=false".into(),
    ];
    // 仅本次提交临时注入身份，不落盘到 git config。
    if let Some(name) = name.filter(|s| !s.trim().is_empty()) {
        args.push("-c".into());
        args.push(format!("user.name={}", name.trim()));
    }
    if let Some(email) = email.filter(|s| !s.trim().is_empty()) {
        args.push("-c".into());
        args.push(format!("user.email={}", email.trim()));
    }
    args.push("commit".into());
    args.push("--cleanup=strip".into());
    args.push("-m".into());
    args.push(message.clone());
    git_in(path, &args)
}

#[tauri::command]
fn git_identity(root: String) -> GitIdentity {
    let path = PathBuf::from(&root);
    let name_out = git_in(&path, &["config", "user.name"]);
    let email_out = git_in(&path, &["config", "user.email"]);
    let name = name_out.stdout.trim().to_string();
    let email = email_out.stdout.trim().to_string();
    let configured = !name.is_empty() && !email.is_empty();
    GitIdentity { name, email, configured }
}

#[tauri::command]
fn git_status(path: String) -> GitStatus {
    let work_dir = PathBuf::from(&path);
    let top = git_in(&work_dir, &["rev-parse", "--show-toplevel"]);
    if !top.ok {
        return GitStatus {
            is_repo: false,
            root: None,
            branch: String::new(),
            has_upstream: false,
            compare_ref: None,
            ahead: 0,
            behind: 0,
            entries: Vec::new(),
            error: None,
        };
    }

    let root = PathBuf::from(top.stdout.trim());
    let status = git_in(
        &root,
        &[
            "status",
            "--porcelain=v2",
            "--branch",
            "-z",
            "--untracked-files=all",
            "--ignored=matching",
        ],
    );

    if !status.ok {
        return GitStatus {
            is_repo: true,
            root: Some(root.to_string_lossy().to_string()),
            branch: String::new(),
            has_upstream: false,
            compare_ref: None,
            ahead: 0,
            behind: 0,
            entries: Vec::new(),
            error: Some(status.stderr),
        };
    }

    let raw = status.stdout;
    let mut branch = String::new();
    let mut has_upstream = false;
    let mut ahead = 0;
    let mut behind = 0;
    let mut entries = Vec::new();
    let mut records = raw.split('\0').peekable();

    while let Some(record) = records.next() {
        if record.is_empty() {
            continue;
        }

        if let Some(value) = record.strip_prefix("# branch.head ") {
            branch = value.to_string();
            continue;
        }
        if record.starts_with("# branch.upstream ") {
            // 配置了上游不代表本地有对应的远程引用（没抓取过时 refs/remotes 是空的），
            // 真正的比较基准只由下面的 branch.ab 决定。
            continue;
        }
        if let Some(value) = record.strip_prefix("# branch.ab ") {
            has_upstream = true;
            for part in value.split_whitespace() {
                if let Some(n) = part.strip_prefix('+') {
                    ahead = n.parse().unwrap_or(0);
                } else if let Some(n) = part.strip_prefix('-') {
                    behind = n.parse().unwrap_or(0);
                }
            }
            continue;
        }
        if record.starts_with('#') {
            continue;
        }

        let kind = record.as_bytes().first().copied().unwrap_or(b'?') as char;

        if kind == '1' || kind == '2' || kind == 'u' {
            let take = if kind == '1' {
                9
            } else if kind == '2' {
                10
            } else {
                11
            };
            let fields: Vec<&str> = record.splitn(take, ' ').collect();
            if fields.len() < take {
                continue;
            }
            let xy = fields[1].chars().collect::<Vec<_>>();
            let x = *xy.first().unwrap_or(&'.');
            let y = *xy.get(1).unwrap_or(&'.');
            let path = fields[take - 1].to_string();
            let mut orig_path = None;
            if kind == '2' {
                orig_path = records.next().map(|s| s.to_string());
            }
            let conflict = kind == 'u';
            entries.push(make_entry(
                path,
                orig_path,
                x,
                y,
                false,
                false,
                conflict,
            ));
            continue;
        }

        if kind == '?' {
            let path = record.get(2..).unwrap_or_default().to_string();
            entries.push(make_entry(path, None, '.', '.', true, false, false));
            continue;
        }

        if kind == '!' {
            let path = record.get(2..).unwrap_or_default().to_string();
            entries.push(make_entry(path, None, '.', '.', false, true, false));
        }
    }

    // 没有配置上游分支时，退一步拿 origin/<branch> 当比较基准：
    // 这样只要抓取过远程，状态栏就能显示领先/落后，而不是误导性的 0 / 0。
    let mut compare_ref: Option<String> = None;
    if !has_upstream && !branch.is_empty() && branch != "HEAD" {
        let candidate = format!("origin/{}", branch);
        let verify = git_in(
            &root,
            &[
                "rev-parse",
                "--verify",
                "--quiet",
                format!("refs/remotes/{}", candidate).as_str(),
            ],
        );
        if verify.ok && !verify.stdout.trim().is_empty() {
            let counts = git_in(
                &root,
                &["rev-list", "--left-right", "--count", format!("HEAD...{}", candidate).as_str()],
            );
            if counts.ok {
                let mut parts = counts.stdout.split_whitespace();
                ahead = parts.next().and_then(|value| value.parse::<i64>().ok()).unwrap_or(0);
                behind = parts.next().and_then(|value| value.parse::<i64>().ok()).unwrap_or(0);
            }
            compare_ref = Some(candidate);
        }
    }

    GitStatus {
        is_repo: true,
        root: Some(root.to_string_lossy().to_string()),
        branch,
        has_upstream,
        compare_ref,
        ahead,
        behind,
        entries,
        error: None,
    }
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct DirEntryData {
    name: String,
    path: String,
    is_dir: bool,
    is_symlink: bool,
}

fn safe_join(root: &Path, rel: &str) -> Result<PathBuf, String> {
    if rel.is_empty() {
        return Ok(root.to_path_buf());
    }
    if Path::new(rel).is_absolute() {
        return Err("拒绝绝对路径".into());
    }
    if rel.split('/').any(|part| part == "..") {
        return Err("拒绝越界路径".into());
    }
    if rel.split('/').any(|part| part == ".git") {
        return Err("拒绝操作 .git".into());
    }
    Ok(root.join(rel))
}

#[derive(Serialize, Default, Clone)]
#[serde(rename_all = "camelCase")]
struct PathKind {
    exists: bool,
    is_dir: bool,
}

#[tauri::command]
fn path_kind(path: String) -> PathKind {
    match fs::metadata(PathBuf::from(&path)) {
        Ok(meta) => PathKind { exists: true, is_dir: meta.is_dir() },
        Err(_) => PathKind { exists: false, is_dir: false },
    }
}

#[tauri::command]
fn list_dir(root: String, rel: String) -> Result<Vec<DirEntryData>, String> {
    let root_path = PathBuf::from(&root).canonicalize().map_err(|e| e.to_string())?;
    let full = safe_join(&root_path, &rel)?;
    let full = full.canonicalize().map_err(|e| e.to_string())?;
    if !full.starts_with(&root_path) {
        return Err("拒绝仓库外路径".into());
    }
    if !full.is_dir() {
        return Err("不是文件夹".into());
    }

    let mut entries = Vec::new();
    for item in fs::read_dir(&full).map_err(|e| e.to_string())? {
        let item = item.map_err(|e| e.to_string())?;
        let name = item.file_name().to_string_lossy().to_string();
        if name == ".git" {
            continue;
        }
        let file_type = item.file_type().map_err(|e| e.to_string())?;
        let path = if rel.is_empty() {
            name.clone()
        } else {
            format!("{rel}/{name}")
        };
        entries.push(DirEntryData {
            name,
            path,
            is_dir: file_type.is_dir(),
            is_symlink: file_type.is_symlink(),
        });
    }

    entries.sort_by(|a, b| {
        b.is_dir
            .cmp(&a.is_dir)
            .then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase()))
    });
    Ok(entries)
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct FileContent {
    path: String,
    name: String,
    content: String,
    binary: bool,
    too_large: bool,
    size: u64,
    mtime: u64,
    preview: Option<String>,
    mime: Option<String>,
}

#[derive(Serialize, Default, Clone)]
#[serde(rename_all = "camelCase")]
struct FileWriteResult {
    mtime: u64,
    conflict: bool,
}

fn file_mtime(full: &Path) -> Result<u64, String> {
    let modified = fs::metadata(full)
        .map_err(|e| e.to_string())?
        .modified()
        .map_err(|e| e.to_string())?;
    Ok(modified
        .duration_since(std::time::UNIX_EPOCH)
        .map_err(|e| e.to_string())?
        .as_millis() as u64)
}

fn safe_new_path(root: &Path, rel: &str) -> Result<PathBuf, String> {
    if rel.trim().is_empty() {
        return Err("名称不能为空".into());
    }
    let full = safe_join(root, rel)?;
    if full.exists() {
        return Err("同名文件或文件夹已存在".into());
    }
    let parent = full.parent().ok_or_else(|| "无效路径".to_string())?;
    let parent = parent.canonicalize().map_err(|e| e.to_string())?;
    if !parent.starts_with(root) {
        return Err("拒绝仓库外路径".into());
    }
    if !parent.is_dir() {
        return Err("上级路径不是文件夹".into());
    }
    Ok(full)
}

fn safe_existing_entry(root: &Path, rel: &str) -> Result<PathBuf, String> {
    if rel.trim().is_empty() {
        return Err("不能操作仓库根目录".into());
    }
    let full = safe_join(root, rel)?;
    let parent = full.parent().ok_or_else(|| "无效路径".to_string())?;
    let parent = parent.canonicalize().map_err(|e| e.to_string())?;
    if !parent.starts_with(root) {
        return Err("拒绝仓库外路径".into());
    }
    let entry = parent.join(full.file_name().ok_or_else(|| "无效路径".to_string())?);
    let meta = fs::symlink_metadata(&entry).map_err(|e| e.to_string())?;
    if meta.file_type().is_symlink() {
        return Err("符号链接暂不支持此操作".into());
    }
    Ok(entry)
}

fn safe_existing_path(root: &Path, rel: &str) -> Result<PathBuf, String> {
    if rel.trim().is_empty() {
        return Err("不能操作仓库根目录".into());
    }
    let full = safe_join(root, rel)?.canonicalize().map_err(|e| e.to_string())?;
    if !full.starts_with(root) || full == root {
        return Err("拒绝仓库外路径".into());
    }
    Ok(full)
}

#[tauri::command]
fn clipboard_read_text() -> String {
    #[cfg(target_os = "macos")]
    {
        if let Ok(out) = Command::new("pbpaste").output() {
            return String::from_utf8_lossy(&out.stdout).into_owned();
        }
        return String::new();
    }
    #[cfg(target_os = "windows")]
    {
        if let Ok(out) = Command::new("powershell")
            .args(["-NoProfile", "-Command", "Get-Clipboard -Raw"])
            .output()
        {
            return String::from_utf8_lossy(&out.stdout).trim_end_matches(['\r', '\n']).to_string();
        }
        return String::new();
    }
    #[cfg(all(unix, not(target_os = "macos")))]
    {
        for (cmd, args) in [("wl-paste", vec!["-n"]), ("xclip", vec!["-selection", "clipboard", "-o"])] {
            if let Ok(out) = Command::new(cmd).args(args).output() {
                if out.status.success() {
                    return String::from_utf8_lossy(&out.stdout).into_owned();
                }
            }
        }
        return String::new();
    }
}

#[tauri::command]
fn clipboard_write_text(text: String) -> Result<(), String> {
    #[cfg(target_os = "macos")]
    {
        use std::io::Write;
        let mut child = Command::new("pbcopy")
            .stdin(std::process::Stdio::piped())
            .spawn()
            .map_err(|e| e.to_string())?;
        if let Some(stdin) = child.stdin.as_mut() {
            stdin.write_all(text.as_bytes()).map_err(|e| e.to_string())?;
        }
        child.wait().map_err(|e| e.to_string())?;
        return Ok(());
    }
    #[cfg(target_os = "windows")]
    {
        use std::io::Write;
        let mut child = Command::new("powershell")
            .args(["-NoProfile", "-Command", "$input | Set-Clipboard"])
            .stdin(std::process::Stdio::piped())
            .spawn()
            .map_err(|e| e.to_string())?;
        if let Some(stdin) = child.stdin.as_mut() {
            stdin.write_all(text.as_bytes()).map_err(|e| e.to_string())?;
        }
        child.wait().map_err(|e| e.to_string())?;
        return Ok(());
    }
    #[cfg(all(unix, not(target_os = "macos")))]
    {
        use std::io::Write;
        for (cmd, args) in [("wl-copy", vec![]), ("xclip", vec!["-selection", "clipboard"])] {
            if let Ok(mut child) = Command::new(cmd).args(args).stdin(std::process::Stdio::piped()).spawn() {
                if let Some(stdin) = child.stdin.as_mut() {
                    if stdin.write_all(text.as_bytes()).is_err() {
                        continue;
                    }
                }
                if child.wait().map(|s| s.success()).unwrap_or(false) {
                    return Ok(());
                }
            }
        }
        return Err("没有可用的剪贴板工具".into());
    }
}

#[tauri::command]
fn fs_reveal_entry(root: String, rel: String) -> Result<(), String> {
    let root_path = PathBuf::from(&root).canonicalize().map_err(|e| e.to_string())?;
    let rel = if rel == "." { String::new() } else { rel };
    let full = if rel.trim().is_empty() {
        root_path.clone()
    } else {
        safe_existing_path(&root_path, &rel)?
    };

    #[cfg(target_os = "macos")]
    {
        let status = Command::new("open")
            .arg("-R")
            .arg(&full)
            .status()
            .map_err(|e| e.to_string())?;
        if status.success() {
            return Ok(());
        }
        return Err("Finder 未能定位这个文件".into());
    }

    #[cfg(target_os = "windows")]
    {
        let status = Command::new("explorer")
            .arg("/select,")
            .arg(&full)
            .status()
            .map_err(|e| e.to_string())?;
        if status.success() { return Ok(()); }
        return Err("资源管理器未能定位这个文件".into());
    }

    #[cfg(all(unix, not(target_os = "macos")))]
    {
        let parent = full.parent().unwrap_or(&root_path);
        let status = Command::new("xdg-open")
            .arg(parent)
            .status()
            .map_err(|e| e.to_string())?;
        if status.success() { return Ok(()); }
        return Err("文件管理器未能打开这个目录".into());
    }
}

#[tauri::command]
fn open_url(url: String) -> Result<(), String> {
    let url = url.trim().to_string();
    if !(url.starts_with("http://") || url.starts_with("https://")) {
        return Err("仅支持打开 http/https 链接".into());
    }

    #[cfg(target_os = "macos")]
    {
        let status = Command::new("open")
            .arg(&url)
            .status()
            .map_err(|e| e.to_string())?;
        return if status.success() { Ok(()) } else { Err("未能在默认浏览器中打开".into()) };
    }

    #[cfg(target_os = "windows")]
    {
        let status = Command::new("cmd")
            .args(["/c", "start", "", &url])
            .status()
            .map_err(|e| e.to_string())?;
        return if status.success() { Ok(()) } else { Err("未能在默认浏览器中打开".into()) };
    }

    #[cfg(all(unix, not(target_os = "macos")))]
    {
        let status = Command::new("xdg-open")
            .arg(&url)
            .status()
            .map_err(|e| e.to_string())?;
        return if status.success() { Ok(()) } else { Err("未能在默认浏览器中打开".into()) };
    }
}

fn existing_full_path(root: &str, rel: &str) -> Result<PathBuf, String> {
    let root_path = PathBuf::from(root).canonicalize().map_err(|e| e.to_string())?;
    safe_existing_path(&root_path, rel)
}

#[tauri::command]
fn open_in_default(root: String, rel: String) -> Result<(), String> {
    let full = existing_full_path(&root, &rel)?;

    #[cfg(target_os = "macos")]
    {
        let status = Command::new("open").arg(&full).status().map_err(|e| e.to_string())?;
        return if status.success() { Ok(()) } else { Err("未能在默认浏览器中打开".into()) };
    }
    #[cfg(target_os = "windows")]
    {
        let status = Command::new("cmd").args(["/c", "start", "", &full]).status().map_err(|e| e.to_string())?;
        return if status.success() { Ok(()) } else { Err("未能在默认浏览器中打开".into()) };
    }
    #[cfg(all(unix, not(target_os = "macos")))]
    {
        let status = Command::new("xdg-open").arg(&full).status().map_err(|e| e.to_string())?;
        return if status.success() { Ok(()) } else { Err("未能在默认浏览器中打开".into()) };
    }
}

#[cfg(target_os = "macos")]
fn cross_browser_candidates() -> Vec<PathBuf> {
    let home = std::env::var("HOME").map(PathBuf::from).unwrap_or_default();
    vec![
        PathBuf::from("/Applications/Google Chrome.app"),
        PathBuf::from("/Applications/Microsoft Edge.app"),
        PathBuf::from("/Applications/Chromium.app"),
        home.join("Applications/Google Chrome.app"),
    ]
}

#[cfg(target_os = "windows")]
fn cross_browser_candidates() -> Vec<PathBuf> {
    let pf = std::env::var("ProgramFiles").unwrap_or_default();
    let pfx = std::env::var("ProgramFiles(x86)").unwrap_or_default();
    vec![
        PathBuf::from(&pf).join("Google/Chrome/Application/chrome.exe"),
        PathBuf::from(&pfx).join("Google/Chrome/Application/chrome.exe"),
        PathBuf::from(&pfx).join("Microsoft/Edge/Application/msedge.exe"),
        PathBuf::from(&pf).join("Microsoft/Edge/Application/msedge.exe"),
        PathBuf::from(&pf).join("Chromium/Application/chrome.exe"),
    ]
}

#[cfg(all(unix, not(target_os = "macos")))]
fn cross_browser_candidates() -> Vec<PathBuf> {
    ["google-chrome", "microsoft-edge", "chromium", "chromium-browser"]
        .into_iter()
        .map(PathBuf::from)
        .collect()
}

fn detect_cross_browser() -> Option<PathBuf> {
    for candidate in cross_browser_candidates() {
        #[cfg(all(unix, not(target_os = "macos")))]
        {
            if Command::new(&candidate).arg("--version").output().is_ok() {
                return Some(candidate);
            }
        }
        #[cfg(not(all(unix, not(target_os = "macos"))))]
        {
            if candidate.exists() {
                return Some(candidate);
            }
        }
    }
    None
}

fn file_url(path: &Path) -> Result<String, String> {
    tauri::Url::from_file_path(path)
        .map(|url| url.to_string())
        .map_err(|_| format!("无法把本地路径转为 file:// 地址：{}", path.display()))
}

fn launch_cross_browser(target: Option<&Path>) -> Result<(), String> {
    let browser = detect_cross_browser().ok_or("未找到可用的 Chrome / Edge / Chromium")?;
    let profile = std::env::temp_dir().join("gits-cross-browser-profile");
    fs::create_dir_all(&profile).map_err(|e| e.to_string())?;

    let mut flags: Vec<String> = vec![
        "--disable-web-security".into(),
        "--allow-file-access-from-files".into(),
        format!("--user-data-dir={}", profile.display()),
        "--no-first-run".into(),
        "--no-default-browser-check".into(),
        "--new-window".into(),
    ];
    if let Some(path) = target {
        flags.push(file_url(path)?);
    }

    #[cfg(target_os = "macos")]
    {
        // 直接 exec .app 内二进制缺少 bundle 激活上下文，进程会立即退出；
        // 必须经 LaunchServices（open -n -a）拉起独立实例。
        let mut open = Command::new("open");
        open.arg("-n").arg("-a").arg(&browser).arg("--args").args(&flags);
        let status = open.status().map_err(|e| format!("未能启动跨域浏览器：{e}"))?;
        if !status.success() {
            return Err("未能启动跨域浏览器".into());
        }
        return Ok(());
    }
    #[cfg(not(target_os = "macos"))]
    {
        let mut cmd = Command::new(browser);
        cmd.args(&flags);
        #[cfg(target_os = "windows")]
        {
            cmd.creation_flags(0x0800_0000); // CREATE_NO_WINDOW，不弹控制台黑框
        }
        cmd.spawn().map_err(|e| format!("未能启动跨域浏览器：{e}"))?;
        Ok(())
    }
}

#[tauri::command]
fn open_in_cross_browser(root: String, rel: String) -> Result<(), String> {
    let full = existing_full_path(&root, &rel)?;
    launch_cross_browser(Some(&full))
}

#[tauri::command]
fn open_cross_browser_blank() -> Result<(), String> {
    launch_cross_browser(None)
}

#[tauri::command]
fn fs_create_file(root: String, rel: String) -> Result<(), String> {
    let root_path = PathBuf::from(&root).canonicalize().map_err(|e| e.to_string())?;
    let full = safe_new_path(&root_path, &rel)?;
    OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(full)
        .map(|_| ())
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn fs_create_dir(root: String, rel: String) -> Result<(), String> {
    let root_path = PathBuf::from(&root).canonicalize().map_err(|e| e.to_string())?;
    let full = safe_new_path(&root_path, &rel)?;
    fs::create_dir(full).map_err(|e| e.to_string())
}

#[tauri::command]
fn fs_rename_entry(root: String, from: String, to: String) -> Result<(), String> {
    let root_path = PathBuf::from(&root).canonicalize().map_err(|e| e.to_string())?;
    let source = safe_existing_entry(&root_path, &from)?;
    if safe_join(&root_path, &to)? == source {
        return Ok(());
    }
    let target = safe_new_path(&root_path, &to)?;
    if target.starts_with(&source) {
        return Err("不能把文件夹移动到自身内部".into());
    }
    fs::rename(source, target).map_err(|e| e.to_string())
}

#[tauri::command]
fn fs_delete_entry(root: String, rel: String) -> Result<(), String> {
    let root_path = PathBuf::from(&root).canonicalize().map_err(|e| e.to_string())?;
    let full = safe_existing_entry(&root_path, &rel)?;
    trash::delete(full).map_err(|e| e.to_string())
}


// ===== 工作区文件监听 =====
// 外部（Finder、编辑器、终端、脚本）对项目目录的增删改，通过 notify 递归监听转发给前端，
// 前端收到后自动重载文件树与 Git 状态，不需要用户手动刷新。

#[derive(Default)]
struct FsWatchState(Mutex<Option<notify::RecommendedWatcher>>);

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct FsChangePayload {
    root: String,
    paths: Vec<String>,
}

/// `.git` 目录里真正会影响界面的是 HEAD / index / refs 等，对象库与日志的写入全是噪声。
fn fs_event_noise(rel: &str) -> bool {
    let tail = if let Some((_, tail)) = rel.split_once(".git/") {
        tail
    } else if let Some(tail) = rel.strip_prefix(".git/") {
        tail
    } else {
        return rel == ".git";
    };
    tail.starts_with("objects/")
        || tail.starts_with("logs/")
        || tail.starts_with("lfs/")
        || tail.starts_with("hooks/")
        || tail.ends_with(".lock")
}

fn fs_event_collect(event: notify::Result<notify::Event>, base: &Path, out: &mut Vec<String>) {
    let Ok(event) = event else { return };
    if matches!(event.kind, notify::EventKind::Access(_)) {
        return;
    }
    for path in event.paths {
        let Ok(rel) = path.strip_prefix(base) else { continue };
        let rel = rel.to_string_lossy().replace('\\', "/");
        if rel.is_empty() || fs_event_noise(&rel) {
            continue;
        }
        if !out.iter().any(|item| item == &rel) {
            out.push(rel);
        }
    }
}

#[tauri::command]
fn watch_workspace(app: tauri::AppHandle, state: State<'_, FsWatchState>, root: String) -> Result<(), String> {
    let base = PathBuf::from(&root).canonicalize().map_err(|e| e.to_string())?;
    let (tx, rx) = std::sync::mpsc::channel::<notify::Result<notify::Event>>();
    let mut watcher = notify::recommended_watcher(move |res: notify::Result<notify::Event>| {
        let _ = tx.send(res);
    })
    .map_err(|e| e.to_string())?;
    watcher
        .watch(&base, notify::RecursiveMode::Recursive)
        .map_err(|e| e.to_string())?;

    // 只保留最新一个工作区的监听；旧 watcher 被替换即自动停止。
    *state.0.lock().unwrap() = Some(watcher);

    std::thread::spawn(move || {
        let root_text = base.to_string_lossy().to_string();
        loop {
            let first = match rx.recv() {
                Ok(event) => event,
                Err(_) => break,
            };
            let mut paths = Vec::new();
            fs_event_collect(first, &base, &mut paths);

            // 400ms 合并窗口：复制目录、git checkout 这类操作一次会产生成百上千个事件。
            let deadline = std::time::Instant::now() + std::time::Duration::from_millis(400);
            loop {
                let now = std::time::Instant::now();
                if now >= deadline {
                    break;
                }
                match rx.recv_timeout(deadline - now) {
                    Ok(event) => fs_event_collect(event, &base, &mut paths),
                    Err(_) => break,
                }
            }

            if paths.is_empty() {
                continue;
            }
            if paths.len() > 200 {
                paths.truncate(200);
            }
            let _ = app.emit(
                "gits://fs-changed",
                FsChangePayload {
                    root: root_text.clone(),
                    paths,
                },
            );
        }
    });

    Ok(())
}

#[tauri::command]
fn fs_delete_entry_permanent(root: String, rel: String) -> Result<(), String> {
    let root_path = PathBuf::from(&root).canonicalize().map_err(|e| e.to_string())?;
    let full = safe_existing_entry(&root_path, &rel)?;
    if full.is_dir() {
        fs::remove_dir_all(full).map_err(|e| e.to_string())
    } else {
        fs::remove_file(full).map_err(|e| e.to_string())
    }
}

fn copy_recursive(source: &Path, target: &Path) -> Result<(), String> {
    let meta = fs::symlink_metadata(source).map_err(|e| e.to_string())?;
    if meta.file_type().is_symlink() {
        return Err("暂不复制符号链接".into());
    }
    if meta.is_dir() {
        fs::create_dir(target).map_err(|e| e.to_string())?;
        for entry in fs::read_dir(source).map_err(|e| e.to_string())? {
            let entry = entry.map_err(|e| e.to_string())?;
            copy_recursive(&entry.path(), &target.join(entry.file_name()))?;
        }
        Ok(())
    } else {
        fs::copy(source, target).map(|_| ()).map_err(|e| e.to_string())
    }
}

#[tauri::command]
fn fs_copy_entry(root: String, from: String, to: String) -> Result<(), String> {
    let root_path = PathBuf::from(&root).canonicalize().map_err(|e| e.to_string())?;
    let source = safe_existing_entry(&root_path, &from)?;
    let target = safe_new_path(&root_path, &to)?;
    if target.starts_with(&source) {
        return Err("不能把文件夹复制到自身内部".into());
    }
    if let Err(error) = copy_recursive(&source, &target) {
        if target.is_dir() {
            let _ = fs::remove_dir_all(&target);
        } else if target.exists() {
            let _ = fs::remove_file(&target);
        }
        return Err(error);
    }
    Ok(())
}

fn collect_files(dir: &Path, root: &Path, out: &mut Vec<String>, limit: usize) {
    if out.len() >= limit {
        return;
    }
    let Ok(entries) = fs::read_dir(dir) else { return; };
    for entry in entries.flatten() {
        let name = entry.file_name().to_string_lossy().to_string();
        if name == ".git" || name == "node_modules" || name == "target" || name == "dist" || name == ".DS_Store" {
            continue;
        }
        let path = entry.path();
        let Ok(file_type) = entry.file_type() else { continue; };
        if file_type.is_symlink() {
            continue;
        }
        if file_type.is_dir() {
            collect_files(&path, root, out, limit);
        } else if file_type.is_file() {
            if let Ok(rel) = path.strip_prefix(root) {
                out.push(rel.to_string_lossy().replace('\\', "/"));
            }
        }
        if out.len() >= limit {
            return;
        }
    }
}

#[derive(Serialize, Clone, Default)]
#[serde(rename_all = "camelCase")]
struct SearchHit {
    line: u32,
    column: u32,
    text: String,
}

#[derive(Serialize, Clone, Default)]
#[serde(rename_all = "camelCase")]
struct SearchFile {
    path: String,
    matches: Vec<SearchHit>,
}

#[derive(Serialize, Clone, Default)]
#[serde(rename_all = "camelCase")]
struct SearchResult {
    files: Vec<SearchFile>,
    total: usize,
    truncated: bool,
    error: Option<String>,
}

/// 极简 glob：支持 `*` `?` `**`，也允许写成多个模式用逗号分隔
fn glob_match(pattern: &str, text: &str) -> bool {
    let p: Vec<char> = pattern.chars().collect();
    let t: Vec<char> = text.chars().collect();
    let (mut pi, mut ti) = (0usize, 0usize);
    let (mut star, mut mark) = (usize::MAX, 0usize);
    while ti < t.len() {
        if pi < p.len() && (p[pi] == '?' || p[pi] == t[ti]) {
            pi += 1;
            ti += 1;
        } else if pi < p.len() && p[pi] == '*' {
            star = pi;
            mark = ti;
            pi += 1;
        } else if star != usize::MAX {
            pi = star + 1;
            mark += 1;
            ti = mark;
        } else {
            return false;
        }
    }
    while pi < p.len() && p[pi] == '*' {
        pi += 1;
    }
    pi == p.len()
}

fn glob_list_match(list: &str, path: &str) -> bool {
    let name = path.rsplit('/').next().unwrap_or(path);
    list.split(',')
        .map(|item| item.trim())
        .filter(|item| !item.is_empty())
        .any(|pattern| {
            let pattern = pattern.trim_start_matches("./");
            if pattern.contains('/') {
                glob_match(pattern, path) || glob_match(&format!("**/{}", pattern), path)
            } else {
                glob_match(pattern, name)
            }
        })
}

fn text_matches(
    line: &str,
    query: &str,
    case_sensitive: bool,
    whole_word: bool,
    regex: Option<&regex::Regex>,
) -> Option<(usize, usize)> {
    if let Some(re) = regex {
        let hit = re.find(line)?;
        return Some((byte_to_col(line, hit.start()), hit.as_str().chars().count()));
    }
    if case_sensitive {
        let start = line.find(query)?;
        if whole_word && !is_word_boundary(line, start, query.chars().count()) {
            return None;
        }
        return Some((line[..start].chars().count(), query.chars().count()));
    }
    let hay = line.to_lowercase();
    let needle = query.to_lowercase();
    let start = hay.find(&needle)?;
    if whole_word && !is_word_boundary(line, start, needle.chars().count()) {
        return None;
    }
    Some((line[..start].chars().count(), needle.chars().count()))
}

fn byte_to_col(line: &str, byte: usize) -> usize {
    line[..byte].chars().count()
}

fn is_word_boundary(line: &str, byte_start: usize, len: usize) -> bool {
    let chars: Vec<char> = line.chars().collect();
    let start = line[..byte_start].chars().count();
    let before_ok = start == 0 || !is_word_char(chars[start - 1]);
    let end = start + len;
    let after_ok = end >= chars.len() || !is_word_char(chars[end]);
    before_ok && after_ok
}

fn is_word_char(c: char) -> bool {
    c.is_alphanumeric() || c == '_'
}

#[tauri::command]
fn search_text(
    root: String,
    query: String,
    include: Option<String>,
    exclude: Option<String>,
    case_sensitive: Option<bool>,
    whole_word: Option<bool>,
    regex: Option<bool>,
    max_matches: Option<usize>,
) -> SearchResult {
    let root_path = Path::new(&root);
    if query.trim().is_empty() {
        return SearchResult::default();
    }
    if !root_path.is_dir() {
        return SearchResult {
            error: Some("工作区不存在".into()),
            ..Default::default()
        };
    }

    let case_sensitive = case_sensitive.unwrap_or(false);
    let whole_word = whole_word.unwrap_or(false);
    let limit = max_matches.unwrap_or(2000).clamp(1, 20000);

    let compiled = if regex.unwrap_or(false) {
        let pattern = if case_sensitive {
            query.clone()
        } else {
            format!("(?i){}", query)
        };
        match regex::Regex::new(&pattern) {
            Ok(item) => Some(item),
            Err(error) => {
                return SearchResult {
                    error: Some(format!("正则表达式有误：{}", error)),
                    ..Default::default()
                }
            }
        }
    } else {
        None
    };
    if whole_word && compiled.is_some() {
        // 正则模式下由用户自己在表达式里写 \b
    }

    let mut files: Vec<String> = Vec::new();
    collect_files(root_path, root_path, &mut files, 20000);

    let include_list = include.unwrap_or_default();
    let exclude_list = exclude.unwrap_or_default();

    let mut out: Vec<SearchFile> = Vec::new();
    let mut total = 0usize;
    let mut truncated = false;

    for rel in files {
        if !include_list.trim().is_empty() && !glob_list_match(&include_list, &rel) {
            continue;
        }
        if !exclude_list.trim().is_empty() && glob_list_match(&exclude_list, &rel) {
            continue;
        }
        let full = root_path.join(&rel);
        let Ok(meta) = fs::metadata(&full) else { continue; };
        if meta.len() > 2 * 1024 * 1024 {
            continue;
        }
        let Ok(bytes) = fs::read(&full) else { continue; };
        if bytes.iter().take(4096).any(|b| *b == 0) {
            continue;
        }
        let Ok(content) = String::from_utf8(bytes) else { continue; };

        let mut hits: Vec<SearchHit> = Vec::new();
        for (index, line) in content.lines().enumerate() {
            if let Some((column, _len)) = text_matches(line, &query, case_sensitive, whole_word, compiled.as_ref()) {
                hits.push(SearchHit {
                    line: (index + 1) as u32,
                    column: (column + 1) as u32,
                    text: line.chars().take(400).collect(),
                });
                total += 1;
                if total >= limit {
                    truncated = true;
                    break;
                }
            }
        }
        if !hits.is_empty() {
            out.push(SearchFile { path: rel, matches: hits });
        }
        if truncated {
            break;
        }
    }

    SearchResult {
        files: out,
        total,
        truncated,
        error: None,
    }
}

#[tauri::command]
fn list_files(root: String, limit: Option<usize>) -> Vec<String> {
    let root_path = Path::new(&root);
    if !root_path.is_dir() {
        return Vec::new();
    }
    let mut out = Vec::new();
    collect_files(root_path, root_path, &mut out, limit.unwrap_or(3000));
    out.sort();
    out
}

fn image_mime(name: &str) -> Option<&'static str> {
    let ext = Path::new(name).extension()?.to_string_lossy().to_lowercase();
    match ext.as_str() {
        "png" => Some("image/png"),
        "jpg" | "jpeg" => Some("image/jpeg"),
        "gif" => Some("image/gif"),
        "webp" => Some("image/webp"),
        "bmp" => Some("image/bmp"),
        "ico" => Some("image/x-icon"),
        "avif" => Some("image/avif"),
        _ => None,
    }
}

#[tauri::command]
fn read_file(root: String, rel: String) -> Result<FileContent, String> {
    let root_path = PathBuf::from(&root).canonicalize().map_err(|e| e.to_string())?;
    let full = safe_join(&root_path, &rel)?.canonicalize().map_err(|e| e.to_string())?;
    if !full.starts_with(&root_path) {
        return Err("拒绝仓库外路径".into());
    }
    let meta = fs::metadata(&full).map_err(|e| e.to_string())?;
    if meta.is_dir() {
        return Err("这是一个文件夹".into());
    }

    let name = full
        .file_name()
        .map(|s| s.to_string_lossy().to_string())
        .unwrap_or_else(|| rel.clone());
    let size = meta.len();
    let mime_label = image_mime(&name).map(str::to_string);

    if size > 20 * 1024 * 1024 {
        return Ok(FileContent {
            path: rel,
            name,
            content: String::new(),
            binary: false,
            too_large: true,
            size,
            mtime: file_mtime(&full)?,
            preview: None,
            mime: mime_label,
        });
    }

    let bytes = fs::read(&full).map_err(|e| e.to_string())?;
    let has_nul = bytes.iter().take(8192).any(|b| *b == 0);
    let mime = image_mime(&name);
    let preview = if mime.is_some() && size <= 12 * 1024 * 1024 {
        mime.map(|value| format!("data:{};base64,{}", value, BASE64.encode(&bytes)))
    } else {
        None
    };
    let utf8 = String::from_utf8(bytes);
    let binary = has_nul || utf8.is_err();
    let content = if binary {
        String::new()
    } else {
        utf8.unwrap_or_default()
    };

    Ok(FileContent {
        path: rel,
        name,
        content,
        binary,
        too_large: size > 5 * 1024 * 1024,
        size,
        mtime: file_mtime(&full)?,
        preview,
        mime: mime.map(str::to_string),
    })
}

static SAVE_SEQ: AtomicU64 = AtomicU64::new(0);

#[tauri::command]
fn fs_write_file(
    root: String,
    rel: String,
    content: String,
    expected_mtime: Option<u64>,
) -> Result<FileWriteResult, String> {
    let root_path = PathBuf::from(&root).canonicalize().map_err(|e| e.to_string())?;
    let full = safe_existing_path(&root_path, &rel)?;
    if full.is_dir() {
        return Err("这是一个文件夹".into());
    }
    let current = file_mtime(&full)?;
    if let Some(expected) = expected_mtime {
        if current != expected {
            return Ok(FileWriteResult { mtime: current, conflict: true });
        }
    }

    let parent = full.parent().ok_or_else(|| "无效路径".to_string())?;
    if !parent.starts_with(&root_path) {
        return Err("拒绝仓库外路径".into());
    }
    let file_name = full
        .file_name()
        .map(|s| s.to_string_lossy().to_string())
        .unwrap_or_else(|| "file".to_string());
    let seq = SAVE_SEQ.fetch_add(1, Ordering::Relaxed);
    let temp = parent.join(format!(
        ".{file_name}.gits-{}-{seq}.tmp",
        std::process::id()
    ));
    let permissions = fs::metadata(&full).map_err(|e| e.to_string())?.permissions();
    if let Err(error) = fs::write(&temp, content) {
        let _ = fs::remove_file(&temp);
        return Err(error.to_string());
    }
    if let Err(error) = fs::set_permissions(&temp, permissions) {
        let _ = fs::remove_file(&temp);
        return Err(error.to_string());
    }
    fs::rename(&temp, &full).map_err(|e| {
        let _ = fs::remove_file(&temp);
        e.to_string()
    })?;
    Ok(FileWriteResult { mtime: file_mtime(&full)?, conflict: false })
}

#[tauri::command]
fn git_diff(root: String, path: String, staged: bool) -> CommandResult {
    let root_path = PathBuf::from(&root);
    let mut args = vec![
        "diff",
        "--no-ext-diff",
        "--unified=3",
        "--no-color",
    ];
    if staged {
        args.push("--cached");
    }
    args.push("--");
    args.push(&path);
    git_in(&root_path, &args)
}

#[tauri::command]
fn git_file_at_rev(root: String, path: String, rev: String) -> CommandResult {
    let root_path = PathBuf::from(&root);
    let spec = format!("{}:{}", rev, path);
    git_in(&root_path, &["show", &spec])
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct BranchEntry {
    name: String,
    full_name: String,
    kind: String,
    current: bool,
    upstream: String,
}

#[tauri::command]
fn git_branches(root: String) -> Vec<BranchEntry> {
    let root_path = PathBuf::from(&root);
    let out = git_in(
        &root_path,
        &[
            "for-each-ref",
            "--format=%(refname:short)%09%(refname)%09%(HEAD)%09%(upstream:short)",
            "refs/heads",
            "refs/remotes",
        ],
    );
    if !out.ok {
        return Vec::new();
    }

    let mut branches = Vec::new();
    for line in out.stdout.lines() {
        let fields: Vec<&str> = line.split('\t').collect();
        if fields.len() < 4 {
            continue;
        }
        let name = fields[0].to_string();
        if name.ends_with("/HEAD") {
            continue;
        }
        let full_name = fields[1].to_string();
        let kind = if full_name.starts_with("refs/remotes/") {
            "remote"
        } else {
            "local"
        };
        // 远程只保留「远端名/分支名」（如 origin/master）；
        // 裸远端别名（如 origin）只是 remote 命名空间头，不是分支，不列出来。
        if kind == "remote" && !name.contains('/') {
            continue;
        }
        branches.push(BranchEntry {
            name,
            full_name,
            kind: kind.into(),
            current: fields[2].trim() == "*",
            upstream: fields[3].to_string(),
        });
    }
    branches
}

#[tauri::command]
fn git_switch_branch(root: String, name: String) -> CommandResult {
    git_in(&PathBuf::from(root), &["switch", &name])
}

#[tauri::command]
fn git_create_branch(root: String, name: String, start: String, checkout: bool) -> CommandResult {
    let name = name.trim();
    if name.is_empty() {
        return CommandResult {
            ok: false,
            code: 1,
            stdout: String::new(),
            stderr: "分支名不能为空".into(),
        };
    }
    let start = start.trim();
    let mut args: Vec<String> = if checkout {
        vec!["switch".into(), "-c".into(), name.into()]
    } else {
        vec!["branch".into(), name.into()]
    };
    if !start.is_empty() {
        args.push(start.into());
    }
    git_in(&PathBuf::from(root), &args)
}

#[tauri::command]
fn git_rename_branch(root: String, old_name: String, new_name: String) -> CommandResult {
    let old_name = old_name.trim();
    let new_name = new_name.trim();
    if old_name.is_empty() || new_name.is_empty() {
        return CommandResult {
            ok: false,
            code: 1,
            stdout: String::new(),
            stderr: "原分支名和新分支名都不能为空".into(),
        };
    }
    git_in(
        &PathBuf::from(root),
        &["branch", "-m", old_name, new_name],
    )
}

#[tauri::command]
fn git_delete_branch(root: String, name: String, force: bool) -> CommandResult {
    git_in(
        &PathBuf::from(root),
        &["branch", if force { "-D" } else { "-d" }, name.as_str()],
    )
}

#[tauri::command]
fn git_merge_branch(root: String, name: String) -> CommandResult {
    let root_path = PathBuf::from(root);
    let name = name.trim();
    if name.is_empty() {
        return CommandResult {
            ok: false,
            code: 1,
            stdout: String::new(),
            stderr: "分支名不能为空".into(),
        };
    }
    let status = git_in(&root_path, &["status", "--porcelain"]);
    if !status.ok {
        return CommandResult {
            ok: false,
            code: status.code,
            stdout: status.stdout,
            stderr: status.stderr,
        };
    }
    if !status.stdout.trim().is_empty() {
        return CommandResult {
            ok: false,
            code: 1,
            stdout: String::new(),
            stderr: "工作区有未提交更改，请先提交或暂存后再合并".into(),
        };
    }
    let current = git_in(&root_path, &["rev-parse", "--abbrev-ref", "HEAD"]);
    if !current.ok {
        return CommandResult {
            ok: false,
            code: current.code,
            stdout: current.stdout,
            stderr: current.stderr,
        };
    }
    if current.stdout.trim() == name {
        return CommandResult {
            ok: false,
            code: 1,
            stdout: String::new(),
            stderr: "不能把分支合并到它自己".into(),
        };
    }
    git_in(&root_path, &["merge", "--no-edit", "--", name])
}

#[tauri::command]
fn git_push_branch(
    root: String,
    remote: String,
    source: String,
    target: String,
    set_upstream: bool,
) -> CommandResult {
    let remote = remote.trim();
    let source = source.trim();
    let target = target.trim();
    if remote.is_empty() || source.is_empty() || target.is_empty() {
        return CommandResult {
            ok: false,
            code: 1,
            stdout: String::new(),
            stderr: "远程名、源分支和目标分支都不能为空".into(),
        };
    }
    let refspec = if source == target {
        source.to_string()
    } else {
        format!("{}:refs/heads/{}", source, target)
    };
    let mut args: Vec<String> = vec!["push".into()];
    if set_upstream {
        args.push("--set-upstream".into());
    }
    args.push(remote.into());
    args.push(refspec);
    git_in(&PathBuf::from(root), &args)
}

#[tauri::command]
fn git_delete_remote_branch(root: String, remote: String, name: String) -> CommandResult {
    let remote = remote.trim();
    let name = name.trim();
    if remote.is_empty() || name.is_empty() {
        return CommandResult {
            ok: false,
            code: 1,
            stdout: String::new(),
            stderr: "远程名和分支名都不能为空".into(),
        };
    }
    git_in(
        &PathBuf::from(root),
        &["push", remote, "--delete", name],
    )
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct RemoteEntry {
    name: String,
    fetch_url: String,
    push_url: String,
}

#[tauri::command]
fn git_remotes(root: String) -> Vec<RemoteEntry> {
    let out = git_in(&PathBuf::from(root), &["remote", "-v"]);
    if !out.ok {
        return Vec::new();
    }

    let mut remotes: BTreeMap<String, RemoteEntry> = BTreeMap::new();
    for line in out.stdout.lines() {
        let fields: Vec<&str> = line.split_whitespace().collect();
        if fields.len() < 3 {
            continue;
        }
        let entry = remotes
            .entry(fields[0].to_string())
            .or_insert_with(|| RemoteEntry {
                name: fields[0].to_string(),
                fetch_url: String::new(),
                push_url: String::new(),
            });
        if fields[2] == "(fetch)" {
            entry.fetch_url = fields[1].to_string();
        } else if fields[2] == "(push)" {
            entry.push_url = fields[1].to_string();
        }
    }
    remotes.into_values().collect()
}

#[derive(Serialize, Clone, Default)]
#[serde(rename_all = "camelCase")]
struct GitCommit {
    hash: String,
    parents: Vec<String>,
    author: String,
    email: String,
    timestamp: i64,
    subject: String,
    refs: Vec<String>,
}

#[derive(Serialize, Clone, Default)]
#[serde(rename_all = "camelCase")]
struct GitLogResult {
    commits: Vec<GitCommit>,
    total: u32,
    error: Option<String>,
}

#[tauri::command]
fn git_log(root: String, scope: String, limit: u32, skip: u32) -> GitLogResult {
    let root_path = PathBuf::from(root);
    let mut args: Vec<String> = vec![
        "log".into(),
        "--date-order".into(),
        "--decorate=short".into(),
        "--pretty=format:%H%x1f%P%x1f%an%x1f%ae%x1f%at%x1f%s%x1f%D%x1e".into(),
        format!("--max-count={}", limit.clamp(1, 2000)),
        format!("--skip={}", skip),
    ];
    if scope == "all" {
        // 只跟分支 / 标签 / 远程引用走：--all 会连带 refs/original（filter-branch 备份）、
        // refs/stash 等内部引用，历史图里就会出现已被重写掉的幽灵提交。
        args.push("--branches".into());
        args.push("--tags".into());
        args.push("--remotes".into());
    }

    let out = git_in(&root_path, &args);
    if !out.ok {
        return GitLogResult {
            commits: Vec::new(),
            total: 0,
            error: Some(out.stderr.trim().to_string()),
        };
    }

    let mut count_args: Vec<String> = vec!["rev-list".into(), "--count".into()];
    if scope == "all" {
        count_args.push("--branches".into());
        count_args.push("--tags".into());
        count_args.push("--remotes".into());
    } else {
        count_args.push("HEAD".into());
    }
    let count_out = git_in(&root_path, &count_args);
    let total = count_out.stdout.trim().parse().unwrap_or(0);

    let mut commits = Vec::new();
    for record in out.stdout.split('\x1e') {
        let record = record.trim_start_matches('\n');
        if record.is_empty() {
            continue;
        }
        let fields: Vec<&str> = record.split('\x1f').collect();
        if fields.len() < 7 {
            continue;
        }
        commits.push(GitCommit {
            hash: fields[0].to_string(),
            parents: fields[1]
                .split_whitespace()
                .map(|item| item.to_string())
                .collect(),
            author: fields[2].to_string(),
            email: fields[3].to_string(),
            timestamp: fields[4].parse().unwrap_or(0),
            subject: fields[5].to_string(),
            refs: fields[6]
                .split(", ")
                .map(|item| item.trim().to_string())
                .filter(|item| !item.is_empty())
                .collect(),
        });
    }

    GitLogResult {
        commits,
        total,
        error: None,
    }
}

#[derive(Serialize, Clone, Default)]
#[serde(rename_all = "camelCase")]
struct GitCommitFile {
    path: String,
    additions: i64,
    deletions: i64,
    binary: bool,
}

#[derive(Serialize, Clone, Default)]
#[serde(rename_all = "camelCase")]
struct GitCommitDetail {
    body: String,
    files: Vec<GitCommitFile>,
    error: Option<String>,
}

#[tauri::command]
fn git_commit_detail(root: String, sha: String) -> GitCommitDetail {
    let root_path = PathBuf::from(root);
    let body = git_in(
        &root_path,
        &["show", "-s", "--format=%B", sha.as_str()],
    );
    if !body.ok {
        return GitCommitDetail {
            body: String::new(),
            files: Vec::new(),
            error: Some(body.stderr.trim().to_string()),
        };
    }

    let files_out = git_in(
        &root_path,
        &[
            "show",
            "--no-ext-diff",
            "--numstat",
            "--no-renames",
            "--pretty=format:",
            sha.as_str(),
        ],
    );

    let mut files = Vec::new();
    for line in files_out.stdout.lines() {
        let fields: Vec<&str> = line.split('\t').collect();
        if fields.len() < 3 {
            continue;
        }
        let binary = fields[0] == "-" || fields[1] == "-";
        files.push(GitCommitFile {
            path: fields[2].to_string(),
            additions: if binary {
                0
            } else {
                fields[0].parse().unwrap_or(0)
            },
            deletions: if binary {
                0
            } else {
                fields[1].parse().unwrap_or(0)
            },
            binary,
        });
    }

    GitCommitDetail {
        body: body.stdout.trim_end().to_string(),
        files,
        error: if files_out.ok {
            None
        } else {
            Some(files_out.stderr.trim().to_string())
        },
    }
}

#[derive(Serialize, Deserialize, Clone, Default)]
#[serde(rename_all = "camelCase")]
struct SessionState {
    last_workspace: Option<String>,
    last_view: Option<String>,
    recent: Vec<String>,
}

fn session_file(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|e| e.to_string())?
        .join("gits");
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    Ok(dir.join("session.json"))
}

#[tauri::command]
fn load_session(app: tauri::AppHandle) -> SessionState {
    let Ok(path) = session_file(&app) else {
        return SessionState::default();
    };
    let Ok(raw) = fs::read_to_string(path) else {
        return SessionState::default();
    };
    serde_json::from_str(&raw).unwrap_or_default()
}

#[tauri::command]
fn save_session(app: tauri::AppHandle, session: SessionState) -> bool {
    let Ok(path) = session_file(&app) else {
        return false;
    };
    serde_json::to_string_pretty(&session)
        .ok()
        .and_then(|raw| fs::write(path, raw).ok())
        .is_some()
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct WindowContext {
    kind: String,
    root: String,
    path: Option<String>,
}

#[derive(Default)]
struct WindowRegistry {
    seq: AtomicU64,
    contexts: Mutex<HashMap<String, WindowContext>>,
}

/// 冷启动时由系统（拖到 Dock 图标 / 打开方式）传入的本地路径，供前端加载后读取。
#[derive(Default)]
struct OpenedPaths(Mutex<Vec<String>>);

fn opened_url_to_path(url: &tauri::Url) -> Option<String> {
    url.to_file_path()
        .ok()
        .map(|path| path.to_string_lossy().into_owned())
}

#[tauri::command]
fn opened_paths(app: tauri::AppHandle) -> Vec<String> {
    app.state::<OpenedPaths>().0.lock().unwrap().clone()
}

#[tauri::command]
fn open_detached_window(
    app: tauri::AppHandle,
    registry: State<WindowRegistry>,
    kind: String,
    root: String,
    path: Option<String>,
) -> Result<(), String> {
    let kind = match kind.as_str() {
        "file" => "file",
        "workspace" => "workspace",
        _ => return Err("不支持的窗口类型".into()),
    };
    let root_path = PathBuf::from(&root).canonicalize().map_err(|e| e.to_string())?;
    if !root_path.is_dir() {
        return Err("仓库目录不存在".into());
    }
    let root = root_path.to_string_lossy().to_string();
    let file_path = if kind == "file" {
        let rel = path.ok_or_else(|| "缺少要打开的文件".to_string())?;
        let full = safe_join(&root_path, &rel)?.canonicalize().map_err(|e| e.to_string())?;
        if !full.starts_with(&root_path) || !full.is_file() {
            return Err("只能在新窗口打开仓库内的文件".into());
        }
        Some(rel)
    } else {
        None
    };

    let seq = registry.seq.fetch_add(1, Ordering::Relaxed);
    let label = format!("{}-{}", kind, seq);
    let title = match &file_path {
        Some(rel) => format!("{} — Gits", Path::new(rel).file_name().map(|s| s.to_string_lossy().to_string()).unwrap_or_else(|| rel.clone())),
        None => format!("{} — Gits", Path::new(&root).file_name().map(|s| s.to_string_lossy().to_string()).unwrap_or_else(|| root.clone())),
    };
    let mut builder = WebviewWindowBuilder::new(&app, label.clone(), WebviewUrl::App("index.html".into()))
        .title(title)
        .inner_size(if kind == "file" { 980.0 } else { 1440.0 }, if kind == "file" { 760.0 } else { 900.0 })
        .min_inner_size(if kind == "file" { 720.0 } else { 1080.0 }, if kind == "file" { 520.0 } else { 680.0 })
        .resizable(true)
        .visible(true);
    #[cfg(target_os = "macos")]
    {
        builder = builder
            .title_bar_style(tauri::TitleBarStyle::Overlay)
            .hidden_title(true);
    }
    let window = builder.build().map_err(|e| e.to_string())?;
    registry
        .contexts
        .lock()
        .map_err(|_| "窗口状态锁定失败".to_string())?
        .insert(label, WindowContext { kind: kind.to_string(), root, path: file_path });
    window.show().map_err(|e| e.to_string())?;
    window.set_focus().map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
fn window_context(window: tauri::Window, registry: State<WindowRegistry>) -> Option<WindowContext> {
    registry.contexts.lock().ok()?.get(window.label()).cloned()
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let app = tauri::Builder::default()
        .manage(WindowRegistry::default())
        .manage(FsWatchState::default())
        .manage(OpenedPaths::default())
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
            git_version,
            git_status,
            git_fetch,
            git_pull,
            git_sync_state,
            git_resolve_conflict,
            git_conflict_sides,
            git_stash_list,
            git_stash_save,
            git_stash_apply,
            git_stash_pop,
            git_stash_drop,
            git_operation_continue,
            git_operation_abort,
            git_push_force_with_lease,
            git_push,
            git_tags,
            git_checkout_tag,
            git_rebase,
            git_tag_create,
            git_tag_delete,
            git_stage,
            git_unstage,
            git_discard,
            git_commit,
            git_identity,
            list_dir,
            path_kind,
            list_files,
            search_text,
            read_file,
            fs_write_file,
            fs_reveal_entry,
            open_url,
            open_in_default,
            open_in_cross_browser,
            open_cross_browser_blank,
            clipboard_read_text,
            clipboard_write_text,
            open_terminal,
            open_detached_window,
            window_context,
            fs_create_file,
            fs_create_dir,
            fs_rename_entry,
            fs_delete_entry,
            fs_delete_entry_permanent,
            watch_workspace,
            fs_copy_entry,
            git_diff,
            git_file_at_rev,
            git_branches,
            git_switch_branch,
            git_create_branch,
            git_rename_branch,
            git_merge_branch,
            git_delete_branch,
            git_push_branch,
            git_delete_remote_branch,
            git_remotes,
            git_log,
            git_commit_detail,
            load_session,
            save_session,
            opened_paths
        ])
        .build(tauri::generate_context!())
        .expect("error while running Gits");

    app.run(|handle, event| {
        #[cfg(target_os = "macos")]
        {
            if let tauri::RunEvent::Opened { urls } = event {
                use tauri::Emitter;
                let paths: Vec<String> = urls.iter().filter_map(opened_url_to_path).collect();
                if !paths.is_empty() {
                    handle.state::<OpenedPaths>().0.lock().unwrap().extend(paths.clone());
                    let _ = handle.emit("opened", paths);
                }
            }
        }
    });
}

#[cfg(test)]
mod smoke_tests {
    use super::*;

    #[test]
    fn git_write_flow() {
        let dir = std::env::temp_dir().join(format!("gits-rust-smoke-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        let git = |args: &[&str]| {
            std::process::Command::new("git")
                .current_dir(&dir)
                .args(args)
                .status()
                .unwrap()
        };
        assert!(git(&["init", "-q", "-b", "main"]).success());
        assert!(git(&["config", "user.name", "gits-test"]).success());
        assert!(git(&["config", "user.email", "gits@example.com"]).success());
        fs::write(dir.join("a.txt"), "one\n").unwrap();
        let root = dir.to_string_lossy().to_string();
        assert!(git_stage(root.clone(), vec![]).ok);
        assert!(git_commit(root.clone(), "first".into()).ok);
        assert_eq!(git_in(&dir, &["rev-list", "--count", "HEAD"]).stdout.trim(), "1");

        fs::write(dir.join("a.txt"), "two\n").unwrap();
        assert!(git_discard(root.clone(), vec!["a.txt".into()]).ok);
        assert_eq!(fs::read_to_string(dir.join("a.txt")).unwrap(), "one\n");

        fs::write(dir.join("a.txt"), "three\n").unwrap();
        assert!(git_stage(root.clone(), vec!["a.txt".into()]).ok);
        assert!(git_unstage(root.clone(), vec!["a.txt".into()]).ok);
        let status = git_status(root.clone());
        assert!(status.entries.iter().any(|entry| entry.path == "a.txt" && entry.unstaged));

        let sha = git_in(&dir, &["rev-parse", "HEAD"]).stdout.trim().to_string();
        assert!(git_tag_create(root.clone(), "v-smoke".into(), sha).ok);
        let tags = git_tags(root.clone());
        assert_eq!(tags.len(), 1);
        assert!(git_tag_delete(root.clone(), "v-smoke".into()).ok);
        assert!(git_push(root.clone()).ok == false);
        assert!(!git_push_force_with_lease(root.clone()).ok, "没有上游时不能强制推送");
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn file_ops_and_history_ops() {
        let dir = std::env::temp_dir().join(format!("gits-rust-fs-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(dir.join("src/sub")).unwrap();
        let git = |args: &[&str]| {
            std::process::Command::new("git")
                .current_dir(&dir)
                .args(args)
                .status()
                .unwrap()
        };
        assert!(git(&["init", "-q", "-b", "main"]).success());
        assert!(git(&["config", "user.name", "gits-test"]).success());
        assert!(git(&["config", "user.email", "gits@example.com"]).success());
        fs::write(dir.join("base.txt"), "base\n").unwrap();
        fs::write(dir.join("src/sub/nested.txt"), "nested\n").unwrap();
        let root = dir.to_string_lossy().to_string();
        assert!(git_stage(root.clone(), vec![]).ok);
        assert!(git_commit(root.clone(), "base".into()).ok);
        assert!(git_tag_create(root.clone(), "v1".into(), git_in(&dir, &["rev-parse", "HEAD"]).stdout.trim().to_string()).ok);

        // rename to the same path is a no-op
        assert!(fs_rename_entry(root.clone(), "base.txt".into(), "base.txt".into()).is_ok());

        // copy file and folder, then permanently delete them
        assert!(fs_copy_entry(root.clone(), "base.txt".into(), "base-copy.txt".into()).is_ok());
        assert_eq!(fs::read_to_string(dir.join("base-copy.txt")).unwrap(), "base\n");
        assert!(fs_copy_entry(root.clone(), "src".into(), "src-copy".into()).is_ok());
        assert_eq!(fs::read_to_string(dir.join("src-copy/sub/nested.txt")).unwrap(), "nested\n");
        assert!(fs_copy_entry(root.clone(), "src".into(), "src/nested".into()).is_err(), "复制到自身内部必须失败");
        assert!(fs_delete_entry_permanent(root.clone(), "base-copy.txt".into()).is_ok());
        assert!(!dir.join("base-copy.txt").exists());
        assert!(fs_delete_entry_permanent(root.clone(), "src-copy".into()).is_ok());
        assert!(!dir.join("src-copy").exists());

        #[cfg(unix)]
        {
            std::os::unix::fs::symlink(dir.join("src"), dir.join("src-link")).unwrap();
            assert!(fs_delete_entry_permanent(root.clone(), "src-link".into()).is_err(), "符号链接不能被永久删除");
            assert!(dir.join("src-link").exists(), "符号链接本身必须保留");
            assert!(dir.join("src/sub/nested.txt").exists(), "链接目标不能被误删");
        }

        // detach at tag
        let tag_sha = git_in(&dir, &["rev-parse", "v1"]).stdout.trim().to_string();
        assert!(git_checkout_tag(root.clone(), "v1".into()).ok);
        assert_eq!(git_in(&dir, &["rev-parse", "HEAD"]).stdout.trim(), tag_sha);
        assert!(git_in(&dir, &["switch", "-q", "main"]).ok);

        // feature commit then main moves, rebase feature onto main
        assert!(git_in(&dir, &["switch", "-q", "-c", "feature"]).ok);
        fs::write(dir.join("feature.txt"), "feature\n").unwrap();
        assert!(git_stage(root.clone(), vec![]).ok);
        assert!(git_commit(root.clone(), "feature".into()).ok);
        assert!(git_in(&dir, &["switch", "-q", "main"]).ok);
        fs::write(dir.join("main.txt"), "main\n").unwrap();
        assert!(git_stage(root.clone(), vec![]).ok);
        assert!(git_commit(root.clone(), "main".into()).ok);
        assert!(git_in(&dir, &["switch", "-q", "feature"]).ok);
        let main_sha = git_in(&dir, &["rev-parse", "main"]).stdout.trim().to_string();
        assert!(git_rebase(root.clone(), "main".into()).ok);
        assert_eq!(git_in(&dir, &["rev-parse", "HEAD~1"]).stdout.trim(), main_sha, "变基后父提交应为主分支最新提交");

        // 保存文件不应改变原文件权限位
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let path = dir.join("src/sub/nested.txt");
            fs::set_permissions(&path, fs::Permissions::from_mode(0o755)).unwrap();
            assert!(fs_write_file(root.clone(), "src/sub/nested.txt".into(), "nested2\n".into(), None).is_ok());
            assert_eq!(fs::metadata(&path).unwrap().permissions().mode() & 0o777, 0o755);
        }
        let _ = fs::remove_dir_all(&dir);
    }
    #[test]
    fn sync_state_and_conflict_flow() {
        let base = std::env::temp_dir().join(format!("gits-rust-sync-{}", std::process::id()));
        let _ = fs::remove_dir_all(&base);
        let remote = base.join("remote.git");
        let work = base.join("work");
        let other = base.join("other");
        fs::create_dir_all(&remote).unwrap();
        let run = |cwd: &Path, args: &[&str]| {
            std::process::Command::new("git")
                .current_dir(cwd)
                .args(args)
                .output()
                .unwrap()
        };
        assert!(run(&remote, &["init", "-q", "--bare"]).status.success());
        assert!(run(&remote, &["symbolic-ref", "HEAD", "refs/heads/main"]).status.success());
        assert!(run(&base, &["init", "-q", "-b", "main", "work"]).status.success());
        for dir in [&work, &other] {
            let _ = fs::create_dir_all(dir);
        }
        assert!(run(&work, &["config", "user.name", "gits-test"]).status.success());
        assert!(run(&work, &["config", "user.email", "gits@example.com"]).status.success());
        fs::write(work.join("a.txt"), "base\n").unwrap();
        assert!(run(&work, &["add", "a.txt"]).status.success());
        assert!(run(&work, &["commit", "-q", "-m", "base"]).status.success());
        assert!(run(&work, &["remote", "add", "origin", remote.to_string_lossy().as_ref()]).status.success());
        assert!(run(&work, &["push", "-q", "-u", "origin", "main"]).status.success());

        assert!(run(&base, &["clone", "-q", remote.to_string_lossy().as_ref(), "other"]).status.success());
        assert!(run(&other, &["config", "user.name", "other"]).status.success());
        assert!(run(&other, &["config", "user.email", "other@example.com"]).status.success());
        fs::write(other.join("a.txt"), "remote\n").unwrap();
        assert!(run(&other, &["commit", "-q", "-am", "remote"]).status.success());
        assert!(run(&other, &["push", "-q", "origin", "main"]).status.success());

        fs::write(work.join("a.txt"), "local\n").unwrap();
        assert!(run(&work, &["commit", "-q", "-am", "local"]).status.success());
        assert!(run(&work, &["fetch", "-q", "origin"]).status.success());
        let root = work.to_string_lossy().to_string();
        let state = git_sync_state(root.clone());
        assert!(state.has_upstream);
        assert_eq!(state.ahead, 1);
        assert_eq!(state.behind, 1);
        assert_eq!(state.operation, "none");

        let merge = git_merge_branch(root.clone(), "origin/main".into());
        assert!(!merge.ok);
        let state = git_sync_state(root.clone());
        assert_eq!(state.operation, "merge");
        assert_eq!(state.conflicts, vec!["a.txt".to_string()]);
        assert!(git_operation_abort(root.clone()).ok);
        assert_eq!(git_sync_state(root.clone()).operation, "none");

        let pull = git_pull(root.clone(), Some("rebase".into()), None, None, None);
        assert!(!pull.ok, "分叉时变基拉取应产生冲突而不是自动中止");
        let state = git_sync_state(root.clone());
        assert_eq!(state.operation, "rebase");
        assert!(state.conflicts.contains(&"a.txt".to_string()));
        assert!(git_operation_abort(root.clone()).ok);

        assert!(!git_merge_branch(root.clone(), "origin/main".into()).ok);
        assert!(git_resolve_conflict(root.clone(), "a.txt".into(), "theirs".into()).ok);
        assert_eq!(git_sync_state(root.clone()).conflicts.len(), 0);
        assert!(git_operation_continue(root.clone()).ok);
        assert_eq!(git_sync_state(root.clone()).operation, "none");
        assert_eq!(fs::read_to_string(work.join("a.txt")).unwrap(), "remote\n");
        assert!(git_push_force_with_lease(root.clone()).ok, "有上游时 --force-with-lease 应可推送");
        let _ = fs::remove_dir_all(&base);
    }


    #[test]
    fn stash_and_conflict_sides_flow() {
        let dir = std::env::temp_dir().join(format!("gits-rust-stash-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        let git = |args: &[&str]| {
            std::process::Command::new("git")
                .current_dir(&dir)
                .args(args)
                .status()
                .unwrap()
        };
        assert!(git(&["init", "-q", "-b", "main"]).success());
        assert!(git(&["config", "user.name", "gits-test"]).success());
        assert!(git(&["config", "user.email", "gits@example.com"]).success());
        fs::write(dir.join("a.txt"), "one\n").unwrap();
        let root = dir.to_string_lossy().to_string();
        assert!(git_stage(root.clone(), vec![]).ok);
        assert!(git_commit(root.clone(), "base".into()).ok);

        fs::write(dir.join("a.txt"), "stashed\n").unwrap();
        fs::write(dir.join("new.txt"), "untracked\n").unwrap();
        assert!(git_stash_save(root.clone(), "work in progress".into()).ok);
        assert_eq!(fs::read_to_string(dir.join("a.txt")).unwrap(), "one\n");
        assert!(!dir.join("new.txt").exists());
        let stashes = git_stash_list(root.clone());
        assert_eq!(stashes.len(), 1);
        assert_eq!(stashes[0].index, 0);
        assert!(stashes[0].message.contains("work in progress"));

        fs::write(dir.join("a.txt"), "head\n").unwrap();
        assert!(git_stage(root.clone(), vec![]).ok);
        assert!(git_commit(root.clone(), "head change".into()).ok);
        assert!(!git_stash_pop(root.clone(), 0).ok, "stash 与 HEAD 修改同一文件时应冲突");
        let state = git_sync_state(root.clone());
        assert_eq!(state.operation, "none");
        assert!(state.conflicts.contains(&"a.txt".to_string()));

        let sides = git_conflict_sides(root.clone(), "a.txt".into());
        assert!(sides.error.is_none());
        assert!(sides.ours.contains("head"));
        assert!(sides.theirs.contains("stashed"));
        assert!(sides.working.contains("<<<<<<<"));
        assert!(git_conflict_sides(root.clone(), "../secret".into()).error.is_some());

        assert!(git_resolve_conflict(root.clone(), "a.txt".into(), "theirs".into()).ok);
        assert_eq!(fs::read_to_string(dir.join("a.txt")).unwrap(), "stashed\n");
        assert_eq!(git_sync_state(root.clone()).conflicts.len(), 0);
        assert!(git_stash_drop(root.clone(), 0).ok);
        assert!(git_stash_list(root.clone()).is_empty());
        let _ = fs::remove_dir_all(&dir);
    }
}
