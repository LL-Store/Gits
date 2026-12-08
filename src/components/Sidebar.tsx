import { useMemo, useState } from 'react';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { Icon } from '@/components/Icon';
import { openFolderDialog } from '@/lib/api';
import { useRepoStore } from '@/stores/repo';
import { useSettingsStore } from '@/stores/settings';
import { useUiStore } from '@/stores/ui';
import type { ChangeEntry, DirEntry } from '@/types';

function TreeRow({ entry, depth }: { entry: DirEntry; depth: number }) {
  const expanded = useRepoStore((state) => !!state.expanded[entry.path]);
  const selectedPath = useRepoStore((state) => state.selectedPath);
  const ignored = useRepoStore((state) => {
    const workspace = state.workspace;
    if (!workspace) return false;
    const match = workspace.entries.find((item) => item.path === entry.path);
    return !!match?.ignored;
  });
  const toggleDir = useRepoStore((state) => state.toggleDir);
  const selectFile = useRepoStore((state) => state.selectFile);
  const selectChange = useRepoStore((state) => state.selectChange);

  const open = entry.isDir ? expanded : false;
  const active = !entry.isDir && selectedPath === entry.path;

  return (
    <button
      className={`tree-row ${entry.isDir ? 'dir' : 'file'} ${active ? 'on' : ''} ${ignored ? 'ignored' : ''}`}
      style={{ paddingLeft: 8 + depth * 14 }}
      title={entry.path}
      onClick={() => {
        if (entry.isDir) {
          void toggleDir(entry.path);
          return;
        }
        const workspace = useRepoStore.getState().workspace;
        const change = workspace?.entries.find((item) => item.path === entry.path);
        if (change && !change.ignored) void selectChange(change);
        else void selectFile(entry.path);
      }}
    >
      {entry.isDir ? (
        <span className={`chev ${open ? 'on' : ''}`}><Icon name="chev" size={12} /></span>
      ) : (
        <span className="chev-space" />
      )}
      <Icon name={entry.isDir ? (open ? 'folderOpen' : 'folder') : 'file'} size={14} />
      <span className="tree-name">{entry.name}</span>
    </button>
  );
}

function TreeLevel({ dir, depth }: { dir: string; depth: number }) {
  const entries = useRepoStore((state) => state.tree[dir]);

  const visible = useMemo(
    () => (entries ?? []).filter((entry) => entry.name !== '.git'),
    [entries],
  );

  if (!visible.length) return null;

  return (
    <>
      {visible.map((entry) => (
        <div className="tree-node" key={entry.path}>
          <TreeRow entry={entry} depth={depth} />
          {entry.isDir && <TreeChildren dir={entry.path} depth={depth + 1} />}
        </div>
      ))}
    </>
  );
}

function TreeChildren({ dir, depth }: { dir: string; depth: number }) {
  const open = useRepoStore((state) => !!state.expanded[dir]);
  const loading = useRepoStore((state) => !!state.loadingDirs[dir]);
  if (!open) return null;
  if (loading) {
    return <div className="tree-loading" style={{ paddingLeft: 8 + depth * 14 }}>正在读取…</div>;
  }
  return <TreeLevel dir={dir} depth={depth} />;
}

const STATUS_LABEL: Record<string, string> = {
  M: 'M',
  A: 'A',
  D: 'D',
  R: 'R',
  U: 'U',
  C: 'C',
  '!': '!',
};

function ChangeRow({ entry }: { entry: ChangeEntry }) {
  const [hover, setHover] = useState(false);
  const selectedPath = useRepoStore((state) => state.selectedPath);
  const selection = useRepoStore((state) => state.selection);
  const selectChange = useRepoStore((state) => state.selectChange);
  const stagePaths = useRepoStore((state) => state.stagePaths);
  const unstagePaths = useRepoStore((state) => state.unstagePaths);
  const discardPaths = useRepoStore((state) => state.discardPaths);
  const requestConfirm = useUiStore((state) => state.requestConfirm);

  const wantStaged = !entry.staged;
  const active = selection === 'diff' && selectedPath === entry.path;
  const index = entry.path.lastIndexOf('/');
  const dir = index > 0 ? entry.path.slice(0, index + 1) : '';
  const name = index > 0 ? entry.path.slice(index + 1) : entry.path;

  const discard = () => {
    requestConfirm({
      title: `放弃 ${entry.path} 的修改？`,
      message: '会把这一个文件的改动还原成仓库里的版本，未提交的修改将不可找回。',
      confirmLabel: '放弃修改',
      danger: true,
      onConfirm: () => {
        useUiStore.getState().closeConfirm();
        void discardPaths([entry.path]);
      },
    });
  };

  return (
    <div
      className={`change-row ${active ? 'on' : ''}`}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
    >
      <button className="change-main" title={entry.path} onClick={() => void selectChange(entry)}>
        <span className={`st st-${entry.status.toLowerCase()}`}>{STATUS_LABEL[entry.status] ?? entry.status}</span>
        <span className="change-path">
          {dir && <span className="change-dir">{dir}</span>}
          <span className="change-name">{name}</span>
        </span>
      </button>
      {hover && (
        <span className="change-actions">
          <button
            className="icon-btn"
            title={wantStaged ? '暂存' : '取消暂存'}
            onClick={() => void (wantStaged ? stagePaths([entry.path]) : unstagePaths([entry.path]))}
          >
            <Icon name={wantStaged ? 'plus' : 'minus'} size={13} />
          </button>
          {!entry.staged && (
            <button className="icon-btn" title="放弃修改" onClick={discard}>
              <Icon name="undo" size={13} />
            </button>
          )}
        </span>
      )}
    </div>
  );
}

function ChangeGroup({ title, entries }: { title: string; entries: ChangeEntry[] }) {
  if (!entries.length) return null;
  return (
    <div className="change-group">
      <div className="cg-head">
        <span>{title}</span>
        <span className="pill">{entries.length}</span>
      </div>
      {entries.map((entry) => (
        <ChangeRow key={`${entry.path}-${entry.stage}`} entry={entry} />
      ))}
    </div>
  );
}

export function BranchPopover() {
  const workspace = useRepoStore((state) => state.workspace);
  const switchBranch = useRepoStore((state) => state.switchBranch);
  const setBranchPanelOpen = useUiStore((state) => state.setBranchPanelOpen);
  const [query, setQuery] = useState('');

  const branches = (workspace?.branches ?? []).filter(
    (item) => !query || item.name.toLowerCase().includes(query.toLowerCase()),
  );

  return (
    <>
      <div className="branch-mask" onClick={() => setBranchPanelOpen(false)} />
      <div className="branch-pop">
        <div className="bp-head">
          <Icon name="branch" size={14} />
          <span>切换分支</span>
        </div>
        <input
          className="bp-search"
          placeholder="搜索分支"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
        <div className="bp-list">
          {branches.map((branch) => (
            <button
              key={`${branch.kind}-${branch.name}`}
              className={`bp-item ${branch.current ? 'on' : ''}`}
              onClick={() => {
                setBranchPanelOpen(false);
                void switchBranch(branch.name);
              }}
            >
              <span className="bp-name">{branch.name}</span>
              {branch.kind === 'remote' && <span className="bp-badge">远程</span>}
              {branch.current && <Icon name="check" size={13} />}
            </button>
          ))}
          {!branches.length && <div className="bp-empty">没有匹配的分支</div>}
        </div>
      </div>
    </>
  );
}

export function Sidebar() {
  const workspace = useRepoStore((state) => state.workspace);
  const openWorkspace = useRepoStore((state) => state.openWorkspace);
  const reloadTree = useRepoStore((state) => state.reloadTree);
  const collapseAllDirs = useRepoStore((state) => state.collapseAllDirs);
  const expandAllDirs = useRepoStore((state) => state.expandAllDirs);
  const hasExpanded = useRepoStore((state) => state.treeHasExpandedDirs)();
  const commitChanges = useRepoStore((state) => state.commitChanges);
  const stagePaths = useRepoStore((state) => state.stagePaths);
  const appConfirm = useUiStore((state) => state.appConfirm);
  const closeConfirm = useUiStore((state) => state.closeConfirm);
  const branchPanelOpen = useUiStore((state) => state.branchPanelOpen);
  const setBranchPanelOpen = useUiStore((state) => state.setBranchPanelOpen);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);

  const changes = workspace?.entries.filter((entry) => !entry.ignored) ?? [];
  const staged = changes.filter((entry) => entry.staged);
  const unstaged = changes.filter((entry) => !entry.staged || entry.unstaged);
  const canCommit = staged.length > 0 && message.trim().length > 0 && !busy;

  const pick = async () => {
    const path = await openFolderDialog();
    if (path) await openWorkspace(path);
  };

  const commit = async () => {
    if (!canCommit) return;
    setBusy(true);
    try {
      const result = await commitChanges(message.trim());
      if (result.ok) setMessage('');
    } finally {
      setBusy(false);
    }
  };

  return (
    <aside className="side">
      <div className="side-head compact">
        <span className="side-title" title={workspace?.root}>
          {workspace ? workspace.name : '资源管理器'}
        </span>
        <span className="grow" />
        <button className="icon-btn" title="打开文件夹" onClick={() => void pick()}>
          <Icon name="folderOpen" size={14} />
        </button>
        <button className="icon-btn" title="刷新" onClick={() => void reloadTree()}>
          <Icon name="refresh" size={14} />
        </button>
        <button
          className="icon-btn"
          title={hasExpanded ? '全部折叠' : '全部展开'}
          onClick={() => {
            if (hasExpanded) collapseAllDirs();
            else void expandAllDirs();
          }}
        >
          <Icon name={hasExpanded ? 'collapseAll' : 'expandAll'} size={14} />
        </button>
      </div>

      <div className="side-stack" style={{ display: 'flex', flexDirection: 'column', minHeight: 0 }}>
        <div className="tree-section side-pane-top" style={{ flex: '1 1 55%', minHeight: 0, display: 'flex', flexDirection: 'column' }}>
          <div className="section-head">
            <button className="sh-title" onClick={() => setBranchPanelOpen(true)} title="切换分支">
              <Icon name="branch" size={12} />
              {workspace?.branch || '未打开仓库'}
              <Icon name="chevDown" size={11} />
            </button>
            <span className="grow" />
            {staged.length + unstaged.length > 0 && (
              <button
                className="link-btn"
                title="暂存全部更改"
                onClick={() => void stagePaths(changes.filter((entry) => !entry.staged).map((entry) => entry.path))}
              >
                全部暂存
              </button>
            )}
          </div>
          {branchPanelOpen && <BranchPopover />}
          <div className="tree">
            {workspace ? <TreeLevel dir="" depth={0} /> : <div className="empty-side">还没有打开文件夹</div>}
          </div>
        </div>

        <div className="changes-section side-pane-bottom">
          <div className="section-head">
            <span className="sh-title">更改</span>
            <span className="pill">{changes.length}</span>
          </div>
          <div className="changes-scroll">
            <ChangeGroup title="已暂存" entries={staged} />
            <ChangeGroup title="更改" entries={unstaged} />
            {workspace && changes.length === 0 && <div className="changes-empty">工作区干净</div>}
            {!workspace && <div className="changes-empty">打开仓库后这里显示更改</div>}
          </div>
          {workspace?.isRepo && (
            <div className="commit-form">
              <textarea
                className="commit-input"
                placeholder="提交说明（首行写清做了什么）"
                value={message}
                rows={3}
                onChange={(event) => setMessage(event.target.value)}
              />
              <div className="commit-form-foot">
                <span className="muted">{staged.length} 个文件已暂存</span>
                <button className="btn btn-sm btn-primary" disabled={!canCommit} onClick={() => void commit()}>
                  <Icon name="commit" size={13} />
                  {busy ? '提交中…' : '提交'}
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
      {appConfirm && <ConfirmDialog state={appConfirm} busy={false} onCancel={closeConfirm} />}
    </aside>
  );
}