'use client';

import { motion } from 'framer-motion';
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';

export function MotionGlassCard({
  children,
  className = '',
  delay = 0,
  variant = 'glass',
}: {
  children: ReactNode;
  className?: string;
  delay?: number;
  variant?: 'glass' | 'indigo' | 'emerald' | 'hero';
}) {
  const isAccent = variant === 'hero' || variant === 'indigo' || variant === 'emerald';
  const variantClass =
    variant === 'hero'
      ? 'bmx-hero-indigo rounded-3xl'
      : variant === 'indigo'
        ? 'bmx-focal-indigo rounded-2xl'
        : variant === 'emerald'
          ? 'bmx-focal-emerald rounded-2xl'
          : 'bmx-glass rounded-2xl';

  return (
    <motion.div
      data-bmx-accent-surface={isAccent ? 'true' : undefined}
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.32, delay, ease: [0.22, 1, 0.36, 1] }}
      whileHover={{ y: -3, transition: { duration: 0.18, ease: 'easeOut' } }}
      className={`${variantClass} ${className}`}
    >
      {children}
    </motion.div>
  );
}

export function AnimatedProgressRing({
  percentage,
  size = 116,
  strokeWidth = 10,
  label = 'Collected',
}: {
  percentage: number;
  size?: number;
  strokeWidth?: number;
  label?: string;
}) {
  const bounded = Math.max(0, Math.min(100, Math.round(percentage)));
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const targetOffset = circumference - (bounded / 100) * circumference;

  return (
    <div
      className="relative inline-flex shrink-0 items-center justify-center"
      style={{ width: size, height: size }}
    >
      <svg width={size} height={size} className="-rotate-90">
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke="rgba(255, 255, 255, 0.18)"
          strokeWidth={strokeWidth}
        />
        <motion.circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke="url(#bmxRingGrad)"
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          strokeDasharray={circumference}
          initial={{ strokeDashoffset: circumference }}
          animate={{ strokeDashoffset: targetOffset }}
          transition={{ duration: 0.9, ease: [0.22, 1, 0.36, 1] }}
        />
        <defs>
          <linearGradient id="bmxRingGrad" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#34d399" />
            <stop offset="55%" stopColor="#38bdf8" />
            <stop offset="100%" stopColor="#ffffff" />
          </linearGradient>
        </defs>
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
        <span className="bmx-on-accent-text tabular-nums text-2xl font-extrabold tracking-tight">
          {bounded}%
        </span>
        <span className="bmx-on-accent-muted text-[10px] font-semibold uppercase tracking-wider">
          {label}
        </span>
      </div>
    </div>
  );
}

export interface CapsuleBarDatum {
  label: string;
  value: number;
  formattedValue: string;
  secondaryValue?: number;
  formattedSecondary?: string;
  highlight?: boolean;
}

export function CapsuleBarChart({
  data,
  emptyLabel = 'No monthly activity recorded yet',
  heightPx = 190,
}: {
  data: CapsuleBarDatum[];
  emptyLabel?: string;
  heightPx?: number;
}) {
  const [hoveredIndex, setHoveredIndex] = useState<number | null>(null);

  if (data.length === 0) {
    return (
      <div className="flex h-44 items-center justify-center rounded-2xl border border-dashed border-indigo-200/70 bg-white/40 text-xs text-slate-500">
        {emptyLabel}
      </div>
    );
  }

  const maxVal = Math.max(1, ...data.map((d) => Math.max(d.value, d.secondaryValue ?? 0)));

  return (
    <div className="relative pt-7">
      {/* Subtle dashed gridlines */}
      <div
        className="pointer-events-none absolute inset-x-0 top-7 flex flex-col justify-between"
        style={{ height: heightPx }}
      >
        <div className="border-b border-dashed border-indigo-200/60" />
        <div className="border-b border-dashed border-indigo-200/60" />
        <div className="border-b border-dashed border-indigo-200/60" />
        <div className="border-b border-indigo-200/80" />
      </div>

      <div
        className="relative z-10 flex items-end justify-between gap-1.5 sm:gap-3"
        style={{ height: heightPx }}
      >
        {data.map((item, idx) => {
          const pct = Math.max(8, Math.round((item.value / maxVal) * 100));
          const isAccent = item.highlight ?? idx % 2 === 1;
          const isHovered = hoveredIndex === idx;
          const tooltipAnchor =
            idx === 0
              ? 'left-0'
              : idx === data.length - 1
                ? 'right-0'
                : 'left-1/2 -translate-x-1/2';

          return (
            <div
              key={item.label}
              role="button"
              tabIndex={0}
              aria-label={`${item.label}: ${item.formattedValue}`}
              onClick={() => setHoveredIndex((prev) => (prev === idx ? null : idx))}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  setHoveredIndex((prev) => (prev === idx ? null : idx));
                }
              }}
              onMouseEnter={() => setHoveredIndex(idx)}
              onMouseLeave={() => setHoveredIndex(null)}
              className="group relative flex h-full flex-1 cursor-pointer flex-col items-center justify-end focus:outline-none"
            >
              {isHovered && (
                <div
                  className={`absolute -top-8 z-20 whitespace-nowrap rounded-xl bg-[#16133a] px-2.5 py-1 text-[11px] font-semibold text-white shadow-lg ${tooltipAnchor}`}
                >
                  {item.formattedValue}
                  {item.formattedSecondary ? ` • Billed ${item.formattedSecondary}` : ''}
                </div>
              )}
              <motion.div
                initial={{ height: 0, opacity: 0.4 }}
                animate={{ height: `${pct}%`, opacity: 1 }}
                transition={{ duration: 0.55, delay: idx * 0.05, ease: [0.22, 1, 0.36, 1] }}
                style={
                  isAccent
                    ? {
                        background:
                          'linear-gradient(180deg, var(--bmx-accent), var(--bmx-accent-secondary))',
                      }
                    : {
                        background: 'var(--bmx-surface-inset)',
                        boxShadow: 'var(--bmx-neu-sm)',
                      }
                }
                className="w-full max-w-[34px] rounded-t-2xl rounded-b-lg transition-all"
              />
            </div>
          );
        })}
      </div>

      <div className="mt-2.5 flex items-center justify-between gap-1.5 text-center sm:gap-2">
        {data.map((item) => (
          <span
            key={item.label}
            className="flex-1 truncate font-mono text-[10px] font-semibold text-slate-500 sm:text-[11px]"
          >
            {item.label}
          </span>
        ))}
      </div>
    </div>
  );
}

export interface DonutSlice {
  label: string;
  value: number;
  formattedValue: string;
  color: string;
}

export function DonutShareChart({
  slices,
  centerValue,
  centerLabel,
  size = 152,
}: {
  slices: DonutSlice[];
  centerValue: string;
  centerLabel: string;
  size?: number;
}) {
  const total = slices.reduce((sum, s) => sum + Math.max(0, s.value), 0);
  const strokeWidth = 18;
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;

  const normalized =
    total > 0
      ? slices.filter((s) => s.value > 0)
      : [{ label: 'No data', value: 1, formattedValue: '—', color: '#cbd5e1' }];

  const totalNormalized = normalized.reduce((s, d) => s + d.value, 0);

  const offsets = normalized.reduce<number[]>((acc, slice, i) => {
    const prev = i === 0 ? 0 : acc[i - 1] + (normalized[i - 1].value / totalNormalized) * circumference;
    return [...acc, prev];
  }, []);

  return (
    <div className="flex flex-col items-center gap-4 sm:flex-row sm:items-center sm:gap-5">
      <div className="relative shrink-0" style={{ width: size, height: size }}>
        <svg width={size} height={size} className="-rotate-90">
          {normalized.map((slice, idx) => {
            const len = (slice.value / totalNormalized) * circumference;
            const gap = normalized.length > 1 ? 3 : 0;
            return (
              <motion.circle
                key={slice.label}
                cx={size / 2}
                cy={size / 2}
                r={radius}
                fill="none"
                stroke={slice.color}
                strokeWidth={strokeWidth}
                strokeLinecap="round"
                strokeDasharray={`${Math.max(2, len - gap)} ${circumference}`}
                strokeDashoffset={-offsets[idx]}
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                transition={{ duration: 0.45, delay: idx * 0.08 }}
              />
            );
          })}
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
          <span className="tabular-nums text-base font-extrabold text-slate-900">
            {centerValue}
          </span>
          <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
            {centerLabel}
          </span>
        </div>
      </div>

      <div className="w-full min-w-0 space-y-2 sm:flex-1">
        {slices.map((slice) => (
          <div key={slice.label} className="flex items-center justify-between gap-2 text-xs">
            <div className="flex min-w-0 items-center gap-2">
              <span
                className="h-2.5 w-2.5 shrink-0 rounded-full"
                style={{ backgroundColor: slice.color }}
              />
              <span className="truncate font-medium text-slate-700">{slice.label}</span>
            </div>
            <span className="tabular-nums font-bold text-slate-900">{slice.formattedValue}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

export interface HorizontalBarItem {
  label: string;
  value: number;
  formattedValue: string;
  sublabel?: string;
}

const HORIZONTAL_BAR_GRADIENTS = [
  'from-indigo-600 to-blue-500',
  'from-emerald-600 to-teal-400',
  'from-violet-600 to-indigo-400',
  'from-sky-600 to-cyan-400',
  'from-amber-500 to-orange-400',
];

export function HorizontalBarsChart({ items }: { items: HorizontalBarItem[] }) {
  if (items.length === 0) {
    return (
      <div className="flex h-36 items-center justify-center rounded-2xl border border-dashed border-indigo-200/70 bg-white/40 text-xs text-slate-500">
        No client activity yet
      </div>
    );
  }
  const maxVal = Math.max(1, ...items.map((i) => i.value));

  return (
    <div className="space-y-3">
      {items.map((item, idx) => {
        const pct = Math.max(8, Math.round((item.value / maxVal) * 100));
        const grad = HORIZONTAL_BAR_GRADIENTS[idx % HORIZONTAL_BAR_GRADIENTS.length];
        return (
          <div key={item.label} className="space-y-1">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="truncate font-semibold text-slate-800">{item.label}</span>
              <span className="tabular-nums font-bold text-slate-900">
                {item.formattedValue}
                {item.sublabel ? (
                  <span className="ml-1 font-normal text-slate-500">{item.sublabel}</span>
                ) : null}
              </span>
            </div>
            <div className="h-2.5 w-full overflow-hidden rounded-full bg-indigo-100/70">
              <motion.div
                initial={{ width: 0 }}
                animate={{ width: `${pct}%` }}
                transition={{ duration: 0.55, delay: idx * 0.06, ease: [0.22, 1, 0.36, 1] }}
                className={`h-full rounded-full bg-gradient-to-r ${grad}`}
              />
            </div>
          </div>
        );
      })}
    </div>
  );
}

export function AnimatedNumber({
  value,
  format = (n) => Math.round(n).toLocaleString('en-IN'),
  className = '',
}: {
  value: number;
  format?: (n: number) => string;
  className?: string;
}) {
  const spanRef = useRef<HTMLSpanElement | null>(null);
  const fromRef = useRef<number | null>(null);
  const formatRef = useRef(format);

  useEffect(() => {
    formatRef.current = format;
  });

  useEffect(() => {
    const el = spanRef.current;
    if (!el) return;

    const reduceMotion =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduceMotion) {
      el.textContent = formatRef.current(value);
      fromRef.current = value;
      return;
    }

    const startVal = fromRef.current ?? Math.round(value * 0.55);
    if (startVal === value) {
      el.textContent = formatRef.current(value);
      fromRef.current = value;
      return;
    }

    const durationMs = 520;
    let rafId = 0;
    let startTime = 0;

    function tick(now: number) {
      if (!startTime) startTime = now;
      const progress = Math.min(1, (now - startTime) / durationMs);
      const eased = 1 - Math.pow(1 - progress, 3);
      const current = startVal + (value - startVal) * eased;
      if (spanRef.current) {
        spanRef.current.textContent = formatRef.current(current);
      }
      fromRef.current = current;
      if (progress < 1) {
        rafId = window.requestAnimationFrame(tick);
      } else {
        fromRef.current = value;
        if (spanRef.current) {
          spanRef.current.textContent = formatRef.current(value);
        }
      }
    }

    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [value]);

  return (
    <span ref={spanRef} className={className}>
      {format(value)}
    </span>
  );
}

export function MiniSparkline({
  values,
  tone = 'indigo',
  height = 30,
}: {
  values: number[];
  tone?: 'indigo' | 'emerald' | 'sky' | 'light';
  height?: number;
}) {
  const uid = useId();
  const safe = values.length >= 2 ? values : values.length === 1 ? [values[0], values[0]] : [0, 0];
  const min = Math.min(...safe);
  const max = Math.max(...safe);
  const span = Math.max(1, max - min);
  const width = 120;
  const padY = 4;
  const innerH = height - padY * 2;

  const pts = safe.map((v, i) => {
    const x = safe.length === 1 ? width : (i / (safe.length - 1)) * width;
    const y = padY + innerH - ((v - min) / span) * innerH;
    return { x: Number(x.toFixed(1)), y: Number(y.toFixed(1)) };
  });

  let linePath = `M ${pts[0].x} ${pts[0].y}`;
  for (let i = 1; i < pts.length; i++) {
    const prev = pts[i - 1];
    const curr = pts[i];
    const midX = Number(((prev.x + curr.x) / 2).toFixed(1));
    linePath += ` Q ${prev.x} ${prev.y}, ${midX} ${Number(((prev.y + curr.y) / 2).toFixed(1))}`;
    if (i === pts.length - 1) {
      linePath += ` T ${curr.x} ${curr.y}`;
    }
  }
  const areaPath = `${linePath} L ${width} ${height} L 0 ${height} Z`;

  const stroke =
    tone === 'emerald'
      ? '#059669'
      : tone === 'sky'
        ? '#0284c7'
        : tone === 'light'
          ? '#6ee7b7'
          : '#4f46e5';

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      className="h-7 w-full overflow-visible"
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={`bmx-spark-${uid}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={stroke} stopOpacity="0.26" />
          <stop offset="100%" stopColor={stroke} stopOpacity="0.0" />
        </linearGradient>
      </defs>
      <path d={areaPath} fill={`url(#bmx-spark-${uid})`} />
      <motion.path
        d={linePath}
        fill="none"
        stroke={stroke}
        strokeWidth="2"
        strokeLinecap="round"
        initial={{ pathLength: 0.2, opacity: 0.5 }}
        animate={{ pathLength: 1, opacity: 1 }}
        transition={{ duration: 0.6, ease: [0.22, 1, 0.36, 1] }}
      />
    </svg>
  );
}
