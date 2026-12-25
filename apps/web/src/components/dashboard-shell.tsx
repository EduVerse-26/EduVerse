'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useAuth } from '@/lib/auth-context';
import { NotificationsBell } from '@/components/notifications-bell';
import { GlobalSearch, type SearchAction } from '@/components/global-search';
import { cn } from '@/lib/utils';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem,
  DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  LayoutDashboard, Building2, UserCog, Users, GraduationCap, BookOpen,
  Calendar, BarChart3, Megaphone, ClipboardCheck, FolderOpen, FileText,
  HelpCircle, Code2, ClipboardList, MessageCircle, TrendingUp, Bell,
  Settings, LogOut, Moon, Sun, ChevronLeft, Menu, Search, Check, UserCircle, Video, ArrowLeftRight,
} from 'lucide-react';
import { useTheme } from 'next-themes';
import { getInitials } from '@eduverse/utils';
import type { NavItem } from '@eduverse/config';
import { ADMIN_NAV, HOD_NAV, FACULTY_NAV, STUDENT_NAV, ROLES } from '@eduverse/config';
import { useState } from 'react';
import { hiddenInApp, useIsNativeApp } from '@/lib/native';

const iconMap: Record<string, React.ComponentType<{ className?: string }>> = {
  LayoutDashboard, Building2, UserCog, Users, GraduationCap, BookOpen,
  Calendar, BarChart3, Megaphone, ClipboardCheck, FolderOpen, FileText,
  HelpCircle, Code2, ClipboardList, MessageCircle, TrendingUp, Bell, Settings, Video,
};

const iconFor = (name: string) => iconMap[name] || LayoutDashboard;

function NavIcon({ name, className }: { name: string; className?: string }) {
  const Icon = iconMap[name] || LayoutDashboard;
  return <Icon className={className} />;
}

interface DashboardShellProps {
  children: React.ReactNode;
  title: string;
}

export function DashboardShell({ children, title }: DashboardShellProps) {
  const { user, logout, isAuthenticated, isLoading } = useAuth();
  const pathname = usePathname();
  const router = require('next/navigation').useRouter();
  const { theme, setTheme } = useTheme();
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [expandedNav, setExpandedNav] = useState<string | null>(null);
  const inApp = useIsNativeApp();

  // Route protection
  require('react').useEffect(() => {
    if (!isLoading) {
      if (!isAuthenticated) {
        let baseRole = pathname.split('/')[1];
        const validRoles: string[] = ROLES.map(r => r.value);
        
        if (!baseRole || !validRoles.includes(baseRole)) {
          baseRole = 'student'; // Fallback
        }

        // Ensure we don't end up in an infinite redirect loop
        if (!pathname.endsWith('/login')) {
          window.location.href = `/${baseRole}/login`;
        }
      } else if (user && pathname.endsWith('/change-password') && pathname !== `/${user.role}/change-password`) {
        // Signed in, but on another role's change-password URL
        router.replace(`/${user.role}/change-password`);
      } else if (user?.mustChangePassword && pathname !== `/${user.role}/change-password`) {
        // First login (any role): must set a permanent password before using the dashboard
        router.replace(`/${user.role}/change-password`);
      }
    }
  }, [isLoading, isAuthenticated, pathname, user, router]);

  const isChangePasswordRoute = !!user && pathname === `/${user.role}/change-password`;

  // An HOD also has a faculty account (same login). Under /faculty they work as faculty.
  const isHodAsFaculty = user?.role === 'hod' && (pathname === '/faculty' || pathname.startsWith('/faculty/'));
  const viewRole = isHodAsFaculty ? 'faculty' : user?.role;

  const navItems: NavItem[] = (() => {
    switch (viewRole) {
      case 'admin': return ADMIN_NAV;
      case 'hod': return HOD_NAV;
      case 'faculty': return FACULTY_NAV;
      case 'student': return STUDENT_NAV;
      default: return [];
    }
  })()
    // The mobile apps leave out quizzes and coding exams (also from search)
    .filter(item => !(inApp && hiddenInApp(item.href)))
    .map(item => (inApp && item.children ? { ...item, children: item.children.filter(c => !hiddenInApp(c.href)) } : item));

  const searchActions: SearchAction[] = [
    { label: 'My Profile', hint: 'Account', icon: UserCircle, keywords: 'profile phone details', run: () => router.push(`/${viewRole}/profile`) },
    { label: 'Change Password', hint: 'Account', icon: Settings, keywords: 'password security reset', run: () => router.push(`/${user?.role}/change-password`) },
    ...(user?.role === 'hod'
      ? [{ label: isHodAsFaculty ? 'Switch to HOD' : 'Switch to Faculty', hint: 'Action', icon: ArrowLeftRight, keywords: 'switch role faculty hod teach', run: () => router.push(isHodAsFaculty ? '/hod' : '/faculty') }]
      : []),
    { label: theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme', hint: 'Action', icon: theme === 'dark' ? Sun : Moon, keywords: 'theme dark light mode', run: () => setTheme(theme === 'dark' ? 'light' : 'dark') },
    { label: 'Sign Out', hint: 'Action', icon: LogOut, keywords: 'logout log out exit', run: () => { logout(); } },
  ];

  const roleLabel = isHodAsFaculty
    ? { label: 'Faculty (HOD)' }
    : ROLES.find(r => r.value === user?.role);

  // Prevent rendering the shell if not authenticated to avoid flashing
  // Change-password screen is shown full-page, without sidebar/header
  if (!isLoading && isChangePasswordRoute) {
    return <>{children}</>;
  }

  if (isLoading || !isAuthenticated || user?.mustChangePassword || pathname.endsWith('/change-password')) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background">
        <div className="w-8 h-8 border-4 border-primary/30 border-t-primary rounded-full animate-spin" />
      </div>
    );
  }

  return (
    <div className="flex h-screen h-dvh overflow-hidden bg-background safe-x">
      {/* Mobile Backdrop */}
      {mobileOpen && (
        <div
          className="fixed inset-0 z-40 bg-background/80 backdrop-blur-sm lg:hidden"
          onClick={() => setMobileOpen(false)}
        />
      )}

      {/* Persistent Left Sidebar - Uizard SaaS PM Style */}
      <aside
        className={cn(
          "safe-top safe-bottom fixed inset-y-0 left-0 z-50 flex flex-col bg-sidebar text-sidebar-foreground shadow-raised transition-all duration-300 ease-in-out lg:static lg:z-auto lg:my-3 lg:ml-3 lg:rounded-[28px]",
          sidebarCollapsed ? "w-[72px]" : "w-[260px]",
          mobileOpen ? "translate-x-0" : "-translate-x-full lg:translate-x-0"
        )}
      >
        {/* Brand Header */}
        <div className="flex items-center gap-3 px-4 h-[72px]">
          <div className="flex items-center justify-center w-10 h-10 rounded-2xl bg-primary text-primary-foreground shadow-accent shrink-0">
            <GraduationCap className="w-5 h-5 text-white" />
          </div>
          {!sidebarCollapsed && (
            <div className="flex flex-col min-w-0 flex-1">
              <div className="flex items-center gap-2">
                <span className="text-[17px] font-semibold tracking-[-0.04em] truncate">EduVerse</span>
                <span className="font-mono text-[9px] font-medium px-2 py-0.5 rounded-full bg-background text-muted-foreground uppercase tracking-wider shadow-inset-sm">
                  SaaS
                </span>
              </div>
              <span className="text-[11px] text-muted-foreground truncate">Campus Management</span>
            </div>
          )}
        </div>

        {/* Navigation List with Generous Whitespace */}
        <nav className="flex-1 overflow-y-auto py-3 px-3 space-y-1.5">
          {navItems.map((item) => {
            const isActive = pathname === item.href || (item.href !== `/${viewRole}` && pathname.startsWith(item.href));
            if (item.children?.length) {
              const open = !sidebarCollapsed && (expandedNav === item.href || (expandedNav === null && isActive));
              return (
                <div key={item.href} className="space-y-1">
                  <button
                    type="button"
                    onClick={() => {
                      if (sidebarCollapsed) { router.push(item.children![0].href); return; }
                      setExpandedNav(open ? '' : item.href);
                    }}
                    aria-expanded={open}
                    className={cn('sidebar-link group w-full', isActive ? 'text-primary font-semibold' : 'sidebar-link-inactive')}
                    title={sidebarCollapsed ? item.label : undefined}
                  >
                    <NavIcon name={item.icon} className={cn('w-4 h-4 shrink-0 transition-colors', isActive ? 'text-primary' : 'text-muted-foreground group-hover:text-foreground')} />
                    {!sidebarCollapsed && <span className="truncate">{item.label}</span>}
                    {!sidebarCollapsed && <ChevronLeft className={cn('ml-auto w-3.5 h-3.5 transition-transform duration-200', open ? '-rotate-90' : 'rotate-0')} />}
                  </button>
                  {open && (
                    <div className="ml-5 pl-3 border-l border-border/70 space-y-1">
                      {item.children.map(child => {
                        const childActive = pathname === child.href || pathname.startsWith(child.href + '/');
                        return (
                          <Link
                            key={child.href}
                            href={child.href}
                            onClick={() => setMobileOpen(false)}
                            className={cn('sidebar-link !py-2 text-[13px]', childActive ? 'sidebar-link-active' : 'sidebar-link-inactive')}
                          >
                            <NavIcon name={child.icon} className={cn('w-3.5 h-3.5 shrink-0', childActive ? 'text-primary' : 'text-muted-foreground')} />
                            <span className="truncate">{child.label}</span>
                          </Link>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            }
            return (
              <Link
                key={item.href}
                href={item.href}
                onClick={() => setMobileOpen(false)}
                className={cn(
                  'sidebar-link group',
                  isActive ? 'sidebar-link-active' : 'sidebar-link-inactive'
                )}
                title={sidebarCollapsed ? item.label : undefined}
              >
                <NavIcon
                  name={item.icon}
                  className={cn(
                    "w-4 h-4 shrink-0 transition-colors",
                    isActive ? "text-primary" : "text-muted-foreground group-hover:text-foreground"
                  )}
                />
                {!sidebarCollapsed && <span className="truncate">{item.label}</span>}
                {item.badge && !sidebarCollapsed && (
                  <span className="ml-auto flex items-center justify-center h-5 min-w-[20px] px-1.5 rounded-full text-[11px] font-medium bg-primary/10 text-primary">
                    {item.badge}
                  </span>
                )}
              </Link>
            );
          })}
        </nav>

        {/* Sidebar Footer: User / Theme / Collapse */}
        <div className="p-3 flex flex-col gap-2">
          {!sidebarCollapsed && (
            <div className="flex items-center justify-between px-2 py-1">
              <span className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
                Theme
              </span>
              <Button
                variant="ghost"
                size="sm"
                className="h-7 w-7 p-0 rounded-full text-muted-foreground hover:text-foreground"
                onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
                title="Toggle Theme"
              >
                <Sun className="h-4 w-4 rotate-0 scale-100 transition-all dark:-rotate-90 dark:scale-0" />
                <Moon className="absolute h-4 w-4 rotate-90 scale-0 transition-all dark:rotate-0 dark:scale-100" />
              </Button>
            </div>
          )}

          <button
            onClick={() => setSidebarCollapsed(!sidebarCollapsed)}
            className="hidden lg:flex items-center justify-center w-full h-9 rounded-full text-muted-foreground hover:text-foreground hover:shadow-raised-sm active:shadow-inset transition-all"
            title={sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"}
          >
            <ChevronLeft className={cn("w-4 h-4 transition-transform duration-200", sidebarCollapsed && "rotate-180")} />
            {!sidebarCollapsed && <span className="text-xs ml-2">Collapse</span>}
          </button>
        </div>
      </aside>

      {/* Main Content Shell */}
      <div className="flex-1 flex flex-col min-w-0 overflow-hidden safe-top">
        {/* Modern Top Header Bar */}
        <header className="flex items-center justify-between gap-2 h-16 sm:h-[72px] px-4 sm:px-6 md:px-8 bg-background/85 backdrop-blur-md z-10 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <button
              onClick={() => setMobileOpen(true)}
              className="lg:hidden p-2 rounded-full bg-card shadow-raised-sm text-muted-foreground hover:text-foreground active:shadow-inset"
              aria-label="Open mobile navigation"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="min-w-0">
              <h1 className="text-lg sm:text-xl font-semibold tracking-[-0.045em] text-foreground truncate">{title}</h1>
            </div>
          </div>

          <div className="flex items-center gap-1 sm:gap-3 shrink-0">
            {/* Search: pages and actions of this dashboard (⌘K / Ctrl+K) */}
            <GlobalSearch navItems={navItems} iconFor={iconFor} actions={searchActions} />

            {/* Notifications */}
            <NotificationsBell />

            {/* Theme Toggle Button in Header */}
            <Button
              variant="ghost"
              size="icon"
              className="hidden sm:inline-flex rounded-full h-10 w-10 text-muted-foreground hover:text-foreground"
              onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
              title="Toggle theme"
            >
              <Sun className="h-4 w-4 rotate-0 scale-100 transition-all dark:-rotate-90 dark:scale-0" />
              <Moon className="absolute h-4 w-4 rotate-90 scale-0 transition-all dark:rotate-0 dark:scale-100" />
            </Button>

            {/* User Dropdown Menu */}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button className="flex items-center gap-2.5 pl-1 sm:pl-3 pr-1 py-1 rounded-full transition-all hover:shadow-raised-sm active:shadow-inset">
                  <div className="hidden sm:block text-right">
                    <p className="text-xs font-semibold leading-none text-foreground">{user?.name}</p>
                    <p className="text-[10px] text-muted-foreground mt-0.5">{roleLabel?.label}</p>
                  </div>
                  <Avatar className="h-9 w-9 rounded-full">
                    <AvatarFallback className="text-xs font-medium bg-primary/10 text-primary">
                      {user?.name ? getInitials(user.name) : '?'}
                    </AvatarFallback>
                  </Avatar>
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-60 p-2">
                <DropdownMenuLabel className="p-2">
                  <p className="text-sm font-semibold text-foreground">{user?.name}</p>
                  <p className="text-xs text-muted-foreground truncate">{user?.email}</p>
                  <div className="mt-1.5 inline-block text-[10px] font-medium px-2 py-0.5 rounded-full bg-primary/10 text-primary">
                    {roleLabel?.label}
                  </div>
                </DropdownMenuLabel>

                {user?.role === 'hod' && (
                  <>
                    <DropdownMenuItem
                      onClick={() => router.push(isHodAsFaculty ? '/hod' : '/faculty')}
                      className="cursor-pointer rounded-xl p-2 font-medium text-primary focus:text-primary"
                    >
                      <ArrowLeftRight className="w-4 h-4 mr-2" />
                      {isHodAsFaculty ? 'Switch to HOD' : 'Switch to Faculty'}
                    </DropdownMenuItem>
                    <DropdownMenuSeparator />
                  </>
                )}
                <DropdownMenuItem onClick={() => router.push(`/${viewRole}/profile`)} className="cursor-pointer rounded-xl p-2">
                  <UserCircle className="w-4 h-4 mr-2" />
                  My Profile
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => router.push(`/${user?.role}/change-password`)} className="cursor-pointer rounded-xl p-2">
                  <Settings className="w-4 h-4 mr-2" />
                  Change Password
                </DropdownMenuItem>
                <DropdownMenuItem onClick={logout} className="text-destructive cursor-pointer rounded-xl p-2 focus:bg-destructive/10">
                  <LogOut className="w-4 h-4 mr-2" />
                  Sign Out
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </header>

        {/* Page Content Viewport */}
        <main className="flex-1 overflow-y-auto overscroll-contain px-4 sm:px-6 md:px-8 pt-2 pb-[calc(2rem+env(safe-area-inset-bottom))] bg-background">
          <div className="max-w-7xl mx-auto animate-fade-in">
            {inApp && hiddenInApp(pathname) ? (
              <div className="max-w-md mx-auto mt-16 text-center space-y-3 rounded-[28px] bg-card shadow-raised p-8">
                <h2 className="text-lg font-semibold tracking-[-0.03em]">Open this on the website</h2>
                <p className="text-sm text-muted-foreground">
                  Quizzes and coding exams aren't available in the mobile app. Use EduVerse on a computer to take or manage them.
                </p>
                <Button onClick={() => router.push(`/${viewRole}`)} className="mt-2">Back to dashboard</Button>
              </div>
            ) : (
              children
            )}
          </div>
        </main>
      </div>
    </div>
  );
}
