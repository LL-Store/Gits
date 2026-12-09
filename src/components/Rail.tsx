import { Icon } from '@/components/Icon';
import { useEditorStore } from '@/stores/editor';
import { useUiStore, type ViewKey } from '@/stores/ui';

const MAIN_VIEWS: Array<{ key: ViewKey; icon: string; label: string }> = [
  { key: 'workspace', icon: 'workspace', label: '工作区' },
  { key: 'search', icon: 'search', label: '搜索（⌘⇧F）' },
  { key: 'graph', icon: 'branch', label: '版本图（分支 + 提交）' },
];

export function Rail() {
  const view = useUiStore((state) => state.view);
  const setView = useUiStore((state) => state.setView);
  const openGraph = useEditorStore((state) => state.openGraph);
  const openSettings = useUiStore((state) => state.openSettings);
  const openInfo = useUiStore((state) => state.openInfo);

  const go = (key: ViewKey) => {
    if (key === 'graph') {
      openGraph();
    } else if (key === 'workspace') {
      useEditorStore.getState().activateWorkspace();
    }
    setView(key);
  };

  const renderButton = (item: { key: ViewKey; icon: string; label: string }) => (
    <button
      key={item.key}
      className={`rail-btn ${view === item.key ? 'on' : ''}`}
      data-tip={item.label}
      aria-label={item.label}
      onClick={() => go(item.key)}
    >
      <Icon name={item.icon} size={24} />
    </button>
  );

  return (
    <nav className="rail" aria-label="主导航">
      {MAIN_VIEWS.map(renderButton)}
      <div className="rail-spacer" />
      <button className="rail-btn" data-tip="命令手册" aria-label="命令手册" onClick={() => openInfo('manual')}>
        <Icon name="book" size={24} />
      </button>
      <button className="rail-btn" data-tip="设置" aria-label="设置" onClick={() => openSettings()}>
        <Icon name="settings" size={24} />
      </button>
    </nav>
  );
}
