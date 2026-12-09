import { useEffect, useRef, useState, type ReactNode } from 'react';
import { BranchView } from '@/components/BranchView';
import { ContextMenu, type ContextMenuState } from '@/components/ContextMenu';
import { openDetachedWindow } from '@/lib/api';
import { revealInFinder } from '@/lib/file-actions';
import { CodeEditor } from '@/components/CodeEditor';
import { Icon } from '@/components/Icon';
import { useEditorStore } from '@/stores/editor';
import { useUiStore } from '@/stores/ui';

export function EditorArea({ fallback }: { fallback?: ReactNode }) {
  const tabs = useEditorStore((state) => state.tabs);
  const activeId = useEditorStore((state) => state.activeId);
  const activate = useEditorStore((state) => state.activate);
  const closeTab = useEditorStore((state) => state.closeTab);
  const setContent = useEditorStore((state) => state.setContent);
  const save = useEditorStore((state) => state.save);
  const reload = useEditorStore((state) => state.reload);
  const closeOthers = useEditorStore((state) => state.closeOthers);
  const closeAll = useEditorStore((state) => state.closeAll);
  const showToast = useUiStore((state) => state.showToast);
  const [menu, setMenu] = useState<ContextMenuState | null>(null);
  const barRef = useRef<HTMLDivElement | null>(null);
  const [scrolled, setScrolled] = useState({ left: false, right: false });

  const measure = () => {
    const node = barRef.current;
    if (!node) return;
    const max = node.scrollWidth - node.clientWidth;
    setScrolled({ left: node.scrollLeft > 1, right: max > 1 && node.scrollLeft < max - 1 });
  };

  useEffect(() => {
    measure();
    const node = barRef.current;
    if (!node) return;
    const current = node.querySelector<HTMLElement>('[data-active="true"]');
    current?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    node.addEventListener('scroll', measure, { passive: true });
    window.addEventListener('resize', measure);
    return () => {
      node.removeEventListener('scroll', measure);
      window.removeEventListener('resize', measure);
    };
    // 标签数量或激活态变化后重新测量可滚动区间
  }, [tabs.length, activeId]);

  const scrollBy = (delta: number) => {
    barRef.current?.scrollBy({ left: delta, behavior: 'smooth' });
  };

  if (!tabs.length) return <>{fallback ?? null}</>;

  const active = tabs.find((tab) => tab.id === activeId) ?? null;

  return (
    <div className="editor-area">
      <div className="editor-tabbar-wrap">
      <div
        className="editor-tabbar"
        role="tablist"
        ref={barRef}
        onWheel={(event) => {
          const node = barRef.current;
          if (!node || node.scrollWidth <= node.clientWidth) return;
          if (Math.abs(event.deltaX) > Math.abs(event.deltaY)) return;
          event.preventDefault();
          node.scrollLeft += event.deltaY;
        }}
      >
        {tabs.map((tab) => (
          <button
            key={tab.id}
            className={`editor-tab ${tab.id === active?.id ? 'on' : ''}`}
            data-active={tab.id === active?.id}
            role="tab"
            aria-selected={tab.id === active?.id}
            title={tab.path || tab.title}
            onClick={() => activate(tab.id)}
            onContextMenu={(event) => {
              event.preventDefault();
              activate(tab.id);
              setMenu({
                x: event.clientX,
                y: event.clientY,
                items: [
                  { label: '关闭标签', icon: 'x', onSelect: () => closeTab(tab.id) },
                  { label: '关闭其他标签', icon: 'x', onSelect: () => closeOthers() },
                  { label: '关闭全部标签', icon: 'x', onSelect: () => closeAll() },
                  ...(tab.kind === 'file'
                    ? [
                        {
                          label: '在新窗口打开',
                          icon: 'external',
                          separatorBefore: true,
                          onSelect: () => {
                            void openDetachedWindow('file', tab.root, tab.path).catch((error) => {
                              showToast(`无法打开新窗口：${error instanceof Error ? error.message : String(error)}`, 'fail');
                            });
                          },
                        },
                        {
                          label: '在 Finder 中显示',
                          icon: 'folderOpen',
                          onSelect: () => void revealInFinder(tab.root, tab.path),
                        },
                        {
                          label: '复制文件路径',
                          icon: 'copy',
                          separatorBefore: true,
                          onSelect: () => {
                            void navigator.clipboard?.writeText(tab.path);
                            showToast('已复制文件路径', 'ok');
                          },
                        },
                      ]
                    : []),
                ],
              });
            }}
          >
            <Icon name={tab.kind === 'graph' ? 'history' : 'file'} size={13} />
            <span className="editor-tab-title">{tab.title}</span>
            {tab.dirty && <span className="editor-dirty" aria-label="未保存" />}
            <span
              className="editor-tab-close"
              role="button"
              aria-label="关闭标签"
              onClick={(event) => {
                event.stopPropagation();
                closeTab(tab.id);
              }}
            >
              <Icon name="x" size={11} />
            </span>
          </button>
        ))}
      </div>
        <div className="editor-tabbar-acts">
          {scrolled.left && (
            <button className="icon-btn tab-scroll" title="向左滚动标签" onClick={() => scrollBy(-240)}>
              <Icon name="chev" size={14} className="flip" />
            </button>
          )}
          {scrolled.right && (
            <button className="icon-btn tab-scroll" title="向右滚动标签" onClick={() => scrollBy(240)}>
              <Icon name="chev" size={14} />
            </button>
          )}
          {active?.kind === 'file' && (
            <button className="btn btn-sm editor-save" onClick={() => void save()} disabled={!active.dirty} title="保存 ⌘S">
              <Icon name="check" size={12} />
              保存
            </button>
          )}
        </div>
      </div>

      <div className="editor-panes">
        {!active && <div className="editor-pane-wrap on">{fallback ?? null}</div>}
        {tabs.map((tab) =>
          tab.kind === 'graph' ? (
            <div key={tab.id} className={`editor-pane-wrap ${tab.id === active?.id ? 'on' : ''}`}>
              <BranchView />
            </div>
          ) : (
            <div key={tab.id} className={`editor-pane-wrap ${tab.id === active?.id ? 'on' : ''}`}>
              <CodeEditor
                tab={tab}
                active={tab.id === active?.id}
                onChange={(content) => setContent(tab.id, content)}
                onSave={(force) => void save(tab.id, force)}
                onReload={() => void reload(tab.id)}
              />
            </div>
          ),
        )}
      </div>
      {menu && <ContextMenu menu={menu} onClose={() => setMenu(null)} />}
    </div>
  );
}
