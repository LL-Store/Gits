import { Icon } from '@/components/Icon';
import { formatBranch } from '@/lib/branch-label';
import { PROJECT } from '@/lib/project';
import { useRepoStore } from '@/stores/repo';
import { useSyncStore } from '@/stores/sync';
import { useUiStore } from '@/stores/ui';

const VIEW_LABEL: Record<string, string> = {
  workspace: '工作区',
  graph: '版本图',
  history: '提交图',
  branch: '分支',
  tag: '标签',
  remote: '远程与同步',
  manual: '命令手册',
  settings: '设置',
};

export function StatusBar() {
  const workspace = useRepoStore((state) => state.workspace);
  const gitVersionText = useRepoStore((state) => state.gitVersionText);
  const status = useRepoStore((state) => state.status);
  const view = useUiStore((state) => state.view);
  const setView = useUiStore((state) => state.setView);
  const setBranchPanelOpen = useUiStore((state) => state.setBranchPanelOpen);
  const syncState = useRepoStore((state) => state.syncState);
  const hasCompare = !!workspace?.hasUpstream || !!workspace?.compareRef;
  const compareLabel = workspace?.hasUpstream ? syncState?.upstream : workspace?.compareRef;
  const syncBusy = useSyncStore((state) => state.busy);
  const pullRemote = useSyncStore((state) => state.pull);
  const pushRemote = useSyncStore((state) => state.push);
  const syncAll = useSyncStore((state) => state.sync);
  const fetchRemote = useSyncStore((state) => state.fetchRemote);

  const changed = workspace?.entries.filter((entry) => !entry.ignored).length ?? 0;
  const branchLabel = formatBranch(workspace?.branch);
  const hasRemote = (workspace?.remotes ?? []).length > 0;
  const isRepo = !!workspace?.isRepo;

  return (
    <footer className="statusbar">
      {!workspace ? (
        <span className="item"><Icon name="info" size={12} />{status === 'loading' ? '正在打开…' : '未打开工作区'}</span>
      ) : (
        <>
          {workspace.isRepo ? (
            <button
              className="item status-branch"
              title="切换分支"
              onClick={() => {
                setView('workspace');
                setBranchPanelOpen(true);
              }}
            >
              <Icon name="branch" size={12} />
              {branchLabel}
            </button>
          ) : (
            <span className="item">
              <Icon name="folder" size={12} />
              非 Git 文件夹
            </span>
          )}
          {isRepo && (
            <>
              <button
                className={`item status-action ${hasCompare && workspace.ahead > 0 ? 'on' : ''}`}
                title={
                  !hasCompare
                    ? '还没有抓取远程引用，点「抓取」即可看到服务器上的新提交'
                    : hasRemote
                      ? `推送到 ${compareLabel || '上游'}（领先 ${workspace.ahead} 个提交）`
                      : '未配置远程仓库'
                }
                disabled={!!syncBusy}
                onClick={() => void pushRemote()}
              >
                <Icon name="arrowUp" size={11} />{hasCompare ? workspace.ahead : '—'}
              </button>
              <button
                className={`item status-action ${hasCompare && workspace.behind > 0 ? 'on' : ''}`}
                title={
                  !hasCompare
                    ? '还没有抓取远程引用，点「抓取」即可看到服务器上的新提交'
                    : hasRemote
                      ? `从 ${compareLabel || '上游'} 拉取（落后 ${workspace.behind} 个提交）`
                      : '未配置远程仓库'
                }
                disabled={!!syncBusy}
                onClick={() => void pullRemote()}
              >
                <Icon name="arrowDown" size={11} />{hasCompare ? workspace.behind : '—'}
              </button>
              <button
                className="item status-action"
                title="同步：先抓取，再拉取，有本地提交则推送"
                disabled={!!syncBusy}
                onClick={() => void syncAll()}
              >
                <Icon name="cloud" size={11} />{syncBusy === 'sync' ? '同步中' : '同步'}
              </button>
              <button
                className="item status-action"
                title="抓取远程引用"
                disabled={!!syncBusy}
                onClick={() => void fetchRemote()}
              >
                <Icon name="refresh" size={11} />抓取
              </button>
            </>
          )}
          {isRepo && changed > 0 && <span className="item">{changed} 项更改</span>}
          {isRepo && changed === 0 && <span className="item muted">工作区干净</span>}
        </>
      )}
      <span className="grow" />
      <span className="item muted">{VIEW_LABEL[view]}</span>
      <span className="item muted">{workspace?.isRepo ? '本地仓库' : '普通文件夹'}</span>
      <span className="item">{gitVersionText || '检测 Git…'}</span>
      <span className="item">Gits {PROJECT.version}</span>
    </footer>
  );
}
