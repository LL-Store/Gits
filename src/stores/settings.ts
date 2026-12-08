import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { ThemePref } from '@/lib/theme';

export type PullPreference = 'ask' | 'ff-only' | 'rebase' | 'merge';

interface SettingsState {
  theme: ThemePref;
  density: 'compact' | 'standard';
  showIgnored: boolean;
  commandNotes: boolean;
  pullStrategy: PullPreference;
  codeFont: number;
  uiFont: number;
  sideWidth: number;
  auxWidth: number;
  sideSplit: number;
  setTheme: (theme: ThemePref) => void;
  setDensity: (density: 'compact' | 'standard') => void;
  setShowIgnored: (show: boolean) => void;
  setCommandNotes: (show: boolean) => void;
  setPullStrategy: (strategy: PullPreference) => void;
  setCodeFont: (size: number) => void;
  setUiFont: (size: number) => void;
  setSideWidth: (width: number) => void;
  setAuxWidth: (width: number) => void;
  setSideSplit: (percent: number) => void;
}

export const useSettingsStore = create<SettingsState>()(
  persist(
    (set) => ({
      theme: 'auto',
      density: 'standard',
      showIgnored: true,
      commandNotes: true,
      pullStrategy: 'ask',
      codeFont: 14,
      uiFont: 13.5,
      sideWidth: 276,
      auxWidth: 260,
      sideSplit: 50,
      setTheme: (theme) => set({ theme }),
      setDensity: (density) => set({ density }),
      setShowIgnored: (showIgnored) => set({ showIgnored }),
      setCommandNotes: (commandNotes) => set({ commandNotes }),
      setPullStrategy: (pullStrategy) => set({ pullStrategy }),
      setCodeFont: (codeFont) => set({ codeFont }),
      setUiFont: (uiFont) => set({ uiFont }),
      setSideWidth: (sideWidth) => set({ sideWidth }),
      setAuxWidth: (auxWidth) => set({ auxWidth }),
      setSideSplit: (sideSplit) => set({ sideSplit }),
    }),
    {
      name: 'gits.settings',
      version: 2,
      migrate: (persisted, version) => {
        const state = persisted as Partial<SettingsState> | undefined;
        if (!state) return state as never;
        // v1 的界面/代码字号档位偏小，升级时统一抬到新的默认档。
        if (version < 2) {
          if (typeof state.uiFont === 'number' && state.uiFont <= 12.5) state.uiFont = 13.5;
          if (typeof state.codeFont === 'number' && state.codeFont <= 12) state.codeFont = 14;
        }
        return state as never;
      },
      partialize: (state) => ({
        theme: state.theme,
        density: state.density,
        showIgnored: state.showIgnored,
        commandNotes: state.commandNotes,
        pullStrategy: state.pullStrategy,
        codeFont: state.codeFont,
        uiFont: state.uiFont,
        sideWidth: state.sideWidth,
        auxWidth: state.auxWidth,
        sideSplit: state.sideSplit,
      }),
    },
  ),
);
