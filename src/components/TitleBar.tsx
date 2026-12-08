import { BrandMark } from '@/components/BrandMark';
import { Icon } from '@/components/Icon';
import { useRepoStore } from '@/stores/repo';
import { useSettingsStore } from '@/stores/settings';
import { isTauri } from '@/lib/api';

export function TitleBar() {
  const workspace = useRepoStore((state) => state.workspace);
  const theme = useSettingsStore((state) => state.theme);
  const setTheme = useSettingsStore((state) => state.setTheme);
  const crumbText = workspace?.root || workspace?.path || '';

  return (
    <header className={`titlebar ${isTauri() ? 'tauri' : 'web'}`}>
      <div className="traffic">
        <span />
        <span />
        <span />
      </div>
      <div className="brandmark" data-tauri-drag-region>
        <BrandMark size={28} />
        <span>Gits</span>
      </div>
      <div className="crumb" data-tauri-drag-region>
        {crumbText ? <span className="crumb-path" data-tip={crumbText}>{crumbText}</span> : null}
      </div>
      <div className="tb-actions">
        <div className="theme-switch" role="group" aria-label="主题">
          <button
            className={`icon-btn ${theme === 'auto' ? 'on' : ''}`}
            title="跟随系统主题"
            aria-pressed={theme === 'auto'}
            onClick={() => setTheme('auto')}
          >
            <Icon name="monitor" />
          </button>
          <button
            className={`icon-btn ${theme === 'dark' ? 'on' : ''}`}
            title="深色主题"
            aria-pressed={theme === 'dark'}
            onClick={() => setTheme('dark')}
          >
            <Icon name="moon" />
          </button>
          <button
            className={`icon-btn ${theme === 'light' ? 'on' : ''}`}
            title="浅色主题"
            aria-pressed={theme === 'light'}
            onClick={() => setTheme('light')}
          >
            <Icon name="sun" />
          </button>
        </div>
      </div>
    </header>
  );
}