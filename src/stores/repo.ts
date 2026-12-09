import { create } from 'zustand';
import type {
  BranchEntry,
  ChangeEntry,
  CommandResult,
  DirEntry,
  FileContent,
  GitStatus,
  RemoteEntry,
  SyncState,
} from '@/types';
import {
  isTauri,
  gitBranches,
  gitCommit,
  gitCreateBranch,
  gitDeleteBranch,
  gitMergeBranch,
  gitDeleteRemoteBranch,
  gitRenameBranch,
  gitDiff,
  gitDiscard,
  gitPushBranch,
  gitRebase,
  gitSyncState,
  gitResolveConflict,
  gitOperationContinue,
  gitOperationAbort,
  gitRemotes,
  gitStage,
  gitStatus,
  gitUnstage,
  fsCreateDir,
  fsCreateFile,
  fsDeleteEntry,
  fsCopyEntry,
  fsRenameEntry,
  gitSwitchBranch,
  gitVersion,
  listDir,
  loadSession,
  readFile,
  saveSession,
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
  diffStaged: boolean;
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
  createFileEntry: (parent: string, name: string) => Promise<boolean>;
  createFolderEntry: (parent: string, name: string) => Promise<boolean>;
  renameEntry: (entry: DirEntry, name: string) => Promise<boolean>;
  moveEntry: (entry: DirEntry, target: string) => Promise<boolean>;
  copyEntry: (entry: DirEntry, target: string) => Promise<boolean>;
  deleteEntry: (entry: DirEntry, permanent?: boolean) => Promise<boolean>;
  toggleDir: (rel: string) => Promise<void>;
  selectFile: (path: string) => Promise<void>;
  selectChange: (entry: ChangeEntry) => Promise<void>;
  stagePaths: (paths: string[]) => Promise<CommandResult>;
  unstagePaths: (paths: string[]) => Promise<CommandResult>;
  discardPaths: (paths: string[]) => Promise<CommandResult>;
  commitChanges: (message: string, identity?: { name: string; email: string }) => Promise<CommandResult>;
  switchBranch: (name: string) => Promise<void>;
  createBranch: (name: string, start?: string, checkout?: boolean) => Promise<CommandResult>;
  renameBranch: (oldName: string, newName: string) => Promise<CommandResult>;
  deleteBranch: (name: string, force?: boolean) => Promise<CommandResult>;
  mergeBranch: (name: string) => Promise<CommandResult>;
  rebaseBranch: (name: string) => Promise<CommandResult>;
  pushBranch: (remote: string, source: string, target: string, setUpstream?: boolean) => Promise<CommandResult>;
  deleteRemoteBranch: (remote: string, branch: string) => Promise<CommandResult>;
  resolveConflict: (path: string, side: 'ours' | 'theirs') => Promise<CommandResult>;
  continueSync: () => Promise<CommandResult>;
  abortSync: () => Promise<CommandResult>;
  closeWorkspace: () => Promise<void>;
}

function quoteArg(value: string): string {
  return /[^A-Za-z0-9_./@-]/.test(value) ? `"${value.replace(/"/g, '\\"')}"` : value;
}

/** 常驻报错：git 命令失败时把原文留在界面上，只有用户主动关闭才消失。 */
function reportFailure(title: string, detail: string, command?: string): void {
  useUiStore.getState().pushIssue({ title, detail: detail || '未知错误', command });
}

function failResult(message: string): CommandResult {
  return { ok: false, code: -1, stdout: '', stderr: message };
}

function baseName(path: string): string {
  const clean = path.replace(/\/+$/, '');
  return clean.split('/').filter(Boolean).pop() || clean || '根目录';
}


function operationLabel(operation: string): string {
  if (operation === 'merge') return '合并';
  if (operation === 'rebase') return '变基';
  if (operation === 'cherry-pick') return '拣选';
  if (operation === 'revert') return '还原';
  return '操作';
}

let sessionPersistenceEnabled = true;

export function setSessionPersistence(enabled: boolean): void {
  sessionPersistenceEnabled = enabled;
}

function persistSnapshot(state: Pick<RepoState, 'recent'>): void {
  if (!sessionPersistenceEnabled) return;
  void saveSession({
    lastView: useUiStore.getState().view,
    recent: state.recent,
  });
}

function push(record: Parameters<ReturnType<typeof useUiStore.getState>['pushCommand']>[0]): void {
  useUiStore.getState().pushCommand(record);
}

type RepoSet = (partial: Partial<RepoState>) => void;

async function loadResolved(
  get: () => RepoState,
  set: RepoSet,
  path: string,
  mode: 'repo' | 'folder',
  statusResult: GitStatus,
  root: string,
): Promise<void> {
  useEditorStore.getState().reset();
  set({ status: 'loading', file: null, diff: '', diffStaged: false, selection: null, selectedPath: null });

  const isRepo = mode === 'repo' && statusResult.isRepo;

  push({
    command: `git -C "${path}" rev-parse --show-toplevel`,
    note: '确认当前文件夹是不是 Git 仓库',
    status: isRepo ? 'ok' : 'info',
    detail: isRepo ? root : '不是 Git 仓库，按普通文件夹打开',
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
  if (isRepo) {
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
    isRepo,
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
  persistSnapshot({ recent });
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
  diffStaged: false,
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
      const diffPath = params.get('diff');
      if (diffPath) {
        const entry = get().workspace?.entries.find((item) => item.path === diffPath);
        if (entry) await get().selectChange(entry);
      }
      return;
    }

    // 启动时不自动恢复上次打开的项目，停留在欢迎/空态；最近打开列表仍保留供手动进入。
  },

  openWorkspace: async (path) => {
    const current = get().workspace;
    if (current && current.path === path) {
      if (current.isRepo) await get().refresh();
      else await get().reloadTree();
      useUiStore.getState().setView('workspace');
      return;
    }
    const dirtyCount = useEditorStore.getState().tabs.filter((tab) => tab.dirty).length;
    if (dirtyCount > 0) {
      useUiStore.getState().requestConfirm({
        title: '切换工作区？',
        message: `当前还有 ${dirtyCount} 个标签未保存，切换后这些修改会丢失。`,
        confirmLabel: '放弃修改并切换',
        danger: true,
        onConfirm: () => {
          useEditorStore.getState().reset();
          useUiStore.getState().closeConfirm();
          void get().openWorkspace(path);
        },
      });
      return;
    }

    const statusResult = await gitStatus(path);
    const repoRoot = statusResult.root || path;
    const normalize = (value: string) => value.replace(/\/+$/, '');
    const nestedRepo =
      statusResult.isRepo && !!statusResult.root && normalize(statusResult.root) !== normalize(path);

    if (nestedRepo) {
      useUiStore.getState().requestConfirm({
        title: '选择打开方式',
        message: '发现当前文件夹存在于一个仓库中，选择打开方式？',
        confirmLabel: '仅打开当前文件夹',
        secondary: {
          label: '作为仓库打开',
          onSelect: () => {
            useUiStore.getState().closeConfirm();
            void loadResolved(get, set, path, 'repo', statusResult, repoRoot);
          },
        },
        onConfirm: () => {
          useUiStore.getState().closeConfirm();
          void loadResolved(get, set, path, 'folder', statusResult, path);
        },
      });
      return;
    }

    const mode = statusResult.isRepo ? 'repo' : 'folder';
    await loadResolved(get, set, path, mode, statusResult, repoRoot);
  },

  removeRecent: (path) => {
    const recent = get().recent.filter((item) => item !== path);
    if (recent.length === get().recent.length) return;
    set({ recent });
    persistSnapshot({ recent });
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
      set({ selectedPath: null, selection: null, diff: '', diffStaged: false, file: null });
    } else if (current && get().selection === 'diff') {
      void get().selectChange(current);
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

  resolveConflict: async (path, side) => {
    const workspace = get().workspace;
    if (!workspace) {
      return failResult('没有打开工作区');
    }
    const command = `git checkout --${side} -- ${quoteArg(path)} && git add -- ${quoteArg(path)}`;
    const result = await gitResolveConflict(workspace.root, path, side);
    push({
      command,
      note: side === 'ours' ? `冲突文件使用当前版本：${path}` : `冲突文件使用对方版本：${path}`,
      status: result.ok ? 'ok' : 'fail',
      detail: result.ok ? undefined : result.stderr,
    });
    if (!result.ok) {
      reportFailure('标记冲突已解决失败', result.stderr.trim() || '解决冲突失败');
    }
    await get().refresh();
    return result;
  },

  continueSync: async () => {
    const workspace = get().workspace;
    if (!workspace) {
      return failResult('没有打开工作区');
    }
    const operation = get().syncState?.operation ?? 'none';
    const command =
      operation === 'rebase'
        ? 'git -c core.editor=true rebase --continue'
        : operation === 'merge'
          ? 'git commit --no-edit'
          : `git ${operation} --continue`;
    const result = await gitOperationContinue(workspace.root);
    push({
      command,
      note: `继续${operationLabel(operation)}`,
      status: result.ok ? 'ok' : 'fail',
      detail: result.ok ? undefined : result.stderr,
    });
    if (result.ok) {
      useUiStore.getState().showToast(`已完成${operationLabel(operation)}`, 'ok');
    } else {
      reportFailure(`继续${operationLabel(operation)}失败`, result.stderr.trim());
    }
    await get().refresh();
    return result;
  },

  abortSync: async () => {
    const workspace = get().workspace;
    if (!workspace) {
      return failResult('没有打开工作区');
    }
    const operation = get().syncState?.operation ?? 'none';
    const command = `git ${operation} --abort`;
    const result = await gitOperationAbort(workspace.root);
    push({
      command,
      note: `中止${operationLabel(operation)}，恢复到操作前`,
      status: result.ok ? 'ok' : 'fail',
      detail: result.ok ? undefined : result.stderr,
    });
    if (result.ok) {
      useUiStore.getState().showToast(`已中止${operationLabel(operation)}`, 'ok');
    } else {
      reportFailure(`中止${operationLabel(operation)}失败`, result.stderr.trim());
    }
    await get().refresh();
    return result;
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
      ...(removed ? { selectedPath: null, selection: null, diff: '', diffStaged: false, file: null } : {}),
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

  createFileEntry: async (parent, name) => {
    const workspace = get().workspace;
    if (!workspace) return false;
    const clean = name.trim();
    if (!clean || clean === '.git' || clean.includes('/') || clean.includes('\\')) {
      useUiStore.getState().showToast('文件名不能为空、不能是 .git，也不能包含路径分隔符', 'fail');
      return false;
    }
    const rel = parent ? `${parent}/${clean}` : clean;
    try {
      await fsCreateFile(workspace.root, rel);
      await get().reloadTree();
      await get().selectFile(rel);
      useUiStore.getState().showToast(`已新建文件 ${rel}`, 'ok');
      return true;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      useUiStore.getState().showToast(`新建文件失败：${message}`, 'fail');
      return false;
    }
  },

  createFolderEntry: async (parent, name) => {
    const workspace = get().workspace;
    if (!workspace) return false;
    const clean = name.trim();
    if (!clean || clean === '.git' || clean.includes('/') || clean.includes('\\')) {
      useUiStore.getState().showToast('文件夹名不能为空、不能是 .git，也不能包含路径分隔符', 'fail');
      return false;
    }
    const rel = parent ? `${parent}/${clean}` : clean;
    try {
      await fsCreateDir(workspace.root, rel);
      await get().reloadTree();
      useUiStore.getState().showToast(`已新建文件夹 ${rel}`, 'ok');
      return true;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      useUiStore.getState().showToast(`新建文件夹失败：${message}`, 'fail');
      return false;
    }
  },

  renameEntry: async (entry, name) => {
    const workspace = get().workspace;
    if (!workspace) return false;
    const clean = name.trim();
    if (!clean || clean === '.git' || clean.includes('/') || clean.includes('\\')) {
      useUiStore.getState().showToast('名称不能为空、不能是 .git，也不能包含路径分隔符', 'fail');
      return false;
    }
    const slash = entry.path.lastIndexOf('/');
    const parent = slash >= 0 ? entry.path.slice(0, slash) : '';
    const to = parent ? `${parent}/${clean}` : clean;
    if (to === entry.path) return false;
    try {
      await fsRenameEntry(workspace.root, entry.path, to);
      useEditorStore.getState().applyPathChange(entry.path, to, entry.isDir);
      await get().reloadTree([entry.path]);
      useUiStore.getState().showToast(`已重命名为 ${to}`, 'ok');
      return true;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      useUiStore.getState().showToast(`重命名失败：${message}`, 'fail');
      return false;
    }
  },

  moveEntry: async (entry, target) => {
    const workspace = get().workspace;
    if (!workspace) return false;
    const clean = target.trim().replace(/^\.\//, '');
    if (!clean || clean.startsWith('/') || clean.includes('\\') || clean.split('/').includes('..') || clean === '.git' || clean.startsWith('.git/')) {
      useUiStore.getState().showToast('目标必须是仓库内的相对路径，且不能包含 .. 或 .git', 'fail');
      return false;
    }
    if (clean === entry.path) return false;
    try {
      await fsRenameEntry(workspace.root, entry.path, clean);
      useEditorStore.getState().applyPathChange(entry.path, clean, entry.isDir);
      await get().reloadTree([entry.path]);
      useUiStore.getState().showToast(`已移动到 ${clean}`, 'ok');
      return true;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      useUiStore.getState().showToast(`移动失败：${message}`, 'fail');
      return false;
    }
  },

  copyEntry: async (entry, target) => {
    const workspace = get().workspace;
    if (!workspace) return false;
    const clean = target.trim().replace(/^\.\//, '');
    if (!clean || clean.startsWith('/') || clean.includes('\\') || clean.split('/').includes('..') || clean === '.git' || clean.startsWith('.git/')) {
      useUiStore.getState().showToast('目标必须是仓库内的相对路径，且不能包含 .. 或 .git', 'fail');
      return false;
    }
    try {
      await fsCopyEntry(workspace.root, entry.path, clean);
      await get().reloadTree([clean]);
      useUiStore.getState().showToast(`已复制到 ${clean}`, 'ok');
      return true;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      useUiStore.getState().showToast(`复制失败：${message}`, 'fail');
      return false;
    }
  },

  deleteEntry: async (entry, permanent = false) => {
    const workspace = get().workspace;
    if (!workspace) return false;
    const affected = useEditorStore.getState().tabs.filter((tab) => {
      if (tab.kind !== 'file') return false;
      return tab.path === entry.path || (entry.isDir && tab.path.startsWith(`${entry.path}/`));
    });
    if (affected.some((tab) => tab.dirty)) {
      useUiStore.getState().showToast('有未保存的标签涉及这个路径；先保存或关闭标签再删除', 'fail');
      return false;
    }
    try {
      await fsDeleteEntry(workspace.root, entry.path, permanent);
      useEditorStore.getState().closePath(entry.path, entry.isDir);
      await get().reloadTree([entry.path]);
      useUiStore.getState().showToast(permanent ? `已直接删除：${entry.path}` : `已移到回收站：${entry.path}`, 'ok');
      return true;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      useUiStore.getState().showToast(`删除失败：${message}`, 'fail');
      return false;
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
      diffStaged: false,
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

  selectChange: async (entry) => {
    const workspace = get().workspace;
    if (!workspace) return;
    if (entry.ignored) {
      useUiStore.getState().showToast('忽略文件不参与暂存、撤销与差异查看', 'info');
      return;
    }

    set({ selectedPath: entry.path, selection: 'diff', file: null, fileLoading: false, diffStaged: false });

    if (entry.untracked) {
      try {
        const file = await readFile(workspace.root, entry.path);
        set({ selection: 'file', file });
        useEditorStore.getState().openFile(file, workspace.root);
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        set({ diff: `未跟踪文件：${entry.path}\n\n${message}` });
      }
      return;
    }

    const staged = entry.staged && !entry.unstaged;
    const args = `git diff --no-ext-diff --unified=3${staged ? ' --cached' : ''} -- "${entry.path}"`;
    const result = await gitDiff(workspace.root, entry.path, staged);
    push({
      command: args,
      note: `查看 ${entry.path} 的${staged ? '已暂存' : '工作区'}差异`,
      status: result.ok ? 'ok' : 'fail',
      detail: result.stderr,
    });
    if (!result.ok) {
      reportFailure('读取差异失败', '详见右侧操作日志', 'git diff');
    }
    set({ diff: result.stdout || `（没有可显示的文本差异）\n${result.stderr}`.trim(), diffStaged: staged });
  },

  stagePaths: async (paths) => {
    const workspace = get().workspace;
    if (!workspace?.isRepo) return failResult('当前文件夹不是 Git 仓库');
    const result = await gitStage(workspace.root, paths);
    const label = paths.length === 1 ? paths[0] : paths.length ? `${paths.length} 项` : '全部更改';
    push({
      command: `git add -A${paths.length ? ` -- ${paths.map(quoteArg).join(' ')}` : ''}`,
      note: `暂存${label}`,
      status: result.ok ? 'ok' : 'fail',
      detail: result.stderr,
    });
    if (result.ok) {
      useUiStore.getState().showToast(`已暂存 ${label}`, 'ok');
      await get().refresh();
    } else {
      reportFailure('暂存失败', result.stderr.trim(), 'git add');
    }
    return result;
  },

  unstagePaths: async (paths) => {
    const workspace = get().workspace;
    if (!workspace?.isRepo) return failResult('当前文件夹不是 Git 仓库');
    const result = await gitUnstage(workspace.root, paths);
    const label = paths.length === 1 ? paths[0] : paths.length ? `${paths.length} 项` : '全部更改';
    push({
      command: `git restore --staged -- ${paths.length ? paths.map(quoteArg).join(' ') : '.'}`,
      note: `取消暂存${label}`,
      status: result.ok ? 'ok' : 'fail',
      detail: result.stderr,
    });
    if (result.ok) {
      useUiStore.getState().showToast(`已取消暂存 ${label}`, 'ok');
      await get().refresh();
    } else {
      reportFailure('取消暂存失败', result.stderr.trim(), 'git restore --staged');
    }
    return result;
  },

  discardPaths: async (paths) => {
    const workspace = get().workspace;
    if (!workspace?.isRepo) return failResult('当前文件夹不是 Git 仓库');
    const result = await gitDiscard(workspace.root, paths);
    const label = paths.length === 1 ? paths[0] : paths.length ? `${paths.length} 项` : '全部更改';
    push({
      command: `git restore --worktree -- ${paths.length ? paths.map(quoteArg).join(' ') : '.'}`,
      note: `撤销${label}的工作区更改`,
      status: result.ok ? 'ok' : 'fail',
      detail: result.stderr,
    });
    if (result.ok) {
      useUiStore.getState().showToast(`已撤销 ${label} 的工作区更改`, 'ok');
      await get().refresh();
    } else {
      reportFailure('撤销更改失败', result.stderr.trim(), 'git restore');
    }
    return result;
  },

  commitChanges: async (message, identity) => {
    const workspace = get().workspace;
    if (!workspace?.isRepo) return failResult('当前文件夹不是 Git 仓库');
    const clean = message.trim();
    if (!clean) return failResult('提交说明不能为空');
    const result = await gitCommit(workspace.root, clean, identity);
    const firstLine = clean.split('\n')[0];
    push({
      command: `git commit -m "${firstLine}"`,
      note: `提交 ${workspace.branch || 'HEAD'}：${firstLine}`,
      status: result.ok ? 'ok' : 'fail',
      detail: result.stderr,
    });
    if (result.ok) {
      await get().refresh();
      const state = get().syncState;
      const hint = state?.hasUpstream
        ? state.ahead > 0 ? `，本地领先 ${state.ahead} 个提交，可推送` : '，已与上游同步'
        : '，尚未配置上游';
      useUiStore.getState().showToast(`已提交到本地${hint}`, 'ok');
    } else {
      reportFailure('提交失败', result.stderr.trim() || '提交失败', `git commit -m "${firstLine}"`);
    }
    return result;
  },

  switchBranch: async (name) => {
    const workspace = get().workspace;
    if (!workspace) return;
    const command = `git switch ${quoteArg(name)}`;
    const result = await gitSwitchBranch(workspace.root, name);
    push({
      command,
      note: result.ok ? `切换到分支 ${name}` : `切换分支失败：${name}`,
      status: result.ok ? 'ok' : 'fail',
      detail: result.ok ? undefined : result.stderr,
    });
    if (result.ok) {
      useUiStore.getState().showToast(`已切换到 ${name}`, 'ok');
      useUiStore.getState().setBranchPanelOpen(false);
      await get().refresh();
    } else {
      reportFailure('切换分支失败', result.stderr.trim(), command);
    }
  },

  createBranch: async (name, start = '', checkout = true) => {
    const workspace = get().workspace;
    if (!workspace) {
      return { ok: false, code: 1, stdout: '', stderr: '没有打开工作区' };
    }
    const command = checkout
      ? `git switch -c "${name}"${start ? ` "${start}"` : ''}`
      : `git branch "${name}"${start ? ` "${start}"` : ''}`;
    const result = await gitCreateBranch(workspace.root, name, start, checkout);
    if (result.ok) {
      useUiStore.getState().showToast(`已${checkout ? '创建并切换到' : '创建'} ${name}`, 'ok');
      await get().refresh();
    } else {
      reportFailure('创建分支失败', result.stderr.trim(), command);
    }
    push({
      command,
      note: `分支操作：${name}`,
      status: result.ok ? 'ok' : 'fail',
      detail: result.stderr,
    });
    return result;
  },

  renameBranch: async (oldName, newName) => {
    const workspace = get().workspace;
    if (!workspace) {
      return { ok: false, code: 1, stdout: '', stderr: '没有打开工作区' };
    }
    const command = `git branch -m "${oldName}" "${newName}"`;
    const result = await gitRenameBranch(workspace.root, oldName, newName);
    if (result.ok) {
      useUiStore.getState().showToast(`已将 ${oldName} 重命名为 ${newName}`, 'ok');
      await get().refresh();
    } else {
      reportFailure('重命名分支失败', result.stderr.trim(), command);
    }
    push({
      command,
      note: `重命名分支：${oldName} → ${newName}`,
      status: result.ok ? 'ok' : 'fail',
      detail: result.stderr,
    });
    return result;
  },

  mergeBranch: async (name) => {
    const workspace = get().workspace;
    if (!workspace) {
      return { ok: false, code: 1, stdout: '', stderr: '没有打开工作区' };
    }
    const current = workspace.branch || 'HEAD';
    const command = `git merge --no-edit "${name}"`;
    const result = await gitMergeBranch(workspace.root, name);
    await get().refresh();
    const syncState = get().syncState;
    if (result.ok) {
      useUiStore.getState().showToast(`已将 ${name} 合并到 ${current}`, 'ok');
    } else if (syncState?.operation === 'merge' && syncState.conflicts.length > 0) {
      useUiStore.getState().showToast(`合并产生 ${syncState.conflicts.length} 个冲突，请在顶部冲突条处理`, 'fail');
    } else {
      reportFailure('合并失败', result.stderr.trim(), command);
    }
    push({
      command,
      note: `合并分支：${name} → ${current}`,
      status: result.ok ? 'ok' : 'fail',
      detail: result.stderr,
    });
    return result;
  },

  rebaseBranch: async (name) => {
    const workspace = get().workspace;
    if (!workspace) {
      return { ok: false, code: 1, stdout: '', stderr: '没有打开工作区' };
    }
    const current = workspace.branch || 'HEAD';
    if (!workspace.branch || workspace.branch === '(detached)') {
      useUiStore.getState().showToast('当前处于分离 HEAD，先切换到分支再变基', 'fail');
      return failResult('当前处于分离 HEAD');
    }
    if (name === current) {
      return { ok: false, code: 1, stdout: '', stderr: '不能把当前分支变基到自身' };
    }
    if ((workspace.entries ?? []).some((entry) => !entry.ignored)) {
      useUiStore.getState().showToast('工作区不干净，先提交或暂存全部更改再变基', 'fail');
      return { ok: false, code: 1, stdout: '', stderr: '工作区不干净' };
    }
    const command = `git rebase "${name}"`;
    const result = await gitRebase(workspace.root, name);
    await get().refresh();
    const syncState = get().syncState;
    if (result.ok) {
      useUiStore.getState().showToast(`已将 ${current} 变基到 ${name}`, 'ok');
    } else if (syncState?.operation === 'rebase' && syncState.conflicts.length > 0) {
      useUiStore.getState().showToast(`变基产生 ${syncState.conflicts.length} 个冲突，请在顶部冲突条处理`, 'fail');
    } else {
      reportFailure('变基失败', result.stderr.trim(), command);
    }
    push({
      command,
      note: `变基分支：${current} → ${name}`,
      status: result.ok ? 'ok' : 'fail',
      detail: result.stderr,
    });
    return result;
  },

  deleteBranch: async (name, force = false) => {
    const workspace = get().workspace;
    if (!workspace) {
      return { ok: false, code: 1, stdout: '', stderr: '没有打开工作区' };
    }
    const command = `git branch ${force ? '-D' : '-d'} "${name}"`;
    const result = await gitDeleteBranch(workspace.root, name, force);
    if (result.ok) {
      useUiStore.getState().showToast(`已删除本地分支 ${name}`, 'ok');
      await get().refresh();
    } else {
      reportFailure('删除分支失败', result.stderr.trim(), command);
    }
    push({
      command,
      note: `删除本地分支：${name}`,
      status: result.ok ? 'ok' : 'fail',
      detail: result.stderr,
    });
    return result;
  },

  pushBranch: async (remote, source, target, setUpstream = false) => {
    const workspace = get().workspace;
    if (!workspace) {
      return { ok: false, code: 1, stdout: '', stderr: '没有打开工作区' };
    }
    const refspec = source === target ? `"${source}"` : `"${source}:refs/heads/${target}"`;
    const command = `git push ${setUpstream ? '-u ' : ''}${remote} ${refspec}`;
    const result = await gitPushBranch(workspace.root, remote, source, target, setUpstream);
    if (result.ok) {
      useUiStore.getState().showToast(`已推送 ${source} 到 ${remote}/${target}`, 'ok');
      await get().refresh();
    } else {
      reportFailure('推送分支失败', result.stderr.trim(), command);
    }
    push({
      command,
      note: `推送分支到 ${remote}`,
      status: result.ok ? 'ok' : 'fail',
      detail: result.stderr,
    });
    return result;
  },

  deleteRemoteBranch: async (remote, branch) => {
    const workspace = get().workspace;
    if (!workspace) {
      return { ok: false, code: 1, stdout: '', stderr: '没有打开工作区' };
    }
    const command = `git push ${remote} --delete "${branch}"`;
    const result = await gitDeleteRemoteBranch(workspace.root, remote, branch);
    if (result.ok) {
      useUiStore.getState().showToast(`已删除远程分支 ${remote}/${branch}`, 'ok');
      await get().refresh();
    } else {
      reportFailure('删除远程分支失败', result.stderr.trim(), command);
    }
    push({
      command,
      note: `删除远程分支：${remote}/${branch}`,
      status: result.ok ? 'ok' : 'fail',
      detail: result.stderr,
    });
    return result;
  },

  closeWorkspace: async () => {
    const dirtyCount = useEditorStore.getState().tabs.filter((tab) => tab.dirty).length;
    if (dirtyCount > 0) {
      useUiStore.getState().requestConfirm({
        title: '关闭工作区？',
        message: `当前还有 ${dirtyCount} 个标签未保存，关闭后这些修改会丢失。`,
        confirmLabel: '放弃修改并关闭',
        danger: true,
        onConfirm: () => {
          useEditorStore.getState().reset();
          useUiStore.getState().closeConfirm();
          void get().closeWorkspace();
        },
      });
      return;
    }
    useEditorStore.getState().reset();
    set({
      status: 'empty',
      workspace: null,
      tree: {},
      expanded: {},
      selectedPath: null,
      selection: null,
      diff: '',
      diffStaged: false,
      file: null,
      syncState: null,
    });
    useUiStore.getState().setView('workspace');
    persistSnapshot({ recent: get().recent });
  },
}));
