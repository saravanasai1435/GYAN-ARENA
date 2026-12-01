import React, { useEffect, useState } from 'react';
import { AppProvider, useApp } from './context/AppContext';
import { ErrorBoundary } from './components/ErrorBoundary';
import { ToastContainer } from './components/ToastContainer';
import { OfflineBanner } from './components/PWAInstallButton';
import { LandingPage } from './components/LandingPage';
import { AuthModal } from './components/AuthModal';
import { OnboardingWizard } from './components/OnboardingWizard';
import { WorkspaceShell, type WorkspaceTab } from './components/WorkspaceShell';
import { BrandWordmark } from './components/BrandWordmark';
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
import { ClanView } from './components/ClanView';
import { StudyDocsView } from './components/StudyDocsView';
import {
  AnnouncementsView,
  CertificatesView,
  QuestionBankView,
  StudentDashboardView,
  StudentSettingsView,
} from './components/StudentToolsViews';
import type { Assignment, Quiz, QuizMode, QuizSource } from './types';

interface ActiveQuizSession {
  quiz: Quiz;
  mode: QuizMode;
  source: QuizSource;
  assignment?: Assignment;
  docId?: string;
  docTitle?: string;
  topicIds?: string[];
  topicTitles?: string[];
  readingTimeSec?: number;
  attemptNumber?: number;
}

const AppShell: React.FC = () => {
  const { currentUser, authReady, addToast } = useApp();

  const [authModalTab, setAuthModalTab] = useState<'student' | 'staff' | null>(() => {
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
    } catch {
      // ignore
    }
    return 'dashboard';
  });

  const [activeQuizSession, setActiveQuizSession] = useState<ActiveQuizSession | null>(null);
  const [weakTopicsPrompt, setWeakTopicsPrompt] = useState<string>('');

  const [initialStudentId] = useState<string>(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      return params.get('studentId') || '';
    } catch {
      return '';
    }
  });

  useEffect(() => {
    setActiveQuizSession(null);
    if (!currentUser) {
      setActiveTab('dashboard');
      return;
    }
    setActiveTab('dashboard');
    window.scrollTo({ top: 0, behavior: 'auto' });
    try {
      const params = new URLSearchParams(window.location.search);
      const battleParam = params.get('battle');
      if (battleParam) {
        setActiveTab('battle_rooms');
      }
    } catch {
      // ignore
    }
  }, [currentUser?.uid]);

  if (!authReady && !currentUser) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#f8f9ff] dark:bg-[#07131a] text-[#0b1c30] dark:text-[#eaf1ff]">
        <div className="text-sm font-medium flex items-center gap-2 px-5 py-3 rounded-xl bg-white dark:bg-[#0d212b] shadow-sm">
          <span>Loading</span>
          <BrandWordmark />
          <span>...</span>
        </div>
      </div>
    );
  }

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

  if (currentUser.role === 'student' && !currentUser.onboardingComplete) {
    return <OnboardingWizard />;
  }

  const isAdmin = currentUser.role === 'admin';
  const isStaff = isAdmin || currentUser.role === 'teacher';

  const handleSelectTab = (tab: WorkspaceTab) => {
    setActiveQuizSession(null);
    setActiveTab(tab);
    window.scrollTo({ top: 0, behavior: 'auto' });
  };

  const renderContent = () => {
    if (activeQuizSession) {
      return (
        <QuizPlayerAndResults
          key={`${activeQuizSession.quiz.id}-${activeQuizSession.attemptNumber || 1}`}
          quiz={activeQuizSession.quiz}
          mode={activeQuizSession.mode}
          source={activeQuizSession.source}
          assignment={activeQuizSession.assignment}
          docId={activeQuizSession.docId}
          docTitle={activeQuizSession.docTitle}
          topicIds={activeQuizSession.topicIds}
          topicTitles={activeQuizSession.topicTitles}
          readingTimeSec={activeQuizSession.readingTimeSec}
          attemptNumber={activeQuizSession.attemptNumber}
          onExit={() => setActiveQuizSession(null)}
          onRetakeAdaptive={(nextQuiz, nextAttemptNumber) =>
            setActiveQuizSession((prev) =>
              prev
                ? {
                    ...prev,
                    quiz: nextQuiz,
                    attemptNumber: nextAttemptNumber,
                  }
                : {
                    quiz: nextQuiz,
                    mode: 'exam',
                    source: 'self',
                    attemptNumber: nextAttemptNumber,
                  }
            )
          }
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

      case 'clan':
        return <ClanView onNavigate={handleSelectTab} />;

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
                readingTimeSec: meta.readingTimeSec,
                attemptNumber: meta.attemptNumber,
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
            onStartAssignment={(quiz, assignment, attemptNumber) =>
              setActiveQuizSession({
                quiz,
                mode: 'exam',
                source: 'assignment',
                assignment,
                docId: assignment.docId || quiz.docId,
                topicIds: assignment.topicIds || quiz.topicIds,
                topicTitles: assignment.topicTitles,
                attemptNumber,
              })
            }
          />
        );

      case 'battle_rooms':
        return <BattleRoomView />;

      case 'analytics':
        return (
          <AnalyticsView
            onNavigate={handleSelectTab}
            onStartTargetedDrill={() => {
              setWeakTopicsPrompt('Cardiovascular & Neurophysiology Phase-0 Clinical Analysis');
              setActiveTab('quiz_studio');
            }}
          />
        );

      case 'students':
        return isStaff ? <StudentsManagementView /> : null;

      case 'batches':
        return isStaff ? <BatchesManagementView /> : null;

      case 'question_bank':
        return <QuestionBankView />;

      case 'announcements':
        return <AnnouncementsView />;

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
        <AppShell />
        <ToastContainer />
      </AppProvider>
    </ErrorBoundary>
  );
}
