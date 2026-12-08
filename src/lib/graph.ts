import type { GitCommit } from '@/types';

export const LANE_COLORS = [
  '#4c7dff',
  '#8b5cf6',
  '#c08a3e',
  '#2fa98a',
  '#ef7d3c',
  '#d35d8d',
];

export interface GraphNode {
  commit: GitCommit;
  row: number;
  lane: number;
  color: string;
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

/**
 * 以 topo-order（新→旧）为输入分配泳道。
 *
 * lanes 里每一项表示「这条泳道正等着某个提交出现」。
 * 规则与 gitk / VS Code 一致：当前提交占用正等着它的那条泳道（没有就新开一条），
 * 第一父提交继承当前泳道，其余父提交各自占用空闲泳道；提交画完后，
 * 不再需要等待的泳道立即清空，避免出现穿屏的假竖线。
 */
export function buildCommitGraph(commits: GitCommit[]): CommitGraph {
  // 每一行在列表里的位置：决定哪个父提交「更先出现」，由它继承当前泳道。
  // 不这样做的话，合并提交的另一个父分支会霸占 0 号泳道，导致 master 主链被挤到右侧、
  // 0 号泳道成了一条没有节点的空线（看起来就像线断了）。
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
      color: LANE_COLORS[lane % LANE_COLORS.length],
    };
    nodes.push(node);
    byHash.set(commit.hash, node);
    laneCount = Math.max(laneCount, lane + 1);

    // 谁继承当前泳道：取「在列表里更先出现」的那个父提交。
    // 这与 Gitee / gitk 的观感一致：主链的提交紧跟着上一行出现，泳道不用横跨好几行
    // 去等一个提交；否则 0 号泳道会变成一条没有节点的空线（看起来就像「线断了」）。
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
