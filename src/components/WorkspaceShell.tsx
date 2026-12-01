import React, { useState } from 'react';
import {
  Award,
  BarChart3,
  Bell,
  BookOpen,
  ClipboardList,
  Database,
  FileText,
  Globe,
  LayoutDashboard,
  LogOut,
  Megaphone,
  Menu,
  Moon,
  Settings,
  Shield,
  ShieldAlert,
  Sparkles,
  Sun,
  Swords,
  Users,
  X,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { t } from '../i18n/translations';
import { PWAInstallButton } from './PWAInstallButton';
import { BrandWordmark } from './BrandWordmark';

export type WorkspaceTab =
  | 'dashboard'
  | 'clan'
  | 'study_docs'
  | 'quiz_studio'
  | 'assignments'
  | 'battle_rooms'
  | 'analytics'
  | 'batches'
  | 'students'
  | 'question_bank'
  | 'announcements'
  | 'certificates'
  | 'audit_log'
  | 'settings';

interface WorkspaceShellProps {
  activeTab: WorkspaceTab;
  onSelectTab: (tab: WorkspaceTab) => void;
  children: React.ReactNode;
}

export const WorkspaceShell: React.FC<WorkspaceShellProps> = ({
  activeTab,
  onSelectTab,
  children,
}) => {
  const {
    currentUser,
    institute,
    theme,
    toggleTheme,
    language,
    setLanguage,
    notifications,
    markNotificationRead,
    logout,
  } = useApp();

  const [mobileOpen, setMobileOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);

  if (!currentUser) return null;

  const myNotifications = notifications.filter((n) => n.userId === currentUser.uid);
  const unreadCount = myNotifications.filter((n) => !n.read).length;

  const isStaff = currentUser.role === 'teacher' || currentUser.role === 'admin';

  const navItems: Array<{ id: WorkspaceTab; label: string; icon: React.ReactNode }> =
    currentUser.role === 'student'
      ? [
          { id: 'dashboard', label: t(language, 'dashboard'), icon: <LayoutDashboard className="w-4 h-4" /> },
          { id: 'study_docs', label: t(language, 'teacherDocs'), icon: <FileText className="w-4 h-4" /> },
          { id: 'analytics', label: 'Standing & Bloom', icon: <BarChart3 className="w-4 h-4" /> },
          { id: 'clan', label: t(language, 'clan'), icon: <Shield className="w-4 h-4" /> },
          { id: 'quiz_studio', label: t(language, 'quizGenerator'), icon: <Sparkles className="w-4 h-4" /> },
          { id: 'assignments', label: t(language, 'assignments'), icon: <ClipboardList className="w-4 h-4" /> },
          { id: 'battle_rooms', label: t(language, 'battleRooms'), icon: <Swords className="w-4 h-4" /> },
          { id: 'announcements', label: t(language, 'announcements'), icon: <Megaphone className="w-4 h-4" /> },
          { id: 'certificates', label: 'Certificates', icon: <Award className="w-4 h-4" /> },
          { id: 'settings', label: t(language, 'settings'), icon: <Settings className="w-4 h-4" /> },
        ]
      : [
          { id: 'dashboard', label: t(language, 'dashboard'), icon: <LayoutDashboard className="w-4 h-4" /> },
          { id: 'study_docs', label: t(language, 'studyDocs'), icon: <FileText className="w-4 h-4" /> },
          { id: 'analytics', label: t(language, 'analytics'), icon: <BarChart3 className="w-4 h-4" /> },
          { id: 'clan', label: t(language, 'clan'), icon: <Shield className="w-4 h-4" /> },
          { id: 'students', label: t(language, 'students'), icon: <Users className="w-4 h-4" /> },
          { id: 'batches', label: t(language, 'batches'), icon: <BookOpen className="w-4 h-4" /> },
          { id: 'assignments', label: t(language, 'assignments'), icon: <ClipboardList className="w-4 h-4" /> },
          { id: 'question_bank', label: t(language, 'questionBank'), icon: <Database className="w-4 h-4" /> },
          { id: 'battle_rooms', label: t(language, 'battleRooms'), icon: <Swords className="w-4 h-4" /> },
          { id: 'announcements', label: t(language, 'announcements'), icon: <Megaphone className="w-4 h-4" /> },
          ...(currentUser.role === 'admin'
            ? [
                { id: 'audit_log' as WorkspaceTab, label: t(language, 'auditLog'), icon: <ShieldAlert className="w-4 h-4" /> },
                { id: 'settings' as WorkspaceTab, label: t(language, 'settings'), icon: <Settings className="w-4 h-4" /> },
              ]
            : [{ id: 'settings' as WorkspaceTab, label: t(language, 'settings'), icon: <Settings className="w-4 h-4" /> }]),
        ];

  const mobileBottomTabs: Array<{ id: WorkspaceTab; shortLabel: string; icon: React.ReactNode }> = isStaff
    ? [
        { id: 'study_docs', shortLabel: 'Docs & PDFs', icon: <FileText className="w-5 h-5" /> },
        { id: 'analytics', shortLabel: 'Bloom Matrix', icon: <BarChart3 className="w-5 h-5" /> },
        { id: 'clan', shortLabel: 'CLAN', icon: <Shield className="w-5 h-5" /> },
        { id: 'dashboard', shortLabel: 'Staff Home', icon: <LayoutDashboard className="w-5 h-5" /> },
      ]
    : [
        { id: 'study_docs', shortLabel: 'Study Topics', icon: <FileText className="w-5 h-5" /> },
        { id: 'assignments', shortLabel: 'Quizzes', icon: <ClipboardList className="w-5 h-5" /> },
        { id: 'analytics', shortLabel: 'Bloom', icon: <BarChart3 className="w-5 h-5" /> },
        { id: 'clan', shortLabel: 'CLAN', icon: <Shield className="w-5 h-5" /> },
      ];

  const activeLabel = navItems.find((i) => i.id === activeTab)?.label || 'Workspace';

  const SidebarContent = (
    <div className="h-full flex flex-col justify-between p-4 bg-white dark:bg-[#0d212b] shadow-[1px_0_12px_rgba(0,36,43,0.04)]">
      <div className="space-y-6">
        <div className="px-2 pt-1">
          <div className="flex items-center gap-2">
            <div className="text-base sm:text-lg text-[#00242b] dark:text-[#eaf1ff]">
              <BrandWordmark />
            </div>
          </div>
          <div className="flex items-center gap-2 mt-1.5 min-w-0">
            <span className="px-2 py-0.5 rounded bg-[#0e3a43] text-[#86f2e4] font-display text-[10px] font-bold uppercase tracking-wider whitespace-nowrap shrink-0">
              HAP-101
            </span>
            <p className="text-xs text-[#41484a] dark:text-[#9eb5bd] truncate">{institute.name}</p>
          </div>
        </div>

        <nav className="space-y-1" aria-label="Workspace navigation">
          {navItems.map((item) => {
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  onSelectTab(item.id);
                  setMobileOpen(false);
                }}
                className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-semibold transition-all whitespace-nowrap ${
                  isActive
                    ? 'bg-[#00242b] text-white dark:bg-[#006a61] shadow-sm'
                    : 'text-[#41484a] dark:text-[#9eb5bd] hover:bg-[#eff4ff] dark:hover:bg-[#102a36] hover:text-[#00242b] dark:hover:text-[#eaf1ff]'
                }`}
              >
                <span className={isActive ? 'text-[#86f2e4]' : 'text-[#006a61] dark:text-[#6bd8cb]'}>
                  {item.icon}
                </span>
                <span className="truncate font-display">{item.label}</span>
              </button>
            );
          })}
        </nav>
      </div>

      <div className="pt-4 mt-4 border-t border-[#e5eeff] dark:border-[#163645] space-y-3">
        <div className="flex items-center gap-3 px-2 py-2 rounded-xl bg-[#eff4ff] dark:bg-[#102a36]">
          <div
            style={{ backgroundColor: currentUser.avatarColor || '#006a61' }}
            className="w-9 h-9 rounded-full flex items-center justify-center text-white text-xs font-bold shrink-0 shadow-sm"
          >
            {(currentUser.displayName || currentUser.fullName).slice(0, 2).toUpperCase()}
          </div>
          <div className="min-w-0">
            <p className="text-xs font-bold text-[#00242b] dark:text-[#eaf1ff] truncate">
              {currentUser.displayName || currentUser.fullName}
            </p>
            <p className="text-[11px] text-[#41484a] dark:text-[#9eb5bd] capitalize truncate">
              {currentUser.role} {currentUser.studentId ? `· ${currentUser.studentId}` : ''}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => logout()}
          className="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-semibold text-[#41484a] dark:text-[#9eb5bd] hover:bg-[#ffdad6]/50 hover:text-[#93000a] dark:hover:bg-[#4a1216]/40 dark:hover:text-[#ffdad6] transition-colors"
        >
          <LogOut className="w-4 h-4" />
          <span>{t(language, 'signOut')}</span>
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex bg-[#f8f9ff] dark:bg-[#07131a] text-[#0b1c30] dark:text-[#eaf1ff]">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:block w-64 shrink-0 no-print sticky top-0 h-screen overflow-y-auto no-scrollbar">
        {SidebarContent}
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex no-print">
          <div className="w-72 h-full overflow-y-auto">{SidebarContent}</div>
          <button
            type="button"
            aria-label="Close navigation menu"
            onClick={() => setMobileOpen(false)}
            className="flex-1 bg-[#00242b]/50 backdrop-blur-xs"
          />
        </div>
      )}

      <div className="flex-1 flex flex-col min-w-0">
        {/* Clinical Glass Top Bar */}
        <header className="no-print sticky top-0 z-30 h-14 lg:h-16 bg-[#f8f9ff]/85 dark:bg-[#07131a]/85 backdrop-blur-xl shadow-[0_1px_8px_rgba(0,0,0,0.04)] dark:shadow-[0_1px_8px_rgba(0,0,0,0.3)] px-4 sm:px-6 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              aria-label="Open navigation menu"
              onClick={() => setMobileOpen(true)}
              className="lg:hidden p-2 rounded-lg bg-[#e5eeff] dark:bg-[#163645] text-[#00242b] dark:text-[#eaf1ff] hover:bg-[#dce9ff] transition-colors"
            >
              <Menu className="w-4 h-4" />
            </button>
            <div className="flex items-center gap-2 text-sm min-w-0">
              <span className="hidden sm:inline-flex px-2 py-0.5 rounded bg-[#0e3a43] text-[#86f2e4] font-display text-[11px] font-bold uppercase tracking-wider shrink-0">
                {institute.code}
              </span>
              <span className="font-display font-bold text-[#00242b] dark:text-[#eaf1ff] truncate">
                {activeLabel}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0 relative">
            <span className="hidden md:inline-block px-2.5 py-1 rounded-md bg-[#e5eeff] dark:bg-[#163645] text-[#006a61] dark:text-[#6bd8cb] font-display text-[11px] font-bold">
              B.Pharm Portal
            </span>
            <PWAInstallButton />
            <button
              type="button"
              aria-label="Switch language"
              onClick={() => setLanguage(language === 'en' ? 'hi' : 'en')}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#e5eeff] dark:bg-[#163645] text-[#00242b] dark:text-[#eaf1ff] text-xs font-semibold hover:bg-[#dce9ff] dark:hover:bg-[#1c4252] transition-colors whitespace-nowrap"
            >
              <Globe className="w-3.5 h-3.5 text-[#006a61] dark:text-[#6bd8cb]" />
              <span className="hidden sm:inline">{language === 'en' ? 'EN' : 'हिंदी'}</span>
            </button>
            <button
              type="button"
              aria-label="Toggle theme"
              onClick={toggleTheme}
              className="p-2 rounded-lg bg-[#e5eeff] dark:bg-[#163645] text-[#00242b] dark:text-[#eaf1ff] hover:bg-[#dce9ff] dark:hover:bg-[#1c4252] transition-colors"
            >
              {theme === 'light' ? <Moon className="w-4 h-4" /> : <Sun className="w-4 h-4 text-[#ffb95f]" />}
            </button>
            <button
              type="button"
              aria-label={`Notifications (${unreadCount} unread)`}
              onClick={() => setNotifOpen((p) => !p)}
              className="relative p-2 rounded-lg bg-[#e5eeff] dark:bg-[#163645] text-[#00242b] dark:text-[#eaf1ff] hover:bg-[#dce9ff] dark:hover:bg-[#1c4252] transition-colors"
            >
              <Bell className="w-4 h-4" />
              {unreadCount > 0 && (
                <span className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-[#db8c00] text-white text-[10px] font-bold flex items-center justify-center tabular-nums">
                  {unreadCount}
                </span>
              )}
            </button>

            {notifOpen && (
              <div className="absolute right-0 top-12 w-80 rounded-xl bg-white dark:bg-[#0d212b] shadow-[0_10px_30px_rgba(0,36,43,0.14)] p-3 z-40 space-y-2">
                <div className="flex items-center justify-between px-1">
                  <span className="text-xs font-display font-bold text-[#00242b] dark:text-[#eaf1ff]">Notifications</span>
                  <button
                    type="button"
                    aria-label="Close notifications"
                    onClick={() => setNotifOpen(false)}
                    className="p-1 text-[#71787a] hover:text-[#00242b] dark:hover:text-white"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
                {myNotifications.length === 0 ? (
                  <p className="text-xs text-[#41484a] dark:text-[#9eb5bd] px-1 py-3">You are all caught up.</p>
                ) : (
                  <div className="max-h-64 overflow-y-auto space-y-1.5">
                    {myNotifications.slice(0, 8).map((n) => (
                      <button
                        key={n.id}
                        type="button"
                        onClick={() => markNotificationRead(n.id)}
                        className={`w-full text-left p-2.5 rounded-lg transition-colors ${
                          n.read
                            ? 'bg-[#eff4ff]/50 dark:bg-[#102a36]/40 opacity-70'
                            : 'bg-[#eff4ff] dark:bg-[#102a36]'
                        }`}
                      >
                        <p className="text-xs font-semibold text-[#00242b] dark:text-[#eaf1ff]">{n.title}</p>
                        <p className="text-[11px] text-[#41484a] dark:text-[#9eb5bd] mt-0.5">{n.message}</p>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        </header>

        <main className="flex-1 min-w-0 p-4 sm:p-6 lg:p-8 pb-20 lg:pb-12 max-w-[1360px] w-full mx-auto">
          {children}
        </main>
      </div>

      {/* Mobile Bottom Tab Bar (Thumb-Zone Ergonomics <= 60px) */}
      <nav
        aria-label="Mobile quick tabs"
        className="lg:hidden fixed bottom-0 inset-x-0 z-30 h-[60px] bg-white/90 dark:bg-[#0d212b]/90 backdrop-blur-xl shadow-[0_-1px_8px_rgba(0,0,0,0.06)] no-print"
      >
        <div className="grid grid-cols-4 h-full max-w-lg mx-auto px-1">
          {mobileBottomTabs.map((tab) => {
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => onSelectTab(tab.id)}
                className={`flex flex-col items-center justify-center gap-0.5 min-h-[44px] px-1 transition-colors ${
                  isActive
                    ? 'text-[#006a61] dark:text-[#6bd8cb] font-semibold'
                    : 'text-[#41484a] dark:text-[#9eb5bd] hover:text-[#00242b] dark:hover:text-[#eaf1ff]'
                }`}
              >
                {tab.icon}
                <span className="font-display text-[10px] leading-tight truncate w-full text-center">
                  {tab.shortLabel}
                </span>
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
};
