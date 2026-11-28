import React, { useEffect, useState } from 'react';
import { AppProvider, useApp } from './context/AppContext';
import { ErrorBoundary } from './components/ErrorBoundary';
import { ToastContainer } from './components/ToastContainer';
import { OfflineBanner } from './components/PWAInstallButton';
import { LandingPage } from './components/LandingPage';
import { AuthModal } from './components/AuthModal';
import { OnboardingWizard } from './components/OnboardingWizard';
import { WorkspaceShell, type WorkspaceTab } from './components/WorkspaceShell';
import {
  AdminTeacherDashboard,
  AuditLogView,
  BatchesManagementView,
  InstituteSettingsView,
  StudentsManagementView,
} from './components/InstituteAdminViews';
import { QuizGeneratorView } from './components/QuizGeneratorView';
import { QuizPlayerAndResults } from './components/QuizPlayerAndResults';
import { AnalyticsView } from './components/AnalyticsView';
import { AssignmentsView } from './components/AssignmentsView';
import { BattleRoomView } from './components/BattleRoomView';
import { StudyDocsView } from './components/StudyDocsView';
import {
  AnnouncementsView,
  BookmarksView,
  CertificatesView,
  FlashcardsView,
  QuestionBankView,
  SharedQuizzesView,
  StudentDashboardView,
  StudentSettingsView,
  StudyPlannerView,
} from './components/StudentToolsViews';
import type { Assignment, Quiz, QuizMode, QuizShare, QuizSource } from './types';

interface ActiveQuizSession {
  quiz: Quiz;
  mode: QuizMode;
  source: QuizSource;
  assignment?: Assignment;
  shareRecord?: QuizShare;
  docId?: string;
  docTitle?: string;
  topicIds?: string[];
  topicTitles?: string[];
}

const GyanArenaShell: React.FC = () => {
  const { currentUser, authReady, quizzes, shares, addToast } = useApp();

  const [authModalTab, setAuthModalTab] = useState<'student' | 'institute' | 'register' | null>(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      if (params.get('studentId')) return 'student';
    } catch {
      // ignore
    }
    return null;
  });

  const [activeTab, setActiveTab] = useState<WorkspaceTab>(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      if (params.get('battle')) return 'battle_rooms';
      if (params.get('share')) return 'shared_quizzes';
    } catch {
      // ignore
    }
    return 'dashboard';
  });

  const [activeQuizSession, setActiveQuizSession] = useState<ActiveQuizSession | null>(null);
  const [weakTopicsPrompt, setWeakTopicsPrompt] = useState<string>('');
  const [handledShareParam, setHandledShareParam] = useState(false);

  const [initialStudentId] = useState<string>(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      return params.get('studentId') || '';
    } catch {
      return '';
    }
  });

  // Reset tab to dashboard cleanly on user role changes
  useEffect(() => {
    if (!currentUser) {
      setActiveQuizSession(null);
      return;
    }
    try {
      const params = new URLSearchParams(window.location.search);
      const battleParam = params.get('battle');
      const shareParam = params.get('share');
      if (battleParam) {
        setActiveTab('battle_rooms');
      } else if (shareParam && !handledShareParam) {
        setHandledShareParam(true);
        const code = shareParam.trim().toUpperCase();
        const share = shares.find((s) => s.code === code);
        const quiz = quizzes.find((q) => q.id === share?.quizId || q.shareCode === code);
        if (quiz && share) {
          setActiveQuizSession({ quiz, mode: 'exam', source: 'shared', shareRecord: share });
        } else {
          setActiveTab('shared_quizzes');
        }
      }
    } catch {
      // ignore
    }
  }, [currentUser?.uid, shares, quizzes, handledShareParam]);

  // Wait briefly for initial auth check without flashing if needed
  if (!authReady && !currentUser) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-slate-950 text-slate-700 dark:text-slate-300">
        <div className="text-sm font-medium">Loading Gyan Arena...</div>
      </div>
    );
  }

  // Public Landing Screen when unauthenticated
  if (!currentUser) {
    return (
      <>
        <LandingPage onOpenAuth={(tab) => setAuthModalTab(tab)} />
        {authModalTab && (
          <AuthModal
            initialTab={authModalTab}
            initialStudentId={initialStudentId}
            onClose={() => setAuthModalTab(null)}
          />
        )}
      </>
    );
  }

  // Mandatory First-Login Onboarding Gate for Students
  if (currentUser.role === 'student' && !currentUser.onboardingComplete) {
    return <OnboardingWizard />;
  }

  const isAdmin = currentUser.role === 'admin';
  const isStaff = isAdmin || currentUser.role === 'teacher';

  const handleSelectTab = (tab: WorkspaceTab) => {
    setActiveQuizSession(null);
    setActiveTab(tab);
  };

  const renderContent = () => {
    if (activeQuizSession) {
      return (
        <QuizPlayerAndResults
          quiz={activeQuizSession.quiz}
          mode={activeQuizSession.mode}
          source={activeQuizSession.source}
          assignment={activeQuizSession.assignment}
          shareRecord={activeQuizSession.shareRecord}
          docId={activeQuizSession.docId}
          docTitle={activeQuizSession.docTitle}
          topicIds={activeQuizSession.topicIds}
          topicTitles={activeQuizSession.topicTitles}
          onExit={() => setActiveQuizSession(null)}
          onCreateAnotherTopicQuiz={() => {
            setActiveQuizSession(null);
            setActiveTab('study_docs');
          }}
          onGenerateWeakTopicsQuiz={(weakText) => {
            setWeakTopicsPrompt(weakText);
            setActiveQuizSession(null);
            setActiveTab('quiz_studio');
            addToast('info', 'Weak topics loaded into AI Quiz Studio.');
          }}
        />
      );
    }

    switch (activeTab) {
      case 'dashboard':
        return isStaff ? (
          <AdminTeacherDashboard onNavigate={handleSelectTab} />
        ) : (
          <StudentDashboardView
            onNavigate={handleSelectTab}
            onLaunchQuiz={(quiz, mode) =>
              setActiveQuizSession({ quiz, mode, source: 'self' })
            }
          />
        );

      case 'study_docs':
        return (
          <StudyDocsView
            onNavigate={handleSelectTab}
            onLaunchTopicQuiz={(quiz, mode, meta) =>
              setActiveQuizSession({
                quiz,
                mode,
                source: 'doc_topic',
                docId: meta.docId,
                docTitle: meta.docTitle,
                topicIds: meta.topicIds,
                topicTitles: meta.topicTitles,
              })
            }
          />
        );

      case 'quiz_studio':
        return (
          <QuizGeneratorView
            key={weakTopicsPrompt || 'studio'}
            initialTopicPrompt={weakTopicsPrompt}
            onLaunchQuiz={(quiz, mode, meta) => {
              setWeakTopicsPrompt('');
              setActiveQuizSession({
                quiz,
                mode,
                source: meta?.docId ? 'doc_topic' : 'self',
                docId: meta?.docId,
                docTitle: meta?.docTitle,
                topicIds: meta?.topicIds,
                topicTitles: meta?.topicTitles,
              });
            }}
          />
        );

      case 'assignments':
        return (
          <AssignmentsView
            onStartAssignment={(quiz, assignment) =>
              setActiveQuizSession({
                quiz,
                mode: 'exam',
                source: 'assignment',
                assignment,
                docId: assignment.docId || quiz.docId,
                topicIds: assignment.topicIds || quiz.topicIds,
                topicTitles: assignment.topicTitles,
              })
            }
          />
        );

      case 'battle_rooms':
        return <BattleRoomView />;

      case 'analytics':
        return isStaff ? (
          <AnalyticsView />
        ) : (
          <StudentDashboardView
            onNavigate={handleSelectTab}
            onLaunchQuiz={(quiz, mode) =>
              setActiveQuizSession({ quiz, mode, source: 'self' })
            }
          />
        );

      case 'students':
        return isStaff ? <StudentsManagementView /> : null;

      case 'batches':
        return isStaff ? <BatchesManagementView /> : null;

      case 'question_bank':
        return <QuestionBankView />;

      case 'flashcards':
        return <FlashcardsView />;

      case 'study_planner':
        return <StudyPlannerView />;

      case 'shared_quizzes':
        return (
          <SharedQuizzesView
            onLaunchShared={(quiz, share) =>
              setActiveQuizSession({ quiz, mode: 'exam', source: 'shared', shareRecord: share })
            }
          />
        );

      case 'announcements':
        return <AnnouncementsView />;

      case 'bookmarks':
        return <BookmarksView />;

      case 'certificates':
        return <CertificatesView />;

      case 'audit_log':
        return isAdmin ? <AuditLogView /> : null;

      case 'settings':
        return isAdmin ? <InstituteSettingsView /> : <StudentSettingsView />;

      default:
        return null;
    }
  };

  return (
    <WorkspaceShell activeTab={activeTab} onSelectTab={handleSelectTab}>
      {renderContent()}
    </WorkspaceShell>
  );
};

export default function App() {
  return (
    <ErrorBoundary>
      <AppProvider>
        <OfflineBanner />
        <GyanArenaShell />
        <ToastContainer />
      </AppProvider>
    </ErrorBoundary>
  );
}
