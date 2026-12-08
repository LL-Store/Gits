import { useEffect, useState } from 'react';
import { Icon } from '@/components/Icon';
import { BranchPopover } from '@/components/Sidebar';
import { gitTags } from '@/lib/api';
import { formatBranch } from '@/lib/branch-label';
import { useRepoStore } from '@/stores/repo';
import { useUiStore } from '@/stores/ui';
import type { BranchEntry, TagEntry } from '@/types';

function SideHead({ title, extra, onRefresh }: { title: string; extra?: React.ReactNode; onRefresh?: () => void }) {
  return (
    <div className="side-head">
      <span>{title}</span>
      {extra}
      <span className="grow" />
      {onRefresh && (
        <button className="icon-btn side-icon-btn" title="刷新" onClick={onRefresh}>
          <Icon name="refresh" size={13} />
        </button>
      )}
    </div>
  );
}

export function BranchSidebar() {
  const workspace = useRepoStore((state) => state.workspace);
  const switchBranch = useRepoStore((state) => state.switchBranch);
  const refresh = useRepoStore((state) => state.refresh);
  const setBranchPanelOpen = useUiStore((state) => state.setBranchPanelOpen);
  const branchPanelOpen = useUiStore((state) => state.branchPanelOpen);
  const showToast = useUiStore((state) => state.showToast);
  const [filter, setFilter] = useState<'all' | 'local' | 'remote'>('all');

  const branches = (workspace?.branches ?? [])
    .filter((branch) => filter === 'all' || branch.kind === filter)
    .sort((a, b) => Number(b.current) - Number(a.current) || a.name.localeCompare(b.name));
  const localCount = (workspace?.branches ?? []).filter((branch) => branch.kind === 'local').length;
  const remoteCount = (workspace?.branches ?? []).filter((branch) => branch.kind === 'remote').length;

  const select = (branch: BranchEntry) => {
    if (branch.kind === 'remote') {
      showToast('远程分支只读；到分支管理里检出为本地分支', 'info');
      return;
    }
    if (!branch.current) void switchBranch(branch.name);
  };

  return (
    <aside className="side module-side">
      <SideHead title="分支" extra={<span className="side-count">{localCount + remoteCount}</span>} onRefresh={() => void refresh()} />
      <div className="side-seg">
        {(['all', 'local', 'remote'] as const).map((item) => (
          <button key={item} className={filter === item ? 'on' : ''} onClick={() => setFilter(item)}>
            {item === 'all' ? '全部' : item === 'local' ? '本地' : '远程'}
          </button>
        ))}
      </div>
      <div className="side-scroll module-list">
        {branches.map((branch) => (
          <button
            key={branch.fullName}
            className={`mod-row ${branch.current ? 'current' : ''}`}
            title={branch.upstream || branch.fullName}
            onClick={() => select(branch)}
          >
            <span className="mod-ico"><Icon name={branch.kind === 'remote' ? 'cloud' : 'branch'} size={14} /></span>
            <span className="mod-main">
              <span className="mod-name">{branch.name}</span>
              <span className="mod-sub">{branch.upstream || (branch.kind === 'remote' ? '远程分支' : '无上游')}</span>
            </span>
            {branch.current && <span className="mini-pill">当前</span>}
          </button>
        ))}
        {!branches.length && <div className="empty-side"><Icon name="branch" size={22} /><p>没有匹配的分支</p></div>}
      </div>
      <div className="side-foot">
        <button className="side-foot-btn" onClick={() => setBranchPanelOpen(true)}>
          <Icon name="branchMini" size={15} strokeWidth={2} />快速切换
        </button>
      </div>
      {branchPanelOpen && <BranchPopover />}
    </aside>
  );
}

export function HistorySidebar() {
  const workspace = useRepoStore((state) => state.workspace);
  const refresh = useRepoStore((state) => state.refresh);
  const scope = useUiStore((state) => state.historyScope);
  const setScope = useUiStore((state) => state.setHistoryScope);
  const setBranchPanelOpen = useUiStore((state) => state.setBranchPanelOpen);
  const branchPanelOpen = useUiStore((state) => state.branchPanelOpen);

  return (
    <aside className="side module-side">
      <SideHead title="提交图" onRefresh={() => void refresh()} />
      <div className="side-scroll module-list">
        <div className="side-kicker">当前分支</div>
        <div className="mod-row static current">
          <span className="mod-ico"><Icon name="branchMini" size={15} strokeWidth={2} /></span>
          <span className="mod-main">
            <span className="mod-name">{formatBranch(workspace?.branch)}</span>
            <span className="mod-sub">{!workspace?.hasUpstream && !workspace?.compareRef ? '未配置上游' : ''}{workspace?.ahead ? `领先 ${workspace.ahead}` : ''}{workspace?.behind ? ` 落后 ${workspace.behind}` : ''}{workspace?.ahead === 0 && workspace?.behind === 0 && (workspace?.hasUpstream || workspace?.compareRef) ? '与远程一致' : ''}</span>
          </span>
        </div>
        <div className="side-kicker">范围</div>
        <button className={`mod-row ${scope === 'all' ? 'selected' : ''}`} onClick={() => setScope('all')}>
          <span className="mod-ico"><Icon name="history" size={14} /></span>
          <span className="mod-main"><span className="mod-name">全部分支</span><span className="mod-sub">所有本地 / 远程引用</span></span>
        </button>
        <button className={`mod-row ${scope === 'current' ? 'selected' : ''}`} onClick={() => setScope('current')}>
          <span className="mod-ico"><Icon name="branch" size={14} /></span>
          <span className="mod-main"><span className="mod-name">当前分支</span><span className="mod-sub">只看 {formatBranch(workspace?.branch)}</span></span>
        </button>
        <div className="side-note">“当前分支”只画 {formatBranch(workspace?.branch)}；需要看并行开发线时切回“全部分支”。</div>
      </div>
      <div className="side-foot">
        <button className="side-foot-btn" onClick={() => setBranchPanelOpen(true)}>
          <Icon name="branchMini" size={15} strokeWidth={2} />快速切换
        </button>
      </div>
      {branchPanelOpen && <BranchPopover />}
    </aside>
  );
}

export function TagSidebar() {
  const workspace = useRepoStore((state) => state.workspace);
  const showToast = useUiStore((state) => state.showToast);
  const setView = useUiStore((state) => state.setView);
  const tagsVersion = useUiStore((state) => state.tagsVersion);
  const [tags, setTags] = useState<TagEntry[]>([]);
  const [loading, setLoading] = useState(false);

  const load = async () => {
    if (!workspace) {
      setTags([]);
      return;
    }
    setLoading(true);
    try {
      setTags(await gitTags(workspace.root));
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      showToast(`读取标签失败：${message}`, 'fail');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [workspace?.root, tagsVersion]);

  return (
    <aside className="side module-side">
      <SideHead title="标签" extra={<span className="side-count">{tags.length}</span>} onRefresh={() => void load()} />
      <div className="side-scroll module-list">
        {tags.map((tag) => (
          <button key={tag.name} className="mod-row" title={`${tag.sha} ${tag.subject}`} onClick={() => setView('tag')}>
            <span className="mod-ico"><Icon name="tag" size={14} /></span>
            <span className="mod-main">
              <span className="mod-name">{tag.name}</span>
              <span className="mod-sub">{tag.date} · {tag.sha.slice(0, 7)}</span>
            </span>
          </button>
        ))}
        {!tags.length && (
          <div className="empty-side">
            <Icon name="tag" size={24} />
            <b>{loading ? '正在读取…' : '还没有标签'}</b>
            <p>在版本图的提交节点右键打标签。</p>
          </div>
        )}
      </div>
      <div className="side-foot">
        <button className="side-foot-btn" onClick={() => setView('tag')}>
          <Icon name="tag" size={13} />打开标签列表
        </button>
      </div>
    </aside>
  );
}

export function RemoteSidebar() {
  const workspace = useRepoStore((state) => state.workspace);
  const refresh = useRepoStore((state) => state.refresh);
  const remotes = workspace?.remotes ?? [];

  return (
    <aside className="side module-side">
      <SideHead title="远程" extra={<span className="side-count">{remotes.length}</span>} onRefresh={() => void refresh()} />
      <div className="side-scroll module-list">
        {remotes.map((remote) => (
          <button
            key={remote.name}
            className="mod-row"
            title={remote.fetchUrl}
            onClick={() => document.getElementById(`remote-${remote.name}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
          >
            <span className="mod-ico"><Icon name="cloud" size={14} /></span>
            <span className="mod-main">
              <span className="mod-name">{remote.name}</span>
              <span className="mod-sub">{remote.fetchUrl}</span>
            </span>
          </button>
        ))}
        {!remotes.length && <div className="empty-side"><Icon name="cloud" size={24} /><p>还没有 remote</p></div>}
      </div>
      <div className="side-foot">
        <span className="side-foot-note">在远程视图执行抓取 / 拉取 / 推送</span>
      </div>
    </aside>
  );
}
