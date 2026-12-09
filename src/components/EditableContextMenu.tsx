import { useEffect, useState } from 'react';
import { ContextMenu, type ContextMenuState } from '@/components/ContextMenu';
import { readClipboardText, writeClipboardText } from '@/lib/api';

type Editable = HTMLInputElement | HTMLTextAreaElement | HTMLElement;

const EDITABLE = 'input, textarea, [contenteditable="true"]';

function isField(el: Editable): el is HTMLInputElement | HTMLTextAreaElement {
  return el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement;
}

function readOnly(el: Editable) {
  if (isField(el)) return el.readOnly || el.disabled;
  return el.getAttribute('contenteditable') === 'false';
}

function selectionOf(el: Editable) {
  if (isField(el)) {
    const start = el.selectionStart ?? 0;
    return { start, end: el.selectionEnd ?? start, text: el.value.slice(start, el.selectionEnd ?? start) };
  }
  const sel = window.getSelection();
  return { start: 0, end: 0, text: sel && !sel.isCollapsed ? sel.toString() : '' };
}

function notify(el: HTMLInputElement | HTMLTextAreaElement) {
  el.dispatchEvent(new Event('input', { bubbles: true }));
}

async function copy(el: Editable) {
  const { text } = selectionOf(el);
  if (!text) return;
  await writeClipboardText(text);
}

async function cut(el: Editable) {
  const { start, end, text } = selectionOf(el);
  if (!text) return;
  await copy(el);
  if (isField(el)) {
    el.setRangeText('', start, end, 'end');
    notify(el);
  } else {
    document.execCommand('delete');
  }
}

async function paste(el: Editable) {
  const text = await readClipboardText();
  if (!text) return;
  if (isField(el)) {
    const start = el.selectionStart ?? el.value.length;
    const end = el.selectionEnd ?? start;
    el.setRangeText(text, start, end, 'end');
    notify(el);
  } else {
    document.execCommand('insertText', false, text);
  }
}

function selectAll(el: Editable) {
  if (isField(el)) {
    el.select();
    return;
  }
  const range = document.createRange();
  range.selectNodeContents(el);
  const sel = window.getSelection();
  sel?.removeAllRanges();
  sel?.addRange(range);
}

export function EditableContextMenu() {
  const [menu, setMenu] = useState<(ContextMenuState & { el: Editable }) | null>(null);

  useEffect(() => {
    const onContextMenu = (event: MouseEvent) => {
      const target = event.target;
      if (!(target instanceof Element)) return;
      const hit = target.closest(EDITABLE);
      if (!(hit instanceof HTMLElement)) return;
      event.preventDefault();
      const el = hit as Editable;
      if (isField(el)) el.focus({ preventScroll: true });
      const locked = readOnly(el);
      const selected = !!selectionOf(el).text;
      setMenu({
        x: event.clientX,
        y: event.clientY,
        el,
        items: [
          { label: '剪切', icon: 'copy', disabled: locked || !selected, onSelect: () => void cut(el) },
          { label: '复制', icon: 'copy', disabled: !selected, onSelect: () => void copy(el) },
          { label: '粘贴', icon: 'file', disabled: locked, onSelect: () => void paste(el) },
          { label: '全选', icon: 'check', separatorBefore: true, onSelect: () => selectAll(el) },
        ],
      });
    };
    document.addEventListener('contextmenu', onContextMenu);
    return () => document.removeEventListener('contextmenu', onContextMenu);
  }, []);

  if (!menu) return null;
  return <ContextMenu menu={menu} onClose={() => setMenu(null)} />;
}
