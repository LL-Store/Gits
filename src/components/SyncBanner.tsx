import { useState } from 'react';
import { Icon } from '@/components/Icon';
import { useRepoStore } from '@/stores/repo';
import { useUiStore } from '@/stores/ui';
import type { GitOperation } from '@/types';

const LABELS: Record<GitOperation, string> = {
  none: '同步',
  merge: '合并',
  rebase: '变基',
  'cherry-pick': '拣选',
  revert: '还原',
};

export function SyncBanner() {
  const workspace = useRepoStore((state) => state.workspace);
  const syncState = useRepoStore((state) => state.syncState);
  const continueSync = useRepoStore((state) => state.continueSync);
  const abortSync = useRepoStore((state) => state.abortSync);
  const requestConfirm = useUiStore((state) => state.requestConfirm);
  const closeConfirm = useUiStore((state) => state.closeConfirm);
  const [busy, setBusy] = useState<'continue' | 'abort' | null>(null);

  if (!workspace?.isRepo || !syncState) return null;
  const operation = syncState.operation;
  const standalone = operation === 'none';
  const pending = syncState.conflicts.length;
  if (standalone && pending === 0) return null;

  const label = standalone ? '冲突' : LABELS[operation];
  const done = !standalone && pending === 0;

  return (
    <div className={`sync-banner ${done ? 'ready' : ''}`} role="status">
      <span className="sync-banner-icon">
        <Icon name={done ? 'check' : 'warn'} size={14} strokeWidth={2} />
      </span>
      <div className="sync-banner-copy">
        <b>{standalone ? '工作区有冲突' : `${label}未完成`}</b>
        <span>
          {standalone
            ? `还有 ${pending} 个文件存在冲突，通常来自 stash 应用；解决后在“更改”面板暂存。`
            : done
              ? '冲突已全部解决，可以继续；也可以中止并回到操作前。'
              : `还有 ${pending} 个文件存在冲突，请在“更改”面板逐个解决。`}
        </span>
      </div>
      <span className="grow" />
      {!standalone && (
        <>
          <button
            className="btn btn-sm sync-banner-btn"
            disabled={busy !== null}
            onClick={() => {
              requestConfirm({
                title: `中止${label}？`,
                message: `已经处理的冲突进度会丢失，工作区回到${label}开始前的状态。`,
                confirmLabel: `中止${label}`,
                danger: true,
                onConfirm: () => {
                  closeConfirm();
                  setBusy('abort');
                  void abortSync().finally(() => setBusy(null));
                },
              });
            }}
          >
            {busy === 'abort' ? '正在中止…' : `中止${label}`}
          </button>
          <button
            className="btn btn-sm btn-primary sync-banner-btn"
            disabled={!done || busy !== null}
            title={done ? `完成${label}` : '先解决全部冲突'}
            onClick={() => {
              setBusy('continue');
              void continueSync().finally(() => setBusy(null));
            }}
          >
            {busy === 'continue' ? '正在继续…' : `继续${label}`}
          </button>
        </>
      )}
    </div>
  );
}
