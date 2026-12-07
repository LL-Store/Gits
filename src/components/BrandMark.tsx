/**
 * Gits 品牌标记：单个几何 G。
 * 只保留大开口圆环、右侧竖笔与长横杠，去掉所有装饰节点；
 * 颜色跟随主题的 --brand-ink，在浅色标题栏与深色窗口中都能保持足够对比。
 */
export function BrandMark({ size = 20 }: { size?: number }) {
  return (
    <svg
      className="brand-mark"
      width={size}
      height={size}
      viewBox="0 0 1024 1024"
      role="img"
      aria-label="Gits"
      stroke="none"
    >
      <path
        d="M745 279 A330 330 0 1 0 745 745 L745 560 L512 560"
        fill="none"
        strokeWidth="140"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
