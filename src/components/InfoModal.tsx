import { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { BrandMark } from '@/components/BrandMark';
import { Icon } from '@/components/Icon';
import { ManualNav } from '@/components/SideNav';
import { ManualView } from '@/components/StaticViews';
import { PROJECT } from '@/lib/project';
import { useRepoStore } from '@/stores/repo';
import { useUiStore } from '@/stores/ui';
import type { InfoKind } from '@/stores/ui';

const INFO_META: Record<InfoKind, { title: string; lead: string; icon: string }> = {
  shortcuts: { title: '键盘快捷键', lead: '窗口内可用的快捷键；编辑器内快捷键交给 CodeMirror。', icon: 'command' },
  manual: { title: '命令手册', lead: '按场景整理的 Git 命令速查；点击命令复制，界面实际执行会写入操作日志。', icon: 'book' },
  about: { title: '关于 Gits', lead: '项目版本、仓库地址与运行时信息。', icon: 'info' },
  auth: { title: '远程认证排查', lead: 'Gits 不保存密码或 token；认证交给系统 git、SSH agent 与 credential helper。', icon: 'key' },
};

const SHORTCUT_GROUPS: Array<{ title: string; rows: Array<[string, string]> }> = [
  {
    title: '文件',
    rows: [
      ['⌘O', '打开仓库'],
      ['⌘P', '快速打开文件'],
      ['F2', '重命名选中的文件或文件夹'],
      ['⌘⇧N', '用当前仓库新建窗口'],
      ['⌘S', '保存当前文件'],
      ['⌘W', '关闭当前标签'],
      ['⌘,', '偏好设置'],
    ],
  },
  {
    title: '视图',
    rows: [
      ['⌘⇧P', '命令面板'],
      ['⌘⇧G', '打开版本图'],
      ['⌘J', '显示 / 收起操作日志'],
      ['⌘1', '回到工作区'],
    ],
  },
  {
    title: '仓库',
    rows: [
      ['⌘R', '刷新仓库状态'],
      ['⇧⌘F', '抓取远程引用'],
      ['⌘⇧B', '新建分支'],
      ['⌃`', '在系统终端打开当前仓库'],
    ],
  },
  {
    title: '编辑器',
    rows: [
      ['⌘Z', '撤销'],
      ['⌘⇧Z', '重做'],
      ['⌘F', '查找'],
      ['⌘⌥F', '替换'],
      ['⌘A', '全选当前文件'],
    ],
  },
];

function AuthHelp() {
  const remote = useRepoStore((state) => state.workspace?.remotes[0]);
  const fetchUrl = remote?.fetchUrl ?? '';
  const sshHost = fetchUrl.match(/^git@([^:]+):/)?.[1] ?? fetchUrl.match(/^ssh:\/\/[^/]*@?([^/:]+)/)?.[1] ?? '';
  const showToast = useUiStore((state) => state.showToast);

  const copy = (text: string) => {
    void navigator.clipboard?.writeText(text);
    showToast('命令已复制', 'ok');
  };

  const rows = [
    {
      label: '1. 验证远程是否可读',
      command: remote ? `git ls-remote ${remote.name}` : '先在“远程与同步”里配置一个 remote',
      note: '在系统终端手动执行一次；需要密码或 token 时就在终端完成首次认证。',
    },
    {
      label: '2. 检查 SSH 连通性',
      command: sshHost ? `ssh -T git@${sshHost}` : '当前不是 SSH 地址，可跳过这一步',
      note: sshHost ? '如果出现 Permission denied (publickey)，说明本机 key 没有被 SSH agent 加载。' : 'HTTPS 地址依赖 credential helper，不需要这条命令。',
    },
    {
      label: '3. 查看凭据助手',
      command: 'git config --get credential.helper',
      note: 'macOS 常见值是 osxkeychain，Windows 常见值是 manager；为空表示没有配置凭据助手。',
    },
  ];

  return (
    <div className="auth-help">
      <div className="note">
        <Icon name="key" size={14} />
        <span>Gits 以 <code>GIT_TERMINAL_PROMPT=0</code> 运行，不会卡在无法输入的密码框里；认证失败会立即返回，并保留 git 的原始 stderr。</span>
      </div>
      <div className="auth-rows">
        {rows.map((row, index) => (
          <div className="auth-row" key={row.label}>
            <span>{row.label}</span>
            <button
              type="button"
              className="auth-command"
              title="点击复制"
              disabled={!remote && index !== 2}
              onClick={() => copy(row.command)}
            >
              <code>{row.command}</code>
              <Icon name="copy" size={12} />
            </button>
            <p>{row.note}</p>
          </div>
        ))}
      </div>
      <div className="note warn">
        <Icon name="warn" size={14} />
        <span>SSH 失败先执行 <code>ssh-add ~/.ssh/id_ed25519</code>；macOS 可加 <code>--apple-use-keychain</code> 持久保存。HTTPS 首次认证请在终端完成，凭据由系统钥匙串 / Credential Manager 保存。</span>
      </div>
    </div>
  );
}

export function InfoModal() {
  const info = useUiStore((state) => state.infoModal);
  const close = useUiStore((state) => state.closeInfo);
  const gitVersionText = useRepoStore((state) => state.gitVersionText);

  useEffect(() => {
    if (!info) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') close();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [info, close]);

  if (!info) return null;
  const meta = INFO_META[info];

  if (info === 'manual') {
    return createPortal(
      <div className="dialog-mask settings-mask" onMouseDown={(event) => { if (event.target === event.currentTarget) close(); }}>
        <div className="settings-modal manual-modal" role="dialog" aria-modal="true" aria-label={meta.title} onMouseDown={(event) => event.stopPropagation()}>
          <header className="settings-modal-head">
            <span className="dialog-icon"><Icon name={meta.icon} size={16} /></span>
            <div><b>{meta.title}</b><span>{meta.lead}</span></div>
            <span className="grow" />
            <button className="icon-btn" title="关闭命令手册" onClick={close}><Icon name="x" size={15} /></button>
          </header>
          <div className="settings-modal-body">
            <ManualNav />
            <div className="settings-modal-copy manual-modal-copy"><ManualView /></div>
          </div>
        </div>
      </div>,
      document.body,
    );
  }

  return createPortal(
    <div className="dialog-mask info-mask" onMouseDown={(event) => { if (event.target === event.currentTarget) close(); }}>
      <div className="info-modal" role="dialog" aria-modal="true" aria-label={meta.title} onMouseDown={(event) => event.stopPropagation()}>
        <header className="info-modal-head">
          <span className="dialog-icon"><Icon name={meta.icon} size={16} /></span>
          <div><b>{meta.title}</b><span>{meta.lead}</span></div>
          <span className="grow" />
          <button className="icon-btn" title="关闭" onClick={close}><Icon name="x" size={15} /></button>
        </header>
        <div className="info-modal-body">
          {info === 'shortcuts' && (
            <div className="shortcut-grid">
              {SHORTCUT_GROUPS.map((group) => (
                <section className="shortcut-group" key={group.title}>
                  <h2>{group.title}</h2>
                  {group.rows.map(([keys, label]) => (
                    <div className="shortcut-row" key={`${group.title}-${keys}`}>
                      <span>{label}</span>
                      <kbd>{keys}</kbd>
                    </div>
                  ))}
                </section>
              ))}
            </div>
          )}

          {info === 'auth' && <AuthHelp />}

          {info === 'about' && (
            <div className="info-about">
              <div className="about-card">
                <div className="about-brand">
                  <BrandMark size={44} />
                  <div>
                    <b>Gits</b>
                    <span>{PROJECT.version} · Tauri 2 · {PROJECT.license}</span>
                  </div>
                  <span className="badge-mono">package.json</span>
                </div>
                <div className="about-sep" />
                <span className="field-label">项目仓库地址</span>
                <a className="repo-field" href={PROJECT.repository} target="_blank" rel="noreferrer">
                  <Icon name="link" size={14} />
                  <span>{PROJECT.repository}</span>
                  <span className="grow" />
                  <Icon name="external" size={13} />
                </a>
                <div className="caption">读取 package.json → repository.url；不是当前工作区的 remote。</div>
              </div>
              <div className="about-rows">
                <div><span>Git 版本</span><b>{gitVersionText || '检测中…'}</b></div>
                <div><span>前端</span><b>React 18 + TypeScript 5 + CodeMirror 6 + VISLite 2</b></div>
                <div><span>桌面容器</span><b>Tauri 2 / Rust</b></div>
                <div><span>构建</span><b>webpack 5</b></div>
              </div>
              <div className="note">
                <Icon name="info" size={14} />
                所有 Git 命令通过系统 git CLI 执行，右侧操作日志会保留每次实际操作与中文说明。
              </div>
            </div>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}
