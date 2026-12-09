import { useEffect, useRef } from 'react';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { CommandPalette } from '@/components/CommandPalette';
import { DiffView } from '@/components/DiffView';
import { EditableContextMenu } from '@/components/EditableContextMenu';
import { EditorArea } from '@/components/EditorArea';
import { BranchView } from '@/components/BranchView';
import { RemoteView, TagView } from '@/components/StaticViews';
import { SyncHost } from '@/components/SyncHost';
import { HistoryView } from '@/components/HistoryView';
import { InfoModal } from '@/components/InfoModal';
import { NewEntryDialog } from '@/components/NewEntryDialog';
import { QuickOpen } from '@/components/QuickOpen';
import { Icon } from '@/components/Icon';
import { IssuePanel } from '@/components/IssuePanel';
import { OperationLogPanel } from '@/components/OperationLogPanel';
import { Overview } from '@/components/Overview';
import { Rail } from '@/components/Rail';
import { SearchPanel } from '@/components/SearchPanel';
import { Sidebar } from '@/components/Sidebar';
import { BranchSidebar, HistorySidebar, RemoteSidebar, TagSidebar } from '@/components/SidePanels';
import { Splitter } from '@/components/Splitter';
import { StatusBar } from '@/components/StatusBar';
import { TitleBar } from '@/components/TitleBar';
import { Welcome } from '@/components/Welcome';
import { applyTheme } from '@/lib/theme';
import { useEditorStore } from '@/stores/editor';
import { useRepoStore } from '@/stores/repo';
import { useSettingsStore } from '@/stores/settings';
import { useUiStore } from '@/stores/ui';

function WorkspaceMain() {
  const status = useRepoStore((state) => state.status);
  const workspace = useRepoStore((state) => state.workspace);
  const selection = useRepoStore((state) => state.selection);
  const selectedPath = useRepoStore((state) => state.selectedPath);
  const diff = useRepoStore((state) => state.diff);

  if (status === 'loading') {
    return (
      <div className="pane loading-pane">
        <div className="loading-mark"><span className="spinner" />正在读取仓库…</div>
      </div>
    );
  }

  if (!workspace) return <Welcome />;

  if (selection === 'diff' && selectedPath) {
    return <DiffView path={selectedPath} diff={diff} />;
  }

  return <EditorArea fallback={<Overview />} />;
}

function GraphMain() {
  const openGraph = useEditorStore((state) => state.openGraph);
  useEffect(() => {
    openGraph();
  }, [openGraph]);
  return <EditorArea fallback={<BranchView />} />;
}

function ViewMain() {
  const view = useUiStore((state) => state.view);

  switch (view) {
    case 'search':
      return <WorkspaceMain />;
    case 'graph':
      return <GraphMain />;
    case 'branch':
      return <BranchView />;
    case 'history':
      return <HistoryView />;
    case 'tag':
      return <TagView />;
    case 'remote':
      return <RemoteView />;
    default:
      return <WorkspaceMain />;
  }
}

function ShellSidebar() {
  const view = useUiStore((state) => state.view);
  switch (view) {
    case 'search':
      return <SearchPanel />;
    case 'graph':
    case 'branch':
      return <BranchSidebar />;
    case 'history':
      return <HistorySidebar />;
    case 'tag':
      return <TagSidebar />;
    case 'remote':
      return <RemoteSidebar />;
    default:
      return <Sidebar />;
  }
}

export function App() {
  const booted = useRef(false);
  const bootstrap = useRepoStore((state) => state.bootstrap);
  const workspace = useRepoStore((state) => state.workspace);
  const theme = useSettingsStore((state) => state.theme);
  const toast = useUiStore((state) => state.toast);
  const clearToast = useUiStore((state) => state.clearToast);
  const appConfirm = useUiStore((state) => state.appConfirm);
  const closeConfirm = useUiStore((state) => state.closeConfirm);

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

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => clearToast(), toast.tone === 'fail' ? 5200 : 3000);
    return () => window.clearTimeout(timer);
  }, [toast, clearToast]);

  return (
    <div className={`app ${workspace ? 'has-workspace' : 'no-workspace'}`}>
      <TitleBar />
      <div className="body-row">
        <Rail />
        <ShellSidebar />
        <Splitter
          value={276}
          min={200}
          max={Math.max(240, Math.min(620, window.innerWidth - 640))}
          defaultWidth={276}
          onLive={(width) => document.documentElement.style.setProperty('--side-w', `${width}px`)}
          onCommit={(width) => document.documentElement.style.setProperty('--side-w', `${width}px`)}
        />
        <main className="main">
          <ViewMain />
        </main>
        {workspace && <OperationLogPanel />}
      </div>
      <StatusBar />
      <IssuePanel />
      <SyncHost />
      <QuickOpen />
      <CommandPalette />
      <InfoModal />
      <EditableContextMenu />
      <NewEntryDialog />
      {toast && (
        <div className={`toast ${toast.tone}`}>
          <Icon name={toast.tone === 'ok' ? 'check' : toast.tone === 'fail' ? 'x' : 'info'} size={14} />
          {toast.text}
        </div>
      )}
      {appConfirm && <ConfirmDialog state={appConfirm} busy={false} onCancel={closeConfirm} />}
    </div>
  );
}