import {
  Archive,
  ArrowDown,
  ArrowUp,
  BookOpen,
  Check,
  ChevronDown,
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  Clock,
  CloudUpload,
  Code,
  Copy,
  Download,
  ExternalLink,
  File,
  FileDiff,
  Files,
  FilePlus,
  Folder,
  FolderOpen,
  FolderGit2,
  FolderPlus,
  Globe,
  GitBranch,
  GitBranchPlus,
  GitCommitHorizontal,
  GitFork,
  GitGraph,
  Image,
  Info,
  KeyRound,
  Keyboard,
  Link,
  Minus,
  Monitor,
  Moon,
  MoreHorizontal,
  Package,
  PanelBottom,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  Search,
  Settings as SettingsGlyph,
  SquareTerminal,
  Sun,
  Tag,
  Trash2,
  TriangleAlert,
  Undo2,
  Upload,
  User,
  X,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';

const warnedIcons = new Set<string>();

const ICONS: Record<string, LucideIcon> = {
  repo: FolderGit2,
  workspace: Files,
  history: GitGraph,
  branch: GitBranch,
  branchMini: GitBranch,
  tag: Tag,
  release: Package,
  book: BookOpen,
  settings: SettingsGlyph,
  command: Keyboard,
  plus: Plus,
  minus: Minus,
  search: Search,
  refresh: RefreshCw,
  more: MoreHorizontal,
  check: Check,
  x: X,
  chev: ChevronRight,
  chevDown: ChevronDown,
  file: File,
  folder: Folder,
  folderOpen: FolderOpen,
  image: Image,
  sun: Sun,
  moon: Moon,
  monitor: Monitor,
  terminal: SquareTerminal,
  copy: Copy,
  undo: Undo2,
  cloud: CloudUpload,
  upload: Upload,
  download: Download,
  stash: Archive,
  archive: Archive,
  link: Link,
  warn: TriangleAlert,
  info: Info,
  clock: Clock,
  user: User,
  key: KeyRound,
  code: Code,
  git: GitCommitHorizontal,
  graph: GitFork,
  play: Play,
  trash: Trash2,
  external: ExternalLink,
  browser: Globe,
  edit: Pencil,
  filePlus: FilePlus,
  folderPlus: FolderPlus,
  branchPlus: GitBranchPlus,
  commit: GitCommitHorizontal,
  diff: FileDiff,
  panelBottom: PanelBottom,
  arrowUp: ArrowUp,
  arrowDown: ArrowDown,
  collapseAll: ChevronsDownUp,
  expandAll: ChevronsUpDown,
};

export function Icon({
  name,
  size = 16,
  className = '',
  strokeWidth,
}: {
  name: string;
  size?: number;
  className?: string;
  strokeWidth?: number;
}) {
  // Lucide 默认 2 偏粗；大图标再细一档，小图标保留一点重量，整体接近 VS Code 观感
  const weight = strokeWidth ?? (size >= 22 ? 1.45 : size >= 17 ? 1.55 : size >= 14 ? 1.65 : 1.75);
  if (!ICONS[name] && !warnedIcons.has(name)) {
    warnedIcons.add(name);
    console.warn(`[Icon] 未映射的图标：${name}`);
  }
  if (name === 'branchPlus') {
    return (
      <svg
        xmlns="http://www.w3.org/2000/svg"
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth={weight}
        strokeLinecap="round"
        strokeLinejoin="round"
        className={className}
        aria-hidden="true"
      >
        <circle cx="6" cy="4" r="2.6" />
        <circle cx="6" cy="20" r="2.6" />
        <circle cx="18" cy="10" r="2.6" />
        <path d="M6 6.6v10.8" />
        <path d="M6 12.5h4.2q1.8 0 1.8-1.8V10h3.4" />
        <path d="M19.5 15v5.2" />
        <path d="M16.9 17.6h5.2" />
      </svg>
    );
  }
  if (name === 'branch' || name === 'branchMini') {
    return (
      <svg
        xmlns="http://www.w3.org/2000/svg"
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth={weight}
        strokeLinecap="round"
        strokeLinejoin="round"
        className={className}
        aria-hidden="true"
      >
        <circle cx="6" cy="4" r="2.6" />
        <circle cx="6" cy="20" r="2.6" />
        <circle cx="18" cy="10" r="2.6" />
        <path d="M6 6.6v10.8" />
        <path d="M6 12.5h4.2q1.8 0 1.8-1.8V10h3.4" />
      </svg>
    );
  }
  const Component = ICONS[name] ?? File;
  return (
    <Component
      className={className}
      size={size}
      strokeWidth={weight}
      aria-hidden="true"
    />
  );
}
