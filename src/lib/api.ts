import { invoke } from '@tauri-apps/api/core';
import { open as openDialog } from '@tauri-apps/plugin-dialog';
import type {
  BranchEntry,
  CommandResult,
  DirEntry,
  FileContent,
  FileWriteResult,
  GitStatus,
  RemoteEntry,
  SessionState,
  SyncState,
  WindowContext,
} from '@/types';
import { DEMO_ROOT, demoBranches, demoListDir, demoReadFile, demoRemotes, demoStatus } from '@/lib/demo';

export const isTauri = (): boolean => typeof window !== 'undefined' && !!window.__TAURI_INTERNALS__;

const ok = (stdout: string): CommandResult => ({ ok: true, code: 0, stdout, stderr: '' });

export async function gitVersion(): Promise<CommandResult> {
  if (!isTauri()) return ok('git version 2.50.1');
  return invoke<CommandResult>('git_version');
}

export async function gitStatus(path: string): Promise<GitStatus> {
  if (!isTauri()) return demoStatus;
  return invoke<GitStatus>('git_status', { path });
}

export async function listDir(root: string, rel: string): Promise<DirEntry[]> {
  if (!isTauri()) return demoListDir(rel);
  return invoke<DirEntry[]>('list_dir', { root, rel });
}

export async function readFile(root: string, rel: string): Promise<FileContent> {
  if (!isTauri()) return demoReadFile(rel);
  return invoke<FileContent>('read_file', { root, rel });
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

export async function gitBranches(path: string): Promise<BranchEntry[]> {
  if (!isTauri()) return demoBranches;
  return invoke<BranchEntry[]>('git_branches', { path });
}

export async function gitRemotes(path: string): Promise<RemoteEntry[]> {
  if (!isTauri()) return demoRemotes;
  return invoke<RemoteEntry[]>('git_remotes', { path });
}

export async function gitSyncState(path: string): Promise<SyncState> {
  if (!isTauri()) {
    return {
      hasUpstream: demoStatus.hasUpstream,
      upstream: `origin/${demoStatus.branch}`,
      ahead: demoStatus.ahead,
      behind: demoStatus.behind,
      fastForward: demoStatus.behind > 0,
      operation: 'none',
      conflicts: [],
    };
  }
  return invoke<SyncState>('git_sync_state', { path });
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

export async function openFileDialog(): Promise<string | null> {
  if (!isTauri()) return `${DEMO_ROOT}/README.md`;
  const selected = await openDialog({
    directory: false,
    multiple: false,
    title: '打开文件',
  });
  return typeof selected === 'string' ? selected : null;
}

export async function fsRevealEntry(root: string, rel: string): Promise<void> {
  if (!isTauri()) return;
  return invoke('fs_reveal_entry', { root, rel });
}

export async function writeFile(
  root: string,
  rel: string,
  content: string,
  mtime?: number,
): Promise<FileWriteResult> {
  if (!isTauri()) {
    return { mtime: Date.now(), conflict: false };
  }
  return invoke<FileWriteResult>('fs_write_file', { root, rel, content, mtime: mtime ?? null });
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