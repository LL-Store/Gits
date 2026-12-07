import { create } from 'zustand';
import type { ConfirmState } from '@/components/ConfirmDialog';

export type InfoKind = 'shortcuts' | 'manual' | 'about' | 'auth';

export type ViewKey =
  | 'workspace'
  | 'search'
  | 'graph'
  | 'history'
  | 'branch'
  | 'tag'
  | 'remote';

export interface CommandRecord {
  id: string;
  command: string;
  note: string;
  time: string;
  status: 'ok' | 'fail' | 'info';
  detail?: string;
  danger?: boolean;
}

interface UiState {
  view: ViewKey;
  settingsOpen: boolean;
  infoModal: InfoKind | null;
  toast: { text: string; tone: 'ok' | 'fail' | 'info' } | null;
  appConfirm: ConfirmState | null;
  commands: CommandRecord[];
  setView: (view: ViewKey) => void;
  openSettings: () => void;
  closeSettings: () => void;
  openInfo: (kind: InfoKind) => void;
  closeInfo: () => void;
  requestConfirm: (state: ConfirmState) => void;
  closeConfirm: () => void;
  showToast: (text: string, tone?: 'ok' | 'fail' | 'info') => void;
  clearToast: () => void;
  pushCommand: (record: Omit<CommandRecord, 'id' | 'time'>) => void;
  clearCommands: () => void;
}

let commandSeq = 0;

export const useUiStore = create<UiState>((set) => ({
  view: 'workspace',
  settingsOpen: false,
  infoModal: null,
  toast: null,
  appConfirm: null,
  commands: [],
  setView: (view) => set({ view }),
  openSettings: () => set({ settingsOpen: true }),
  closeSettings: () => set({ settingsOpen: false }),
  openInfo: (infoModal) => set({ infoModal }),
  closeInfo: () => set({ infoModal: null }),
  requestConfirm: (appConfirm) => set({ appConfirm }),
  closeConfirm: () => set({ appConfirm: null }),
  showToast: (text, tone = 'info') => set({ toast: { text, tone } }),
  clearToast: () => set({ toast: null }),
  pushCommand: (record) =>
    set((state) => ({
      commands: [
        {
          ...record,
          id: `cmd-${Date.now()}-${++commandSeq}`,
          time: new Date().toLocaleTimeString('zh-CN', { hour12: false }),
        },
        ...state.commands,
      ].slice(0, 200),
    })),
  clearCommands: () => set({ commands: [] }),
}));