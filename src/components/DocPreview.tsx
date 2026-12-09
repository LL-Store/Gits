import { useEffect, useMemo, useRef, type Ref } from 'react';
import MarkdownIt from 'markdown-it';
import DOMPurify from 'dompurify';
import { Icon } from '@/components/Icon';

/** 能「编辑 + 预览」的文档类型，其他文件仍然只是纯文本 */
export type DocKind = 'markdown' | 'svg' | 'html' | null;

export function docKindOf(path: string): DocKind {
  const name = path.split('/').pop()?.toLowerCase() ?? '';
  const ext = name.includes('.') ? name.split('.').pop() ?? '' : '';
  if (ext === 'md' || ext === 'markdown' || name === 'readme') return 'markdown';
  if (ext === 'svg') return 'svg';
  if (ext === 'html' || ext === 'htm') return 'html';
  return null;
}

export const DOC_KIND_LABEL: Record<Exclude<DocKind, null>, string> = {
  markdown: 'Markdown',
  svg: 'SVG',
  html: 'HTML',
};

const md = new MarkdownIt({
  html: true,
  linkify: true,
  breaks: false,
  typographer: false,
});

// 预览里的外链一律新窗口打开，避免把整个应用导航走
const defaultLinkOpen =
  md.renderer.rules.link_open ??
  ((tokens, index, options, _env, self) => self.renderToken(tokens, index, options));
md.renderer.rules.link_open = (tokens, index, options, env, self) => {
  tokens[index].attrSet('target', '_blank');
  tokens[index].attrSet('rel', 'noreferrer noopener');
  return defaultLinkOpen(tokens, index, options, env, self);
};

export function DocPreview({
  kind,
  content,
  path,
  scrollSync = true,
  bodyRef,
}: {
  kind: Exclude<DocKind, null>;
  content: string;
  path: string;
  scrollSync?: boolean;
  bodyRef?: Ref<HTMLDivElement>;
}) {
  const hostRef = useRef<HTMLDivElement | null>(null);

  const html = useMemo(() => {
    if (kind === 'markdown') {
      return DOMPurify.sanitize(md.render(content), { ADD_ATTR: ['target'] });
    }
    // SVG / HTML 走 iframe 沙箱，脚本不会执行，也不会污染主文档样式
    return '';
  }, [kind, content]);

  useEffect(() => {
    const host = hostRef.current;
    if (!host || kind === 'markdown') return;
    host.innerHTML = '';
    const frame = document.createElement('iframe');
    frame.className = 'doc-frame';
    frame.setAttribute('sandbox', '');
    frame.setAttribute('title', `${path} 预览`);
    frame.srcdoc =
      kind === 'svg'
        ? `<!doctype html><html><head><meta charset="utf-8"><style>html,body{margin:0;height:100%;display:grid;place-items:center;background:transparent}svg{max-width:100%;max-height:100%}</style></head><body>${content}</body></html>`
        : content;
    host.appendChild(frame);
    return () => {
      frame.remove();
    };
  }, [kind, content, path]);

  if (kind === 'markdown') {
    return (
      <div className={`doc-preview markdown-body${scrollSync ? '' : ' no-sync'}`}>
        <div className="doc-scroll" ref={bodyRef} dangerouslySetInnerHTML={{ __html: html }} />
      </div>
    );
  }

  return (
    <div className={`doc-preview frame-body${scrollSync ? '' : ' no-sync'}`}>
      <div className="doc-scroll" ref={hostRef} />
      <div className="doc-frame-note">
        <Icon name="info" size={11} />
        沙箱预览 · 脚本不执行
      </div>
    </div>
  );
}
