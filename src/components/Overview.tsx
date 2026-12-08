import { Icon } from '@/components/Icon';
import { formatBranch } from '@/lib/branch-label';
import { useRepoStore } from '@/stores/repo';

function Stat({ label, value, tone }: { label: string; value: string | number; tone?: string }) {
  return (
    <div className="stat">
      <span className="stat-label">{label}</span>
      <span className={`stat-value ${tone || ''}`}>{value}</span>
    </div>
  );
}

export function Overview() {
  const workspace = useRepoStore((state) => state.workspace);
  const refresh = useRepoStore((state) => state.refresh);
  const selectChange = useRepoStore((state) => state.selectChange);

  if (!workspace) return null;

  const changed = workspace.entries.filter((entry) => !entry.ignored);
  const staged = changed.filter((entry) => entry.staged).length;
  const unstaged = changed.filter((entry) => entry.unstaged && !entry.untracked).length;
  const untracked = changed.filter((entry) => entry.untracked).length;
  const conflicts = changed.filter((entry) => entry.conflict).length;

  return (
    <div className="pane overview-pane">
      <div className="pane-head">
        <span className="pane-kicker">{workspace.isRepo ? '仓库' : '文件夹'}</span>
        <span className="pane-title">{workspace.name}</span>
        {workspace.isRepo ? (
          <span className="badge-branch"><Icon name="branchMini" size={14} strokeWidth={2} />{formatBranch(workspace.branch)}</span>
        ) : (
          <span className="badge-muted">非 Git 文件夹</span>
        )}
        <span className="grow" />
        <button className="btn btn-sm" onClick={() => void refresh()}>
          <Icon name="refresh" size={13} />
          刷新
        </button>
      </div>

      <div className="overview-body">
        <div className="hero-card">
          <div>
            <span className="eyebrow">工作区状态</span>
            <h2>{changed.length ? `有 ${changed.length} 项待处理` : '工作区干净'}</h2>
            <p>
              {workspace.isRepo
                ? changed.length
                  ? '点击左侧「更改」查看差异；在更改面板暂存、撤销，并填写提交说明完成提交。'
                  : '当前分支没有未提交的改动。'
                : '普通文件夹可以浏览和编辑文件；Git 相关入口会保持置灰。'}
            </p>
          </div>
          <div className="hero-mark"><Icon name={workspace.isRepo ? 'git' : 'folder'} size={46} /></div>
        </div>

        <div className="stats-row">
          <Stat label="已暂存" value={staged} tone={staged ? 'add' : ''} />
          <Stat label="未暂存" value={unstaged} tone={unstaged ? 'mod' : ''} />
          <Stat label="未跟踪" value={untracked} tone={untracked ? 'add' : ''} />
          <Stat label="冲突" value={conflicts} tone={conflicts ? 'del' : ''} />
          <Stat
            label="领先 / 落后"
            value={
              workspace.hasUpstream || workspace.compareRef
                ? `${workspace.ahead} / ${workspace.behind}`
                : '— / —'
            }
          />
        </div>

        <div className="overview-grid">
          <div className="card-list">
            <div className="card-head">
              <span>更改预览</span>
              <span className="pill">{changed.length}</span>
            </div>
            {changed.length === 0 && <div className="empty-inline">没有变更</div>}
            {changed.slice(0, 8).map((entry) => (
              <button key={entry.path} className="overview-change" onClick={() => void selectChange(entry)}>
                <span className={`st ${entry.status === 'D' ? 'st-del' : entry.status === 'A' || entry.status === 'U' ? 'st-add' : 'st-mod'}`}>
                  {entry.status}
                </span>
                <span className="change-path" title={entry.path}>{entry.path}</span>
                <Icon name="chev" size={14} />
              </button>
            ))}
            {changed.length > 8 && <div className="more-note">还有 {changed.length - 8} 项，在左侧查看</div>}
          </div>

          </div>
        </div>
      </div>
  );
}
