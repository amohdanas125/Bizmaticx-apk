/* eslint-disable @next/next/no-img-element */
export function BrandLogo({
  size = 'md',
  tone = 'dark',
  compact = false,
}: {
  size?: 'sm' | 'md' | 'lg';
  tone?: 'dark' | 'light';
  compact?: boolean;
}) {
  const iconBox = size === 'sm' ? 'h-8 w-8 rounded-xl' : size === 'lg' ? 'h-11 w-11 rounded-2xl' : 'h-9 w-9 rounded-xl';
  const imgSize = size === 'sm' ? 'h-6 w-6' : size === 'lg' ? 'h-8 w-8' : 'h-7 w-7';
  const textColor = tone === 'light' ? 'bmx-on-accent-text' : 'text-[var(--bmx-ink)]';
  const subColor = tone === 'light' ? 'bmx-on-accent-muted' : 'text-[var(--bmx-accent-ink)]';

  return (
    <div className="inline-flex items-center gap-2.5">
      <div
        data-bmx-solid="true"
        className={`relative flex ${iconBox} shrink-0 items-center justify-center bg-white shadow-sm ring-1 ring-black/5`}
      >
        <img
          src="/brand/bx-mark.png"
          alt="BizmaticX Logo"
          className={`${imgSize} object-contain`}
        />
      </div>
      {!compact && (
        <div className="leading-tight">
          <span className={`block text-base font-extrabold tracking-tight ${textColor}`}>
            Bizmatic<span className="bg-gradient-to-r from-indigo-500 via-sky-500 to-emerald-500 bg-clip-text text-transparent">X</span>
          </span>
          {size !== 'sm' && (
            <span
              className={`block whitespace-nowrap text-[9px] font-bold uppercase tracking-[0.11em] ${subColor}`}
            >
              Innovate • Create • Grow
            </span>
          )}
        </div>
      )}
    </div>
  );
}
