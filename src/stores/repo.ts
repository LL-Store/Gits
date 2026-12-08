import { create } from 'zustand';
import type {
  BranchEntry,
  ChangeEntry,
  DirEntry,
  FileContent,
  RemoteEntry,
  SyncState,
} from '@/types';
import {
  isTauri,
  gitBranches,
  gitStatus,
  gitSyncState,
  gitVersion,
  listDir,
  loadSession,
  readFile,
  saveSession,
  gitRemotes,
} from '@/lib/api';
import { DEMO_ROOT } from '@/lib/demo';
import { useEditorStore } from '@/stores/editor';
import { useUiStore } from '@/stores/ui';

export interface Workspace {
  path: string;
  root: string;
  name: string;
  isRepo: boolean;
  branch: string;
  hasUpstream: boolean;
  compareRef?: string;
  ahead: number;
  behind: number;
  entries: ChangeEntry[];
  branches: BranchEntry[];
  remotes: RemoteEntry[];
  error?: string;
}

interface RepoState {
  status: 'empty' | 'loading' | 'ready' | 'error';
  workspace: Workspace | null;
  tree: Record<string, DirEntry[]>;
  loadingDirs: Record<string, boolean>;
  expanded: Record<string, boolean>;
  selectedPath: string | null;
  selection: 'diff' | 'file' | null;
  diff: string;
  file: FileContent | null;
  fileLoading: boolean;
  recent: string[];
  gitVersionText: string;
  syncState: SyncState | null;
  bootstrap: (options?: { restoreSession?: boolean }) => Promise<void>;
  openWorkspace: (path: string) => Promise<void>;
  removeRecent: (path: string) => void;
  refresh: (options?: { silent?: boolean }) => Promise<void>;
  refreshSync: () => Promise<void>;
  loadDir: (rel: string) => Promise<void>;
  reloadTree: (invalidated?: string[], options?: { silent?: boolean }) => Promise<void>;
  collapseAllDirs: () => void;
  expandAllDirs: () => Promise<void>;
  treeHasExpandedDirs: () => boolean;
  toggleDir: (rel: string) => Promise<void>;
  selectFile: (path: string) => Promise<void>;
  closeWorkspace: () => Promise<void>;
}

function baseName(path: string): string {
  const clean = path.replace(/\/+$/, '');
  return clean.split('/').filter(Boolean).pop() || clean || '根目录';
}

let sessionPersistenceEnabled = true;

export function setSessionPersistence(enabled: boolean): void {
  sessionPersistenceEnabled = enabled;
}

function persistSnapshot(state: Pick<RepoState, 'workspace' | 'recent'>): void {
  if (!sessionPersistenceEnabled) return;
  void saveSession({
    lastWorkspace: state.workspace?.path,
    lastView: useUiStore.getState().view,
    recent: state.recent,
  });
}

function push(record: Parameters<ReturnType<typeof useUiStore.getState>['pushCommand']>[0]): void {
  useUiStore.getState().pushCommand(record);
}

export const useRepoStore = create<RepoState>()((set, get) => ({
  status: 'empty',
  workspace: null,
  tree: {},
  loadingDirs: {},
  expanded: {},
  selectedPath: null,
  selection: null,
  diff: '',
  file: null,
  fileLoading: false,
  recent: [],
  gitVersionText: '',
  syncState: null,

  bootstrap: async (options) => {
    const restoreSession = options?.restoreSession !== false;
    const session = restoreSession ? await loadSession() : { recent: [] };
    const recent = Array.isArray(session.recent) ? session.recent.slice(0, 10) : [];
    set({ recent });

    const version = await gitVersion();
    set({
      gitVersionText: version.stdout.trim() || version.stderr.trim() || '未检测到 Git',
    });

    const params = new URLSearchParams(window.location.search);
    const demo = params.get('demo') === '1';
    if (demo && !isTauri()) {
      await get().openWorkspace(DEMO_ROOT);
      return;
    }

    if (restoreSession && session.lastWorkspace) {
      await get().openWorkspace(session.lastWorkspace);
    }
  },

  openWorkspace: async (path) => {
    const current = get().workspace;
    if (current && current.path === path) {
      if (current.isRepo) await get().refresh();
      else await get().reloadTree();
      useUiStore.getState().setView('workspace');
      return;
    }
    set({ status: 'loading', file: null, diff: '', selection: null, selectedPath: null });
    const statusResult = await gitStatus(path);
    const root = statusResult.root || path;

    push({
      command: `git -C "${path}" rev-parse --show-toplevel`,
      note: '确认当前文件夹是不是 Git 仓库',
      status: statusResult.isRepo ? 'ok' : 'info',
      detail: statusResult.isRepo ? root : '不是 Git 仓库，按普通文件夹打开',
    });

    let rootEntries: DirEntry[];
    try {
      rootEntries = await listDir(root, '');
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      set({ status: 'error', workspace: null });
      push({
        command: `ls "${root}"`,
        note: '读取文件夹内容',
        status: 'fail',
        detail: message,
      });
      useUiStore.getState().showToast(`无法打开文件夹：${message}`, 'fail');
      return;
    }

    let branches: BranchEntry[] = [];
    let remotes: RemoteEntry[] = [];
    let syncState: SyncState | null = null;
    if (statusResult.isRepo) {
      [branches, remotes, syncState] = await Promise.all([
        gitBranches(root),
        gitRemotes(root),
        gitSyncState(root),
      ]);
      push({
        command: 'git status --porcelain=v2 --branch -z',
        note: '读取分支、ahead/behind 与工作区状态',
        status: statusResult.error ? 'fail' : 'ok',
        detail: statusResult.error,
      });
    }

    const recent = [path, ...get().recent.filter((item) => item !== path)].slice(0, 10);
    const workspace: Workspace = {
      path,
      root,
      name: baseName(root),
      isRepo: statusResult.isRepo,
      branch: statusResult.branch,
      hasUpstream: statusResult.hasUpstream,
      compareRef: statusResult.compareRef,
      ahead: statusResult.ahead,
      behind: statusResult.behind,
      entries: statusResult.entries,
      branches,
      remotes,
      error: statusResult.error,
    };

    set({
      status: 'ready',
      workspace,
      tree: { '': rootEntries },
      loadingDirs: {},
      expanded: { '': true },
      recent,
      syncState,
    });
    useUiStore.getState().setView('workspace');
    persistSnapshot({ workspace, recent });
  },

  removeRecent: (path) => {
    const recent = get().recent.filter((item) => item !== path);
    if (recent.length === get().recent.length) return;
    set({ recent });
    persistSnapshot({ workspace: get().workspace, recent });
  },

  refresh: async (options) => {
    const workspace = get().workspace;
    if (!workspace) return;
    if (!workspace.isRepo) {
      if (!options?.silent) useUiStore.getState().showToast('当前文件夹不是 Git 仓库，没有可刷新的 Git 状态', 'info');
      return;
    }

    const statusResult = await gitStatus(workspace.path);
    const root = statusResult.root || workspace.root;
    const [branches, remotes, syncState] = await Promise.all([
      gitBranches(root),
      gitRemotes(root),
      gitSyncState(root),
    ]);
    if (!options?.silent) {
      push({
        command: 'git status --porcelain=v2 --branch -z',
        note: '刷新分支、ahead/behind 与工作区状态',
        status: statusResult.error ? 'fail' : 'ok',
        detail: statusResult.error,
      });
    }

    const next: Workspace = {
      ...workspace,
      root,
      name: baseName(root),
      isRepo: statusResult.isRepo,
      branch: statusResult.branch,
      hasUpstream: statusResult.hasUpstream,
      compareRef: statusResult.compareRef,
      ahead: statusResult.ahead,
      behind: statusResult.behind,
      entries: statusResult.entries,
      branches,
      remotes,
      error: statusResult.error,
    };
    set({ workspace: next, syncState });

    const selectedPath = get().selectedPath;
    const current = selectedPath ? next.entries.find((entry) => entry.path === selectedPath) : undefined;
    if (selectedPath && !current) {
      set({ selectedPath: null, selection: null, diff: '', file: null });
    }
  },

  refreshSync: async () => {
    const workspace = get().workspace;
    if (!workspace?.isRepo) {
      set({ syncState: null });
      return;
    }
    const syncState = await gitSyncState(workspace.root);
    set({ syncState });
  },

  loadDir: async (rel) => {
    const workspace = get().workspace;
    if (!workspace) return;
    if (get().tree[rel]) return;
    set((state) => ({ loadingDirs: { ...state.loadingDirs, [rel]: true } }));
    try {
      const entries = await listDir(workspace.root, rel);
      set((state) => ({ tree: { ...state.tree, [rel]: entries } }));
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      useUiStore.getState().showToast(`读取目录失败：${message}`, 'fail');
    } finally {
      set((state) => ({ loadingDirs: { ...state.loadingDirs, [rel]: false } }));
    }
  },

  reloadTree: async (invalidated = [], options) => {
    const workspace = get().workspace;
    if (!workspace) return;
    const expandedBefore = get().expanded;
    const expanded = { '': true } as Record<string, boolean>;
    const tree: Record<string, DirEntry[]> = { '': await listDir(workspace.root, '') };
    for (const path of Object.keys(expandedBefore)) {
      if (!path || !expandedBefore[path]) continue;
      try {
        tree[path] = await listDir(workspace.root, path);
        expanded[path] = true;
      } catch {
        // 目录已在文件操作中被删除，收起即可。
      }
    }

    const selectedPath = get().selectedPath;
    const removed = !!selectedPath && invalidated.some((path) => selectedPath === path || selectedPath.startsWith(`${path}/`));
    set({
      tree,
      expanded,
      loadingDirs: {},
      ...(removed ? { selectedPath: null, selection: null, diff: '', file: null } : {}),
    });
    if (workspace.isRepo) await get().refresh(options);
  },

  collapseAllDirs: () => {
    set({ expanded: { '': true } });
  },

  treeHasExpandedDirs: () => {
    const { expanded } = get();
    return Object.keys(expanded).some((path) => !!path && expanded[path]);
  },

  expandAllDirs: async () => {
    if (!get().workspace) return;
    // 逐个目录向下展开，最多展开 400 个目录，避免超大仓库一次性拉满。
    const expanded: Record<string, boolean> = { '': true };
    set({ expanded });
    const queue: string[] = [''];
    let opened = 0;
    while (queue.length && opened < 400) {
      const dir = queue.shift() as string;
      if (!get().tree[dir]) await get().loadDir(dir);
      const entries = get().tree[dir] ?? [];
      let changed = false;
      for (const entry of entries) {
        if (!entry.isDir) continue;
        if (entry.name === '.git') continue;
        if (!expanded[entry.path]) {
          expanded[entry.path] = true;
          changed = true;
          opened += 1;
        }
        queue.push(entry.path);
      }
      if (changed) set({ expanded: { ...expanded } });
    }
  },

  toggleDir: async (rel) => {
    const open = !get().expanded[rel];
    set((state) => ({ expanded: { ...state.expanded, [rel]: open } }));
    if (open) await get().loadDir(rel);
  },

  selectFile: async (path) => {
    const workspace = get().workspace;
    if (!workspace) return;
    set({
      selectedPath: path,
      selection: 'file',
      fileLoading: true,
      diff: '',
      file: null,
    });
    try {
      const file = await readFile(workspace.root, path);
      set({ file, fileLoading: false });
      useEditorStore.getState().openFile(file, workspace.root);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      set({ fileLoading: false });
      useUiStore.getState().showToast(`打开文件失败：${message}`, 'fail');
    }
  },

  closeWorkspace: async () => {
    set({
      status: 'empty',
      workspace: null,
      tree: {},
      expanded: {},
      selectedPath: null,
      selection: null,
      diff: '',
      file: null,
      syncState: null,
    });
    useEditorStore.getState().reset();
    useUiStore.getState().setView('workspace');
    persistSnapshot({ workspace: null, recent: get().recent });
  },
}));