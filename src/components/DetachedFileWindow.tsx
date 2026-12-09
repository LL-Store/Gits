import { BrandMark } from '@/components/BrandMark';
import { CodeEditor } from '@/components/CodeEditor';
import { Icon } from '@/components/Icon';
import { isTauri } from '@/lib/api';
import { revealInFinder } from '@/lib/file-actions';
import { useEditorStore } from '@/stores/editor';
import { useUiStore } from '@/stores/ui';

export function DetachedFileWindow({ loading = false }: { loading?: boolean }) {
  const tabs = useEditorStore((state) => state.tabs);
  const activeId = useEditorStore((state) => state.activeId);
  const setContent = useEditorStore((state) => state.setContent);
  const save = useEditorStore((state) => state.save);
  const reload = useEditorStore((state) => state.reload);
  const toast = useUiStore((state) => state.toast);
  const active = tabs.find((tab) => tab.id === activeId && tab.kind === 'file')
    ?? tabs.find((tab) => tab.kind === 'file')
    ?? null;

  return (
    <div className="detached-window">
      <header className={`detached-titlebar ${isTauri() ? 'tauri' : 'web'}`}>
        {!isTauri() && (
          <div className="traffic">
            <span />
            <span />
            <span />
          </div>
        )}
        <div className="detached-brand" data-tauri-drag-region>
          <BrandMark size={26} />
          <span>Gits</span>
        </div>
        <div className="detached-head-main" data-tauri-drag-region>
          <span className="detached-title">{active?.title ?? '打开文件'}</span>
          {active && active.path !== active.title && <span className="detached-path">{active.path}</span>}
        </div>
        <div className="detached-actions">
          {active && (
            <>
              <button
                className="icon-btn"
                title="在 Finder 中显示"
                onClick={() => void revealInFinder(active.root, active.path)}
              >
                <Icon name="folderOpen" />
              </button>
              <button
                className="btn btn-sm detached-save"
                disabled={!active.dirty}
                onClick={() => void save(active.id)}
              >
                <Icon name="check" size={12} />
                保存
              </button>
            </>
          )}
        </div>
      </header>

      <div className={`detached-body ${loading ? 'is-loading' : ''}`}>
        {loading && (
          <div className="detached-loading">
            <span className="spinner" />
            正在打开文件…
          </div>
        )}
        {!loading && !active && (
          <div className="empty-main">
            <Icon name="file" size={28} />
            <b>没有可显示的文件</b>
            <p>关闭这个窗口，或回到主窗口重新打开文件。</p>
          </div>
        )}
        {!loading && active && (
          <CodeEditor
            tab={active}
            onChange={(content) => setContent(active.id, content)}
            onSave={(force) => void save(active.id, force)}
            onReload={() => void reload(active.id)}
          />
        )}
      </div>

      {toast && <div className={`toast ${toast.tone}`}><Icon name={toast.tone === 'ok' ? 'check' : toast.tone === 'fail' ? 'x' : 'info'} size={14} />{toast.text}</div>}
    </div>
  );
}
