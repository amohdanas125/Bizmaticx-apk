'use client';

import { motion, MotionConfig } from 'framer-motion';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  BarChart3,
  Briefcase,
  Building2,
  CalendarCheck,
  Clapperboard,
  CreditCard,
  FileClock,
  FileText,
  FolderOpen,
  LayoutDashboard,
  LifeBuoy,
  LogOut,
  Megaphone,
  Menu,
  MessageSquare,
  Package,
  Palette,
  PanelLeftClose,
  PanelLeftOpen,
  Search,
  Shield,
  Target,
  TrendingUp,
  UserPlus,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { QuickThemePopover } from '@/components/theme/QuickThemePopover';
import { CapacitorPushBridge } from '@/components/mobile/CapacitorPushBridge';
import { BrandLogo } from './BrandLogo';
import { CommandPalette } from './CommandPalette';
import { NotificationBell } from './NotificationBell';
import { unlockNotificationAudio } from '@/lib/sound-chime';
import type { AuthContext, Role } from '@/modules/identity-access/types';

const ROLE_LABELS: Record<Role, string> = {
  super_admin: 'Owner / Super Admin',
  admin_manager: 'Admin / Manager',
  employee: 'Employee / Freelancer',
  client: 'Client Portal',
};

type NavGroup = 'Command' | 'Studio & Operations' | 'Revenue & Automation' | 'System';

interface NavItem {
  href: string;
  label: string;
  group: NavGroup;
  roles: readonly Role[];
  icon: React.ComponentType<{ className?: string }>;
}

const NAV_GROUPS: readonly NavGroup[] = [
  'Command',
  'Studio & Operations',
  'Revenue & Automation',
  'System',
];

const NAV_ITEMS: NavItem[] = [
  {
    href: '/dashboard',
    label: 'Dashboard',
    group: 'Command',
    roles: ['super_admin', 'admin_manager', 'employee', 'client'],
    icon: LayoutDashboard,
  },
  {
    href: '/admin/clients',
    label: 'Clients',
    group: 'Studio & Operations',
    roles: ['super_admin', 'admin_manager', 'employee'],
    icon: Briefcase,
  },
  {
    href: '/admin/leads',
    label: 'Leads / CRM',
    group: 'Studio & Operations',
    roles: ['super_admin', 'admin_manager'],
    icon: Target,
  },
  {
    href: '/admin/onboarding',
    label: 'Onboarding Invites',
    group: 'Studio & Operations',
    roles: ['super_admin', 'admin_manager'],
    icon: UserPlus,
  },
  {
    href: '/work',
    label: 'Work Studio',
    group: 'Studio & Operations',
    roles: ['super_admin', 'admin_manager', 'employee'],
    icon: Clapperboard,
  },
  {
    href: '/operations',
    label: 'Tasks & Shoots',
    group: 'Studio & Operations',
    roles: ['super_admin', 'admin_manager', 'employee'],
    icon: CalendarCheck,
  },
  {
    href: '/files',
    label: 'Client Files',
    group: 'Studio & Operations',
    roles: ['super_admin', 'admin_manager', 'employee'],
    icon: FolderOpen,
  },
  {
    href: '/support',
    label: 'Support Desk',
    group: 'Studio & Operations',
    roles: ['super_admin', 'admin_manager', 'employee'],
    icon: LifeBuoy,
  },
  {
    href: '/admin/packages',
    label: 'Packages & Approvals',
    group: 'Revenue & Automation',
    roles: ['super_admin', 'admin_manager'],
    icon: Package,
  },
  {
    href: '/admin/invoices',
    label: 'Invoices',
    group: 'Revenue & Automation',
    roles: ['super_admin', 'admin_manager'],
    icon: FileText,
  },
  {
    href: '/admin/payments',
    label: 'Payments & Aging',
    group: 'Revenue & Automation',
    roles: ['super_admin', 'admin_manager'],
    icon: CreditCard,
  },
  {
    href: '/admin/reminders',
    label: 'Reminders Queue',
    group: 'Revenue & Automation',
    roles: ['super_admin', 'admin_manager'],
    icon: MessageSquare,
  },
  {
    href: '/admin/expenses',
    label: 'Expenses',
    group: 'Revenue & Automation',
    roles: ['super_admin', 'admin_manager'],
    icon: Wallet,
  },
  {
    href: '/admin/reports',
    label: 'Reports & P&L',
    group: 'Revenue & Automation',
    roles: ['super_admin', 'admin_manager'],
    icon: BarChart3,
  },
  {
    href: '/admin/ads-reports',
    label: 'Ads & Accounting',
    group: 'Revenue & Automation',
    roles: ['super_admin', 'admin_manager'],
    icon: Megaphone,
  },
  {
    href: '/admin/analytics',
    label: 'Executive Analytics',
    group: 'Revenue & Automation',
    roles: ['super_admin', 'admin_manager'],
    icon: TrendingUp,
  },
  {
    href: '/my-package',
    label: 'My Package',
    group: 'Studio & Operations',
    roles: ['client'],
    icon: Package,
  },
  {
    href: '/my-work',
    label: 'Work & Files',
    group: 'Studio & Operations',
    roles: ['client'],
    icon: Clapperboard,
  },
  {
    href: '/my-payments',
    label: 'Payments & Invoices',
    group: 'Revenue & Automation',
    roles: ['client'],
    icon: CreditCard,
  },
  {
    href: '/my-reports',
    label: 'Monthly Reports',
    group: 'Revenue & Automation',
    roles: ['client'],
    icon: BarChart3,
  },
  {
    href: '/my-support',
    label: 'Support',
    group: 'Studio & Operations',
    roles: ['client'],
    icon: LifeBuoy,
  },
  {
    href: '/admin/users',
    label: 'Users & Logins',
    group: 'System',
    roles: ['super_admin', 'admin_manager'],
    icon: Users,
  },
  {
    href: '/admin/branches',
    label: 'Branches & Teams',
    group: 'System',
    roles: ['super_admin', 'admin_manager'],
    icon: Building2,
  },
  {
    href: '/admin/audit-logs',
    label: 'Audit Logs',
    group: 'System',
    roles: ['super_admin'],
    icon: FileClock,
  },
  {
    href: '/admin/theme',
    label: 'Theme Studio',
    group: 'System',
    roles: ['super_admin'],
    icon: Palette,
  },
  {
    href: '/settings/security',
    label: 'Security & MFA',
    group: 'System',
    roles: ['super_admin', 'admin_manager', 'employee', 'client'],
    icon: Shield,
  },
];

const CLIENT_FORBIDDEN_PREFIXES = ['/admin', '/work', '/operations', '/files', '/support'];

function resolveClientSafeRedirect(path: string): string {
  if (path === '/admin/reports' || path.startsWith('/admin/reports/')) return '/my-reports';
  if (path === '/admin/payments' || path === '/admin/invoices') return '/my-payments';
  if (path === '/work' || path === '/files') return '/my-work';
  if (path === '/support') return '/my-support';
  return '/my-package';
}

export function PortalShell({
  user,
  children,
}: {
  user: AuthContext;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const [openForPath, setOpenForPath] = useState<string | null>(null);
  const mobileOpen = openForPath === pathname;
  const [desktopCollapsed, setDesktopCollapsed] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [navQuery, setNavQuery] = useState('');

  const isClientOnForbiddenRoute =
    user.role === 'client' &&
    CLIENT_FORBIDDEN_PREFIXES.some(
      (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
    );

  useEffect(() => {
    if (isClientOnForbiddenRoute) {
      const target = resolveClientSafeRedirect(pathname);
      window.location.replace(new URL(target, window.location.origin).href);
    }
  }, [isClientOnForbiddenRoute, pathname]);

  useEffect(() => {
    function handleFirstGesture() {
      unlockNotificationAudio();
      window.removeEventListener('pointerdown', handleFirstGesture);
      window.removeEventListener('keydown', handleFirstGesture);
    }
    window.addEventListener('pointerdown', handleFirstGesture, { passive: true });
    window.addEventListener('keydown', handleFirstGesture, { passive: true });
    return () => {
      window.removeEventListener('pointerdown', handleFirstGesture);
      window.removeEventListener('keydown', handleFirstGesture);
    };
  }, []);

  useEffect(() => {
    if (!mobileOpen) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') setOpenForPath(null);
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [mobileOpen]);

  const visibleNav = useMemo(
    () => NAV_ITEMS.filter((item) => item.roles.includes(user.role)),
    [user.role],
  );

  const filteredNav = useMemo(() => {
    const q = navQuery.trim().toLowerCase();
    if (!q) return visibleNav;
    return visibleNav.filter((item) => item.label.toLowerCase().includes(q));
  }, [visibleNav, navQuery]);

  const currentSection =
    visibleNav.find(
      (item) => pathname === item.href || (item.href !== '/dashboard' && pathname.startsWith(`${item.href}/`)),
    )?.label ?? 'Workspace';

  const avatarInitial = user.name.trim().charAt(0).toUpperCase() || 'B';

  const mobileDockTabs = useMemo(() => {
    if (user.role === 'client') {
      return [
        { href: '/dashboard', label: 'Home', icon: LayoutDashboard },
        { href: '/my-work', label: 'Work', icon: Clapperboard },
        { href: '/my-payments', label: 'Pay', icon: CreditCard },
        { href: '/my-package', label: 'Package', icon: Package },
      ];
    }
    if (user.role === 'employee') {
      return [
        { href: '/dashboard', label: 'Home', icon: LayoutDashboard },
        { href: '/work', label: 'Work', icon: Clapperboard },
        { href: '/operations', label: 'Tasks', icon: CalendarCheck },
        { href: '/files', label: 'Files', icon: FolderOpen },
      ];
    }
    return [
      { href: '/dashboard', label: 'Home', icon: LayoutDashboard },
      { href: '/work', label: 'Work', icon: Clapperboard },
      { href: '/admin/clients', label: 'Clients', icon: Briefcase },
      { href: '/admin/invoices', label: 'Billing', icon: FileText },
    ];
  }, [user.role]);

  async function handleLogout() {
    if (typeof window !== 'undefined' && Capacitor.isNativePlatform()) {
      await fetch('/api/notifications/fcm', { method: 'DELETE' }).catch(() => {});
    }
    await fetch('/api/auth/logout', { method: 'POST' });
    window.location.href = new URL('/login', window.location.origin).href;
  }

  return (
    <MotionConfig reducedMotion="user">
      <CapacitorPushBridge userId={user.userId} userRole={user.role} />
      <div className="min-h-screen lg:flex lg:gap-4 lg:p-3.5">
        {/* Mobile Frosted Scrim */}
        {mobileOpen && (
          <div
            onClick={() => setOpenForPath(null)}
            aria-hidden="true"
            style={{ backgroundColor: 'var(--bmx-scrim)' }}
            className="fixed inset-0 z-40 backdrop-blur-xs transition-opacity lg:hidden"
          />
        )}

        {/* Detached Neumorphic Sidebar (Desktop Sticky Rail + Mobile Slide Drawer) */}
        <aside
          aria-label="Sidebar navigation"
          className={`${
            mobileOpen
              ? 'bmx-drawer-in fixed bottom-[max(0.625rem,env(safe-area-inset-bottom))] left-2.5 top-[max(0.625rem,env(safe-area-inset-top))] z-50 flex w-[min(86vw,308px)] flex-col justify-between rounded-3xl'
              : 'hidden'
          } bmx-sidebar-glass transition-[width] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] lg:sticky lg:top-3.5 lg:flex lg:h-[calc(100vh-1.75rem)] lg:shrink-0 lg:flex-col lg:justify-between lg:rounded-3xl ${
            desktopCollapsed ? 'lg:w-[76px]' : 'lg:w-68'
          }`}
        >
          <div className="flex min-h-0 flex-1 flex-col p-3.5">
            {/* Sidebar Brand Header + Desktop Collapse / Mobile Close */}
            <div className="flex items-center justify-between gap-2 pb-2.5">
              <Link
                href="/dashboard"
                onClick={() => setOpenForPath(null)}
                className={`min-w-0 ${desktopCollapsed ? 'lg:mx-auto' : ''}`}
                title="BizmaticX Dashboard"
              >
                <BrandLogo tone="dark" size="md" compact={desktopCollapsed} />
              </Link>

              <button
                type="button"
                onClick={() => setOpenForPath(null)}
                aria-label="Close navigation menu"
                className="bmx-neu-pill inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl transition hover:opacity-90 lg:hidden"
              >
                <X className="h-4 w-4 text-[var(--bmx-ink)]" />
              </button>

              {!desktopCollapsed && (
                <button
                  type="button"
                  onClick={() => setDesktopCollapsed(true)}
                  aria-label="Collapse sidebar"
                  title="Collapse sidebar"
                  className="bmx-neu-pill hidden h-7 w-7 shrink-0 items-center justify-center rounded-lg transition hover:opacity-90 lg:inline-flex"
                >
                  <PanelLeftClose className="h-3.5 w-3.5 text-[var(--bmx-accent-ink)]" />
                </button>
              )}
            </div>

            {desktopCollapsed && (
              <button
                type="button"
                onClick={() => setDesktopCollapsed(false)}
                aria-label="Expand sidebar"
                title="Expand sidebar"
                className="bmx-neu-pill mx-auto mb-2.5 hidden h-8 w-10 items-center justify-center rounded-xl transition hover:opacity-90 lg:inline-flex"
              >
                <PanelLeftOpen className="h-4 w-4 text-[var(--bmx-accent-ink)]" />
              </button>
            )}

            {/* Role Status Pill */}
            <div className={desktopCollapsed ? 'lg:hidden' : 'mb-2.5'}>
              <span
                style={{
                  backgroundColor: 'var(--bmx-success-bg)',
                  color: 'var(--bmx-success-ink)',
                }}
                className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-semibold"
              >
                <span
                  style={{ backgroundColor: 'var(--bmx-success-ink)' }}
                  className="h-1.5 w-1.5 rounded-full"
                />
                {ROLE_LABELS[user.role]}
              </span>
            </div>

            {/* Carved Inset Sidebar Search Well */}
            <div className={`relative mb-2.5 ${desktopCollapsed ? 'lg:hidden' : ''}`}>
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--bmx-ink-muted)]" />
              <input
                type="search"
                value={navQuery}
                onChange={(e) => setNavQuery(e.target.value)}
                placeholder="Quick find..."
                aria-label="Search navigation"
                className="bmx-neu-inset w-full rounded-xl py-1.5 pl-8 pr-3 text-xs transition focus:outline-none"
              />
            </div>

            <nav
              className="bmx-sidebar-scroll flex-1 space-y-2.5 overflow-y-auto pr-1"
              aria-label="Primary navigation"
            >
              {NAV_GROUPS.map((group) => {
                const items = filteredNav.filter((item) => item.group === group);
                if (items.length === 0) return null;
                return (
                  <div key={group}>
                    <p
                      className={`mb-1 px-2.5 text-[10px] font-bold uppercase tracking-[0.14em] text-[var(--bmx-ink-muted)] opacity-75 ${
                        desktopCollapsed ? 'lg:hidden' : ''
                      }`}
                    >
                      {group}
                    </p>
                    <div className="space-y-0.5">
                      {items.map((item) => {
                        const Icon = item.icon;
                        const active =
                          pathname === item.href ||
                          (item.href !== '/dashboard' && pathname.startsWith(`${item.href}/`));
                        return (
                          <Link
                            key={item.href}
                            href={item.href}
                            onClick={() => setOpenForPath(null)}
                            title={item.label}
                            className={`group relative flex min-h-[40px] items-center gap-2.5 rounded-xl px-2.5 py-2 text-[13px] font-medium transition-all duration-150 lg:min-h-0 lg:py-1.5 ${
                              desktopCollapsed ? 'lg:justify-center lg:px-0 lg:py-2' : ''
                            } ${
                              active
                                ? 'bmx-on-accent-text font-semibold'
                                : 'text-[var(--bmx-ink-muted)] hover:translate-x-0.5 hover:bg-[var(--bmx-accent-soft)] hover:text-[var(--bmx-ink)]'
                            }`}
                          >
                            {active && (
                              <motion.span
                                layoutId="bmxSidebarActive"
                                transition={{ type: 'spring', stiffness: 380, damping: 32 }}
                                style={{
                                  background:
                                    'linear-gradient(90deg, var(--bmx-accent), var(--bmx-accent-secondary))',
                                }}
                                className="absolute inset-0 rounded-xl shadow-md"
                              />
                            )}
                            <Icon
                              className={`relative z-10 h-4 w-4 shrink-0 transition ${
                                active
                                  ? 'bmx-on-accent-text'
                                  : 'text-[var(--bmx-ink-muted)] group-hover:text-[var(--bmx-accent-ink)]'
                              }`}
                            />
                            <span
                              data-bmx-keep="true"
                              className={`relative z-10 truncate ${
                                desktopCollapsed ? 'lg:hidden' : ''
                              }`}
                            >
                              {item.label}
                            </span>
                          </Link>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </nav>
          </div>

          {/* Floating Neumorphic User Profile Footer */}
          <div
            className={`bmx-neu-inset m-2.5 mt-0 rounded-2xl ${
              desktopCollapsed ? 'lg:p-2' : 'p-2.5'
            }`}
          >
            <div
              className={`mb-2 flex items-center gap-2.5 ${
                desktopCollapsed ? 'lg:justify-center' : ''
              }`}
            >
              <div
                style={{
                  background:
                    'linear-gradient(135deg, var(--bmx-accent), var(--bmx-accent-secondary))',
                  color: 'var(--bmx-on-accent)',
                }}
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl text-xs font-extrabold shadow-xs"
              >
                {avatarInitial}
              </div>
              <div className={`min-w-0 ${desktopCollapsed ? 'lg:hidden' : ''}`}>
                <p className="truncate text-xs font-bold text-[var(--bmx-ink)]">{user.name}</p>
                <p className="truncate font-mono text-[10px] font-medium text-[var(--bmx-accent-ink)]">
                  @{user.username}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={handleLogout}
              title="Sign Out"
              className="bmx-neu-pill flex w-full items-center justify-center gap-1.5 rounded-xl px-2.5 py-1.5 text-xs font-semibold transition hover:opacity-90"
            >
              <LogOut className="h-3.5 w-3.5 shrink-0" />
              <span className={desktopCollapsed ? 'lg:hidden' : ''}>Sign Out</span>
            </button>
          </div>
        </aside>

        {/* Main Workspace Column */}
        <div className="flex min-w-0 flex-1 flex-col gap-3.5 p-2.5 pt-[max(0.625rem,env(safe-area-inset-top))] sm:gap-4 sm:p-4 lg:p-0">
          {/* Unified Mobile & Desktop Sticky Neumorphic Topbar */}
          <div className="bmx-glass sticky top-[max(0.5rem,env(safe-area-inset-top))] z-30 flex items-center justify-between gap-1.5 px-2.5 py-2 sm:top-3 sm:gap-2 sm:px-5 sm:py-2.5">
            <div className="flex min-w-0 items-center gap-2 sm:gap-2.5">
              <button
                type="button"
                onClick={() => setOpenForPath((prev) => (prev === pathname ? null : pathname))}
                aria-label="Toggle menu"
                aria-expanded={mobileOpen}
                className="bmx-neu-pill inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl transition active:scale-95 lg:hidden"
              >
                {mobileOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
              </button>

              <Link
                href="/dashboard"
                className="hidden shrink-0 min-[400px]:block lg:hidden"
                aria-label="BizmaticX Home"
              >
                <BrandLogo tone="dark" size="sm" compact />
              </Link>

              <span className="hidden rounded-lg bg-[var(--bmx-accent-soft)] px-2 py-0.5 text-[11px] font-bold text-[var(--bmx-accent-ink)] lg:inline-block">
                BizmaticX
              </span>
              <span className="hidden opacity-35 lg:inline">/</span>
              <span className="truncate text-[13px] font-extrabold tracking-tight text-[var(--bmx-ink)] sm:text-sm">
                {currentSection}
              </span>
            </div>

            <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
              <button
                type="button"
                onClick={() => setPaletteOpen(true)}
                aria-label="Open command search"
                className="bmx-neu-inset inline-flex h-9 items-center gap-2 rounded-xl px-2.5 text-xs font-medium text-[var(--bmx-ink-muted)] transition hover:text-[var(--bmx-ink)] sm:w-48 sm:justify-between sm:px-3 lg:w-60"
              >
                <span className="flex items-center gap-1.5 truncate">
                  <Search className="h-3.5 w-3.5 shrink-0 text-[var(--bmx-accent-ink)]" />
                  <span className="hidden truncate sm:inline">Search studio...</span>
                </span>
                <kbd className="hidden rounded-md bg-[var(--bmx-accent-soft)] px-1.5 py-0.5 font-mono text-[10px] font-bold text-[var(--bmx-accent-ink)] sm:inline-block">
                  Ctrl K
                </kbd>
              </button>

              {user.role === 'super_admin' && <QuickThemePopover />}

              <span className="bmx-neu-inset hidden rounded-full px-3 py-1 text-xs text-[var(--bmx-ink-muted)] xl:inline-flex xl:items-center xl:gap-1.5">
                <span
                  style={{ backgroundColor: 'var(--bmx-success-ink)' }}
                  className="h-1.5 w-1.5 rounded-full"
                />
                Signed in as{' '}
                <span className="font-mono font-bold text-[var(--bmx-ink)]">@{user.username}</span>
              </span>
              <NotificationBell variant="light" userRole={user.role} />
            </div>
          </div>

          <main className="flex-1 pb-[calc(6.5rem+env(safe-area-inset-bottom))] lg:pb-8">
            <motion.div
              key={pathname}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
            >
              {isClientOnForbiddenRoute ? (
                <div className="bmx-card mx-auto max-w-md p-6 text-center text-sm font-semibold">
                  Redirecting to your Client Portal...
                </div>
              ) : (
                children
              )}
            </motion.div>
          </main>
        </div>

        {/* Mobile Native-App Floating Neumorphic Bottom Dock */}
        <nav
          aria-label="Mobile quick dock"
          className="bmx-glass fixed inset-x-2.5 bottom-[max(0.625rem,env(safe-area-inset-bottom))] z-30 grid grid-cols-5 items-center gap-1 rounded-2xl px-1.5 py-1.5 lg:hidden"
        >
          {mobileDockTabs.map((tab) => {
            const Icon = tab.icon;
            const isActive =
              pathname === tab.href ||
              (tab.href !== '/dashboard' && pathname.startsWith(`${tab.href}/`));
            return (
              <Link
                key={tab.href}
                href={tab.href}
                aria-label={`Quick ${tab.label}`}
                style={
                  isActive
                    ? {
                        background:
                          'linear-gradient(90deg, var(--bmx-accent), var(--bmx-accent-secondary))',
                        color: 'var(--bmx-on-accent)',
                      }
                    : undefined
                }
                className={`relative flex flex-col items-center justify-center gap-0.5 rounded-xl py-1.5 text-[10px] font-bold transition active:scale-95 ${
                  isActive
                    ? 'shadow-sm'
                    : 'text-[var(--bmx-ink-muted)] hover:text-[var(--bmx-ink)]'
                }`}
              >
                <Icon className="h-4 w-4" />
                <span aria-hidden="true" data-bmx-keep="true" className="truncate leading-none">
                  {tab.label}
                </span>
              </Link>
            );
          })}
          <button
            type="button"
            onClick={() => setOpenForPath((prev) => (prev === pathname ? null : pathname))}
            aria-label="Open more navigation"
            className={`flex flex-col items-center justify-center gap-0.5 rounded-xl py-1.5 text-[10px] font-bold transition active:scale-95 ${
              mobileOpen
                ? 'bg-[var(--bmx-accent-soft)] text-[var(--bmx-accent-ink)]'
                : 'text-[var(--bmx-ink-muted)] hover:text-[var(--bmx-ink)]'
            }`}
          >
            <Menu className="h-4 w-4" />
            <span aria-hidden="true" className="leading-none">
              More
            </span>
          </button>
        </nav>

        <CommandPalette
          open={paletteOpen}
          onOpenChange={setPaletteOpen}
          role={user.role}
          navItems={visibleNav}
        />
      </div>
    </MotionConfig>
  );
}
