
export type PullStrategy = 'ff-only' | 'rebase' | 'merge';

export type GitOperation = 'none' | 'merge' | 'rebase' | 'cherry-pick' | 'revert';

export interface SyncState {
  hasUpstream: boolean;
  upstream: string;
  ahead: number;
  behind: number;
  fastForward: boolean;
  operation: GitOperation;
  conflicts: string[];
}


export interface StashEntry {
  index: number;
  selector: string;
  message: string;
  branch: string;
  date: string;
}

export interface ConflictSides {
  ours: string;
  base: string;
  theirs: string;
  working: string;
  binary: boolean;
  tooLarge: boolean;
  error?: string;
}

export interface CommandResult {
  ok: boolean;
  code: number;
  stdout: string;
  stderr: string;
}

export interface ChangeEntry {
  path: string;
  origPath?: string;
  status: 'M' | 'A' | 'D' | 'R' | 'U' | 'C' | '!';
  stage: 'staged' | 'unstaged' | 'both' | 'none';
  staged: boolean;
  unstaged: boolean;
  untracked: boolean;
  ignored: boolean;
  conflict: boolean;
}

export interface GitStatus {
  isRepo: boolean;
  root?: string;
  branch: string;
  hasUpstream: boolean;
  compareRef?: string;
  ahead: number;
  behind: number;
  entries: ChangeEntry[];
  error?: string;
}

export interface DirEntry {
  name: string;
  path: string;
  isDir: boolean;
  isSymlink: boolean;
}

export interface FileContent {
  path: string;
  name: string;
  content: string;
  binary: boolean;
  tooLarge: boolean;
  size: number;
  mtime: number;
  preview?: string;
  mime?: string;
}

export interface SearchHit {
  line: number;
  column: number;
  text: string;
}

export interface SearchFile {
  path: string;
  matches: SearchHit[];
}

export interface SearchResult {
  files: SearchFile[];
  total: number;
  truncated: boolean;
  error?: string | null;
}

export interface WindowContext {
  kind: 'workspace' | 'file';
  root: string;
  path?: string;
}

export interface FileWriteResult {
  mtime: number;
  conflict: boolean;
}

export interface BranchEntry {
  name: string;
  fullName: string;
  kind: 'local' | 'remote';
  current: boolean;
  upstream: string;
}

export interface TagEntry {
  name: string;
  sha: string;
  subject: string;
  date: string;
}

/** App 自行维护的提交身份档案，全局共用、持久化跟随 App，不写入 git config。 */
export interface CommitIdentity {
  id: string;
  name: string;
  email: string;
  note: string;
}

/** 当前 git config 解析出的生效身份（local → global 兜底）。 */
export interface GitIdentity {
  name: string;
  email: string;
  configured: boolean;
}

export interface RemoteEntry {
  name: string;
  fetchUrl: string;
  pushUrl: string;
}

export interface GitCommit {
  hash: string;
  parents: string[];
  author: string;
  email: string;
  timestamp: number;
  subject: string;
  refs: string[];
}

export interface GitLogResult {
  commits: GitCommit[];
  total: number;
  error?: string;
}

export interface GitCommitFile {
  path: string;
  additions: number;
  deletions: number;
  binary: boolean;
}

export interface GitCommitDetail {
  body: string;
  files: GitCommitFile[];
  error?: string;
}

export interface SessionState {
  lastWorkspace?: string;
  lastView?: string;
  recent: string[];
}

export interface ProjectMeta {
  name: string;
  version: string;
  description?: string;
  license?: string;
  repository: string;
}

declare global {
  interface Window {
    __TAURI_INTERNALS__?: unknown;
    GITS_PROJECT?: ProjectMeta;
  }
}
