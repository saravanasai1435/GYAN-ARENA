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
    a: 'No. Every KVSR B.Pharm student account is provisioned by college faculty or admin with an official Student ID (e.g., KVSR-2026-0001) and a one-time default password.',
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
    <div className="min-h-screen bg-[#f8f9ff] dark:bg-[#07131a] text-[#0b1c30] dark:text-[#eaf1ff]">
      {/* Strict 3-Zone Top Bar Contract */}
      <header className="sticky top-0 z-30 bg-[#f8f9ff]/85 dark:bg-[#07131a]/85 backdrop-blur-xl shadow-[0_1px_8px_rgba(0,0,0,0.04)] dark:shadow-[0_1px_8px_rgba(0,0,0,0.3)]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-8">
          <a
            href="#top"
            className="text-lg sm:text-xl text-[#00242b] dark:text-[#eaf1ff] whitespace-nowrap shrink-0"
          >
            <BrandWordmark />
          </a>

          <nav className="hidden md:flex items-center gap-6 text-sm font-semibold text-[#41484a] dark:text-[#9eb5bd]">
            <a href="#how-it-works" className="hover:text-[#006a61] dark:hover:text-[#6bd8cb] transition-colors whitespace-nowrap shrink-0">
              {t(language, 'howItWorks')}
            </a>
            <a href="#features" className="hover:text-[#006a61] dark:hover:text-[#6bd8cb] transition-colors whitespace-nowrap shrink-0">
              {t(language, 'features')}
            </a>
            <a href="#for-faculty" className="hover:text-[#006a61] dark:hover:text-[#6bd8cb] transition-colors whitespace-nowrap shrink-0">
              {t(language, 'forFaculty')}
            </a>
            <a href="#for-students" className="hover:text-[#006a61] dark:hover:text-[#6bd8cb] transition-colors whitespace-nowrap shrink-0">
              {t(language, 'forStudents')}
            </a>
            <a href="#faq" className="hover:text-[#006a61] dark:hover:text-[#6bd8cb] transition-colors whitespace-nowrap shrink-0">
              {t(language, 'faq')}
            </a>
          </nav>

          <button
            type="button"
            onClick={() => onOpenAuth('student')}
            className="px-4 py-2 text-sm font-semibold rounded-lg bg-[#00242b] text-white hover:bg-[#0e3a43] dark:bg-[#006a61] dark:hover:bg-[#005049] transition-colors whitespace-nowrap shrink-0 shadow-sm"
          >
            {t(language, 'studentLogin')}
          </button>
        </div>
      </header>

      <main id="top">
        {/* Hero Section */}
        <section className="max-w-7xl mx-auto px-4 sm:px-6 pt-8 pb-16 lg:pt-14 lg:pb-24">
          <div className="flex flex-wrap items-center justify-between gap-4 pb-6 border-b border-[#e5eeff] dark:border-[#163645]">
            <div className="flex flex-wrap items-center gap-2 text-xs sm:text-sm text-[#41484a] dark:text-[#9eb5bd]">
              <span className="px-2 py-0.5 rounded bg-[#0e3a43] text-[#86f2e4] font-display text-[11px] font-bold uppercase tracking-wider">
                HAP-101
              </span>
              <span>KVSR Siddhartha College of Pharmaceutical Sciences · Complete PDF Reader · Bloom&apos;s Evaluations · CLAN</span>
            </div>
            <div className="flex items-center gap-2">
              <PWAInstallButton />
              <button
                type="button"
                aria-label="Toggle language"
                onClick={() => setLanguage(language === 'en' ? 'hi' : 'en')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-[#e5eeff] dark:bg-[#163645] text-[#00242b] dark:text-[#eaf1ff] hover:bg-[#dce9ff] dark:hover:bg-[#1c4252] transition-colors whitespace-nowrap shrink-0"
              >
                <Globe className="w-3.5 h-3.5 text-[#006a61] dark:text-[#6bd8cb]" aria-hidden="true" />
                {language === 'en' ? 'EN / हिंदी' : 'हिंदी / EN'}
              </button>
              <button
                type="button"
                aria-label="Toggle light or dark theme"
                onClick={toggleTheme}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-[#e5eeff] dark:bg-[#163645] text-[#00242b] dark:text-[#eaf1ff] hover:bg-[#dce9ff] dark:hover:bg-[#1c4252] transition-colors whitespace-nowrap shrink-0"
              >
                {theme === 'light' ? <Moon className="w-3.5 h-3.5" /> : <Sun className="w-3.5 h-3.5 text-[#ffb95f]" />}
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
                <h1 className="font-display text-4xl sm:text-5xl lg:text-[3.2rem] font-bold tracking-tight text-[#00242b] dark:text-[#eaf1ff] leading-[1.08] text-balance">
                  Master Human Anatomy &amp; Physiology, topic by topic.
                </h1>
                <p className="text-base sm:text-lg text-[#41484a] dark:text-[#9eb5bd] leading-relaxed max-w-xl">
                  <BrandWordmark className="text-[#00242b] dark:text-[#eaf1ff]" /> gives KVSR B.Pharm students unabridged study notes straight from faculty-uploaded PDFs, 10-minute adaptive Bloom&apos;s taxonomy evaluations, CLAN tier progression, and live peer battles.
                </p>

                <div className="flex flex-wrap items-center gap-3 pt-2">
                  <button
                    type="button"
                    onClick={() => onOpenAuth('student')}
                    className="inline-flex items-center gap-2 px-6 py-3.5 text-sm sm:text-base font-semibold rounded-xl bg-[#00242b] text-white hover:bg-[#0e3a43] dark:bg-[#006a61] dark:hover:bg-[#005049] shadow-sm transition-colors whitespace-nowrap shrink-0"
                  >
                    {t(language, 'studentLogin')}
                    <ArrowRight className="w-4 h-4" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onOpenAuth('staff')}
                    className="inline-flex items-center gap-2 px-6 py-3.5 text-sm sm:text-base font-semibold rounded-xl bg-[#e5eeff] dark:bg-[#163645] text-[#00242b] dark:text-[#eaf1ff] hover:bg-[#dce9ff] dark:hover:bg-[#1c4252] transition-colors whitespace-nowrap shrink-0"
                  >
                    {t(language, 'facultyLogin')}
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-4 pt-6 border-t border-[#e5eeff] dark:border-[#163645]">
                <div className="rounded-xl bg-[#eff4ff] dark:bg-[#102a36] p-3.5">
                  <p className="font-mono text-xl sm:text-2xl font-bold text-[#00242b] dark:text-[#eaf1ff] tabular-nums">20m + 10m</p>
                  <p className="text-xs text-[#41484a] dark:text-[#9eb5bd] mt-1">PDF study + Bloom quiz</p>
                </div>
                <div className="rounded-xl bg-[#eff4ff] dark:bg-[#102a36] p-3.5">
                  <p className="font-mono text-xl sm:text-2xl font-bold text-[#006a61] dark:text-[#6bd8cb] tabular-nums">6 Types</p>
                  <p className="text-xs text-[#41484a] dark:text-[#9eb5bd] mt-1">MCQ, Match, Blanks, T/F</p>
                </div>
                <div className="rounded-xl bg-[#eff4ff] dark:bg-[#102a36] p-3.5">
                  <p className="font-mono text-xl sm:text-2xl font-bold text-[#db8c00] dark:text-[#ffb95f] tabular-nums">4 CLANs</p>
                  <p className="text-xs text-[#41484a] dark:text-[#9eb5bd] mt-1">Star, Spark, Runners, Dullers</p>
                </div>
              </div>
            </motion.div>

            <motion.div
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.4, delay: 0.08 }}
              className="lg:col-span-6 relative rounded-2xl overflow-hidden bg-[#00242b] shadow-md min-h-[300px]"
            >
              <img
                src="/src/assets/images/hero_gyan_arena_1795710392703.jpg"
                alt="Pharmacy students collaborating in a modern college study hall"
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover"
              />
              <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-[#00242b]/95 via-[#00242b]/65 to-transparent p-6 text-white">
                <span className="inline-block px-2 py-0.5 rounded bg-[#86f2e4] text-[#005049] font-display text-[10px] font-bold uppercase tracking-wider">
                  KVSR Siddhartha College · I B.Pharm
                </span>
                <p className="text-sm sm:text-base font-medium mt-2">
                  Structured around uploaded faculty PDFs, green topic mastery, adaptive retakes, and verified Student IDs.
                </p>
              </div>
            </motion.div>
          </div>
        </section>

        {/* How It Works — 3 Steps */}
        <section id="how-it-works" className="bg-white dark:bg-[#0d212b] py-16 lg:py-20 shadow-[0_1px_12px_rgba(0,36,43,0.03)]">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 space-y-10">
            <div className="max-w-2xl space-y-2">
              <p className="text-xs font-display font-bold uppercase tracking-wider text-[#006a61] dark:text-[#6bd8cb]">
                How <BrandWordmark className="text-[#006a61] dark:text-[#6bd8cb]" /> Works
              </p>
              <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-[#00242b] dark:text-[#eaf1ff]">
                Three structured steps from lecture PDF to verified mastery
              </h2>
            </div>

            <div className="grid md:grid-cols-3 gap-6">
              <div className="rounded-xl bg-[#eff4ff] dark:bg-[#102a36] p-6 space-y-3">
                <span className="inline-flex items-center justify-center px-2.5 py-1 rounded-md bg-[#0e3a43] text-[#86f2e4] font-mono text-xs font-bold">
                  01 · Upload &amp; Organize
                </span>
                <h3 className="font-display text-lg font-bold text-[#00242b] dark:text-[#eaf1ff]">
                  Faculty publish full PDFs into topics
                </h3>
                <p className="text-sm text-[#41484a] dark:text-[#9eb5bd] leading-relaxed">
                  Teachers upload full lecture PDFs and organize them into chapters and 20-minute reading topics containing the complete, unabridged reference material for students.
                </p>
              </div>
              <div className="rounded-xl bg-[#eff4ff] dark:bg-[#102a36] p-6 space-y-3">
                <span className="inline-flex items-center justify-center px-2.5 py-1 rounded-md bg-[#006a61] text-white font-mono text-xs font-bold">
                  02 · Read &amp; Evaluate
                </span>
                <h3 className="font-display text-lg font-bold text-[#00242b] dark:text-[#eaf1ff]">
                  Complete 20-min reading + 10-min quiz
                </h3>
                <p className="text-sm text-[#41484a] dark:text-[#9eb5bd] leading-relaxed">
                  Students read complete detailed PDF notes for any selected topic and take unlimited fresh 10-minute quizzes across Match, Blanks, T/F, and Bloom&apos;s levels—turning completed topics green.
                </p>
              </div>
              <div className="rounded-xl bg-[#eff4ff] dark:bg-[#102a36] p-6 space-y-3">
                <span className="inline-flex items-center justify-center px-2.5 py-1 rounded-md bg-[#00242b] text-[#c0e9f5] font-mono text-xs font-bold">
                  03 · CLAN &amp; Diagnostics
                </span>
                <h3 className="font-display text-lg font-bold text-[#00242b] dark:text-[#eaf1ff]">
                  Level up XP, CLAN &amp; faculty reviews
                </h3>
                <p className="text-sm text-[#41484a] dark:text-[#9eb5bd] leading-relaxed">
                  Students climb Star, Spark, Runners, and Dullers CLAN tiers, receive personalized faculty reviews on every attempt, and gain XP across quizzes and live Battle Rooms.
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* Feature Showcase — Asymmetric Bento */}
        <section id="features" className="py-16 lg:py-24 max-w-7xl mx-auto px-4 sm:px-6 space-y-12">
          <div className="max-w-2xl space-y-2">
            <p className="text-xs font-display font-bold uppercase tracking-wider text-[#006a61] dark:text-[#6bd8cb]">
              Platform Capabilities
            </p>
            <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-[#00242b] dark:text-[#eaf1ff]">
              Built exclusively for KVSR pharmacy classrooms and self-paced study
            </h2>
          </div>

          <div className="grid lg:grid-cols-12 gap-6">
            <div className="lg:col-span-7 rounded-2xl bg-white dark:bg-[#0d212b] shadow-[0_1px_8px_rgba(0,0,0,0.04)] overflow-hidden grid sm:grid-cols-2">
              <div className="p-6 sm:p-8 flex flex-col justify-between gap-4">
                <div className="space-y-3">
                  <p className="text-xs font-display font-bold uppercase tracking-wider text-[#006a61] dark:text-[#6bd8cb]">
                    Guided PDF Reader · AI Quiz Studio
                  </p>
                  <h3 className="font-display text-xl font-bold text-[#00242b] dark:text-[#eaf1ff]">
                    Complete PDF study notes &amp; Bloom quizzes
                  </h3>
                  <p className="text-sm text-[#41484a] dark:text-[#9eb5bd] leading-relaxed">
                    Read complete detailed teacher-uploaded PDF sections per topic, then take fresh adaptive evaluations tagged across Remember, Understand, Apply, Analyze, and Evaluate levels.
                  </p>
                </div>
                <p className="text-xs font-mono text-[#71787a] dark:text-[#9eb5bd]">Supports PDF · DOCX · TXT · PNG · JPG</p>
              </div>
              <div className="min-h-[220px] bg-[#eff4ff] dark:bg-[#102a36]">
                <img
                  src="/src/assets/images/feature_ai_studio_1795710394281.jpg"
                  alt="Study materials and structured chart analysis on a study desk"
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
              </div>
            </div>

            <div className="lg:col-span-5 rounded-2xl bg-white dark:bg-[#0d212b] shadow-[0_1px_8px_rgba(0,0,0,0.04)] overflow-hidden flex flex-col">
              <div className="h-44 bg-[#eff4ff] dark:bg-[#102a36]">
                <img
                  src="/src/assets/images/feature_battle_arena_1795710394071.jpg"
                  alt="Students competing in an interactive classroom quiz arena"
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
              </div>
              <div className="p-6 space-y-2 flex-1">
                <p className="text-xs font-display font-bold uppercase tracking-wider text-[#006a61] dark:text-[#6bd8cb]">
                  Battle Rooms · Global Leaderboard
                </p>
                <h3 className="font-display text-xl font-bold text-[#00242b] dark:text-[#eaf1ff]">
                  Synchronized live arenas &amp; XP ranks
                </h3>
                <p className="text-sm text-[#41484a] dark:text-[#9eb5bd] leading-relaxed">
                  Server-authoritative timers, speed-bonus scoring, 50/50 and 2x power-ups, top-3 podiums, and XP level progression fed straight to the global leaderboard.
                </p>
              </div>
            </div>

            <div className="lg:col-span-3 rounded-xl bg-white dark:bg-[#0d212b] shadow-[0_1px_8px_rgba(0,0,0,0.04)] p-6 space-y-2">
              <p className="text-xs font-display font-bold uppercase tracking-wider text-[#006a61] dark:text-[#6bd8cb]">CLAN Standing</p>
              <h3 className="font-display text-base font-bold text-[#00242b] dark:text-[#eaf1ff]">4 Performance Clans</h3>
              <p className="text-sm text-[#41484a] dark:text-[#9eb5bd]">
                Star (&ge;90%), Spark (70–90%), Runners (50–70%), and Dullers (&lt;50%) tiers with live ranking and study tips.
              </p>
            </div>
            <div className="lg:col-span-3 rounded-xl bg-white dark:bg-[#0d212b] shadow-[0_1px_8px_rgba(0,0,0,0.04)] p-6 space-y-2">
              <p className="text-xs font-display font-bold uppercase tracking-wider text-[#006a61] dark:text-[#6bd8cb]">Adaptive Retakes</p>
              <h3 className="font-display text-base font-bold text-[#00242b] dark:text-[#eaf1ff]">Unlimited non-repeating</h3>
              <p className="text-sm text-[#41484a] dark:text-[#9eb5bd]">
                Fresh same-difficulty questions on wrong answers and stepped-up difficulty on sections answered correctly.
              </p>
            </div>
            <div className="lg:col-span-3 rounded-xl bg-white dark:bg-[#0d212b] shadow-[0_1px_8px_rgba(0,0,0,0.04)] p-6 space-y-2">
              <p className="text-xs font-display font-bold uppercase tracking-wider text-[#006a61] dark:text-[#6bd8cb]">Staff Visibility</p>
              <h3 className="font-display text-base font-bold text-[#00242b] dark:text-[#eaf1ff]">Every student&apos;s progress</h3>
              <p className="text-sm text-[#41484a] dark:text-[#9eb5bd]">
                Faculty dashboard tracks each student&apos;s topic completion count, quiz accuracy, attempts, and weak chapters.
              </p>
            </div>
            <div className="lg:col-span-3 rounded-xl bg-white dark:bg-[#0d212b] shadow-[0_1px_8px_rgba(0,0,0,0.04)] p-6 space-y-2">
              <p className="text-xs font-display font-bold uppercase tracking-wider text-[#006a61] dark:text-[#6bd8cb]">Printable ID Cards</p>
              <h3 className="font-display text-base font-bold text-[#00242b] dark:text-[#eaf1ff]">Instant campus onboarding</h3>
              <p className="text-sm text-[#41484a] dark:text-[#9eb5bd]">
                Print college-branded student cards with Student ID, default password, batch, and login QR code.
              </p>
            </div>
          </div>
        </section>

        {/* For Faculty & For Students */}
        <section className="bg-white dark:bg-[#0d212b] py-16 lg:py-24 shadow-[0_1px_12px_rgba(0,36,43,0.03)]">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 space-y-12">
            <div className="rounded-2xl overflow-hidden grid lg:grid-cols-12 items-stretch bg-[#eff4ff] dark:bg-[#102a36]">
              <div className="lg:col-span-5 min-h-[240px]">
                <img
                  src="/src/assets/images/institute_campus_banner_1795710393804.jpg"
                  alt="Modern college reading hall and bookshelves"
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
              </div>
              <div id="for-faculty" className="lg:col-span-7 p-8 sm:p-10 space-y-4 flex flex-col justify-center">
                <p className="text-xs font-display font-bold uppercase tracking-wider text-[#006a61] dark:text-[#6bd8cb]">
                  For KVSR Faculty &amp; Staff
                </p>
                <h2 className="font-display text-2xl sm:text-3xl font-bold text-[#00242b] dark:text-[#eaf1ff]">
                  Full cohort visibility with zero credential headaches
                </h2>
                <ul className="space-y-2 text-sm text-[#41484a] dark:text-[#9eb5bd]">
                  <li>· Upload full subject PDFs once and divide them into structured chapters and 20-minute reading topics.</li>
                  <li>· Track every B.Pharm student&apos;s topic completions, accuracy %, attempt counts, and Bloom taxonomy gaps.</li>
                  <li>· Bulk CSV student provisioning, batch rosters, printable ID cards, and AI batch diagnostics.</li>
                </ul>
                <div className="pt-2">
                  <button
                    type="button"
                    onClick={() => onOpenAuth('staff')}
                    className="px-5 py-2.5 text-sm font-semibold rounded-lg bg-[#00242b] text-white hover:bg-[#0e3a43] dark:bg-[#006a61] dark:hover:bg-[#005049] transition-colors"
                  >
                    {t(language, 'facultyLogin')}
                  </button>
                </div>
              </div>
            </div>

            <div id="for-students" className="grid md:grid-cols-2 gap-8 items-center">
              <div className="space-y-4">
                <p className="text-xs font-display font-bold uppercase tracking-wider text-[#db8c00] dark:text-[#ffb95f]">
                  For Students
                </p>
                <h2 className="font-display text-2xl sm:text-3xl font-bold text-[#00242b] dark:text-[#eaf1ff]">
                  Read complete PDF chapters &amp; earn XP mastery
                </h2>
                <p className="text-sm sm:text-base text-[#41484a] dark:text-[#9eb5bd] leading-relaxed">
                  Open detailed teacher-uploaded PDF topics anytime, pass adaptive 10-minute Bloom evaluations with fresh questions on every attempt, turn completed topics green, and climb your CLAN and global leaderboard.
                </p>
              </div>
              <div className="grid sm:grid-cols-2 gap-4">
                <div className="rounded-xl bg-[#eff4ff] dark:bg-[#102a36] p-5 space-y-1.5">
                  <h3 className="font-display text-sm font-bold text-[#00242b] dark:text-[#eaf1ff]">Complete PDF Reader</h3>
                  <p className="text-xs text-[#41484a] dark:text-[#9eb5bd]">Full unabridged study notes per topic plus full-document view from teacher PDFs.</p>
                </div>
                <div className="rounded-xl bg-[#eff4ff] dark:bg-[#102a36] p-5 space-y-1.5">
                  <h3 className="font-display text-sm font-bold text-[#00242b] dark:text-[#eaf1ff]">Adaptive Attempts</h3>
                  <p className="text-xs text-[#41484a] dark:text-[#9eb5bd]">Questions change on every attempt across Match, Fill Blanks, T/F, and MCQ.</p>
                </div>
                <div className="rounded-xl bg-[#eff4ff] dark:bg-[#102a36] p-5 space-y-1.5">
                  <h3 className="font-display text-sm font-bold text-[#00242b] dark:text-[#eaf1ff]">Level Progress &amp; XP</h3>
                  <p className="text-xs text-[#41484a] dark:text-[#9eb5bd]">Level up from quiz performance and Battle Room wins on the global leaderboard.</p>
                </div>
                <div className="rounded-xl bg-[#eff4ff] dark:bg-[#102a36] p-5 space-y-1.5">
                  <h3 className="font-display text-sm font-bold text-[#00242b] dark:text-[#eaf1ff]">Offline PWA Ready</h3>
                  <p className="text-xs text-[#41484a] dark:text-[#9eb5bd]">Install on phone or laptop to review cached quizzes and topics anytime.</p>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* FAQ */}
        <section id="faq" className="max-w-4xl mx-auto px-4 sm:px-6 py-16 lg:py-20 space-y-8">
          <div className="space-y-2 text-center">
            <h2 className="font-display text-2xl sm:text-3xl font-bold text-[#00242b] dark:text-[#eaf1ff]">
              Frequently asked questions
            </h2>
            <p className="text-sm text-[#41484a] dark:text-[#9eb5bd]">Security, onboarding, and classroom workflow details.</p>
          </div>
          <div className="space-y-3">
            {FAQS.map((item, idx) => (
              <div key={item.q} className="rounded-xl bg-white dark:bg-[#0d212b] shadow-[0_1px_8px_rgba(0,0,0,0.04)] px-5 py-4">
                <button
                  type="button"
                  aria-expanded={openFaq === idx}
                  onClick={() => setOpenFaq(openFaq === idx ? null : idx)}
                  className="w-full flex items-center justify-between gap-4 text-left font-display font-semibold text-[#00242b] dark:text-[#eaf1ff] py-1"
                >
                  <span>{item.q}</span>
                  <ChevronDown
                    className={`w-4 h-4 shrink-0 text-[#006a61] dark:text-[#6bd8cb] transition-transform ${openFaq === idx ? 'rotate-180' : ''}`}
                  />
                </button>
                {openFaq === idx && (
                  <p className="mt-2.5 text-sm text-[#41484a] dark:text-[#9eb5bd] leading-relaxed">{item.a}</p>
                )}
              </div>
            ))}
          </div>
        </section>
      </main>

      <footer className="bg-[#00242b] text-[#c0e9f5] py-10">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-6 text-sm">
          <div>
            <p className="text-white">
              <BrandWordmark inverted />
            </p>
            <p className="text-xs text-[#a5cdd8] mt-1">KVSR Siddhartha College of Pharmaceutical Sciences · Student &amp; Faculty Learning Portal</p>
          </div>
          <div className="flex flex-wrap items-center gap-6 text-xs font-semibold">
            <button type="button" onClick={() => onOpenAuth('student')} className="hover:text-[#6bd8cb] transition-colors">
              Student Login
            </button>
            <button type="button" onClick={() => onOpenAuth('staff')} className="hover:text-[#6bd8cb] transition-colors">
              Faculty / Staff Login
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
};
