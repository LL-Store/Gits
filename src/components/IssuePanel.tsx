import { useUiStore } from '@/stores/ui';
import { Icon } from '@/components/Icon';

/** 常见失败给一句可操作的提示，避免用户对着 git 原文发懵。 */
function hintFor(detail: string): string | null {
  if (/Please tell me who you are|empty ident name|unable to auto-detect email/i.test(detail)) {
    return '这台机器还没配置提交身份，先设置 user.name 与 user.email 再提交。';
  }
  if (/non-fast-forward|fetch first|\[rejected\]/i.test(detail)) {
    return '远程有本地没有的提交，先「拉取」合并，或确认后使用强制推送。';
  }
  if (/Authentication failed|could not read Username|terminal prompts disabled/i.test(detail)) {
    return '远程认证失败，检查凭据是否过期，或改用 SSH 地址。';
  }
  if (/not a git repository/i.test(detail)) {
    return '当前目录不是 Git 仓库，先初始化仓库。';
  }
  if (/would be overwritten by merge|local changes/i.test(detail)) {
    return '本地有未提交的更改，先提交或暂存再做这个操作。';
  }
  return null;
}

export function IssuePanel() {
  const issues = useUiStore((state) => state.issues);
  const dismissIssue = useUiStore((state) => state.dismissIssue);
  const clearIssues = useUiStore((state) => state.clearIssues);
  const showToast = useUiStore((state) => state.showToast);

  if (issues.length === 0) return null;

  const copy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      showToast('报错详情已复制', 'ok');
    } catch {
      showToast('复制失败，请手动选中文本复制', 'fail');
    }
  };

  return (
    <div className="issue-dock" role="alert" aria-live="assertive">
      {issues.length > 1 && (
        <div className="issue-dock-bar">
          <span>{issues.length} 条未读报错</span>
          <button className="link-btn" onClick={clearIssues}>全部关闭</button>
        </div>
      )}
      {issues.map((issue) => {
        const hint = hintFor(issue.detail);
        return (
          <div className="issue-card" key={issue.id}>
            <div className="issue-head">
              <Icon name="warn" size={14} />
              <b>{issue.title}</b>
              <span className="issue-time">{issue.time}</span>
              <span className="grow" />
              <button className="link-btn" onClick={() => void copy(`${issue.title}\n${issue.detail}`)}>
                复制
              </button>
              <button
                className="icon-btn issue-close"
                title="关闭"
                aria-label="关闭"
                onClick={() => dismissIssue(issue.id)}
              >
                <Icon name="x" size={12} />
              </button>
            </div>
            {issue.command && <div className="issue-cmd">{issue.command}</div>}
            <pre className="issue-detail">{issue.detail}</pre>
            {hint && <div className="issue-hint"><Icon name="info" size={12} />{hint}</div>}
          </div>
        );
      })}
    </div>
  );
}
