import { useEffect, useMemo, useRef, useState } from 'react';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { getCurrentWebview } from '@tauri-apps/api/webview';
import { CommandPalette } from '@/components/CommandPalette';
import { DetachedFileWindow } from '@/components/DetachedFileWindow';
import { EditableContextMenu } from '@/components/EditableContextMenu';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { QuickOpen } from '@/components/QuickOpen';
import { COMMANDS } from '@/lib/commands';
import { EditorArea } from '@/components/EditorArea';
import { IssuePanel } from '@/components/IssuePanel';
import { InfoModal } from '@/components/InfoModal';
import { NewEntryDialog } from '@/components/NewEntryDialog';
import { SyncHost } from '@/components/SyncHost';
import { DiffView } from '@/components/DiffView';
import { BranchView } from '@/components/BranchView';
import { Icon } from '@/components/Icon';
import { OperationLogPanel } from '@/components/OperationLogPanel';
import { Overview } from '@/components/Overview';
import { Rail } from '@/components/Rail';
import { Sidebar } from '@/components/Sidebar';
import { SearchPanel } from '@/components/SearchPanel';
import { SettingsModal } from '@/components/SettingsModal';
import { BranchSidebar, HistorySidebar, RemoteSidebar, TagSidebar } from '@/components/SidePanels';
import { Splitter } from '@/components/Splitter';
import { StatusBar } from '@/components/StatusBar';
import { SyncBanner } from '@/components/SyncBanner';
import { HistoryView } from '@/components/HistoryView';
import { RemoteView, TagView } from '@/components/StaticViews';import { TitleBar } from '@/components/TitleBar';
import { Welcome } from '@/components/Welcome';
import { getWindowContext, isTauri, openDetachedWindow, pathKind, getOpenedPaths } from '@/lib/api';
import { listen } from '@tauri-apps/api/event';
import { startWorkspaceWatch } from '@/lib/fs-watch';
import { applyTheme } from '@/lib/theme';
import { useEditorStore } from '@/stores/editor';
import { setSessionPersistence, useRepoStore } from '@/stores/repo';
import { useSettingsStore } from '@/stores/settings';
import { useUiStore } from '@/stores/ui';

function WorkspaceMain() {
  const status = useRepoStore((state) => state.status);
  const workspace = useRepoStore((state) => state.workspace);
  const selection = useRepoStore((state) => state.selection);
  const selectedPath = useRepoStore((state) => state.selectedPath);
  const diff = useRepoStore((state) => state.diff);
  const diffStaged = useRepoStore((state) => state.diffStaged);
  const file = useRepoStore((state) => state.file);
  const fileLoading = useRepoStore((state) => state.fileLoading);

  if (status === 'loading') {
    return (
      <div className="pane loading-pane">
        <div className="loading-mark"><span className="spinner" />正在读取仓库…</div>
      </div>
    );
  }

  if (!workspace) return <Welcome />;

  if (selection === 'diff' && selectedPath) {
    return <DiffView path={selectedPath} diff={diff} staged={diffStaged} />;
  }

  if (fileLoading) {
    return (
      <div className="pane loading-pane">
        <div className="loading-mark"><span className="spinner" />正在读取文件…</div>
      </div>
    );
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
  const setView = useUiStore((state) => state.setView);

  switch (view) {
    case 'search':
      return <WorkspaceMain />;
    case 'graph':
      return <GraphMain />;
    case 'history':
      return <HistoryView />;
    case 'branch':
      return <BranchView />;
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
      return <BranchSidebar />;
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

function runCommand(id: string): void {
  const command = COMMANDS.find((item) => item.id === id);
  if (command) void command.run();
}

function detachedWindowKind(): 'workspace' | 'file' | null {
  if (isTauri()) {
    const label = getCurrentWindow().label;
    if (label.startsWith('file-')) return 'file';
    if (label.startsWith('workspace-')) return 'workspace';
  }
  const params = new URLSearchParams(window.location.search);
  const kind = params.get('detached');
  return kind === 'file' || kind === 'workspace' ? kind : null;
}

export function App() {
  const booted = useRef(false);
  const closingRef = useRef(false);
  const windowKind = useMemo(detachedWindowKind, []);
  const [windowReady, setWindowReady] = useState(!windowKind || !isTauri());
  const [dragging, setDragging] = useState(false);
  const bootstrap = useRepoStore((state) => state.bootstrap);
  const workspace = useRepoStore((state) => state.workspace);
  const theme = useSettingsStore((state) => state.theme);
  const density = useSettingsStore((state) => state.density);
  const codeFont = useSettingsStore((state) => state.codeFont);
  const uiFont = useSettingsStore((state) => state.uiFont);
  const sideWidth = useSettingsStore((state) => state.sideWidth);
  const auxWidth = useSettingsStore((state) => state.auxWidth);
  const setSideWidth = useSettingsStore((state) => state.setSideWidth);
  const setAuxWidth = useSettingsStore((state) => state.setAuxWidth);
  const auxOpen = useUiStore((state) => state.auxOpen);
  const view = useUiStore((state) => state.view);
  const setView = useUiStore((state) => state.setView);
  const openSettings = useUiStore((state) => state.openSettings);
  const toast = useUiStore((state) => state.toast);
  const clearToast = useUiStore((state) => state.clearToast);
  const appConfirm = useUiStore((state) => state.appConfirm);
  const closeConfirm = useUiStore((state) => state.closeConfirm);

  useEffect(() => {
    if (booted.current) return;
    booted.current = true;
    const viewParam = new URLSearchParams(window.location.search).get('view');
    if (windowKind) setSessionPersistence(false);
    void (async () => {
      const context = windowKind ? await getWindowContext() : null;
      await bootstrap({ restoreSession: !windowKind });
      if (context?.root) {
        await useRepoStore.getState().openWorkspace(context.root);
        if (context.kind === 'file' && context.path) {
          await useRepoStore.getState().selectFile(context.path);
        }
      }
      setWindowReady(true);
      if (windowKind) return;
      if (viewParam === 'settings') {
        openSettings();
      } else if (viewParam === 'manual') {
        useUiStore.getState().openInfo('manual');
      } else if (viewParam && ['workspace', 'graph', 'history', 'branch', 'tag', 'remote'].includes(viewParam)) {
        setView(viewParam as typeof view);
      }
    })();
  }, [bootstrap, setView, openSettings, windowKind]);

  // 分流打开：含文件夹 → 替换工作区；纯文件 → 开单文件窗口。
  const openDroppedPaths = async (paths: string[]) => {
    if (!paths.length) return;
    let dir: string | null = null;
    let firstFile: string | null = null;
    for (const p of paths) {
      const kind = await pathKind(p);
      if (!kind.exists) continue;
      if (kind.isDir) { dir = p; break; }
      if (!firstFile) firstFile = p;
    }
    if (dir) {
      await useRepoStore.getState().openWorkspace(dir);
    } else if (firstFile) {
      const norm = firstFile.replace(/\\/g, '/');
      const idx = norm.lastIndexOf('/');
      const parent = idx >= 0 ? norm.slice(0, idx) : '.';
      const name = idx >= 0 ? norm.slice(idx + 1) : norm;
      await openDetachedWindow('file', parent, name);
    }
  };

  // 窗口内拖拽：仅主窗口响应。
  useEffect(() => {
    if (windowKind || !isTauri()) return;
    let unlisten: (() => void) | undefined;
    void getCurrentWebview()
      .onDragDropEvent((event) => {
        const { type } = event.payload;
        if (type === 'enter' || type === 'over') setDragging(true);
        else if (type === 'leave') setDragging(false);
        else {
          setDragging(false);
          void openDroppedPaths(event.payload.paths ?? []);
        }
      })
      .then((fn) => { unlisten = fn; });
    return () => { unlisten?.(); };
  }, [windowKind]);

  // 拖到 Dock 图标 / 系统打开：冷启动先读缓存路径，运行时再监听 opened 事件。
  useEffect(() => {
    if (windowKind || !isTauri()) return;
    void getOpenedPaths().then((paths) => {
      if (paths.length) void openDroppedPaths(paths);
    });
    let unlisten: (() => void) | undefined;
    void listen<string[]>('opened', (event) => {
      void openDroppedPaths(event.payload);
    }).then((fn) => { unlisten = fn; });
    return () => { if (unlisten) void unlisten(); };
  }, [windowKind]);

  // 监听工作区目录：外部复制/删除/修改文件后自动刷新，不用手动点刷新
  const watchedRoot = useRepoStore((state) => state.workspace?.root ?? '');
  useEffect(() => {
    if (!watchedRoot) return;
    let disposed = false;
    let stop: (() => void) | undefined;
    void startWorkspaceWatch(watchedRoot).then((fn) => {
      if (disposed) fn();
      else stop = fn;
    });
    return () => {
      disposed = true;
      stop?.();
    };
  }, [watchedRoot]);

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
    document.documentElement.style.setProperty('--side-w', `${sideWidth}px`);
    document.documentElement.style.setProperty('--aux-w', `${auxWidth}px`);
  }, [sideWidth, auxWidth]);


  useEffect(() => {
    document.documentElement.style.setProperty('--code-size', `${codeFont}px`);
    document.documentElement.style.setProperty('--ui-size', `${uiFont}px`);
    document.body.classList.toggle('density-compact', density === 'compact');
  }, [codeFont, uiFont, density]);

  useEffect(() => {
    const selectable = 'input, textarea, select, [contenteditable="true"]';
    const allowsNative = (target: EventTarget | null) => {
      // 点击 contentEditable 内文本时 event.target 可能是文本节点，需回退到父元素再判断。
      const el = target instanceof Element ? target : target instanceof Node ? target.parentElement : null;
      return !!el && el.closest(selectable) != null;
    };

    const onContextMenu = (event: MouseEvent) => {
      event.preventDefault();
    };
    const onSelectStart = (event: Event) => {
      if (!allowsNative(event.target)) event.preventDefault();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'a' && !allowsNative(event.target)) {
        event.preventDefault();
      }
    };

    document.addEventListener('contextmenu', onContextMenu);
    document.addEventListener('selectstart', onSelectStart);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('contextmenu', onContextMenu);
      document.removeEventListener('selectstart', onSelectStart);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey)) return;
      const key = event.key.toLowerCase();
      if (event.ctrlKey && !event.metaKey && event.key === '`') {
        event.preventDefault();
        runCommand('repo.terminal');
        return;
      }
      if (!event.shiftKey && key === 'o') {
        event.preventDefault();
        runCommand('file.openFolder');
        return;
      }
      if (!event.shiftKey && key === 'r') {
        event.preventDefault();
        runCommand('repo.refresh');
        return;
      }
      if (!event.shiftKey && key === 'n' && event.altKey) {
        event.preventDefault();
        runCommand('file.newFolder');
        return;
      }
      if (!event.shiftKey && !event.altKey && key === 'n') {
        event.preventDefault();
        runCommand('file.newFile');
        return;
      }
      if (event.shiftKey && key === 'n') {
        event.preventDefault();
        runCommand('file.newWindow');
        return;
      }
      if (event.shiftKey && key === 'f') {
        event.preventDefault();
        useUiStore.getState().setView('search');
        return;
      }
      if (event.shiftKey && key === 'y') {
        event.preventDefault();
        runCommand('repo.fetch');
        return;
      }
      if (event.shiftKey && key === 'b') {
        event.preventDefault();
        runCommand('repo.newBranch');
        return;
      }
      if (event.shiftKey && key === 'p') {
        event.preventDefault();
        const ui = useUiStore.getState();
        ui.setPaletteOpen(!ui.paletteOpen);
        return;
      }
      if (!event.shiftKey && key === 'p') {
        event.preventDefault();
        const ui = useUiStore.getState();
        ui.setQuickOpen(!ui.quickOpen);
        return;
      }
      if (key === 's') {
        event.preventDefault();
        void useEditorStore.getState().save();
        return;
      }
      if (key === 'w') {
        event.preventDefault();
        const activeId = useEditorStore.getState().activeId;
        if (activeId) useEditorStore.getState().closeTab(activeId);
        return;
      }
      if (event.shiftKey && key === 'g') {
        event.preventDefault();
        useEditorStore.getState().openGraph();
        useUiStore.getState().setView('graph');
        return;
      }
      if (key === 'j') {
        event.preventDefault();
        const ui = useUiStore.getState();
        ui.setAuxOpen(!ui.auxOpen);
        return;
      }
      if (key === ',') {
        event.preventDefault();
        useUiStore.getState().openSettings();
        return;
      }
      if (key === '1') {
        event.preventDefault();
        useEditorStore.getState().activateWorkspace();
        useUiStore.getState().setView('workspace');
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, []);

  // 关闭窗口前拦截未保存标签，避免直接退出丢失修改
  useEffect(() => {
    if (!isTauri()) return;
    let disposed = false;
    let unlisten: (() => void) | undefined;
    void getCurrentWindow()
      .onCloseRequested((event) => {
        const dirtyCount = useEditorStore.getState().tabs.filter((tab) => tab.dirty).length;
        if (dirtyCount === 0 || closingRef.current) return;
        event.preventDefault();
        useUiStore.getState().requestConfirm({
          title: '退出 Gits？',
          message: `还有 ${dirtyCount} 个标签未保存，退出后这些修改会丢失。`,
          confirmLabel: '放弃修改并退出',
          danger: true,
          onConfirm: () => {
            closingRef.current = true;
            useUiStore.getState().closeConfirm();
            void getCurrentWindow().close();
          },
        });
      })
      .then((fn) => {
        if (disposed) fn();
        else unlisten = fn;
      });
    return () => {
      disposed = true;
      unlisten?.();
    };
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(clearToast, 2600);
    return () => window.clearTimeout(timer);
  }, [toast, clearToast]);

  if (windowKind === 'file') {
    return <DetachedFileWindow loading={!windowReady} />;
  }

  return (
    <div className={`app ${workspace ? 'has-workspace' : 'no-workspace'}`}>
      <TitleBar />
      <SyncBanner />
      <div className="body-row">
        <Rail />
        <ShellSidebar />
        <Splitter
          value={sideWidth}
          min={200}
          max={Math.max(240, Math.min(620, window.innerWidth - 640))}
          defaultWidth={276}
          onLive={(width) => document.documentElement.style.setProperty('--side-w', `${width}px`)}
          onCommit={setSideWidth}
        />
        <main className="main">
          <ViewMain />
        </main>
        {workspace && auxOpen && (
          <Splitter
            value={auxWidth}
            min={200}
            max={Math.max(240, Math.min(640, window.innerWidth - 720))}
            defaultWidth={260}
            invert
            onLive={(width) => document.documentElement.style.setProperty('--aux-w', `${width}px`)}
            onCommit={setAuxWidth}
          />
        )}
        {workspace && <OperationLogPanel />}
      </div>
      <StatusBar />
      <EditableContextMenu />
      <SettingsModal />
      <InfoModal />
      <CommandPalette />
      <QuickOpen />
      <NewEntryDialog />
      <SyncHost />
      {appConfirm && (
        <ConfirmDialog state={appConfirm} onCancel={closeConfirm} />
      )}
      <IssuePanel />
      {toast && <div className={`toast ${toast.tone}`}><Icon name={toast.tone === 'ok' ? 'check' : toast.tone === 'fail' ? 'x' : 'info'} size={14} />{toast.text}</div>}
      {dragging && (
        <div className="drop-overlay">
          <div className="drop-overlay-card">
            <Icon name="folderOpen" size={22} />
            <span>松开以打开</span>
          </div>
        </div>
      )}
    </div>
  );
}
