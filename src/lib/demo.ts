import type {
  BranchEntry,
  ChangeEntry,
  DirEntry,
  FileContent,
  GitCommit,
  GitCommitDetail,
  GitStatus,
  RemoteEntry,
  TagEntry,
} from '@/types';

export const DEMO_ROOT = '/Users/demo/Gits';

const m = (
  path: string,
  status: ChangeEntry['status'],
  stage: ChangeEntry['stage'],
  extra: Partial<ChangeEntry> = {},
): ChangeEntry => ({
  path,
  status,
  stage,
  staged: stage === 'staged' || stage === 'both',
  unstaged: stage === 'unstaged' || stage === 'both',
  untracked: status === 'U',
  ignored: status === '!',
  conflict: status === 'C',
  ...extra,
});

export const demoStatus: GitStatus = {
  isRepo: true,
  root: DEMO_ROOT,
  branch: 'main',
  hasUpstream: true,
  ahead: 2,
  behind: 1,
  entries: [
    m('src/components/Shell.tsx', 'M', 'both'),
    m('src/styles/app.css', 'M', 'unstaged'),
    m('src/lib/api.ts', 'A', 'staged'),
    m('docs/design/README.md', 'M', 'unstaged'),
    m('scratch-note.md', 'U', 'none'),
    m('node_modules/', '!', 'none', { ignored: true, untracked: false }),
  ],
  error: undefined,
};

const tree: Record<string, DirEntry[]> = {
  '': [
    { name: 'src', path: 'src', isDir: true, isSymlink: false },
    { name: 'docs', path: 'docs', isDir: true, isSymlink: false },
    { name: '.github', path: '.github', isDir: true, isSymlink: false },
    { name: 'package.json', path: 'package.json', isDir: false, isSymlink: false },
    { name: 'README.md', path: 'README.md', isDir: false, isSymlink: false },
    { name: 'LICENSE', path: 'LICENSE', isDir: false, isSymlink: false },
    { name: 'scratch-note.md', path: 'scratch-note.md', isDir: false, isSymlink: false },
    { name: 'node_modules', path: 'node_modules', isDir: true, isSymlink: false },
  ],
  src: [
    { name: 'components', path: 'src/components', isDir: true, isSymlink: false },
    { name: 'lib', path: 'src/lib', isDir: true, isSymlink: false },
    { name: 'styles', path: 'src/styles', isDir: true, isSymlink: false },
    { name: 'App.tsx', path: 'src/App.tsx', isDir: false, isSymlink: false },
    { name: 'index.tsx', path: 'src/index.tsx', isDir: false, isSymlink: false },
  ],
  'src/components': [
    { name: 'Shell.tsx', path: 'src/components/Shell.tsx', isDir: false, isSymlink: false },
    { name: 'Sidebar.tsx', path: 'src/components/Sidebar.tsx', isDir: false, isSymlink: false },
  ],
  'src/lib': [
    { name: 'api.ts', path: 'src/lib/api.ts', isDir: false, isSymlink: false },
    { name: 'demo.ts', path: 'src/lib/demo.ts', isDir: false, isSymlink: false },
  ],
  'src/styles': [
    { name: 'app.css', path: 'src/styles/app.css', isDir: false, isSymlink: false },
  ],
  docs: [
    { name: 'preview.svg', path: 'docs/preview.svg', isDir: false, isSymlink: false },
    { name: 'design', path: 'docs/design', isDir: true, isSymlink: false },
    { name: 'notes', path: 'docs/notes', isDir: true, isSymlink: false },
  ],
  'docs/design': [
    { name: 'mockups', path: 'docs/design/mockups', isDir: true, isSymlink: false },
    { name: 'README.md', path: 'docs/design/README.md', isDir: false, isSymlink: false },
    { name: '功能清单.md', path: 'docs/design/功能清单.md', isDir: false, isSymlink: false },
  ],
  'docs/design/mockups': [
    { name: 'workspace.html', path: 'docs/design/mockups/workspace.html', isDir: false, isSymlink: false },
    { name: 'settings.html', path: 'docs/design/mockups/settings.html', isDir: false, isSymlink: false },
  ],
  'docs/notes': [
    { name: 'todo.md', path: 'docs/notes/todo.md', isDir: false, isSymlink: false },
  ],
  '.github': [
    { name: 'FUNDING.yml', path: '.github/FUNDING.yml', isDir: false, isSymlink: false },
  ],
  node_modules: [
    { name: 'react', path: 'node_modules/react', isDir: true, isSymlink: false },
    { name: 'webpack', path: 'node_modules/webpack', isDir: true, isSymlink: false },
  ],
};

const files: Record<string, string> = {
  'src/components/Shell.tsx': `import { useEffect } from 'react';
import { useRepoStore } from '@/stores/repo';
import { useSettingsStore } from '@/stores/settings';

export function Shell() {
  const workspace = useRepoStore((state) => state.workspace);
  const refresh = useRepoStore((state) => state.refresh);
  const theme = useSettingsStore((state) => state.theme);

  useEffect(() => {
    document.documentElement.dataset.theme = theme === 'auto'
      ? (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light')
      : theme;
  }, [theme]);

  return (
    <div className="shell">
      <aside className="sidebar">...</aside>
      <main className="main">...</main>
    </div>
  );
}
`,
  'src/styles/app.css': `:root {
  --bg: #14171c;
  --bg-side: #171a20;
  --accent: #4c9dff;
  --text: #d8dde6;
}

.app {
  height: 100vh;
  display: flex;
  flex-direction: column;
}
`,
  'src/lib/api.ts': `import { invoke } from '@tauri-apps/api/core';

export async function gitStatus(path: string) {
  return invoke('git_status', { path });
}
`,
  'package.json': `{
  "name": "gits",
  "version": "0.1.0",
  "repository": {
    "type": "git",
    "url": "https://github.com/LL-Store/Gits"
  }
}
`,
  'README.md': `# Gits

一个会解释命令的 Git 客户端。
`,
  'scratch-note.md': `# 临时笔记

- 记住：撤销全部要同时处理已跟踪与未跟踪
- 忽略文件不参与
`,
  'docs/notes/todo.md': `# TODO

- [ ] 接上 git status
- [ ] 把差异面板做出来
- [ ] 再做提交弹窗
`,
  'docs/design/README.md': `# Gits 设计稿

10 张 1440×900 的静态设计稿。
`,
};

export const demoDiff = `diff --git a/src/components/Shell.tsx b/src/components/Shell.tsx
index 3b91a2f..6d21b8c 100644
--- a/src/components/Shell.tsx
+++ b/src/components/Shell.tsx
@@ -4,6 +4,9 @@ import { useEffect } from 'react';
 import { useRepoStore } from '@/stores/repo';
 import { useSettingsStore } from '@/stores/settings';
 
+const resolveTheme = (pref: string) =>
+  pref === 'auto' ? (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light') : pref;
+
-export function Shell() {
+export function Shell() {
   const workspace = useRepoStore((state) => state.workspace);
`;

export function demoListFiles(): string[] {
  return Object.values(tree)
    .flat()
    .filter((entry) => !entry.isDir)
    .map((entry) => entry.path)
    .sort();
}

export function demoListDir(rel: string): DirEntry[] {
  return tree[rel] ?? [];
}

const DEMO_IMAGE = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="760" viewBox="0 0 1200 760">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#0c1017"/>
      <stop offset="0.55" stop-color="#111a2b"/>
      <stop offset="1" stop-color="#1a1433"/>
    </linearGradient>
    <linearGradient id="line" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0" stop-color="#4f8cff"/>
      <stop offset="1" stop-color="#a970ff"/>
    </linearGradient>
    <filter id="glow"><feGaussianBlur stdDeviation="10" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>
  </defs>
  <rect width="1200" height="760" fill="url(#bg)"/>
  <g opacity="0.18" stroke="#7da2ff" stroke-width="1">
    <path d="M0 120 H1200 M0 260 H1200 M0 400 H1200 M0 540 H1200 M0 680 H1200"/>
    <path d="M120 0 V760 M320 0 V760 M520 0 V760 M720 0 V760 M920 0 V760"/>
  </g>
  <g filter="url(#glow)">
    <path d="M360 560 C460 560 480 380 590 380 S720 470 790 470" fill="none" stroke="url(#line)" stroke-width="7" stroke-linecap="round"/>
    <circle cx="360" cy="560" r="15" fill="#4f8cff"/>
    <circle cx="590" cy="380" r="15" fill="#7d8dff"/>
    <circle cx="790" cy="470" r="15" fill="#a970ff"/>
  </g>
  <text x="78" y="150" fill="#e8eeff" font-family="Inter,Helvetica,Arial,sans-serif" font-size="76" font-weight="700" letter-spacing="-2">Gits</text>
  <text x="80" y="205" fill="#8ea2c8" font-family="Inter,Helvetica,Arial,sans-serif" font-size="25">A focused Git client for everyday work.</text>
  <g font-family="Inter,Helvetica,Arial,sans-serif" font-size="19">
    <rect x="80" y="610" width="170" height="42" rx="21" fill="#1b2740"/><text x="106" y="638" fill="#8db2ff">main</text>
    <rect x="266" y="610" width="214" height="42" rx="21" fill="#221c38"/><text x="292" y="638" fill="#c4a7ff">feature/editor</text>
  </g>
</svg>`;

export function demoReadFile(rel: string): FileContent {
  const content = files[rel] ?? `// ${rel}\n`;
  if (rel.endsWith('.svg')) {
    return {
      path: rel,
      name: rel.split('/').pop() ?? rel,
      content,
      binary: false,
      tooLarge: false,
      size: DEMO_IMAGE.length,
      mtime: 0,
      preview: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(DEMO_IMAGE)}`,
      mime: 'image/svg+xml',
    };
  }
  return {
    path: rel,
    name: rel.split('/').pop() ?? rel,
    content,
    binary: false,
    tooLarge: false,
    size: content.length,
    mtime: 0,
  };
}

export const demoBranches: BranchEntry[] = [
  { name: 'main', fullName: 'refs/heads/main', kind: 'local', current: true, upstream: 'origin/main' },
  { name: 'feature/editor', fullName: 'refs/heads/feature/editor', kind: 'local', current: false, upstream: '' },
  { name: 'fix/sidebar', fullName: 'refs/heads/fix/sidebar', kind: 'local', current: false, upstream: '' },
  { name: 'origin/main', fullName: 'refs/remotes/origin/main', kind: 'remote', current: false, upstream: '' },
  { name: 'origin/release/0.1', fullName: 'refs/remotes/origin/release/0.1', kind: 'remote', current: false, upstream: '' },
];

export const demoRemotes: RemoteEntry[] = [
  { name: 'origin', fetchUrl: 'git@github.com:LL-Store/Gits.git', pushUrl: 'git@github.com:LL-Store/Gits.git' },
];

const demoNow = Math.floor(Date.now() / 1000);
const h = (prefix: string) => prefix.padEnd(40, '0');

export const demoTags: TagEntry[] = [
  { name: 'v0.1.0', sha: h('main020'), subject: 'chore: 发布 0.1.0 预览版', date: '2026-11-28' },
  { name: 'v0.1.0-rc.1', sha: h('main018'), subject: 'fix: 标签图与侧栏细节', date: '2026-11-24' },
  { name: 'v0.0.9', sha: h('main012'), subject: 'feat: 版本图首次可用', date: '2026-11-10' },
];


const demoCommits: GitCommit[] = [
  {
    hash: h('main020'),
    parents: [h('main019')],
    author: 'zxl20070701',
    email: 'zxl20070701@example.com',
    timestamp: demoNow - 6 * 60,
    subject: '提交图：先用 Canvas 画一版，再接分支筛选',
    refs: ['HEAD -> main'],
  },
  {
    hash: h('main019'),
    parents: [h('main018'), h('feat04')],
    author: 'zxl20070701',
    email: 'zxl20070701@example.com',
    timestamp: demoNow - 42 * 60,
    subject: '合并 feature/editor：把编辑器和差异视图接起来',
    refs: ['tag: v0.1.0'],
  },
  {
    hash: h('main018'),
    parents: [h('main017')],
    author: 'zxl20070701',
    email: 'zxl20070701@example.com',
    timestamp: demoNow - 2 * 3600,
    subject: '把主题令牌抽成一层，自动跟随系统',
    refs: [],
  },
  {
    hash: h('feat04'),
    parents: [h('feat03')],
    author: 'zxl20070701',
    email: 'zxl20070701@example.com',
    timestamp: demoNow - 3 * 3600,
    subject: '编辑器：支持 Markdown 预览切换',
    refs: ['feature/editor'],
  },
  {
    hash: h('feat03'),
    parents: [h('main016')],
    author: 'zxl20070701',
    email: 'zxl20070701@example.com',
    timestamp: demoNow - 5 * 3600,
    subject: '编辑器：接入 @oipage/shader',
    refs: [],
  },
  {
    hash: h('main017'),
    parents: [h('main016')],
    author: 'zxl20070701',
    email: 'zxl20070701@example.com',
    timestamp: demoNow - 7 * 3600,
    subject: '分支条：当前分支置顶，支持本地 / 远程筛选',
    refs: ['origin/main'],
  },
  {
    hash: h('main016'),
    parents: [h('main015')],
    author: 'zxl20070701',
    email: 'zxl20070701@example.com',
    timestamp: demoNow - 9 * 3600,
    subject: '命令台：把每一次点击翻译成 git 命令',
    refs: [],
  },
  {
    hash: h('fix02'),
    parents: [h('fix01')],
    author: 'zxl20070701',
    email: 'zxl20070701@example.com',
    timestamp: demoNow - 11 * 3600,
    subject: '修复侧栏在窄窗口下的横向溢出',
    refs: ['fix/sidebar'],
  },
  {
    hash: h('fix01'),
    parents: [h('main014')],
    author: 'zxl20070701',
    email: 'zxl20070701@example.com',
    timestamp: demoNow - 13 * 3600,
    subject: '修复分支弹层遮住活动栏的问题',
    refs: [],
  },
  {
    hash: h('main015'),
    parents: [h('main014')],
    author: 'zxl20070701',
    email: 'zxl20070701@example.com',
    timestamp: demoNow - 15 * 3600,
    subject: '工作区：文件树懒加载，忽略文件灰显',
    refs: [],
  },
  {
    hash: h('main014'),
    parents: [h('main013')],
    author: 'zxl20070701',
    email: 'zxl20070701@example.com',
    timestamp: demoNow - 20 * 3600,
    subject: '差异：改为 unified diff，不再伪造内容',
    refs: [],
  },
  {
    hash: h('main013'),
    parents: [h('main012')],
    author: 'zxl20070701',
    email: 'zxl20070701@example.com',
    timestamp: demoNow - 24 * 3600,
    subject: '读取 git status --porcelain=v2',
    refs: [],
  },
  {
    hash: h('main012'),
    parents: [h('main011')],
    author: 'zxl20070701',
    email: 'zxl20070701@example.com',
    timestamp: demoNow - 30 * 3600,
    subject: '窗口：一个窗口一个文件夹工作区',
    refs: [],
  },
  {
    hash: h('main011'),
    parents: [h('main010')],
    author: 'zxl20070701',
    email: 'zxl20070701@example.com',
    timestamp: demoNow - 36 * 3600,
    subject: '设置：主题默认跟随系统',
    refs: [],
  },
  {
    hash: h('main010'),
    parents: [h('main009')],
    author: 'zxl20070701',
    email: 'zxl20070701@example.com',
    timestamp: demoNow - 42 * 3600,
    subject: '项目元数据：仓库地址读 package.json',
    refs: [],
  },
  {
    hash: h('main009'),
    parents: [h('main008')],
    author: 'zxl20070701',
    email: 'zxl20070701@example.com',
    timestamp: demoNow - 48 * 3600,
    subject: '活动栏：5 个主视图 + 2 个工具',
    refs: [],
  },
  {
    hash: h('main008'),
    parents: [h('main007')],
    author: 'zxl20070701',
    email: 'zxl20070701@example.com',
    timestamp: demoNow - 54 * 3600,
    subject: '会话：恢复最后打开的工作区',
    refs: [],
  },
  {
    hash: h('main007'),
    parents: [h('main006')],
    author: 'zxl20070701',
    email: 'zxl20070701@example.com',
    timestamp: demoNow - 60 * 3600,
    subject: '命令台：支持折叠与清空',
    refs: [],
  },
  {
    hash: h('main006'),
    parents: [h('main005')],
    author: 'zxl20070701',
    email: 'zxl20070701@example.com',
    timestamp: demoNow - 66 * 3600,
    subject: '欢迎页：打开文件夹，普通目录也能进',
    refs: [],
  },
  {
    hash: h('main005'),
    parents: [h('main004')],
    author: 'zxl20070701',
    email: 'zxl20070701@example.com',
    timestamp: demoNow - 72 * 3600,
    subject: 'Tauri：把窗口放到 setup 里创建',
    refs: [],
  },
  {
    hash: h('main004'),
    parents: [h('main003')],
    author: 'zxl20070701',
    email: 'zxl20070701@example.com',
    timestamp: demoNow - 78 * 3600,
    subject: '前端：React + zustand 状态分层',
    refs: [],
  },
  {
    hash: h('main003'),
    parents: [h('main002')],
    author: 'zxl20070701',
    email: 'zxl20070701@example.com',
    timestamp: demoNow - 84 * 3600,
    subject: '构建：webpack 5 + swc-loader',
    refs: [],
  },
  {
    hash: h('main002'),
    parents: [h('main001')],
    author: 'zxl20070701',
    email: 'zxl20070701@example.com',
    timestamp: demoNow - 90 * 3600,
    subject: '初始化 Gits 工程与图标',
    refs: [],
  },
  {
    hash: h('main001'),
    parents: [],
    author: 'zxl20070701',
    email: 'zxl20070701@example.com',
    timestamp: demoNow - 96 * 3600,
    subject: '初始化提交',
    refs: [],
  },
];

export function demoLog(scope: 'all' | 'current'): GitCommit[] {
  if (scope === 'all') return demoCommits;
  return demoCommits.filter((commit) => commit.refs.includes('HEAD -> main') || commit.hash.startsWith('main'));
}

export function demoCommitDetail(sha: string): GitCommitDetail {
  const commit = demoCommits.find((item) => item.hash === sha);
  return {
    body: `${commit?.subject ?? '演示提交'}\n\n这是浏览器 demo 数据，用于在没有 Tauri 后端时检查提交图布局与交互。`,
    files: [
      { path: 'src/components/HistoryView.tsx', additions: 96, deletions: 2, binary: false },
      { path: 'src/lib/graph.ts', additions: 58, deletions: 0, binary: false },
      { path: 'src/styles/app.css', additions: 24, deletions: 4, binary: false },
    ],
  };
}
