import { useEffect, useRef, useState } from 'react';
import { ContextMenu, type ContextMenuState } from '@/components/ContextMenu';
import { Icon } from '@/components/Icon';
import { formatRelative, HistoryGraph, RefBadge } from '@/components/HistoryView';
import { gitCommitDetail, gitCreateTag, gitFileAtRev, gitLog, openExternal } from '@/lib/api';
import { ReadOnlyCode } from '@/components/DiffView';
import { fileLanguage } from '@/lib/editor-language';
import { formatBranch } from '@/lib/branch-label';
import { shortSha } from '@/lib/graph';
import { useRepoStore } from '@/stores/repo';
import { useUiStore } from '@/stores/ui';
import type { BranchEntry, GitCommit, GitCommitDetail } from '@/types';

type Filter = 'all' | 'local' | 'remote';
type FormKind = 'local' | 'remote' | null;

type PendingDelete = {
  kind: 'local' | 'remote';
  branch: BranchEntry;
  force: boolean;
  message: string;
} | null;

function remoteOf(branch: BranchEntry, remotes: string[]): string {
  const match = remotes.find((remote) => branch.name.startsWith(`${remote}/`));
  return match ?? branch.name.split('/')[0] ?? '';
}

function shortRemoteName(branch: BranchEntry, remotes: string[]): string {
  const remote = remoteOf(branch, remotes);
  return remote && branch.name.startsWith(`${remote}/`)
    ? branch.name.slice(remote.length + 1)
    : branch.name;
}

export function BranchView() {
  const workspace = useRepoStore((state) => state.workspace);
  const refresh = useRepoStore((state) => state.refresh);
  const switchBranch = useRepoStore((state) => state.switchBranch);
  const createBranch = useRepoStore((state) => state.createBranch);
  const renameBranch = useRepoStore((state) => state.renameBranch);
  const deleteBranch = useRepoStore((state) => state.deleteBranch);
  const mergeBranch = useRepoStore((state) => state.mergeBranch);
  const rebaseBranch = useRepoStore((state) => state.rebaseBranch);
  const pushBranch = useRepoStore((state) => state.pushBranch);
  const deleteRemoteBranch = useRepoStore((state) => state.deleteRemoteBranch);
  const showToast = useUiStore((state) => state.showToast);
  const pushCommand = useUiStore((state) => state.pushCommand);

  const [commitFile, setCommitFile] = useState<{ path: string; rev: string; text: string } | null>(null);
  const [commitFileBusy, setCommitFileBusy] = useState(false);
  const [filter, setFilter] = useState<Filter>('all');
  const [form, setForm] = useState<FormKind>(null);
  const [name, setName] = useState('');
  const [start, setStart] = useState('');
  const [checkout, setCheckout] = useState(true);
  const [remote, setRemote] = useState('');
  const [source, setSource] = useState('');
  const [target, setTarget] = useState('');
  const [busy, setBusy] = useState(false);
  const [pendingDelete, setPendingDelete] = useState<PendingDelete>(null);
  const [renameTarget, setRenameTarget] = useState<BranchEntry | null>(null);
  const [renameName, setRenameName] = useState('');
  const [mergeTarget, setMergeTarget] = useState<BranchEntry | null>(null);
  const [rebaseTarget, setRebaseTarget] = useState<BranchEntry | null>(null);
  const [mode, setMode] = useState<'graph' | 'manage'>('graph');
  const [graphCommits, setGraphCommits] = useState<GitCommit[]>([]);
  const [graphTotal, setGraphTotal] = useState(0);
  const [graphLoading, setGraphLoading] = useState(false);
  const [graphLoadingMore, setGraphLoadingMore] = useState(false);
  const graphMoreRef = useRef(false);
  const graphTokenRef = useRef(0);
  const [graphSelected, setGraphSelected] = useState<string | null>(null);
  const [graphDetail, setGraphDetail] = useState<GitCommitDetail | null>(null);
  const [graphDetailLoading, setGraphDetailLoading] = useState(false);
  const [tagTarget, setTagTarget] = useState<GitCommit | null>(null);
  const [tagName, setTagName] = useState('');
  const [tagBusy, setTagBusy] = useState(false);
  const [menu, setMenu] = useState<ContextMenuState | null>(null);

  const remotes = workspace?.remotes ?? [];
  const local = (workspace?.branches ?? [])
    .filter((branch) => branch.kind === 'local')
    .sort((a, b) => Number(b.current) - Number(a.current) || a.name.localeCompare(b.name));
  const remoteBranches = (workspace?.branches ?? [])
    .filter((branch) => branch.kind === 'remote')
    .sort((a, b) => a.name.localeCompare(b.name));
  const remoteNames = remotes.map((item) => item.name);

  useEffect(() => {
    if (!workspace) return;
    if (!remotes.some((item) => item.name === remote)) {
      setRemote(remotes[0]?.name ?? '');
    }
    if (!local.some((item) => item.name === source)) {
      setSource(workspace.branch || local[0]?.name || '');
    }
  }, [workspace, remote, remotes, local, source]);

  useEffect(() => {
    const token = graphTokenRef.current + 1;
    graphTokenRef.current = token;
    graphMoreRef.current = false;
    setGraphLoadingMore(false);
    if (!workspace?.root || !workspace.isRepo) {
      setGraphCommits([]);
      setGraphTotal(0);
      return;
    }
    let alive = true;
    setGraphLoading(true);
    void gitLog(workspace.root, 'all', 200, 0)
      .then((result) => {
        if (!alive || token !== graphTokenRef.current) return;
        setGraphCommits(result.commits);
        setGraphTotal(result.total);
      })
      .finally(() => {
        if (alive && token === graphTokenRef.current) setGraphLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [workspace]);

  const loadMoreGraph = () => {
    const root = workspace?.root;
    if (!root || graphMoreRef.current || graphLoading || graphCommits.length >= graphTotal) return;
    const token = graphTokenRef.current;
    const skip = graphCommits.length;
    graphMoreRef.current = true;
    setGraphLoadingMore(true);
    void gitLog(root, 'all', 200, skip)
      .then((result) => {
        if (token !== graphTokenRef.current) return;
        if (result.error) {
          showToast(result.error, 'fail');
          return;
        }
        setGraphCommits((prev) => {
          const seen = new Set(prev.map((commit) => commit.hash));
          const next = [...prev];
          for (const commit of result.commits) {
            if (!seen.has(commit.hash)) next.push(commit);
          }
          return next;
        });
        const loaded = graphCommits.length + result.commits.length;
        setGraphTotal(result.total || Math.max(graphTotal, loaded));
        pushCommand({
          command: `git log --all --topo-order --decorate=short --skip=${skip} --max-count=200`,
          note: `加载更多分支提交（${Math.min(result.total || graphTotal, loaded)} / ${result.total || graphTotal}）`,
          status: 'ok',
        });
      })
      .finally(() => {
        if (token !== graphTokenRef.current) return;
        graphMoreRef.current = false;
        setGraphLoadingMore(false);
      });
  };

  if (!workspace || !workspace.isRepo) {
    return (
      <div className="pane placeholder-pane">
        <div className="empty-main">
          <Icon name="branch" size={30} />
          <b>当前不是 Git 仓库</b>
          <p>分支视图只在 Git 仓库里可用。</p>
        </div>
      </div>
    );
  }

  const showCommitFile = async (rev: string, path: string) => {
    if (!workspace?.root) return;
    if (commitFile?.path === path && commitFile.rev === rev) {
      setCommitFile(null);
      return;
    }
    setCommitFileBusy(true);
    setCommitFile({ path, rev, text: '' });
    const result = await gitFileAtRev(workspace.root, path, rev);
    setCommitFileBusy(false);
    if (result.ok) {
      setCommitFile({ path, rev, text: result.stdout });
    } else {
      setCommitFile(null);
      showToast(result.stderr.trim() || '读取历史版本失败', 'fail');
    }
  };

  const openLocal = (startAt = '') => {
    setName('');
    setStart(startAt);
    setCheckout(true);
    setPendingDelete(null);
    setRenameTarget(null);
    setMergeTarget(null);
    setMode('manage');
    setForm('local');
  };

  const createTagAtCommit = async () => {
    if (!tagTarget || tagBusy) return;
    const name = tagName.trim();
    if (!name) {
      showToast('先填写标签名', 'info');
      return;
    }
    setTagBusy(true);
    const result = await gitCreateTag(workspace.root, name, tagTarget.hash);
    if (result.ok) useUiStore.getState().bumpTags();
    pushCommand({
      command: `git tag ${name} ${tagTarget.hash.slice(0, 7)}`,
      note: `在提交 ${tagTarget.hash.slice(0, 7)} 创建标签 ${name}`,
      status: result.ok ? 'ok' : 'fail',
      detail: result.ok ? undefined : result.stderr.trim(),
    });
    setTagBusy(false);
    if (!result.ok) {
      showToast(result.stderr.trim() || '创建标签失败', 'fail');
      return;
    }
    showToast(`已创建标签 ${name}`, 'ok');
    setTagName('');
    setTagTarget(null);
    await refresh();
  };

  const openBranchMenu = (event: React.MouseEvent, branch: BranchEntry) => {
    event.preventDefault();
    event.stopPropagation();
    setForm(null);
    setPendingDelete(null);
    setRenameTarget(null);
    setMergeTarget(null);
    setRebaseTarget(null);
    setMenu({
      x: event.clientX,
      y: event.clientY,
      items: branch.kind === 'remote'
        ? [
            { label: '检出为本地分支', icon: 'download', onSelect: () => void checkoutRemote(branch) },
            { label: '复制分支名', icon: 'copy', onSelect: () => void navigator.clipboard?.writeText(branch.fullName) },
            { label: '删除远程分支', icon: 'trash', danger: true, separatorBefore: true, onSelect: () => removeRemote(branch) },
          ]
        : [
            { label: branch.current ? '当前分支' : '检出此分支', icon: 'branch', disabled: branch.current, onSelect: () => void switchBranch(branch.name) },
            { label: '合并到当前分支', icon: 'branch', disabled: branch.current, onSelect: () => openMerge(branch) },
            { label: '变基到此分支…', icon: 'branch', disabled: branch.current, onSelect: () => openRebase(branch) },
            { label: '重命名…', icon: 'edit', onSelect: () => openRename(branch) },
            { label: '复制分支名', icon: 'copy', onSelect: () => void navigator.clipboard?.writeText(branch.name) },
            { label: '删除分支', icon: 'trash', danger: true, separatorBefore: true, disabled: branch.current, onSelect: () => removeLocal(branch) },
          ],
    });
  };

  const openRemote = () => {
    if (!remotes.length) {
      showToast('还没有 remote，先添加远程仓库', 'info');
      return;
    }
    setSource(workspace.branch || local[0]?.name || '');
    setTarget(workspace.branch || local[0]?.name || '');
    setRemote(remotes[0].name);
    setPendingDelete(null);
    setRenameTarget(null);
    setMergeTarget(null);
    setRebaseTarget(null);
    setMode('manage');
    setForm('remote');
  };

  const submitLocal = async (event: React.FormEvent) => {
    event.preventDefault();
    const branchName = name.trim();
    if (!branchName) {
      showToast('先填写分支名', 'fail');
      return;
    }
    setBusy(true);
    const result = await createBranch(branchName, start.trim(), checkout);
    setBusy(false);
    if (result.ok) setForm(null);
  };

  const submitRemote = async (event: React.FormEvent) => {
    event.preventDefault();
    const branchName = (target.trim() || source);
    if (!remote || !source || !branchName) {
      showToast('先选择远程、源分支并填写目标分支名', 'fail');
      return;
    }
    setBusy(true);
    const result = await pushBranch(remote, source, branchName, branchName === source);
    setBusy(false);
    if (result.ok) setForm(null);
  };

  const openRename = (branch: BranchEntry) => {
    setForm(null);
    setPendingDelete(null);
    setMergeTarget(null);
    setRebaseTarget(null);
    setRenameTarget(branch);
    setRenameName(branch.name);
  };

  const submitRename = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!renameTarget) return;
    const nextName = renameName.trim();
    if (!nextName || nextName === renameTarget.name) {
      if (!nextName) showToast('新分支名不能为空', 'fail');
      return;
    }
    setBusy(true);
    const result = await renameBranch(renameTarget.name, nextName);
    setBusy(false);
    if (result.ok) setRenameTarget(null);
  };

  const removeLocal = (branch: BranchEntry) => {
    if (branch.current) return;
    setForm(null);
    setRenameTarget(null);
    setMergeTarget(null);
    setRebaseTarget(null);
    setPendingDelete({
      kind: 'local',
      branch,
      force: false,
      message: `删除本地分支 ${branch.name}？`,
    });
  };

  const checkoutRemote = async (branch: BranchEntry) => {
    const remoteName = remoteOf(branch, remoteNames);
    const localName = shortRemoteName(branch, remoteNames);
    if (local.some((item) => item.name === localName)) {
      await switchBranch(localName);
      return;
    }
    setBusy(true);
    await createBranch(localName, branch.name, true);
    setBusy(false);
  };

  const removeRemote = (branch: BranchEntry) => {
    const remoteName = remoteOf(branch, remoteNames);
    const branchName = shortRemoteName(branch, remoteNames);
    if (!remoteName || !branchName) return;
    setForm(null);
    setPendingDelete({
      kind: 'remote',
      branch,
      force: false,
      message: `删除远程分支 ${remoteName}/${branchName}？这会直接操作远程仓库。`,
    });
  };

  const performDelete = async () => {
    const pending = pendingDelete;
    if (!pending) return;
    const remoteName = remoteOf(pending.branch, remoteNames);
    const branchName = shortRemoteName(pending.branch, remoteNames);
    setBusy(true);
    if (pending.kind === 'remote') {
      await deleteRemoteBranch(remoteName, branchName);
      setPendingDelete(null);
    } else {
      const result = await deleteBranch(pending.branch.name, pending.force);
      if (!result.ok && !pending.force && /not fully merged|未完全合并/i.test(result.stderr)) {
        setPendingDelete({
          kind: 'local',
          branch: pending.branch,
          force: true,
          message: `分支 ${pending.branch.name} 还没有完全合并，强制删除？`,
        });
      } else {
        setPendingDelete(null);
      }
    }
    setBusy(false);
  };

  const performMerge = async () => {
    const target = mergeTarget;
    if (!target) return;
    setBusy(true);
    await mergeBranch(target.name);
    setBusy(false);
    setMergeTarget(null);
  };

  const openMerge = (branch: BranchEntry) => {
    setPendingDelete(null);
    setRebaseTarget(null);
    setMergeTarget(branch);
  };

  const openRebase = (branch: BranchEntry) => {
    setPendingDelete(null);
    setMergeTarget(null);
    setRebaseTarget(branch);
  };

  const performRebase = async () => {
    const target = rebaseTarget;
    if (!target) return;
    setBusy(true);
    await rebaseBranch(target.name);
    setBusy(false);
    setRebaseTarget(null);
  };

  const renderLocalRow = (branch: BranchEntry) => (
    <div className={`branch-row ${branch.current ? 'current' : ''}`} key={branch.fullName} onContextMenu={(event) => openBranchMenu(event, branch)}>
      <span className="br-ico"><Icon name="branch" size={15} /></span>
      <span className="br-name">{branch.name}</span>
      {branch.current && <span className="pill">当前</span>}
      <span className="grow" />
      <span className="br-up">{branch.upstream || '无上游'}</span>
      {!branch.current && (
        <button className="branch-action" disabled={busy} onClick={() => void switchBranch(branch.name)}>切换</button>
      )}
      {!branch.current && (
        <button className="branch-action" disabled={busy} onClick={() => openMerge(branch)}>合并</button>
      )}
      <button className="branch-action" disabled={busy} onClick={() => openRename(branch)}>重命名</button>
      {!branch.current && (
        <button className="branch-action danger" disabled={busy} onClick={() => removeLocal(branch)}>删除</button>
      )}
    </div>
  );

  const renderRemoteRow = (branch: BranchEntry) => (
    <div className="branch-row" key={branch.fullName} onContextMenu={(event) => openBranchMenu(event, branch)}>
      <span className="br-ico"><Icon name="cloud" size={15} /></span>
      <span className="br-name">{branch.name}</span>
      <span className="grow" />
      <span className="br-up">远程</span>
      <button className="branch-action" disabled={busy} onClick={() => void checkoutRemote(branch)}>检出</button>
      <button className="branch-action danger" disabled={busy} onClick={() => removeRemote(branch)}>删除</button>
    </div>
  );

  const selectedCommit = graphCommits.find((commit) => commit.hash === graphSelected) ?? null;

  useEffect(() => {
    if (!selectedCommit) {
      setGraphDetail(null);
      setGraphDetailLoading(false);
      return;
    }
    let alive = true;
    setGraphDetailLoading(true);
    void gitCommitDetail(workspace.root, selectedCommit.hash)
      .then((result) => {
        if (!alive) return;
        setGraphDetail(result);
      })
      .catch(() => {
        if (alive) setGraphDetail({ body: '', files: [], error: '读取提交详情失败' });
      })
      .finally(() => {
        if (alive) setGraphDetailLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [workspace.root, selectedCommit?.hash]);

  const pageHead = (
    <div className="pane-head">
      <span className="pane-kicker">分支</span>
      <span className="pane-title">{formatBranch(workspace.branch)}</span>
      <span className="badge-branch"><Icon name="branchMini" size={14} strokeWidth={2} />本地 {local.length}</span>
      <span className="badge-muted">远程 {remoteBranches.length}</span>
      <span className="grow" />
      <div className="branch-mode-tabs" role="group" aria-label="分支内容">
        <button className={mode === 'graph' ? 'active' : ''} onClick={() => setMode('graph')}>分支图</button>
        <button className={mode === 'manage' ? 'active' : ''} onClick={() => setMode('manage')}>分支管理</button>
      </div>
      {mode === 'manage' && (
        <div className="branch-tabs" role="group" aria-label="分支过滤">
          <button className={filter === 'all' ? 'active' : ''} onClick={() => setFilter('all')}>全部</button>
          <button className={filter === 'local' ? 'active' : ''} onClick={() => setFilter('local')}>本地</button>
          <button className={filter === 'remote' ? 'active' : ''} onClick={() => setFilter('remote')}>远程</button>
        </div>
      )}
      <button className="icon-btn" title="刷新分支" onClick={() => void refresh()}><Icon name="refresh" /></button>
      <button className="btn btn-sm" onClick={() => openLocal()}><Icon name="branchPlus" size={12} />新建本地</button>
      <button className="btn btn-sm" onClick={openRemote} disabled={!remotes.length}><Icon name="upload" size={12} />推送为新远程</button>
    </div>
  );

  if (mode === 'graph') {
    return (
      <div className="pane branch-pane">
        {pageHead}
        <div className="branch-graph-view">
          <div className="branch-graph-split">
          <div className="branch-graph-main">
          {tagTarget && (
            <div className="tag-form">
              <Icon name="tag" size={13} />
              <span>在 <code>{shortSha(tagTarget.hash)}</code> 创建标签</span>
              <input
                autoFocus
                value={tagName}
                placeholder="例如 v1.2.0"
                onChange={(event) => setTagName(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') void createTagAtCommit();
                  if (event.key === 'Escape') setTagTarget(null);
                }}
              />
              <button className="btn btn-sm" disabled={tagBusy} onClick={() => void createTagAtCommit()}>
                {tagBusy ? <span className="spinner" /> : '创建'}
              </button>
              <button className="icon-btn" title="取消" onClick={() => setTagTarget(null)}>
                <Icon name="x" size={12} />
              </button>
            </div>
          )}
          <div className="branch-graph-top">
            <div>
              <span className="branch-graph-eyebrow">DAG</span>
              <b>全部分支</b>
              <span className="history-graph-branch"><span className="status-branch-dot" />{formatBranch(workspace.branch)}</span>
            </div>
            <span className="branch-graph-note">
              {graphCommits.length < graphTotal ? `已加载 ${graphCommits.length} / ${graphTotal}` : `共 ${graphTotal} 个提交`}
              {graphCommits.length < graphTotal && (
                <button className="link-btn graph-more" disabled={graphLoadingMore || graphLoading} onClick={loadMoreGraph}>
                  {graphLoadingMore ? '加载中…' : '加载更多'}
                </button>
              )}
            </span>
          </div>
          {graphLoading ? (
            <div className="history-graph-empty"><span className="spinner" />正在读取分支图…</div>
          ) : graphCommits.length === 0 ? (
            <div className="history-graph-empty">还没有提交，先在终端创建第一个提交。</div>
          ) : (
            <HistoryGraph
              commits={graphCommits}
              selectedHash={graphSelected}
              onSelect={(commit) => setGraphSelected(commit.hash)}
              hasMore={graphCommits.length < graphTotal}
              loadingMore={graphLoadingMore}
              onLoadMore={loadMoreGraph}
              resetKey={`branch:${workspace.branch}`}
              onContextMenu={(commit, event) => {
                setGraphSelected(commit.hash);
                setMenu({
                  x: event.clientX,
                  y: event.clientY,
                  items: [
                    {
                      label: '复制完整 SHA',
                      icon: 'copy',
                      onSelect: () => void navigator.clipboard?.writeText(commit.hash),
                    },
                    {
                      label: '在此提交新建分支…',
                      icon: 'branchPlus',
                      separatorBefore: true,
                      onSelect: () => openLocal(commit.hash),
                    },
                    {
                      label: '在此提交打标签…',
                      icon: 'tag',
                      onSelect: () => {
                        setTagName('');
                        setTagTarget(commit);
                      },
                    },
                  ],
                });
              }}
            />
          )}
          </div>
          <aside className="history-detail branch-graph-detail">
            <div className="history-detail-head">
              <span className="pane-kicker">提交详情</span>
              <span className="grow" />
              {selectedCommit && (
                <button
                  className="link-btn"
                  onClick={() => {
                    void navigator.clipboard?.writeText(selectedCommit.hash);
                    showToast('已复制完整 SHA', 'ok');
                  }}
                >
                  复制 SHA
                </button>
              )}
            </div>
            {!selectedCommit ? (
              <div className="history-detail-empty">
                <Icon name="commit" size={26} />
                <p>点击左侧节点查看提交信息、父提交与变更文件。</p>
              </div>
            ) : (
              <div className="history-detail-body">
                <h2>{selectedCommit.subject || '(无提交信息)'}</h2>
                <div className="history-refs">
                  {selectedCommit.refs.map((ref) => <RefBadge value={ref} key={ref} />)}
                </div>
                <div className="history-meta">
                  <span className="history-sha">{shortSha(selectedCommit.hash)}</span>
                  <span>{selectedCommit.author}</span>
                  <span>{formatRelative(selectedCommit.timestamp)}</span>
                </div>
                <div className="history-parents">
                  <Icon name="git" size={13} />
                  <span>父提交</span>
                  {selectedCommit.parents.length === 0 ? (
                    <em>根提交</em>
                  ) : (
                    selectedCommit.parents.map((parent) => (
                      <button
                        key={parent}
                        className="history-parent"
                        onClick={() => {
                          if (graphCommits.some((commit) => commit.hash === parent)) {
                            setGraphSelected(parent);
                          } else {
                            showToast('父提交不在当前加载范围内', 'info');
                          }
                        }}
                      >
                        {shortSha(parent)}
                      </button>
                    ))
                  )}
                </div>
                {graphDetailLoading ? (
                  <div className="history-detail-loading"><span className="spinner" />读取详情…</div>
                ) : graphDetail?.error ? (
                  <div className="history-detail-error">{graphDetail.error}</div>
                ) : (
                  <>
                    <pre className="history-message">{graphDetail?.body || '(无提交正文)'}</pre>
                    <div className="history-file-head">
                      <span>变更文件</span>
                      <span className="badge-muted">{graphDetail?.files.length ?? 0}</span>
                    </div>
                    <div className="history-files">
                      {(graphDetail?.files ?? []).map((file) => (
                        <div
                          className={`history-file${commitFile?.path === file.path ? ' on' : ''}`}
                          key={file.path}
                          role="button"
                          tabIndex={0}
                          title="查看该提交中的文件内容"
                          onClick={() => void showCommitFile(selectedCommit.hash, file.path)}
                        >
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
                      {(graphDetail?.files ?? []).length === 0 && (
                        <div className="history-file-empty">这个提交没有文件变更。</div>
                      )}
                    </div>
                    {commitFile && (
                      <div className="history-file-preview">
                        <div className="history-file-preview-head">
                          {commitFileBusy ? <span className="spinner" /> : <Icon name="file" size={12} />}
                          <span className="history-file-preview-path">{commitFile.path}</span>
                          <span className="badge-muted">{shortSha(commitFile.rev)}</span>
                          <span className="grow" />
                          <button className="icon-btn" title="关闭预览" onClick={() => setCommitFile(null)}>
                            <Icon name="x" size={12} />
                          </button>
                        </div>
                        <ReadOnlyCode text={commitFile.text} language={fileLanguage(commitFile.path)} />
                      </div>
                    )}
                  </>
                )}
              </div>
            )}
          </aside>
          </div>
          <div className="branch-graph-foot">
            {selectedCommit ? (
              <>
                <Icon name="commit" size={13} />
                <span className="branch-graph-subject">{selectedCommit.subject || '(无提交信息)'}</span>
                <span className="branch-graph-sha">{selectedCommit.hash.slice(0, 7)}</span>
              </>
            ) : null}
            <span className="grow" />
            <span className="vislite-credit">
              由
              <a
                className="vislite-link"
                href="https://oi-contrib.github.io/VISLite"
                target="_blank"
                rel="noreferrer"
                onClick={(event) => {
                  event.preventDefault();
                  void openExternal('https://oi-contrib.github.io/VISLite');
                }}
              >可视化库VISLite</a>
              提供技术支持
            </span>
          </div>
          {menu && <ContextMenu menu={menu} onClose={() => setMenu(null)} />}
        </div>
      </div>
    );
  }

  return (
    <div className="pane branch-pane">
      {pageHead}
      <div className="branch-body">
        {workspace.branch === '(detached)' && (
          <div className="branch-confirm">
            <Icon name="info" size={14} />
            <span>当前处于分离 HEAD（通常是检出了标签或提交）。直接提交不会移动任何分支，建议先切回分支。</span>
            <span className="grow" />
            {local[0] && (
              <button className="btn btn-sm" onClick={() => void switchBranch(local[0].name)}>
                切回 {local[0].name}
              </button>
            )}
          </div>
        )}

        {mergeTarget && (
          <div className="branch-confirm">
            <Icon name="branch" size={14} />
            <span>把 <b>{mergeTarget.name}</b> 合并到当前分支 <b>{formatBranch(workspace.branch)}</b>？合并要求工作区干净，冲突会自动取消。</span>
            <span className="grow" />
            <button className="btn btn-sm" onClick={() => setMergeTarget(null)} disabled={busy}>取消</button>
            <button className="btn btn-sm btn-primary" onClick={() => void performMerge()} disabled={busy}>
              {busy ? '处理中…' : '合并'}
            </button>
          </div>
        )}

        {rebaseTarget && (
          <div className="branch-confirm">
            <Icon name="branch" size={14} />
            <span>把当前分支 <b>{formatBranch(workspace.branch)}</b> 变基到 <b>{rebaseTarget.name}</b>？要求工作区干净；冲突会自动执行 <code>git rebase --abort</code> 回到变基前状态。</span>
            <span className="grow" />
            <button className="btn btn-sm" onClick={() => setRebaseTarget(null)} disabled={busy}>取消</button>
            <button className="btn btn-sm btn-primary" onClick={() => void performRebase()} disabled={busy}>
              {busy ? '处理中…' : '变基'}
            </button>
          </div>
        )}

        {pendingDelete && (
          <div className={`branch-confirm ${pendingDelete.kind === 'remote' || pendingDelete.force ? 'danger' : ''}`}>
            <Icon name={pendingDelete.kind === 'remote' ? 'cloud' : 'trash'} size={14} />
            <span>{pendingDelete.message}</span>
            <span className="grow" />
            <button className="btn btn-sm" onClick={() => setPendingDelete(null)} disabled={busy}>取消</button>
            <button className="btn btn-sm branch-danger-btn" onClick={() => void performDelete()} disabled={busy}>
              {busy ? '处理中…' : pendingDelete.force ? '强制删除' : '删除'}
            </button>
          </div>
        )}

        {renameTarget && (
          <form className="branch-form" onSubmit={(event) => void submitRename(event)}>
            <div className="branch-form-title">
              <Icon name="edit" size={14} />
              <b>重命名本地分支</b>
              <span className="grow" />
              <button type="button" className="icon-btn" onClick={() => setRenameTarget(null)}><Icon name="x" size={13} /></button>
            </div>
            <div className="branch-form-fields">
              <label>原分支<input value={renameTarget.name} readOnly /></label>
              <label>新分支名<input autoFocus value={renameName} onChange={(event) => setRenameName(event.target.value)} /></label>
              <button className="btn btn-sm btn-primary" disabled={busy}>{busy ? '处理中…' : '重命名'}</button>
            </div>
          </form>
        )}

        {form === 'local' && (
          <form className="branch-form" onSubmit={(event) => void submitLocal(event)}>
            <div className="branch-form-title">
              <Icon name="branchPlus" size={14} />
              <b>新建本地分支</b>
              <span className="grow" />
              <button type="button" className="icon-btn" onClick={() => setForm(null)}><Icon name="x" size={13} /></button>
            </div>
            <div className="branch-form-fields">
              <label>分支名<input autoFocus value={name} onChange={(event) => setName(event.target.value)} placeholder="例如 feature/login" /></label>
              <label>起点<input value={start} onChange={(event) => setStart(event.target.value)} placeholder="默认 HEAD；可填 origin/main 或 SHA" /></label>
              <label className="branch-check"><input type="checkbox" checked={checkout} onChange={(event) => setCheckout(event.target.checked)} />创建后立即切换</label>
              <button className="btn btn-sm btn-primary" disabled={busy}>{busy ? '处理中…' : '创建'}</button>
            </div>
          </form>
        )}

        {form === 'remote' && (
          <form className="branch-form" onSubmit={(event) => void submitRemote(event)}>
            <div className="branch-form-title">
              <Icon name="upload" size={14} />
              <b>推送为新远程分支</b>
              <span className="grow" />
              <button type="button" className="icon-btn" onClick={() => setForm(null)}><Icon name="x" size={13} /></button>
            </div>
            <div className="branch-form-fields">
              <label>远程<select value={remote} onChange={(event) => setRemote(event.target.value)}>
                {remotes.map((item) => <option key={item.name} value={item.name}>{item.name}</option>)}
              </select></label>
              <label>源分支<select value={source} onChange={(event) => setSource(event.target.value)}>
                {local.map((item) => <option key={item.name} value={item.name}>{item.name}</option>)}
              </select></label>
              <label>目标分支<input value={target} onChange={(event) => setTarget(event.target.value)} placeholder="远程分支名" /></label>
              <button className="btn btn-sm btn-primary" disabled={busy}>{busy ? '推送中…' : '推送'}</button>
            </div>
          </form>
        )}

        {(filter === 'all' || filter === 'local') && (
          <div className="branch-card">
            <div className="card-head"><span>本地分支</span><span className="pill">{local.length}</span></div>
            {local.map(renderLocalRow)}
            {local.length === 0 && <div className="empty-inline">还没有本地分支。</div>}
          </div>
        )}

        {(filter === 'all' || filter === 'remote') && (
          <div className="branch-card">
            <div className="card-head"><span>远程分支</span><span className="pill">{remoteBranches.length}</span></div>
            {remoteBranches.map(renderRemoteRow)}
            {remoteBranches.length === 0 && <div className="empty-inline">还没有远程分支；先 fetch 或推送一个分支。</div>}
          </div>
        )}

        <div className="note">
          <Icon name="info" size={14} />
          已接入本地分支新建 / 切换 / 合并 / 变基 / 重命名 / 删除，远程分支推送 / 检出 / 删除。合并和变基都要求工作区干净，冲突会自动取消。
        </div>
      </div>
      {menu && <ContextMenu menu={menu} onClose={() => setMenu(null)} />}
    </div>
  );
}
