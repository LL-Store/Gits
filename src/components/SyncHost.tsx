import { PullDialog } from '@/components/PullDialog';
import { useSyncStore } from '@/stores/sync';

/** 全局拉取选项弹窗：侧栏、状态栏、命令面板共用同一份状态。 */
export function SyncHost() {
  const prompt = useSyncStore((state) => state.prompt);
  const closePrompt = useSyncStore((state) => state.closePrompt);
  const performPull = useSyncStore((state) => state.performPull);

  if (!prompt) return null;
  return (
    <PullDialog
      state={prompt}
      onCancel={closePrompt}
      onConfirm={(options) => performPull(options)}
    />
  );
}
