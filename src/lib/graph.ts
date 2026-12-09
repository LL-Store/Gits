import type { GitCommit } from '@/types';

export const PALETTE_SIZE = 50;
// 无分支归属（分页断链、分离 HEAD）时的中性灰。
const NEUTRAL = '#8a94a3';
// 当前 HEAD 所在链固定使用的主色。
const HEAD_COLOR = '#4c7dff';

export interface GraphNode {
  commit: GitCommit;
  row: number;
  lane: number;
  color: string;
  /** 各父提交所属分支的颜色，合并提交用于外环配色；普通提交为空。 */
  parentColors: string[];
}

export interface GraphEdge {
  from: GraphNode;
  to: GraphNode;
  color: string;
}

export interface CommitGraph {
  nodes: GraphNode[];
  byHash: Map<string, GraphNode>;
  edges: GraphEdge[];
  laneCount: number;
}

/** 生成 n 色 HSL 色板：色相均分，中等饱和、中高亮度，亮/暗背景下都可读。 */
function buildPalette(n: number): string[] {
  const palette: string[] = [HEAD_COLOR];
  for (let i = 1; i < n; i += 1) {
    const hue = Math.round(((i - 1) / Math.max(1, n - 1)) * 360);
    palette.push(`hsl(${hue} 62% 58%)`);
  }
  return palette;
}

const PALETTE = buildPalette(PALETTE_SIZE);

function hashString(value: string): number {
  let hash = 0;
  for (let i = 0; i < value.length; i += 1) {
    hash = (hash * 31 + value.charCodeAt(i)) | 0;
  }
  return Math.abs(hash);
}

/**
 * 把一条 ref 归一成「分支键」：本地分支用本名，远程分支去掉远程名前缀与本地配对，
 * tag 与分离 HEAD（裸 HEAD）不参与分支上色。
 */
export function refBranchKey(ref: string): string | null {
  const parsed = parseRef(ref);
  if (parsed.kind === 'tag') return null;
  if (parsed.kind === 'head') {
    return parsed.name === 'HEAD' ? null : parsed.name;
  }
  if (parsed.kind === 'remote') {
    const slash = parsed.name.indexOf('/');
    return slash === -1 ? parsed.name : parsed.name.slice(slash + 1);
  }
  return parsed.name;
}

/**
 * 以 topo-order（新→旧）为输入分配泳道。
 *
 * lanes 里每一项表示「这条泳道正等着某个提交出现」。
 * 规则与 gitk / VS Code 一致：当前提交占用正等着它的那条泳道（没有就新开一条），
 * 第一父提交继承当前泳道，其余父提交各自占用空闲泳道；提交画完后，
 * 不再需要等待的泳道立即清空，避免出现穿屏的假竖线。
 *
 * 颜色与泳道解耦：颜色绑定分支身份，从各分支尖端沿第一父链回溯着色，
 * 公共祖先归先落到它的那条链（HEAD 链优先）。
 */
export function buildCommitGraph(commits: GitCommit[]): CommitGraph {
  // 每一行在列表里的位置：决定哪个父提交「更先出现」，由它继承当前泳道。
  const rowOf = new Map<string, number>();
  commits.forEach((commit, index) => {
    if (!rowOf.has(commit.hash)) rowOf.set(commit.hash, index);
  });

  const lanes: Array<string | null> = [];
  const nodes: GraphNode[] = [];
  const byHash = new Map<string, GraphNode>();
  let laneCount = 1;

  commits.forEach((commit, row) => {
    let lane = lanes.indexOf(commit.hash);
    if (lane === -1) {
      // 新的分支尖端：占用最靠左的空泳道，没有就追加
      lane = lanes.findIndex((item) => item === null);
      if (lane === -1) lane = lanes.length;
      lanes[lane] = commit.hash;
    }

    // 同一提交被多条线期待时只保留最左一条，其余并线
    for (let index = 0; index < lanes.length; index += 1) {
      if (index !== lane && lanes[index] === commit.hash) lanes[index] = null;
    }

    const node: GraphNode = {
      commit,
      row,
      lane,
      color: NEUTRAL,
      parentColors: [],
    };
    nodes.push(node);
    byHash.set(commit.hash, node);
    laneCount = Math.max(laneCount, lane + 1);

    // 谁继承当前泳道：取「在列表里更先出现」的那个父提交。
    const ordered = [...commit.parents].sort(
      (a, b) => (rowOf.get(a) ?? Number.MAX_SAFE_INTEGER) - (rowOf.get(b) ?? Number.MAX_SAFE_INTEGER),
    );
    const [firstParent, ...otherParents] = ordered;

    lanes[lane] = firstParent ?? null;
    for (const parent of otherParents) {
      if (lanes.includes(parent)) continue;
      let free = lanes.findIndex((item) => item === null);
      if (free === -1) free = lanes.length;
      lanes[free] = parent;
      laneCount = Math.max(laneCount, free + 1);
    }
  });

  // —— 按分支回溯上色 ——

  // 每个分支键对应的尖端提交（列表里最靠前、即最新的那个）。
  const tipByKey = new Map<string, string>();
  let headKey: string | null = null;
  for (const commit of commits) {
    for (const ref of commit.refs) {
      const key = refBranchKey(ref);
      if (key === null) continue;
      if (ref.startsWith('HEAD')) headKey = key;
      if (!tipByKey.has(key)) tipByKey.set(key, commit.hash);
    }
  }

  // 分支名确定性映射到色板槽位：同一分支永远同色，翻页/加载更多不串色。
  const colorByKey = new Map<string, string>();
  if (headKey !== null) colorByKey.set(headKey, HEAD_COLOR);
  const restKeys = [...tipByKey.keys()].filter((key) => key !== headKey).sort();
  restKeys.forEach((key) => {
    const slot = 1 + (hashString(key) % (PALETTE_SIZE - 1));
    colorByKey.set(key, PALETTE[slot]);
  });

  const colorByHash = new Map<string, string>();
  const paintChain = (tip: string, color: string) => {
    let current = tip;
    const visited = new Set<string>();
    while (current && !visited.has(current)) {
      visited.add(current);
      if (colorByHash.has(current)) break; // 先到链优先，公共祖先不被后到分支覆盖
      colorByHash.set(current, color);
      const node = byHash.get(current);
      current = node?.commit.parents[0] ?? '';
    }
  };

  if (headKey !== null && tipByKey.has(headKey)) {
    paintChain(tipByKey.get(headKey)!, HEAD_COLOR);
  }
  for (const key of restKeys) {
    paintChain(tipByKey.get(key)!, colorByKey.get(key)!);
  }

  for (const node of nodes) {
    node.color = colorByHash.get(node.commit.hash) ?? NEUTRAL;
    node.parentColors = node.commit.parents.map((parent) => colorByHash.get(parent) ?? NEUTRAL);
  }

  const edges: GraphEdge[] = [];
  for (const node of nodes) {
    for (const parent of node.commit.parents) {
      const target = byHash.get(parent);
      if (target) {
        edges.push({ from: node, to: target, color: node.color });
      }
    }
  }

  return { nodes, byHash, edges, laneCount };
}

export function shortSha(hash: string): string {
  return hash.slice(0, 7);
}

export function parseRef(ref: string): { kind: 'head' | 'local' | 'remote' | 'tag' | 'other'; name: string } {
  const value = ref.trim();
  if (value.startsWith('HEAD -> ')) {
    return { kind: 'head', name: value.slice('HEAD -> '.length) };
  }
  if (value === 'HEAD') return { kind: 'head', name: 'HEAD' };
  if (value.startsWith('tag: ')) {
    return { kind: 'tag', name: value.slice('tag: '.length) };
  }
  if (value.startsWith('origin/') || value.startsWith('upstream/')) {
    return { kind: 'remote', name: value };
  }
  return { kind: 'local', name: value };
}
