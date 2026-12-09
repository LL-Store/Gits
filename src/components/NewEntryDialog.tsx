import { useEffect, useRef, useState } from 'react';
import { Icon } from '@/components/Icon';
import { useNewEntryStore } from '@/stores/new-entry';
import { useRepoStore } from '@/stores/repo';

/** 新建文件 / 文件夹：资源管理器标题栏、⌘N、命令面板共用。 */
export function NewEntryDialog() {
  const kind = useNewEntryStore((state) => state.kind);
  const parent = useNewEntryStore((state) => state.parent);
  const close = useNewEntryStore((state) => state.close);
  const createFileEntry = useRepoStore((state) => state.createFileEntry);
  const createFolderEntry = useRepoStore((state) => state.createFolderEntry);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!kind) return;
    setName('');
    setBusy(false);
    const timer = window.setTimeout(() => inputRef.current?.focus(), 30);
    return () => window.clearTimeout(timer);
  }, [kind, parent]);

  if (!kind) return null;
  const isFile = kind === 'file';

  const submit = async () => {
    if (busy) return;
    const value = name.trim();
    if (!value) return;
    setBusy(true);
    const ok = isFile ? await createFileEntry(parent, value) : await createFolderEntry(parent, value);
    setBusy(false);
    if (ok) close();
  };

  return (
    <div className="dialog-mask" onMouseDown={(event) => event.target === event.currentTarget && close()}>
      <form
        className="app-dialog"
        role="dialog"
        aria-modal="true"
        aria-label={isFile ? '新建文件' : '新建文件夹'}
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
      >
        <div className="dialog-icon">
          <Icon name={isFile ? 'filePlus' : 'folderPlus'} size={18} />
        </div>
        <div className="dialog-copy">
          <b>{isFile ? '新建文件' : '新建文件夹'}</b>
          <span>位置：{parent || '仓库根目录'}/</span>
        </div>
        <div className="dialog-field">
          <span>{isFile ? '文件名（含扩展名）' : '文件夹名'}</span>
          <input
            ref={inputRef}
            value={name}
            disabled={busy}
            placeholder={isFile ? '例如 index.ts' : '例如 components'}
            onChange={(event) => setName(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault();
                void submit();
              } else if (event.key === 'Escape' && !busy) {
                close();
              }
            }}
          />
        </div>
        <div className="dialog-actions">
          <button type="button" className="btn btn-sm" onClick={close} disabled={busy}>
            取消
          </button>
          <button type="submit" className="btn btn-sm btn-primary" disabled={busy || !name.trim()}>
            {busy ? '创建中…' : '创建'}
          </button>
        </div>
      </form>
    </div>
  );
}
