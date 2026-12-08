import { Icon } from '@/components/Icon';
import { useUiStore } from '@/stores/ui';

export function Rail() {
  const view = useUiStore((state) => state.view);
  const setView = useUiStore((state) => state.setView);
  const openSettings = useUiStore((state) => state.openSettings);
  const openInfo = useUiStore((state) => state.openInfo);

  return (
    <nav className="rail" aria-label="主导航">
      <button
        className={`rail-btn ${view === 'workspace' ? 'on' : ''}`}
        data-tip="工作区"
        aria-label="工作区"
        onClick={() => setView('workspace')}
      >
        <Icon name="workspace" size={24} />
      </button>
      <div className="rail-spacer" />
      <button className="rail-btn" data-tip="命令手册" aria-label="命令手册" onClick={() => openInfo('manual')}>
        <Icon name="book" size={24} />
      </button>
      <button className="rail-btn" data-tip="偏好设置" aria-label="偏好设置" onClick={openSettings}>
        <Icon name="settings" size={24} />
      </button>
    </nav>
  );
}