import React, { useState } from 'react';
import {
  Award,
  BarChart3,
  Bell,
  BookMarked,
  BookOpen,
  Calendar,
  ClipboardList,
  Database,
  FileText,
  Globe,
  Layers,
  LayoutDashboard,
  LogOut,
  Megaphone,
  Menu,
  Moon,
  Settings,
  Share2,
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

export type WorkspaceTab =
  | 'dashboard'
  | 'study_docs'
  | 'quiz_studio'
  | 'assignments'
  | 'battle_rooms'
  | 'analytics'
  | 'batches'
  | 'students'
  | 'question_bank'
  | 'flashcards'
  | 'study_planner'
  | 'shared_quizzes'
  | 'announcements'
  | 'bookmarks'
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

  const navItems: Array<{ id: WorkspaceTab; label: string; icon: React.ReactNode }> =
    currentUser.role === 'student'
      ? [
          { id: 'dashboard', label: t(language, 'dashboard'), icon: <LayoutDashboard className="w-4 h-4" /> },
          { id: 'study_docs', label: t(language, 'teacherDocs'), icon: <FileText className="w-4 h-4" /> },
          { id: 'quiz_studio', label: t(language, 'quizGenerator'), icon: <Sparkles className="w-4 h-4" /> },
          { id: 'assignments', label: t(language, 'assignments'), icon: <ClipboardList className="w-4 h-4" /> },
          { id: 'battle_rooms', label: t(language, 'battleRooms'), icon: <Swords className="w-4 h-4" /> },
          { id: 'flashcards', label: t(language, 'flashcards'), icon: <Layers className="w-4 h-4" /> },
          { id: 'study_planner', label: t(language, 'studyPlanner'), icon: <Calendar className="w-4 h-4" /> },
          { id: 'shared_quizzes', label: t(language, 'sharedQuizzes'), icon: <Share2 className="w-4 h-4" /> },
          { id: 'bookmarks', label: t(language, 'bookmarks'), icon: <BookMarked className="w-4 h-4" /> },
          { id: 'announcements', label: t(language, 'announcements'), icon: <Megaphone className="w-4 h-4" /> },
          { id: 'certificates', label: 'Certificates', icon: <Award className="w-4 h-4" /> },
          { id: 'settings', label: t(language, 'settings'), icon: <Settings className="w-4 h-4" /> },
        ]
      : [
          { id: 'dashboard', label: t(language, 'dashboard'), icon: <LayoutDashboard className="w-4 h-4" /> },
          { id: 'study_docs', label: t(language, 'studyDocs'), icon: <FileText className="w-4 h-4" /> },
          { id: 'analytics', label: t(language, 'analytics'), icon: <BarChart3 className="w-4 h-4" /> },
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

  const activeLabel = navItems.find((i) => i.id === activeTab)?.label || 'Workspace';

  const SidebarContent = (
    <div className="h-full flex flex-col justify-between p-4 bg-white dark:bg-slate-900 border-r border-slate-200 dark:border-slate-800">
      <div className="space-y-6">
        <div className="px-2 pt-1">
          <p className="font-display text-lg font-bold tracking-tight text-slate-900 dark:text-slate-100">
            {t(language, 'brandName')}
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">{institute.name}</p>
        </div>

        <nav className="space-y-1" aria-label="Workspace navigation">
          {navItems.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                onSelectTab(item.id);
                setMobileOpen(false);
              }}
              className={`w-full flex items-center gap-3 px-3 py-2 rounded-lg text-sm font-medium transition-colors whitespace-nowrap ${
                activeTab === item.id
                  ? 'bg-blue-800 text-white'
                  : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              {item.icon}
              <span className="truncate">{item.label}</span>
            </button>
          ))}
        </nav>
      </div>

      <div className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-3">
        <div className="flex items-center gap-3 px-2">
          <div
            style={{ backgroundColor: currentUser.avatarColor || institute.primaryColor }}
            className="w-8 h-8 rounded-full flex items-center justify-center text-white text-xs font-bold shrink-0"
          >
            {(currentUser.displayName || currentUser.fullName).slice(0, 2).toUpperCase()}
          </div>
          <div className="min-w-0">
            <p className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
              {currentUser.displayName || currentUser.fullName}
            </p>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 capitalize">
              {currentUser.role} {currentUser.studentId ? `· ${currentUser.studentId}` : ''}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => logout()}
          className="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
        >
          <LogOut className="w-4 h-4" />
          <span>{t(language, 'signOut')}</span>
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:block w-64 shrink-0 no-print">{SidebarContent}</aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex no-print">
          <div className="w-64 h-full">{SidebarContent}</div>
          <button
            type="button"
            aria-label="Close navigation menu"
            onClick={() => setMobileOpen(false)}
            className="flex-1 bg-slate-950/50"
          />
        </div>
      )}

      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Bar */}
        <header className="no-print h-16 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 px-4 sm:px-6 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              aria-label="Open navigation menu"
              onClick={() => setMobileOpen(true)}
              className="lg:hidden p-2 rounded-lg border border-slate-200 dark:border-slate-800"
            >
              <Menu className="w-4 h-4" />
            </button>
            <div className="flex items-center gap-2 text-sm min-w-0">
              <span className="text-slate-500 dark:text-slate-400 hidden sm:inline truncate">{institute.code}</span>
              <span className="text-slate-400 hidden sm:inline">/</span>
              <span className="font-semibold text-slate-900 dark:text-slate-100 truncate">{activeLabel}</span>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0 relative">
            <PWAInstallButton />
            <button
              type="button"
              aria-label="Switch language"
              onClick={() => setLanguage(language === 'en' ? 'hi' : 'en')}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-800 text-xs font-medium hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
            >
              <Globe className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">{language === 'en' ? 'EN' : 'हिंदी'}</span>
            </button>
            <button
              type="button"
              aria-label="Toggle theme"
              onClick={toggleTheme}
              className="p-2 rounded-lg border border-slate-200 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              {theme === 'light' ? <Moon className="w-4 h-4" /> : <Sun className="w-4 h-4" />}
            </button>
            <button
              type="button"
              aria-label={`Notifications (${unreadCount} unread)`}
              onClick={() => setNotifOpen((p) => !p)}
              className="relative p-2 rounded-lg border border-slate-200 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <Bell className="w-4 h-4" />
              {unreadCount > 0 && (
                <span className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-amber-600 text-white text-[10px] font-bold flex items-center justify-center tabular-nums">
                  {unreadCount}
                </span>
              )}
            </button>

            {notifOpen && (
              <div className="absolute right-0 top-12 w-80 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-lg p-3 z-40 space-y-2">
                <div className="flex items-center justify-between px-1">
                  <span className="text-xs font-semibold">Notifications</span>
                  <button
                    type="button"
                    aria-label="Close notifications"
                    onClick={() => setNotifOpen(false)}
                    className="p-1 text-slate-400 hover:text-slate-700"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
                {myNotifications.length === 0 ? (
                  <p className="text-xs text-slate-500 px-1 py-3">You are all caught up.</p>
                ) : (
                  <div className="max-h-64 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
                    {myNotifications.slice(0, 8).map((n) => (
                      <button
                        key={n.id}
                        type="button"
                        onClick={() => markNotificationRead(n.id)}
                        className={`w-full text-left p-2 rounded-md transition-colors ${
                          n.read ? 'opacity-65' : 'bg-blue-50/60 dark:bg-blue-950/20'
                        }`}
                      >
                        <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">{n.title}</p>
                        <p className="text-[11px] text-slate-600 dark:text-slate-400 mt-0.5">{n.message}</p>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        </header>

        <main className="flex-1 min-w-0 p-4 sm:p-6 lg:p-8 pb-16 max-w-[1360px] w-full mx-auto">{children}</main>
      </div>
    </div>
  );
};
