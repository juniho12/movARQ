// Wordmark da marca "mov ARQ." — "mov" em gradiente azul→roxo, "ARQ." em azul.

const SIZES = {
  sm: { mov: 'text-lg', arq: 'text-[10px]' },
  md: { mov: 'text-xl', arq: 'text-xs' },
  lg: { mov: 'text-4xl', arq: 'text-base' },
};

export function Brand({
  size = 'md',
  className = '',
}: {
  size?: keyof typeof SIZES;
  className?: string;
}) {
  const s = SIZES[size];
  return (
    <div className={`flex items-baseline gap-1.5 ${className}`}>
      <span className={`brand-text font-semibold lowercase tracking-tight ${s.mov}`}>
        mov
      </span>
      <span className={`font-medium tracking-[0.25em] text-accent ${s.arq}`}>
        ARQ.
      </span>
    </div>
  );
}
