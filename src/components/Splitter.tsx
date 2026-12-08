import { useRef, useState } from 'react';

/**
 * 两个视图之间的可拖拽分隔条（VSCode 式）。
 * 拖动过程中只通过 onLive 实时写 CSS 变量，松手后才通过 onCommit 落到持久化状态，
 * 避免每帧都触发整棵树重渲染。
 *
 * 监听挂在 document 上（pointer + mouse 双保险），这样 WebView 里即使指针捕获失效，
 * 快速拖动也不会丢事件。
 */
export function Splitter({
  value,
  min,
  max,
  invert = false,
  defaultWidth,
  onLive,
  onCommit,
}: {
  value: number;
  min: number;
  max: number;
  /** 右侧面板向左拖才是变宽 */
  invert?: boolean;
  defaultWidth: number;
  onLive: (width: number) => void;
  onCommit: (width: number) => void;
}) {
  const [active, setActive] = useState(false);
  const lastDown = useRef({ time: 0, x: 0 });

  const begin = (clientX: number) => {
    const startX = clientX;
    let latest = value;
    setActive(true);
    document.body.classList.add('resizing');

    const move = (x: number) => {
      const delta = (x - startX) * (invert ? -1 : 1);
      const next = Math.round(Math.max(min, Math.min(max, value + delta)));
      if (next === latest) return;
      latest = next;
      onLive(next);
    };

    const onPointerMove = (event: PointerEvent) => move(event.clientX);
    const onMouseMove = (event: MouseEvent) => move(event.clientX);
    const stop = () => {
      document.removeEventListener('pointermove', onPointerMove);
      document.removeEventListener('mouseup', stop);
      document.removeEventListener('pointerup', stop);
      window.removeEventListener('blur', stop);
      setActive(false);
      document.body.classList.remove('resizing');
      onCommit(latest);
    };

    document.addEventListener('pointermove', onPointerMove);
    document.addEventListener('mouseup', stop);
    document.addEventListener('pointerup', stop);
    window.addEventListener('blur', stop);
  };

  return (
    <div
      className={`splitter ${active ? 'on' : ''}`}
      role="separator"
      aria-orientation="vertical"
      aria-label="拖拽调整宽度，双击恢复默认"
      title="拖拽调整宽度，双击恢复默认"
      onMouseDown={(event) => {
        if (event.button !== 0) return;
        event.preventDefault();
        // WebKit 下 mousedown 被 preventDefault 后 dblclick 不可靠，这里自己判定双击复位。
        const now = Date.now();
        const isDouble = now - lastDown.current.time < 320 && Math.abs(event.clientX - lastDown.current.x) < 5;
        lastDown.current = { time: isDouble ? 0 : now, x: event.clientX };
        if (isDouble) {
          onLive(defaultWidth);
          onCommit(defaultWidth);
          return;
        }
        begin(event.clientX);
      }}
    />
  );
}
