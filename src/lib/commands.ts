import { openDetachedWindow, openFolderDialog } from '@/lib/api';
import { openWorkspaceTerminal } from '@/lib/terminal';
import { revealInFinder } from '@/lib/file-actions';
import { useNewEntryStore } from '@/stores/new-entry';
import { useSyncStore } from '@/stores/sync';
import { isAuthFailure } from '@/lib/remote-errors';
import { useEditorStore } from '@/stores/editor';
import { useRepoStore } from '@/stores/repo';
import { useUiStore } from '@/stores/ui';

export type MenuName = '文件' | '编辑' | '视图' | '仓库' | '帮助';

export interface AppCommand {
  id: string;
  title: string;
  menu: MenuName;
  keys?: string;
  detail?: string;
  run: () => void | Promise<void>;
}

function focusEditorEvent(key: string, init: KeyboardEventInit = {}): void {
  const target = document.querySelector<HTMLElement>('.cm-content');
  if (!target) {
    useUiStore.getState().showToast('先在编辑区打开一个文件', 'info');
    return;
  }
  target.focus();
  target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, metaKey: true, ...init }));
}

function openGraph(): void {
  useEditorStore.getState().openGraph();
  useUiStore.getState().setView('graph');
}

export const COMMANDS: AppCommand[] = [
  {
    id: 'file.openFolder',
    title: '打开仓库…',
    menu: '文件',
    keys: '⌘O',
    run: async () => {
      const path = await openFolderDialog();
      if (path) await useRepoStore.getState().openWorkspace(path);
    },
  },
  {
    id: 'file.newFile',
    title: '新建文件…',
    menu: '文件',
    keys: '⌘N',
    detail: '在当前选中目录下新建文件',
    run: () => {
      if (!useRepoStore.getState().workspace) {
        useUiStore.getState().showToast('先打开一个文件夹', 'info');
        return;
      }
      useNewEntryStore.getState().open('file');
    },
  },
  {
    id: 'file.newFolder',
    title: '新建文件夹…',
    menu: '文件',
    keys: '⌥⌘N',
    run: () => {
      if (!useRepoStore.getState().workspace) {
        useUiStore.getState().showToast('先打开一个文件夹', 'info');
        return;
      }
      useNewEntryStore.getState().open('dir');
    },
  },
  {
    id: 'file.newWindow',
    title: '新建窗口',
    menu: '文件',
    keys: '⌘⇧N',
    detail: '用当前仓库再开一个独立窗口',
    run: async () => {
      const workspace = useRepoStore.getState().workspace;
      if (!workspace) {
        useUiStore.getState().showToast('先打开一个仓库', 'info');
        return;
      }
      try {
        await openDetachedWindow('workspace', workspace.root);
      } catch (error) {
        useUiStore.getState().showToast(`新建窗口失败：${error instanceof Error ? error.message : String(error)}`, 'fail');
      }
    },
  },
  {
    id: 'file.currentFileWindow',
    title: '当前文件在新窗口打开',
    menu: '文件',
    detail: '适合对照修改，或把文件放到另一块屏幕',
    run: async () => {
      const editor = useEditorStore.getState();
      const tab = editor.tabs.find((item) => item.id === editor.activeId && item.kind === 'file');
      if (!tab) {
        useUiStore.getState().showToast('先打开一个文件', 'info');
        return;
      }
      try {
        await openDetachedWindow('file', tab.root, tab.path);
      } catch (error) {
        useUiStore.getState().showToast(`无法打开文件窗口：${error instanceof Error ? error.message : String(error)}`, 'fail');
      }
    },
  },
  {
    id: 'file.reveal',
    title: '在 Finder 中显示当前文件',
    menu: '文件',
    run: () => {
      const editor = useEditorStore.getState();
      const tab = editor.tabs.find((item) => item.id === editor.activeId && item.kind === 'file');
      if (!tab) {
        useUiStore.getState().showToast('先打开一个文件', 'info');
        return;
      }
      void revealInFinder(tab.root, tab.path);
    },
  },
  {
    id: 'file.save',
    title: '保存当前文件',
    menu: '文件',
    keys: '⌘S',
    run: async () => {
      await useEditorStore.getState().save();
    },
  },
  {
    id: 'file.quickOpen',
    title: '快速打开文件…',
    menu: '文件',
    keys: '⌘P',
    detail: '按文件名或路径搜索当前工作区',
    run: () => useUiStore.getState().setQuickOpen(true),
  },
  {
    id: 'file.closeTab',
    title: '关闭当前标签',
    menu: '文件',
    keys: '⌘W',
    run: () => {
      const activeId = useEditorStore.getState().activeId;
      if (activeId) useEditorStore.getState().closeTab(activeId);
    },
  },
  {
    id: 'file.closeWorkspace',
    title: '关闭工作区',
    menu: '文件',
    detail: '清空当前仓库视图；有未保存标签时会先确认',
    run: () => useRepoStore.getState().closeWorkspace(),
  },
  {
    id: 'file.settings',
    title: '偏好设置…',
    menu: '文件',
    keys: '⌘,',
    run: () => useUiStore.getState().openSettings(),
  },
  {
    id: 'edit.undo',
    title: '撤销',
    menu: '编辑',
    keys: '⌘Z',
    run: () => focusEditorEvent('z'),
  },
  {
    id: 'edit.redo',
    title: '重做',
    menu: '编辑',
    keys: '⌘⇧Z',
    run: () => focusEditorEvent('z', { shiftKey: true }),
  },
  {
    id: 'search.inFiles',
    title: '在文件中查找',
    menu: '编辑',
    keys: '⇧⌘F',
    run: () => {
      useUiStore.getState().setView('search');
    },
  },
  {
    id: 'edit.find',
    title: '查找',
    menu: '编辑',
    keys: '⌘F',
    run: () => focusEditorEvent('f'),
  },
  {
    id: 'edit.replace',
    title: '替换',
    menu: '编辑',
    keys: '⌘⌥F',
    run: () => focusEditorEvent('f', { altKey: true }),
  },
  {
    id: 'edit.selectAll',
    title: '全选',
    menu: '编辑',
    keys: '⌘A',
    run: () => focusEditorEvent('a'),
  },
  {
    id: 'view.palette',
    title: '命令面板…',
    menu: '视图',
    keys: '⌘⇧P',
    run: () => useUiStore.getState().setPaletteOpen(true),
  },
  {
    id: 'view.workspace',
    title: '工作区',
    menu: '视图',
    keys: '⌘1',
    run: () => {
      useEditorStore.getState().activateWorkspace();
      useUiStore.getState().setView('workspace');
    },
  },
  {
    id: 'view.graph',
    title: '版本图',
    menu: '视图',
    keys: '⌘⇧G',
    run: openGraph,
  },
  {
    id: 'view.tag',
    title: '标签列表',
    menu: '视图',
    detail: '查看、检出与删除本地标签',
    run: () => useUiStore.getState().setView('tag'),
  },
  {
    id: 'view.remote',
    title: '远程与同步',
    menu: '视图',
    detail: '抓取、拉取与推送',
    run: () => useUiStore.getState().setView('remote'),
  },
  {
    id: 'view.log',
    title: '切换操作日志',
    menu: '视图',
    keys: '⌘J',
    run: () => {
      const ui = useUiStore.getState();
      ui.setAuxOpen(!ui.auxOpen);
    },
  },
  {
    id: 'repo.refresh',
    title: '刷新仓库状态',
    menu: '仓库',
    keys: '⌘R',
    run: async () => {
      await useRepoStore.getState().refresh();
    },
  },
  {
    id: 'repo.newBranch',
    title: '新建分支…',
    menu: '仓库',
    keys: '⌘⇧B',
    run: () => {
      openGraph();
      useUiStore.getState().showToast('在版本图顶部点“新建本地”创建分支', 'info');
    },
  },
  {
    id: 'repo.terminal',
    title: '打开命令行（终端）',
    menu: '仓库',
    keys: '⌃`',
    detail: '用系统命令行打开当前项目目录',
    run: () => void openWorkspaceTerminal(),
  },
  {
    id: 'repo.fetch',
    title: '抓取远程引用',
    menu: '仓库',
    keys: '⇧⌘Y',
    detail: 'git fetch --all --prune',
    run: async () => {
      if (!useRepoStore.getState().workspace) {
        useUiStore.getState().showToast('先打开一个仓库', 'info');
        return;
      }
      await useSyncStore.getState().fetchRemote();
    },
  },
  {
    id: 'repo.pull',
    title: '拉取…',
    menu: '仓库',
    detail: '按设置快进、变基或合并；分叉时询问',
    run: async () => {
      if (!useRepoStore.getState().workspace) {
        useUiStore.getState().showToast('先打开一个仓库', 'info');
        return;
      }
      await useSyncStore.getState().pull();
    },
  },
  {
    id: 'repo.push',
    title: '推送',
    menu: '仓库',
    detail: '推送当前分支到上游',
    run: async () => {
      if (!useRepoStore.getState().workspace) {
        useUiStore.getState().showToast('先打开一个仓库', 'info');
        return;
      }
      await useSyncStore.getState().push();
    },
  },
  {
    id: 'repo.sync',
    title: '同步（先拉取再推送）',
    menu: '仓库',
    detail: '面向日常的同步：抓取 + 拉取 + 有本地提交则推送',
    run: async () => {
      if (!useRepoStore.getState().workspace) {
        useUiStore.getState().showToast('先打开一个仓库', 'info');
        return;
      }
      await useSyncStore.getState().sync();
    },
  },
  {
    id: 'help.shortcuts',
    title: '键盘快捷键…',
    menu: '帮助',
    run: () => useUiStore.getState().openInfo('shortcuts'),
  },
  {
    id: 'help.auth',
    title: '远程认证排查…',
    menu: '帮助',
    detail: 'SSH key、credential helper 与首次认证',
    run: () => useUiStore.getState().openInfo('auth'),
  },
  {
    id: 'help.manual',
    title: '命令手册…',
    menu: '帮助',
    run: () => useUiStore.getState().openInfo('manual'),
  },
  {
    id: 'help.about',
    title: '关于 Gits…',
    menu: '帮助',
    run: () => useUiStore.getState().openInfo('about'),
  },
];

export const MENU_NAMES: MenuName[] = ['文件', '编辑', '视图', '仓库', '帮助'];

export function commandsForMenu(menu: MenuName): AppCommand[] {
  return COMMANDS.filter((command) => command.menu === menu);
}
