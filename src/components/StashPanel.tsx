import { useEffect, useState } from 'react';
import { Icon } from '@/components/Icon';
import { gitStashApply, gitStashDrop, gitStashList, gitStashPop, gitStashSave } from '@/lib/api';
import { useRepoStore } from '@/stores/repo';
import { useUiStore } from '@/stores/ui';
import type { StashEntry } from '@/types';

export function StashPanel({ onClose }: { onClose: () => void }) {
  const workspace = useRepoStore((state) => state.workspace);
  const syncState = useRepoStore((state) => state.syncState);
  const refresh = useRepoStore((state) => state.refresh);
  const showToast = useUiStore((state) => state.showToast);
  const pushCommand = useUiStore((state) => state.pushCommand);
  const requestConfirm = useUiStore((state) => state.requestConfirm);
  const closeConfirm = useUiStore((state) => state.closeConfirm);
  const [stashes, setStashes] = useState<StashEntry[]>([]);
  const [message, setMessage] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);

  const root = workspace?.root;
  const changeCount = (workspace?.entries ?? []).filter((entry) => !entry.ignored).length;
  const operationActive = (syncState?.operation ?? 'none') !== 'none';

  const load = async () => {
    if (!root) {
      setStashes([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      setStashes(await gitStashList(root));
    } catch (error) {
      const text = error instanceof Error ? error.message : String(error);
      showToast(`读取 stash 失败：${text}`, 'fail');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [root]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !busy) onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [busy, onClose]);

  const save = async () => {
    if (!root || busy || operationActive || changeCount === 0) return;
    setBusy('save');
    try {
      const result = await gitStashSave(root, message);
      pushCommand({
        command: `git stash push --include-untracked -m "${message.trim() || 'WIP'}"`,
        note: '暂存当前工作区与未被跟踪文件',
        status: result.ok ? 'ok' : 'fail',
        detail: (result.ok ? result.stdout : result.stderr).trim().slice(0, 220),
      });
      if (!result.ok) {
        showToast(result.stderr.trim() || '暂存现场失败', 'fail');
        return;
      }
      if (result.stdout.includes('No local changes')) {
        showToast('工作区没有可暂存的更改', 'info');
      } else {
        setMessage('');
        showToast('已暂存当前更改', 'ok');
      }
      await refresh();
      await load();
    } catch (error) {
      showToast(error instanceof Error ? error.message : String(error), 'fail');
    } finally {
      setBusy(null);
    }
  };

  const apply = async (entry: StashEntry, pop: boolean) => {
    if (!root || busy) return;
    setBusy(pop ? `pop-${entry.index}` : `apply-${entry.index}`);
    try {
      const result = pop ? await gitStashPop(root, entry.index) : await gitStashApply(root, entry.index);
      pushCommand({
        command: `git stash ${pop ? 'pop' : 'apply'} ${entry.selector}`,
        note: `${pop ? '弹出' : '应用'} stash：${entry.message}`,
        status: result.ok ? 'ok' : 'fail',
        detail: (result.ok ? result.stdout : result.stderr).trim().slice(0, 220),
      });
      await refresh();
      await load();
      if (!result.ok) {
        showToast(`${pop ? '弹出' : '应用'} stash 产生冲突或失败：${result.stderr.trim() || '请检查工作区'}`, 'fail');
      } else {
        showToast(`已${pop ? '弹出' : '应用'} ${entry.selector}`, 'ok');
      }
    } catch (error) {
      showToast(error instanceof Error ? error.message : String(error), 'fail');
    } finally {
      setBusy(null);
    }
  };

  const drop = (entry: StashEntry) => {
    if (!root || busy) return;
    requestConfirm({
      title: '删除这个 stash？',
      message: `${entry.selector} 会从本机 stash 列表永久移除；如果还需要这些改动，请先应用。`,
      confirmLabel: '删除 stash',
      danger: true,
      onConfirm: async () => {
        closeConfirm();
        setBusy(`drop-${entry.index}`);
        try {
          const result = await gitStashDrop(root, entry.index);
          pushCommand({
            command: `git stash drop ${entry.selector}`,
            note: `删除 stash：${entry.message}`,
            status: result.ok ? 'ok' : 'fail',
            detail: (result.ok ? result.stdout : result.stderr).trim().slice(0, 220),
          });
          if (result.ok) showToast(`已删除 ${entry.selector}`, 'ok');
          else showToast(result.stderr.trim() || '删除 stash 失败', 'fail');
          await load();
          await refresh();
        } finally {
          setBusy(null);
        }
      },
    });
  };

  return (
    <div className="dialog-mask" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <div className="stash-dialog" onMouseDown={(event) => event.stopPropagation()} role="dialog" aria-modal="true" aria-label="暂存现场">
        <div className="stash-head">
          <span className="dialog-icon"><Icon name="stash" size={18} /></span>
          <div className="dialog-copy">
            <b>暂存现场</b>
            <span>
              {workspace?.branch || '未打开仓库'} · {stashes.length} 个 stash
              {changeCount > 0 ? ` · ${changeCount} 项未提交更改` : ' · 工作区干净'}
            </span>
          </div>
          <span className="grow" />
          <button className="icon-btn" title="关闭" disabled={!!busy} onClick={onClose}>
            <Icon name="x" size={14} />
          </button>
        </div>

        <div className="stash-save">
          <input
            value={message}
            onChange={(event) => setMessage(event.target.value)}
            placeholder="stash 说明（可选）"
            disabled={!!busy || operationActive || changeCount === 0}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault();
                void save();
              }
            }}
          />
          <button
            className="btn btn-sm btn-primary"
            disabled={!!busy || operationActive || changeCount === 0}
            title={operationActive ? '先完成当前合并/变基' : changeCount === 0 ? '工作区干净' : '暂存全部工作区更改'}
            onClick={() => void save()}
          >
            {busy === 'save' ? '暂存中…' : '暂存当前更改'}
          </button>
        </div>
        {operationActive && (
          <div className="stash-warn">
            <Icon name="warn" size={13} />
            当前有未完成的合并或变基，先处理冲突或中止后再暂存。
          </div>
        )}

        <div className="stash-list">
          {loading && <div className="stash-empty">读取中…</div>}
          {!loading && stashes.length === 0 && (
            <div className="stash-empty">
              <Icon name="stash" size={24} />
              <b>还没有 stash</b>
              <span>临时切换分支前，可以把未提交更改暂存在这里。</span>
            </div>
          )}
          {stashes.map((entry) => (
            <div className="stash-row" key={entry.selector}>
              <span className="stash-row-icon"><Icon name="archive" size={14} /></span>
              <div className="stash-row-copy">
                <b>{entry.message.replace(/^WIP on [^:]+: /, '').replace(/^On [^:]+: /, '') || 'WIP'}</b>
                <span>{entry.selector} · {entry.branch || '未知分支'} · {entry.date.slice(0, 16)}</span>
              </div>
              <span className="grow" />
              <button className="btn btn-sm" disabled={!!busy} onClick={() => void apply(entry, false)}>
                {busy === `apply-${entry.index}` ? '应用中…' : '应用'}
              </button>
              <button className="btn btn-sm" disabled={!!busy} onClick={() => void apply(entry, true)}>
                {busy === `pop-${entry.index}` ? '弹出中…' : '弹出'}
              </button>
              <button className="icon-btn" title="删除 stash" disabled={!!busy} onClick={() => drop(entry)}>
                <Icon name="trash" size={13} />
              </button>
            </div>
          ))}
        </div>

        <div className="stash-foot">
          <Icon name="info" size={13} />
          应用不会删除记录；弹出是应用成功后删除记录。暂存时会一并包含未跟踪文件。
        </div>
      </div>
    </div>
  );
}
