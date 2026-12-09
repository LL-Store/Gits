import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Canvas } from 'vislite';
import { Icon } from '@/components/Icon';
import { formatBranch } from '@/lib/branch-label';
import { gitCommitDetail, gitLog } from '@/lib/api';
import { buildCommitGraph, parseRef, refBranchKey, shortSha } from '@/lib/graph';
import { useRepoStore } from '@/stores/repo';
import { useSettingsStore } from '@/stores/settings';
import { useUiStore } from '@/stores/ui';
import type { GitCommit, GitCommitDetail } from '@/types';

const ROW_HEIGHT = 46;
const BASE_TOP_PAD = 40;
const BOTTOM_PAD = 30;
const LANE_WIDTH = 30;
const GRAPH_LEFT = 26;
const TEXT_X = 232;
const NODE_RADIUS = 6.5;
const PAGE_SIZE = 200;
const FONT_SANS = '-apple-system, BlinkMacSystemFont, "PingFang SC", "Segoe UI", sans-serif';

type Painter = InstanceType<typeof Canvas>;

export function formatRelative(timestamp: number): string {
  const seconds = Math.max(0, Date.now() / 1000 - timestamp);
  if (seconds < 60) return '刚刚';
  if (seconds < 3600) return `${Math.floor(seconds / 60)} 分钟前`;
  if (seconds < 86400) return `${Math.floor(seconds / 3600)} 小时前`;
  if (seconds < 86400 * 30) return `${Math.floor(seconds / 86400)} 天前`;
  return new Date(timestamp * 1000).toLocaleDateString('zh-CN');
}

function refLabel(ref: string): string {
  const parsed = parseRef(ref);
  if (parsed.kind === 'head') return parsed.name;
  if (parsed.kind === 'tag') return `tag: ${parsed.name}`;
  return parsed.name;
}

function fitText(painter: Painter, text: string, maxWidth: number): string {
  if (!text) return '';
  if (painter.textWidth(text) <= maxWidth) return text;
  let left = 0;
  let right = text.length;
  while (left < right) {
    const middle = Math.floor((left + right) / 2);
    if (painter.textWidth(`${text.slice(0, middle)}…`) <= maxWidth) {
      left = middle + 1;
    } else {
      right = middle;
    }
  }
  return `${text.slice(0, Math.max(1, left - 1))}…`;
}

function cssVar(name: string, fallback: string): string {
  const value = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return value || fallback;
}

export function HistoryGraph({
  commits,
  selectedHash,
  onSelect,
  hasMore,
  loadingMore,
  onLoadMore,
  resetKey,
  onContextMenu,
}: {
  commits: GitCommit[];
  selectedHash: string | null;
  onSelect: (commit: GitCommit) => void;
  hasMore: boolean;
  loadingMore: boolean;
  onLoadMore: () => void;
  resetKey: string;
  onContextMenu?: (commit: GitCommit, event: MouseEvent) => void;
}) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const legendRef = useRef<HTMLDivElement | null>(null);
  const painterRef = useRef<Painter | null>(null);
  const graph = useMemo(() => buildCommitGraph(commits), [commits]);
  const [legendHeight, setLegendHeight] = useState(18);
  // 图例已经移到滚动区外面（静态头部），所以首行不再被图例压住，固定留出上边距。
  const topPad = BASE_TOP_PAD;
  const topPadRef = useRef(topPad);
  topPadRef.current = topPad;
  const selectedRef = useRef(selectedHash);
  const hoverRef = useRef<string | null>(null);
  const drawRef = useRef<() => void>(() => undefined);
  const onSelectRef = useRef(onSelect);
  const onLoadMoreRef = useRef(onLoadMore);
  const onContextRef = useRef(onContextMenu);
  const hasMoreRef = useRef(hasMore);
  const loadingMoreRef = useRef(loadingMore);
  const theme = useSettingsStore((state) => state.theme);
  const totalHeight = topPad + BOTTOM_PAD + commits.length * ROW_HEIGHT;

  selectedRef.current = selectedHash;
  onSelectRef.current = onSelect;
  onLoadMoreRef.current = onLoadMore;
  onContextRef.current = onContextMenu;
  hasMoreRef.current = hasMore;
  loadingMoreRef.current = loadingMore;

  useEffect(() => {
    const host = hostRef.current;
    const scroll = scrollRef.current;
    if (!host || !scroll) return;
    let disposed = false;

    const pointOf = (event: MouseEvent) => {
      const rect = host.getBoundingClientRect();
      return { x: event.clientX - rect.left, y: event.clientY - rect.top };
    };

    const draw = () => {
      if (disposed) return;
      const viewHeight = Math.max(120, scroll.clientHeight);
      const width = Math.max(220, scroll.clientWidth);
      host.style.width = `${width}px`;
      host.style.height = `${viewHeight}px`;

      if (!painterRef.current) {
        painterRef.current = new Canvas(host, undefined, width, viewHeight);
      }

      const painter = painterRef.current;
      const info = painter.getInfo();
      if (info.width !== width || info.height !== viewHeight) {
        painter.destroy();
        painterRef.current = null;
        drawRef.current = draw;
        draw();
        return;
      }

      painter.clearRect(0, 0, width, viewHeight).clearRegion();
      const surface = cssVar('--bg-main', '#ffffff');
      const text = cssVar('--text', '#24292f');
      const text2 = cssVar('--text-2', '#5c6675');
      const text3 = cssVar('--text-3', '#8a94a3');
      const selectedBg = cssVar('--bg-sel', '#e6effc');
      const hoverBg = cssVar('--bg-hover', '#eef1f6');
      const accent = cssVar('--accent', '#2563eb');
      const scrollTop = scroll.scrollTop;
      const laneCount = graph.nodes.reduce((max, node) => Math.max(max, node.lane + 1), 1);
      const laneEnd = GRAPH_LEFT + laneCount * LANE_WIDTH + 12;
      // 文字起点跟着泳道实际宽度走：泳道少时不留大片空白，泳道多时再往右让
      const textX = Math.min(Math.max(laneEnd, Math.min(TEXT_X, 150)), Math.max(150, width - 110));
      const start = Math.max(0, Math.floor((scrollTop - topPad) / ROW_HEIGHT) - 2);
      const end = Math.min(
        commits.length,
        Math.ceil((scrollTop + viewHeight - topPad) / ROW_HEIGHT) + 3,
      );

      // 先画父子连线，节点和文字覆盖在线上，hover 不遮挡泳道。
      painter.config({ lineWidth: 1.5, lineCap: 'round' });
      for (const edge of graph.edges) {
        const x1 = GRAPH_LEFT + edge.from.lane * LANE_WIDTH;
        const y1 = topPad + edge.from.row * ROW_HEIGHT - scrollTop;
        const x2 = GRAPH_LEFT + edge.to.lane * LANE_WIDTH;
        const y2 = topPad + edge.to.row * ROW_HEIGHT - scrollTop;
        if (Math.max(y1, y2) < -ROW_HEIGHT || Math.min(y1, y2) > viewHeight + ROW_HEIGHT) continue;
        painter.config({ strokeStyle: edge.color }).beginPath().moveTo(x1, y1 + NODE_RADIUS);
        if (edge.from.lane === edge.to.lane) {
          painter.lineTo(x2, y2 - NODE_RADIUS);
        } else {
          // 换泳道：竖直先走半行，一行的范围内横移到新泳道，再顺着新泳道竖着往下等目标提交，
          // 这样分支是「拐弯」而不是一条横跨好几行的长斜线。
          const curveTop = y1 + ROW_HEIGHT * 0.5;
          const curveBottom = Math.min(y1 + ROW_HEIGHT, y2 - NODE_RADIUS);
          const control = (curveTop + curveBottom) / 2;
          painter.lineTo(x1, curveTop);
          painter.bezierCurveTo(x1, control, x2, control, x2, curveBottom);
          if (y2 - NODE_RADIUS > curveBottom) painter.lineTo(x2, y2 - NODE_RADIUS);
        }
        painter.stroke();
      }

      for (const node of graph.nodes.slice(start, end)) {
        const x = GRAPH_LEFT + node.lane * LANE_WIDTH;
        const y = topPad + node.row * ROW_HEIGHT - scrollTop;
        const isHead = node.commit.refs.some((ref) => ref.startsWith('HEAD ->') || ref === 'HEAD');
        const isMerge = node.commit.parents.length > 1;
        const isSelected = node.commit.hash === selectedRef.current;
        const isHovered = node.commit.hash === hoverRef.current;

        if (isSelected || isHovered) {
          painter.config({
            fillStyle: isSelected ? selectedBg : hoverBg,
          }).fillRect(textX - 10, y - ROW_HEIGHT / 2 + 1, width - textX, ROW_HEIGHT - 2);
          if (isSelected) {
            painter.config({ fillStyle: accent }).fillRect(textX - 10, y - ROW_HEIGHT / 2 + 1, 2, ROW_HEIGHT - 2);
          }
        }

        painter.setRegion(`commit:${node.commit.hash}`);
        if (isSelected) {
          painter.config({ fillStyle: `${accent}18` }).fillCircle(x, y, NODE_RADIUS + 9);
          painter
            .config({ fillStyle: 'rgba(0,0,0,0)', strokeStyle: accent, lineWidth: 2.2 })
            .strokeCircle(x, y, NODE_RADIUS + 5);
        } else if (isHovered) {
          painter
            .config({ fillStyle: `${node.color}16`, strokeStyle: node.color, lineWidth: 1.6 })
            .strokeCircle(x, y, NODE_RADIUS + 4);
        }
        if (isMerge) {
          painter.config({ fillStyle: `${node.color}33` }).fillCircle(x, y, NODE_RADIUS + 5);
        }
        if (isHead) {
          painter
            .config({ fillStyle: surface, strokeStyle: node.color, lineWidth: 2.5 })
            .fullCircle(x, y, NODE_RADIUS);
        } else {
          painter
            .config({ fillStyle: node.color, strokeStyle: node.color, lineWidth: 1.5 })
            .fullCircle(x, y, NODE_RADIUS);
        }
        if (isMerge && !isHead) {
          const sideColor = node.parentColors[1];
          if (sideColor && sideColor !== node.color) {
            painter
              .config({ fillStyle: 'rgba(0,0,0,0)', strokeStyle: sideColor, lineWidth: 1.2 })
              .strokeCircle(x, y, NODE_RADIUS + 3.5);
          }
        }
        painter.setRegion('');

        // 第一行：分支/标签胶囊在前，提交说明紧随其后；第二行：短 sha · 作者 · 相对时间。
        let refX = textX;
        const refs = node.commit.refs.filter(Boolean).slice(0, 3);
        for (const ref of refs) {
          const parsed = parseRef(ref);
          if (parsed.kind === 'head' && parsed.name === 'HEAD') continue;
          const label = parsed.kind === 'tag' ? `tag ${parsed.name}` : parsed.name;
          const isRemote = parsed.kind === 'remote';
          const isTag = parsed.kind === 'tag';
          const fill = isRemote ? surface : isTag ? cssVar('--tag', '#a2701a') : node.color;
          const ink = isRemote ? text2 : surface;
          painter.config({ fontSize: 11, fontWeight: 600, fontFamily: FONT_SANS });
          const textWidth = painter.textWidth(label);
          const pillWidth = Math.min(150, textWidth + 14);
          // 至少给提交说明留 180px，胶囊放不下就不再画，避免说明被挤成一两个字。
          if (refX + pillWidth + 180 > width - 20) break;
          painter.config({ rectRadius: [3, 3, 3, 3], lineWidth: 1 });
          if (isRemote) {
            painter.config({ fillStyle: surface }).fillRect(refX, y - 18, pillWidth, 16);
            painter
              .config({ fillStyle: 'rgba(0,0,0,0)', strokeStyle: text3, lineWidth: 1 })
              .strokeRect(refX, y - 18, pillWidth, 16);
          } else {
            painter.config({ fillStyle: fill }).fillRect(refX, y - 18, pillWidth, 16);
          }
          painter.config({ fillStyle: ink, fontSize: 11, fontWeight: 600, fontFamily: FONT_SANS });
          // vislite 默认 textBaseline 为 middle，这里直接对齐到胶囊中心。
          painter.fillText(fitText(painter, label, pillWidth - 14), refX + 7, y - 10);
          refX += pillWidth + 6;
        }
        painter.config({ rectRadius: [] });

        const subjectX = refX > textX ? refX + 2 : textX;
        const subject = fitText(
          painter.config({
            fillStyle: text,
            fontSize: 13,
            fontWeight: 600,
            fontFamily: FONT_SANS,
          }),
          node.commit.subject || '(无提交信息)',
          Math.max(24, width - subjectX - 20),
        );
        painter.fillText(subject, subjectX, y - 10);

        const metaText = `${shortSha(node.commit.hash)} · ${node.commit.author} · ${formatRelative(node.commit.timestamp)}`;
        const meta = fitText(
          painter.config({
            fillStyle: text3,
            fontSize: 11.5,
            fontWeight: 400,
            fontFamily: FONT_SANS,
          }),
          metaText,
          Math.max(0, width - textX - 20),
        );
        painter.fillText(meta, textX, y + 12);

        // 透明区域铺满整行文字列，避免只能点中圆点。
        painter
          .config({ fillStyle: 'rgba(0,0,0,0)' })
          .setRegion(`commit:${node.commit.hash}`)
          .fillRect(textX - 8, y - ROW_HEIGHT / 2, width - textX + 4, ROW_HEIGHT);
        painter.setRegion('');
      }
    };

    drawRef.current = draw;
    draw();

    const maybeLoadMore = () => {
      if (!hasMoreRef.current || loadingMoreRef.current) return;
      if (scroll.scrollTop + scroll.clientHeight >= totalHeight - ROW_HEIGHT * 20) {
        onLoadMoreRef.current();
      }
    };
    const onScroll = () => {
      drawRef.current();
      maybeLoadMore();
    };
    // 大段滚轮或拖动滚动条时，最后一个 scroll 事件可能落在阈值之外；补充 wheel / scrollend 兜底。
    const onWheel = () => {
      requestAnimationFrame(maybeLoadMore);
    };
    const onScrollEnd = () => {
      drawRef.current();
      maybeLoadMore();
    };
    const onClick = (event: MouseEvent) => {
      const point = pointOf(event);
      const current = painterRef.current;
      if (!current) return;
      void current.getRegion(point.x, point.y).then((region) => {
        if (!region.startsWith('commit:')) return;
        const item = graph.byHash.get(region.slice(7));
        if (item) onSelectRef.current(item.commit);
      });
    };
    const onContext = (event: MouseEvent) => {
      if (!onContextRef.current) return;
      event.preventDefault();
      const point = pointOf(event);
      const current = painterRef.current;
      if (!current) return;
      void current.getRegion(point.x, point.y).then((region) => {
        if (!region.startsWith('commit:')) return;
        const item = graph.byHash.get(region.slice(7));
        if (item) onContextRef.current?.(item.commit, event);
      });
    };
    const onMove = (event: MouseEvent) => {
      const point = pointOf(event);
      const current = painterRef.current;
      if (!current) return;
      void current.getRegion(point.x, point.y).then((region) => {
        const next = region.startsWith('commit:') ? region.slice(7) : null;
        scroll.style.cursor = next ? 'pointer' : 'default';
        if (next === hoverRef.current) return;
        hoverRef.current = next;
        drawRef.current();
      });
    };
    const onLeave = () => {
      hoverRef.current = null;
      scroll.style.cursor = 'default';
      drawRef.current();
    };

    scroll.addEventListener('scroll', onScroll, { passive: true });
    scroll.addEventListener('wheel', onWheel, { passive: true });
    scroll.addEventListener('scrollend', onScrollEnd);
    scroll.addEventListener('click', onClick);
    scroll.addEventListener('mousemove', onMove);
    scroll.addEventListener('contextmenu', onContext);
    scroll.addEventListener('mouseleave', onLeave);
    const observer = new ResizeObserver(() => drawRef.current());
    observer.observe(scroll);

    return () => {
      disposed = true;
      observer.disconnect();
      scroll.removeEventListener('scroll', onScroll);
      scroll.removeEventListener('wheel', onWheel);
      scroll.removeEventListener('scrollend', onScrollEnd);
      scroll.removeEventListener('click', onClick);
      scroll.removeEventListener('mousemove', onMove);
      scroll.removeEventListener('contextmenu', onContext);
      scroll.removeEventListener('mouseleave', onLeave);
      painterRef.current?.destroy();
      painterRef.current = null;
    };
  }, [graph, commits.length, theme, totalHeight]);

  useEffect(() => {
    const scroll = scrollRef.current;
    if (!scroll) return;
    scroll.scrollTop = 0;
    drawRef.current();
  }, [resetKey]);

  useEffect(() => {
    drawRef.current();
  }, [selectedHash]);

  useEffect(() => {
    const scroll = scrollRef.current;
    if (!scroll || !selectedHash) return;
    const node = graph.byHash.get(selectedHash);
    if (!node) return;
    const y = topPadRef.current + node.row * ROW_HEIGHT;
    const top = scroll.scrollTop;
    const bottom = top + scroll.clientHeight;
    if (y < top + ROW_HEIGHT * 2 || y > bottom - ROW_HEIGHT * 2) {
      scroll.scrollTop = Math.max(0, y - scroll.clientHeight / 2);
      drawRef.current();
    }
  }, [selectedHash, topPad]);

  useEffect(() => {
    const mql = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = () => drawRef.current();
    mql.addEventListener('change', onChange);
    return () => mql.removeEventListener('change', onChange);
  }, []);

  const legend = useMemo(() => {
    const byKey = new Map<string, { name: string; color: string; remote: boolean }>();
    for (const node of graph.nodes) {
      for (const ref of node.commit.refs) {
        const parsed = parseRef(ref);
        if (parsed.kind === 'head' && parsed.name === 'HEAD') continue;
        if (parsed.kind === 'tag') {
          const key = `tag:${parsed.name}`;
          if (!byKey.has(key)) {
            byKey.set(key, { name: `tag ${parsed.name}`, color: cssVar('--tag', '#a2701a'), remote: false });
          }
          continue;
        }
        const key = refBranchKey(ref);
        if (key === null) continue;
        const remote = parsed.kind === 'remote';
        const existing = byKey.get(key);
        if (!existing) {
          byKey.set(key, { name: parsed.name, color: node.color, remote });
        } else {
          existing.remote = existing.remote || remote;
          // 同名本地分支名优先于远程展示名。
          if (!remote) existing.name = parsed.name;
        }
      }
    }
    return [...byKey.values()];
  }, [graph]);

  useLayoutEffect(() => {
    const el = legendRef.current;
    if (!el) {
      setLegendHeight(18);
      return;
    }
    const measure = () => setLegendHeight(Math.ceil(el.getBoundingClientRect().height));
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [legend]);

  return (
    <div className="history-graph-frame">
      {legend.length > 0 && (
        <div className="graph-legend" ref={legendRef}>
          {legend.map((item) => (
            <span className={`graph-legend-chip ${item.remote ? 'remote' : ''}`} title={item.name} key={item.name}>
              <i style={{ background: item.color }} />
              {item.name}
            </span>
          ))}
        </div>
      )}
      <div className="history-graph-wrap">
        <div className="history-graph-scroll" ref={scrollRef}>
          <div className="history-graph-spacer" style={{ height: totalHeight }} />
        </div>
        <div className="history-graph-host" ref={hostRef} />
      </div>
    </div>
  );
}

export function RefBadge({ value }: { value: string }) {
  const parsed = parseRef(value);
  return <span className={`ref-badge ref-${parsed.kind}`}>{parsed.name}</span>;
}

export function HistoryView() {
  const workspace = useRepoStore((state) => state.workspace);
  const pushCommand = useUiStore((state) => state.pushCommand);
  const showToast = useUiStore((state) => state.showToast);
  const scope = useUiStore((state) => state.historyScope);
  const setScope = useUiStore((state) => state.setHistoryScope);
  const [commits, setCommits] = useState<GitCommit[]>([]);
  const [detail, setDetail] = useState<GitCommitDetail | null>(null);
  const [selectedHash, setSelectedHash] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [detailLoading, setDetailLoading] = useState(false);
  const [query, setQuery] = useState('');
  const [reloadToken, setReloadToken] = useState(0);
  const [total, setTotal] = useState(0);
  const [loadingMore, setLoadingMore] = useState(false);
  const requestRef = useRef(0);
  const loadingMoreRef = useRef(false);
  const logTokenRef = useRef(0);

  const root = workspace?.root ?? '';

  useEffect(() => {
    if (!workspace?.isRepo || !root) {
      setCommits([]);
      setDetail(null);
      setSelectedHash(null);
      setLoading(false);
      return;
    }

    let cancelled = false;
    const token = logTokenRef.current + 1;
    logTokenRef.current = token;
    loadingMoreRef.current = false;
    setLoadingMore(false);
    setLoading(true);
    setDetail(null);
    setSelectedHash(null);
    setTotal(0);
    // 全部分支只用 refs 前缀遍历，避免 --all 把 refs/original 这类内部引用也画进来
    const scopeFlag = scope === 'all' ? '--branches --tags --remotes' : 'HEAD';

    void gitLog(root, scope, PAGE_SIZE, 0).then(async (result) => {
      if (cancelled || token !== logTokenRef.current) return;
      setCommits(result.commits);
      setTotal(result.total || result.commits.length);
      setLoading(false);
      pushCommand({
        command: `git log ${scopeFlag} --date-order --decorate=short --skip=0 --max-count=${PAGE_SIZE}`,
        note: scope === 'all' ? '读取所有分支的提交图首页' : '读取当前分支的提交图首页',
        status: result.error ? 'fail' : 'ok',
        detail: result.error,
      });
      if (result.error) {
        showToast(result.error, 'fail');
        return;
      }
      const first = result.commits.find((commit) => commit.refs.some((ref) => ref.startsWith('HEAD')) ) ?? result.commits[0];
      if (first) {
        setSelectedHash(first.hash);
        setDetailLoading(true);
        const detailResult = await gitCommitDetail(root, first.hash);
        if (!cancelled) {
          setDetail(detailResult);
          setDetailLoading(false);
        }
      }
    });

    return () => {
      cancelled = true;
    };
  }, [root, scope, reloadToken, workspace?.isRepo, pushCommand, showToast]);

  const selectCommit = async (commit: GitCommit) => {
    setSelectedHash(commit.hash);
    setDetailLoading(true);
    const id = requestRef.current + 1;
    requestRef.current = id;
    const result = await gitCommitDetail(root, commit.hash);
    if (id !== requestRef.current) return;
    setDetail(result);
    setDetailLoading(false);
   pushCommand({
      command: `git show -s --format=%B ${shortSha(commit.hash)}`,
      note: `查看提交 ${shortSha(commit.hash)} 的详情`,
      status: result.error ? 'fail' : 'ok',
      detail: result.error,
    });
  };

  const loadMore = () => {
    if (loadingMoreRef.current || loading || !workspace?.isRepo || !root) return;
    if (commits.length >= total) return;
    const token = logTokenRef.current;
    const skip = commits.length;
    loadingMoreRef.current = true;
    setLoadingMore(true);
    void gitLog(root, scope, PAGE_SIZE, skip).then((result) => {
      if (token !== logTokenRef.current) return;
      if (result.error) {
        showToast(result.error, 'fail');
        return;
      }
      setCommits((prev) => {
        const seen = new Set(prev.map((commit) => commit.hash));
        const next = [...prev];
        for (const commit of result.commits) {
          if (!seen.has(commit.hash)) next.push(commit);
        }
        return next;
      });
      setTotal(result.total || Math.max(total, commits.length + result.commits.length));
      pushCommand({
        command: `git log ${scope === 'all' ? '--branches --tags --remotes' : 'HEAD'} --date-order --decorate=short --skip=${skip} --max-count=${PAGE_SIZE}`,
        note: `加载更多提交（已加载 ${Math.min(total, commits.length + result.commits.length)} / ${result.total || total}）`,
        status: 'ok',
      });
    }).finally(() => {
      if (token !== logTokenRef.current) return;
      loadingMoreRef.current = false;
      setLoadingMore(false);
    });
  };

  const filtered = useMemo(() => {
    const keyword = query.trim().toLowerCase();
    if (!keyword) return commits;
    return commits.filter((commit) => {
      const haystack = `${commit.subject} ${commit.author} ${commit.email} ${commit.hash} ${commit.refs.join(' ')}`.toLowerCase();
      return haystack.includes(keyword);
    });
  }, [commits, query]);

  if (!workspace) {
    return (
      <div className="pane placeholder-pane">
        <div className="empty-main">
          <Icon name="history" size={34} />
          <b>先打开一个文件夹</b>
          <p>提交图需要读取当前工作区的 Git 仓库。</p>
        </div>
      </div>
    );
  }

  if (!workspace.isRepo) {
    return (
      <div className="pane placeholder-pane">
        <div className="empty-main">
          <Icon name="history" size={34} />
          <b>当前文件夹不是 Git 仓库</b>
          <p>{workspace.root}</p>
        </div>
      </div>
    );
  }

  const selected = selectedHash ? commits.find((commit) => commit.hash === selectedHash) ?? null : null;

  return (
    <div className="pane history-pane">
      <div className="pane-head history-head">
        <span className="pane-kicker">历史</span>
        <span className="pane-title">提交图</span>
        <span className="badge-muted">{filtered.length} 个提交</span>
        <span className="grow" />
        <div className="history-filter" role="group" aria-label="提交范围">
          <button className={scope === 'all' ? 'active' : ''} onClick={() => setScope('all')}>全部分支</button>
          <button className={scope === 'current' ? 'active' : ''} onClick={() => setScope('current')}>当前分支</button>
        </div>
        <label className="history-search">
          <Icon name="search" size={13} />
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="搜索提交、作者或 SHA"
            aria-label="搜索提交"
          />
        </label>
        <button className="btn btn-sm" onClick={() => setReloadToken((value) => value + 1)} title="重新读取当前提交图">
          <Icon name="refresh" size={13} />刷新
        </button>
      </div>

      <div className="history-body">
        <section className="history-graph-pane" aria-label="提交 DAG">
          <div className="history-graph-top">
            <div>
              <span className="history-graph-eyebrow">DAG</span>
              <b>{workspace.name}</b>
              <span className="history-graph-branch">
                <span className="status-branch-dot" />{formatBranch(workspace.branch)}
              </span>
            </div>
            <span className="history-graph-note">
              {commits.length < total ? `已加载 ${commits.length} / ${total}` : '点击节点查看详情；颜色按分支分配'}
              {commits.length < total && (
                <button className="link-btn graph-more" disabled={loadingMore} onClick={loadMore}>
                  {loadingMore ? '加载中…' : '加载更多'}
                </button>
              )}
            </span>
          </div>
          {loading ? (
            <div className="history-graph-empty"><span className="spinner" />正在读取提交…</div>
          ) : filtered.length === 0 ? (
            <div className="history-graph-empty">
              {commits.length === 0 ? '还没有提交，先在终端或提交页创建第一个提交。' : '没有匹配的提交。'}
            </div>
          ) : (
            <HistoryGraph
              commits={filtered}
              selectedHash={selectedHash}
              onSelect={(commit) => void selectCommit(commit)}
              hasMore={commits.length < total}
              loadingMore={loadingMore}
              onLoadMore={loadMore}
              resetKey={`${scope}:${query}`}
            />
          )}
        </section>

        <aside className="history-detail">
          <div className="history-detail-head">
            <span className="pane-kicker">提交详情</span>
            <span className="grow" />
            {selected && (
              <button
                className="link-btn"
                onClick={() => {
                  void navigator.clipboard?.writeText(selected.hash);
                  showToast('已复制完整 SHA', 'ok');
                }}
              >
                复制 SHA
              </button>
            )}
          </div>

          {!selected ? (
            <div className="history-detail-empty">
              <Icon name="commit" size={26} />
              <p>点击左侧节点查看提交信息、父提交与变更文件。</p>
            </div>
          ) : (
            <div className="history-detail-body">
              <h2>{selected.subject || '(无提交信息)'}</h2>
              <div className="history-refs">
                {selected.refs.map((ref) => <RefBadge value={ref} key={ref} />)}
              </div>
              <div className="history-meta">
                <span className="history-sha">{shortSha(selected.hash)}</span>
                <span>{selected.author}</span>
                <span>{formatRelative(selected.timestamp)}</span>
              </div>
              <div className="history-parents">
                <Icon name="git" size={13} />
                <span>父提交</span>
                {selected.parents.length === 0 ? (
                  <em>根提交</em>
                ) : (
                  selected.parents.map((parent) => (
                    <button
                      key={parent}
                      className="history-parent"
                      onClick={() => {
                        const target = commits.find((commit) => commit.hash === parent);
                        if (target) void selectCommit(target);
                      }}
                    >
                      {shortSha(parent)}
                    </button>
                  ))
                )}
              </div>

              {detailLoading ? (
                <div className="history-detail-loading"><span className="spinner" />读取详情…</div>
              ) : detail?.error ? (
                <div className="history-detail-error">{detail.error}</div>
              ) : (
                <>
                  <pre className="history-message">{detail?.body || '(无提交正文)'}</pre>
                  <div className="history-file-head">
                    <span>变更文件</span>
                    <span className="badge-muted">{detail?.files.length ?? 0}</span>
                  </div>
                  <div className="history-files">
                    {(detail?.files ?? []).map((file) => (
                      <div className="history-file" key={file.path}>
                        <Icon name="file" size={13} />
                        <span className="history-file-path">{file.path}</span>
                        {file.binary ? (
                          <span className="history-file-binary">binary</span>
                        ) : (
                          <>
                            <span className="history-file-add">+{file.additions}</span>
                            <span className="history-file-del">-{file.deletions}</span>
                          </>
                        )}
                      </div>
                    ))}
                    {(detail?.files ?? []).length === 0 && (
                      <div className="history-file-empty">这个提交没有文件变更。</div>
                    )}
                  </div>
                </>
              )}
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}
