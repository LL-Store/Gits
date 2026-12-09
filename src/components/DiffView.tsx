import { useEffect, useMemo, useRef, useState } from 'react';
import { basicSetup } from 'codemirror';
import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { syntaxHighlighting } from '@codemirror/language';
import { Icon } from '@/components/Icon';
import { gitFileAtRev, readFile } from '@/lib/api';
import { gitsHighlight, gitsTheme } from '@/lib/editor-theme';
import { languageExtension, fileLanguage } from '@/lib/editor-language';
import { useEditorStore } from '@/stores/editor';
import { useRepoStore } from '@/stores/repo';
import { useUiStore } from '@/stores/ui';
import { parseUnified, alignLines, countRows, type DiffRow } from '@/lib/diff-lines';
import { highlightLines, lineOffsets, sliceTokens, type LineToken, type TextPart } from '@/lib/highlight-lines';

const UNDO_LIMIT = 100;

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

function renderParts(parts: TextPart[]) {
  return parts.map((part, index) => {
    if (!part.rule) return <span key={index}>{part.text}</span>;
    const { rule } = part;
    return (
      <span
        key={index}
        style={{
          color: rule.color,
          fontStyle: rule.italic ? 'italic' : undefined,
          fontWeight: rule.bold ? 600 : undefined,
          textDecoration: rule.underline ? 'underline' : undefined,
        }}
      >
        {part.text}
      </span>
    );
  });
}

/**
 * 非受控可编辑行：挂载时写入一次文本，输入过程中 React 不回写 DOM，
 * 只有外部文本变化（撤销 / 回退 / 重载）时才同步，避免光标乱跳。
 */
function EditableCode({
  text,
  staged,
  onInput,
  onKeyDown,
}: {
  text: string;
  staged: boolean;
  onInput: (text: string) => void;
  onKeyDown: (event: React.KeyboardEvent) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (el.textContent !== text) el.textContent = text;
  }, [text]);

  return (
    <div
      ref={ref}
      className={staged ? '' : 'editable'}
      contentEditable={!staged}
      suppressContentEditableWarning
      spellCheck={false}
      onInput={(event) => onInput((event.target as HTMLElement).textContent ?? '')}
      onKeyDown={onKeyDown}
    />
  );
}

interface ChangeBlock {
  /** 块首行在 rows 中的下标，用于分隔条按钮纵向对齐。 */
  start: number;
  rows: DiffRow[];
  /** 覆盖右侧时涉及的新文件行号区间（含端点）。 */
  newRange: [number, number] | null;
  /** 左侧是否有可回退的旧内容。 */
  hasOld: boolean;
}

/** 把连续的非上下文行聚合成一个改动块（对应一个 hunk 操作入口）。 */
function groupBlocks(rows: DiffRow[]): ChangeBlock[] {
  const blocks: ChangeBlock[] = [];
  let current: DiffRow[] = [];
  let start = -1;
  const flush = () => {
    if (!current.length) return;
    const newNos = current.map((r) => r.newNo).filter((n): n is number => n != null);
    const hasOld = current.some((r) => r.oldText != null);
    blocks.push({
      start,
      rows: current,
      newRange: newNos.length ? [Math.min(...newNos), Math.max(...newNos)] : null,
      hasOld,
    });
    current = [];
    start = -1;
  };
  rows.forEach((row, index) => {
    if (row.kind === 'context') {
      flush();
    } else {
      if (start < 0) start = index;
      current.push(row);
    }
  });
  flush();
  return blocks;
}

export function DiffView({ path, diff, staged }: { path: string; diff: string; staged: boolean }) {
  const workspace = useRepoStore((state) => state.workspace);
  const tabs = useEditorStore((state) => state.tabs);
  const openFile = useEditorStore((state) => state.openFile);
  const setContent = useEditorStore((state) => state.setContent);
  const save = useEditorStore((state) => state.save);
  const showToast = useUiStore((state) => state.showToast);

  const tab = tabs.find((item) => item.kind === 'file' && item.path === path) ?? null;
  const content = tab?.content ?? '';
  const language = tab?.language ?? fileLanguage(path);

  const [oldText, setOldText] = useState<string | null>(null);
  const [oldState, setOldState] = useState<'loading' | 'ok' | 'none' | 'binary'>('loading');

  // 编辑后切到本地 LCS 实时对齐；undo / redo 快照栈。
  const localAlign = useRef(false);
  const undoRef = useRef<string[]>([]);
  const redoRef = useRef<string[]>([]);

  // 输入期间冻结对齐/高亮重算，停顿后防抖刷新，避免受控回写导致光标乱跳。
  const typingRef = useRef(false);
  const flushTimer = useRef<number | undefined>(undefined);
  const [, setTick] = useState(0);
  const cachedRows = useRef<DiffRow[]>([]);


  // 确保编辑器里已经有这个文件的标签，右侧才能对照当前内容
  useEffect(() => {
    const root = workspace?.root;
    if (!root) return;
    if (tabs.some((item) => item.kind === 'file' && item.path === path)) return;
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
  }, [workspace?.root, path, openFile, tabs]);

  useEffect(() => () => window.clearTimeout(flushTimer.current), []);

  // 拉取上一版本（HEAD）内容用于左栏对照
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

  const computeRows = (): DiffRow[] => {
    if (staged) return parseUnified(diff);
    if (oldState === 'none') return alignLines('', content);
    if (oldText != null && (localAlign.current || !diff.trim())) return alignLines(oldText, content);
    return parseUnified(diff);
  };

  const rows = useMemo<DiffRow[]>(() => {
    if (typingRef.current) return cachedRows.current;
    const next = computeRows();
    cachedRows.current = next;
    return next;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [staged, diff, oldText, oldState, content, language, setTick]);

  const oldTokens = useMemo(() => (oldText != null ? highlightLines(oldText, language) : []), [oldText, language]);
  const oldRanges = useMemo(() => lineOffsets(oldText ?? ''), [oldText]);

  const stats = useMemo(() => countRows(rows), [rows]);
  const blocks = useMemo(() => groupBlocks(rows), [rows]);

  const latestContent = () =>
    useEditorStore.getState().tabs.find((item) => item.id === tab?.id)?.content ?? '';

  const scheduleFlush = () => {
    typingRef.current = true;
    window.clearTimeout(flushTimer.current);
    flushTimer.current = window.setTimeout(() => {
      typingRef.current = false;
      setTick((n) => n + 1);
    }, 500);
  };

  const pushUndo = (before: string) => {
    undoRef.current.push(before);
    if (undoRef.current.length > UNDO_LIMIT) undoRef.current.shift();
    redoRef.current = [];
  };

  const commitContent = (next: string) => {
    if (!tab) return;
    pushUndo(latestContent());
    setContent(tab.id, next);
    localAlign.current = true;
    scheduleFlush();
  };

  const updateLine = (newNo: number, text: string) => {
    if (!tab || staged) return;
    const lines = latestContent().split('\n');
    if (newNo < 1 || newNo > lines.length) return;
    lines[newNo - 1] = text;
    commitContent(lines.join('\n'));
  };

  const insertLineAfter = (newNo: number) => {
    if (!tab || staged) return;
    const lines = latestContent().split('\n');
    lines.splice(newNo, 0, '');
    commitContent(lines.join('\n'));
  };

  const undo = () => {
    if (!tab) return;
    const prev = undoRef.current.pop();
    if (prev == null) return;
    redoRef.current.push(latestContent());
    setContent(tab.id, prev);
    localAlign.current = true;
    scheduleFlush();
  };

  const redo = () => {
    if (!tab) return;
    const next = redoRef.current.pop();
    if (next == null) return;
    undoRef.current.push(latestContent());
    setContent(tab.id, next);
    localAlign.current = true;
    scheduleFlush();
  };

  /** 整 hunk 回退：以左侧旧内容为准，覆盖右侧该改动块的新行。 */
  const applyBlock = (block: ChangeBlock) => {
    if (!tab || staged || !block.hasOld || !block.newRange) return;
    const oldLines = block.rows.flatMap((r) => (r.oldText != null ? [r.oldText] : []));
    const [lo, hi] = block.newRange;
    const lines = latestContent().split('\n');
    const next = [...lines.slice(0, lo - 1), ...oldLines, ...lines.slice(hi)];
    commitContent(next.join('\n'));
  };

  const onEditorKeyDown = (event: React.KeyboardEvent, newNo: number) => {
    if (staged || !tab) return;
    const mod = event.metaKey || event.ctrlKey;
    if (mod && event.key.toLowerCase() === 'z') {
      event.preventDefault();
      if (event.shiftKey) redo();
      else undo();
      return;
    }
    if (mod && event.key.toLowerCase() === 'y') {
      event.preventDefault();
      redo();
      return;
    }
    if (event.key === 'Enter') {
      event.preventDefault();
      insertLineAfter(newNo);
      return;
    }
    if (event.key === 'Tab') {
      event.preventDefault();
      const lines = latestContent().split('\n');
      if (newNo >= 1 && newNo <= lines.length) {
        lines[newNo - 1] = `${lines[newNo - 1]}  `;
        commitContent(lines.join('\n'));
      }
    }
  };

  const renderSideCode = (
    text: string | null,
    no: number | null,
    tokens: LineToken[],
    ranges: Array<[number, number]>,
  ): TextPart[] => {
    if (text == null || no == null) return [];
    const range = ranges[no - 1];
    if (!range) return [{ text }];
    return sliceTokens(tokens, range[0], range[1], text);
  };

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

      <div className="diff-grid">
        <div className="diff-head">
          <header className="split-pane-head">
            <Icon name="history" size={13} />
            <b>上一版本</b>
            <span className="split-badge">HEAD · 只读</span>
          </header>
          <div className="diff-divider-head" />
          <header className="split-pane-head">
            <Icon name="edit" size={13} />
            <b>当前内容</b>
            {staged ? (
              <span className="split-badge">已暂存 · 只读</span>
            ) : (
              <span className="split-badge accent">可编辑</span>
            )}
            {tab?.dirty && !staged && <span className="editor-dirty" aria-label="未保存" />}
            <span className="grow" />
            {!staged && (
              <button
                className="btn btn-sm"
                disabled={!tab?.dirty}
                title="保存 ⌘S"
                onClick={() => {
                  if (!tab) return;
                  void save(tab.id);
                }}
              >
                <Icon name="check" size={12} />
                保存
              </button>
            )}
          </header>
        </div>

        <div className="diff-scroll">
          <div className="diff-col-body left">
            {oldState === 'loading' && <div className="split-note">正在读取上一版本…</div>}
            {oldState === 'none' && <div className="split-note">该文件在 HEAD 中还不存在，这是一个新文件。</div>}
            {oldState === 'binary' && <div className="split-note">二进制文件不做文本对照。</div>}
            {(oldState === 'ok' || oldState === 'none') && (
              <div className="diff-lines">
                {rows.map((row, index) => (
                  <div className={`diff-line ${row.kind}`} key={`l-${index}`}>
                    <span className="ln">
                      {row.oldNo != null && row.kind !== 'add' ? row.oldNo : ''}
                      {row.kind === 'del' || row.kind === 'replace' ? <i className="ln-mark del">-</i> : null}
                    </span>
                    <div className="code">{renderParts(renderSideCode(row.oldText, row.oldNo, oldTokens, oldRanges))}</div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="diff-divider-track">
            {!staged &&
              blocks.map((block, index) =>
                block.hasOld && block.newRange ? (
                  <button
                    key={`b-${index}`}
                    className="hunk-arrow"
                    style={{ top: 7 + block.start * 22 }}
                    title="用左侧旧内容覆盖此处改动"
                    onClick={() => applyBlock(block)}
                  >
                    <Icon name="chev" size={13} />
                  </button>
                ) : null,
              )}
          </div>

          <div className="diff-col-body right">
            {tab ? (
              <div className="diff-lines">
                {rows.map((row, index) => (
                  <div className={`diff-line ${row.kind}`} key={`r-${index}`}>
                    <span className="ln">
                      {row.newNo != null && row.kind !== 'del' ? row.newNo : ''}
                      {row.kind === 'add' || row.kind === 'replace' ? <i className="ln-mark add">+</i> : null}
                    </span>
                    {row.newText != null && row.newNo != null ? (
                      <div className="code">
                        <EditableCode
                          text={row.newText}
                          staged={staged}
                          onInput={(text) => updateLine(row.newNo!, text)}
                          onKeyDown={(event) => onEditorKeyDown(event, row.newNo!)}
                        />
                      </div>
                    ) : (
                      <div className="code" />
                    )}
                  </div>
                ))}
              </div>
            ) : (
              <div className="split-note">正在打开文件…</div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
