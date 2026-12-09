import { create } from 'zustand';
import type { PullPrompt } from '@/components/PullDialog';
import { gitFetch, gitPull, gitPush, gitPushForce, gitSyncState, isTauri } from '@/lib/api';
import { isAuthFailure } from '@/lib/remote-errors';
import { useRepoStore } from '@/stores/repo';
import { useSettingsStore } from '@/stores/settings';
import { useUiStore } from '@/stores/ui';
import type { CommandResult, PullStrategy } from '@/types';

export interface PullOptions {
  strategy: PullStrategy;
  remote?: string;
  branch?: string;
  setUpstream: boolean;
}

type Busy = 'fetch' | 'pull' | 'push' | 'force' | 'sync' | null;

interface SyncStore {
  busy: Busy;
  prompt: PullPrompt | null;
  closePrompt: () => void;
  fetchRemote: () => Promise<void>;
  pull: () => Promise<void>;
  performPull: (options: PullOptions) => Promise<void>;
  push: (force?: boolean) => Promise<void>;
  sync: () => Promise<void>;
}

function log(command: string, note: string, result: CommandResult): void {
  useUiStore.getState().pushCommand({
    command,
    note,
    status: result.ok ? 'ok' : 'fail',
    detail: result.ok
      ? (result.stdout || '完成').trim().slice(0, 220)
      : (result.stderr || result.stdout || '未知错误').trim().slice(0, 220),
  });
}

function logError(command: string, note: string, message: string): void {
  useUiStore.getState().pushCommand({ command, note, status: 'fail', detail: message.slice(0, 220) });
}

function toast(text: string, tone: 'ok' | 'fail' | 'info' = 'info'): void {
  useUiStore.getState().showToast(text, tone);
}

function fail(prefix: string, detail: string, command?: string): void {
  // 报错常驻，只有用户主动关闭才消失（toast 只留给成功提示）。
  useUiStore.getState().pushIssue({ title: prefix, detail: detail || '未知错误', command });
  if (isAuthFailure(detail)) {
    useUiStore.getState().openInfo('auth');
  }
}

function remoteBranches(): string[] {
  const workspace = useRepoStore.getState().workspace;
  return (workspace?.branches ?? [])
    .filter((item) => item.kind === 'remote')
    .map((item) => item.name);
}

export const useSyncStore = create<SyncStore>((set, get) => ({
  busy: null,
  prompt: null,
  closePrompt: () => set({ prompt: null }),

  fetchRemote: async () => {
    const workspace = useRepoStore.getState().workspace;
    if (!workspace?.isRepo || get().busy) return;
    set({ busy: 'fetch' });
    try {
      const result = await gitFetch(workspace.root);
      log('git fetch --all --prune', '抓取全部远程引用', result);
      if (!result.ok) {
        fail('抓取失败', result.stderr || result.stdout, 'git fetch --all --prune');
        return;
      }
      await useRepoStore.getState().refresh();
      toast('已抓取远程引用', 'ok');
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      logError('git fetch --all --prune', '抓取全部远程引用', message);
      fail('抓取失败', message, 'git fetch --all --prune');
    } finally {
      set({ busy: null });
    }
  },

  performPull: async (options) => {
    const workspace = useRepoStore.getState().workspace;
    if (!workspace?.isRepo) return;
    const target = options.remote && options.branch ? ` ${options.remote} ${options.branch}` : '';
    const command = `git pull --${options.strategy}${target}`;
    const label = options.strategy === 'rebase' ? '变基' : options.strategy === 'merge' ? '合并' : '快进';
    set({ busy: 'pull', prompt: null });
    try {
      const result = await gitPull(workspace.root, options.strategy, options.remote, options.branch, options.setUpstream);
      log(command, `${label}拉取当前分支`, result);
      await useRepoStore.getState().refresh();
      if (result.ok) {
        toast(`已${label}拉取${options.setUpstream ? '，并设置上游' : ''}`, 'ok');
        return;
      }
      const next = useRepoStore.getState().syncState;
      if (next && next.operation !== 'none' && next.conflicts.length > 0) {
        toast(`拉取产生 ${next.conflicts.length} 个冲突，请在冲突条处理`, 'fail');
      } else {
        fail('拉取失败', result.stderr || result.stdout, command);
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      logError(command, `${label}拉取当前分支`, message);
      fail('拉取失败', message, command);
    } finally {
      set({ busy: null });
    }
  },

  pull: async () => {
    const workspace = useRepoStore.getState().workspace;
    const syncState = useRepoStore.getState().syncState;
    if (!workspace?.isRepo || get().busy) return;
    const remotes = workspace.remotes ?? [];
    if (remotes.length === 0) {
      toast('这个仓库还没有配置远程', 'info');
      return;
    }
    if (syncState && syncState.operation !== 'none') {
      toast('先完成或中止当前的合并/变基，再拉取', 'fail');
      return;
    }
    if (isTauri() && workspace.entries.some((entry) => !entry.ignored)) {
      toast('工作区有未提交更改，先提交或暂存后再拉取', 'fail');
      return;
    }

    const pullStrategy = useSettingsStore.getState().pullStrategy;
    set({ busy: 'fetch' });
    try {
      const fetched = await gitFetch(workspace.root);
      log('git fetch --all --prune', '拉取前先抓取远程引用', fetched);
      if (!fetched.ok) {
        fail('抓取失败', fetched.stderr || fetched.stdout, 'git fetch --all --prune');
        return;
      }
      const sync = await gitSyncState(workspace.root);
      await useRepoStore.getState().refreshSync();
      set({ busy: null });

      const promptBase = {
        ahead: sync.ahead,
        behind: sync.behind,
        branch: workspace.branch,
        remotes,
        remoteBranches: remoteBranches(),
      };

      if (!sync.hasUpstream) {
        set({ prompt: { mode: 'no-upstream', ...promptBase } });
        return;
      }
      if (sync.behind === 0) {
        toast(sync.ahead > 0 ? `本地领先 ${sync.ahead} 个提交，可以直接推送` : '已经是最新，无需拉取', 'info');
        return;
      }
      if (sync.ahead > 0) {
        if (pullStrategy === 'rebase' || pullStrategy === 'merge') {
          await get().performPull({ strategy: pullStrategy, setUpstream: false });
        } else {
          set({ prompt: { mode: 'diverged', ...promptBase } });
        }
        return;
      }
      await get().performPull({ strategy: 'ff-only', setUpstream: false });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      toast(`拉取前检查失败：${message}`, 'fail');
      set({ busy: null });
    }
  },

  push: async (force = false) => {
    const workspace = useRepoStore.getState().workspace;
    if (!workspace?.isRepo || get().busy) return;
    const remotes = workspace.remotes ?? [];
    if (remotes.length === 0) {
      toast('这个仓库还没有配置远程', 'info');
      return;
    }
    const command = force ? 'git push --force-with-lease' : 'git push';
    const note = force ? '强制推送当前分支（--force-with-lease）' : '推送当前分支到上游';
    set({ busy: force ? 'force' : 'push' });
    try {
      const result = force ? await gitPushForce(workspace.root) : await gitPush(workspace.root);
      log(command, note, result);
      await useRepoStore.getState().refresh();
      if (!result.ok) {
        const detail = result.stderr || result.stdout || '未知错误';
        fail('推送失败', detail, command);
        return;
      }
      toast(force ? '已强制推送（--force-with-lease）' : '已推送当前分支', 'ok');
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      logError(command, note, message);
      fail('推送失败', message, command);
    } finally {
      set({ busy: null });
    }
  },

  sync: async () => {
    const workspace = useRepoStore.getState().workspace;
    if (!workspace?.isRepo || get().busy) return;
    // 不要在整个流程外面占住 busy：pull/push 自己会检查并占用，否则它们会被这里直接return掉。
    await get().pull();
    const next = useRepoStore.getState().syncState;
    if (next && next.operation === 'none' && next.ahead > 0) {
      await get().push(false);
    }
  },
}));
