import { useEffect, useRef } from 'react';
import { EditorArea } from '@/components/EditorArea';
import { Rail } from '@/components/Rail';
import { Sidebar } from '@/components/Sidebar';
import { Splitter } from '@/components/Splitter';
import { StatusBar } from '@/components/StatusBar';
import { TitleBar } from '@/components/TitleBar';
import { Welcome } from '@/components/Welcome';
import { applyTheme } from '@/lib/theme';
import { useRepoStore } from '@/stores/repo';
import { useSettingsStore } from '@/stores/settings';

function WorkspaceMain() {
  const status = useRepoStore((state) => state.status);
  const workspace = useRepoStore((state) => state.workspace);

  if (status === 'loading') {
    return (
      <div className="pane loading-pane">
        <div className="loading-mark"><span className="spinner" />正在读取仓库…</div>
      </div>
    );
  }

  if (!workspace) return <Welcome />;

  return <EditorArea />;
}

export function App() {
  const booted = useRef(false);
  const bootstrap = useRepoStore((state) => state.bootstrap);
  const workspace = useRepoStore((state) => state.workspace);
  const theme = useSettingsStore((state) => state.theme);

  useEffect(() => {
    if (booted.current) return;
    booted.current = true;
    void bootstrap();
  }, [bootstrap]);

  useEffect(() => {
    applyTheme(theme);
    const mql = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = () => {
      if (theme === 'auto') applyTheme('auto');
    };
    mql.addEventListener('change', onChange);
    return () => mql.removeEventListener('change', onChange);
  }, [theme]);

  return (
    <div className={`app ${workspace ? 'has-workspace' : 'no-workspace'}`}>
      <TitleBar />
      <div className="body-row">
        <Rail />
        <Sidebar />
        <Splitter
          value={276}
          min={200}
          max={Math.max(240, Math.min(620, window.innerWidth - 640))}
          defaultWidth={276}
          onLive={(width) => document.documentElement.style.setProperty('--side-w', `${width}px`)}
          onCommit={(width) => document.documentElement.style.setProperty('--side-w', `${width}px`)}
        />
        <main className="main">
          <WorkspaceMain />
        </main>
      </div>
      <StatusBar />
    </div>
  );
}