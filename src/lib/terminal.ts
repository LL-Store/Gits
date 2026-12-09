import { openTerminal } from '@/lib/api';
import { useRepoStore } from '@/stores/repo';
import { useUiStore } from '@/stores/ui';

/**
 * 用系统终端打开项目内的某个相对目录（'' 表示项目根目录）。
 * 菜单、右键菜单、命令面板、面板按钮共用。
 */
export async function openTerminalAt(relDir = ''): Promise<void> {
  const { showToast } = useUiStore.getState();
  const workspace = useRepoStore.getState().workspace;
  if (!workspace) {
    showToast('先打开一个项目', 'info');
    return;
  }
  const root = workspace.root.replace(/[\\/]+$/, '');
  const target = relDir ? `${root}/${relDir.replace(/^[\\/]+/, '').replace(/[\\/]+$/, '')}` : root;
  try {
    const result = await openTerminal(target);
    if (!result.ok) {
      showToast(`无法打开终端：${result.stderr || '未知错误'}`, 'fail');
      return;
    }
    showToast(relDir ? `已在系统终端打开 ${relDir}/` : '已在系统终端打开当前项目目录', 'ok');
  } catch (error) {
    showToast(`无法打开终端：${error instanceof Error ? error.message : String(error)}`, 'fail');
  }
}

/** 用系统终端打开当前项目根目录。 */
export async function openWorkspaceTerminal(): Promise<void> {
  await openTerminalAt('');
}

/** 文件条目取所在目录，目录条目取自身。 */
export function terminalTargetOf(path: string, isDir: boolean): string {
  if (isDir) return path;
  const parts = path.split('/').filter(Boolean);
  parts.pop();
  return parts.join('/');
}
