import { useEffect, useState } from 'react';
import { Icon } from '@/components/Icon';
import type { DirEntry } from '@/types';

export type FileDialogState =
  | { kind: 'newFile'; parent: string }
  | { kind: 'newDir'; parent: string }
  | { kind: 'rename'; entry: DirEntry }
  | { kind: 'move'; entry: DirEntry }
  | { kind: 'copy'; entry: DirEntry }
  | { kind: 'delete'; entry: DirEntry; permanent?: boolean };

interface Props {
  state: FileDialogState;
  busy: boolean;
  onCancel: () => void;
  onConfirm: (name?: string) => void;
}

function parentOf(path: string): string {
  const slash = path.lastIndexOf('/');
  return slash >= 0 ? path.slice(0, slash) : '';
}

function baseName(path: string): string {
  return path.split('/').filter(Boolean).pop() ?? path;
}

function copyPath(path: string): string {
  const parent = parentOf(path);
  const name = baseName(path);
  const dot = name.lastIndexOf('.');
  const copyName = dot > 0 ? `${name.slice(0, dot)}-copy${name.slice(dot)}` : `${name}-copy`;
  return parent ? `${parent}/${copyName}` : copyName;
}

export function FileActionDialog({ state, busy, onCancel, onConfirm }: Props) {
  const [value, setValue] = useState('');
  const isDelete = state.kind === 'delete';
  const isRename = state.kind === 'rename';
  const isMove = state.kind === 'move';
  const isCopy = state.kind === 'copy';
  const permanent = isDelete && !!state.permanent;
  const isPathDialog = isMove || isCopy;
  const parent =
    state.kind === 'rename' || state.kind === 'move' || state.kind === 'copy'
      ? parentOf(state.entry.path)
      : state.kind === 'delete'
        ? ''
        : state.parent;
  const target = state.kind === 'delete' ? state.entry.path : state.kind === 'newFile' || state.kind === 'newDir' ? state.parent : state.entry.path;

  useEffect(() => {
    if (isRename) setValue(baseName(state.entry.path));
    else if (isMove) setValue(state.entry.path);
    else if (isCopy) setValue(copyPath(state.entry.path));
    else setValue('');
  }, [state, isRename, isMove, isCopy]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !busy) onCancel();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [busy, onCancel]);

  const title =
    state.kind === 'newFile'
      ? '新建文件'
      : state.kind === 'newDir'
        ? '新建文件夹'
        : state.kind === 'rename'
          ? '重命名'
          : isMove
            ? '移动到…'
            : isCopy
              ? '复制到…'
              : permanent
                ? '直接删除'
                : '移到回收站';

  const hint =
    state.kind === 'newFile'
      ? parent
        ? `将在 ${parent}/ 下创建`
        : '将在仓库根目录创建'
      : state.kind === 'newDir'
        ? parent
          ? `将在 ${parent}/ 下创建`
          : '将在仓库根目录创建'
        : state.kind === 'rename'
          ? `当前位于 ${parent || '仓库根目录'}`
          : isMove
            ? `从 ${state.entry.path} 移动到仓库内的相对目标路径；目标不能已存在。`
            : isCopy
              ? `把 ${state.entry.path} 复制到仓库内的相对目标路径；目标不能已存在。`
              : permanent
                ? `${target} 会被直接删除，不进入回收站，也无法从回收站恢复。`
                : `${target} 会进入系统回收站，可从回收站恢复。`;

  return (
    <div className="dialog-mask" onMouseDown={(event) => { if (event.target === event.currentTarget) onCancel(); }}>
      <form
        className="app-dialog file-dialog"
        onSubmit={(event) => {
          event.preventDefault();
          if (!busy) onConfirm(isDelete && !isPathDialog ? undefined : value);
        }}
        onMouseDown={(event) => event.stopPropagation()}
      >
        <div className={`dialog-icon ${isDelete ? 'danger' : ''}`}>
          <Icon name={isDelete ? 'trash' : state.kind === 'newDir' ? 'folderPlus' : state.kind === 'newFile' ? 'filePlus' : isCopy ? 'copy' : isMove ? 'folder' : 'edit'} size={18} />
        </div>
        <div className="dialog-copy">
          <b>{title}</b>
          <span>{hint}</span>
        </div>
        {!isDelete && (
          <label className="dialog-field">
            <span>{isPathDialog ? '目标路径' : state.kind === 'rename' ? '新名称' : state.kind === 'newDir' ? '文件夹名' : '文件名'}</span>
            <input
              autoFocus
              value={value}
              disabled={busy}
              placeholder={isPathDialog ? '例如 docs/README-copy.md' : state.kind === 'newDir' ? '例如 drafts' : '例如 notes.md'}
              onChange={(event) => setValue(event.target.value)}
            />
          </label>
        )}
        <div className="dialog-actions">
          <button type="button" className="btn btn-sm" onClick={onCancel} disabled={busy}>取消</button>
          <button className={`btn btn-sm ${isDelete ? 'btn-danger' : 'btn-primary'}`} disabled={busy || (!isDelete && !value.trim())}>
            {busy ? '处理中…' : isDelete ? (permanent ? '直接删除' : '移到回收站') : isRename ? '重命名' : isMove ? '移动' : isCopy ? '复制' : '创建'}
          </button>
        </div>
      </form>
    </div>
  );
}
