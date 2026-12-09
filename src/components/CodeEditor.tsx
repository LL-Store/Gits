import { useEffect, useRef, useState } from 'react';
import { basicSetup } from 'codemirror';
import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { syntaxHighlighting } from '@codemirror/language';
import { gitsHighlight, gitsTheme } from '@/lib/editor-theme';
import { Icon } from '@/components/Icon';
import { formatBytes, revealInFinder } from '@/lib/file-actions';
import { languageExtension, languageLabel } from '@/lib/editor-language';
import type { EditorTab } from '@/stores/editor';
import { useEditorStore } from '@/stores/editor';
import { useUiStore } from '@/stores/ui';
import { DocPreview, docKindOf } from '@/components/DocPreview';

function ImagePreview({ tab }: { tab: EditorTab }) {
  const [dimensions, setDimensions] = useState<{ width: number; height: number } | null>(null);
  return (
    <div className="image-preview">
      <div className="image-preview-stage">
        <img
          src={tab.preview ?? ''}
          alt={tab.title}
          onLoad={(event) => {
            const image = event.currentTarget;
            setDimensions({ width: image.naturalWidth, height: image.naturalHeight });
          }}
        />
      </div>
      <div className="editor-status image-status">
        <span><Icon name="image" size={12} />{tab.mime ?? '图片'}</span>
        <span>{formatBytes(tab.size)}</span>
        {dimensions && <span>{dimensions.width} × {dimensions.height}</span>}
        <span className="grow" />
        <button className="status-action" onClick={() => void revealInFinder(tab.root, tab.path)}>
          <Icon name="folderOpen" size={13} />
          在 Finder 中显示
        </button>
      </div>
    </div>
  );
}

export function CodeEditor({
  tab,
  onChange,
  onSave,
  onReload,
  active = true,
  previewDisabled = false,
}: {
  tab: EditorTab;
  active?: boolean;
  onChange: (content: string) => void;
  onSave: (force?: boolean) => void;
  onReload: () => void;
  /** 禁用文档预览（如差异对比场景）：强制纯编辑，不渲染预览栏与切换按钮。 */
  previewDisabled?: boolean;
}) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const viewRef = useRef<EditorView | null>(null);
  const onChangeRef = useRef(onChange);

  const [cursor, setCursor] = useState({ line: 1, col: 1 });
  const docKind = docKindOf(tab.path);
  const [mode, setMode] = useState<'edit' | 'split' | 'preview'>('edit');
  const effectiveMode = previewDisabled ? 'edit' : mode;
  const [ratio, setRatio] = useState(50);
  const splitRef = useRef<HTMLDivElement | null>(null);
  const previewRef = useRef<HTMLDivElement | null>(null);
  const scrollLock = useRef<'cm' | 'preview' | null>(null);
  const unlockTimer = useRef<number | undefined>(undefined);
  onChangeRef.current = onChange;

  // 文档类文件默认纯编辑，不自动打开预览；需要时再手动切到分栏或预览。
  useEffect(() => {
    setMode('edit');
  }, [tab.id, docKind]);


  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const state = EditorState.create({
      doc: tab.content,
      extensions: [
        basicSetup,
        gitsTheme,
        syntaxHighlighting(gitsHighlight),
        languageExtension(tab.language),
        EditorView.lineWrapping,
        EditorState.tabSize.of(2),
        EditorView.updateListener.of((update) => {
          if (update.docChanged) {
            onChangeRef.current(update.state.doc.toString());
          }
          if (update.selectionSet || update.docChanged) {
            const head = update.state.selection.main.head;
            const line = update.state.doc.lineAt(head);
            setCursor({ line: line.number, col: head - line.from + 1 });
          }
        }),
      ],
    });
    const view = new EditorView({ state, parent: host });
    viewRef.current = view;
    if (active) view.focus();
    return () => {
      view.destroy();
      viewRef.current = null;
    };
  }, [tab.id, tab.revision]);

  useEffect(() => {
    if (active) viewRef.current?.focus();
  }, [active]);

  // Markdown 双栏：编辑区与预览按滚动进度纵向联动，滚动时刻保持对齐。
  useEffect(() => {
    if (docKind !== 'markdown' || mode === 'edit') return;
    const cmScroll = viewRef.current?.scrollDOM;
    const preview = previewRef.current;
    if (!cmScroll || !preview) return;

    const progress = (el: HTMLElement) => {
      const max = el.scrollHeight - el.clientHeight;
      return max > 0 ? el.scrollTop / max : 0;
    };
    const link = (src: HTMLElement, dst: HTMLElement, source: 'cm' | 'preview') => {
      // 单一来源锁：一侧正在滚动（含惯性）期间，忽略另一侧回传的滚动事件，
      // 避免两侧互相推送造成松开后仍来回自滚。
      if (scrollLock.current && scrollLock.current !== source) return;
      scrollLock.current = source;
      const p = progress(src);
      const dstMax = dst.scrollHeight - dst.clientHeight;
      dst.scrollTop = p * dstMax;
      window.clearTimeout(unlockTimer.current);
      unlockTimer.current = window.setTimeout(() => {
        scrollLock.current = null;
      }, 120);
    };
    const onCm = () => link(cmScroll, preview, 'cm');
    const onPreview = () => link(preview, cmScroll, 'preview');
    cmScroll.addEventListener('scroll', onCm);
    preview.addEventListener('scroll', onPreview);
    // 双栏刚出现时先按编辑区当前进度对齐一次，避免两侧起始位置错位。
    const raf = window.requestAnimationFrame(onCm);
    return () => {
      window.cancelAnimationFrame(raf);
      window.clearTimeout(unlockTimer.current);
      cmScroll.removeEventListener('scroll', onCm);
      preview.removeEventListener('scroll', onPreview);
    };
  }, [docKind, mode, tab.id]);

  // 搜索结果跳转：等编辑器挂载好再滚到目标行
  const jump = useEditorStore((state) => state.jump);
  useEffect(() => {
    if (!jump || tab.kind !== 'file' || jump.path !== tab.path) return;
    const view = viewRef.current;
    if (!view) return;
    const total = view.state.doc.lines;
    const line = Math.min(Math.max(1, jump.line), total);
    const info = view.state.doc.line(line);
    view.dispatch({
      selection: { anchor: info.from },
      effects: EditorView.scrollIntoView(info.from, { y: 'center' }),
    });
    view.focus();
    useEditorStore.getState().clearJump();
  }, [jump, tab.kind, tab.path]);

  if (tab.preview) {
    return <ImagePreview tab={tab} />;
  }

  if (tab.binary) {
    return (
      <div className="empty-main">
        <Icon name="file" size={28} />
        <b>二进制文件</b>
        <p>{tab.mime ? `${tab.mime} · ${formatBytes(tab.size)}` : formatBytes(tab.size)}。二进制内容不在文本编辑器中打开。</p>
        <button className="btn btn-sm" onClick={() => void revealInFinder(tab.root, tab.path)}>
          <Icon name="folderOpen" size={14} />
          在 Finder 中显示
        </button>
      </div>
    );
  }

  if (tab.tooLarge) {
    return (
      <div className="empty-main">
        <Icon name="warn" size={28} />
        <b>文件较大</b>
        <p>{formatBytes(tab.size)}。为避免卡顿，只显示文件信息；请用外部编辑器处理。</p>
        <button className="btn btn-sm" onClick={() => void revealInFinder(tab.root, tab.path)}>
          <Icon name="folderOpen" size={14} />
          在 Finder 中显示
        </button>
      </div>
    );
  }

  return (
    <div className={`code-editor${docKind ? ` has-preview mode-${mode}` : ''}`}>
      {tab.externalChanged && (
        <div className="editor-conflict">
          <Icon name="warn" size={14} />
          <span>磁盘上的文件已被外部修改，当前编辑内容尚未保存。</span>
          <span className="grow" />
          <button
            className="btn btn-sm"
            onClick={() => {
              if (!tab.dirty) {
                onReload();
                return;
              }
              useUiStore.getState().requestConfirm({
                title: '重新加载磁盘版本？',
                message: `“${tab.title}”有未保存的修改，重新加载会丢弃这些修改。`,
                confirmLabel: '放弃修改并重新加载',
                danger: true,
                onConfirm: () => {
                  useUiStore.getState().closeConfirm();
                  onReload();
                },
              });
            }}
          >重新加载</button>
          <button className="btn btn-sm btn-primary" onClick={() => onSave(true)}>覆盖保存</button>
        </div>
      )}
      <div
        className="editor-split"
        ref={splitRef}
        style={docKind && effectiveMode === 'split' ? { gridTemplateColumns: `${ratio}% 1fr` } : undefined}
      >
        <div className="editor-host" ref={hostRef} style={docKind && effectiveMode === 'preview' ? { display: 'none' } : undefined} />
        {docKind && effectiveMode !== 'edit' && (
          <DocPreview kind={docKind} content={tab.content} path={tab.path} bodyRef={previewRef} />
        )}
        {docKind && effectiveMode === 'split' && (
          <div
            className="editor-vsplit"
            role="separator"
            aria-orientation="vertical"
            title="拖动调整编辑与预览宽度（双击恢复 1:1）"
            onPointerDown={(event) => {
              const box = splitRef.current;
              if (!box) return;
              const rect = box.getBoundingClientRect();
              const move = (e: PointerEvent) => {
                setRatio(Math.min(80, Math.max(20, ((e.clientX - rect.left) / rect.width) * 100)));
              };
              const up = () => {
                document.removeEventListener('pointermove', move);
                document.removeEventListener('pointerup', up);
                document.body.classList.remove('resizing-v');
              };
              document.body.classList.add('resizing-v');
              document.addEventListener('pointermove', move);
              document.addEventListener('pointerup', up);
              event.preventDefault();
            }}
            onDoubleClick={() => setRatio(50)}
          />
        )}
      </div>
      <div className="editor-status">
        <span><Icon name="code" size={12} />{languageLabel(tab.language)}</span>
        <span>UTF-8</span>
        <span>空格 2</span>
        <span className="grow" />
        {docKind && !previewDisabled && (
          <div className="view-switch" role="group" aria-label="显示方式">
            <button
              className={mode === 'edit' ? 'on' : ''}
              title="只看源码"
              onClick={() => setMode('edit')}
            >编辑</button>
            <button
              className={mode === 'split' ? 'on' : ''}
              title="左编辑右预览"
              onClick={() => setMode('split')}
            >分栏</button>
            <button
              className={mode === 'preview' ? 'on' : ''}
              title="只看预览"
              onClick={() => setMode('preview')}
            >预览</button>
          </div>
        )}
        <span>Ln {cursor.line}, Col {cursor.col}</span>
      </div>
    </div>
  );
}
