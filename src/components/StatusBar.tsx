import { Icon } from '@/components/Icon';
import { PROJECT } from '@/lib/project';
import { useRepoStore } from '@/stores/repo';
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

  const changed = workspace?.entries.filter((entry) => !entry.ignored).length ?? 0;
  const isRepo = !!workspace?.isRepo;

  return (
    <footer className="statusbar">
      {!workspace ? (
        <span className="item"><Icon name="info" size={12} />{status === 'loading' ? '正在打开…' : '未打开工作区'}</span>
      ) : (
        <>
          {workspace.isRepo ? (
            <span className="item">
              <Icon name="branch" size={12} />
              {workspace.branch || '(detached)'}
            </span>
          ) : (
            <span className="item">
              <Icon name="folder" size={12} />
              非 Git 文件夹
            </span>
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