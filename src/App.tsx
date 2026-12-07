import { useEffect, useRef } from 'react';
import { Welcome } from '@/components/Welcome';
import { applyTheme } from '@/lib/theme';
import { useRepoStore } from '@/stores/repo';
import { useSettingsStore } from '@/stores/settings';

export function App() {
  const booted = useRef(false);
  const bootstrap = useRepoStore((state) => state.bootstrap);
  const workspace = useRepoStore((state) => state.workspace);
  const status = useRepoStore((state) => state.status);
  const theme = useSettingsStore((state) => state.theme);

  useEffect(() => {
    if (booted.current) return;
    booted.current = true;
    void bootstrap();
  }, [bootstrap]);

  useEffect(() => {
    applyTheme(theme);
  }, [theme]);

  return (
    <div className={`app ${workspace ? 'has-workspace' : 'no-workspace'}`}>
      <main className="main">
        {workspace ? (
          <div className="pane loading-pane">
            <div className="loading-mark">
              <span className="spinner" />
              正在读取 {workspace.name}…
            </div>
          </div>
        ) : status === 'loading' ? (
          <div className="pane loading-pane">
            <div className="loading-mark">
              <span className="spinner" />
              正在读取仓库…
            </div>
          </div>
        ) : (
          <Welcome />
        )}
      </main>
    </div>
  );
}