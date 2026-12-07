import { invoke } from '@tauri-apps/api/core';
import { open as openDialog } from '@tauri-apps/plugin-dialog';
import type { CommandResult, GitStatus } from '@/types';
import { DEMO_ROOT, demoStatus } from '@/lib/demo';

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