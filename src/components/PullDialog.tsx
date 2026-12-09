import { useEffect, useState } from 'react';
import { Icon } from '@/components/Icon';
import type { PullStrategy, RemoteEntry } from '@/types';

export interface PullPrompt {
  mode: 'diverged' | 'no-upstream';
  ahead: number;
  behind: number;
  branch: string;
  remotes: RemoteEntry[];
  remoteBranches: string[];
}

interface PullOptions {
  strategy: PullStrategy;
  remote?: string;
  branch?: string;
  setUpstream: boolean;
}

interface Props {
  state: PullPrompt;
  onCancel: () => void;
  onConfirm: (options: PullOptions) => Promise<void>;
}

const STRATEGY_COPY: Record<PullStrategy, { title: string; desc: string }> = {
  rebase: {
    title: '变基',
    desc: '把本地提交重放到远程之后，历史保持一条直线；个人分支首选。',
  },
  merge: {
    title: '合并',
    desc: '生成一个合并提交，保留分叉历史；适合多人共享分支。',
  },
  'ff-only': {
    title: '仅快进',
    desc: '只在可以直接快进时拉取；出现分叉会停止，不做任何改写。',
  },
};

export function PullDialog({ state, onCancel, onConfirm }: Props) {
  const firstRemote = state.remotes[0]?.name ?? 'origin';
  const [remote, setRemote] = useState(firstRemote);
  const [branch, setBranch] = useState(state.branch || 'main');
  const [setUpstream, setSetUpstream] = useState(state.mode === 'no-upstream');
  const [strategy, setStrategy] = useState<PullStrategy>(state.mode === 'no-upstream' ? 'ff-only' : 'rebase');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setRemote(firstRemote);
  }, [firstRemote]);

  const strategies: PullStrategy[] =
    state.mode === 'diverged' ? ['rebase', 'merge'] : ['ff-only', 'rebase', 'merge'];

  const remoteChoices = state.remoteBranches
    .filter((name) => name.startsWith(`${remote}/`))
    .map((name) => name.slice(remote.length + 1));

  const submit = async () => {
    if (busy) return;
    setBusy(true);
    try {
      await onConfirm({
        strategy,
        remote: state.mode === 'no-upstream' ? remote : undefined,
        branch: state.mode === 'no-upstream' ? branch.trim() : undefined,
        setUpstream: state.mode === 'no-upstream' ? setUpstream : false,
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="dialog-mask" onMouseDown={(event) => event.target === event.currentTarget && onCancel()}>
      <div
        className="app-dialog pull-dialog"
        role="dialog"
        aria-modal="true"
        aria-label="拉取选项"
        onKeyDown={(event) => {
          if (event.key === 'Escape' && !busy) {
            event.preventDefault();
            onCancel();
          } else if (event.key === 'Enter' && !busy && !(event.target instanceof HTMLTextAreaElement)) {
            event.preventDefault();
            void submit();
          }
        }}
      >
        <div className="dialog-icon">
          <Icon name="download" size={18} />
        </div>
        <div className="dialog-copy">
          <b>{state.mode === 'no-upstream' ? '这个分支还没有上游' : '本地与远程已经分叉'}</b>
          <span>
            {state.mode === 'no-upstream'
              ? '选择要拉取的远程分支；拉取成功后可以把它设为当前分支的上游。'
              : `本地领先 ${state.ahead} 个提交，远程领先 ${state.behind} 个提交，需要决定如何接上远程。`}
          </span>
        </div>

        {state.mode === 'diverged' && (
          <div className="pull-metrics">
            <span><b>↑ {state.ahead}</b>本地提交</span>
            <span><b>↓ {state.behind}</b>远程提交</span>
          </div>
        )}

        {state.mode === 'no-upstream' && (
          <>
            <label className="dialog-field">
              <span>远程</span>
              <select className="select" value={remote} onChange={(event) => setRemote(event.target.value)}>
                {state.remotes.map((item) => (
                  <option key={item.name} value={item.name}>{item.name}</option>
                ))}
              </select>
            </label>
            <label className="dialog-field">
              <span>远程分支</span>
              <input
                value={branch}
                list="pull-remote-branches"
                onChange={(event) => setBranch(event.target.value)}
                placeholder="main"
                autoFocus
              />
              <datalist id="pull-remote-branches">
                {remoteChoices.map((name) => <option key={name} value={name} />)}
              </datalist>
            </label>
          </>
        )}

        <div className="pull-strategies">
          <span className="pull-strategies-title">拉取方式</span>
          {strategies.map((item) => (
            <button
              type="button"
              key={item}
              className={`pull-strategy ${strategy === item ? 'on' : ''}`}
              onClick={() => setStrategy(item)}
            >
              <span className="pull-radio" />
              <span className="pull-strategy-copy">
                <b>{STRATEGY_COPY[item].title}</b>
                <span>{STRATEGY_COPY[item].desc}</span>
              </span>
            </button>
          ))}
        </div>

        {state.mode === 'no-upstream' && (
          <label className="pull-check">
            <input type="checkbox" checked={setUpstream} onChange={(event) => setSetUpstream(event.target.checked)} />
            <span>拉取后设置上游，之后可直接推送/拉取</span>
          </label>
        )}

        <div className="dialog-actions">
          <button className="btn btn-sm" disabled={busy} onClick={onCancel}>取消</button>
          <button
            className="btn btn-sm btn-primary"
            disabled={busy || (state.mode === 'no-upstream' && !branch.trim())}
            onClick={() => void submit()}
          >
            {busy ? '正在拉取…' : state.mode === 'no-upstream' ? '拉取并设置上游' : '开始拉取'}
          </button>
        </div>
      </div>
    </div>
  );
}
