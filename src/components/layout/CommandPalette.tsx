'use client';

import {
  ArrowRight,
  BarChart3,
  Briefcase,
  CalendarCheck,
  Clapperboard,
  Compass,
  CreditCard,
  FileText,
  LifeBuoy,
  MessageSquare,
  Package,
  Palette,
  Search,
  Sparkles,
  Target,
  Wallet,
  X,
} from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { Role } from '@/modules/identity-access/types';

interface PaletteNavItem {
  href: string;
  label: string;
  group: string;
}

interface LiveSearchItem {
  id: string;
  kind: 'client' | 'invoice' | 'lead';
  title: string;
  subtitle: string;
  href: string;
}

interface UnifiedCommandItem {
  id: string;
  category: 'Quick Action' | 'Client' | 'Invoice' | 'Lead' | 'Workspace Page';
  title: string;
  subtitle: string;
  href: string;
  badgeClass: string;
  icon: React.ComponentType<{ className?: string }>;
}

function buildQuickActions(role: Role): UnifiedCommandItem[] {
  if (role === 'client') {
    return [
      {
        id: 'act-pay',
        category: 'Quick Action',
        title: 'Pay Balance & Upload UTR',
        subtitle: 'Open pending invoices, UPI pay link & receipt history',
        href: '/my-payments',
        badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200',
        icon: CreditCard,
      },
      {
        id: 'act-work',
        category: 'Quick Action',
        title: 'Review & Approve Deliverables',
        subtitle: 'Inspect Reels, Posters & campaign drafts',
        href: '/my-work',
        badgeClass: 'bg-indigo-50 text-indigo-700 border-indigo-200',
        icon: Clapperboard,
      },
      {
        id: 'act-pkg',
        category: 'Quick Action',
        title: 'My Package & Service Usage',
        subtitle: 'View retainer entitlements & request add-ons',
        href: '/my-package',
        badgeClass: 'bg-sky-50 text-sky-700 border-sky-200',
        icon: Package,
      },
    ];
  }

  if (role === 'employee') {
    return [
      {
        id: 'act-emp-work',
        category: 'Quick Action',
        title: 'Open Work Studio',
        subtitle: 'Update deliverable drafts & submit for client review',
        href: '/work',
        badgeClass: 'bg-indigo-50 text-indigo-700 border-indigo-200',
        icon: Clapperboard,
      },
      {
        id: 'act-emp-ops',
        category: 'Quick Action',
        title: 'Check Tasks & Shoots',
        subtitle: 'Today deadlines, checklists & shoot schedules',
        href: '/operations',
        badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200',
        icon: CalendarCheck,
      },
      {
        id: 'act-emp-support',
        category: 'Quick Action',
        title: 'Support Desk',
        subtitle: 'Reply to client requests & internal studio notes',
        href: '/support',
        badgeClass: 'bg-sky-50 text-sky-700 border-sky-200',
        icon: LifeBuoy,
      },
    ];
  }

  return [
    {
      id: 'act-issue-inv',
      category: 'Quick Action',
      title: 'Issue Invoice / Billing',
      subtitle: 'Create retainer invoice or approve manager draft',
      href: '/admin/invoices',
      badgeClass: 'bg-indigo-50 text-indigo-700 border-indigo-200',
      icon: FileText,
    },
    {
      id: 'act-clients',
      category: 'Quick Action',
      title: 'Clients Directory & Contracts',
      subtitle: 'Manage active accounts, packages & health',
      href: '/admin/clients',
      badgeClass: 'bg-sky-50 text-sky-700 border-sky-200',
      icon: Briefcase,
    },
    {
      id: 'act-dunning',
      category: 'Quick Action',
      title: 'Auto-Dunning & Reminders',
      subtitle: 'Send WhatsApp/Email reminders & check due queue',
      href: '/admin/reminders',
      badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200',
      icon: MessageSquare,
    },
    {
      id: 'act-pay-rec',
      category: 'Quick Action',
      title: 'Record Payment & Aging',
      subtitle: 'Log UTR receipts & review proof uploads',
      href: '/admin/payments',
      badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200',
      icon: CreditCard,
    },
    {
      id: 'act-expense',
      category: 'Quick Action',
      title: 'Expenses & Freelancer Payouts',
      subtitle: 'Record studio overhead, Meta ads or creator payouts',
      href: '/admin/expenses',
      badgeClass: 'bg-amber-50 text-amber-800 border-amber-200',
      icon: Wallet,
    },
    {
      id: 'act-reports',
      category: 'Quick Action',
      title: 'Financial Reports & P&L',
      subtitle: 'Operating profit, revenue breakdown & exports',
      href: '/admin/reports',
      badgeClass: 'bg-violet-50 text-violet-700 border-violet-200',
      icon: BarChart3,
    },
    ...(role === 'super_admin'
      ? [
          {
            id: 'act-theme-studio',
            category: 'Quick Action' as const,
            title: 'Neumorphism Theme Studio',
            subtitle: 'Change portal colors & auto-adapted contrast live',
            href: '/admin/theme',
            badgeClass: 'bg-indigo-50 text-indigo-700 border-indigo-200',
            icon: Palette,
          },
        ]
      : []),
  ];
}

export function CommandPalette({
  open,
  onOpenChange,
  role,
  navItems,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  role: Role;
  navItems: PaletteNavItem[];
}) {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const [liveState, setLiveState] = useState<{
    forQuery: string;
    items: LiveSearchItem[];
    loading: boolean;
  }>({ forQuery: '', items: [], loading: false });

  function closePalette() {
    setQuery('');
    setActiveIndex(0);
    onOpenChange(false);
  }

  useEffect(() => {
    function onGlobalKeyDown(e: KeyboardEvent) {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        if (open) {
          setQuery('');
          setActiveIndex(0);
          onOpenChange(false);
        } else {
          onOpenChange(true);
        }
      } else if (e.key === 'Escape' && open) {
        e.preventDefault();
        setQuery('');
        setActiveIndex(0);
        onOpenChange(false);
      }
    }
    window.addEventListener('keydown', onGlobalKeyDown);
    return () => window.removeEventListener('keydown', onGlobalKeyDown);
  }, [open, onOpenChange]);

  useEffect(() => {
    if (!open) return;
    const t = setTimeout(() => inputRef.current?.focus(), 20);
    return () => clearTimeout(t);
  }, [open]);

  useEffect(() => {
    const trimmed = query.trim();
    if (!open || trimmed.length < 2) return;

    const controller = new AbortController();
    const timer = setTimeout(async () => {
      setLiveState((prev) => ({ ...prev, forQuery: trimmed, loading: true }));
      try {
        const res = await fetch(`/api/search?q=${encodeURIComponent(trimmed)}`, {
          signal: controller.signal,
        });
        if (!res.ok) {
          setLiveState({ forQuery: trimmed, items: [], loading: false });
          return;
        }
        const json = (await res.json()) as { data?: LiveSearchItem[] };
        setLiveState({
          forQuery: trimmed,
          items: Array.isArray(json.data) ? json.data : [],
          loading: false,
        });
      } catch {
        if (!controller.signal.aborted) {
          setLiveState({ forQuery: trimmed, items: [], loading: false });
        }
      }
    }, 170);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [open, query]);

  const trimmedQuery = query.trim();
  const isFetching = trimmedQuery.length >= 2 && liveState.loading;

  const combinedItems = useMemo<UnifiedCommandItem[]>(() => {
    const visibleLive =
      trimmedQuery.length >= 2 && liveState.forQuery === trimmedQuery ? liveState.items : [];
    const needle = trimmedQuery.toLowerCase();
    const actions = buildQuickActions(role).filter(
      (a) =>
        !needle ||
        a.title.toLowerCase().includes(needle) ||
        a.subtitle.toLowerCase().includes(needle),
    );

    const liveMapped: UnifiedCommandItem[] = visibleLive.map((item) => {
      const meta =
        item.kind === 'client'
          ? {
              category: 'Client' as const,
              badgeClass: 'bg-indigo-50 text-indigo-700 border-indigo-200',
              icon: Briefcase,
            }
          : item.kind === 'invoice'
            ? {
                category: 'Invoice' as const,
                badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200',
                icon: FileText,
              }
            : {
                category: 'Lead' as const,
                badgeClass: 'bg-amber-50 text-amber-800 border-amber-200',
                icon: Target,
              };
      return {
        id: item.id,
        category: meta.category,
        title: item.title,
        subtitle: item.subtitle,
        href: item.href,
        badgeClass: meta.badgeClass,
        icon: meta.icon,
      };
    });

    const pages: UnifiedCommandItem[] = navItems
      .filter((n) => !needle || n.label.toLowerCase().includes(needle) || n.group.toLowerCase().includes(needle))
      .slice(0, needle ? 6 : 5)
      .map((n) => ({
        id: `nav-${n.href}`,
        category: 'Workspace Page',
        title: n.label,
        subtitle: `${n.group} • ${n.href}`,
        href: n.href,
        badgeClass: 'bg-slate-100 text-slate-600 border-slate-200',
        icon: Compass,
      }));

    return [...liveMapped, ...actions, ...pages];
  }, [trimmedQuery, role, liveState, navItems]);

  const boundedActive = combinedItems.length > 0 ? Math.min(activeIndex, combinedItems.length - 1) : 0;

  function selectItem(item: UnifiedCommandItem) {
    closePalette();
    router.push(item.href);
  }

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center px-3 pt-[max(3.5rem,env(safe-area-inset-top))] sm:pt-[11vh]">
      <div
        onClick={closePalette}
        aria-hidden="true"
        className="fixed inset-0 bg-indigo-950/30 backdrop-blur-sm transition-opacity"
      />

      <div
        role="dialog"
        aria-modal="true"
        aria-label="Global command search"
        className="bmx-glass bmx-animate-in relative z-10 w-full max-w-xl overflow-hidden rounded-3xl border border-white/95 bg-white/92 shadow-[0_28px_70px_-16px_rgba(30,27,75,0.34)]"
      >
        {/* Search Input Row */}
        <div className="flex items-center gap-3 border-b border-indigo-100/80 px-4 py-3.5">
          <Search className="h-4.5 w-4.5 shrink-0 text-indigo-600" />
          <input
            ref={inputRef}
            type="search"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setActiveIndex(0);
            }}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') {
                e.preventDefault();
                setActiveIndex((prev) =>
                  combinedItems.length === 0 ? 0 : (prev + 1) % combinedItems.length,
                );
              } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                setActiveIndex((prev) =>
                  combinedItems.length === 0
                    ? 0
                    : (prev - 1 + combinedItems.length) % combinedItems.length,
                );
              } else if (e.key === 'Enter' && combinedItems[boundedActive]) {
                e.preventDefault();
                selectItem(combinedItems[boundedActive]);
              }
            }}
            placeholder="Search clients, invoices, leads, or jump anywhere..."
            aria-label="Command palette search"
            className="min-w-0 flex-1 bg-transparent text-sm font-medium text-slate-900 placeholder:text-slate-400 focus:outline-none"
          />
          <button
            type="button"
            onClick={closePalette}
            aria-label="Close command search"
            className="inline-flex h-7 items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2 text-[11px] font-semibold text-slate-500 transition hover:bg-slate-100 hover:text-slate-800"
          >
            <span className="hidden sm:inline">ESC</span>
            <X className="h-3.5 w-3.5 sm:hidden" />
          </button>
        </div>

        {/* Results List */}
        <div className="bmx-thin-scroll max-h-[58vh] overflow-y-auto p-2">
          {isFetching && (
            <div className="flex items-center gap-2 px-3 py-2 text-xs font-medium text-indigo-600">
              <Sparkles className="h-3.5 w-3.5 animate-pulse" />
              Searching live workspace records...
            </div>
          )}

          {combinedItems.length === 0 ? (
            <div className="py-10 text-center">
              <p className="text-sm font-semibold text-slate-700">No matches found</p>
              <p className="mt-1 text-xs text-slate-500">
                Try client name, invoice number (e.g. INV-), or page name.
              </p>
            </div>
          ) : (
            <div className="space-y-1">
              {combinedItems.map((item, idx) => {
                const Icon = item.icon;
                const isSelected = idx === boundedActive;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onMouseEnter={() => setActiveIndex(idx)}
                    onClick={() => selectItem(item)}
                    style={
                      isSelected
                        ? {
                            background:
                              'linear-gradient(90deg, var(--bmx-accent), var(--bmx-accent-secondary))',
                            color: 'var(--bmx-on-accent)',
                          }
                        : undefined
                    }
                    className={`flex w-full items-center justify-between gap-3 rounded-2xl px-3 py-2.5 text-left transition ${
                      isSelected
                        ? 'shadow-md'
                        : 'text-[var(--bmx-ink)] hover:bg-[var(--bmx-accent-soft)]'
                    }`}
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <div
                        className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl transition ${
                          isSelected
                            ? 'bg-black/15 text-current'
                            : 'bmx-neu-sm text-[var(--bmx-accent-ink)]'
                        }`}
                      >
                        <Icon className="h-4 w-4" />
                      </div>
                      <div className="min-w-0">
                        <p className="truncate text-xs font-bold sm:text-sm" data-bmx-keep="true">
                          {item.title}
                        </p>
                        <p
                          data-bmx-keep="true"
                          className={`truncate text-[11px] ${
                            isSelected ? 'bmx-on-accent-muted' : 'text-[var(--bmx-ink-muted)]'
                          }`}
                        >
                          {item.subtitle}
                        </p>
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-2">
                      <span
                        data-bmx-keep="true"
                        className={`hidden rounded-full border px-2 py-0.5 text-[10px] font-bold sm:inline-block ${
                          isSelected ? 'border-current/25 bg-black/15 text-current' : item.badgeClass
                        }`}
                      >
                        {item.category}
                      </span>
                      <ArrowRight
                        className={`h-3.5 w-3.5 ${isSelected ? 'opacity-90' : 'opacity-50'}`}
                      />
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Footer Shortcut Legend */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-indigo-100/70 bg-indigo-50/40 px-4 py-2 text-[11px] text-slate-500">
          <div className="flex items-center gap-3">
            <span>↑↓ Navigate</span>
            <span>↵ Open</span>
            <span>Esc Close</span>
          </div>
          <span className="font-semibold text-indigo-700">BizmaticX Spotlight</span>
        </div>
      </div>
    </div>
  );
}
