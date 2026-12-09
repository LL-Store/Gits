import { useEffect, useRef, useState } from 'react';
import { Icon } from '@/components/Icon';
import { gitConflictSides } from '@/lib/api';
import { useRepoStore } from '@/stores/repo';
import type { ConflictSides, GitOperation } from '@/types';

interface Props {
  path: string;
  operation: GitOperation;
  onClose: () => void;
}

function CodePane({
  title,
  tone,
  text,
  scrollRef,
  onScroll,
}: {
  title: string;
  tone?: 'ours' | 'theirs' | 'result';
  text: string;
  scrollRef: (node: HTMLDivElement | null) => void;
  onScroll: (event: React.UIEvent<HTMLDivElement>) => void;
}) {
  const lines = (text.endsWith('\n') ? text.slice(0, -1) : text).split('\n');
  return (
    <section className={`conflict-pane ${tone ?? ''}`}>
      <div className="conflict-pane-head">{title}</div>
      <div className="conflict-code" ref={scrollRef} onScroll={onScroll}>
        {lines.map((line, index) => (
          <div className="conflict-line" key={index}>
            <span className="conflict-ln">{index + 1}</span>
            <code>{line || ' '}</code>
          </div>
        ))}
      </div>
    </section>
  );
}

export function ConflictDialog({ path, operation, onClose }: Props) {
  const workspace = useRepoStore((state) => state.workspace);
  const resolveConflict = useRepoStore((state) => state.resolveConflict);
  const stagePaths = useRepoStore((state) => state.stagePaths);
  const selectFile = useRepoStore((state) => state.selectFile);
  const [sides, setSides] = useState<ConflictSides | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const panes = useRef<Array<HTMLDivElement | null>>([]);

  useEffect(() => {
    let disposed = false;
    setLoading(true);
    void gitConflictSides(workspace?.root ?? '', path)
      .then((result) => {
        if (!disposed) setSides(result);
      })
      .catch((error) => {
        if (!disposed) {
          setSides({
            ours: '', base: '', theirs: '', working: '', binary: false, tooLarge: false,
            error: error instanceof Error ? error.message : String(error),
          });
        }
      })
      .finally(() => {
        if (!disposed) setLoading(false);
      });
    return () => { disposed = true; };
  }, [path, workspace?.root]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !busy) onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [busy, onClose]);

  const syncScroll = (index: number) => (event: React.UIEvent<HTMLDivElement>) => {
    const top = event.currentTarget.scrollTop;
    panes.current.forEach((pane, paneIndex) => {
      if (pane && paneIndex !== index) pane.scrollTop = top;
    });
  };

  const labels = operation === 'rebase'
    ? { ours: '目标分支（ours）', theirs: '本次重放提交（theirs）' }
    : operation === 'merge'
      ? { ours: '当前分支（ours）', theirs: '对方分支（theirs）' }
      : { ours: '当前版本（ours）', theirs: '对方版本（theirs）' };

  const resolve = async (side: 'ours' | 'theirs') => {
    setBusy(side);
    const result = await resolveConflict(path, side);
    setBusy(null);
    if (result.ok) onClose();
  };

  const markResolved = async () => {
    setBusy('stage');
    const result = await stagePaths([path]);
    setBusy(null);
    if (result.ok) onClose();
  };

  return (
    <div className="dialog-mask" onMouseDown={(event) => event.target === event.currentTarget && !busy && onClose()}>
      <div className="conflict-dialog" onMouseDown={(event) => event.stopPropagation()} role="dialog" aria-modal="true" aria-label="冲突三方对比">
        <div className="conflict-head">
          <span className="dialog-icon danger"><Icon name="warn" size={18} /></span>
          <div className="dialog-copy">
            <b>解决冲突 · {path}</b>
            <span>
              左：{labels.ours} · 中：当前工作区 · 右：{labels.theirs}
            </span>
          </div>
          <span className="grow" />
          <span className={`badge-muted conflict-op ${operation}`}>{operation === 'none' ? 'stash / 其他' : operation}</span>
          <button className="icon-btn" title="关闭" disabled={!!busy} onClick={onClose}>
            <Icon name="x" size={14} />
          </button>
        </div>

        {loading && <div className="conflict-loading">正在读取三个版本…</div>}
        {!loading && sides?.error && (
          <div className="conflict-error">
            <Icon name="warn" size={14} />
            {sides.error}
          </div>
        )}
        {!loading && sides && !sides.error && sides.binary && (
          <div className="conflict-error">
            <Icon name="warn" size={14} />
            这是二进制文件，无法在文本面板中比较；请使用“使用当前版本”或“使用对方版本”，或在外部工具中处理。
          </div>
        )}
        {!loading && sides && !sides.error && !sides.binary && (
          <div className="conflict-grid">
            <CodePane title={labels.ours} tone="ours" text={sides.ours} scrollRef={(node) => { panes.current[0] = node; }} onScroll={syncScroll(0)} />
            <CodePane title="工作区（含冲突标记）" tone="result" text={sides.working} scrollRef={(node) => { panes.current[1] = node; }} onScroll={syncScroll(1)} />
            <CodePane title={labels.theirs} tone="theirs" text={sides.theirs} scrollRef={(node) => { panes.current[2] = node; }} onScroll={syncScroll(2)} />
          </div>
        )}

        {sides?.tooLarge && (
          <div className="conflict-footnote">文件较大，三个版本都只截取了前 300KB；建议在编辑器中处理。</div>
        )}
        <div className="conflict-actions">
          <button
            className="btn btn-sm"
            disabled={!!busy || !sides || sides.binary}
            onClick={() => {
              onClose();
              void selectFile(path);
            }}
          >
            <Icon name="edit" size={12} />在编辑器中打开
          </button>
          <span className="grow" />
          <button className="btn btn-sm" disabled={!!busy} onClick={onClose}>取消</button>
          <button className="btn btn-sm" disabled={!!busy || !sides || !!sides.error} onClick={() => void resolve('ours')}>
            {busy === 'ours' ? '应用中…' : '使用当前版本'}
          </button>
          <button className="btn btn-sm" disabled={!!busy || !sides || !!sides.error} onClick={() => void resolve('theirs')}>
            {busy === 'theirs' ? '应用中…' : '使用对方版本'}
          </button>
          <button className="btn btn-sm btn-primary" disabled={!!busy || !sides || !!sides.error} onClick={() => void markResolved()}>
            {busy === 'stage' ? '处理中…' : '已手工解决'}
          </button>
        </div>
      </div>
    </div>
  );
}
