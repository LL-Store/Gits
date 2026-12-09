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

export interface IssueRecord {
  id: string;
  title: string;
  detail: string;
  command?: string;
  time: string;
}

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
  settingsSection: string | null;
  infoModal: InfoKind | null;
  paletteOpen: boolean;
  quickOpen: boolean;
  tagsVersion: number;
  historyScope: 'all' | 'current';
  branchPanelOpen: boolean;
  auxOpen: boolean;
  toast: { text: string; tone: 'ok' | 'fail' | 'info' } | null;
  issues: IssueRecord[];
  appConfirm: ConfirmState | null;
  commands: CommandRecord[];
  setView: (view: ViewKey) => void;
  openSettings: (section?: string) => void;
  closeSettings: () => void;
  clearSettingsSection: () => void;
  openInfo: (kind: InfoKind) => void;
  closeInfo: () => void;
  setPaletteOpen: (open: boolean) => void;
  setQuickOpen: (open: boolean) => void;
  bumpTags: () => void;
  setHistoryScope: (scope: 'all' | 'current') => void;
  setBranchPanelOpen: (open: boolean) => void;
  setAuxOpen: (open: boolean) => void;
  pushCommand: (record: Omit<CommandRecord, 'id' | 'time'>) => void;
  clearCommands: () => void;
  requestConfirm: (state: ConfirmState) => void;
  closeConfirm: () => void;
  showToast: (text: string, tone?: 'ok' | 'fail' | 'info') => void;
  clearToast: () => void;
  pushIssue: (issue: { title: string; detail: string; command?: string }) => void;
  dismissIssue: (id: string) => void;
  clearIssues: () => void;
}

let commandSeq = 0;
let issueSeq = 0;

export const useUiStore = create<UiState>((set) => ({
  view: 'workspace',
  settingsOpen: false,
  settingsSection: null,
  infoModal: null,
  paletteOpen: false,
  quickOpen: false,
  tagsVersion: 0,
  historyScope: 'all',
  branchPanelOpen: false,
  auxOpen: true,
  toast: null,
  issues: [],
  appConfirm: null,
  commands: [],
  setView: (view) => set({ view }),
  openSettings: (section) => set({ settingsOpen: true, settingsSection: section ?? null }),
  closeSettings: () => set({ settingsOpen: false, settingsSection: null }),
  clearSettingsSection: () => set({ settingsSection: null }),
  openInfo: (infoModal) => set({ infoModal }),
  closeInfo: () => set({ infoModal: null }),
  setPaletteOpen: (paletteOpen) => set({ paletteOpen }),
  setQuickOpen: (quickOpen) => set({ quickOpen }),
  bumpTags: () => set((state) => ({ tagsVersion: state.tagsVersion + 1 })),
  setHistoryScope: (historyScope) => set({ historyScope }),
  setBranchPanelOpen: (branchPanelOpen) => set({ branchPanelOpen }),
  setAuxOpen: (auxOpen) => set({ auxOpen }),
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
  requestConfirm: (appConfirm) => set({ appConfirm }),
  closeConfirm: () => set({ appConfirm: null }),
  clearCommands: () => set({ commands: [] }),
  showToast: (text, tone = 'info') => set({ toast: { text, tone } }),
  clearToast: () => set({ toast: null }),
  pushIssue: (issue) =>
    set((state) => {
      // 同一条报错重复出现（比如连点推送）只保留最新一条，避免堆成一片。
      const rest = state.issues.filter(
        (item) => !(item.title === issue.title && item.detail === issue.detail),
      );
      return {
        issues: [
          {
            ...issue,
            detail: issue.detail.trim() || '未知错误',
            id: `issue-${Date.now()}-${++issueSeq}`,
            time: new Date().toLocaleTimeString('zh-CN', { hour12: false }),
          },
          ...rest,
        ].slice(0, 4),
      };
    }),
  dismissIssue: (id) => set((state) => ({ issues: state.issues.filter((item) => item.id !== id) })),
  clearIssues: () => set({ issues: [] }),
}));
