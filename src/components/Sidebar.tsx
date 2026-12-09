import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { CommitIdentityDialog, type IdentityChoice } from '@/components/CommitIdentityDialog';
import { ConfirmDialog, type ConfirmState } from '@/components/ConfirmDialog';
import { ConflictDialog } from '@/components/ConflictDialog';
import { ContextMenu, type ContextMenuState } from '@/components/ContextMenu';
import { FileActionDialog, type FileDialogState } from '@/components/FileActionDialog';
import { Icon } from '@/components/Icon';
import { StashPanel } from '@/components/StashPanel';
import { openDetachedWindow, openFolderDialog, openInDefault, openInCrossBrowser, openCrossBrowserBlank } from '@/lib/api';
import { useNewEntryStore } from '@/stores/new-entry';
import { useSyncStore } from '@/stores/sync';
import { revealInFinder } from '@/lib/file-actions';
import { openTerminalAt, openWorkspaceTerminal, terminalTargetOf } from '@/lib/terminal';
import { formatBranch } from '@/lib/branch-label';
import { useEditorStore } from '@/stores/editor';
import { useRepoStore } from '@/stores/repo';
import { useSettingsStore } from '@/stores/settings';
import { useUiStore } from '@/stores/ui';
import type { ChangeEntry, DirEntry } from '@/types';

function statusClass(status: ChangeEntry['status']): string {
  if (status === 'A' || status === 'U') return 'st-add';
  if (status === 'D') return 'st-del';
  if (status === 'R') return 'st-ren';
  if (status === 'C') return 'st-con';
  if (status === '!') return 'st-ign';
  return 'st-mod';
}

// 聚合圆点严重度：冲突/删除 > 修改/重命名 > 新增/未跟踪
type AggKind = 'add' | 'mod' | 'del';

function severityOf(entry: ChangeEntry): { level: number; kind: AggKind } {
  if (entry.conflict || entry.status === 'D' || entry.status === 'C') return { level: 2, kind: 'del' };
  if (entry.status === 'M' || entry.status === 'R') return { level: 1, kind: 'mod' };
  return { level: 0, kind: 'add' };
}

function aggregateKind(entries: ChangeEntry[]): AggKind | null {
  let best: { level: number; kind: AggKind } | null = null;
  for (const entry of entries) {
    const current = severityOf(entry);
    if (!best || current.level > best.level) best = current;
  }
  return best ? best.kind : null;
}

function groupChanges(entries: ChangeEntry[]) {
  return {
    conflict: entries.filter((entry) => entry.conflict),
    staged: entries.filter((entry) => entry.staged && !entry.conflict),
    changes: entries.filter((entry) => entry.unstaged && !entry.untracked && !entry.conflict),
    untracked: entries.filter((entry) => entry.untracked),
    ignored: entries.filter((entry) => entry.ignored),
  };
}

function ChangeRow({
  entry,
  mode,
  selected,
  onSelect,
  onAction,
  onMenu,
}: {
  entry: ChangeEntry;
  mode: 'staged' | 'unstaged';
  selected: boolean;
  onSelect: (entry: ChangeEntry) => void;
  onAction: (entry: ChangeEntry, mode: 'staged' | 'unstaged') => void;
  onMenu: (event: React.MouseEvent, entry: ChangeEntry, mode: 'staged' | 'unstaged') => void;
}) {
  const staged = mode === 'staged';
  const slash = entry.path.lastIndexOf('/');
  const name = slash < 0 ? entry.path : entry.path.slice(slash + 1);
  const dir = slash < 0 ? '' : entry.path.slice(0, slash);
  return (
    <div
      className={`change-row ${selected ? 'selected' : ''}`}
      title={entry.path}
      onClick={() => onSelect(entry)}
      onContextMenu={(event) => onMenu(event, entry, mode)}
    >
      <span className={`st ${statusClass(entry.status)}`}>{entry.status}</span>
      <span className="change-path">
        <span className="change-name">{name}</span>
        {dir && <span className="change-dir">{dir}</span>}
      </span>
      {entry.origPath && <span className="change-orig">← {entry.origPath}</span>}
      <button
        className="change-row-act"
        title={staged ? '取消暂存' : entry.conflict ? '标记为已解决' : '暂存更改'}
        onClick={(event) => {
          event.stopPropagation();
          onAction(entry, mode);
        }}
      >
        <Icon name={staged ? 'minus' : entry.conflict ? 'check' : 'plus'} size={12} />
      </button>
    </div>
  );
}

function TreeLevel({
  rel,
  depth,
  onMenu,
  onRename,
}: {
  rel: string;
  depth: number;
  onMenu: (event: React.MouseEvent, entry: DirEntry) => void;
  onRename: (entry: DirEntry) => void;
}) {
  const workspace = useRepoStore((state) => state.workspace);
  const tree = useRepoStore((state) => state.tree);
  const expanded = useRepoStore((state) => state.expanded);
  const loadingDirs = useRepoStore((state) => state.loadingDirs);
  const selectedPath = useRepoStore((state) => state.selectedPath);
  const toggleDir = useRepoStore((state) => state.toggleDir);
  const selectFile = useRepoStore((state) => state.selectFile);
  const showIgnored = useSettingsStore((state) => state.showIgnored);
  const showToast = useUiStore((state) => state.showToast);
  const openNewEntry = useNewEntryStore((state) => state.open);

  const entries = tree[rel] ?? [];
  const ignored = workspace?.entries.filter((entry) => entry.ignored) ?? [];
  const changes = workspace?.entries.filter((entry) => !entry.ignored) ?? [];

  const isIgnored = (path: string) =>
    ignored.some((entry) => {
      const base = entry.path.replace(/\/$/, '');
      return path === base || path.startsWith(`${base}/`);
    });

  const changeFor = (path: string): ChangeEntry | undefined =>
    changes.find((entry) => entry.path === path || entry.origPath === path);

  // 目录子树内的全部改动（含各层后代），用于向祖先目录冒泡聚合
  const childChangesOf = (dir: string): ChangeEntry[] => {
    const prefix = dir ? `${dir}/` : '';
    return changes.filter(
      (entry) => entry.path.startsWith(prefix) || (entry.origPath ?? '').startsWith(prefix),
    );
  };

  return (
    <>
      {entries.map((entry) => {
        const entryIgnored = isIgnored(entry.path);
        if (entryIgnored && !showIgnored) return null;
        const isOpen = !!expanded[entry.path];
        const change = changeFor(entry.path);
        const kids = entry.isDir ? childChangesOf(entry.path) : [];
        const agg = entry.isDir ? aggregateKind(kids) : null;
        const kind = change ? severityOf(change).kind : agg;

        return (
          <Fragment key={entry.path}>
            <div
              className={`tree-row ${entryIgnored ? 'ignored' : ''} ${selectedPath === entry.path ? 'selected' : ''}`}
              style={{ paddingLeft: 8 + depth * 12 }}
              title={entry.path}
              role="treeitem"
              tabIndex={0}
              aria-expanded={entry.isDir ? isOpen : undefined}
              onContextMenu={(event) => onMenu(event, entry)}
              onClick={() => {
                if (entry.isDir) {
                  if (entryIgnored) {
                    showToast('忽略目录不在文件树展开；可在设置里查看忽略规则', 'info');
                    return;
                  }
                  void toggleDir(entry.path);
                } else {
                  void selectFile(entry.path);
                }
              }}
              onKeyDown={(event) => {
                if (event.key === 'Enter' || event.key === ' ') {
                  event.preventDefault();
                  if (entry.isDir) {
                    if (!entryIgnored) void toggleDir(entry.path);
                  } else {
                    void selectFile(entry.path);
                  }
                } else if (entry.isDir && event.key === 'ArrowRight' && !isOpen) {
                  event.preventDefault();
                  void toggleDir(entry.path);
                } else if (entry.isDir && event.key === 'ArrowLeft' && isOpen) {
                  event.preventDefault();
                  void toggleDir(entry.path);
                }
              }}
            >
              {entry.isDir ? (
                <span className={`chev ${isOpen ? 'open' : ''}`}>
                  <Icon name="chev" size={16} />
                </span>
              ) : (
                <span className="chev lead-file">
                  <Icon name="file" size={15} />
                </span>
              )}
              <span className={`tree-name ${kind ? `tree-name-${kind}` : ''}`}>{entry.name}</span>
              {change ? (
                <span className={`tree-status ${statusClass(change.status)}`}>{change.status}</span>
              ) : (
                agg && <span className={`tree-dot tree-dot-${agg}`} title={`${kids.length} 项改动`} />
              )}
              {!entryIgnored && (
                <span className="tree-row-acts">
                  {entry.isDir && (
                    <>
                      <span
                        className="tree-act"
                        role="button"
                        tabIndex={-1}
                        title={`在 ${entry.name}/ 中新建文件`}
                        onClick={(event) => {
                          event.stopPropagation();
                          openNewEntry('file', entry.path);
                        }}
                      >
                        <Icon name="filePlus" size={13} />
                      </span>
                      <span
                        className="tree-act"
                        role="button"
                        tabIndex={-1}
                        title={`在 ${entry.name}/ 中新建文件夹`}
                        onClick={(event) => {
                          event.stopPropagation();
                          openNewEntry('dir', entry.path);
                        }}
                      >
                        <Icon name="folderPlus" size={13} />
                      </span>
                    </>
                  )}
                  <span
                    className="tree-act"
                    role="button"
                    tabIndex={-1}
                    title={`重命名 ${entry.name}`}
                    onClick={(event) => {
                      event.stopPropagation();
                      onRename(entry);
                    }}
                  >
                    <Icon name="edit" size={12} />
                  </span>
                </span>
              )}
            </div>
            {entry.isDir && isOpen && (
              <div className="tree-sub" style={{ ['--guide-left' as string]: `${8 + depth * 12 + 9}px` }}>
                <TreeLevel rel={entry.path} depth={depth + 1} onMenu={onMenu} onRename={onRename} />
              </div>
            )}
          </Fragment>
        );
      })}
      {loadingDirs[rel] && <div className="tree-loading">读取中…</div>}
    </>
  );
}

export function BranchPopover() {
  const workspace = useRepoStore((state) => state.workspace);
  const switchBranch = useRepoStore((state) => state.switchBranch);
  const createBranch = useRepoStore((state) => state.createBranch);
  const setBranchPanelOpen = useUiStore((state) => state.setBranchPanelOpen);
  const setView = useUiStore((state) => state.setView);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<'local' | 'remote' | 'all'>('local');

  const branches = useMemo(() => {
    const list = (workspace?.branches ?? []).filter((branch) => {
      if (filter !== 'all' && branch.kind !== filter) return false;
      const text = `${branch.name} ${branch.upstream}`.toLowerCase();
      return text.includes(query.toLowerCase());
    });
    const current = list.filter((branch) => branch.current);
    const rest = list.filter((branch) => !branch.current);
    return [...current, ...rest];
  }, [workspace?.branches, filter, query]);

  return (
    <>
      <div className="branch-mask" onClick={() => setBranchPanelOpen(false)} />
      <div className="branch-pop" onMouseDown={(event) => event.stopPropagation()}>
        <div className="bp-head">
          <span>切换分支</span>
          <button className="icon-btn" title="关闭" onClick={() => setBranchPanelOpen(false)}>
            <Icon name="x" size={14} />
          </button>
        </div>
        <div className="bp-search">
          <Icon name="search" size={14} />
          <input
            autoFocus
            value={query}
            placeholder="搜索本地或远程分支"
            onChange={(event) => setQuery(event.target.value)}
          />
        </div>
        <div className="bp-tabs">
          {(['local', 'remote', 'all'] as const).map((item) => (
            <button
              key={item}
              className={filter === item ? 'on' : ''}
              onClick={() => setFilter(item)}
            >
              {item === 'local' ? '本地' : item === 'remote' ? '远程' : '全部'}
            </button>
          ))}
        </div>
        <div className="bp-list">
          {branches.map((branch) => (
            <button
              key={branch.fullName}
              className={`bp-row ${branch.current ? 'current' : ''} ${branch.kind === 'remote' ? 'remote' : ''}`}
              onClick={() => {
                if (branch.kind === 'remote') {
                  const local = branch.name.split('/').slice(1).join('/') || branch.name;
                  if ((workspace?.branches ?? []).some((item) => item.kind === 'local' && item.name === local)) {
                    void switchBranch(local);
                    return;
                  }
                  void createBranch(local, branch.name, true);
                  return;
                }
                if (!branch.current) void switchBranch(branch.name);
              }}
            >
              <span className="bp-ico">
                <Icon name={branch.kind === 'remote' ? 'cloud' : 'branch'} size={14} />
              </span>
              <span className="bp-name">{branch.name}</span>
              {branch.current && <span className="bp-badge">当前</span>}
              {branch.kind === 'remote' && <span className="bp-badge bp-badge-ghost">检出</span>}
              {branch.upstream && <span className="bp-up">{branch.upstream}</span>}
            </button>
          ))}
          {!branches.length && <div className="bp-empty">没有匹配的分支</div>}
        </div>
        <div className="bp-foot">
          <button
            className="link-btn"
            onClick={() => {
              setBranchPanelOpen(false);
              useEditorStore.getState().openGraph();
              setView('graph');
            }}
          >
            + 新建本地分支
          </button>
          <span className="grow" />
          <button
            className="link-btn"
            onClick={() => {
              setBranchPanelOpen(false);
              setView('branch');
            }}
          >
            管理分支
          </button>
        </div>
      </div>
    </>
  );
}

export function Sidebar() {
  const workspace = useRepoStore((state) => state.workspace);
  const status = useRepoStore((state) => state.status);
  const changeScope = useRepoStore((state) => state.changeScope);
  const setChangeScope = useRepoStore((state) => state.setChangeScope);
  const refresh = useRepoStore((state) => state.refresh);
  const selectChange = useRepoStore((state) => state.selectChange);
  const selectedPath = useRepoStore((state) => state.selectedPath);
  const stagePaths = useRepoStore((state) => state.stagePaths);
  const unstagePaths = useRepoStore((state) => state.unstagePaths);
  const discardPaths = useRepoStore((state) => state.discardPaths);
  const commitChanges = useRepoStore((state) => state.commitChanges);
  const syncState = useRepoStore((state) => state.syncState);
  const resolveConflict = useRepoStore((state) => state.resolveConflict);
  const branchPanelOpen = useUiStore((state) => state.branchPanelOpen);
  const setBranchPanelOpen = useUiStore((state) => state.setBranchPanelOpen);
  const setView = useUiStore((state) => state.setView);
  const tree = useRepoStore((state) => state.tree);
  const expanded = useRepoStore((state) => state.expanded);
  const collapseAllDirs = useRepoStore((state) => state.collapseAllDirs);
  const expandAllDirs = useRepoStore((state) => state.expandAllDirs);
  const createFileEntry = useRepoStore((state) => state.createFileEntry);
  const createFolderEntry = useRepoStore((state) => state.createFolderEntry);
  const renameEntry = useRepoStore((state) => state.renameEntry);
  const moveEntry = useRepoStore((state) => state.moveEntry);
  const copyEntry = useRepoStore((state) => state.copyEntry);
  const deleteEntry = useRepoStore((state) => state.deleteEntry);
  const selectFile = useRepoStore((state) => state.selectFile);
  const showToast = useUiStore((state) => state.showToast);
  const openSettings = useUiStore((state) => state.openSettings);
  const openNewEntry = useNewEntryStore((state) => state.open);
  const syncBusy = useSyncStore((state) => state.busy);
  const fetchRemote = useSyncStore((state) => state.fetchRemote);
  const pullRemote = useSyncStore((state) => state.pull);
  const pushRemote = useSyncStore((state) => state.push);
  const [menu, setMenu] = useState<ContextMenuState | null>(null);
  const [fileDialog, setFileDialog] = useState<FileDialogState | null>(null);
  const [fileBusy, setFileBusy] = useState(false);
  const [commitMessage, setCommitMessage] = useState('');
  const [commitBusy, setCommitBusy] = useState(false);
  const [identityDialogOpen, setIdentityDialogOpen] = useState(false);
  const pendingPushRef = useRef(false);
  const [confirm, setConfirm] = useState<ConfirmState | null>(null);
  const [confirmBusy, setConfirmBusy] = useState(false);
  const [stashOpen, setStashOpen] = useState(false);
  const [conflictPath, setConflictPath] = useState<string | null>(null);
  // 文件树 / 更改的上下比例：默认 1:1，中间拖拽调整，落库到设置。
  const savedSplit = useSettingsStore((state) => state.sideSplit);
  const setSideSplit = useSettingsStore((state) => state.setSideSplit);
  const [split, setSplit] = useState(savedSplit);
  const splitRef = useRef(savedSplit);
  const stackRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    setSplit(savedSplit);
    splitRef.current = savedSplit;
  }, [savedSplit]);

  const beginSplitDrag = (event: React.PointerEvent) => {
    event.preventDefault();
    const stack = stackRef.current;
    if (!stack) return;
    const rect = stack.getBoundingClientRect();
    document.body.classList.add('resizing-v');
    const apply = (clientY: number) => {
      const top = rect.height > 0 ? ((clientY - rect.top) / rect.height) * 100 : 50;
      const next = Math.max(18, Math.min(82, top));
      splitRef.current = next;
      setSplit(next);
    };
    const onMove = (e: PointerEvent) => apply(e.clientY);
    const stop = () => {
      document.removeEventListener('pointermove', onMove);
      document.removeEventListener('pointerup', stop);
      document.body.classList.remove('resizing-v');
      setSideSplit(Math.round(splitRef.current));
    };
    apply(event.clientY);
    document.addEventListener('pointermove', onMove);
    document.addEventListener('pointerup', stop);
  };

  const openFileWindow = (entry: DirEntry) => {
    if (!workspace || entry.isDir) return;
    void openDetachedWindow('file', workspace.root, entry.path).catch((error) => {
      showToast(`无法打开新窗口：${error instanceof Error ? error.message : String(error)}`, 'fail');
    });
  };

  const revealEntry = (entry?: DirEntry) => {
    if (!workspace) return;
    void revealInFinder(workspace.root, entry?.path ?? '');
  };

  const openHtmlInDefault = (entry: DirEntry) => {
    if (!workspace) return;
    openInDefault(workspace.root, entry.path).catch((error) => {
      const message = error instanceof Error ? error.message : String(error);
      showToast(message, 'fail');
    });
  };

  const openBlankCrossBrowser = () => {
    openCrossBrowserBlank().catch((error) => {
      const message = error instanceof Error ? error.message : String(error);
      showToast(message, 'fail');
    });
  };

  const confirmOpenCrossBrowser = (entry: DirEntry) => {
    if (!workspace) return;
    setConfirm({
      title: '以跨域模式打开？',
      message: '将禁用网页安全策略、使用独立浏览器实例打开该 HTML，本地页面可能跨域读取文件并发起网络请求。仅在你信任该文件时继续。',
      confirmLabel: '仍要打开',
      danger: true,
      onConfirm: async () => {
        try {
          await openInCrossBrowser(workspace.root, entry.path);
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          showToast(message, 'fail');
        }
        setConfirm(null);
      },
    });
  };

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'F2' || event.metaKey || event.ctrlKey || event.altKey) return;
      const target = event.target as HTMLElement | null;
      if (target?.closest('input, textarea, select')) return;
      if (target?.closest('[contenteditable="true"]') && !target.closest('.cm-content')) return;
      if (!selectedPath) return;
      const entry = Object.values(tree).flat().find((item) => item.path === selectedPath);
      if (!entry) return;
      event.preventDefault();
      setFileDialog({ kind: 'rename', entry });
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [selectedPath, tree]);

  const openMenu = (event: React.MouseEvent, entry: DirEntry) => {
    event.preventDefault();
    event.stopPropagation();
    const isHtml = /\.(html|htm)$/i.test(entry.name);
    const items = entry.isDir
      ? [
          { label: '新建文件', icon: 'filePlus', onSelect: () => setFileDialog({ kind: 'newFile', parent: entry.path }) },
          { label: '新建文件夹', icon: 'folderPlus', onSelect: () => setFileDialog({ kind: 'newDir', parent: entry.path }) },
          { label: '在 Finder 中显示', icon: 'folderOpen', separatorBefore: true, onSelect: () => revealEntry(entry) },
          { label: '在此处打开命令行', icon: 'terminal', onSelect: () => void openTerminalAt(terminalTargetOf(entry.path, entry.isDir)) },
          { label: '重命名', icon: 'edit', separatorBefore: true, onSelect: () => setFileDialog({ kind: 'rename', entry }) },
          { label: '移动到…', icon: 'folder', onSelect: () => setFileDialog({ kind: 'move', entry }) },
          { label: '复制到…', icon: 'copy', onSelect: () => setFileDialog({ kind: 'copy', entry }) },
          {
            label: '复制相对路径',
            icon: 'copy',
            onSelect: () => {
              void navigator.clipboard?.writeText(entry.path);
              showToast('已复制相对路径', 'ok');
            },
          },
          {
            label: '复制完整路径',
            icon: 'copy',
            onSelect: () => {
              if (!workspace) return;
              void navigator.clipboard?.writeText(`${workspace.root.replace(/[\\/]+$/, '')}/${entry.path}`);
              showToast('已复制完整路径', 'ok');
            },
          },
          { label: '移到回收站', icon: 'trash', separatorBefore: true, onSelect: () => setFileDialog({ kind: 'delete', entry }) },
          { label: '直接删除', icon: 'trash', danger: true, onSelect: () => setFileDialog({ kind: 'delete', entry, permanent: true }) },
        ]
      : [
          {
            label: '打开文件',
            icon: 'file',
            onSelect: () => {
              setView('workspace');
              void selectFile(entry.path);
            },
          },
          { label: '在新窗口打开', icon: 'external', separatorBefore: true, onSelect: () => openFileWindow(entry) },
          ...(isHtml
            ? [
                { label: '用默认浏览器打开', icon: 'external', onSelect: () => openHtmlInDefault(entry) },
                { label: '用跨域浏览器打开', icon: 'external', onSelect: () => confirmOpenCrossBrowser(entry) },
              ]
            : []),
          { label: '在 Finder 中显示', icon: 'folderOpen', onSelect: () => revealEntry(entry) },
          { label: '在此处打开命令行', icon: 'terminal', onSelect: () => void openTerminalAt(terminalTargetOf(entry.path, false)) },
          { label: '重命名', icon: 'edit', separatorBefore: true, onSelect: () => setFileDialog({ kind: 'rename', entry }) },
          { label: '移动到…', icon: 'folder', onSelect: () => setFileDialog({ kind: 'move', entry }) },
          { label: '复制到…', icon: 'copy', onSelect: () => setFileDialog({ kind: 'copy', entry }) },
          {
            label: '复制相对路径',
            icon: 'copy',
            onSelect: () => {
              void navigator.clipboard?.writeText(entry.path);
              showToast('已复制相对路径', 'ok');
            },
          },
          {
            label: '复制完整路径',
            icon: 'copy',
            onSelect: () => {
              if (!workspace) return;
              void navigator.clipboard?.writeText(`${workspace.root.replace(/[\\/]+$/, '')}/${entry.path}`);
              showToast('已复制完整路径', 'ok');
            },
          },
          { label: '移到回收站', icon: 'trash', separatorBefore: true, onSelect: () => setFileDialog({ kind: 'delete', entry }) },
          { label: '直接删除', icon: 'trash', danger: true, onSelect: () => setFileDialog({ kind: 'delete', entry, permanent: true }) },
        ];
    setMenu({ x: event.clientX, y: event.clientY, items });
  };

  const openRootMenu = (event: React.MouseEvent) => {
    const target = event.target as HTMLElement;
    if (target.closest('.tree-row')) return;
    event.preventDefault();
    event.stopPropagation();
    setMenu({
      x: event.clientX,
      y: event.clientY,
      items: [
        { label: '新建文件', icon: 'filePlus', onSelect: () => setFileDialog({ kind: 'newFile', parent: '' }) },
        { label: '新建文件夹', icon: 'folderPlus', onSelect: () => setFileDialog({ kind: 'newDir', parent: '' }) },
        { label: '在 Finder 中打开', icon: 'folderOpen', onSelect: () => revealEntry() },
        {
          label: '在此处打开命令行',
          icon: 'terminal',
          onSelect: () => void openWorkspaceTerminal(),
        },
        { label: '刷新文件树', icon: 'refresh', separatorBefore: true, onSelect: () => void useRepoStore.getState().reloadTree() },
      ],
    });
  };

  const confirmFileAction = async (name?: string) => {
    if (!fileDialog) return;
    setFileBusy(true);
    let ok = false;
    if (fileDialog.kind === 'newFile') ok = await createFileEntry(fileDialog.parent, name ?? '');
    else if (fileDialog.kind === 'newDir') ok = await createFolderEntry(fileDialog.parent, name ?? '');
    else if (fileDialog.kind === 'rename') ok = await renameEntry(fileDialog.entry, name ?? '');
    else if (fileDialog.kind === 'move') ok = await moveEntry(fileDialog.entry, name ?? '');
    else if (fileDialog.kind === 'copy') ok = await copyEntry(fileDialog.entry, name ?? '');
    else if (fileDialog.kind === 'delete') ok = await deleteEntry(fileDialog.entry, !!fileDialog.permanent);
    setFileBusy(false);
    if (ok) setFileDialog(null);
  };

  const hasExpandedDirs = Object.keys(expanded).some((path) => !!path && expanded[path]);
  const viewRel = workspace?.viewRel ?? '';
  const scopedEntries = (workspace?.entries ?? []).filter((entry) => {
    if (!viewRel || changeScope === 'repo') return true;
    const prefix = `${viewRel}/`;
    return entry.path === viewRel || entry.path.startsWith(prefix) || (entry.origPath ?? '').startsWith(prefix);
  });
  const groups = groupChanges(scopedEntries);
  const changeCount = scopedEntries.filter((entry) => !entry.ignored).length;
  const canCommit = !!workspace?.isRepo && groups.staged.length > 0 && !!commitMessage.trim() && groups.conflict.length === 0;
  const restorableCount = groups.changes.length;

  const submitCommit = (pushAfter = false) => {
    if (!canCommit || commitBusy) return;
    pendingPushRef.current = pushAfter;
    setIdentityDialogOpen(true);
  };

  const handleIdentityConfirm = async (choice: IdentityChoice) => {
    setIdentityDialogOpen(false);
    setCommitBusy(true);
    const identity = choice.kind === 'config' ? undefined : { name: choice.name, email: choice.email };
    const result = await commitChanges(commitMessage, identity);
    if (result.ok) {
      setCommitMessage('');
      setCommitBusy(false);
      if (pendingPushRef.current) await pushRemote();
      return;
    }
    setCommitBusy(false);
  };

  const openIdentitySettings = () => {
    setIdentityDialogOpen(false);
    openSettings('settings-identity');
  };

  const runChangeAction = (entry: ChangeEntry, mode: 'staged' | 'unstaged') => {
    if (mode === 'staged') void unstagePaths([entry.path]);
    else void stagePaths([entry.path]);
  };

  const confirmDiscard = (entry: ChangeEntry) => {
    setConfirm({
      title: '撤销工作区更改？',
      message: `${entry.path} 的未暂存修改会恢复为 HEAD 版本，此操作不可撤销。`,
      confirmLabel: '撤销更改',
      danger: true,
      onConfirm: async () => {
        setConfirmBusy(true);
        await discardPaths([entry.path]);
        setConfirmBusy(false);
        setConfirm(null);
      },
    });
  };

  const trashEntries = async (entries: ChangeEntry[]) => {
    for (const entry of entries) {
      const name = entry.path.split('/').filter(Boolean).pop() || entry.path;
      await deleteEntry({ path: entry.path, name, isDir: entry.path.endsWith('/'), isSymlink: false });
    }
  };

  const confirmDiscardAll = () => {
    const untrackedCount = groups.untracked.length;
    if (!restorableCount && !untrackedCount) return;
    setConfirm({
      title: '撤销全部改动？',
      message: '勾选的更改会恢复为 HEAD 版本，改动内容不再保留；勾选的未跟踪文件会移入系统回收站，可从回收站找回。已暂存的内容不受影响。',
      confirmLabel: '撤销',
      danger: true,
      options: [
        {
          id: 'changes',
          label: `已跟踪文件的更改（${restorableCount} 项）`,
          hint: '恢复为 HEAD 版本',
          defaultChecked: true,
        },
        ...(untrackedCount
          ? [
              {
                id: 'untracked',
                label: `未跟踪的文件（${untrackedCount} 项）`,
                hint: '移到系统回收站，可从回收站恢复',
                defaultChecked: false,
              },
            ]
          : []),
      ],
      onConfirm: async (checked) => {
        setConfirmBusy(true);
        if (checked.includes('changes') && restorableCount) await discardPaths([]);
        if (checked.includes('untracked') && untrackedCount) await trashEntries(groups.untracked);
        setConfirmBusy(false);
        setConfirm(null);
      },
    });
  };

  const confirmTrashUntracked = (entry: ChangeEntry) => {
    const name = entry.path.split('/').filter(Boolean).pop() || entry.path;
    setConfirm({
      title: '删除未跟踪文件？',
      message: `${entry.path} 会移到系统回收站，可从回收站恢复。`,
      confirmLabel: '移到回收站',
      danger: true,
      onConfirm: async () => {
        setConfirmBusy(true);
        await deleteEntry({ path: entry.path, name, isDir: entry.path.endsWith('/'), isSymlink: false });
        setConfirmBusy(false);
        setConfirm(null);
      },
    });
  };

  const confirmResolve = (entry: ChangeEntry, side: 'ours' | 'theirs', operation?: string) => {
    const ourLabel = operation === 'rebase' ? '目标分支' : operation === 'merge' ? '当前分支' : '当前';
    const theirLabel = operation === 'rebase' ? '本次提交' : operation === 'merge' ? '对方分支' : '对方';
    setConfirm({
      title: `用${side === 'ours' ? ourLabel : theirLabel}版本覆盖？`,
      message: `${entry.path} 中${side === 'ours' ? theirLabel : ourLabel}版本的改动会被丢弃，文件随后标记为已解决。`,
      confirmLabel: `使用${side === 'ours' ? ourLabel : theirLabel}版本`,
      danger: true,
      icon: 'branch',
      onConfirm: async () => {
        setConfirmBusy(true);
        await resolveConflict(entry.path, side);
        setConfirmBusy(false);
        setConfirm(null);
      },
    });
  };

  const openChangeMenu = (event: React.MouseEvent, entry: ChangeEntry, mode: 'staged' | 'unstaged') => {
    event.preventDefault();
    event.stopPropagation();
    const items = [];
    if (entry.conflict) {
      const operation = syncState?.operation;
      items.push({
        label: '三方对比…',
        icon: 'diff',
        onSelect: () => setConflictPath(entry.path),
      });
      items.push({
        label: operation === 'rebase' ? '使用目标分支版本（ours）' : operation === 'merge' ? '使用当前分支版本（ours）' : '使用当前版本（ours）',
        icon: 'branch',
        onSelect: () => confirmResolve(entry, 'ours', operation),
      });
      items.push({
        label: operation === 'rebase' ? '使用本次提交版本（theirs）' : operation === 'merge' ? '使用对方分支版本（theirs）' : '使用对方版本（theirs）',
        icon: 'branch',
        onSelect: () => confirmResolve(entry, 'theirs', operation),
      });
    }
    if (mode === 'staged') {
      items.push({ label: '取消暂存', icon: 'minus', onSelect: () => void unstagePaths([entry.path]) });
    } else {
      items.push({
        label: entry.conflict ? '标记为已解决' : '暂存更改',
        icon: entry.conflict ? 'check' : 'plus',
        onSelect: () => void stagePaths([entry.path]),
      });
      if (!entry.untracked && !entry.conflict && entry.unstaged) {
        items.push({
          label: '撤销工作区更改',
          icon: 'undo',
          danger: true,
          separatorBefore: true,
          onSelect: () => confirmDiscard(entry),
        });
      }
      if (entry.untracked) {
        items.push({
          label: '移到回收站',
          icon: 'trash',
          danger: true,
          separatorBefore: true,
          onSelect: () => confirmTrashUntracked(entry),
        });
      }
    }
    items.push({
      label: '复制相对路径',
      icon: 'copy',
      separatorBefore: true,
      onSelect: () => {
        void navigator.clipboard?.writeText(entry.path);
        showToast('已复制相对路径', 'ok');
      },
    });
    items.push({
      label: '复制完整路径',
      icon: 'copy',
      onSelect: () => {
        if (!workspace) return;
        void navigator.clipboard?.writeText(`${workspace.root.replace(/[\\/]+$/, '')}/${entry.path}`);
        showToast('已复制完整路径', 'ok');
      },
    });
    setMenu({ x: event.clientX, y: event.clientY, items });
  };

  return (
    <aside className="side">
      {/* 头部只留一行：分支 + ahead/behind + 全部操作图标 */}
      <div className="side-head compact">
        {workspace?.isRepo ? (
          <button
            className={`branch-switch ${branchPanelOpen ? 'on' : ''}`}
            onClick={() => setBranchPanelOpen(!branchPanelOpen)}
            title="切换分支"
          >
            <Icon name="branchMini" size={15} strokeWidth={2} />
            <span className="bs-name">{formatBranch(workspace.branch)}</span>
            <Icon name="chevDown" size={16} className="bs-chev" />
            {(workspace.ahead > 0 || workspace.behind > 0) && (
              <span className="bs-ab">
                {workspace.ahead > 0 && <span>↑{workspace.ahead}</span>}
                {workspace.behind > 0 && <span>↓{workspace.behind}</span>}
              </span>
            )}
          </button>
        ) : (
          <span className="sh-title">资源管理器</span>
        )}
        <span className="grow" />
        <button
          className="icon-btn"
          title="新建文件"
          aria-label="新建文件"
          disabled={!workspace}
          onClick={() => openNewEntry('file')}
        >
          <Icon name="filePlus" size={14} />
        </button>
        <button
          className="icon-btn"
          title="新建文件夹"
          aria-label="新建文件夹"
          disabled={!workspace}
          onClick={() => openNewEntry('dir')}
        >
          <Icon name="folderPlus" size={14} />
        </button>
        {workspace?.isRepo && (
          <>
            <button
              className="icon-btn"
              title="抓取（fetch --all --prune）"
              aria-label="抓取"
              disabled={!!syncBusy}
              onClick={() => void fetchRemote()}
            >
              <Icon name="refresh" size={14} />
            </button>
            <button
              className="icon-btn"
              title="拉取（pull）"
              aria-label="拉取"
              disabled={!!syncBusy}
              onClick={() => void pullRemote()}
            >
              <Icon name="download" size={14} />
            </button>
            <button
              className="icon-btn"
              title="推送（push）"
              aria-label="推送"
              disabled={!!syncBusy}
              onClick={() => void pushRemote()}
            >
              <Icon name="upload" size={14} />
            </button>
          </>
        )}
        <button
          className="icon-btn"
          title="打开命令行（系统终端，目录为当前项目）"
          aria-label="打开命令行"
          disabled={!workspace}
          onClick={() => void openWorkspaceTerminal()}
        >
          <Icon name="terminal" size={14} />
        </button>
        <button
          className="icon-btn"
          title="打开跨域浏览器（独立实例，禁用网页安全策略）"
          aria-label="打开跨域浏览器"
          onClick={openBlankCrossBrowser}
        >
          <Icon name="browser" size={14} />
        </button>
        <button
          className="icon-btn"
          title={hasExpandedDirs ? '全部折叠' : '全部展开'}
          aria-label={hasExpandedDirs ? '全部折叠' : '全部展开'}
          disabled={!workspace}
          onClick={() => void (hasExpandedDirs ? collapseAllDirs() : expandAllDirs())}
        >
          <Icon name={hasExpandedDirs ? 'collapseAll' : 'expandAll'} size={14} />
        </button>
      </div>

      {!workspace ? (
        <div className="empty-side">
          <Icon name="folder" size={22} />
          <p>还没有打开文件夹</p>
          <button
            className="btn btn-sm"
            onClick={() => {
              void openFolderDialog().then((path) => {
                if (path) void useRepoStore.getState().openWorkspace(path);
              });
            }}
          >
            打开文件夹
          </button>
        </div>
      ) : (
        <>
          <div className="side-stack" ref={stackRef}>
            <section
              className="tree-section side-pane-top"
              style={{ flexBasis: `${split}%` }}
            >
              <div className="tree" onContextMenu={openRootMenu}>
                {(tree['']?.length ?? 0) === 0 ? (
                  <div className="tree-empty">
                    <p>此文件夹为空</p>
                    <button className="link-btn" onClick={() => openNewEntry('file')}>新建文件</button>
                    <span className="sep">·</span>
                    <button className="link-btn" onClick={() => openNewEntry('dir')}>新建文件夹</button>
                  </div>
                ) : (
                  <TreeLevel rel="" depth={0} onMenu={openMenu} onRename={(item) => setFileDialog({ kind: 'rename', entry: item })} />
                )}
              </div>
            </section>

            <div
              className="side-vsplitter"
              role="separator"
              aria-orientation="horizontal"
              aria-label="调整文件树与更改区域高度"
              title="拖动调整上下高度（双击恢复 1:1）"
              onPointerDown={beginSplitDrag}
              onDoubleClick={() => setSideSplit(50)}
            />

            <section className="changes-section side-pane-bottom">
              <div className="section-head">
                <span className="sh-title">更改</span>
                {changeCount > 0 && <span className="pill">{changeCount}</span>}
                {workspace.isRepo && viewRel && (
                  <div className="scope-switch" role="tablist" aria-label="更改范围">
                    <button
                      className={changeScope === 'subdir' ? 'on' : ''}
                      onClick={() => setChangeScope('subdir')}
                      title="仅显示当前子文件夹内的改动"
                    >
                      子目录
                    </button>
                    <button
                      className={changeScope === 'repo' ? 'on' : ''}
                      onClick={() => setChangeScope('repo')}
                      title="显示整个仓库的改动"
                    >
                      全仓库
                    </button>
                  </div>
                )}
                <span className="grow" />
                {status === 'loading' && <span className="loading-dot" />}
                {workspace.isRepo && (
                  <button className="icon-btn" title="暂存现场 / stash" onClick={() => setStashOpen(true)}>
                    <Icon name="stash" size={13} />
                  </button>
                )}
                {workspace.isRepo && changeCount > 0 && (
                  <div className="change-actions">
                    <button className="icon-btn" title="全部暂存" onClick={() => void stagePaths([])}>
                      <Icon name="plus" size={13} />
                    </button>
                    <button
                      className="icon-btn"
                      title="全部取消暂存"
                      disabled={groups.staged.length === 0}
                      onClick={() => void unstagePaths([])}
                    >
                      <Icon name="minus" size={13} />
                    </button>
                    <button
                      className="icon-btn"
                      title="撤销全部改动（可选择是否包含未跟踪文件）"
                      disabled={restorableCount + groups.untracked.length === 0}
                      onClick={confirmDiscardAll}
                    >
                      <Icon name="undo" size={13} />
                    </button>
                  </div>
                )}
              </div>

              {workspace.isRepo && (syncState?.operation ?? 'none') === 'none' && (
                <form
                  className="commit-form"
                  onSubmit={(event) => {
                    event.preventDefault();
                    void submitCommit();
                  }}
                >
                  <textarea
                    rows={2}
                    value={commitMessage}
                    disabled={commitBusy}
                    placeholder="提交说明（⌘Enter 提交）"
                    onChange={(event) => setCommitMessage(event.target.value)}
                    onKeyDown={(event) => {
                      if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
                        event.preventDefault();
                        void submitCommit();
                      }
                    }}
                  />
                  <div className="commit-form-foot">
                    <span className={groups.staged.length ? 'commit-ready on' : 'commit-ready'}>
                      {groups.conflict.length
                        ? '先解决冲突'
                        : groups.staged.length
                          ? `${groups.staged.length} 项已暂存`
                          : '先暂存更改'}
                    </span>
                    <button
                      type="button"
                      className="btn btn-sm btn-ghost"
                      title={workspace.remotes.length ? '提交后立即推送到上游' : '尚未配置远程仓库'}
                      disabled={!canCommit || commitBusy}
                      onClick={() => void submitCommit(true)}
                    >
                      提交并推送
                    </button>
                    <button
                      type="button"
                      className="btn btn-sm btn-primary"
                      disabled={!canCommit || commitBusy}
                      onClick={() => void submitCommit()}
                    >
                      {commitBusy ? <span className="spinner" /> : '提交'}
                    </button>
                  </div>
                </form>
              )}

              {changeCount === 0 && (
                <div className="changes-empty">
                  <Icon name="check" size={14} />
                  {workspace.isRepo ? '工作区干净' : '非 Git 文件夹'}
                </div>
              )}

              {groups.conflict.length > 0 && (
                <div className="change-group">
                  <div className="cg-head"><span className="st-con">冲突</span><span>{groups.conflict.length}</span></div>
                  {groups.conflict.map((entry) => (
                    <ChangeRow
                      key={`c-${entry.path}`}
                      entry={entry}
                      mode="unstaged"
                      selected={selectedPath === entry.path}
                      onSelect={(item) => void selectChange(item)}
                      onAction={runChangeAction}
                      onMenu={openChangeMenu}
                    />
                  ))}
                </div>
              )}
              {groups.staged.length > 0 && (
                <div className="change-group">
                  <div className="cg-head"><span>暂存更改</span><span>{groups.staged.length}</span></div>
                  {groups.staged.map((entry) => (
                    <ChangeRow
                      key={`s-${entry.path}`}
                      entry={entry}
                      mode="staged"
                      selected={selectedPath === entry.path}
                      onSelect={(item) => void selectChange(item)}
                      onAction={runChangeAction}
                      onMenu={openChangeMenu}
                    />
                  ))}
                </div>
              )}
              {groups.changes.length > 0 && (
                <div className="change-group">
                  <div className="cg-head"><span>更改</span><span>{groups.changes.length}</span></div>
                  {groups.changes.map((entry) => (
                    <ChangeRow
                      key={`w-${entry.path}`}
                      entry={entry}
                      mode="unstaged"
                      selected={selectedPath === entry.path}
                      onSelect={(item) => void selectChange(item)}
                      onAction={runChangeAction}
                      onMenu={openChangeMenu}
                    />
                  ))}
                </div>
              )}
              {groups.untracked.length > 0 && (
                <div className="change-group">
                  <div className="cg-head"><span>未跟踪</span><span>{groups.untracked.length}</span></div>
                  {groups.untracked.map((entry) => (
                    <ChangeRow
                      key={`u-${entry.path}`}
                      entry={entry}
                      mode="unstaged"
                      selected={selectedPath === entry.path}
                      onSelect={(item) => void selectChange(item)}
                      onAction={runChangeAction}
                      onMenu={openChangeMenu}
                    />
                  ))}
                </div>
              )}
              {groups.ignored.length > 0 && (
                <div className="ignored-note" title="忽略文件置灰，不参与暂存、撤销与清空">
                  <Icon name="info" size={12} />
                  忽略 {groups.ignored.length} 项 · 已置灰
                </div>
              )}
            </section>
          </div>

          {branchPanelOpen && <BranchPopover />}
        </>
      )}
      {menu && <ContextMenu menu={menu} onClose={() => setMenu(null)} />}
      {fileDialog && (
        <FileActionDialog
          state={fileDialog}
          busy={fileBusy}
          onCancel={() => { if (!fileBusy) setFileDialog(null); }}
          onConfirm={(name) => void confirmFileAction(name)}
        />
      )}
      {confirm && (
        <ConfirmDialog
          state={confirm}
          busy={confirmBusy}
          onCancel={() => { if (!confirmBusy) setConfirm(null); }}
        />
      )}
      {identityDialogOpen && (
        <CommitIdentityDialog
          root={workspace?.root ?? ''}
          busy={commitBusy}
          onCancel={() => setIdentityDialogOpen(false)}
          onManage={openIdentitySettings}
          onConfirm={(choice) => void handleIdentityConfirm(choice)}
        />
      )}
      {stashOpen && <StashPanel onClose={() => setStashOpen(false)} />}
      {conflictPath && (
        <ConflictDialog
          path={conflictPath}
          operation={syncState?.operation ?? 'none'}
          onClose={() => setConflictPath(null)}
        />
      )}
    </aside>
  );
}
