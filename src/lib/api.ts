import { invoke } from '@tauri-apps/api/core';
import { open as openDialog } from '@tauri-apps/plugin-dialog';
import type {
  BranchEntry,
  CommandResult,
  DirEntry,
  FileContent,
  FileWriteResult,
  GitCommitDetail,
  GitIdentity,
  GitLogResult,
  GitStatus,
  ConflictSides,
  PullStrategy,
  RemoteEntry,
  SearchResult,
  StashEntry,
  SessionState,
  SyncState,
  TagEntry,
  WindowContext,
} from '@/types';
import {
  DEMO_ROOT,
  demoBranches,
  demoCommitDetail,
  demoDiff,
  demoListDir,
  demoListFiles,
  demoLog,
  demoReadFile,
  demoRemotes,
  demoStatus,
  demoTags,
} from '@/lib/demo';

export const isTauri = (): boolean => typeof window !== 'undefined' && !!window.__TAURI_INTERNALS__;

const ok = (stdout: string): CommandResult => ({ ok: true, code: 0, stdout, stderr: '' });

export async function gitVersion(): Promise<CommandResult> {
  if (!isTauri()) return ok('git version 2.50.1');
  return invoke<CommandResult>('git_version');
}

export async function gitStatus(path: string): Promise<GitStatus> {
  if (!isTauri()) {
    const params = new URLSearchParams(window.location.search);
    const conflict = params.get('conflict');
    if (conflict === 'merge' || conflict === 'rebase') {
      const resolved = params.get('resolved') === '1';
      const base = demoStatus.entries.filter((entry) => !entry.ignored);
      return {
        ...demoStatus,
        ahead: 2,
        behind: 1,
        entries: resolved
          ? base
          : [
              ...base,
              { path: 'src/components/Sidebar.tsx', status: 'U', stage: 'none', staged: false, unstaged: false, untracked: false, ignored: false, conflict: true },
              { path: 'README.md', status: 'U', stage: 'none', staged: false, unstaged: false, untracked: false, ignored: false, conflict: true },
            ],
      };
    }
    return demoStatus;
  }
  return invoke<GitStatus>('git_status', { path });
}

export async function watchWorkspace(root: string): Promise<void> {
  if (!isTauri()) return;
  return invoke<void>('watch_workspace', { root });
}

export async function listDir(root: string, rel: string): Promise<DirEntry[]> {
  if (!isTauri()) return demoListDir(rel);
  return invoke<DirEntry[]>('list_dir', { root, rel });
}

export async function listFiles(root: string): Promise<string[]> {
  if (!isTauri()) return demoListFiles();
  return invoke<string[]>('list_files', { root, limit: 3000 });
}

export async function searchText(
  root: string,
  query: string,
  options: {
    include?: string;
    exclude?: string;
    caseSensitive?: boolean;
    wholeWord?: boolean;
    regex?: boolean;
    maxMatches?: number;
  } = {},
): Promise<SearchResult> {
  if (!isTauri()) {
    return { files: [], total: 0, truncated: false, error: null };
  }
  return invoke<SearchResult>('search_text', {
    root,
    query,
    include: options.include ?? '',
    exclude: options.exclude ?? '',
    caseSensitive: !!options.caseSensitive,
    wholeWord: !!options.wholeWord,
    regex: !!options.regex,
    maxMatches: options.maxMatches ?? 2000,
  });
}

export async function readFile(root: string, rel: string): Promise<FileContent> {
  if (!isTauri()) return demoReadFile(rel);
  return invoke<FileContent>('read_file', { root, rel });
}

export async function writeFile(
  root: string,
  rel: string,
  content: string,
  expectedMtime?: number,
): Promise<FileWriteResult> {
  if (!isTauri()) return { mtime: Date.now(), conflict: false };
  return invoke<FileWriteResult>('fs_write_file', { root, rel, content, expectedMtime });
}

export async function fsCreateFile(root: string, rel: string): Promise<void> {
  if (!isTauri()) return;
  return invoke<void>('fs_create_file', { root, rel });
}

export async function fsCreateDir(root: string, rel: string): Promise<void> {
  if (!isTauri()) return;
  return invoke<void>('fs_create_dir', { root, rel });
}

export async function fsRenameEntry(root: string, from: string, to: string): Promise<void> {
  if (!isTauri()) return;
  return invoke<void>('fs_rename_entry', { root, from, to });
}

export async function fsDeleteEntry(root: string, rel: string, permanent = false): Promise<void> {
  if (!isTauri()) return;
  return invoke<void>(permanent ? 'fs_delete_entry_permanent' : 'fs_delete_entry', { root, rel });
}

export async function fsCopyEntry(root: string, from: string, to: string): Promise<void> {
  if (!isTauri()) return;
  return invoke<void>('fs_copy_entry', { root, from, to });
}

export async function gitStage(root: string, paths: string[]): Promise<CommandResult> {
  if (!isTauri()) return ok(paths.length ? `add ${paths.join(' ')}` : 'add -A');
  return invoke<CommandResult>('git_stage', { root, paths });
}

export async function gitUnstage(root: string, paths: string[]): Promise<CommandResult> {
  if (!isTauri()) return ok(paths.length ? `unstage ${paths.join(' ')}` : 'unstage all');
  return invoke<CommandResult>('git_unstage', { root, paths });
}

export async function gitDiscard(root: string, paths: string[]): Promise<CommandResult> {
  if (!isTauri()) return ok(paths.length ? `restore ${paths.join(' ')}` : 'restore all');
  return invoke<CommandResult>('git_discard', { root, paths });
}

/** 本次提交临时使用的身份；不传则走仓库/全局 git config。 */
export interface CommitIdentityRef {
  name: string;
  email: string;
}

export async function gitCommit(
  root: string,
  message: string,
  identity?: CommitIdentityRef,
): Promise<CommandResult> {
  if (!isTauri()) return ok(`commit ${message}`);
  return invoke<CommandResult>('git_commit', {
    root,
    message,
    name: identity?.name ?? null,
    email: identity?.email ?? null,
  });
}

export async function gitIdentity(root: string): Promise<GitIdentity> {
  if (!isTauri()) return { name: 'demo', email: 'demo@example.com', configured: true };
  return invoke<GitIdentity>('git_identity', { root });
}

export async function gitDiff(root: string, path: string, staged: boolean): Promise<CommandResult> {
  if (!isTauri()) {
    return ok(path === 'src/components/Shell.tsx' ? demoDiff : `diff --git a/${path} b/${path}\n`);
  }
  return invoke<CommandResult>('git_diff', { root, path, staged });
}

export async function gitFileAtRev(root: string, path: string, rev: string): Promise<CommandResult> {
  if (!isTauri()) return ok('');
  return invoke<CommandResult>('git_file_at_rev', { root, path, rev });
}

export async function gitBranches(root: string): Promise<BranchEntry[]> {
  if (!isTauri()) return demoBranches;
  return invoke<BranchEntry[]>('git_branches', { root });
}

export async function gitFetch(root: string): Promise<CommandResult> {
  if (!isTauri()) return ok('Fetched origin');
  return invoke<CommandResult>('git_fetch', { root });
}

export async function gitCheckoutTag(root: string, name: string): Promise<CommandResult> {
  if (!isTauri()) return ok(`switch --detach ${name}`);
  return invoke<CommandResult>('git_checkout_tag', { root, name });
}

export async function gitRebase(root: string, upstream: string): Promise<CommandResult> {
  if (!isTauri()) return ok(`rebase ${upstream}`);
  return invoke<CommandResult>('git_rebase', { root, upstream });
}

export async function gitTags(root: string): Promise<TagEntry[]> {
  if (!isTauri()) return demoTags;
  return invoke<TagEntry[]>('git_tags', { root });
}

export async function gitSyncState(root: string): Promise<SyncState> {
  if (!isTauri()) {
    const params = new URLSearchParams(window.location.search);
    if (params.get('conflict') === 'merge' || params.get('conflict') === 'rebase') {
      const operation = params.get('conflict') as 'merge' | 'rebase';
      const resolved = params.get('resolved') === '1';
      return {
        hasUpstream: true,
        upstream: 'origin/main',
        ahead: 2,
        behind: 1,
        fastForward: false,
        operation,
        conflicts: resolved ? [] : ['src/components/Sidebar.tsx', 'README.md'],
      };
    }
    return {
      hasUpstream: true,
      upstream: 'origin/main',
      ahead: 1,
      behind: 1,
      fastForward: false,
      operation: 'none',
      conflicts: [],
    };
  }
  return invoke<SyncState>('git_sync_state', { root });
}

export async function gitPull(
  root: string,
  strategy: PullStrategy = 'ff-only',
  remote?: string,
  branch?: string,
  setUpstream = false,
): Promise<CommandResult> {
  if (!isTauri()) return ok(`pull --${strategy}${remote ? ` ${remote} ${branch}` : ''}`);
  return invoke<CommandResult>('git_pull', { root, strategy, remote, branch, setUpstream });
}

export async function gitResolveConflict(root: string, path: string, side: 'ours' | 'theirs'): Promise<CommandResult> {
  if (!isTauri()) return ok(`checkout --${side} -- ${path}`);
  return invoke<CommandResult>('git_resolve_conflict', { root, path, side });
}

export async function gitOperationContinue(root: string): Promise<CommandResult> {
  if (!isTauri()) return ok('operation continued');
  return invoke<CommandResult>('git_operation_continue', { root });
}

export async function gitOperationAbort(root: string): Promise<CommandResult> {
  if (!isTauri()) return ok('operation aborted');
  return invoke<CommandResult>('git_operation_abort', { root });
}

export async function gitPushForce(root: string): Promise<CommandResult> {
  if (!isTauri()) return ok('forced update with lease');
  return invoke<CommandResult>('git_push_force_with_lease', { root });
}

export async function gitStashList(root: string): Promise<StashEntry[]> {
  if (!isTauri()) {
    return [
      {
        index: 0,
        selector: 'stash@{0}',
        message: 'On main: 暂存 README 与样式调整',
        branch: 'main',
        date: '2026-12-04 13:20:00 +0800',
      },
    ];
  }
  return invoke<StashEntry[]>('git_stash_list', { root });
}

export async function gitStashSave(root: string, message: string): Promise<CommandResult> {
  if (!isTauri()) return ok('Saved working directory and index state');
  return invoke<CommandResult>('git_stash_save', { root, message });
}

export async function gitStashApply(root: string, index: number): Promise<CommandResult> {
  if (!isTauri()) return ok(`stash applied ${index}`);
  return invoke<CommandResult>('git_stash_apply', { root, index });
}

export async function gitStashPop(root: string, index: number): Promise<CommandResult> {
  if (!isTauri()) return ok(`stash popped ${index}`);
  return invoke<CommandResult>('git_stash_pop', { root, index });
}

export async function gitStashDrop(root: string, index: number): Promise<CommandResult> {
  if (!isTauri()) return ok(`stash dropped ${index}`);
  return invoke<CommandResult>('git_stash_drop', { root, index });
}

export async function gitConflictSides(root: string, path: string): Promise<ConflictSides> {
  if (!isTauri()) {
    return {
      ours: 'function Sidebar() {\n  return <aside>本地版本</aside>;\n}\n',
      base: 'function Sidebar() {\n  return <aside>原始版本</aside>;\n',
      theirs: 'function Sidebar() {\n  return <aside>远程版本</aside>;\n',
      working: `<<<<<<< HEAD\nfunction Sidebar() {\n  return <aside>本地版本</aside>;\n=======\nfunction Sidebar() {\n  return <aside>远程版本</aside>;\n>>>>>>> origin/main\n`,
      binary: false,
      tooLarge: false,
    };
  }
  return invoke<ConflictSides>('git_conflict_sides', { root, path });
}

export async function gitPush(root: string): Promise<CommandResult> {
  if (!isTauri()) return ok('Everything up-to-date');
  return invoke<CommandResult>('git_push', { root });
}

export async function gitCreateTag(root: string, name: string, sha: string): Promise<CommandResult> {
  if (!isTauri()) {
    if (!demoTags.some((tag) => tag.name === name)) {
      demoTags.unshift({ name, sha, subject: '（演示标签）', date: new Date().toISOString().slice(0, 10) });
    }
    return ok(`tag ${name}`);
  }
  return invoke<CommandResult>('git_tag_create', { root, name, sha });
}

export async function gitDeleteTag(root: string, name: string): Promise<CommandResult> {
  if (!isTauri()) {
    const index = demoTags.findIndex((tag) => tag.name === name);
    if (index >= 0) demoTags.splice(index, 1);
    return ok(`tag -d ${name}`);
  }
  return invoke<CommandResult>('git_tag_delete', { root, name });
}

export async function gitSwitchBranch(root: string, name: string): Promise<CommandResult> {
  if (!isTauri()) return ok('Switched to branch');
  return invoke<CommandResult>('git_switch_branch', { root, name });
}

export async function gitCreateBranch(
  root: string,
  name: string,
  start = '',
  checkout = true,
): Promise<CommandResult> {
  if (!isTauri()) return ok(checkout ? `Switched to a new branch '${name}'` : `Created branch '${name}'`);
  return invoke<CommandResult>('git_create_branch', { root, name, start, checkout });
}

export async function gitRenameBranch(root: string, oldName: string, newName: string): Promise<CommandResult> {
  if (!isTauri()) return ok(`Renamed ${oldName} to ${newName}`);
  return invoke<CommandResult>('git_rename_branch', { root, oldName, newName });
}

export async function gitDeleteBranch(root: string, name: string, force = false): Promise<CommandResult> {
  if (!isTauri()) return ok(`Deleted branch ${name}`);
  return invoke<CommandResult>('git_delete_branch', { root, name, force });
}

export async function gitMergeBranch(root: string, name: string): Promise<CommandResult> {
  if (!isTauri()) return ok(`Merged ${name}`);
  return invoke<CommandResult>('git_merge_branch', { root, name });
}

export async function gitPushBranch(
  root: string,
  remote: string,
  source: string,
  target: string,
  setUpstream = false,
): Promise<CommandResult> {
  if (!isTauri()) return ok(`${source} -> ${remote}/${target}`);
  return invoke<CommandResult>('git_push_branch', { root, remote, source, target, setUpstream });
}

export async function gitDeleteRemoteBranch(root: string, remote: string, name: string): Promise<CommandResult> {
  if (!isTauri()) return ok(`Deleted remote branch ${remote}/${name}`);
  return invoke<CommandResult>('git_delete_remote_branch', { root, remote, name });
}

export async function gitRemotes(root: string): Promise<RemoteEntry[]> {
  if (!isTauri()) return demoRemotes;
  return invoke<RemoteEntry[]>('git_remotes', { root });
}

export async function fsRevealEntry(root: string, rel: string): Promise<void> {
  if (!isTauri()) return;
  return invoke('fs_reveal_entry', { root, rel });
}

/** 用系统默认浏览器打开本地文件 */
export async function openInDefault(root: string, rel: string): Promise<void> {
  if (!isTauri()) return;
  await invoke('open_in_default', { root, rel });
}

/** 用禁用网页安全策略的独立浏览器实例打开本地文件（需先经用户确认） */
export async function openInCrossBrowser(root: string, rel: string): Promise<void> {
  if (!isTauri()) return;
  await invoke('open_in_cross_browser', { root, rel });
}

/** 启动一个禁用网页安全策略的独立空白浏览器实例 */
export async function openCrossBrowserBlank(): Promise<void> {
  if (!isTauri()) return;
  await invoke('open_cross_browser_blank');
}

export async function openTerminal(root: string): Promise<CommandResult> {
  if (!isTauri()) return ok('terminal demo');
  return invoke<CommandResult>('open_terminal', { root });
}

export async function openExternal(url: string): Promise<void> {
  if (!isTauri()) {
    window.open(url, '_blank', 'noopener,noreferrer');
    return;
  }
  await invoke('open_url', { url });
}

export async function openDetachedWindow(
  kind: 'workspace' | 'file',
  root: string,
  path?: string,
): Promise<void> {
  if (!isTauri()) {
    const params = new URLSearchParams({ demo: '1', detached: kind });
    if (path) params.set('path', path);
    window.open(`${window.location.pathname}?${params.toString()}`, '_blank', 'width=980,height=760');
    return;
  }
  return invoke('open_detached_window', { kind, root, path: path ?? null });
}

export async function getWindowContext(): Promise<WindowContext | null> {
  if (!isTauri()) {
    const params = new URLSearchParams(window.location.search);
    const kind = params.get('detached');
    if (kind !== 'workspace' && kind !== 'file') return null;
    return { kind, root: DEMO_ROOT, path: params.get('path') || undefined };
  }
  return invoke<WindowContext | null>('window_context');
}

export async function gitLog(
  root: string,
  scope: 'all' | 'current',
  limit = 200,
  skip = 0,
): Promise<GitLogResult> {
  if (!isTauri()) {
    const all = demoLog(scope);
    return { commits: all.slice(skip, skip + limit), total: all.length, error: undefined };
  }
  return invoke<GitLogResult>('git_log', { root, scope, limit, skip });
}

export async function gitCommitDetail(root: string, sha: string): Promise<GitCommitDetail> {
  if (!isTauri()) return demoCommitDetail(sha);
  return invoke<GitCommitDetail>('git_commit_detail', { root, sha });
}

export async function openFolderDialog(): Promise<string | null> {
  if (!isTauri()) return DEMO_ROOT;
  const selected = await openDialog({
    directory: true,
    multiple: false,
    title: '打开文件夹',
  });
  return typeof selected === 'string' ? selected : null;
}

export interface PathKindResult {
  exists: boolean;
  isDir: boolean;
}

export async function pathKind(path: string): Promise<PathKindResult> {
  if (!isTauri()) return { exists: true, isDir: false };
  return invoke<PathKindResult>('path_kind', { path });
}

/** 冷启动时由系统（拖到 Dock 图标 / 打开方式）传入的本地路径 */
export async function getOpenedPaths(): Promise<string[]> {
  if (!isTauri()) return [];
  return invoke<string[]>('opened_paths');
}

export async function openFileDialog(): Promise<string | null> {
  if (!isTauri()) return `${DEMO_ROOT}/README.md`;
  const selected = await openDialog({
    directory: false,
    multiple: false,
    title: '打开文件',
  });
  return typeof selected === 'string' ? selected : null;
}

const SESSION_KEY = 'gits.session';

export async function loadSession(): Promise<SessionState> {
  if (!isTauri()) {
    try {
      return JSON.parse(localStorage.getItem(SESSION_KEY) || '') as SessionState;
    } catch {
      return { recent: [] };
    }
  }
  return invoke<SessionState>('load_session');
}

export async function saveSession(session: SessionState): Promise<void> {
  if (!isTauri()) {
    localStorage.setItem(SESSION_KEY, JSON.stringify(session));
    return;
  }
  await invoke('save_session', { session });
}

/** 读取系统剪贴板（走原生实现，绕开 WebView 的剪贴板权限限制） */
export async function readClipboardText(): Promise<string> {
  if (!isTauri()) {
    try {
      return await navigator.clipboard.readText();
    } catch {
      return '';
    }
  }
  return invoke<string>('clipboard_read_text');
}

export async function writeClipboardText(text: string): Promise<void> {
  if (!isTauri()) {
    await navigator.clipboard.writeText(text).catch(() => undefined);
    return;
  }
  await invoke('clipboard_write_text', { text });
}
