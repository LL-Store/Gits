import { useEffect, useMemo, useRef, useState } from 'react';
import { Icon } from '@/components/Icon';
import { listFiles } from '@/lib/api';
import { useRepoStore } from '@/stores/repo';
import { useUiStore } from '@/stores/ui';

function baseName(path: string): string {
  return path.split('/').filter(Boolean).pop() || path;
}

export function QuickOpen() {
  const open = useUiStore((state) => state.quickOpen);
  const setOpen = useUiStore((state) => state.setQuickOpen);
  const setView = useUiStore((state) => state.setView);
  const showToast = useUiStore((state) => state.showToast);
  const workspace = useRepoStore((state) => state.workspace);
  const selectFile = useRepoStore((state) => state.selectFile);
  const [files, setFiles] = useState<string[]>([]);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const [loading, setLoading] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    setQuery('');
    setActive(0);
    window.setTimeout(() => inputRef.current?.focus(), 20);
    if (!workspace) return;
    let cancelled = false;
    setLoading(true);
    void listFiles(workspace.root)
      .then((result) => {
        if (!cancelled) setFiles(result);
      })
      .catch((error: unknown) => {
        const message = error instanceof Error ? error.message : String(error);
        showToast(`读取文件索引失败：${message}`, 'fail');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, workspace, showToast]);

  const root = workspace?.root ?? '';
  const filtered = useMemo(() => {
    const value = query.trim().toLowerCase();
    if (!value) return files.slice(0, 120);
    const scored = files
      .map((path) => {
        const lower = path.toLowerCase();
        const absolute = `${root.replace(/\/+$/, '')}/${path}`.toLowerCase();
        const name = baseName(path).toLowerCase();
        if (name.startsWith(value)) return { path, score: 0 };
        if (name.includes(value)) return { path, score: 1 };
        if (lower.includes(value)) return { path, score: 2 };
        if (absolute.includes(value)) return { path, score: 3 };
        return null;
      })
      .filter((item): item is { path: string; score: number } => !!item)
      .sort((a, b) => a.score - b.score || a.path.length - b.path.length || a.path.localeCompare(b.path));
    return scored.slice(0, 120).map((item) => item.path);
  }, [files, query, root]);

  useEffect(() => {
    setActive(0);
  }, [query]);

  useEffect(() => {
    const node = listRef.current?.querySelector<HTMLElement>(`[data-index="${active}"]`);
    node?.scrollIntoView({ block: 'nearest' });
  }, [active]);

  if (!open) return null;

  const close = () => setOpen(false);
  const choose = (path?: string) => {
    if (!path) return;
    close();
    setView('workspace');
    void selectFile(path);
  };

  return (
    <div className="palette-mask" onMouseDown={close}>
      <div className="palette quick-open" onMouseDown={(event) => event.stopPropagation()}>
        <div className="palette-search">
          <Icon name="search" size={15} />
          <input
            ref={inputRef}
            value={query}
            placeholder={workspace ? '输入文件名或路径…' : '先打开一个文件夹'}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Escape') {
                event.preventDefault();
                close();
              } else if (event.key === 'ArrowDown') {
                event.preventDefault();
                setActive((index) => Math.min(filtered.length - 1, index + 1));
              } else if (event.key === 'ArrowUp') {
                event.preventDefault();
                setActive((index) => Math.max(0, index - 1));
              } else if (event.key === 'Enter') {
                event.preventDefault();
                choose(filtered[active]);
              }
            }}
          />
          <kbd className="palette-esc">esc</kbd>
        </div>
        <div className="palette-list" ref={listRef}>
          {filtered.map((path, index) => (
            <button
              key={path}
              data-index={index}
              className={`palette-item ${index === active ? 'on' : ''}`}
              title={`${root.replace(/\/+$/, '')}/${path}`}
              onMouseEnter={() => setActive(index)}
              onClick={() => choose(path)}
            >
              <span className="palette-icon"><Icon name="file" size={14} /></span>
              <span className="palette-copy">
                <b>{baseName(path)}</b>
                <span className="palette-path">{`${root.replace(/\/+$/, '')}/${path}`}</span>
              </span>
            </button>
          ))}
          {!filtered.length && (
            <div className="palette-empty">{loading ? '正在读取文件索引…' : '没有匹配的文件'}</div>
          )}
        </div>
        <div className="palette-foot">
          <span>↑↓ 选择</span><span>↵ 打开</span><span>esc 关闭</span>
          <span className="grow" />
          <span>{loading ? '索引中…' : `${filtered.length} 个文件`}</span>
        </div>
      </div>
    </div>
  );
}
