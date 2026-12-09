import { useEffect, useState } from 'react';
import { ConfirmDialog, type ConfirmState } from '@/components/ConfirmDialog';
import { Icon } from '@/components/Icon';
import { MANUAL_GROUPS } from '@/lib/manual';
import { gitCheckoutTag, gitDeleteTag, gitTags, isTauri } from '@/lib/api';
import { useRepoStore } from '@/stores/repo';
import { useSyncStore } from '@/stores/sync';
import { useUiStore } from '@/stores/ui';
import type { TagEntry } from '@/types';

export function TagView() {
  const workspace = useRepoStore((state) => state.workspace);
  const refresh = useRepoStore((state) => state.refresh);
  const showToast = useUiStore((state) => state.showToast);
  const bumpTags = useUiStore((state) => state.bumpTags);
  const pushCommand = useUiStore((state) => state.pushCommand);
  const [tags, setTags] = useState<TagEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [confirm, setConfirm] = useState<ConfirmState | null>(null);
  const [busy, setBusy] = useState(false);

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
  }, [workspace?.root]);

  const checkout = (tag: TagEntry) => {
    if (!workspace) return;
    setConfirm({
      title: `检出标签 ${tag.name}？`,
      message: '检出标签会进入分离 HEAD，适合查看历史版本；要继续开发，请从标签新建分支。',
      confirmLabel: '检出标签',
      onConfirm: async () => {
        setBusy(true);
        try {
          const result = await gitCheckoutTag(workspace.root, tag.name);
          pushCommand({
            command: `git switch --detach ${tag.name}`,
            note: result.ok ? `检出标签 ${tag.name}（分离 HEAD）` : `检出标签失败：${tag.name}`,
            status: result.ok ? 'ok' : 'fail',
            detail: result.ok ? undefined : result.stderr,
          });
          if (!result.ok) {
            showToast(`检出失败：${result.stderr || result.stdout || '未知错误'}`, 'fail');
            return;
          }
          setConfirm(null);
          await refresh();
          showToast(`已检出标签 ${tag.name}，当前处于分离 HEAD`, 'ok');
        } finally {
          setBusy(false);
        }
      },
    });
  };

  const remove = (tag: TagEntry) => {
    if (!workspace) return;
    setConfirm({
      title: `删除标签 ${tag.name}？`,
      message: '只会删除本地标签，不会影响已推送的远程标签。此操作不可撤销。',
      confirmLabel: '删除标签',
      danger: true,
      onConfirm: async () => {
        setBusy(true);
        try {
          const result = await gitDeleteTag(workspace.root, tag.name);
          pushCommand({
            command: `git tag -d ${tag.name}`,
            note: result.ok ? `删除本地标签 ${tag.name}` : `删除标签失败：${tag.name}`,
            status: result.ok ? 'ok' : 'fail',
            detail: result.ok ? undefined : result.stderr,
          });
          if (!result.ok) {
            showToast(`删除失败：${result.stderr || result.stdout || '未知错误'}`, 'fail');
            return;
          }
          setConfirm(null);
          bumpTags();
          await load();
          await refresh();
          showToast(`已删除标签 ${tag.name}`, 'ok');
        } finally {
          setBusy(false);
        }
      },
    });
  };

  return (
    <div className="pane tag-pane">
      <div className="pane-head">
        <span className="pane-kicker">标签</span>
        <span className="pane-title">标签列表</span>
        <span className="badge-muted">{tags.length} 个</span>
        <span className="grow" />
        <button className="btn btn-sm" onClick={() => void load()} disabled={loading}>
          <Icon name="refresh" size={13} />刷新
        </button>
      </div>
      <div className="tag-body">
        {tags.map((tag) => (
          <div className="tag-row" key={tag.name}>
            <span className="tag-row-ico"><Icon name="tag" size={16} /></span>
            <div className="tag-row-main">
              <b>{tag.name}</b>
              <span>{tag.subject || '（无提交说明）'}</span>
            </div>
            <span className="tag-sha" title={tag.sha}>{tag.sha.slice(0, 7)}</span>
            <span className="tag-date">{tag.date}</span>
            <button className="icon-btn" title="检出标签（分离 HEAD）" onClick={() => checkout(tag)}>
              <Icon name="branch" size={14} />
            </button>
            <button className="icon-btn" title="删除标签" onClick={() => remove(tag)}>
              <Icon name="trash" size={14} />
            </button>
          </div>
        ))}
        {!tags.length && !loading && (
          <div className="empty-main">
            <Icon name="tag" size={30} />
            <b>{workspace ? '还没有标签' : '先打开一个文件夹'}</b>
            <p>在版本图的提交节点上右键“打标签”，即可创建指向该提交的标签。</p>
          </div>
        )}
        {loading && <div className="empty-main"><Icon name="refresh" size={26} /><p>正在读取标签…</p></div>}
        <div className="note">
          <Icon name="info" size={14} />
          可检出标签查看历史版本；检出后会进入分离 HEAD。删除标签不会改动远程。
        </div>
      </div>
      {confirm && <ConfirmDialog state={confirm} busy={busy} onCancel={() => setConfirm(null)} />}
    </div>
  );
}

export function RemoteView() {
  const workspace = useRepoStore((state) => state.workspace);
  const syncState = useRepoStore((state) => state.syncState);
  const busy = useSyncStore((state) => state.busy);
  const fetchRemote = useSyncStore((state) => state.fetchRemote);
  const pull = useSyncStore((state) => state.pull);
  const push = useSyncStore((state) => state.push);
  const syncAll = useSyncStore((state) => state.sync);
  const showToast = useUiStore((state) => state.showToast);
  const remotes = workspace?.remotes ?? [];
  const disabled = !workspace || !!busy || remotes.length === 0;

  const startForcePush = () => {
    if (!workspace || busy) return;
    if (remotes.length === 0) {
      showToast('这个仓库还没有配置远程', 'info');
      return;
    }
    if (!syncState?.hasUpstream) {
      showToast('强制推送要求当前分支已有上游；先正常推送一次并设置上游', 'info');
      return;
    }
    const behindNote = syncState.behind > 0
      ? `远程 ${syncState.upstream} 目前领先 ${syncState.behind} 个提交，强制推送会覆盖它们。`
      : `--force-with-lease 会核对 ${syncState.upstream} 是否仍停留在上次抓取的位置；不会先 fetch。`;
    useUiStore.getState().requestConfirm({
      title: '强制推送当前分支？',
      message: `会用本地历史覆盖 ${syncState.upstream}。${behindNote}只有确认远程没有别人的新提交时才继续。`,
      confirmLabel: '强制推送',
      danger: true,
      icon: 'upload',
      onConfirm: () => {
        useUiStore.getState().closeConfirm();
        void push(true);
      },
    });
  };

  return (
    <div className="pane remote-pane">
      <div className="pane-head remote-head">
        <span className="pane-kicker">远程</span>
        <span className="pane-title">远程与同步</span>
        <span className="badge-muted remote-count">{remotes.length} 个远程</span>
        {syncState?.hasUpstream && (
          <span className={`badge-muted sync-pill ${syncState.ahead > 0 && syncState.behind > 0 ? 'diverged' : ''}`}>
            {syncState.upstream} <span>↑{syncState.ahead}</span> <span>↓{syncState.behind}</span>
          </span>
        )}
        <span className="grow" />
        <div className="remote-actions">
          <button className="btn btn-sm" disabled={disabled} onClick={() => void fetchRemote()}>
            <Icon name="refresh" size={12} />{busy === 'fetch' ? '抓取中…' : '抓取'}
          </button>
          <button
            className="btn btn-sm"
            disabled={disabled}
            onClick={() => void pull()}
            title="按设置快进、变基或合并；分叉时询问"
          >
            <Icon name="download" size={12} />{busy === 'pull' ? '拉取中…' : '拉取'}
          </button>
          <button
            className="btn btn-sm btn-primary"
            disabled={disabled}
            onClick={() => void push()}
            title="推送到当前分支的上游；落后远程时会先提示拉取"
          >
            <Icon name="upload" size={12} />{busy === 'push' || busy === 'force' ? '推送中…' : '推送'}
          </button>
          <button
            className="btn btn-sm"
            disabled={disabled}
            onClick={() => void syncAll()}
            title="先拉取，再推送"
          >
            <Icon name="cloud" size={12} />{busy === 'sync' ? '同步中…' : '同步'}
          </button>
          <button
            className="icon-btn force-push-btn"
            data-tip="强制推送（--force-with-lease）"
            aria-label="强制推送"
            disabled={!workspace || !!busy || !syncState?.hasUpstream}
            onClick={startForcePush}
          >
            <Icon name="upload" size={13} />
          </button>
        </div>
      </div>
      <div className="remote-body">
        {remotes.map((remote) => (
          <div className="remote-card" key={remote.name} id={`remote-${remote.name}`}>
            <div className="remote-head">
              <span className="remote-ico"><Icon name="cloud" size={16} /></span>
              <b>{remote.name}</b>
              <span className="grow" />
            </div>
            <div className="remote-url"><span>fetch</span><code>{remote.fetchUrl}</code></div>
            {remote.pushUrl !== remote.fetchUrl && (
              <div className="remote-url"><span>push</span><code>{remote.pushUrl}</code></div>
            )}
          </div>
        ))}
        {remotes.length === 0 && (
          <div className="empty-main">
            <Icon name="cloud" size={30} />
            <b>{workspace ? '还没有 remote' : '先打开一个文件夹'}</b>
            <p>{workspace ? '先在终端执行 git remote add origin <url>，回到这里点刷新即可读取。' : '打开文件夹后，这里会读取远程地址并提供同步操作。'}</p>
          </div>
        )}
        <div className="note">
          <Icon name="info" size={14} />
          拉取默认只在能快进时直接执行；本地已有提交会先询问变基或合并。冲突会保留现场，处理完再继续。
        </div>
      </div>
    </div>
  );
}

export function ManualView() {
  const showToast = useUiStore((state) => state.showToast);

  return (
    <div className="settings-view">
      <div className="settings-body manual-body">
        <h1>命令手册</h1>
        <p className="settings-lead">
          覆盖日常查看、暂存提交、分支合并、远程同步、撤销恢复、标签、补丁、历史重写与仓库诊断。
          每条命令都可直接点击复制；标记“高风险”的命令执行前请先确认目标。
        </p>
        {MANUAL_GROUPS.map((group) => {
          const count = group.sections.reduce((sum, section) => sum + section.rows.length, 0);
          return (
            <section id={group.id} className="settings-section manual-section" key={group.id}>
              <div className="manual-group-head">
                <h2>{group.title}</h2>
                <span className="manual-count">{count} 条</span>
              </div>
              <p className="sub">{group.summary}</p>
              {group.sections.map((section) => (
                <div id={section.id} className="manual-subsection" key={section.id}>
                  <h3>{section.title}</h3>
                  {section.rows.map((row) => (
                    <button
                      className="manual-row"
                      key={row.command}
                      onClick={() => {
                        void navigator.clipboard?.writeText(row.command);
                        showToast('已复制命令', 'ok');
                      }}
                    >
                      <code>{row.command}</code>
                      <span>
                        {row.note}
                        {row.danger && <b className="manual-danger">高风险</b>}
                      </span>
                      <Icon name="copy" size={13} />
                    </button>
                  ))}
                </div>
              ))}
            </section>
          );
        })}
      </div>
    </div>
  );
}
