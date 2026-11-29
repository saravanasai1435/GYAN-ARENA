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
import { BrandWordmark } from './BrandWordmark';

interface LandingPageProps {
  onOpenAuth: (initialTab: 'student' | 'staff') => void;
}

const FAQS = [
  {
    q: 'Can students sign up publicly without a college Student ID?',
    a: 'No. Every KVSR B.Pharm student account is provisioned by college faculty or admin with an official Student ID (e.g., 2612-001) and a one-time default password.',
  },
  {
    q: 'What happens when a student logs in for the first time?',
    a: 'All dashboard routes remain locked until the student sets a leaderboard display name, replaces their default password with a strong personal password, and selects optional preferences.',
  },
  {
    q: 'How do topic-by-topic reading and Bloom evaluations work?',
    a: 'Faculty upload full lecture PDFs or notes, which are organized into chapters and ~20-minute reading topics containing the complete PDF information followed by 10-minute randomized Bloom’s taxonomy quizzes.',
  },
  {
    q: 'How does faculty analytics track student progress across chapters?',
    a: 'Every topic evaluation, self-generated quiz, assignment, and live battle stores accuracy, time taken, attempt count, and Bloom level tags so faculty see every student’s completion status in real time.',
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
            className="text-lg sm:text-xl text-slate-900 dark:text-slate-100 whitespace-nowrap shrink-0"
          >
            <BrandWordmark />
          </a>

          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600 dark:text-slate-300">
            <a href="#how-it-works" className="hover:text-blue-800 dark:hover:text-blue-400 transition-colors whitespace-nowrap shrink-0">
              {t(language, 'howItWorks')}
            </a>
            <a href="#features" className="hover:text-blue-800 dark:hover:text-blue-400 transition-colors whitespace-nowrap shrink-0">
              {t(language, 'features')}
            </a>
            <a href="#for-faculty" className="hover:text-blue-800 dark:hover:text-blue-400 transition-colors whitespace-nowrap shrink-0">
              {t(language, 'forFaculty')}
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
              KVSR Siddhartha College of Pharmaceutical Sciences · Complete PDF topic reader · Bloom&apos;s evaluations · Live battles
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
                <h1 className="font-display text-4xl sm:text-5xl lg:text-[3.25rem] font-bold tracking-tight text-slate-900 dark:text-slate-50 leading-[1.1] text-balance">
                  Master Human Anatomy &amp; Physiology, topic by topic.
                </h1>
                <p className="text-base sm:text-lg text-slate-600 dark:text-slate-300 leading-relaxed max-w-xl">
                  <BrandWordmark className="text-slate-900 dark:text-slate-100" /> gives KVSR B.Pharm students complete chapter-wise study notes straight from faculty-uploaded PDFs, 10-minute randomized Bloom&apos;s taxonomy evaluations, live peer battles, and XP level progression.
                </p>

                <div className="flex flex-wrap items-center gap-4 pt-2">
                  <button
                    type="button"
                    onClick={() => onOpenAuth('student')}
                    className="inline-flex items-center gap-2 px-6 py-3.5 text-sm sm:text-base font-semibold rounded-xl bg-blue-800 text-white hover:bg-blue-900 transition-colors whitespace-nowrap shrink-0"
                  >
                    {t(language, 'studentLogin')}
                    <ArrowRight className="w-4 h-4" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onOpenAuth('staff')}
                    className="inline-flex items-center gap-2 px-6 py-3.5 text-sm sm:text-base font-semibold rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
                  >
                    {t(language, 'facultyLogin')}
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-6 pt-6 border-t border-slate-200 dark:border-slate-800">
                <div>
                  <p className="font-mono text-2xl font-bold text-slate-900 dark:text-slate-100 tabular-nums">20m + 10m</p>
                  <p className="text-xs text-slate-600 dark:text-slate-400 mt-1">Full PDF reading + Bloom evaluation</p>
                </div>
                <div>
                  <p className="font-mono text-2xl font-bold text-slate-900 dark:text-slate-100 tabular-nums">6 Types</p>
                  <p className="text-xs text-slate-600 dark:text-slate-400 mt-1">MCQ, Match, Blanks, T/F, Short, Integers</p>
                </div>
                <div>
                  <p className="font-mono text-2xl font-bold text-slate-900 dark:text-slate-100 tabular-nums">Live XP</p>
                  <p className="text-xs text-slate-600 dark:text-slate-400 mt-1">Level progress &amp; global leaderboard</p>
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
                alt="Pharmacy students collaborating in a modern college study hall"
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover"
              />
              <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-slate-950/85 via-slate-950/40 to-transparent p-6 text-white">
                <p className="text-xs font-medium text-amber-300">KVSR Siddhartha College · I B.Pharm</p>
                <p className="text-sm sm:text-base font-medium mt-1">
                  Structured around uploaded faculty PDFs, green topic mastery, and verified Student IDs.
                </p>
              </div>
            </motion.div>
          </div>
        </section>

        {/* How It Works — 3 Steps */}
        <section id="how-it-works" className="border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/50 py-16 lg:py-20">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 space-y-10">
            <div className="max-w-2xl space-y-2">
              <p className="text-xs font-semibold text-blue-800 dark:text-blue-400">
                How <BrandWordmark className="text-blue-800 dark:text-blue-400" /> Works
              </p>
              <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
                Three structured steps from lecture PDF to verified mastery
              </h2>
            </div>

            <div className="grid md:grid-cols-3 gap-8">
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 p-6 space-y-3">
                <p className="font-mono text-sm font-semibold text-blue-800 dark:text-blue-400">01. Upload &amp; Organize</p>
                <h3 className="font-display text-lg font-semibold">Faculty publish full PDFs into topics</h3>
                <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                  Teachers upload full lecture PDFs and organize them into chapters and 20-minute reading topics containing the complete, unabridged reference material for students.
                </p>
              </div>
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 p-6 space-y-3">
                <p className="font-mono text-sm font-semibold text-blue-800 dark:text-blue-400">02. Read &amp; Evaluate</p>
                <h3 className="font-display text-lg font-semibold">Complete 20-min reading + 10-min quiz</h3>
                <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                  Students read complete detailed PDF notes for any selected topic and take a fresh 10-minute quiz with Match the Following, Fill in the Blanks, True/False, and Bloom&apos;s levels—turning completed topics green.
                </p>
              </div>
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 p-6 space-y-3">
                <p className="font-mono text-sm font-semibold text-blue-800 dark:text-blue-400">03. Track &amp; Compete</p>
                <h3 className="font-display text-lg font-semibold">Level up XP &amp; view staff diagnostics</h3>
                <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                  Students earn XP across quizzes and live Battle Rooms to climb the global leaderboard while faculty monitor every student&apos;s accuracy, attempts, time taken, and weak areas.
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
              Built exclusively for KVSR pharmacy classrooms and self-paced study
            </h2>
          </div>

          <div className="grid lg:grid-cols-12 gap-6">
            <div className="lg:col-span-7 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden grid sm:grid-cols-2">
              <div className="p-6 sm:p-8 flex flex-col justify-between gap-4">
                <div className="space-y-3">
                  <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Guided PDF Reader · AI Quiz Studio</p>
                  <h3 className="font-display text-xl font-bold">Complete PDF study notes &amp; Bloom quizzes</h3>
                  <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                    Read complete detailed teacher-uploaded PDF sections per topic, then take fresh randomized evaluations tagged across Remember, Understand, Apply, Analyze, and Evaluate levels.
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
                <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Battle Rooms · Global Leaderboard</p>
                <h3 className="font-display text-xl font-bold">Synchronized live arenas &amp; XP ranks</h3>
                <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                  Server-authoritative timers, speed-bonus scoring, 50/50 and 2x power-ups, top-3 podiums, and XP level progression fed straight to the global leaderboard.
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
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Topic Diagnostics</p>
              <h3 className="font-display text-base font-bold">Where to improve &amp; stats</h3>
              <p className="text-sm text-slate-600 dark:text-slate-400">
                See accuracy %, time taken, attempts needed, completed green topics, and exact Bloom areas needing revision.
              </p>
            </div>
            <div className="lg:col-span-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-2">
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Staff Visibility</p>
              <h3 className="font-display text-base font-bold">Every student&apos;s progress</h3>
              <p className="text-sm text-slate-600 dark:text-slate-400">
                Faculty dashboard tracks each student&apos;s topic completion count, quiz accuracy, attempts, and weak chapters.
              </p>
            </div>
            <div className="lg:col-span-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-2">
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Printable ID Cards</p>
              <h3 className="font-display text-base font-bold">Instant campus onboarding</h3>
              <p className="text-sm text-slate-600 dark:text-slate-400">
                Print college-branded student cards with Student ID, default password, batch, and login QR code.
              </p>
            </div>
          </div>
        </section>

        {/* For Faculty & For Students */}
        <section className="border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/40 py-16 lg:py-24">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 space-y-12">
            <div className="rounded-2xl overflow-hidden border border-slate-200 dark:border-slate-800 grid lg:grid-cols-12 items-stretch bg-slate-50 dark:bg-slate-900">
              <div className="lg:col-span-5 min-h-[240px]">
                <img
                  src="/src/assets/images/institute_campus_banner_1795710393804.jpg"
                  alt="Modern college reading hall and bookshelves"
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
              </div>
              <div id="for-faculty" className="lg:col-span-7 p-8 sm:p-10 space-y-4 flex flex-col justify-center">
                <p className="text-xs font-semibold text-blue-800 dark:text-blue-400">For KVSR Faculty &amp; Staff</p>
                <h2 className="font-display text-2xl sm:text-3xl font-bold">
                  Full cohort visibility with zero credential headaches
                </h2>
                <ul className="space-y-2 text-sm text-slate-600 dark:text-slate-300">
                  <li>· Upload full subject PDFs once and divide them into structured chapters and 20-minute reading topics.</li>
                  <li>· Track every B.Pharm student&apos;s topic completions, accuracy %, attempt counts, and Bloom taxonomy gaps.</li>
                  <li>· Bulk CSV student provisioning, batch rosters, printable ID cards, and AI batch diagnostics.</li>
                </ul>
                <div className="pt-2">
                  <button
                    type="button"
                    onClick={() => onOpenAuth('staff')}
                    className="px-5 py-2.5 text-sm font-semibold rounded-lg bg-blue-800 text-white hover:bg-blue-900 transition-colors"
                  >
                    {t(language, 'facultyLogin')}
                  </button>
                </div>
              </div>
            </div>

            <div id="for-students" className="grid md:grid-cols-2 gap-8 items-center">
              <div className="space-y-4">
                <p className="text-xs font-semibold text-amber-600 dark:text-amber-400">For Students</p>
                <h2 className="font-display text-2xl sm:text-3xl font-bold">
                  Read complete PDF chapters &amp; earn XP mastery
                </h2>
                <p className="text-sm sm:text-base text-slate-600 dark:text-slate-300 leading-relaxed">
                  Open detailed teacher-uploaded PDF topics anytime, pass randomized 10-minute Bloom evaluations with fresh questions on every attempt, turn completed topics green, and climb the global XP leaderboard.
                </p>
              </div>
              <div className="grid sm:grid-cols-2 gap-4">
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 p-5 space-y-1.5">
                  <h3 className="font-display text-sm font-semibold">Complete PDF Reader</h3>
                  <p className="text-xs text-slate-600 dark:text-slate-400">Full unabridged study notes per topic plus full-document view from teacher PDFs.</p>
                </div>
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 p-5 space-y-1.5">
                  <h3 className="font-display text-sm font-semibold">Fresh Evaluation Attempts</h3>
                  <p className="text-xs text-slate-600 dark:text-slate-400">Questions change on every attempt across Match, Fill Blanks, T/F, and MCQ.</p>
                </div>
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 p-5 space-y-1.5">
                  <h3 className="font-display text-sm font-semibold">Level Progress &amp; XP</h3>
                  <p className="text-xs text-slate-600 dark:text-slate-400">Level up from quiz performance and Battle Room wins on the global leaderboard.</p>
                </div>
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 p-5 space-y-1.5">
                  <h3 className="font-display text-sm font-semibold">Offline PWA Ready</h3>
                  <p className="text-xs text-slate-600 dark:text-slate-400">Install on phone or laptop to review cached quizzes and topics anytime.</p>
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
            <p className="text-slate-900 dark:text-slate-100">
              <BrandWordmark />
            </p>
            <p className="text-xs mt-1">KVSR Siddhartha College of Pharmaceutical Sciences · Student &amp; Faculty Learning Portal</p>
          </div>
          <div className="flex flex-wrap items-center gap-6 text-xs">
            <button type="button" onClick={() => onOpenAuth('student')} className="hover:text-slate-900 dark:hover:text-slate-100">
              Student Login
            </button>
            <button type="button" onClick={() => onOpenAuth('staff')} className="hover:text-slate-900 dark:hover:text-slate-100">
              Faculty / Staff Login
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
};
