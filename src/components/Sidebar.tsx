import { useMemo } from 'react';
import { Icon } from '@/components/Icon';
import { openFolderDialog } from '@/lib/api';
import { useRepoStore } from '@/stores/repo';
import type { DirEntry } from '@/types';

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

  const open = entry.isDir ? expanded : false;
  const active = !entry.isDir && selectedPath === entry.path;

  return (
    <button
      className={`tree-row ${entry.isDir ? 'dir' : 'file'} ${active ? 'on' : ''} ${ignored ? 'ignored' : ''}`}
      style={{ paddingLeft: 8 + depth * 14 }}
      title={entry.path}
      onClick={() => {
        if (entry.isDir) void toggleDir(entry.path);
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
    return <div className="tree-row muted" style={{ paddingLeft: 8 + depth * 14 }}>正在读取…</div>;
  }
  return <TreeLevel dir={dir} depth={depth} />;
}

export function Sidebar() {
  const workspace = useRepoStore((state) => state.workspace);
  const openWorkspace = useRepoStore((state) => state.openWorkspace);
  const reloadTree = useRepoStore((state) => state.reloadTree);
  const collapseAllDirs = useRepoStore((state) => state.collapseAllDirs);
  const expandAllDirs = useRepoStore((state) => state.expandAllDirs);
  const hasExpanded = useRepoStore((state) => state.treeHasExpandedDirs)();

  const pick = async () => {
    const path = await openFolderDialog();
    if (path) await openWorkspace(path);
  };

  return (
    <aside className="side">
      <div className="side-head">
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
      <div className="tree">
        {workspace ? (
          <TreeLevel dir="" depth={0} />
        ) : (
          <div className="side-empty">
            <p>还没有打开文件夹</p>
            <button className="btn btn-sm" onClick={() => void pick()}>打开文件夹</button>
          </div>
        )}
      </div>
    </aside>
  );
}