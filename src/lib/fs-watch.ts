import { listen } from '@tauri-apps/api/event';
import { isTauri, watchWorkspace } from '@/lib/api';
import { useEditorStore } from '@/stores/editor';
import { useRepoStore } from '@/stores/repo';

interface FsChangePayload {
  root: string;
  paths: string[];
}

/**
 * 监听当前工作区目录的磁盘变化（外部新增 / 删除 / 重命名 / 修改）。
 * 变化合并后静默重载文件树与 Git 状态，并让编辑器标签跟上磁盘。
 */
export async function startWorkspaceWatch(root: string): Promise<() => void> {
  if (!isTauri()) return () => {};

  const pending = new Set<string>();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let closed = false;

  const apply = async () => {
    const paths = [...pending];
    pending.clear();
    if (closed) return;
    // 编辑器先跟上磁盘，再刷新文件树与 Git 状态；两者互不影响，一边失败不拖累另一边。
    try {
      await useEditorStore.getState().handleExternal(paths);
    } catch {
      // 忽略单个文件读取失败
    }
    try {
      await useRepoStore.getState().reloadTree([], { silent: true });
    } catch {
      // 工作区可能已经切换到别的仓库
    }
  };

  const flush = () => {
    timer = undefined;
    void apply();
  };

  let unlisten: (() => void) | undefined;
  try {
    await watchWorkspace(root);
    unlisten = await listen<FsChangePayload>('gits://fs-changed', (event) => {
      if (closed) return;
      const payload = event.payload;
      if (!payload || payload.root !== root) return;
      payload.paths.forEach((path) => pending.add(path));
      if (timer !== undefined) clearTimeout(timer);
      timer = setTimeout(flush, 180);
    });
  } catch {
    // 监听不可用（例如浏览器预览）时退化为手动刷新
  }

  return () => {
    closed = true;
    if (timer !== undefined) clearTimeout(timer);
    unlisten?.();
  };
}
