import React, { useState } from 'react';
import { motion } from 'motion/react';
import {
  ArrowRight,
  ChevronDown,
  Globe,
  Moon,
  Sun,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { t } from '../i18n/translations';
import { PWAInstallButton } from './PWAInstallButton';

interface LandingPageProps {
  onOpenAuth: (initialTab: 'student' | 'institute' | 'register') => void;
}

const FAQS = [
  {
    q: 'Can students sign up publicly without an institute?',
    a: 'No. Every student account is provisioned by an Institute Admin or Teacher with an institutional Student ID (e.g., KVSR-2026-0001) and a one-time default password.',
  },
  {
    q: 'What happens when a student logs in for the first time?',
    a: 'All dashboard routes remain locked until the student sets a leaderboard display name, replaces their default password with a strong personal password, and selects optional preferences.',
  },
  {
    q: 'How are quizzes grounded in student study material?',
    a: 'Students upload PDFs, DOCX files, TXT notes, or photographed pages. Our NVIDIA NIM and OpenRouter AI pipeline parses the content and outputs strictly tagged questions across difficulty, subject, chapter, topic, and Bloom levels.',
  },
  {
    q: 'How does institute analytics track performance across chapters?',
    a: 'Every self-generated quiz, assignment, and battle attempt stores full parameters and per-question tags so faculty can filter by batch, difficulty, Bloom level, and inspect chapter heatmaps.',
  },
];

export const LandingPage: React.FC<LandingPageProps> = ({ onOpenAuth }) => {
  const { theme, toggleTheme, language, setLanguage } = useApp();
  const [openFaq, setOpenFaq] = useState<number | null>(0);

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      {/* Strict 3-Zone Top Bar Contract */}
      <header className="sticky top-0 z-30 bg-slate-50/95 dark:bg-slate-950/95 backdrop-blur-sm border-b border-slate-200 dark:border-slate-800">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-8">
          <a
            href="#top"
            className="font-display text-lg font-bold tracking-tight text-slate-900 dark:text-slate-100 whitespace-nowrap shrink-0"
          >
            {t(language, 'brandName')}
          </a>

          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600 dark:text-slate-300">
            <a href="#how-it-works" className="hover:text-blue-800 dark:hover:text-blue-400 transition-colors whitespace-nowrap shrink-0">
              {t(language, 'howItWorks')}
            </a>
            <a href="#features" className="hover:text-blue-800 dark:hover:text-blue-400 transition-colors whitespace-nowrap shrink-0">
              {t(language, 'features')}
            </a>
            <a href="#for-institutes" className="hover:text-blue-800 dark:hover:text-blue-400 transition-colors whitespace-nowrap shrink-0">
              {t(language, 'forInstitutes')}
            </a>
            <a href="#for-students" className="hover:text-blue-800 dark:hover:text-blue-400 transition-colors whitespace-nowrap shrink-0">
              {t(language, 'forStudents')}
            </a>
            <a href="#faq" className="hover:text-blue-800 dark:hover:text-blue-400 transition-colors whitespace-nowrap shrink-0">
              {t(language, 'faq')}
            </a>
          </nav>

          <button
            type="button"
            onClick={() => onOpenAuth('student')}
            className="px-4 py-2 text-sm font-medium rounded-lg bg-blue-800 text-white hover:bg-blue-900 transition-colors whitespace-nowrap shrink-0"
          >
            {t(language, 'studentLogin')}
          </button>
        </div>
      </header>

      <main id="top">
        {/* Hero Section */}
        <section className="max-w-7xl mx-auto px-4 sm:px-6 pt-10 pb-16 lg:pt-16 lg:pb-24">
          <div className="flex flex-wrap items-center justify-between gap-4 pb-8 border-b border-slate-200 dark:border-slate-800">
            <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400">
              Multi-tenant institute learning platform · Study-material AI quizzes · Live battles · Deep chapter analytics
            </p>
            <div className="flex items-center gap-2">
              <PWAInstallButton />
              <button
                type="button"
                aria-label="Toggle language"
                onClick={() => setLanguage(language === 'en' ? 'hi' : 'en')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
              >
                <Globe className="w-3.5 h-3.5" aria-hidden="true" />
                {language === 'en' ? 'EN / हिंदी' : 'हिंदी / EN'}
              </button>
              <button
                type="button"
                aria-label="Toggle light or dark theme"
                onClick={toggleTheme}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
              >
                {theme === 'light' ? <Moon className="w-3.5 h-3.5" /> : <Sun className="w-3.5 h-3.5" />}
                {theme === 'light' ? 'Dark' : 'Light'}
              </button>
            </div>
          </div>

          <div className="grid lg:grid-cols-12 gap-10 lg:gap-12 pt-10 items-stretch">
            <motion.div
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.35 }}
              className="lg:col-span-6 flex flex-col justify-between gap-8"
            >
              <div className="space-y-6">
                <h1 className="font-display text-4xl sm:text-5xl lg:text-[3.5rem] font-bold tracking-tight text-slate-900 dark:text-slate-50 leading-[1.08] text-balance">
                  {t(language, 'tagline')}
                </h1>
                <p className="text-base sm:text-lg text-slate-600 dark:text-slate-300 leading-relaxed max-w-xl">
                  Gyan Arena gives academic institutes complete control over student provisioning, batch assignments, and chapter-level analytics—while students turn their own notes into adaptive quizzes and live peer battles.
                </p>

                <div className="flex flex-wrap items-center gap-4 pt-2">
                  <button
                    type="button"
                    onClick={() => onOpenAuth('institute')}
                    className="inline-flex items-center gap-2 px-6 py-3.5 text-sm sm:text-base font-semibold rounded-xl bg-blue-800 text-white hover:bg-blue-900 transition-colors whitespace-nowrap shrink-0"
                  >
                    {t(language, 'instituteLogin')}
                    <ArrowRight className="w-4 h-4" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onOpenAuth('student')}
                    className="inline-flex items-center gap-2 px-6 py-3.5 text-sm sm:text-base font-semibold rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
                  >
                    {t(language, 'studentLogin')}
                  </button>
                </div>

                <div className="pt-2">
                  <button
                    type="button"
                    onClick={() => onOpenAuth('register')}
                    className="text-sm font-medium text-blue-800 dark:text-blue-400 hover:underline underline-offset-4"
                  >
                    {t(language, 'registerInstitute')} →
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-6 pt-6 border-t border-slate-200 dark:border-slate-800">
                <div>
                  <p className="font-mono text-2xl font-bold text-slate-900 dark:text-slate-100 tabular-nums">5–50</p>
                  <p className="text-xs text-slate-600 dark:text-slate-400 mt-1">Tagged AI questions per study upload</p>
                </div>
                <div>
                  <p className="font-mono text-2xl font-bold text-slate-900 dark:text-slate-100 tabular-nums">6 Types</p>
                  <p className="text-xs text-slate-600 dark:text-slate-400 mt-1">MCQ, Integers, Blanks, T/F, Short, Match</p>
                </div>
                <div>
                  <p className="font-mono text-2xl font-bold text-slate-900 dark:text-slate-100 tabular-nums">Live 20x</p>
                  <p className="text-xs text-slate-600 dark:text-slate-400 mt-1">Real-time battle rooms & podiums</p>
                </div>
              </div>
            </motion.div>

            <motion.div
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.4, delay: 0.08 }}
              className="lg:col-span-6 relative rounded-2xl overflow-hidden border border-slate-200 dark:border-slate-800 bg-slate-200 dark:bg-slate-900 min-h-[300px]"
            >
              <img
                src="/src/assets/images/hero_gyan_arena_1795710392703.jpg"
                alt="Students collaborating in a sunlit modern institute study hall"
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover"
              />
              <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-slate-950/85 via-slate-950/40 to-transparent p-6 text-white">
                <p className="text-xs font-medium text-amber-300">Academic Assessment & Mastery</p>
                <p className="text-sm sm:text-base font-medium mt-1">
                  Structured around batches, chapter heatmaps, and verified Student IDs.
                </p>
              </div>
            </motion.div>
          </div>
        </section>

        {/* How It Works — 3 Steps */}
        <section id="how-it-works" className="border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/50 py-16 lg:py-20">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 space-y-10">
            <div className="max-w-2xl space-y-2">
              <p className="text-xs font-semibold text-blue-800 dark:text-blue-400">How Gyan Arena Works</p>
              <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
                Three structured steps from onboarding to mastery
              </h2>
            </div>

            <div className="grid md:grid-cols-3 gap-8">
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 p-6 space-y-3">
                <p className="font-mono text-sm font-semibold text-blue-800 dark:text-blue-400">01. Provision</p>
                <h3 className="font-display text-lg font-semibold">Institute creates IDs</h3>
                <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                  Admins or teachers add students individually or via CSV upload. Gyan Arena generates unique Student IDs, non-ambiguous default passwords, and printable QR ID cards without signing staff out.
                </p>
              </div>
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 p-6 space-y-3">
                <p className="font-mono text-sm font-semibold text-blue-800 dark:text-blue-400">02. Practice</p>
                <h3 className="font-display text-lg font-semibold">Students generate quizzes from study material</h3>
                <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                  After mandatory first-login onboarding, students upload PDFs, DOCX files, or page photos to build timed exam or untimed practice quizzes, summaries, and Leitner flashcards.
                </p>
              </div>
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 p-6 space-y-3">
                <p className="font-mono text-sm font-semibold text-blue-800 dark:text-blue-400">03. Diagnose</p>
                <h3 className="font-display text-lg font-semibold">Track, compete, improve</h3>
                <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                  Students compete in synchronized Battle Rooms while faculty inspect batch chapter heatmaps, Bloom-level accuracy, score-drop alerts, and printable progress reports.
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* Feature Showcase — Asymmetric Bento */}
        <section id="features" className="py-16 lg:py-24 max-w-7xl mx-auto px-4 sm:px-6 space-y-12">
          <div className="max-w-2xl space-y-2">
            <p className="text-xs font-semibold text-blue-800 dark:text-blue-400">Platform Capabilities</p>
            <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight">
              Built for classrooms, coaching cohorts, and self-paced study
            </h2>
          </div>

          <div className="grid lg:grid-cols-12 gap-6">
            <div className="lg:col-span-7 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden grid sm:grid-cols-2">
              <div className="p-6 sm:p-8 flex flex-col justify-between gap-4">
                <div className="space-y-3">
                  <p className="text-xs font-medium text-slate-500 dark:text-slate-400">AI Quiz Generator · OCR · Tutor</p>
                  <h3 className="font-display text-xl font-bold">Material-grounded quiz synthesis</h3>
                  <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                    Every generated question carries Subject, Chapter, Topic, Difficulty, and Bloom Taxonomy tags, powering weak-topic drills and AI tutor analogies.
                  </p>
                </div>
                <p className="text-xs font-mono text-slate-500">Supports PDF · DOCX · TXT · PNG · JPG</p>
              </div>
              <div className="min-h-[220px] bg-slate-100 dark:bg-slate-800">
                <img
                  src="/src/assets/images/feature_ai_studio_1795710394281.jpg"
                  alt="Study materials and structured chart analysis on a study desk"
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
              </div>
            </div>

            <div className="lg:col-span-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden flex flex-col">
              <div className="h-44 bg-slate-100 dark:bg-slate-800">
                <img
                  src="/src/assets/images/feature_battle_arena_1795710394071.jpg"
                  alt="Students competing in an interactive classroom quiz arena"
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
              </div>
              <div className="p-6 space-y-2 flex-1">
                <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Battle Rooms · Class Battles</p>
                <h3 className="font-display text-xl font-bold">Synchronized live arenas</h3>
                <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                  Server-authoritative timers, speed-bonus scoring, 50/50 and 2x power-ups, live leaderboards, and top-3 podiums—with results fed directly into analytics.
                </p>
              </div>
            </div>

            <div className="lg:col-span-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-2">
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Assignments</p>
              <h3 className="font-display text-base font-bold">Monitored batch tests</h3>
              <p className="text-sm text-slate-600 dark:text-slate-400">
                Due dates, question shuffling, tab-switch anti-cheat counters, late flags, and AI-assisted short-answer grading.
              </p>
            </div>
            <div className="lg:col-span-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-2">
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Performance Analytics</p>
              <h3 className="font-display text-base font-bold">Chapter & Bloom heatmaps</h3>
              <p className="text-sm text-slate-600 dark:text-slate-400">
                Filter attempts by batch, chapter, difficulty, Bloom level, or source, and export printable progress cards.
              </p>
            </div>
            <div className="lg:col-span-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-2">
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Shareable Quizzes</p>
              <h3 className="font-display text-base font-bold">6-char codes & QR links</h3>
              <p className="text-sm text-slate-600 dark:text-slate-400">
                Share quizzes with a batch, specific peers, or link without exposing uploaded source files.
              </p>
            </div>
            <div className="lg:col-span-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-2">
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Printable ID Cards</p>
              <h3 className="font-display text-base font-bold">Instant campus onboarding</h3>
              <p className="text-sm text-slate-600 dark:text-slate-400">
                Print institute-branded student cards with Student ID, default password, batch, and login QR code.
              </p>
            </div>
          </div>
        </section>

        {/* For Institutes & For Students */}
        <section className="border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/40 py-16 lg:py-24">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 space-y-12">
            <div className="rounded-2xl overflow-hidden border border-slate-200 dark:border-slate-800 grid lg:grid-cols-12 items-stretch bg-slate-50 dark:bg-slate-900">
              <div className="lg:col-span-5 min-h-[240px]">
                <img
                  src="/src/assets/images/institute_campus_banner_1795710393804.jpg"
                  alt="Modern institute reading hall and bookshelves"
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
              </div>
              <div id="for-institutes" className="lg:col-span-7 p-8 sm:p-10 space-y-4 flex flex-col justify-center">
                <p className="text-xs font-semibold text-blue-800 dark:text-blue-400">For Institutes & Faculty</p>
                <h2 className="font-display text-2xl sm:text-3xl font-bold">
                  Full cohort visibility with zero credential headaches
                </h2>
                <ul className="space-y-2 text-sm text-slate-600 dark:text-slate-300">
                  <li>· Multi-tenant isolation per institute with custom branding, logo, and daily AI quotas.</li>
                  <li>· Bulk CSV student provisioning, batch rosters, teacher role delegation, and full audit logs.</li>
                  <li>· Automated alerts for 15%+ score drops or 7-day inactivity, plus AI batch diagnostics.</li>
                </ul>
                <div className="pt-2">
                  <button
                    type="button"
                    onClick={() => onOpenAuth('register')}
                    className="px-5 py-2.5 text-sm font-semibold rounded-lg bg-blue-800 text-white hover:bg-blue-900 transition-colors"
                  >
                    {t(language, 'registerInstitute')}
                  </button>
                </div>
              </div>
            </div>

            <div id="for-students" className="grid md:grid-cols-2 gap-8 items-center">
              <div className="space-y-4">
                <p className="text-xs font-semibold text-amber-600 dark:text-amber-400">For Students</p>
                <h2 className="font-display text-2xl sm:text-3xl font-bold">
                  Turn lecture notes into targeted mastery
                </h2>
                <p className="text-sm sm:text-base text-slate-600 dark:text-slate-300 leading-relaxed">
                  Practice at your own pace with instant AI explanations, convert dense chapters into Leitner spaced-repetition flashcards, follow an AI exam study planner, and climb your batch leaderboard with streaks and badges.
                </p>
              </div>
              <div className="grid sm:grid-cols-2 gap-4">
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 p-5 space-y-1.5">
                  <h3 className="font-display text-sm font-semibold">Exam & Practice Modes</h3>
                  <p className="text-xs text-slate-600 dark:text-slate-400">Question palette, flag-for-review, negative marking, and instant hints.</p>
                </div>
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 p-5 space-y-1.5">
                  <h3 className="font-display text-sm font-semibold">Leitner Flashcards</h3>
                  <p className="text-xs text-slate-600 dark:text-slate-400">5-box spaced repetition schedule generated directly from your notes.</p>
                </div>
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 p-5 space-y-1.5">
                  <h3 className="font-display text-sm font-semibold">AI Study Planner</h3>
                  <p className="text-xs text-slate-600 dark:text-slate-400">7-day adaptive quiz schedules built around your exam date and weak chapters.</p>
                </div>
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 p-5 space-y-1.5">
                  <h3 className="font-display text-sm font-semibold">Offline PWA Ready</h3>
                  <p className="text-xs text-slate-600 dark:text-slate-400">Install on phone or laptop to review cached quizzes and flashcards offline.</p>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* FAQ */}
        <section id="faq" className="max-w-4xl mx-auto px-4 sm:px-6 py-16 lg:py-20 space-y-8">
          <div className="space-y-2 text-center">
            <h2 className="font-display text-2xl sm:text-3xl font-bold">Frequently asked questions</h2>
            <p className="text-sm text-slate-600 dark:text-slate-400">Security, onboarding, and classroom workflow details.</p>
          </div>
          <div className="divide-y divide-slate-200 dark:divide-slate-800 border-y border-slate-200 dark:border-slate-800">
            {FAQS.map((item, idx) => (
              <div key={item.q} className="py-4">
                <button
                  type="button"
                  aria-expanded={openFaq === idx}
                  onClick={() => setOpenFaq(openFaq === idx ? null : idx)}
                  className="w-full flex items-center justify-between gap-4 text-left font-medium text-slate-900 dark:text-slate-100 py-1"
                >
                  <span>{item.q}</span>
                  <ChevronDown
                    className={`w-4 h-4 shrink-0 text-slate-500 transition-transform ${openFaq === idx ? 'rotate-180' : ''}`}
                  />
                </button>
                {openFaq === idx && (
                  <p className="mt-2 text-sm text-slate-600 dark:text-slate-400 leading-relaxed">{item.a}</p>
                )}
              </div>
            ))}
          </div>
        </section>
      </main>

      <footer className="border-t border-slate-200 dark:border-slate-800 py-10 bg-white dark:bg-slate-950">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-6 text-sm text-slate-600 dark:text-slate-400">
          <div>
            <p className="font-display font-bold text-slate-900 dark:text-slate-100">Gyan Arena</p>
            <p className="text-xs mt-1">support@gyanarena.edu · Institute-managed learning & analytics</p>
          </div>
          <div className="flex flex-wrap items-center gap-6 text-xs">
            <button type="button" onClick={() => onOpenAuth('student')} className="hover:text-slate-900 dark:hover:text-slate-100">
              Student Portal
            </button>
            <button type="button" onClick={() => onOpenAuth('institute')} className="hover:text-slate-900 dark:hover:text-slate-100">
              Staff Login
            </button>
            <button type="button" onClick={() => onOpenAuth('register')} className="hover:text-slate-900 dark:hover:text-slate-100">
              Register Institute
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
};
