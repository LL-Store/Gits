import { useEffect, useMemo, useState } from 'react';
import { Icon } from '@/components/Icon';
import { gitIdentity } from '@/lib/api';
import { useIdentitiesStore } from '@/stores/identities';
import type { GitIdentity } from '@/types';

export type IdentityChoice =
  | { kind: 'config' }
  | { kind: 'profile'; name: string; email: string };

interface Props {
  root: string;
  busy?: boolean;
  onCancel: () => void;
  onManage: () => void;
  onConfirm: (choice: IdentityChoice) => void;
}

const CONFIG_KEY = '__config__';

export function CommitIdentityDialog({ root, busy = false, onCancel, onManage, onConfirm }: Props) {
  const identities = useIdentitiesStore((state) => state.identities);
  const [config, setConfig] = useState<GitIdentity | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let alive = true;
    void gitIdentity(root).then((result) => {
      if (!alive) return;
      setConfig(result);
      // 默认选中老规矩；老规矩不可用时落到第一个可用档案。
      const fallback = result.configured ? CONFIG_KEY : identities[0]?.id ?? null;
      setSelected(fallback);
      setLoading(false);
    });
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [root]);

  const configUsable = !!config?.configured;
  const selectedProfile = useMemo(
    () => identities.find((item) => item.id === selected) ?? null,
    [identities, selected],
  );

  const blocked = loading || busy || !selected || (selected === CONFIG_KEY && !configUsable);

  const handleConfirm = () => {
    if (blocked) return;
    if (selected === CONFIG_KEY) onConfirm({ kind: 'config' });
    else if (selectedProfile) onConfirm({ kind: 'profile', name: selectedProfile.name, email: selectedProfile.email });
  };

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (busy || loading) return;
      if (event.key === 'Escape') onCancel();
      else if (event.key === 'Enter' && !blocked) {
        event.preventDefault();
        handleConfirm();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  });

  return (
    <div
      className="dialog-mask"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !busy) onCancel();
      }}
    >
      <div className="app-dialog" onMouseDown={(event) => event.stopPropagation()}>
        <div className="dialog-icon">
          <Icon name="user" size={18} />
        </div>
        <div className="dialog-copy">
          <b>选择本次提交身份</b>
          <span>所选身份仅对本次提交生效，不会写入 Git 配置。</span>
        </div>

        <div className="identity-options">
          <label
            className={`identity-option ${selected === CONFIG_KEY ? 'on' : ''} ${!configUsable ? 'disabled' : ''}`}
          >
            <input
              type="radio"
              name="commit-identity"
              checked={selected === CONFIG_KEY}
              disabled={!configUsable || busy}
              onChange={() => setSelected(CONFIG_KEY)}
            />
            <span className="identity-radio" />
            <span className="identity-copy">
              <span className="identity-title">当前 Git 身份（默认）</span>
              <span className="identity-meta">
                {configUsable && config ? `${config.name} <${config.email}>` : '未配置 user.name 或 user.email'}
              </span>
            </span>
          </label>

          {identities.map((item) => (
            <label
              key={item.id}
              className={`identity-option ${selected === item.id ? 'on' : ''}`}
            >
              <input
                type="radio"
                name="commit-identity"
                checked={selected === item.id}
                disabled={busy}
                onChange={() => setSelected(item.id)}
              />
              <span className="identity-radio" />
              <span className="identity-copy">
                <span className="identity-title">{item.name}</span>
                <span className="identity-meta">
                  &lt;{item.email}&gt;
                  {item.note && <em className="identity-note">{item.note}</em>}
                </span>
              </span>
            </label>
          ))}

          {identities.length === 0 && !loading && (
            <div className="identity-empty">还没有维护档案，可在设置页新增。</div>
          )}
        </div>

        <div className="identity-manage">
          <button type="button" className="link-button" onClick={onManage}>
            去管理提交身份
          </button>
        </div>

        <div className="dialog-actions">
          <button type="button" className="btn btn-sm" onClick={onCancel} disabled={busy}>
            取消
          </button>
          <button
            type="button"
            className="btn btn-sm btn-primary"
            disabled={busy || blocked}
            onClick={handleConfirm}
          >
            {busy ? '处理中…' : '提交'}
          </button>
        </div>
      </div>
    </div>
  );
}
