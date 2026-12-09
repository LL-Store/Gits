import { create } from 'zustand';
import { useRepoStore } from '@/stores/repo';

export type NewEntryKind = 'file' | 'dir';

interface NewEntryState {
  kind: NewEntryKind | null;
  parent: string;
  open: (kind: NewEntryKind, parent?: string) => void;
  close: () => void;
}

/** 选中文件时以其所在目录为目标，选中目录时进入该目录，未选中则落在根目录。 */
function targetDir(): string {
  const { selectedPath, tree } = useRepoStore.getState();
  if (!selectedPath) return '';
  const entry = Object.values(tree)
    .flat()
    .find((item) => item.path === selectedPath);
  if (entry?.isDir) return entry.path;
  const slash = selectedPath.lastIndexOf('/');
  return slash > 0 ? selectedPath.slice(0, slash) : '';
}

export const useNewEntryStore = create<NewEntryState>((set) => ({
  kind: null,
  parent: '',
  open: (kind, parent) => set({ kind, parent: parent ?? targetDir() }),
  close: () => set({ kind: null, parent: '' }),
}));
