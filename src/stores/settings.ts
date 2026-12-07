import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { ThemePref } from '@/lib/theme';

interface SettingsState {
  theme: ThemePref;
  showIgnored: boolean;
  setTheme: (theme: ThemePref) => void;
}

export const useSettingsStore = create<SettingsState>()(
  persist(
    (set) => ({
      theme: 'auto',
      showIgnored: false,
      setTheme: (theme) => set({ theme }),
    }),
    {
      name: 'gits.settings',
      version: 1,
      partialize: (state) => ({ theme: state.theme, showIgnored: state.showIgnored }),
    },
  ),
);