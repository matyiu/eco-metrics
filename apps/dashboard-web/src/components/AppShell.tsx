'use client';

import { useEffect, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  BuildingIcon,
  LayoutDashboardIcon,
  LeafIcon,
  MenuIcon,
  PanelLeftIcon,
  PrinterIcon,
  XIcon,
  ZapIcon,
} from '@/components/shared/Icons';
import { PeriodPicker } from '@/components/shared/PeriodPicker';

export interface AppShellProps {
  readonly tenantId: string;
  readonly month: string; // YYYY-MM
  readonly year: string; // YYYY
  readonly onMonthChange: (month: string) => void;
  readonly onYearChange: (year: string) => void;
  readonly title?: string;
  readonly description?: string;
  readonly showYearSelector?: boolean;
  readonly headerActions?: ReactNode;
  readonly statusBadge?: ReactNode;
  readonly children: ReactNode;
}

const NAV_ITEMS = [
  {
    href: '/overview',
    label: 'Overview',
    description: 'Executive summary',
    icon: LayoutDashboardIcon,
  },
  {
    href: '/energy',
    label: 'Energy',
    description: 'Devices & power use',
    icon: ZapIcon,
  },
  {
    href: '/printing',
    label: 'Printed Copies',
    description: 'Volume & printers',
    icon: PrinterIcon,
  },
] as const;

export function AppShell({
  tenantId,
  month,
  year,
  onMonthChange,
  onYearChange,
  title = 'Overview',
  description = 'Combined carbon footprint and radioactive waste across energy use and printing.',
  showYearSelector = true,
  headerActions,
  statusBadge,
  children,
}: AppShellProps) {
  const pathname = usePathname();
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  useEffect(() => {
    setMobileMenuOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!mobileMenuOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setMobileMenuOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [mobileMenuOpen]);

  const navContent = (isCollapsed: boolean) => (
    <div className="flex h-full flex-col">
      {/* Brand Header */}
      <div
        className={`flex h-16 items-center border-b border-[var(--eco-border)] px-4 ${
          isCollapsed ? 'justify-center' : 'justify-between'
        }`}
      >
        <Link
          href="/overview"
          className="flex items-center gap-3 rounded-lg py-1 pr-1 transition-opacity hover:opacity-90"
          aria-label="Eco Metrics home"
        >
          <span
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#138257] to-[#0b4f34] text-white shadow-xs"
            aria-hidden="true"
          >
            <LeafIcon className="h-5 w-5" />
          </span>
          {!isCollapsed && (
            <span className="flex flex-col leading-tight">
              <span className="text-[15px] font-bold tracking-tight text-[var(--eco-text)]">
                Eco Metrics
              </span>
              <span className="text-[11px] font-medium text-[var(--eco-text-muted)]">
                Sustainability Monitor
              </span>
            </span>
          )}
        </Link>

        {/* Mobile close button */}
        <button
          type="button"
          onClick={() => setMobileMenuOpen(false)}
          aria-label="Close navigation menu"
          className="rounded-lg p-1.5 text-[var(--eco-text-muted)] transition-colors hover:bg-[var(--eco-surface-muted)] hover:text-[var(--eco-text)] lg:hidden"
        >
          <XIcon className="h-5 w-5" />
        </button>
      </div>

      {/* Navigation Links */}
      <nav aria-label="Primary navigation" className="flex-1 space-y-1.5 p-3">
        {!isCollapsed && (
          <p className="px-3 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-wider text-[var(--eco-text-muted)]">
            Monitoring
          </p>
        )}
        {NAV_ITEMS.map((item) => {
          const isActive =
            pathname === item.href || (item.href === '/overview' && pathname === '/');
          const Icon = item.icon;
          return (
            <Link
              key={item.href}
              href={item.href}
              aria-current={isActive ? 'page' : undefined}
              title={isCollapsed ? item.label : undefined}
              className={`group relative flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition-all ${
                isActive
                  ? 'bg-[var(--eco-primary-soft)] text-[var(--eco-primary)] shadow-[inset_0_0_0_1px_var(--eco-primary-border)]'
                  : 'text-[var(--eco-text-secondary)] hover:bg-[var(--eco-surface-muted)] hover:text-[var(--eco-text)]'
              } ${isCollapsed ? 'justify-center px-2' : ''}`}
            >
              <Icon
                className={`h-[18px] w-[18px] shrink-0 ${
                  isActive
                    ? 'text-[var(--eco-primary)]'
                    : 'text-[var(--eco-text-muted)] group-hover:text-[var(--eco-text)]'
                }`}
              />
              {!isCollapsed && (
                <span className="flex flex-col leading-snug">
                  <span className={isActive ? 'font-semibold' : 'font-medium'}>{item.label}</span>
                  <span
                    className={`text-[11px] ${
                      isActive ? 'text-[var(--eco-primary)]/90' : 'text-[var(--eco-text-muted)]'
                    }`}
                  >
                    {item.description}
                  </span>
                </span>
              )}
            </Link>
          );
        })}
      </nav>

      {/* Tenant Footer */}
      <div className="border-t border-[var(--eco-border)] p-3">
        <div
          className={`flex items-center gap-2.5 rounded-xl border border-[var(--eco-border)] bg-[var(--eco-surface-subtle)] p-2.5 ${
            isCollapsed ? 'justify-center' : ''
          }`}
          title={`Tenant: ${tenantId}`}
        >
          <span
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[var(--eco-surface-muted)] text-[var(--eco-text-secondary)]"
            aria-hidden="true"
          >
            <BuildingIcon className="h-4 w-4" />
          </span>
          {!isCollapsed && (
            <div className="min-w-0 flex-1 leading-tight">
              <p className="text-[11px] font-medium text-[var(--eco-text-muted)]">Workspace</p>
              <p className="truncate text-xs font-semibold text-[var(--eco-text)]">{tenantId}</p>
            </div>
          )}
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-[var(--eco-bg)] text-[var(--eco-text)]">
      {/* Skip to main content for keyboard users */}
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[100] focus:rounded-lg focus:bg-[var(--eco-primary)] focus:px-4 focus:py-2.5 focus:text-sm focus:font-semibold focus:text-white focus:shadow-lg"
      >
        Skip to main content
      </a>

      {/* Desktop Sidebar */}
      <aside
        aria-label="Sidebar navigation"
        className={`fixed inset-y-0 left-0 z-30 hidden border-r border-[var(--eco-border)] bg-[var(--eco-surface)] transition-[width] duration-200 ease-out lg:block ${
          sidebarCollapsed ? 'w-[76px]' : 'w-64'
        }`}
      >
        {navContent(sidebarCollapsed)}
      </aside>

      {/* Mobile Navigation Drawer */}
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 z-50 lg:hidden"
          role="dialog"
          aria-modal="true"
          aria-label="Mobile navigation"
        >
          <div
            className="fixed inset-0 bg-[#102019]/40 backdrop-blur-[2px]"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="fixed inset-y-0 left-0 w-72 max-w-[85vw] border-r border-[var(--eco-border)] bg-[var(--eco-surface)] shadow-xl">
            {navContent(false)}
          </aside>
        </div>
      )}

      {/* Main Layout Area */}
      <div
        className={`flex min-h-screen flex-col transition-[padding-left] duration-200 ease-out ${
          sidebarCollapsed ? 'lg:pl-[76px]' : 'lg:pl-64'
        }`}
      >
        {/* Slim Sticky Top Bar */}
        <header className="sticky top-0 z-20 flex h-16 items-center justify-between gap-3 border-b border-[var(--eco-border)] bg-[var(--eco-surface)]/90 px-4 backdrop-blur-md sm:px-6 lg:px-8">
          <div className="flex items-center gap-2">
            {/* Mobile menu button */}
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation menu"
              className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[var(--eco-border)] bg-[var(--eco-surface)] text-[var(--eco-text-secondary)] transition-colors hover:bg-[var(--eco-surface-muted)] lg:hidden"
            >
              <MenuIcon className="h-4.5 w-4.5" />
            </button>

            {/* Desktop collapse toggle */}
            <button
              type="button"
              onClick={() => setSidebarCollapsed((prev) => !prev)}
              aria-label={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
              aria-expanded={!sidebarCollapsed}
              className="hidden h-9 w-9 items-center justify-center rounded-lg border border-transparent text-[var(--eco-text-muted)] transition-colors hover:border-[var(--eco-border)] hover:bg-[var(--eco-surface-muted)] hover:text-[var(--eco-text)] lg:inline-flex"
            >
              <PanelLeftIcon className="h-4.5 w-4.5" />
            </button>

            {/* Breadcrumb-style location indicator */}
            <div className="hidden items-center gap-2 text-sm sm:flex">
              <span className="font-medium text-[var(--eco-text-muted)]">Eco Metrics</span>
              <span className="text-[var(--eco-border-strong)]" aria-hidden="true">
                /
              </span>
              <span className="font-semibold text-[var(--eco-text)]">{title}</span>
            </div>
          </div>

          {/* Right Controls: Modern Period Picker */}
          <div className="flex items-center gap-2.5">
            <PeriodPicker
              month={month}
              year={year}
              showYearSelector={showYearSelector}
              onMonthChange={onMonthChange}
              onYearChange={onYearChange}
            />
          </div>
        </header>

        {/* Main Content */}
        <main
          id="main-content"
          tabIndex={-1}
          className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 sm:px-6 lg:px-8 lg:py-8"
        >
          <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center gap-2.5">
                <h1 className="text-2xl font-bold tracking-tight text-[var(--eco-text)] sm:text-[28px]">
                  {title}
                </h1>
                {statusBadge}
              </div>
              <p className="max-w-2xl text-sm text-[var(--eco-text-muted)]">{description}</p>
            </div>

            {headerActions && <div className="flex flex-wrap items-center gap-3">{headerActions}</div>}
          </div>

          <div className="space-y-6">{children}</div>
        </main>
      </div>
    </div>
  );
}
