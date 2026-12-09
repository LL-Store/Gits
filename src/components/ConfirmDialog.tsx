import { useEffect, useState } from 'react';
import { Icon } from '@/components/Icon';

export interface ConfirmOption {
  id: string;
  label: string;
  hint?: string;
  defaultChecked?: boolean;
}

export interface ConfirmSecondary {
  label: string;
  onSelect: (checked: string[]) => void | Promise<void>;
}

export interface ConfirmState {
  title: string;
  message: string;
  confirmLabel: string;
  danger?: boolean;
  icon?: string;
  /** 需要用户在弹框里勾选处理范围时使用；一项都不勾选时确认按钮不可用。 */
  options?: ConfirmOption[];
  /** 左侧次要动作；存在时隐藏默认“取消”，主确认按钮保留在右侧。 */
  secondary?: ConfirmSecondary;
  onConfirm: (checked: string[]) => void | Promise<void>;
}

interface Props {
  state: ConfirmState;
  busy?: boolean;
  onCancel: () => void;
}

export function ConfirmDialog({ state, busy = false, onCancel }: Props) {
  const [checked, setChecked] = useState<string[]>([]);
  const secondary = state.secondary;

  useEffect(() => {
    setChecked((state.options ?? []).filter((item) => item.defaultChecked).map((item) => item.id));
  }, [state]);

  const toggle = (id: string) =>
    setChecked((current) => (current.includes(id) ? current.filter((item) => item !== id) : [...current, id]));

  const blocked = !!state.options?.length && checked.length === 0;

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (busy) return;
      if (event.key === 'Escape') {
        onCancel();
      } else if (event.key === 'Enter' && !blocked) {
        event.preventDefault();
        void state.onConfirm(checked);
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [blocked, busy, checked, onCancel, state]);

  return (
    <div
      className="dialog-mask"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !busy) onCancel();
      }}
    >
      <div className="app-dialog" onMouseDown={(event) => event.stopPropagation()}>
        <div className={`dialog-icon ${state.danger ? 'danger' : ''}`}>
          <Icon name={state.icon ?? (state.danger ? 'trash' : 'warn')} size={18} />
        </div>
        <div className="dialog-copy">
          <b>{state.title}</b>
          <span>{state.message}</span>
        </div>
        {!!state.options?.length && (
          <div className="dialog-options">
            {state.options.map((option) => {
              const on = checked.includes(option.id);
              return (
                <label key={option.id} className={`dialog-check ${on ? 'on' : ''}`}>
                  <input type="checkbox" checked={on} onChange={() => toggle(option.id)} disabled={busy} />
                  <span className="dialog-check-copy">
                    {option.label}
                    {option.hint && <em>{option.hint}</em>}
                  </span>
                </label>
              );
            })}
          </div>
        )}
        <div className="dialog-actions">
          {secondary ? (
            <button
              type="button"
              className="btn btn-sm"
              disabled={busy}
              onClick={() => void secondary.onSelect(checked)}
            >
              {secondary.label}
            </button>
          ) : (
            <button type="button" className="btn btn-sm" onClick={onCancel} disabled={busy}>
              取消
            </button>
          )}
          <button
            type="button"
            className={`btn btn-sm ${state.danger ? 'btn-danger' : 'btn-primary'}`}
            disabled={busy || blocked}
            onClick={() => void state.onConfirm(checked)}
          >
            {busy ? '处理中…' : state.confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
