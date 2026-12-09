import { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { Icon } from '@/components/Icon';
import { SettingsNav } from '@/components/SideNav';
import { SettingsView } from '@/components/SettingsView';
import { useUiStore } from '@/stores/ui';

export function SettingsModal() {
  const open = useUiStore((state) => state.settingsOpen);
  const close = useUiStore((state) => state.closeSettings);
  const settingsSection = useUiStore((state) => state.settingsSection);
  const clearSettingsSection = useUiStore((state) => state.clearSettingsSection);

  useEffect(() => {
    if (!open) return;
    if (settingsSection) {
      const timer = window.setTimeout(() => {
        document.getElementById(settingsSection)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        clearSettingsSection();
      }, 60);
      return () => window.clearTimeout(timer);
    }
  }, [open, settingsSection, clearSettingsSection]);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') close();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, close]);

  if (!open) return null;

  return createPortal(
    <div className="dialog-mask settings-mask" onMouseDown={(event) => { if (event.target === event.currentTarget) close(); }}>
      <div className="settings-modal" role="dialog" aria-modal="true" aria-label="设置" onMouseDown={(event) => event.stopPropagation()}>
        <header className="settings-modal-head">
          <span className="dialog-icon"><Icon name="settings" size={16} /></span>
          <div><b>设置</b><span>主题、编辑器与安全策略</span></div>
          <span className="grow" />
          <button className="icon-btn" title="关闭设置" onClick={close}><Icon name="x" size={15} /></button>
        </header>
        <div className="settings-modal-body">
          <SettingsNav />
          <div className="settings-modal-copy"><SettingsView /></div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
