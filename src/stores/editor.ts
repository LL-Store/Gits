import { create } from 'zustand';
import type { FileContent } from '@/types';
import { readFile, writeFile } from '@/lib/api';
import { fileLanguage } from '@/lib/editor-language';
import { useUiStore } from '@/stores/ui';

export interface EditorTab {
  id: string;
  kind: 'file' | 'graph';
  path: string;
  title: string;
  root: string;
  language: string;
  content: string;
  savedContent: string;
  mtime: number;
  dirty: boolean;
  binary: boolean;
  tooLarge: boolean;
  size: number;
  preview: string | null;
  mime: string | null;
  revision: number;
  externalChanged: boolean;
}

interface EditorState {
  tabs: EditorTab[];
  activeId: string | null;
  openGraph: () => void;
  openFile: (file: FileContent, root: string) => void;
  activate: (id: string | null) => void;
  activateWorkspace: () => void;
  setContent: (id: string, content: string) => void;
  closeTab: (id: string) => void;
  closeOthers: () => void;
  closeAll: () => void;
  applyPathChange: (oldPath: string, newPath: string, isDir: boolean) => void;
  closePath: (path: string, isDir: boolean) => void;
  save: (id?: string, force?: boolean) => Promise<boolean>;
  reload: (id?: string) => Promise<void>;
  handleExternal: (paths: string[]) => Promise<void>;
  reset: () => void;
  jump: { path: string; line: number; token: number } | null;
  requestJump: (path: string, line: number) => void;
  clearJump: () => void;
}

const GRAPH_ID = 'graph:version';

function fileName(path: string): string {
  return path.split('/').pop() || path;
}

function pathMatches(candidate: string, path: string, isDir: boolean): boolean {
  return candidate === path || (isDir && candidate.startsWith(`${path}/`));
}

export const useEditorStore = create<EditorState>()((set, get) => ({
  tabs: [],
  activeId: null,
  jump: null,

  requestJump: (path, line) =>
    set({ jump: { path, line, token: Date.now() } }),

  clearJump: () => set({ jump: null }),

  openGraph: () => {
    const existing = get().tabs.find((tab) => tab.kind === 'graph');
    if (existing) {
      set({ activeId: existing.id });
      return;
    }
    const tab: EditorTab = {
      id: GRAPH_ID,
      kind: 'graph',
      path: '',
      title: '版本图',
      root: '',
      language: '',
      content: '',
      savedContent: '',
      mtime: 0,
      dirty: false,
      binary: false,
      tooLarge: false,
      size: 0,
      preview: null,
      mime: null,
      revision: 0,
      externalChanged: false,
    };
    set((state) => ({ tabs: [tab, ...state.tabs], activeId: tab.id }));
  },

  openFile: (file, root) => {
    const id = `file:${file.path}`;
    const existing = get().tabs.find((tab) => tab.id === id);
    if (existing) {
      if (!existing.dirty) {
        set((state) => ({
          activeId: id,
          tabs: state.tabs.map((tab) =>
            tab.id === id
              ? {
                  ...tab,
                  content: file.content,
                  savedContent: file.content,
                  mtime: file.mtime,
                  binary: file.binary,
                  tooLarge: file.tooLarge,
                  size: file.size,
                  preview: file.preview ?? null,
                  mime: file.mime ?? null,
                  externalChanged: false,
                  revision: tab.revision + 1,
                }
              : tab,
          ),
        }));
      } else {
        set({ activeId: id });
      }
      return;
    }
    const tab: EditorTab = {
      id,
      kind: 'file',
      path: file.path,
      title: file.name || fileName(file.path),
      root,
      language: fileLanguage(file.path),
      content: file.content,
      savedContent: file.content,
      mtime: file.mtime,
      dirty: false,
      binary: file.binary,
      tooLarge: file.tooLarge,
      size: file.size,
      preview: file.preview ?? null,
      mime: file.mime ?? null,
      revision: 0,
      externalChanged: false,
    };
    set((state) => ({ tabs: [...state.tabs, tab], activeId: tab.id }));
  },

  activate: (id) => set({ activeId: id }),

  activateWorkspace: () => {
    const state = get();
    const active = state.tabs.find((tab) => tab.id === state.activeId);
    if (active && active.kind === 'file') return;
    const lastFile = state.tabs.filter((tab) => tab.kind === 'file').at(-1);
    set({ activeId: lastFile?.id ?? null });
  },

  setContent: (id, content) =>
    set((state) => ({
      tabs: state.tabs.map((tab) =>
        tab.id === id
          ? { ...tab, content, dirty: content !== tab.savedContent }
          : tab,
      ),
    })),

  applyPathChange: (oldPath, newPath, isDir) => {
    const state = get();
    let nextActive = state.activeId;
    const tabs = state.tabs.map((tab) => {
      if (tab.kind !== 'file' || !pathMatches(tab.path, oldPath, isDir)) return tab;
      const suffix = tab.path.slice(oldPath.length);
      const nextPath = `${newPath}${suffix}`;
      const nextId = `file:${nextPath}`;
      if (state.activeId === tab.id) nextActive = nextId;
      return { ...tab, id: nextId, path: nextPath, title: fileName(nextPath), language: fileLanguage(nextPath) };
    });
    set({ tabs, activeId: nextActive });
  },

  closePath: (path, isDir) => {
    set((state) => {
      const removed = state.tabs.filter((tab) => tab.kind === 'file' && pathMatches(tab.path, path, isDir));
      if (!removed.length) {
        return state;
      }
      const tabs = state.tabs.filter((tab) => !removed.some((item) => item.id === tab.id));
      const activeId = state.activeId && removed.some((tab) => tab.id === state.activeId)
        ? tabs.filter((tab) => tab.kind === 'file').at(-1)?.id ?? tabs[0]?.id ?? null
        : state.activeId;
      return { tabs, activeId };
    });
  },

  closeTab: (id) => {
    const tab = get().tabs.find((item) => item.id === id);
    if (!tab) return;
    const remove = () => {
      set((state) => {
        const tabs = state.tabs.filter((item) => item.id !== id);
        let activeId = state.activeId;
        if (activeId === id) {
          const index = state.tabs.findIndex((item) => item.id === id);
          activeId = tabs[Math.max(0, index - 1)]?.id ?? tabs[0]?.id ?? null;
        }
        return { tabs, activeId };
      });
      useUiStore.getState().closeConfirm();
    };
    if (tab.dirty) {
      useUiStore.getState().requestConfirm({
        title: '关闭未保存的标签？',
        message: `“${tab.title}”还有未保存的修改，关闭后这些修改会丢失。`,
        confirmLabel: '放弃修改并关闭',
        danger: true,
        onConfirm: remove,
      });
      return;
    }
    remove();
  },

  closeOthers: () => {
    const activeId = get().activeId;
    const active = get().tabs.find((tab) => tab.id === activeId);
    if (!active) return;
    const dirtyCount = get().tabs.filter((tab) => tab.id !== activeId && tab.dirty).length;
    const closeAll = () => {
      const current = get().tabs.find((tab) => tab.id === activeId) ?? active;
      set({ tabs: [current], activeId });
      useUiStore.getState().closeConfirm();
    };
    if (dirtyCount > 0) {
      useUiStore.getState().requestConfirm({
        title: '关闭其他标签？',
        message: `其他标签中有 ${dirtyCount} 个未保存的修改，关闭后会丢失。`,
        confirmLabel: '放弃修改并关闭',
        danger: true,
        onConfirm: closeAll,
      });
      return;
    }
    closeAll();
  },

  closeAll: () => {
    const tabs = get().tabs;
    if (!tabs.length) return;
    const dirtyCount = tabs.filter((tab) => tab.dirty).length;
    const closeAllNow = () => {
      set({ tabs: [], activeId: null });
      useUiStore.getState().closeConfirm();
    };
    if (dirtyCount > 0) {
      useUiStore.getState().requestConfirm({
        title: '关闭全部标签？',
        message: `有 ${dirtyCount} 个标签存在未保存的修改，关闭后会丢失。`,
        confirmLabel: '放弃修改并关闭',
        danger: true,
        onConfirm: closeAllNow,
      });
      return;
    }
    closeAllNow();
  },

  save: async (id, force = false) => {
    const tabId = id ?? get().activeId;
    const tab = get().tabs.find((item) => item.id === tabId);
    if (!tab || tab.kind !== 'file') return false;
    if (tab.binary || tab.tooLarge) {
      useUiStore.getState().showToast('这个文件不支持在编辑器中保存', 'info');
      return false;
    }
    if (tab.externalChanged && !force) {
      useUiStore.getState().showToast('文件已在外部修改；请先重新加载，或点“覆盖保存”确认覆盖。', 'fail');
      return false;
    }
    try {
      const result = await writeFile(tab.root, tab.path, tab.content, tab.mtime || undefined);
      if (result.conflict) {
        set((state) => ({
          tabs: state.tabs.map((item) =>
            item.id === tab.id ? { ...item, mtime: result.mtime, externalChanged: true } : item,
          ),
        }));
        useUiStore.getState().showToast('文件已被外部修改，未覆盖。可选择重新加载或覆盖保存。', 'fail');
        return false;
      }
      set((state) => ({
        tabs: state.tabs.map((item) =>
          item.id === tab.id
            ? { ...item, savedContent: item.content, dirty: false, mtime: result.mtime, externalChanged: false }
            : item,
        ),
      }));
      useUiStore.getState().showToast(`已保存 ${tab.path}`, 'ok');
      return true;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      useUiStore.getState().showToast(`保存失败：${message}`, 'fail');
      return false;
    }
  },

  reload: async (id) => {
    const tabId = id ?? get().activeId;
    const tab = get().tabs.find((item) => item.id === tabId);
    if (!tab || tab.kind !== 'file') return;
    try {
      const file = await readFile(tab.root, tab.path);
      set((state) => ({
        tabs: state.tabs.map((item) =>
          item.id === tab.id
            ? {
                ...item,
                content: file.content,
                savedContent: file.content,
                mtime: file.mtime,
                dirty: false,
                binary: file.binary,
                tooLarge: file.tooLarge,
                externalChanged: false,
                revision: item.revision + 1,
              }
            : item,
        ),
      }));
      useUiStore.getState().showToast('已重新加载磁盘版本', 'ok');
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      useUiStore.getState().showToast(`重新加载失败：${message}`, 'fail');
    }
  },


  // 磁盘上被外部修改/删除的文件：干净标签直接跟上磁盘，脏标签只标记冲突等用户决定。
  handleExternal: async (paths) => {
    const targets = get().tabs.filter(
      (tab) => tab.kind === 'file' && paths.some((path) => path === tab.path || tab.path.startsWith(`${path}/`)),
    );
    for (const tab of targets) {
      try {
        const file = await readFile(tab.root, tab.path);
        if (file.mtime === tab.mtime) continue;
        if (tab.dirty) {
          set((state) => ({
            tabs: state.tabs.map((item) => (item.id === tab.id ? { ...item, externalChanged: true } : item)),
          }));
          continue;
        }
        set((state) => ({
          tabs: state.tabs.map((item) =>
            item.id === tab.id
              ? {
                  ...item,
                  content: file.content,
                  savedContent: file.content,
                  mtime: file.mtime,
                  dirty: false,
                  binary: file.binary,
                  tooLarge: file.tooLarge,
                  size: file.size,
                  preview: file.preview ?? null,
                  mime: file.mime ?? null,
                  externalChanged: false,
                  revision: item.revision + 1,
                }
              : item,
          ),
        }));
      } catch {
        // 文件已被外部删除：保留标签内容，只提示一次，避免直接丢掉用户没保存的东西
        set((state) => ({
          tabs: state.tabs.map((item) => (item.id === tab.id ? { ...item, externalChanged: true } : item)),
        }));
      }
    }
  },

  reset: () => set({ tabs: [], activeId: null }),
}));
