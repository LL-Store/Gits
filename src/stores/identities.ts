import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { CommitIdentity } from '@/types';

interface IdentitiesState {
  identities: CommitIdentity[];
  addIdentity: (data: Omit<CommitIdentity, 'id'>) => void;
  updateIdentity: (id: string, data: Omit<CommitIdentity, 'id'>) => void;
  removeIdentity: (id: string) => void;
}

const newId = () =>
  typeof crypto !== 'undefined' && crypto.randomUUID
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(16).slice(2)}`;

/**
 * 提交身份档案：所有仓库共用一份，持久化跟随 App。
 * 档案仅在本次提交临时注入 git 命令，不写入仓库或全局 git config。
 */
export const useIdentitiesStore = create<IdentitiesState>()(
  persist(
    (set) => ({
      identities: [],
      addIdentity: (data) =>
        set((state) => ({ identities: [...state.identities, { id: newId(), ...data }] })),
      updateIdentity: (id, data) =>
        set((state) => ({
          identities: state.identities.map((item) => (item.id === id ? { ...item, ...data } : item)),
        })),
      removeIdentity: (id) =>
        set((state) => ({ identities: state.identities.filter((item) => item.id !== id) })),
    }),
    {
      name: 'gits.identities',
      version: 1,
      partialize: (state) => ({ identities: state.identities }),
    },
  ),
);
