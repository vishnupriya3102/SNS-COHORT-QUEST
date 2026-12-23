import React, { useState } from 'react';
import { GraduationCap, LogOut, Menu, X } from 'lucide-react';
import { useAuth } from '../context/AuthContext';

export interface NavItem {
  id: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}

interface AppShellProps {
  navItems: NavItem[];
  activeTab: string;
  onSelectTab: (id: string) => void;
  breadcrumb: string;
  headerAction?: React.ReactNode;
  children: React.ReactNode;
}

export function AppShell({
  navItems,
  activeTab,
  onSelectTab,
  breadcrumb,
  headerAction,
  children,
}: AppShellProps) {
  const { profile, logout } = useAuth();
  const [mobileOpen, setMobileOpen] = useState(false);

  const isMentor = profile?.role === 'mentor' || profile?.role === 'admin';
  const initials = (profile?.name || 'Student')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0])
    .join('')
    .toUpperCase();

  const handleNav = (id: string) => {
    onSelectTab(id);
    setMobileOpen(false);
  };

  return (
    <div className="min-h-screen bg-slate-50 flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:flex-col w-[268px] shrink-0 bg-white border-r border-slate-200/80 sticky top-0 h-screen">
        <div className="h-[76px] px-6 flex items-center gap-3 border-b border-slate-100">
          <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-indigo-600 to-blue-700 text-white flex items-center justify-center shadow-md shadow-indigo-200">
            <GraduationCap className="w-5 h-5" />
          </div>
          <div>
            <span className="block text-sm font-bold font-display tracking-tight text-slate-900 whitespace-nowrap">
              SNS Cohort Quest
            </span>
            <span className="block text-[10px] font-semibold uppercase tracking-[0.16em] text-slate-400">
              Learning portal
            </span>
          </div>
        </div>

        <nav className="flex-1 px-4 py-7 space-y-1.5 overflow-y-auto">
          <p className="px-3 mb-3 text-[10px] font-bold uppercase tracking-[0.16em] text-slate-400">Workspace</p>
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleNav(item.id)}
                className={`group w-full flex items-center gap-3 px-3.5 py-3 rounded-xl text-sm font-semibold transition-all duration-200 whitespace-nowrap ${
                  active
                    ? isMentor
                      ? 'bg-indigo-50 text-indigo-700 shadow-sm shadow-indigo-100/70'
                      : 'bg-indigo-50 text-indigo-700 shadow-sm shadow-indigo-100/70'
                    : 'text-slate-500 hover:bg-slate-50 hover:text-slate-900'
                }`}
              >
                <Icon className={`w-[18px] h-[18px] shrink-0 transition-transform group-hover:scale-105 ${active ? 'text-indigo-600' : 'text-slate-400'}`} />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-slate-100">
          <div className="mb-4 flex items-center gap-3 px-1 min-w-0">
            <div className="w-10 h-10 rounded-full bg-gradient-to-br from-indigo-100 to-blue-100 text-indigo-700 flex items-center justify-center text-xs font-bold shrink-0 ring-2 ring-white shadow-sm">
              {initials}
            </div>
            <div className="min-w-0">
              <p className="text-sm font-semibold text-slate-900 truncate">{profile?.name}</p>
              <p className="text-xs text-slate-500 truncate">
              {profile?.role === 'admin'
                ? 'Lead Admin Mentor'
                : profile?.role === 'mentor'
                  ? 'Mentor'
                  : profile?.registerNumber || 'Unlinked'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={logout}
            className="w-full flex items-center gap-2 px-3 py-2.5 text-xs font-semibold text-slate-500 hover:text-red-700 hover:bg-red-50 rounded-xl transition-colors"
          >
            <LogOut className="w-4 h-4" />
            Sign Out
          </button>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="fixed inset-0 bg-slate-900/40" onClick={() => setMobileOpen(false)} />
          <aside className="relative w-72 max-w-[86vw] bg-white h-full flex flex-col border-r border-slate-200 shadow-2xl shadow-slate-950/10 animate-in slide-in-from-left duration-200">
            <div className="h-14 px-5 flex items-center justify-between border-b border-slate-200">
              <span className="text-sm font-bold font-display text-slate-900">SNS Cohort Quest</span>
              <button
                type="button"
                onClick={() => setMobileOpen(false)}
                className="p-1 text-slate-500 hover:text-slate-900"
                aria-label="Close menu"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto">
              {navItems.map((item) => {
                const Icon = item.icon;
                const active = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleNav(item.id)}
                    className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors ${
                      active
                        ? isMentor
                          ? 'bg-indigo-50 text-indigo-700'
                          : 'bg-teal-50 text-teal-800'
                        : 'text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>
            <div className="p-4 border-t border-slate-200">
              <button
                type="button"
                onClick={logout}
                className="w-full flex items-center gap-2 px-3 py-2 text-xs font-medium text-slate-600 hover:text-red-700 hover:bg-red-50 rounded-lg"
              >
                <LogOut className="w-4 h-4" />
                Sign Out
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Main Content */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="h-[68px] bg-white/90 backdrop-blur-xl border-b border-slate-200/80 px-4 sm:px-8 flex items-center justify-between gap-4 sticky top-0 z-30">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="lg:hidden p-2 -ml-2 text-slate-600 hover:text-indigo-700 hover:bg-indigo-50 rounded-xl transition-colors"
              aria-label="Open menu"
            >
              <Menu className="w-5 h-5" />
            </button>
            <p className="text-xs sm:text-sm font-medium text-slate-500 truncate">
              <span>{isMentor ? 'Mentor Workspace' : 'Student Workspace'}</span>
              <span className="mx-2 text-slate-300">/</span>
              <span className="text-slate-900 font-semibold">{breadcrumb}</span>
            </p>
          </div>
          {headerAction && <div className="shrink-0">{headerAction}</div>}
        </header>

        <main className="flex-1 p-4 sm:p-7 lg:p-9 max-w-[1440px] w-full mx-auto portal-enter">{children}</main>
      </div>
    </div>
  );
}
