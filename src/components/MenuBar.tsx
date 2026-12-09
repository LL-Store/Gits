import { useEffect, useRef, useState } from 'react';
import { Icon } from '@/components/Icon';
import { commandsForMenu, MENU_NAMES, type AppCommand } from '@/lib/commands';
import { useUiStore } from '@/stores/ui';

export function MenuBar({ inline = false }: { inline?: boolean }) {
  const setPaletteOpen = useUiStore((state) => state.setPaletteOpen);
  const [open, setOpen] = useState<string | null>(null);
  const rootRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    const onDown = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(null);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(null);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, []);

  const run = (command: AppCommand) => {
    setOpen(null);
    void command.run();
  };

  return (
    <nav className={`menubar${inline ? ' inline' : ''}`} ref={rootRef} aria-label="应用菜单">
      {MENU_NAMES.map((menu) => (
        <div className="menu-wrap" key={menu}>
          <button
            className={`menu-trigger ${open === menu ? 'on' : ''}`}
            onClick={() => setOpen((current) => (current === menu ? null : menu))}
            // 已经有菜单展开时，鼠标移到别的一级菜单就直接切换，不必再点一次
            onMouseEnter={() => setOpen((current) => (current && current !== menu ? menu : current))}
          >
            {menu}
          </button>
          {open === menu && (
            <div className="menu-pop" role="menu">
              {commandsForMenu(menu).map((command) => (
                <button key={command.id} className="menu-pop-item" role="menuitem" onClick={() => run(command)}>
                  <span className="menu-pop-title">{command.title}</span>
                  {command.keys && <span className="menu-pop-key">{command.keys}</span>}
                </button>
              ))}
            </div>
          )}
        </div>
      ))}
      <span className="grow" />
      <button className="cmd-hint" title="打开命令面板（⌘⇧P）" onClick={() => setPaletteOpen(true)}>
        <Icon name="search" size={11} />
        <span>命令面板</span>
        <kbd>⌘⇧P</kbd>
      </button>
    </nav>
  );
}

