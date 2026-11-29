import React, { useMemo, useState } from 'react';
import mammoth from 'mammoth';
import { ref, uploadBytes } from 'firebase/storage';
import { BookOpen, FileUp, Sparkles } from 'lucide-react';
import { storage } from '../firebase';
import { useApp } from '../context/AppContext';
import type {
  BloomLevel,
  QuestionType,
  Quiz,
  QuizDifficultyParam,
  QuizMode,
  QuizParams,
} from '../types';
import {
  collectExcludedQuestionPrompts,
  computeAdaptiveSectionTargets,
  dedupeNonRepeatingQuestions,
} from '../utils/clanAndAdaptive';
import { buildTopicsSourceContent, getAccessibleStudyDocs } from '../utils/docTopics';
import { computeProgressiveStageCounts } from '../utils/quizScoring';
import { safeFetchJson } from '../utils/safeJson';

const ALL_TYPES: QuestionType[] = [
  'MCQ',
  'Integers',
  'True/False',
  'Fill in the blank',
  'Short answer',
  'Match the following',
];

const SAMPLE_NOTES = `Autonomic Nervous System Pharmacology:
1. Cholinergic receptors are divided into Muscarinic (M1-M5, GPCRs) and Nicotinic (Nm at neuromuscular junction, Nn at autonomic ganglia).
2. M2 receptors predominate in cardiac atrial and nodal tissues (Gi-coupled), reducing cAMP and causing vagal bradycardia.
3. Atropine is a competitive muscarinic antagonist used for organophosphate poisoning alongside pralidoxime (reactivates acetylcholinesterase before aging).
4. Adrenergic alpha-1 blockade (e.g., Prazosin) dilates resistance and capacitance vessels, lowering blood pressure.
5. Tyrosine hydroxylase catalyzes the rate-limiting step in catecholamine biosynthesis (L-tyrosine to L-DOPA).`;

interface QuizGeneratorViewProps {
  initialTopicPrompt?: string;
  onLaunchQuiz: (
    quiz: Quiz,
    mode: QuizMode,
    meta?: {
      docId: string;
      docTitle: string;
      topicIds: string[];
      topicTitles: string[];
    }
  ) => void;
}

export const QuizGeneratorView: React.FC<QuizGeneratorViewProps> = ({
  initialTopicPrompt,
  onLaunchQuiz,
}) => {
  const { currentUser, institute, batches, attempts, studyDocs, authMode, saveQuiz, addToast } = useApp();

  const studentBatches = useMemo(
    () => batches.filter((b) => currentUser?.batchIds.includes(b.id)),
    [batches, currentUser]
  );
  const availableSubjects = useMemo(
    () => Array.from(new Set((studentBatches.length ? studentBatches : batches).flatMap((b) => b.subjects))),
    [studentBatches, batches]
  );
  const availableChapters = useMemo(
    () => Array.from(new Set((studentBatches.length ? studentBatches : batches).flatMap((b) => b.chapters))),
    [studentBatches, batches]
  );

  const [studioMode, setStudioMode] = useState<'quiz' | 'summary'>('quiz');
  const [sourceText, setSourceText] = useState(initialTopicPrompt || '');
  const [uploadedFileName, setUploadedFileName] = useState('');
  const [fileData, setFileData] = useState<{ mimeType: string; base64: string; fileName: string } | undefined>();

  const [numQuestions, setNumQuestions] = useState(5);
  const [difficulty, setDifficulty] = useState<QuizDifficultyParam>('Mixed');
  const [questionTypes, setQuestionTypes] = useState<QuestionType[]>(['MCQ', 'True/False']);
  const [subject, setSubject] = useState(availableSubjects[0] || 'Pharmacology');
  const [chapter, setChapter] = useState(availableChapters[0] || 'Autonomic Nervous System');
  const [topic, setTopic] = useState('');
  const [bloomLevel, setBloomLevel] = useState<BloomLevel>('Understand');
  const [timerMode, setTimerMode] = useState<'per_question' | 'total' | 'none'>('total');
  const [timerSeconds, setTimerSeconds] = useState(300);
  const [negativeMarking, setNegativeMarking] = useState(false);
  const [negativeValue, setNegativeValue] = useState(0.25);
  const [language, setLanguage] = useState('English');
  const [playMode, setPlayMode] = useState<'exam' | 'practice'>('practice');

  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState('');
  const [showTeacherDocPicker, setShowTeacherDocPicker] = useState(false);
  const [pickedDocId, setPickedDocId] = useState('');
  const [pickedTopicIds, setPickedTopicIds] = useState<string[]>([]);
  const [activeDocMeta, setActiveDocMeta] = useState<{
    docId: string;
    docTitle: string;
    topicIds: string[];
    topicTitles: string[];
  } | null>(null);
  const [summaryResult, setSummaryResult] = useState<{
    summary: string;
    keyPoints: string[];
  } | null>(null);

  const accessibleDocs = useMemo(
    () =>
      getAccessibleStudyDocs(
        studyDocs,
        currentUser?.role || 'student',
        currentUser?.batchIds || []
      ),
    [studyDocs, currentUser]
  );

  const pickedDoc = accessibleDocs.find((d) => d.id === pickedDocId) || accessibleDocs[0] || null;

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError('');

    if (file.size > 20 * 1024 * 1024) {
      setError('File exceeds maximum allowed size of 20 MB.');
      return;
    }

    const allowedExts = /\.(pdf|docx|txt|png|jpg|jpeg)$/i;
    if (!allowedExts.test(file.name)) {
      setError('Unsupported file format. Upload PDF, DOCX, TXT, PNG, or JPG.');
      return;
    }

    setUploadedFileName(file.name);

    // Optional upload to Firebase Storage when authenticated in Firebase mode
    if (authMode === 'firebase' && currentUser) {
      try {
        const storageRef = ref(storage, `institutes/${institute.id}/materials/${currentUser.uid}/${Date.now()}-${file.name}`);
        await uploadBytes(storageRef, file);
      } catch {
        // Continue with client extraction / inline base64 even if storage CORS/rules block
      }
    }

    if (file.type === 'text/plain' || file.name.toLowerCase().endsWith('.txt')) {
      const txt = await file.text();
      setSourceText(txt);
      setFileData(undefined);
      addToast('info', `Extracted text from ${file.name}`);
      return;
    }

    if (
      file.type === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' ||
      file.name.toLowerCase().endsWith('.docx')
    ) {
      const buf = await file.arrayBuffer();
      const res = await mammoth.extractRawText({ arrayBuffer: buf });
      setSourceText(res.value);
      setFileData(undefined);
      addToast('info', `Extracted DOCX content from ${file.name}`);
      return;
    }

    // PDF or Image: send base64 to server NVIDIA NIM / OpenRouter pipeline
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || '');
      const base64 = result.split(',')[1] || '';
      setFileData({
        mimeType: file.type || (file.name.toLowerCase().endsWith('.pdf') ? 'application/pdf' : 'image/jpeg'),
        base64,
        fileName: file.name,
      });
      addToast('info', `Loaded ${file.name} for AI document & vision extraction.`);
    };
    reader.readAsDataURL(file);
  };

  const toggleType = (qType: QuestionType) => {
    setQuestionTypes((prev) => {
      if (prev.includes(qType)) {
        return prev.length > 1 ? prev.filter((t) => t !== qType) : prev;
      }
      return [...prev, qType];
    });
  };

  const handleGenerateQuiz = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!sourceText.trim() && !fileData) {
      setError('Paste study notes or upload a PDF, DOCX, TXT, or image first.');
      return;
    }
    setError('');
    setGenerating(true);

    const params: QuizParams = {
      numQuestions,
      difficulty,
      questionTypes,
      subject,
      chapter,
      topic: topic.trim() || chapter,
      bloomLevel,
      timerMode,
      timerSeconds,
      negativeMarking,
      negativeValue,
      language,
    };

    const myPriorAttempts = currentUser
      ? attempts.filter(
          (a) =>
            a.userId === currentUser.uid &&
            ((activeDocMeta && a.docId === activeDocMeta.docId) ||
              (a.params.subject === subject && a.params.chapter === chapter))
        )
      : [];
    const excludeQuestions = collectExcludedQuestionPrompts(myPriorAttempts, {
      docId: activeDocMeta?.docId,
      topicIds: activeDocMeta?.topicIds,
      topicTitles: activeDocMeta?.topicTitles,
    });
    const adaptiveTargets = computeAdaptiveSectionTargets(myPriorAttempts, numQuestions);

    try {
      const res = await safeFetchJson<{
        title?: string;
        questions?: Quiz['questions'];
        error?: string;
      }>('/api/ai/generate-quiz', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          userId: currentUser?.uid || 'student',
          dailyLimit: institute.dailyAiLimitPerStudent,
          isAssignedTopicQuiz: Boolean(activeDocMeta),
          params,
          sourceText,
          fileData,
          excludeQuestions,
          adaptiveTargets,
          attemptNumber: myPriorAttempts.length + 1,
        }),
      });
      const rawQuestions = res.data?.questions;
      if (!res.ok || !rawQuestions) {
        setError(res.error || 'Quiz generation failed.');
        setGenerating(false);
        return;
      }
      const generatedQuestions = dedupeNonRepeatingQuestions(rawQuestions, excludeQuestions);

      const newQuiz: Quiz = {
        id: `quiz_${Date.now()}`,
        instituteId: institute.id,
        instituteAdminUid: institute.adminUid,
        ownerId: currentUser?.uid || 'student',
        title: res.data?.title || `${subject} — ${chapter}`,
        visibility: 'private',
        ...(activeDocMeta ? { docId: activeDocMeta.docId, topicIds: activeDocMeta.topicIds } : {}),
        params,
        questions: generatedQuestions,
        createdAt: new Date().toISOString(),
      };
      await saveQuiz(newQuiz);
      addToast('success', `Generated ${newQuiz.questions.length} tagged questions.`);
      setGenerating(false);
      onLaunchQuiz(newQuiz, playMode, activeDocMeta || undefined);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Network error generating quiz.');
      setGenerating(false);
    }
  };

  const handleGenerateSummary = async () => {
    if (!sourceText.trim() && !fileData) {
      setError('Paste study notes or upload a file first.');
      return;
    }
    setError('');
    setGenerating(true);
    try {
      const res = await safeFetchJson<{
        summary: string;
        keyPoints: string[];
        error?: string;
      }>('/api/ai/summarize', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sourceText, fileData, subject, chapter }),
      });
      if (!res.ok || !res.data) {
        setError(res.error || 'Summarization failed.');
        setGenerating(false);
        return;
      }
      setSummaryResult({
        summary: res.data.summary || '',
        keyPoints: res.data.keyPoints || [],
      });
      addToast('success', 'Generated chapter summary and key points.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Network error.');
    } finally {
      setGenerating(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold">AI Quiz & Study Studio</h1>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            Upload notes or images to synthesize tagged Bloom&apos;s taxonomy quizzes and concise chapter summaries.
          </p>
        </div>

        <div className="flex items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-800 self-start">
          <button
            type="button"
            onClick={() => setStudioMode('quiz')}
            className={`px-3.5 py-2 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
              studioMode === 'quiz'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            Quiz Generator
          </button>
          <button
            type="button"
            onClick={() => setStudioMode('summary')}
            className={`px-3.5 py-2 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
              studioMode === 'summary'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            Summary & Key Points
          </button>
        </div>
      </div>

      {error && (
        <div role="alert" className="rounded-lg border border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/40 px-4 py-3 text-xs text-red-800 dark:text-red-200">
          {error}
        </div>
      )}

      <div className="grid lg:grid-cols-12 gap-6">
        {/* Source Material Column */}
        <div className="lg:col-span-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-display text-base font-semibold">1. Study Material</h2>
            <div className="flex items-center gap-3">
              {accessibleDocs.length > 0 && (
                <button
                  type="button"
                  onClick={() => setShowTeacherDocPicker((s) => !s)}
                  className="text-xs font-medium text-blue-800 dark:text-blue-400 hover:underline"
                >
                  {showTeacherDocPicker ? 'Hide Teacher Docs' : 'Pick Teacher Doc Topics'}
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setSourceText(SAMPLE_NOTES);
                  setUploadedFileName('');
                  setFileData(undefined);
                  setActiveDocMeta(null);
                }}
                className="text-xs font-medium text-blue-800 dark:text-blue-400 hover:underline"
              >
                Load Sample Notes
              </button>
            </div>
          </div>

          {showTeacherDocPicker && pickedDoc && (
            <div className="rounded-xl border border-blue-200 dark:border-blue-900 bg-blue-50/40 dark:bg-blue-950/20 p-3.5 space-y-2.5 text-xs">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-blue-900 dark:text-blue-200">
                  Teacher-Uploaded Topic Library (Unlimited Quizzes)
                </span>
              </div>
              <select
                aria-label="Choose Teacher Document"
                value={pickedDoc.id}
                onChange={(e) => {
                  setPickedDocId(e.target.value);
                  setPickedTopicIds([]);
                }}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5"
              >
                {accessibleDocs.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.title} ({d.topics.length} topics)
                  </option>
                ))}
              </select>
              <div className="flex flex-wrap gap-1.5">
                {pickedDoc.topics.map((tp) => {
                  const active = pickedTopicIds.includes(tp.id);
                  return (
                    <button
                      key={tp.id}
                      type="button"
                      onClick={() =>
                        setPickedTopicIds((prev) =>
                          active ? prev.filter((id) => id !== tp.id) : [...prev, tp.id]
                        )
                      }
                      className={`px-2.5 py-1 rounded border text-[11px] ${
                        active
                          ? 'border-blue-800 bg-blue-800 text-white font-medium'
                          : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900'
                      }`}
                    >
                      #{tp.order} {tp.title}
                    </button>
                  );
                })}
              </div>
              <button
                type="button"
                onClick={() => {
                  const ids =
                    pickedTopicIds.length > 0
                      ? pickedTopicIds
                      : pickedDoc.topics.map((t) => t.id);
                  const { selectedTopics, combinedTopicLabel, combinedSourceText } =
                    buildTopicsSourceContent(pickedDoc, ids);
                  setSourceText(combinedSourceText);
                  setSubject(pickedDoc.subject);
                  setChapter(pickedDoc.chapter);
                  setTopic(combinedTopicLabel);
                  setFileData(undefined);
                  setUploadedFileName(pickedDoc.fileName);
                  setActiveDocMeta({
                    docId: pickedDoc.id,
                    docTitle: pickedDoc.title,
                    topicIds: selectedTopics.map((t) => t.id),
                    topicTitles: selectedTopics.map((t) => t.title),
                  });
                  setShowTeacherDocPicker(false);
                  addToast('info', `Loaded ${selectedTopics.length} topic(s) from "${pickedDoc.title}".`);
                }}
                className="px-3 py-1.5 rounded-lg bg-blue-800 text-white font-semibold hover:bg-blue-900"
              >
                Load Selected Topics into Studio
              </button>
            </div>
          )}

          <label className="flex flex-col items-center justify-center rounded-xl border border-dashed border-slate-300 dark:border-slate-700 p-5 text-center cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors">
            <FileUp className="w-6 h-6 text-blue-700 mb-2" />
            <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
              {uploadedFileName || 'Upload PDF, DOCX, TXT, PNG, or JPG (max 20 MB)'}
            </span>
            <span className="text-[11px] text-slate-500 mt-1">
              Images & PDFs are processed via NVIDIA NIM & OpenRouter document/vision AI
            </span>
            <input
              type="file"
              accept=".pdf,.docx,.txt,.png,.jpg,.jpeg"
              onChange={handleFileChange}
              className="sr-only"
            />
          </label>

          <div>
            <label htmlFor="study-text" className="block text-xs font-medium mb-1.5">
              Or paste study material / chapter notes
            </label>
            <textarea
              id="study-text"
              rows={9}
              value={sourceText}
              onChange={(e) => setSourceText(e.target.value)}
              placeholder="Paste textbook paragraphs, lecture transcripts, or revision bullets..."
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 p-3 text-xs leading-relaxed"
            />
          </div>
        </div>

        {/* Parameters / Summary Column */}
        <div className="lg:col-span-7 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-5">
          {studioMode === 'quiz' ? (
            <form onSubmit={handleGenerateQuiz} className="space-y-4">
              <h2 className="font-display text-base font-semibold">2. Quiz Parameters & Analytics Tags</h2>

              <div className="grid sm:grid-cols-3 gap-3">
                <div>
                  <label htmlFor="qp-subject" className="block text-xs font-medium mb-1">Subject</label>
                  <input
                    id="qp-subject"
                    list="subject-options"
                    value={subject}
                    onChange={(e) => setSubject(e.target.value)}
                    required
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs"
                  />
                  <datalist id="subject-options">
                    {availableSubjects.map((s) => (
                      <option key={s} value={s} />
                    ))}
                  </datalist>
                </div>
                <div>
                  <label htmlFor="qp-chapter" className="block text-xs font-medium mb-1">Chapter</label>
                  <input
                    id="qp-chapter"
                    list="chapter-options"
                    value={chapter}
                    onChange={(e) => setChapter(e.target.value)}
                    required
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs"
                  />
                  <datalist id="chapter-options">
                    {availableChapters.map((c) => (
                      <option key={c} value={c} />
                    ))}
                  </datalist>
                </div>
                <div>
                  <label htmlFor="qp-topic" className="block text-xs font-medium mb-1">Topic Focus</label>
                  <input
                    id="qp-topic"
                    type="text"
                    value={topic}
                    onChange={(e) => setTopic(e.target.value)}
                    placeholder="Optional specific topic"
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs"
                  />
                </div>
              </div>

              <div className="grid sm:grid-cols-4 gap-3">
                <div>
                  <label htmlFor="qp-count" className="block text-xs font-medium mb-1">Questions (5–50)</label>
                  <input
                    id="qp-count"
                    type="number"
                    min={5}
                    max={50}
                    value={numQuestions}
                    onChange={(e) => setNumQuestions(Number(e.target.value))}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs font-mono"
                  />
                </div>
                <div>
                  <label htmlFor="qp-diff" className="block text-xs font-medium mb-1">Difficulty</label>
                  <select
                    id="qp-diff"
                    value={difficulty}
                    onChange={(e) => setDifficulty(e.target.value as QuizDifficultyParam)}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs"
                  >
                    <option value="Easy">Easy</option>
                    <option value="Medium">Medium</option>
                    <option value="Hard">Hard</option>
                    <option value="Mixed">Mixed</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="qp-bloom" className="block text-xs font-medium mb-1">Bloom Level</label>
                  <select
                    id="qp-bloom"
                    value={bloomLevel}
                    onChange={(e) => setBloomLevel(e.target.value as BloomLevel)}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs"
                  >
                    <option value="Remember">Remember</option>
                    <option value="Understand">Understand</option>
                    <option value="Apply">Apply</option>
                    <option value="Analyze">Analyze</option>
                    <option value="Evaluate">Evaluate</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="qp-lang" className="block text-xs font-medium mb-1">Quiz Language</label>
                  <select
                    id="qp-lang"
                    value={language}
                    onChange={(e) => setLanguage(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs"
                  >
                    <option value="English">English</option>
                    <option value="Hindi">Hindi</option>
                    <option value="Telugu">Telugu</option>
                    <option value="Tamil">Tamil</option>
                    <option value="Marathi">Marathi</option>
                  </select>
                </div>
              </div>

              <div>
                <p className="text-xs font-medium mb-1.5">Question Types</p>
                <div className="flex flex-wrap gap-2">
                  {ALL_TYPES.map((qType) => {
                    const active = questionTypes.includes(qType);
                    return (
                      <button
                        key={qType}
                        type="button"
                        onClick={() => toggleType(qType)}
                        className={`px-3 py-1.5 rounded-lg border text-xs font-medium transition-colors ${
                          active
                            ? 'border-blue-800 bg-blue-50 dark:bg-blue-950/40 text-blue-900 dark:text-blue-200'
                            : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        {qType}
                      </button>
                    );
                  })}
                </div>
              </div>

              {(() => {
                const counts = computeProgressiveStageCounts(Math.max(5, Math.min(50, Number(numQuestions) || 5)));
                return (
                  <div className="rounded-lg border border-blue-200 dark:border-blue-900/60 bg-blue-50/40 dark:bg-blue-950/20 px-3.5 py-2.5 text-[11px] space-y-1">
                    <p className="font-semibold text-blue-900 dark:text-blue-200">
                      Progressive 3-Stage Question Order (Active for {difficulty} Difficulty)
                    </p>
                    <p className="text-slate-600 dark:text-slate-300">
                      1. Understanding ({counts.understanding} Qs) → 2. Applicative ({counts.applicative} Qs) → 3. Capability Hard Check ({counts.capability} Qs). Answers stay hidden until submitted.
                    </p>
                  </div>
                );
              })()}

              <div className="grid sm:grid-cols-3 gap-3 pt-1">
                <div>
                  <label htmlFor="qp-timer-mode" className="block text-xs font-medium mb-1">Timer</label>
                  <select
                    id="qp-timer-mode"
                    value={timerMode}
                    onChange={(e) => setTimerMode(e.target.value as QuizParams['timerMode'])}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs"
                  >
                    <option value="total">Total Exam Timer</option>
                    <option value="per_question">Per Question Timer</option>
                    <option value="none">No Timer</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="qp-timer-sec" className="block text-xs font-medium mb-1">Seconds</label>
                  <input
                    id="qp-timer-sec"
                    type="number"
                    min={15}
                    max={7200}
                    disabled={timerMode === 'none'}
                    value={timerSeconds}
                    onChange={(e) => setTimerSeconds(Number(e.target.value))}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs font-mono disabled:opacity-50"
                  />
                </div>
                <div>
                  <label htmlFor="qp-mode" className="block text-xs font-medium mb-1">Launch Mode</label>
                  <select
                    id="qp-mode"
                    value={playMode}
                    onChange={(e) => setPlayMode(e.target.value as 'exam' | 'practice')}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs"
                  >
                    <option value="practice">Practice (Untimed)</option>
                    <option value="exam">Exam (Timed + Palette)</option>
                  </select>
                </div>
              </div>

              <div className="flex items-center gap-4 pt-1">
                <label className="inline-flex items-center gap-2 text-xs font-medium cursor-pointer">
                  <input
                    type="checkbox"
                    checked={negativeMarking}
                    onChange={(e) => setNegativeMarking(e.target.checked)}
                    className="rounded border-slate-300"
                  />
                  Negative marking
                </label>
                {negativeMarking && (
                  <div className="flex items-center gap-2">
                    <label htmlFor="qp-neg-val" className="text-xs text-slate-500">Penalty per wrong:</label>
                    <input
                      id="qp-neg-val"
                      type="number"
                      step="0.25"
                      min="0.25"
                      max="1"
                      value={negativeValue}
                      onChange={(e) => setNegativeValue(Number(e.target.value))}
                      className="w-20 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1 text-xs font-mono"
                    />
                  </div>
                )}
              </div>

              <button
                type="submit"
                disabled={generating}
                className="w-full inline-flex items-center justify-center gap-2 py-3 px-4 rounded-xl bg-blue-800 text-white text-sm font-semibold hover:bg-blue-900 disabled:opacity-60 transition-colors"
              >
                <Sparkles className="w-4 h-4" />
                {generating ? 'Synthesizing tagged questions with AI...' : 'Generate Quiz & Launch'}
              </button>
            </form>
          ) : (
            <div className="space-y-4">
              <h2 className="font-display text-base font-semibold">2. AI Chapter Summary & Key Points</h2>
              <p className="text-xs text-slate-600 dark:text-slate-400">
                Extract a structured summary and high-yield revision bullets directly from your uploaded material.
              </p>
              <button
                type="button"
                disabled={generating}
                onClick={handleGenerateSummary}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-blue-800 text-white text-sm font-semibold hover:bg-blue-900 disabled:opacity-60"
              >
                <BookOpen className="w-4 h-4" />
                {generating ? 'Extracting summary & key points...' : 'Generate Summary & Key Points'}
              </button>

              {summaryResult && (
                <div className="space-y-4 pt-2 border-t border-slate-200 dark:border-slate-800">
                  <div>
                    <h3 className="text-xs font-semibold text-slate-500 uppercase tracking-wide mb-1">Summary</h3>
                    <p className="text-sm text-slate-800 dark:text-slate-200 leading-relaxed">{summaryResult.summary}</p>
                  </div>
                  <div>
                    <h3 className="text-xs font-semibold text-slate-500 uppercase tracking-wide mb-1.5">Key Points</h3>
                    <ul className="space-y-1 text-xs text-slate-700 dark:text-slate-300">
                      {summaryResult.keyPoints?.map((kp, i) => (
                        <li key={i} className="flex items-start gap-2">
                          <BookOpen className="w-3.5 h-3.5 text-blue-700 shrink-0 mt-0.5" />
                          <span>{kp}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
