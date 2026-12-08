import { useEffect, useMemo, useRef, useState } from 'react';
import { basicSetup } from 'codemirror';
import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { syntaxHighlighting } from '@codemirror/language';
import { CodeEditor } from '@/components/CodeEditor';
import { Icon } from '@/components/Icon';
import { gitDiff, gitFileAtRev, readFile } from '@/lib/api';
import { gitsHighlight, gitsTheme } from '@/lib/editor-theme';
import { languageExtension } from '@/lib/editor-language';
import { useEditorStore } from '@/stores/editor';
import { useRepoStore } from '@/stores/repo';
import { useUiStore } from '@/stores/ui';

/** 只读的旧版本视图：与右侧编辑器共用主题，看起来是同一个编辑器。 */
export function ReadOnlyCode({ text, language }: { text: string; language: string }) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const view = new EditorView({
      state: EditorState.create({
        doc: text,
        extensions: [
          basicSetup,
          gitsTheme,
          syntaxHighlighting(gitsHighlight),
          languageExtension(language),
          EditorView.editable.of(false),
          EditorState.readOnly.of(true),
          EditorView.lineWrapping,
          EditorState.tabSize.of(2),
        ],
      }),
      parent: host,
    });
    return () => view.destroy();
  }, [text, language]);
  return <div className="editor-host readonly-host" ref={hostRef} />;
}

function countStats(text: string) {
  let add = 0;
  let del = 0;
  for (const line of text.split('\n')) {
    if (line.startsWith('+') && !line.startsWith('+++')) add += 1;
    else if (line.startsWith('-') && !line.startsWith('---')) del += 1;
  }
  return { add, del };
}

export function DiffView({ path, diff }: { path: string; diff: string }) {
  const workspace = useRepoStore((state) => state.workspace);
  const openFile = useEditorStore((state) => state.openFile);
  const setContent = useEditorStore((state) => state.setContent);
  const save = useEditorStore((state) => state.save);
  const reload = useEditorStore((state) => state.reload);
  const tab = useEditorStore((state) => state.tabs.find((item) => item.kind === 'file' && item.path === path) ?? null);
  const showToast = useUiStore((state) => state.showToast);

  const [oldText, setOldText] = useState<string | null>(null);
  const [oldState, setOldState] = useState<'loading' | 'ok' | 'none' | 'binary'>('loading');
  const [rawDiff, setRawDiff] = useState(diff);
  const [ratio, setRatio] = useState(0.5);
  const bodyRef = useRef<HTMLDivElement | null>(null);
  const leftRef = useRef<HTMLDivElement | null>(null);
  const rightRef = useRef<HTMLDivElement | null>(null);
  const dragging = useRef(false);
  const ratioRef = useRef(ratio);
  ratioRef.current = ratio;

  useEffect(() => setRawDiff(diff), [diff]);

  // 确保编辑器里已经有这个文件的标签，右侧才能直接编辑
  useEffect(() => {
    const root = workspace?.root;
    if (!root) return;
    if (useEditorStore.getState().tabs.some((item) => item.kind === 'file' && item.path === path)) return;
    let cancelled = false;
    void (async () => {
      try {
        const file = await readFile(root, path);
        if (!cancelled) openFile(file, root);
      } catch {
        /* 打开失败时右侧会显示空状态 */
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [workspace?.root, path, openFile]);

  // 拉取上一版本（HEAD）内容用于左栏只读对照
  useEffect(() => {
    const root = workspace?.root;
    if (!root) return;
    let cancelled = false;
    setOldState('loading');
    setOldText(null);
    void (async () => {
      const result = await gitFileAtRev(root, path, 'HEAD');
      if (cancelled) return;
      if (!result.ok) {
        setOldState('none');
        return;
      }
      if (result.stdout.includes('\u0000')) {
        setOldState('binary');
        return;
      }
      setOldText(result.stdout);
      setOldState('ok');
    })();
    return () => {
      cancelled = true;
    };
  }, [workspace?.root, path]);

  // 两侧滚动按比例联动，近似 VSCode 的对比滚动。
  // 用 document 捕获阶段监听 scroll：两栏编辑器都是异步挂载的，直接拿节点绑定容易错过时机。
  useEffect(() => {
    let lock = false;
    const onScroll = (event: Event) => {
      const target = event.target as HTMLElement | null;
      if (!target || !target.classList || !target.classList.contains('cm-scroller')) return;
      const left = leftRef.current;
      const right = rightRef.current;
      if (!left || !right || lock) return;
      const from = left.contains(target) ? left : right.contains(target) ? right : null;
      if (!from) return;
      const to = from === left ? right : left;
      const scroller = to.querySelector<HTMLElement>('.cm-scroller');
      if (!scroller) return;
      const fromMax = target.scrollHeight - target.clientHeight;
      const toMax = scroller.scrollHeight - scroller.clientHeight;
      if (fromMax <= 0 || toMax <= 0) return;
      lock = true;
      scroller.scrollTop = (target.scrollTop / fromMax) * toMax;
      window.setTimeout(() => {
        lock = false;
      }, 40);
    };
    document.addEventListener('scroll', onScroll, true);
    return () => document.removeEventListener('scroll', onScroll, true);
  }, [tab?.id]);

  const stats = useMemo(() => countStats(rawDiff), [rawDiff]);

  const refreshStats = async () => {
    const root = workspace?.root;
    if (!root) return;
    const result = await gitDiff(root, path, false);
    if (result.ok) setRawDiff(result.stdout);
  };

  const setSplit = (next: number) => setRatio(Math.min(0.8, Math.max(0.2, next)));

  return (
    <div className="pane diff-pane split-diff">
      <div className="pane-head">
        <span className="pane-kicker">差异</span>
        <span className="pane-title">{path}</span>
        <span className="diff-stat add">+{stats.add}</span>
        <span className="diff-stat del">-{stats.del}</span>
        <span className="grow" />
        <button
          className="icon-btn"
          title="复制路径"
          onClick={() => {
            void navigator.clipboard?.writeText(path);
            showToast('已复制路径', 'ok');
          }}
        >
          <Icon name="copy" size={14} />
        </button>
      </div>

      <div
        className="split-body"
        ref={bodyRef}
        style={{ gridTemplateColumns: `${ratio}fr 7px ${1 - ratio}fr` }}
      >
        <section className="split-pane" ref={leftRef}>
          <header className="split-pane-head">
            <Icon name="history" size={13} />
            <b>上一版本</b>
            <span className="split-badge">HEAD · 只读</span>
            <span className="grow" />
            <span className="split-hint">上一版本内容仅供对照</span>
          </header>
          <div className="split-pane-body">
            {oldState === 'loading' && <div className="split-note">正在读取上一版本…</div>}
            {oldState === 'none' && <div className="split-note">该文件在 HEAD 中还不存在，这是一个新文件。</div>}
            {oldState === 'binary' && <div className="split-note">二进制文件不做文本对照。</div>}
            {oldState === 'ok' && oldText !== null && (
              <>
                <ReadOnlyCode text={oldText} language={tab?.language ?? 'text'} />
                <div className="editor-status">
                  <span>{tab?.language === 'markdown' ? 'Markdown' : '上一版本'} · 只读</span>
                  <span>{oldText ? oldText.split('\n').length : 0} 行</span>
                  <span className="grow" />
                  <span>不可编辑</span>
                </div>
              </>
            )}
          </div>
        </section>

        <div
          className="split-divider"
          role="separator"
          aria-orientation="vertical"
          title="拖拽调整左右比例，双击恢复各半"
          onPointerDown={(event) => {
            if (event.button !== 0) return;
            event.preventDefault();
            event.currentTarget.setPointerCapture(event.pointerId);
            dragging.current = true;
          }}
          onPointerMove={(event) => {
            if (!dragging.current) return;
            const rect = bodyRef.current?.getBoundingClientRect();
            if (!rect) return;
            setSplit((event.clientX - rect.left) / rect.width);
          }}
          onPointerUp={(event) => {
            if (!dragging.current) return;
            dragging.current = false;
            event.currentTarget.releasePointerCapture(event.pointerId);
          }}
          onDoubleClick={() => setSplit(0.5)}
        >
          <span />
        </div>

        <section className="split-pane" ref={rightRef}>
          <header className="split-pane-head">
            <Icon name="edit" size={13} />
            <b>当前内容</b>
            <span className="split-badge accent">可编辑</span>
            {tab?.dirty && <span className="editor-dirty" aria-label="未保存" />}
            <span className="grow" />
            <button
              className="btn btn-sm"
              disabled={!tab?.dirty}
              title="保存 ⌘S"
              onClick={() => {
                if (!tab) return;
                void save(tab.id).then((done) => {
                  if (done) void refreshStats();
                });
              }}
            >
              <Icon name="check" size={12} />
              保存
            </button>
          </header>
          <div className="split-pane-body">
            {tab ? (
              <CodeEditor
                tab={tab}
                active={false}
                onChange={(content) => setContent(tab.id, content)}
                onSave={(force) => {
                  void save(tab.id, force).then((done) => {
                    if (done) void refreshStats();
                  });
                }}
                onReload={() => void reload(tab.id)}
              />
            ) : (
              <div className="split-note">正在打开文件…</div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
