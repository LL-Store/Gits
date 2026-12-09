import { useEffect, useMemo, useRef, useState } from 'react';
import { Icon } from '@/components/Icon';
import { COMMANDS } from '@/lib/commands';
import { useEditorStore } from '@/stores/editor';
import { useUiStore } from '@/stores/ui';

interface PaletteItem {
  id: string;
  title: string;
  menu: string;
  keys?: string;
  detail?: string;
  run: () => void | Promise<void>;
}

export function CommandPalette() {
  const open = useUiStore((state) => state.paletteOpen);
  const setOpen = useUiStore((state) => state.setPaletteOpen);
  const tabs = useEditorStore((state) => state.tabs);
  const activate = useEditorStore((state) => state.activate);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);

  const items = useMemo<PaletteItem[]>(() => {
    const fileItems = tabs
      .filter((tab) => tab.kind === 'file')
      .map((tab) => ({
        id: `tab.${tab.id}`,
        title: `打开文件: ${tab.title}`,
        menu: '文件',
        detail: tab.path,
        run: () => activate(tab.id),
      }));
    const commands = COMMANDS.map((command) => ({
      id: command.id,
      title: command.title,
      menu: command.menu,
      keys: command.keys,
      detail: command.detail,
      run: command.run,
    }));
    return [...commands, ...fileItems];
  }, [tabs, activate]);

  const filtered = useMemo(() => {
    const value = query.trim().toLowerCase();
    if (!value) return items;
    return items.filter((item) =>
      `${item.title} ${item.menu} ${item.detail ?? ''} ${item.id} ${item.keys ?? ''}`
        .toLowerCase()
        .includes(value),
    );
  }, [items, query]);

  useEffect(() => {
    if (!open) return;
    setQuery('');
    setActive(0);
    window.setTimeout(() => inputRef.current?.focus(), 20);
  }, [open]);

  useEffect(() => {
    setActive(0);
  }, [query]);

  useEffect(() => {
    const node = listRef.current?.querySelector<HTMLElement>(`[data-index="${active}"]`);
    node?.scrollIntoView({ block: 'nearest' });
  }, [active]);

  if (!open) return null;

  const close = () => setOpen(false);
  const execute = (item?: PaletteItem) => {
    if (!item) return;
    close();
    void item.run();
  };

  return (
    <div className="palette-mask" onMouseDown={close}>
      <div className="palette" onMouseDown={(event) => event.stopPropagation()}>
        <div className="palette-search">
          <Icon name="search" size={15} />
          <input
            ref={inputRef}
            value={query}
            placeholder="输入命令、文件名或快捷键…"
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Escape') {
                event.preventDefault();
                close();
              } else if (event.key === 'ArrowDown') {
                event.preventDefault();
                setActive((index) => Math.min(filtered.length - 1, index + 1));
              } else if (event.key === 'ArrowUp') {
                event.preventDefault();
                setActive((index) => Math.max(0, index - 1));
              } else if (event.key === 'Enter') {
                event.preventDefault();
                execute(filtered[active]);
              }
            }}
          />
          <kbd className="palette-esc">esc</kbd>
        </div>
        <div className="palette-list" ref={listRef}>
          {filtered.map((item, index) => (
            <button
              key={item.id}
              data-index={index}
              className={`palette-item ${index === active ? 'on' : ''}`}
              onMouseEnter={() => setActive(index)}
              onClick={() => execute(item)}
            >
              <span className="palette-icon"><Icon name={item.id.startsWith('tab.') ? 'file' : ({ 文件: 'file', 编辑: 'edit', 视图: 'graph', 仓库: 'branch', 帮助: 'book' } as Record<string, string>)[item.menu] ?? 'file'} size={14} /></span>
              <span className="palette-copy">
                <b>{item.title}</b>
                <span>{item.menu}{item.detail ? ` · ${item.detail}` : ''}</span>
              </span>
              {item.keys && <kbd>{item.keys}</kbd>}
            </button>
          ))}
          {!filtered.length && <div className="palette-empty">没有匹配的命令</div>}
        </div>
        <div className="palette-foot">
          <span>↑↓ 选择</span><span>↵ 执行</span><span>esc 关闭</span>
          <span className="grow" />
          <span>{filtered.length} 个结果</span>
        </div>
      </div>
    </div>
  );
}
