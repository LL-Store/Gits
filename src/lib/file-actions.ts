import { isTauri } from '@/lib/api';
import { fsRevealEntry } from '@/lib/api';
import { useUiStore } from '@/stores/ui';

export function formatBytes(size: number): string {
  if (!Number.isFinite(size) || size <= 0) return '0 B';
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(size < 10 * 1024 ? 1 : 0)} KB`;
  return `${(size / (1024 * 1024)).toFixed(1)} MB`;
}

export async function revealInFinder(root: string, path: string): Promise<void> {
  if (!isTauri()) {
    useUiStore.getState().showToast('在桌面应用里才能定位到 Finder', 'info');
    return;
  }
  try {
    await fsRevealEntry(root, path);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    useUiStore.getState().showToast(`无法在 Finder 中显示：${message}`, 'fail');
  }
}
