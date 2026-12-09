import { useState } from 'react';
import { BrandMark } from '@/components/BrandMark';
import { Icon } from '@/components/Icon';
import { PROJECT } from '@/lib/project';
import { applyTheme, type ThemePref } from '@/lib/theme';
import { useIdentitiesStore } from '@/stores/identities';
import { useRepoStore } from '@/stores/repo';
import { useSettingsStore } from '@/stores/settings';
import type { CommitIdentity } from '@/types';

function Toggle({ on, onChange }: { on: boolean; onChange: (value: boolean) => void }) {
  return (
    <button className={`switch ${on ? 'on' : ''}`} onClick={() => onChange(!on)} aria-pressed={on}>
      <span />
    </button>
  );
}

const EMAIL_RE = /^\S+@\S+\.\S+$/;

function IdentityPanel() {
  const identities = useIdentitiesStore((state) => state.identities);
  const addIdentity = useIdentitiesStore((state) => state.addIdentity);
  const updateIdentity = useIdentitiesStore((state) => state.updateIdentity);
  const removeIdentity = useIdentitiesStore((state) => state.removeIdentity);

  const [adding, setAdding] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState({ name: '', email: '', note: '' });
  const [error, setError] = useState('');

  const openAdd = () => {
    setEditingId(null);
    setDraft({ name: '', email: '', note: '' });
    setError('');
    setAdding(true);
  };

  const openEdit = (item: CommitIdentity) => {
    setAdding(false);
    setEditingId(item.id);
    setDraft({ name: item.name, email: item.email, note: item.note });
    setError('');
  };

  const cancel = () => {
    setAdding(false);
    setEditingId(null);
    setError('');
  };

  const save = () => {
    const name = draft.name.trim();
    const email = draft.email.trim();
    const note = draft.note.trim();
    if (!name) {
      setError('姓名不能为空');
      return;
    }
    if (!EMAIL_RE.test(email)) {
      setError('邮箱格式不正确');
      return;
    }
    if (editingId) updateIdentity(editingId, { name, email, note });
    else addIdentity({ name, email, note });
    cancel();
  };

  const editing = adding || editingId !== null;

  return (
    <div className="identity-panel">
      {identities.map((item) => (
        <div key={item.id} className="identity-row">
          <div className="identity-row-copy">
            <b>{item.name}</b>
            <span>&lt;{item.email}&gt;</span>
            {item.note && <em className="identity-note">{item.note}</em>}
          </div>
          <div className="identity-row-actions">
            <button type="button" className="icon-btn" title="编辑" onClick={() => openEdit(item)}>
              <Icon name="edit" size={13} />
            </button>
            <button type="button" className="icon-btn danger" title="删除" onClick={() => removeIdentity(item.id)}>
              <Icon name="trash" size={13} />
            </button>
          </div>
        </div>
      ))}

      {!editing && identities.length === 0 && (
        <div className="identity-empty">还没有维护身份档案，新增后可在提交时选择。</div>
      )}

      {editing ? (
        <div className="identity-form">
          <div className="dialog-field">
            <span>姓名</span>
            <input
              autoFocus
              value={draft.name}
              placeholder="例如 张三"
              onChange={(event) => setDraft({ ...draft, name: event.target.value })}
            />
          </div>
          <div className="dialog-field">
            <span>邮箱</span>
            <input
              value={draft.email}
              placeholder="例如 zhangsan@example.com"
              onChange={(event) => setDraft({ ...draft, email: event.target.value })}
            />
          </div>
          <div className="dialog-field">
            <span>备注（可选，如 公司 / 个人）</span>
            <input
              value={draft.note}
              placeholder="用途说明"
              onChange={(event) => setDraft({ ...draft, note: event.target.value })}
            />
          </div>
          {error && <div className="identity-form-error">{error}</div>}
          <div className="identity-form-actions">
            <button type="button" className="btn btn-sm" onClick={cancel}>取消</button>
            <button type="button" className="btn btn-sm btn-primary" onClick={save}>
              {editingId ? '保存' : '新增'}
            </button>
          </div>
        </div>
      ) : (
        <button type="button" className="btn btn-sm btn-ghost" onClick={openAdd}>
          <Icon name="plus" size={13} /> 新增身份
        </button>
      )}
    </div>
  );
}

const THEMES: Array<{ key: ThemePref; icon: string; label: string }> = [
  { key: 'auto', icon: 'monitor', label: '跟随系统' },
  { key: 'dark', icon: 'moon', label: '深色' },
  { key: 'light', icon: 'sun', label: '浅色' },
];

export function SettingsView() {
  const theme = useSettingsStore((state) => state.theme);
  const setTheme = useSettingsStore((state) => state.setTheme);
  const density = useSettingsStore((state) => state.density);
  const setDensity = useSettingsStore((state) => state.setDensity);
  const showIgnored = useSettingsStore((state) => state.showIgnored);
  const setShowIgnored = useSettingsStore((state) => state.setShowIgnored);
  const commandNotes = useSettingsStore((state) => state.commandNotes);
  const setCommandNotes = useSettingsStore((state) => state.setCommandNotes);
  const pullStrategy = useSettingsStore((state) => state.pullStrategy);
  const setPullStrategy = useSettingsStore((state) => state.setPullStrategy);
  const uiFont = useSettingsStore((state) => state.uiFont);
  const setUiFont = useSettingsStore((state) => state.setUiFont);
  const codeFont = useSettingsStore((state) => state.codeFont);
  const setCodeFont = useSettingsStore((state) => state.setCodeFont);
  const gitVersionText = useRepoStore((state) => state.gitVersionText);

  return (
    <div className="settings-view">
      <div className="settings-body">
        <h1>设置</h1>
        <p className="settings-lead">主题、编辑器、工作区与安全策略。设置即时生效并保存在本机。</p>

        <section id="settings-appearance" className="settings-section">
          <h2>外观</h2>
          <p className="sub">主题默认跟随系统，切换后立即生效并持久化。</p>
          <div className="theme-seg">
            {THEMES.map((item) => (
              <button
                key={item.key}
                className={theme === item.key ? 'on' : ''}
                onClick={() => {
                  setTheme(item.key);
                  applyTheme(item.key);
                }}
              >
                <Icon name={item.icon} size={15} />
                {item.label}
              </button>
            ))}
          </div>

          <div className="setting-row">
            <div><b>界面字号</b><span>{uiFont}px，影响标题栏、侧栏、状态栏与按钮文字。</span></div>
            <input
              className="range"
              type="range"
              min={11}
              max={15}
              step={0.5}
              value={uiFont}
              onChange={(event) => setUiFont(Number(event.target.value))}
            />
          </div>
          <div className="setting-row">
            <div><b>界面密度</b><span>紧凑会减少行高，适合小屏。</span></div>
            <div className="seg-small">
              <button className={density === 'standard' ? 'on' : ''} onClick={() => setDensity('standard')}>标准</button>
              <button className={density === 'compact' ? 'on' : ''} onClick={() => setDensity('compact')}>紧凑</button>
            </div>
          </div>
        </section>

        <section id="settings-editor" className="settings-section">
          <h2>编辑器</h2>
          <p className="sub">字号会立即应用到 CodeMirror 编辑器和差异视图。</p>
          <div className="setting-row">
            <div><b>代码字号</b><span>{codeFont}px，影响后续编辑器与差异代码。</span></div>
            <input
              className="range"
              type="range"
              min={11}
              max={14}
              step={1}
              value={codeFont}
              onChange={(event) => setCodeFont(Number(event.target.value))}
            />
          </div>
          <div className="setting-row">
            <div><b>保存行为</b><span>保存只写磁盘，不会自动 git add；暂存与提交仍在更改面板手动完成。</span></div>
            <span className="badge-muted">固定</span>
          </div>
        </section>

        <section id="settings-sync" className="settings-section">
          <h2>Git 同步</h2>
          <p className="sub">“拉取”默认只在能快进时直接执行；本地已有提交时按这里的偏好处理，分叉仍会询问。</p>
          <div className="setting-row">
            <div>
              <b>拉取策略</b>
              <span>
                {pullStrategy === 'ask' && '本地与远程分叉时弹窗选择变基或合并。'}
                {pullStrategy === 'ff-only' && '只在可以直接快进时拉取；分叉时弹窗选择，不自动改写历史。'}
                {pullStrategy === 'rebase' && '本地有提交时优先变基，历史保持线性；冲突会保留现场。'}
                {pullStrategy === 'merge' && '本地有提交时优先合并，生成合并提交；冲突会保留现场。'}
              </span>
            </div>
            <select
              className="select sync-select"
              value={pullStrategy}
              onChange={(event) => setPullStrategy(event.target.value as typeof pullStrategy)}
            >
              <option value="ask">每次询问</option>
              <option value="ff-only">仅快进</option>
              <option value="rebase">优先变基</option>
              <option value="merge">优先合并</option>
            </select>
          </div>
          <div className="note">
            <Icon name="info" size={14} />
            无论策略如何，工作区有未提交更改时都会阻止拉取；合并或变基出现冲突后不会自动中止，可在顶部冲突条继续或中止。
          </div>
        </section>

        <section id="settings-identity" className="settings-section">
          <h2>提交身份</h2>
          <p className="sub">维护常用的提交身份档案，所有仓库共用；选择后仅对本次提交生效，不会写入 Git 配置。</p>
          <IdentityPanel />
        </section>

        <section id="settings-worktree" className="settings-section">
          <h2>工作区</h2>
          <div className="setting-row">
            <div><b>显示被忽略的文件</b><span>置灰显示在文件树末尾，不参与暂存、撤销与清空。</span></div>
            <Toggle on={showIgnored} onChange={setShowIgnored} />
          </div>
          <div className="setting-row">
            <div><b>操作日志显示中文注释</b><span>关闭后只保留命令本身。</span></div>
            <Toggle on={commandNotes} onChange={setCommandNotes} />
          </div>
        </section>

        <section id="settings-danger" className="settings-section">
          <h2>安全策略</h2>
          <p className="sub">当前版本固定执行的保护策略，没有可关闭的“一键清空历史”入口。</p>
          <div className="danger-grid">
            <div><span>移到回收站</span><b>需要确认</b></div>
            <div><span>直接删除</span><b className="danger-text">独立红色确认</b></div>
            <div><span>撤销工作区更改</span><b>需要确认</b></div>
            <div><span>删除分支 / 标签</span><b>需要确认</b></div>
          </div>
          <div className="note warn">
            <Icon name="warn" size={14} />
            直接删除不进入回收站；强制删除未合并分支会丢失该分支上的提交。远程标签只能显式删除，普通分支推送不会改动标签。
          </div>
        </section>

        <section id="settings-about" className="settings-section">
          <h2>关于 Gits</h2>
          <p className="sub">版本与仓库地址来自项目根 package.json，设置页只读展示。</p>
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
            <span className="field-label">Gits 项目仓库地址</span>
            <a className="repo-field" href={PROJECT.repository} target="_blank" rel="noreferrer">
              <Icon name="link" size={14} />
              <span>{PROJECT.repository}</span>
              <span className="grow" />
              <Icon name="external" size={13} />
            </a>
            <div className="caption">读取 package.json → repository.url；不是当前工作区的 remote。</div>
          </div>
          <div className="setting-row">
            <div><b>Git 版本</b><span>通过系统 git CLI 探测。</span></div>
            <span className="mono muted">{gitVersionText || '检测中…'}</span>
          </div>
        </section>
      </div>
    </div>
  );
}
