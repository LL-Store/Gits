import { useState, type MouseEvent as ReactMouseEvent } from 'react';
import { BrandMark } from '@/components/BrandMark';
import { ContextMenu, type ContextMenuState } from '@/components/ContextMenu';
import { Icon } from '@/components/Icon';
import { isTauri, openDetachedWindow, openFileDialog, openFolderDialog } from '@/lib/api';
import { PROJECT } from '@/lib/project';
import { useRepoStore } from '@/stores/repo';
import { useUiStore } from '@/stores/ui';

function nameOf(path: string): string {
  return path.replace(/\/+$/, '').split('/').filter(Boolean).pop() || path;
}

export function Welcome() {
  const recent = useRepoStore((state) => state.recent);
  const status = useRepoStore((state) => state.status);
  const openWorkspace = useRepoStore((state) => state.openWorkspace);
  const removeRecent = useRepoStore((state) => state.removeRecent);
  const showToast = useUiStore((state) => state.showToast);
  const [busy, setBusy] = useState(false);
  const [menu, setMenu] = useState<ContextMenuState | null>(null);

  const chooseFolder = async () => {
    setBusy(true);
    try {
      const path = await openFolderDialog();
      if (path) await openWorkspace(path);
    } catch (error) {
      showToast(`打开文件夹失败：${String(error)}`, 'fail');
    } finally {
      setBusy(false);
    }
  };

  const chooseFolderWindow = async () => {
    setBusy(true);
    try {
      const path = await openFolderDialog();
      if (!path) return;
      await openDetachedWindow('workspace', path);
    } catch (error) {
      showToast(`新建窗口失败：${String(error)}`, 'fail');
    } finally {
      setBusy(false);
    }
  };

  const chooseFileWindow = async () => {
    setBusy(true);
    try {
      const path = await openFileDialog();
      if (!path) return;
      const sep = Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\'));
      let root = sep > 0 ? path.slice(0, sep) : '/';
      if (/^[A-Za-z]:$/.test(root)) root += '\\';
      const name = path.slice(sep + 1);
      await openDetachedWindow('file', root, name);
    } catch (error) {
      showToast(`打开文件窗口失败：${String(error)}`, 'fail');
    } finally {
      setBusy(false);
    }
  };

  const openRecentMenu = (event: ReactMouseEvent, path: string) => {
    event.preventDefault();
    setMenu({
      x: event.clientX,
      y: event.clientY,
      items: [
        {
          label: '在新窗口打开',
          icon: 'external',
          onSelect: () => {
            setMenu(null);
            void openDetachedWindow('workspace', path).catch((error) => {
              showToast(`新建窗口失败：${String(error)}`, 'fail');
            });
          },
        },
        {
          label: '复制路径',
          icon: 'copy',
          onSelect: () => {
            setMenu(null);
            if (!navigator.clipboard) {
              showToast('当前环境不支持剪贴板', 'info');
              return;
            }
            void navigator.clipboard.writeText(path)
              .then(() => showToast('已复制路径', 'ok'))
              .catch((error) => showToast(`复制失败：${String(error)}`, 'fail'));
          },
        },
        {
          label: '移除记录',
          icon: 'trash',
          danger: true,
          separatorBefore: true,
          onSelect: () => {
            setMenu(null);
            removeRecent(path);
          },
        },
      ],
    });
  };

  return (
    <div className="welcome">
      {!isTauri() && (
        <div className="preview-banner">
          <Icon name="info" size={13} />
          浏览器预览正在使用示例数据；桌面版通过 Tauri 调用系统 git。
        </div>
      )}
      <div className="welcome-grid">
        <div>
          <div className="welcome-brand">
            <BrandMark size={44} />
            <b>Gits</b>
            <span className="ver">{PROJECT.version}</span>
          </div>
          <h1>打开一个文件夹</h1>
          <p className="lead">
            一个窗口只维护一个文件夹工作区。打开 Git 仓库后，可以浏览文件、查看变更与差异；<br />
            普通文件夹也能打开，只是 Git 功能置灰。
          </p>

          <div className="welcome-actions">
            <button className="btn btn-primary" disabled={busy} onClick={() => void chooseFolder()}>
              <Icon name="folder" size={14} />
              {busy || status === 'loading' ? '正在打开…' : '打开文件夹…'}
            </button>
            <button className="btn" disabled={busy} onClick={() => void chooseFolderWindow()}>
              <Icon name="external" size={14} />
              新窗口打开文件夹
            </button>
            <button className="btn" disabled={busy} onClick={() => void chooseFileWindow()}>
              <Icon name="file" size={14} />
              新窗口打开文件…
            </button>
          </div>

          <div className="welcome-recent">
            <div className="welcome-recent-head">
              <span>最近打开</span>
              <span className="grow" />
              <span className="muted">保留最近 10 条</span>
            </div>
            {recent.length === 0 && (
              <div className="empty-recent">
                <Icon name="clock" size={16} />
                还没有最近打开；选择一个文件夹开始。
              </div>
            )}
            {recent.map((path) => (
              <button
                key={path}
                className="recent-row"
                onClick={() => void openWorkspace(path)}
                onContextMenu={(event) => openRecentMenu(event, path)}
              >
                <span className="r-ico"><Icon name={path.endsWith('.md') ? 'file' : 'repo'} size={16} /></span>
                <span className="r-meta">
                  <span className="r-name">{nameOf(path)}</span>
                  <span className="r-path">{path}</span>
                </span>
                <Icon name="chev" size={14} />
              </button>
            ))}
          </div>
        </div>

        <div className="welcome-side">
          <div className="welcome-side-title"><Icon name="info" size={14} />这一版已经接上的能力</div>
          <ul>
            <li>打开文件夹，识别 Git 仓库、当前分支与 ahead / behind。</li>
            <li>文件树支持新建、重命名、移动、复制、移入回收站与直接删除。</li>
            <li>暂存、取消暂存、撤销和提交；点击变更查看差异，操作写入右侧日志。</li>
            <li>CodeMirror 编辑器、版本图、提交图、分支合并 / 变基、标签与远程同步。</li>
            <li>多窗口 / 单文件窗口、stash、图片预览与在系统终端打开仓库。</li>
          </ul>
          <div className="welcome-note">
            密码与 token 仍交给系统 git / SSH agent 管理，Gits 不保存凭据。
          </div>
        </div>
      </div>
      {menu && <ContextMenu menu={menu} onClose={() => setMenu(null)} />}
    </div>
  );
}
