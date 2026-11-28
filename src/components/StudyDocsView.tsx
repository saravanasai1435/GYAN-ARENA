import React, { useMemo, useState } from 'react';
import mammoth from 'mammoth';
import { ref, uploadBytes } from 'firebase/storage';
import {
  BookOpen,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ClipboardList,
  Download,
  FileText,
  FileUp,
  Layers,
  Plus,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import { storage } from '../firebase';
import { useApp } from '../context/AppContext';
import type {
  Assignment,
  BloomLevel,
  DifficultyLevel,
  DocTopic,
  QuestionType,
  Quiz,
  QuizDifficultyParam,
  QuizMode,
  QuizParams,
  StudyDoc,
} from '../types';
import { downloadCsvFile, exportRowsToCsv } from '../utils/csvAndExport';
import {
  buildTopicsSourceContent,
  getAccessibleStudyDocs,
  getAttemptsForStudyDoc,
  summarizeTopicScores,
} from '../utils/docTopics';
import {
  computeProgressiveStageCounts,
  computeStageBreakdown,
  summarizeQuizActivities,
} from '../utils/quizScoring';
import type { WorkspaceTab } from './WorkspaceShell';

const SAMPLE_TEACHER_DOC = `Cardiovascular Pharmacology & Autonomic Control Lecture Notes

Topic A: Sympathomimetic Agonists and Receptor Selectivity
Epinephrine stimulates alpha-1, alpha-2, beta-1, and beta-2 adrenergic receptors in a dose-dependent manner. Low intravenous doses preferentially activate vascular beta-2 receptors causing vasodilation, while higher doses trigger alpha-1 mediated vasoconstriction. Norepinephrine exhibits strong alpha-1 and beta-1 agonism with minimal beta-2 activity, increasing both systolic and diastolic blood pressure and triggering reflex vagal bradycardia. Dobutamine is a selective beta-1 agonist used in acute decompensated heart failure to increase myocardial contractility.

Topic B: Beta-Adrenergic Antagonists and Clinical Contraindications
Propranolol is a non-selective beta-1/beta-2 blocker that crosses the blood-brain barrier and reduces portal hypertension, essential tremor, and migraine frequency, but is contraindicated in bronchial asthma due to beta-2 mediated bronchoconstriction. Metoprolol, atenolol, and bisoprolol are cardioselective beta-1 antagonists preferred in patients with reactive airway disease. Carvedilol and labetalol provide combined alpha-1 and non-selective beta blockade, reducing afterload alongside heart rate.

Topic C: Renin-Angiotensin-Aldosterone System (RAAS) Inhibitors
ACE inhibitors such as enalapril and lisinopril block the conversion of angiotensin I to angiotensin II and inhibit bradykinin degradation, accounting for their hallmark dry cough and angioedema adverse effects. Angiotensin receptor blockers (losartan, valsartan) selectively antagonize AT1 receptors without elevating bradykinin levels. Both classes dilate efferent glomerular arterioles, lowering intraglomerular pressure and slowing diabetic nephropathy progression.`;

const QUESTION_TYPES: QuestionType[] = [
  'MCQ',
  'Integers',
  'True/False',
  'Fill in the blank',
  'Short answer',
  'Match the following',
];

interface StudyDocsViewProps {
  onLaunchTopicQuiz: (
    quiz: Quiz,
    mode: QuizMode,
    meta: {
      docId: string;
      docTitle: string;
      topicIds: string[];
      topicTitles: string[];
    }
  ) => void;
  onNavigate?: (tab: WorkspaceTab) => void;
}

export const StudyDocsView: React.FC<StudyDocsViewProps> = ({
  onLaunchTopicQuiz,
  onNavigate,
}) => {
  const {
    currentUser,
    institute,
    users,
    batches,
    attempts,
    studyDocs,
    authMode,
    saveStudyDoc,
    updateStudyDoc,
    deleteStudyDoc,
    saveQuiz,
    createAssignment,
    addToast,
  } = useApp();

  const isStaff = currentUser?.role === 'admin' || currentUser?.role === 'teacher';

  const accessibleDocs = useMemo(
    () =>
      getAccessibleStudyDocs(
        studyDocs,
        currentUser?.role || 'student',
        currentUser?.batchIds || []
      ),
    [studyDocs, currentUser]
  );

  const [staffSubTab, setStaffSubTab] = useState<'library' | 'scores'>('library');
  const [selectedDocId, setSelectedDocId] = useState<string>(accessibleDocs[0]?.id || '');

  const selectedDoc = useMemo(
    () => accessibleDocs.find((d) => d.id === selectedDocId) || accessibleDocs[0] || null,
    [accessibleDocs, selectedDocId]
  );

  // --- Staff Upload & AI Topic Arrangement State ---
  const [showUploadPanel, setShowUploadPanel] = useState(false);
  const [uploadTitle, setUploadTitle] = useState('');
  const [uploadSubject, setUploadSubject] = useState(batches[0]?.subjects[0] || 'Pharmacology');
  const [uploadChapter, setUploadChapter] = useState(batches[0]?.chapters[0] || 'Core Concepts');
  const defaultStaffBatches = useMemo(() => {
    if (currentUser?.batchIds?.length) {
      const valid = batches.filter((b) => currentUser.batchIds.includes(b.id)).map((b) => b.id);
      if (valid.length > 0) return valid;
    }
    return batches[0]?.id ? [batches[0].id] : [];
  }, [currentUser, batches]);

  const [uploadBatchIds, setUploadBatchIds] = useState<string[]>(defaultStaffBatches);
  const [uploadPublished, setUploadPublished] = useState(true);
  const [uploadFileName, setUploadFileName] = useState('');
  const [uploadFileType, setUploadFileType] = useState('text/plain');
  const [uploadSourceText, setUploadSourceText] = useState('');
  const [uploadFileData, setUploadFileData] = useState<
    { mimeType: string; base64: string; fileName: string } | undefined
  >();
  const [parsingTopics, setParsingTopics] = useState(false);
  const [parseError, setParseError] = useState('');
  const [draftTopics, setDraftTopics] = useState<DocTopic[]>([]);
  const [editingDocId, setEditingDocId] = useState<string | null>(null);

  // --- Topic Selection (shared pattern for teacher assignment & student self-test) ---
  const [selectedTopicIds, setSelectedTopicIds] = useState<string[]>([]);

  // --- Staff Topic Assignment Builder State ---
  const [showAssignForm, setShowAssignForm] = useState(false);
  const [assignTitle, setAssignTitle] = useState('');
  const [assignInstructions, setAssignInstructions] = useState(
    'Complete this test covering the selected document topics before the deadline.'
  );
  const [assignBatchIds, setAssignBatchIds] = useState<string[]>(defaultStaffBatches);
  const [assignNumQuestions, setAssignNumQuestions] = useState(5);
  const [assignDifficulty, setAssignDifficulty] = useState<QuizDifficultyParam>('Mixed');
  const [assignDueAt, setAssignDueAt] = useState(
    new Date(Date.now() + 5 * 24 * 60 * 60 * 1000).toISOString().slice(0, 16)
  );
  const [assignTimeMin, setAssignTimeMin] = useState(20);
  const [assignResultsMode, setAssignResultsMode] = useState<'immediate' | 'after_due'>('immediate');
  const [creatingAssign, setCreatingAssign] = useState(false);

  // --- Staff Scores & Attempts Filter State ---
  const [scoreDocId, setScoreDocId] = useState<string>('all');
  const [scoreTopicId, setScoreTopicId] = useState<string>('all');
  const [scoreBatchId, setScoreBatchId] = useState<string>('all');
  const [scoreStudentId, setScoreStudentId] = useState<string>('all');
  const [expandedAttemptId, setExpandedAttemptId] = useState<string | null>(null);

  // --- Student Unlimited Topic Quiz Builder State ---
  const [stuNumQuestions, setStuNumQuestions] = useState(5);
  const [stuDifficulty, setStuDifficulty] = useState<QuizDifficultyParam>('Mixed');
  const [stuTypes, setStuTypes] = useState<QuestionType[]>(['MCQ', 'True/False']);
  const [stuBloom, setStuBloom] = useState<BloomLevel>('Understand');
  const [stuTimerMode, setStuTimerMode] = useState<'total' | 'per_question' | 'none'>('total');
  const [stuTimerSec, setStuTimerSec] = useState(300);
  const [stuNegative, setStuNegative] = useState(false);
  const [stuNegValue, setStuNegValue] = useState(0.25);
  const [stuLanguage, setStuLanguage] = useState('English');
  const [stuPlayMode, setStuPlayMode] = useState<'practice' | 'exam'>('practice');
  const [stuGenerating, setStuGenerating] = useState(false);
  const [stuError, setStuError] = useState('');
  const [showCustomQuizOpts, setShowCustomQuizOpts] = useState(true);

  const allSubjects = useMemo(
    () => Array.from(new Set(batches.flatMap((b) => b.subjects))),
    [batches]
  );
  const allChapters = useMemo(
    () => Array.from(new Set(batches.flatMap((b) => b.chapters))),
    [batches]
  );
  const studentsList = useMemo(() => users.filter((u) => u.role === 'student'), [users]);

  const effectiveSelectedTopicIds = useMemo(() => {
    if (!selectedDoc) return [];
    const validIds = new Set(selectedDoc.topics.map((t) => t.id));
    return selectedTopicIds.filter((id) => validIds.has(id));
  }, [selectedDoc, selectedTopicIds]);

  const toggleTopicSelection = (topicId: string) => {
    setSelectedTopicIds((prev) =>
      prev.includes(topicId) ? prev.filter((id) => id !== topicId) : [...prev, topicId]
    );
  };

  // --- Staff File Upload Handler ---
  const handleStaffFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setParseError('');

    if (file.size > 20 * 1024 * 1024) {
      setParseError('File exceeds maximum allowed size of 20 MB.');
      return;
    }

    const allowedExts = /\.(pdf|docx|txt|png|jpg|jpeg)$/i;
    if (!allowedExts.test(file.name)) {
      setParseError('Unsupported file format. Upload PDF, DOCX, TXT, PNG, or JPG.');
      return;
    }

    setUploadFileName(file.name);
    if (!uploadTitle.trim()) {
      setUploadTitle(file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' '));
    }

    if (authMode === 'firebase' && currentUser) {
      try {
        const storageRef = ref(
          storage,
          `institutes/${institute.id}/studyDocs/${currentUser.uid}/${Date.now()}-${file.name}`
        );
        await uploadBytes(storageRef, file);
      } catch {
        // Continue with client/API extraction cleanly
      }
    }

    if (file.type === 'text/plain' || file.name.toLowerCase().endsWith('.txt')) {
      const txt = await file.text();
      setUploadSourceText(txt);
      setUploadFileType('text/plain');
      setUploadFileData(undefined);
      addToast('info', `Loaded text from ${file.name}`);
      return;
    }

    if (
      file.type === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' ||
      file.name.toLowerCase().endsWith('.docx')
    ) {
      const buf = await file.arrayBuffer();
      const res = await mammoth.extractRawText({ arrayBuffer: buf });
      setUploadSourceText(res.value);
      setUploadFileType(
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
      );
      setUploadFileData(undefined);
      addToast('info', `Extracted DOCX content from ${file.name}`);
      return;
    }

    const mime =
      file.type || (file.name.toLowerCase().endsWith('.pdf') ? 'application/pdf' : 'image/jpeg');
    setUploadFileType(mime);
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || '');
      const base64 = result.split(',')[1] || '';
      setUploadFileData({ mimeType: mime, base64, fileName: file.name });
      addToast('info', `Loaded ${file.name} for AI topic extraction.`);
    };
    reader.readAsDataURL(file);
  };

  const handleAnalyzeDocWithAi = async () => {
    if (!uploadSourceText.trim() && !uploadFileData?.base64) {
      setParseError('Upload a PDF, DOCX, TXT, image, or paste document text first.');
      return;
    }
    setParseError('');
    setParsingTopics(true);
    try {
      const resp = await fetch('/api/ai/parse-doc-topics', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: uploadTitle.trim() || undefined,
          subject: uploadSubject.trim() || undefined,
          chapter: uploadChapter.trim() || undefined,
          sourceText: uploadSourceText,
          fileData: uploadFileData,
        }),
      });
      const json = await resp.json();
      if (!resp.ok) {
        setParseError(json.error || 'AI topic extraction failed.');
        setParsingTopics(false);
        return;
      }
      if (json.title && !uploadTitle.trim()) setUploadTitle(json.title);
      if (json.subject) setUploadSubject(json.subject);
      if (json.chapter) setUploadChapter(json.chapter);
      setDraftTopics(Array.isArray(json.topics) ? json.topics : []);
      addToast('success', `AI organized document into ${json.topics?.length || 0} study topics.`);
    } catch (err) {
      setParseError(err instanceof Error ? err.message : 'Network error parsing document.');
    } finally {
      setParsingTopics(false);
    }
  };

  const handleSaveStudyDoc = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser) return;
    if (!uploadTitle.trim()) {
      setParseError('Enter a document title.');
      return;
    }
    if (draftTopics.length === 0) {
      setParseError('Analyze a document with AI or add at least one topic before saving.');
      return;
    }

    const docId = editingDocId || `doc_${Date.now()}`;
    const existing = editingDocId ? studyDocs.find((d) => d.id === editingDocId) : undefined;
    const teacherIdsFromBatches = Array.from(
      new Set(
        batches
          .filter((b) => uploadBatchIds.includes(b.id))
          .flatMap((b) => b.teacherIds)
          .concat(currentUser.role === 'teacher' ? [currentUser.uid] : [])
      )
    );

    const normalizedTopics: DocTopic[] = draftTopics.map((t, i) => ({
      ...t,
      id: t.id || `${docId}_t_${i + 1}`,
      order: i + 1,
    }));

    const studyDoc: StudyDoc = {
      id: docId,
      instituteId: institute.id,
      instituteAdminUid: institute.adminUid,
      uploadedBy: existing?.uploadedBy || currentUser.uid,
      uploadedByName: existing?.uploadedByName || currentUser.displayName || currentUser.fullName,
      title: uploadTitle.trim(),
      fileName: uploadFileName || existing?.fileName || 'Lecture_Notes.txt',
      fileType: uploadFileType || existing?.fileType || 'text/plain',
      subject: uploadSubject.trim() || 'General',
      chapter: uploadChapter.trim() || 'Core Concepts',
      batchIds: uploadBatchIds,
      teacherIds: teacherIdsFromBatches,
      published: uploadPublished,
      topics: normalizedTopics,
      createdAt: existing?.createdAt || new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    await saveStudyDoc(studyDoc);
    setSelectedDocId(studyDoc.id);
    setShowUploadPanel(false);
    setEditingDocId(null);
    setDraftTopics([]);
    setUploadSourceText('');
    setUploadFileData(undefined);
    setUploadFileName('');
    setUploadTitle('');
    addToast(
      'success',
      `Saved "${studyDoc.title}" with ${studyDoc.topics.length} topic-wise modules.`
    );
  };

  const handleOpenEditExistingDoc = (doc: StudyDoc) => {
    setEditingDocId(doc.id);
    setUploadTitle(doc.title);
    setUploadSubject(doc.subject);
    setUploadChapter(doc.chapter);
    setUploadBatchIds(doc.batchIds);
    setUploadPublished(doc.published);
    setUploadFileName(doc.fileName);
    setUploadFileType(doc.fileType);
    setDraftTopics(doc.topics.map((t) => ({ ...t })));
    setParseError('');
    setShowUploadPanel(true);
  };

  const handleCreateTopicAssignment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser || !selectedDoc) return;
    const topicIdsToUse =
      effectiveSelectedTopicIds.length > 0
        ? effectiveSelectedTopicIds
        : selectedDoc.topics.map((t) => t.id);
    if (topicIdsToUse.length === 0 || assignBatchIds.length === 0) {
      addToast('error', 'Select at least one topic and one batch.');
      return;
    }

    setCreatingAssign(true);
    const { selectedTopics, combinedTopicLabel, combinedSourceText } = buildTopicsSourceContent(
      selectedDoc,
      topicIdsToUse
    );

    const params: QuizParams = {
      numQuestions: Math.max(5, Math.min(30, assignNumQuestions)),
      difficulty: assignDifficulty,
      questionTypes: ['MCQ', 'True/False'],
      subject: selectedDoc.subject,
      chapter: selectedDoc.chapter,
      topic: combinedTopicLabel,
      bloomLevel: 'Understand',
      timerMode: 'total',
      timerSeconds: assignTimeMin * 60,
      negativeMarking: false,
      negativeValue: 0,
      language: 'English',
    };

    try {
      const resp = await fetch('/api/ai/generate-quiz', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          userId: currentUser.uid,
          isAssignedTopicQuiz: true,
          params,
          sourceText: combinedSourceText,
        }),
      });
      const json = await resp.json();
      if (!resp.ok) {
        addToast('error', json.error || 'Could not generate topic assignment quiz.');
        setCreatingAssign(false);
        return;
      }

      const quizId = `quiz_docassign_${Date.now()}`;
      const newQuiz: Quiz = {
        id: quizId,
        instituteId: institute.id,
        instituteAdminUid: institute.adminUid,
        ownerId: currentUser.uid,
        title: assignTitle.trim() || `${selectedDoc.title} — ${combinedTopicLabel}`,
        visibility: 'batch',
        allowedBatchIds: assignBatchIds,
        docId: selectedDoc.id,
        topicIds: selectedTopics.map((t) => t.id),
        params,
        questions: json.questions,
        createdAt: new Date().toISOString(),
      };
      await saveQuiz(newQuiz);

      const newAssignment: Assignment = {
        id: `assign_${Date.now()}`,
        instituteId: institute.id,
        instituteAdminUid: institute.adminUid,
        createdBy: currentUser.uid,
        title: assignTitle.trim() || `${selectedDoc.subject}: ${combinedTopicLabel}`,
        instructions: assignInstructions.trim(),
        quizId,
        docId: selectedDoc.id,
        topicIds: selectedTopics.map((t) => t.id),
        topicTitles: selectedTopics.map((t) => t.title),
        batchIds: assignBatchIds,
        startAt: new Date().toISOString(),
        dueAt: new Date(assignDueAt).toISOString(),
        timeLimitMin: assignTimeMin,
        attemptsAllowed: 2,
        shuffleQuestions: true,
        shuffleOptions: true,
        resultsVisibleMode: assignResultsMode,
        maxViolations: 3,
        createdAt: new Date().toISOString(),
      };
      await createAssignment(newAssignment);

      setShowAssignForm(false);
      setAssignTitle('');
      addToast('success', 'Topic-based assignment published to selected batches.');
    } catch (err) {
      addToast(
        'error',
        err instanceof Error ? err.message : 'Network error creating topic assignment.'
      );
    } finally {
      setCreatingAssign(false);
    }
  };

  // --- Student Quiz Generation Handler (Unlimited on assigned teacher doc topics) ---
  const handleStudentLaunchQuiz = async (
    overrideTopicIds?: string[],
    overrideMode?: QuizMode,
    overrideNumQuestions?: number
  ) => {
    if (!currentUser || !selectedDoc) return;
    const topicIds =
      overrideTopicIds && overrideTopicIds.length > 0
        ? overrideTopicIds
        : effectiveSelectedTopicIds.length > 0
          ? effectiveSelectedTopicIds
          : selectedDoc.topics.map((t) => t.id);

    if (topicIds.length === 0) {
      setStuError('Select at least one topic from this document.');
      return;
    }

    setStuError('');
    setStuGenerating(true);

    const { selectedTopics, combinedTopicLabel, combinedSourceText } = buildTopicsSourceContent(
      selectedDoc,
      topicIds
    );
    const qCount = Math.max(5, Math.min(30, overrideNumQuestions ?? stuNumQuestions));
    const modeToUse = overrideMode ?? stuPlayMode;

    const params: QuizParams = {
      numQuestions: qCount,
      difficulty: stuDifficulty,
      questionTypes: stuTypes,
      subject: selectedDoc.subject,
      chapter: selectedDoc.chapter,
      topic: combinedTopicLabel,
      bloomLevel: stuBloom,
      timerMode: modeToUse === 'practice' ? 'none' : stuTimerMode,
      timerSeconds: stuTimerSec,
      negativeMarking: stuNegative,
      negativeValue: stuNegValue,
      language: stuLanguage,
    };

    try {
      const resp = await fetch('/api/ai/generate-quiz', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          userId: currentUser.uid,
          isAssignedTopicQuiz: true,
          params,
          sourceText: combinedSourceText,
        }),
      });
      const json = await resp.json();
      if (!resp.ok) {
        setStuError(json.error || 'Could not generate quiz from selected topics.');
        setStuGenerating(false);
        return;
      }

      const topicTitles = selectedTopics.map((t) => t.title);
      const newQuiz: Quiz = {
        id: `quiz_doctopic_${Date.now()}`,
        instituteId: institute.id,
        instituteAdminUid: institute.adminUid,
        ownerId: currentUser.uid,
        title: `${selectedDoc.subject}: ${combinedTopicLabel}`,
        visibility: 'private',
        docId: selectedDoc.id,
        topicIds: selectedTopics.map((t) => t.id),
        params,
        questions: json.questions,
        createdAt: new Date().toISOString(),
      };
      await saveQuiz(newQuiz);
      addToast('success', `Created ${newQuiz.questions.length}-question quiz on teacher topics.`);
      setStuGenerating(false);
      onLaunchTopicQuiz(newQuiz, modeToUse, {
        docId: selectedDoc.id,
        docTitle: selectedDoc.title,
        topicIds: selectedTopics.map((t) => t.id),
        topicTitles,
      });
    } catch (err) {
      setStuError(err instanceof Error ? err.message : 'Network error generating quiz.');
      setStuGenerating(false);
    }
  };

  // --- Staff Scores & Attempts Computation ---
  const scoreTargetDoc = useMemo(
    () =>
      scoreDocId === 'all'
        ? null
        : accessibleDocs.find((d) => d.id === scoreDocId) || accessibleDocs[0] || null,
    [accessibleDocs, scoreDocId]
  );

  const staffDocAttempts = useMemo(() => {
    const base = scoreTargetDoc
      ? getAttemptsForStudyDoc(attempts, scoreTargetDoc, scoreTopicId)
      : accessibleDocs
          .flatMap((d) => getAttemptsForStudyDoc(attempts, d, 'all'))
          .filter((att, idx, arr) => arr.findIndex((x) => x.id === att.id) === idx)
          .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));

    return base.filter((att) => {
      if (scoreStudentId !== 'all' && att.userId !== scoreStudentId) return false;
      if (scoreBatchId !== 'all') {
        const stu = users.find((u) => u.uid === att.userId);
        if (!stu || !stu.batchIds.includes(scoreBatchId)) return false;
      }
      return true;
    });
  }, [scoreTargetDoc, scoreTopicId, scoreStudentId, scoreBatchId, attempts, accessibleDocs, users]);

  const topicScoreRows = useMemo(() => {
    if (scoreTargetDoc) {
      return summarizeTopicScores(scoreTargetDoc, attempts).map((row) => ({
        ...row,
        docId: scoreTargetDoc.id,
        docTitle: scoreTargetDoc.title,
      }));
    }
    return accessibleDocs.flatMap((doc) =>
      summarizeTopicScores(doc, attempts).map((row) => ({
        ...row,
        docId: doc.id,
        docTitle: doc.title,
      }))
    );
  }, [scoreTargetDoc, accessibleDocs, attempts]);

  // ============================================================================
  // STAFF VIEW (TEACHER / INSTITUTE ADMIN)
  // ============================================================================
  if (isStaff && currentUser) {
    return (
      <div className="space-y-6">
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h1 className="font-display text-2xl font-bold tracking-tight">
                Study Docs & Topic Library
              </h1>
              <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
                Upload documents for AI topic arrangement, assign pre-ready topics to batches, and inspect every student score.
              </p>
            </div>

            {staffSubTab === 'library' && (
              <button
                type="button"
                onClick={() => {
                  if (showUploadPanel) {
                    setShowUploadPanel(false);
                    setEditingDocId(null);
                  } else {
                    setEditingDocId(null);
                    setUploadTitle('');
                    setUploadSourceText('');
                    setUploadFileData(undefined);
                    setUploadFileName('');
                    setUploadBatchIds(defaultStaffBatches);
                    setDraftTopics([]);
                    setParseError('');
                    setShowUploadPanel(true);
                  }
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-lg bg-blue-800 text-white text-xs sm:text-sm font-semibold hover:bg-blue-900 whitespace-nowrap self-start sm:self-auto shrink-0"
              >
                <Upload className="w-4 h-4" />
                {showUploadPanel ? 'Close Uploader' : 'Upload & Parse Document'}
              </button>
            )}
          </div>

          <div className="inline-flex flex-wrap items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-800">
            <button
              type="button"
              onClick={() => setStaffSubTab('library')}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                staffSubTab === 'library'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              Document & Topic Library
            </button>
            <button
              type="button"
              onClick={() => setStaffSubTab('scores')}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                staffSubTab === 'scores'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              Student Scores & Attempts
            </button>
          </div>
        </div>

        {/* STAFF UPLOAD & AI TOPIC ARRANGEMENT PANEL */}
        {staffSubTab === 'library' && showUploadPanel && (
          <form
            onSubmit={handleSaveStudyDoc}
            className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-5"
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="font-display text-base font-bold">
                  {editingDocId ? 'Edit Topic-Wise Document' : 'Upload Document & Arrange Topic-Wise with AI'}
                </h2>
                <p className="text-xs text-slate-500">
                  Upload PDF, DOCX, TXT, PNG, or JPG — AI reads the content and organizes it into structured study topics.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setUploadTitle('Cardiovascular & Autonomic Pharmacology Notes');
                  setUploadSubject('Pharmacology');
                  setUploadChapter('Cardiovascular & ANS');
                  setUploadFileName('Cardio_ANS_Lecture.txt');
                  setUploadFileType('text/plain');
                  setUploadSourceText(SAMPLE_TEACHER_DOC);
                  setUploadFileData(undefined);
                }}
                className="text-xs font-medium text-blue-800 dark:text-blue-400 hover:underline"
              >
                Load Sample Medical Notes
              </button>
            </div>

            {parseError && (
              <div
                role="alert"
                className="rounded-lg border border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/40 px-4 py-3 text-xs text-red-800 dark:text-red-200"
              >
                {parseError}
              </div>
            )}

            <div className="grid sm:grid-cols-3 gap-4">
              <div>
                <label htmlFor="sd-title" className="block text-xs font-medium mb-1">
                  Document Title
                </label>
                <input
                  id="sd-title"
                  type="text"
                  value={uploadTitle}
                  onChange={(e) => setUploadTitle(e.target.value)}
                  placeholder="e.g. ANS Pharmacology Master PDF"
                  required
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label htmlFor="sd-subject" className="block text-xs font-medium mb-1">
                  Subject
                </label>
                <input
                  id="sd-subject"
                  list="sd-subject-list"
                  value={uploadSubject}
                  onChange={(e) => setUploadSubject(e.target.value)}
                  required
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs"
                />
                <datalist id="sd-subject-list">
                  {allSubjects.map((s) => (
                    <option key={s} value={s} />
                  ))}
                </datalist>
              </div>
              <div>
                <label htmlFor="sd-chapter" className="block text-xs font-medium mb-1">
                  Chapter / Unit
                </label>
                <input
                  id="sd-chapter"
                  list="sd-chapter-list"
                  value={uploadChapter}
                  onChange={(e) => setUploadChapter(e.target.value)}
                  required
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs"
                />
                <datalist id="sd-chapter-list">
                  {allChapters.map((c) => (
                    <option key={c} value={c} />
                  ))}
                </datalist>
              </div>
            </div>

            <div className="grid lg:grid-cols-12 gap-4">
              <div className="lg:col-span-5 space-y-3">
                <label className="flex flex-col items-center justify-center rounded-xl border border-dashed border-slate-300 dark:border-slate-700 p-5 text-center cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors">
                  <FileUp className="w-6 h-6 text-blue-700 mb-2" />
                  <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                    {uploadFileName || 'Choose PDF, DOCX, TXT, PNG, or JPG'}
                  </span>
                  <span className="text-[11px] text-slate-500 mt-1">
                    Max 20 MB · AI extracts & arranges topics automatically
                  </span>
                  <input
                    type="file"
                    accept=".pdf,.docx,.txt,.png,.jpg,.jpeg"
                    onChange={handleStaffFileUpload}
                    className="sr-only"
                  />
                </label>

                <div className="space-y-2">
                  <p className="text-xs font-medium">Assign to Batches</p>
                  <div className="flex flex-wrap gap-2">
                    {batches.map((b) => {
                      const active = uploadBatchIds.includes(b.id);
                      return (
                        <button
                          key={b.id}
                          type="button"
                          onClick={() =>
                            setUploadBatchIds((prev) =>
                              active ? prev.filter((id) => id !== b.id) : [...prev, b.id]
                            )
                          }
                          className={`px-3 py-1.5 rounded-lg border text-xs font-medium transition-colors ${
                            active
                              ? 'border-blue-800 bg-blue-50 dark:bg-blue-950/40 text-blue-900 dark:text-blue-200'
                              : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                          }`}
                        >
                          {b.name}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <label className="inline-flex items-center gap-2 text-xs font-medium cursor-pointer pt-1">
                  <input
                    type="checkbox"
                    checked={uploadPublished}
                    onChange={(e) => setUploadPublished(e.target.checked)}
                  />
                  Publish immediately so students can practice unlimited quizzes on these topics
                </label>
              </div>

              <div className="lg:col-span-7 space-y-2">
                <label htmlFor="sd-source-text" className="block text-xs font-medium">
                  Extracted or Pasted Study Material
                </label>
                <textarea
                  id="sd-source-text"
                  rows={7}
                  value={uploadSourceText}
                  onChange={(e) => setUploadSourceText(e.target.value)}
                  placeholder="Paste chapter notes or upload a file on the left..."
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 p-3 text-xs leading-relaxed"
                />
                <div className="flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    disabled={parsingTopics}
                    onClick={handleAnalyzeDocWithAi}
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-blue-800 text-white text-xs font-semibold hover:bg-blue-900 disabled:opacity-60"
                  >
                    <Sparkles className="w-4 h-4" />
                    {parsingTopics ? 'AI reading & arranging topics...' : 'Analyze & Arrange Topics with AI'}
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setDraftTopics((prev) => [
                        ...prev,
                        {
                          id: `draft_t_${Date.now()}_${prev.length + 1}`,
                          title: `Topic ${prev.length + 1}`,
                          summary: 'Concise overview of this topic.',
                          keyPoints: ['Key fact or mechanism to review'],
                          sourceExcerpt: uploadSourceText.slice(0, 600) || 'Reference study passage.',
                          difficulty: 'Medium',
                          order: prev.length + 1,
                        },
                      ])
                    }
                    className="inline-flex items-center gap-1 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium"
                  >
                    <Plus className="w-3.5 h-3.5" /> Add Topic Manually
                  </button>
                </div>
              </div>
            </div>

            {draftTopics.length > 0 && (
              <div className="space-y-4 pt-4 border-t border-slate-200 dark:border-slate-800">
                <div className="flex items-center justify-between">
                  <h3 className="font-display text-sm font-bold">
                    AI-Arranged Topics Preview & Editor ({draftTopics.length} Topics)
                  </h3>
                  <button
                    type="submit"
                    className="inline-flex items-center gap-1.5 px-5 py-2 rounded-lg bg-emerald-700 text-white text-xs font-semibold hover:bg-emerald-800"
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    Save & Publish Topic Library
                  </button>
                </div>

                <div className="grid md:grid-cols-2 gap-4">
                  {draftTopics.map((topic, idx) => (
                    <div
                      key={topic.id}
                      className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950 p-4 space-y-2.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-mono font-semibold text-blue-800 dark:text-blue-400">
                          Topic {idx + 1}
                        </span>
                        <div className="flex items-center gap-2">
                          <select
                            aria-label={`Difficulty for topic ${idx + 1}`}
                            value={topic.difficulty}
                            onChange={(e) => {
                              const val = e.target.value as DifficultyLevel;
                              setDraftTopics((prev) =>
                                prev.map((t, i) => (i === idx ? { ...t, difficulty: val } : t))
                              );
                            }}
                            className="rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1 text-[11px]"
                          >
                            <option value="Easy">Easy</option>
                            <option value="Medium">Medium</option>
                            <option value="Hard">Hard</option>
                          </select>
                          <button
                            type="button"
                            aria-label={`Remove topic ${topic.title}`}
                            onClick={() =>
                              setDraftTopics((prev) => prev.filter((_, i) => i !== idx))
                            }
                            className="p-1 text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30 rounded"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      <input
                        aria-label={`Topic ${idx + 1} title`}
                        type="text"
                        value={topic.title}
                        onChange={(e) =>
                          setDraftTopics((prev) =>
                            prev.map((t, i) => (i === idx ? { ...t, title: e.target.value } : t))
                          )
                        }
                        className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs font-semibold"
                      />

                      <textarea
                        aria-label={`Topic ${idx + 1} summary`}
                        rows={2}
                        value={topic.summary}
                        onChange={(e) =>
                          setDraftTopics((prev) =>
                            prev.map((t, i) => (i === idx ? { ...t, summary: e.target.value } : t))
                          )
                        }
                        className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 p-2 text-xs"
                      />

                      <textarea
                        aria-label={`Topic ${idx + 1} reference notes`}
                        rows={2}
                        value={topic.sourceExcerpt}
                        onChange={(e) =>
                          setDraftTopics((prev) =>
                            prev.map((t, i) =>
                              i === idx ? { ...t, sourceExcerpt: e.target.value } : t
                            )
                          )
                        }
                        placeholder="Grounded source excerpt for AI quiz generation..."
                        className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 p-2 text-[11px] text-slate-600 dark:text-slate-300"
                      />
                    </div>
                  ))}
                </div>
              </div>
            )}
          </form>
        )}

        {/* STAFF LIBRARY SUB-TAB */}
        {staffSubTab === 'library' && (
          <div className="grid lg:grid-cols-12 gap-6">
            {/* Document List */}
            <div className="lg:col-span-4 space-y-2.5">
              {accessibleDocs.length === 0 ? (
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 text-center text-xs text-slate-500">
                  No documents uploaded yet. Click “Upload & Parse Document” to let AI arrange your first study material topic-wise.
                </div>
              ) : (
                accessibleDocs.map((doc) => {
                  const docAttCount = getAttemptsForStudyDoc(attempts, doc, 'all').length;
                  const active = selectedDoc?.id === doc.id;
                  return (
                    <button
                      key={doc.id}
                      type="button"
                      onClick={() => {
                        setSelectedDocId(doc.id);
                        setSelectedTopicIds([]);
                        setShowAssignForm(false);
                      }}
                      className={`w-full text-left rounded-xl border p-4 transition-colors space-y-1.5 ${
                        active
                          ? 'border-blue-800 bg-blue-50/50 dark:bg-blue-950/20'
                          : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800/40'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <p className="font-semibold text-sm text-slate-900 dark:text-slate-100 leading-snug">
                          {doc.title}
                        </p>
                        <span
                          className={`text-[10px] font-semibold px-2 py-0.5 rounded shrink-0 ${
                            doc.published
                              ? 'bg-emerald-100 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-300'
                              : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400'
                          }`}
                        >
                          {doc.published ? 'Published' : 'Draft'}
                        </span>
                      </div>
                      <p className="text-xs text-slate-500">
                        {doc.subject} · {doc.chapter}
                      </p>
                      <div className="flex items-center justify-between text-[11px] text-slate-500 pt-1">
                        <span>{doc.topics.length} pre-ready topics</span>
                        <span className="font-mono font-semibold text-blue-800 dark:text-blue-400 tabular-nums">
                          {docAttCount} attempts
                        </span>
                      </div>
                    </button>
                  );
                })
              )}
            </div>

            {/* Selected Document Topics & Assignment Builder */}
            <div className="lg:col-span-8 space-y-5">
              {selectedDoc ? (
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-5">
                  <div className="flex flex-wrap items-start justify-between gap-4">
                    <div>
                      <p className="text-xs font-medium text-blue-800 dark:text-blue-400">
                        {selectedDoc.subject} · {selectedDoc.chapter} · {selectedDoc.fileName}
                      </p>
                      <h2 className="font-display text-xl font-bold mt-0.5">{selectedDoc.title}</h2>
                      <p className="text-xs text-slate-500 mt-1">
                        Uploaded by {selectedDoc.uploadedByName} · Batches:{' '}
                        {selectedDoc.batchIds.length
                          ? selectedDoc.batchIds
                              .map((bid) => batches.find((b) => b.id === bid)?.name || bid)
                              .join(', ')
                          : 'All institute batches'}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          updateStudyDoc(selectedDoc.id, { published: !selectedDoc.published })
                        }
                        className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium"
                      >
                        {selectedDoc.published ? 'Unpublish' : 'Publish to Students'}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleOpenEditExistingDoc(selectedDoc)}
                        className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium"
                      >
                        Edit Topics
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setScoreDocId(selectedDoc.id);
                          setScoreTopicId('all');
                          setStaffSubTab('scores');
                        }}
                        className="px-3 py-1.5 rounded-lg border border-blue-800 text-blue-800 dark:text-blue-400 text-xs font-semibold"
                      >
                        View All Scores ({getAttemptsForStudyDoc(attempts, selectedDoc, 'all').length})
                      </button>
                      <button
                        type="button"
                        aria-label={`Delete document ${selectedDoc.title}`}
                        onClick={async () => {
                          await deleteStudyDoc(selectedDoc.id);
                          addToast('info', `Deleted "${selectedDoc.title}".`);
                        }}
                        className="p-1.5 rounded-lg border border-red-200 dark:border-red-900 text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  {/* Topic Selection Toolbar */}
                  <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-slate-200 dark:border-slate-800">
                    <div className="flex items-center gap-3 text-xs">
                      <span className="font-semibold">
                        Pre-Ready Topics ({selectedDoc.topics.length})
                      </span>
                      <button
                        type="button"
                        onClick={() => setSelectedTopicIds(selectedDoc.topics.map((t) => t.id))}
                        className="text-blue-800 dark:text-blue-400 hover:underline font-medium"
                      >
                        Select All
                      </button>
                      {effectiveSelectedTopicIds.length > 0 && (
                        <button
                          type="button"
                          onClick={() => setSelectedTopicIds([])}
                          className="text-slate-500 hover:underline"
                        >
                          Clear ({effectiveSelectedTopicIds.length})
                        </button>
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        const chosenIds =
                          effectiveSelectedTopicIds.length > 0
                            ? effectiveSelectedTopicIds
                            : selectedDoc.topics.map((t) => t.id);
                        const { combinedTopicLabel } = buildTopicsSourceContent(
                          selectedDoc,
                          chosenIds
                        );
                        setAssignTitle(`${selectedDoc.subject}: ${combinedTopicLabel}`);
                        setAssignBatchIds(
                          selectedDoc.batchIds.length
                            ? selectedDoc.batchIds
                            : batches[0]?.id
                              ? [batches[0].id]
                              : []
                        );
                        setShowAssignForm((s) => !s);
                      }}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-800 text-white text-xs font-semibold hover:bg-blue-900"
                    >
                      <ClipboardList className="w-4 h-4" />
                      {showAssignForm
                        ? 'Close Assignment Builder'
                        : effectiveSelectedTopicIds.length > 0
                          ? `Give Assignment (${effectiveSelectedTopicIds.length} Selected)`
                          : 'Give Assignment on Topics'}
                    </button>
                  </div>

                  {/* Inline Give Assignment Builder */}
                  {showAssignForm && (
                    <form
                      onSubmit={handleCreateTopicAssignment}
                      className="rounded-xl border border-blue-200 dark:border-blue-900 bg-blue-50/40 dark:bg-blue-950/20 p-5 space-y-4"
                    >
                      <h3 className="font-display text-sm font-bold">
                        Create Assignment from Selected Pre-Ready Topics
                      </h3>
                      <div className="grid sm:grid-cols-2 gap-3">
                        <div>
                          <label htmlFor="ta-title" className="block text-xs font-medium mb-1">
                            Assignment Title
                          </label>
                          <input
                            id="ta-title"
                            type="text"
                            value={assignTitle}
                            onChange={(e) => setAssignTitle(e.target.value)}
                            required
                            className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs"
                          />
                        </div>
                        <div>
                          <label htmlFor="ta-due" className="block text-xs font-medium mb-1">
                            Due Date
                          </label>
                          <input
                            id="ta-due"
                            type="datetime-local"
                            value={assignDueAt}
                            onChange={(e) => setAssignDueAt(e.target.value)}
                            className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs"
                          />
                        </div>
                      </div>

                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                        <div>
                          <label htmlFor="ta-qs" className="block text-xs font-medium mb-1">
                            Questions
                          </label>
                          <input
                            id="ta-qs"
                            type="number"
                            min={5}
                            max={30}
                            value={assignNumQuestions}
                            onChange={(e) => setAssignNumQuestions(Number(e.target.value))}
                            className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs font-mono"
                          />
                        </div>
                        <div>
                          <label htmlFor="ta-diff" className="block text-xs font-medium mb-1">
                            Difficulty
                          </label>
                          <select
                            id="ta-diff"
                            value={assignDifficulty}
                            onChange={(e) =>
                              setAssignDifficulty(e.target.value as QuizDifficultyParam)
                            }
                            className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-2 text-xs"
                          >
                            <option value="Mixed">Mixed</option>
                            <option value="Easy">Easy</option>
                            <option value="Medium">Medium</option>
                            <option value="Hard">Hard</option>
                          </select>
                        </div>
                        <div>
                          <label htmlFor="ta-time" className="block text-xs font-medium mb-1">
                            Time Limit (min)
                          </label>
                          <input
                            id="ta-time"
                            type="number"
                            min={5}
                            max={180}
                            value={assignTimeMin}
                            onChange={(e) => setAssignTimeMin(Number(e.target.value))}
                            className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs font-mono"
                          />
                        </div>
                        <div>
                          <label htmlFor="ta-vis" className="block text-xs font-medium mb-1">
                            Results Visibility
                          </label>
                          <select
                            id="ta-vis"
                            value={assignResultsMode}
                            onChange={(e) =>
                              setAssignResultsMode(e.target.value as 'immediate' | 'after_due')
                            }
                            className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-2 text-xs"
                          >
                            <option value="immediate">Immediate</option>
                            <option value="after_due">After Due Date</option>
                          </select>
                        </div>
                      </div>

                      <div>
                        <label htmlFor="ta-inst" className="block text-xs font-medium mb-1">
                          Instructions
                        </label>
                        <input
                          id="ta-inst"
                          type="text"
                          value={assignInstructions}
                          onChange={(e) => setAssignInstructions(e.target.value)}
                          className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs"
                        />
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div className="flex flex-wrap gap-2">
                          {batches.map((b) => {
                            const active = assignBatchIds.includes(b.id);
                            return (
                              <button
                                key={b.id}
                                type="button"
                                onClick={() =>
                                  setAssignBatchIds((prev) =>
                                    active ? prev.filter((id) => id !== b.id) : [...prev, b.id]
                                  )
                                }
                                className={`px-3 py-1 rounded border text-xs ${
                                  active
                                    ? 'border-blue-800 bg-blue-100 dark:bg-blue-950/60 text-blue-900 dark:text-blue-200 font-medium'
                                    : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900'
                                }`}
                              >
                                {b.name}
                              </button>
                            );
                          })}
                        </div>
                        <button
                          type="submit"
                          disabled={creatingAssign}
                          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-800 text-white text-xs font-semibold hover:bg-blue-900 disabled:opacity-60"
                        >
                          <Sparkles className="w-3.5 h-3.5" />
                          {creatingAssign ? 'Generating Topic Quiz...' : 'Generate & Publish Assignment'}
                        </button>
                      </div>
                    </form>
                  )}

                  {/* Topic Cards List */}
                  <div className="space-y-3">
                    {summarizeTopicScores(selectedDoc, attempts).map((stat) => {
                      const topic = selectedDoc.topics.find((t) => t.id === stat.topicId);
                      if (!topic) return null;
                      const checked = effectiveSelectedTopicIds.includes(topic.id);
                      return (
                        <div
                          key={topic.id}
                          className={`rounded-xl border p-4 space-y-2.5 transition-colors ${
                            checked
                              ? 'border-blue-800 bg-blue-50/40 dark:bg-blue-950/20'
                              : 'border-slate-200 dark:border-slate-800 bg-slate-50/40 dark:bg-slate-950/40'
                          }`}
                        >
                          <div className="flex flex-wrap items-start justify-between gap-3">
                            <label className="flex items-start gap-3 cursor-pointer flex-1 min-w-0">
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() => toggleTopicSelection(topic.id)}
                                className="mt-1 rounded border-slate-300"
                              />
                              <div className="space-y-1 min-w-0">
                                <div className="flex flex-wrap items-center gap-2">
                                  <span className="font-mono text-[11px] font-bold text-blue-800 dark:text-blue-400">
                                    #{topic.order}
                                  </span>
                                  <span className="font-display text-sm font-bold text-slate-900 dark:text-slate-100">
                                    {topic.title}
                                  </span>
                                  <span className="text-[11px] px-2 py-0.5 rounded bg-slate-200/70 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
                                    {topic.difficulty}
                                  </span>
                                </div>
                                <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                                  {topic.summary}
                                </p>
                              </div>
                            </label>

                            <div className="flex items-center gap-2 shrink-0 text-xs">
                              <span className="font-mono tabular-nums text-slate-600 dark:text-slate-400">
                                {stat.attemptCount} attempts ·{' '}
                                {stat.attemptCount > 0 ? `${stat.avgAccuracy}% avg` : '—'}
                              </span>
                              <button
                                type="button"
                                onClick={() => {
                                  setScoreDocId(selectedDoc.id);
                                  setScoreTopicId(topic.id);
                                  setStaffSubTab('scores');
                                }}
                                className="px-2.5 py-1 rounded border border-slate-300 dark:border-slate-700 text-[11px] font-medium hover:bg-white dark:hover:bg-slate-900"
                              >
                                Scores
                              </button>
                            </div>
                          </div>

                          <ul className="pl-7 space-y-1 text-xs text-slate-600 dark:text-slate-400">
                            {topic.keyPoints.map((kp, i) => (
                              <li key={i} className="flex items-start gap-2">
                                <BookOpen className="w-3.5 h-3.5 text-blue-700 shrink-0 mt-0.5" />
                                <span>{kp}</span>
                              </li>
                            ))}
                          </ul>
                        </div>
                      );
                    })}
                  </div>
                </div>
              ) : null}
            </div>
          </div>
        )}

        {/* STAFF SCORES & ATTEMPTS SUB-TAB */}
        {staffSubTab === 'scores' && (
          <div className="space-y-6">
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 text-xs">
              <select
                aria-label="Filter by Document"
                value={scoreDocId}
                onChange={(e) => {
                  setScoreDocId(e.target.value);
                  setScoreTopicId('all');
                }}
                className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2"
              >
                <option value="all">All Uploaded Documents</option>
                {accessibleDocs.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.title}
                  </option>
                ))}
              </select>

              <select
                aria-label="Filter by Topic"
                value={scoreTopicId}
                onChange={(e) => setScoreTopicId(e.target.value)}
                disabled={!scoreTargetDoc}
                className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 disabled:opacity-50"
              >
                <option value="all">All Topics in Document</option>
                {scoreTargetDoc?.topics.map((t) => (
                  <option key={t.id} value={t.id}>
                    #{t.order} {t.title}
                  </option>
                ))}
              </select>

              <select
                aria-label="Filter by Batch"
                value={scoreBatchId}
                onChange={(e) => setScoreBatchId(e.target.value)}
                className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2"
              >
                <option value="all">All Batches</option>
                {batches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>

              <select
                aria-label="Filter by Student"
                value={scoreStudentId}
                onChange={(e) => setScoreStudentId(e.target.value)}
                className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2"
              >
                <option value="all">All Students</option>
                {studentsList.map((s) => (
                  <option key={s.uid} value={s.uid}>
                    {s.fullName} ({s.studentId})
                  </option>
                ))}
              </select>

              <button
                type="button"
                onClick={() => {
                  const csv = exportRowsToCsv(
                    [
                      'Student',
                      'Student ID',
                      'Document',
                      'Topic(s)',
                      'Mode',
                      'Score',
                      'Accuracy %',
                      'Time (s)',
                      'Tab Switches',
                      'Window Focus Loss',
                      'Fullscreen Exits',
                      'Copy Attempts',
                      'Total Activity Flags',
                      'Attempted At',
                    ],
                    staffDocAttempts.map((att) => {
                      const stu = users.find((u) => u.uid === att.userId);
                      const act = att.activitySummary || summarizeQuizActivities(att.activities || []);
                      return [
                        stu?.fullName || att.userId,
                        stu?.studentId || '',
                        att.docTitle || att.params.chapter,
                        att.topicTitles?.join('; ') || att.params.topic,
                        att.mode,
                        `${att.score}/${att.maxScore}`,
                        att.accuracy,
                        att.timeTakenSec,
                        act.tabSwitches,
                        act.windowBlurs,
                        act.fullscreenExits,
                        act.copyAttempts,
                        act.totalFlaggedEvents,
                        new Date(att.createdAt).toLocaleString(),
                      ];
                    })
                  );
                  downloadCsvFile('study-doc-topic-scores.csv', csv);
                }}
                className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-2 font-medium hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                <Download className="w-3.5 h-3.5" /> Export Scores CSV
              </button>
            </div>

            {/* Topic-Wise Summary */}
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="font-display text-base font-bold">Topic-Wise Score Summary</h2>
                <span className="text-xs text-slate-500">
                  Click any topic to filter individual student attempts below
                </span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                      <th className="py-2 pr-4">Document</th>
                      <th className="py-2 pr-4">Topic</th>
                      <th className="py-2 pr-4 text-right">Attempts</th>
                      <th className="py-2 pr-4 text-right">Unique Students</th>
                      <th className="py-2 pr-4 text-right">Avg Accuracy</th>
                      <th className="py-2 text-right">Latest Attempt</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {topicScoreRows.map((row) => (
                      <tr
                        key={`${row.docId}-${row.topicId}`}
                        className="hover:bg-slate-50 dark:hover:bg-slate-800/40"
                      >
                        <td className="py-2.5 pr-4 text-slate-500 max-w-[180px] truncate">
                          {row.docTitle}
                        </td>
                        <td className="py-2.5 pr-4 font-medium">
                          <button
                            type="button"
                            onClick={() => {
                              setScoreDocId(row.docId);
                              setScoreTopicId(row.topicId);
                            }}
                            className="text-left text-blue-800 dark:text-blue-400 hover:underline"
                          >
                            {row.topicTitle}
                          </button>
                        </td>
                        <td className="py-2.5 pr-4 text-right font-mono tabular-nums">
                          {row.attemptCount}
                        </td>
                        <td className="py-2.5 pr-4 text-right font-mono tabular-nums">
                          {row.uniqueStudents}
                        </td>
                        <td className="py-2.5 pr-4 text-right font-mono font-bold tabular-nums">
                          {row.attemptCount > 0 ? `${row.avgAccuracy}%` : '—'}
                        </td>
                        <td className="py-2.5 text-right text-slate-500 whitespace-nowrap">
                          {row.latestAttemptAt
                            ? new Date(row.latestAttemptAt).toLocaleDateString()
                            : 'No attempts yet'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Every Single Student Attempt Table */}
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-display text-base font-bold">
                  All Student Attempts ({staffDocAttempts.length})
                </h2>
                {scoreTopicId !== 'all' && (
                  <button
                    type="button"
                    onClick={() => setScoreTopicId('all')}
                    className="text-xs text-blue-800 dark:text-blue-400 hover:underline"
                  >
                    Show All Topics
                  </button>
                )}
              </div>

              {staffDocAttempts.length === 0 ? (
                <p className="text-sm text-slate-500 py-6 text-center">
                  No student attempts recorded yet for this selection.
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                        <th className="py-2 pr-3">Student</th>
                        <th className="py-2 pr-3">Topic(s)</th>
                        <th className="py-2 pr-3">Mode</th>
                        <th className="py-2 pr-3 text-right">Score</th>
                        <th className="py-2 pr-3 text-right">Accuracy</th>
                        <th className="py-2 pr-3">Noticed Activity</th>
                        <th className="py-2 pr-3 text-right">Time</th>
                        <th className="py-2 pr-3">Date & Time</th>
                        <th className="py-2 text-right">Answers</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {staffDocAttempts.map((att) => {
                        const stu = users.find((u) => u.uid === att.userId);
                        const isExpanded = expandedAttemptId === att.id;
                        const actSummary =
                          att.activitySummary || summarizeQuizActivities(att.activities || []);
                        const stageBreakdown = computeStageBreakdown(att.answers);
                        return (
                          <React.Fragment key={att.id}>
                            <tr>
                              <td className="py-2.5 pr-3 whitespace-nowrap">
                                <p className="font-semibold text-slate-900 dark:text-slate-100">
                                  {stu?.fullName || att.userId}
                                </p>
                                <p className="text-[10px] font-mono text-slate-500">
                                  {stu?.studentId || ''}
                                </p>
                              </td>
                              <td className="py-2.5 pr-3 max-w-[240px]">
                                <p className="font-medium truncate">
                                  {att.topicTitles?.join(', ') || att.params.topic}
                                </p>
                                <p className="text-[11px] text-slate-500 truncate">
                                  {att.docTitle || att.quizTitle}
                                </p>
                              </td>
                              <td className="py-2.5 pr-3 capitalize">
                                {att.source === 'assignment' ? 'Assignment' : att.mode}
                              </td>
                              <td className="py-2.5 pr-3 text-right font-mono tabular-nums">
                                {att.score}/{att.maxScore}
                              </td>
                              <td className="py-2.5 pr-3 text-right font-mono font-bold tabular-nums">
                                <span
                                  className={
                                    att.accuracy >= 75
                                      ? 'text-emerald-700 dark:text-emerald-400'
                                      : att.accuracy >= 50
                                        ? 'text-amber-700 dark:text-amber-400'
                                        : 'text-red-700 dark:text-red-400'
                                  }
                                >
                                  {att.accuracy}%
                                </span>
                              </td>
                              <td className="py-2.5 pr-3 whitespace-nowrap">
                                <span
                                  className={`inline-flex items-center px-2 py-0.5 rounded text-[11px] font-semibold ${
                                    actSummary.totalFlaggedEvents > 0
                                      ? 'bg-amber-100 dark:bg-amber-950/50 text-amber-900 dark:text-amber-200'
                                      : 'bg-emerald-100 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-300'
                                  }`}
                                >
                                  {actSummary.totalFlaggedEvents > 0
                                    ? `${actSummary.totalFlaggedEvents} noticed`
                                    : '0 noticed'}
                                </span>
                              </td>
                              <td className="py-2.5 pr-3 text-right font-mono tabular-nums text-slate-500">
                                {att.timeTakenSec}s
                              </td>
                              <td className="py-2.5 pr-3 text-slate-500 whitespace-nowrap">
                                {new Date(att.createdAt).toLocaleString()}
                              </td>
                              <td className="py-2.5 text-right whitespace-nowrap">
                                <button
                                  type="button"
                                  onClick={() =>
                                    setExpandedAttemptId(isExpanded ? null : att.id)
                                  }
                                  className="inline-flex items-center gap-1 text-blue-800 dark:text-blue-400 hover:underline font-medium"
                                >
                                  {isExpanded ? (
                                    <>
                                      Hide <ChevronUp className="w-3.5 h-3.5" />
                                    </>
                                  ) : (
                                    <>
                                      Inspect <ChevronDown className="w-3.5 h-3.5" />
                                    </>
                                  )}
                                </button>
                              </td>
                            </tr>
                            {isExpanded && (
                              <tr>
                                <td colSpan={9} className="py-3 px-3 bg-slate-50 dark:bg-slate-950">
                                  <div className="space-y-3">
                                    {/* Stage & Noticed Activity Breakdown */}
                                    <div className="grid md:grid-cols-2 gap-3 text-xs">
                                      <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3 space-y-1.5">
                                        <p className="font-semibold text-slate-800 dark:text-slate-100">
                                          Progressive Stage Breakdown
                                        </p>
                                        <div className="grid grid-cols-3 gap-2 text-[11px]">
                                          {stageBreakdown.map((sb) => (
                                            <div key={sb.stage} className="rounded bg-slate-50 dark:bg-slate-950 p-2">
                                              <p className="text-slate-500">{sb.stage}</p>
                                              <p className="font-mono font-bold">
                                                {sb.attempted > 0 ? `${sb.correct}/${sb.attempted} (${sb.accuracy}%)` : '—'}
                                              </p>
                                            </div>
                                          ))}
                                        </div>
                                      </div>

                                      <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3 space-y-1.5">
                                        <p className="font-semibold text-slate-800 dark:text-slate-100">
                                          Noticed Activities ({actSummary.totalFlaggedEvents} flagged)
                                        </p>
                                        <p className="text-[11px] text-slate-600 dark:text-slate-400">
                                          Tab switches: <strong>{actSummary.tabSwitches}</strong> · Focus loss:{' '}
                                          <strong>{actSummary.windowBlurs}</strong> · Fullscreen exits:{' '}
                                          <strong>{actSummary.fullscreenExits}</strong> · Copy:{' '}
                                          <strong>{actSummary.copyAttempts}</strong>
                                        </p>
                                        {att.activities && att.activities.length > 0 ? (
                                          <ul className="space-y-0.5 text-[11px] text-amber-800 dark:text-amber-300 max-h-24 overflow-y-auto">
                                            {att.activities.map((ev) => (
                                              <li key={ev.id}>
                                                {new Date(ev.timestamp).toLocaleTimeString()} — {ev.label}
                                                {ev.questionIndex ? ` (Q${ev.questionIndex})` : ''}
                                              </li>
                                            ))}
                                          </ul>
                                        ) : (
                                          <p className="text-[11px] text-emerald-700 dark:text-emerald-400">
                                            No unusual browser activity noticed during attempt.
                                          </p>
                                        )}
                                      </div>
                                    </div>

                                    <div className="space-y-2">
                                      {att.answers.map((ans, qIdx) => (
                                        <div
                                          key={`${att.id}_${ans.questionId}_${qIdx}`}
                                          className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                                        >
                                          <div className="space-y-0.5 min-w-0">
                                            <p className="font-medium text-slate-900 dark:text-slate-100">
                                              Q{qIdx + 1}{ans.stage ? ` [${ans.stage}]` : ''}. {ans.questionText || ans.topic}
                                            </p>
                                            <p className="text-[11px] text-slate-500">
                                              Student answer: <strong>{ans.selectedAnswer || 'Unanswered'}</strong> · Correct: <strong>{ans.correctAnswer}</strong>
                                            </p>
                                          </div>
                                          <span
                                            className={`font-mono font-semibold shrink-0 ${
                                              ans.correct
                                                ? 'text-emerald-700 dark:text-emerald-400'
                                                : 'text-red-700 dark:text-red-400'
                                            }`}
                                          >
                                            {ans.correct ? 'Correct' : 'Wrong'} · {ans.timeSpentSec}s
                                          </span>
                                        </div>
                                      ))}
                                    </div>
                                  </div>
                                </td>
                              </tr>
                            )}
                          </React.Fragment>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    );
  }

  // ============================================================================
  // STUDENT VIEW (TEACHER DOCS & UNLIMITED TOPIC QUIZZES)
  // ============================================================================
  const myDocAttempts = selectedDoc
    ? getAttemptsForStudyDoc(
        attempts.filter((a) => a.userId === currentUser?.uid),
        selectedDoc,
        'all'
      )
    : [];

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight">
            Teacher Docs & Practice Topics
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
            Select topics from PDFs and notes uploaded by your teachers and create as many quizzes as you want.
          </p>
        </div>
        {onNavigate && (
          <button
            type="button"
            onClick={() => onNavigate('assignments')}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold hover:bg-slate-50 dark:hover:bg-slate-800 self-start"
          >
            <ClipboardList className="w-4 h-4 text-blue-700" />
            View Assigned Tests
          </button>
        )}
      </div>

      {accessibleDocs.length === 0 ? (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-10 text-center text-sm text-slate-500">
          Your teachers have not published study documents for your batch yet.
        </div>
      ) : (
        <div className="grid lg:grid-cols-12 gap-6">
          {/* Left: Teacher-Uploaded Documents */}
          <div className="lg:col-span-4 space-y-2.5">
            {accessibleDocs.map((doc) => {
              const myCount = getAttemptsForStudyDoc(
                attempts.filter((a) => a.userId === currentUser?.uid),
                doc,
                'all'
              ).length;
              const active = selectedDoc?.id === doc.id;
              return (
                <button
                  key={doc.id}
                  type="button"
                  onClick={() => {
                    setSelectedDocId(doc.id);
                    setSelectedTopicIds([]);
                    setStuError('');
                  }}
                  className={`w-full text-left rounded-xl border p-4 transition-colors space-y-1.5 ${
                    active
                      ? 'border-blue-800 bg-blue-50/50 dark:bg-blue-950/20'
                      : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800/40'
                  }`}
                >
                  <div className="flex items-start gap-2">
                    <FileText className="w-4 h-4 text-blue-700 shrink-0 mt-0.5" />
                    <div className="min-w-0">
                      <p className="font-semibold text-sm text-slate-900 dark:text-slate-100 leading-snug">
                        {doc.title}
                      </p>
                      <p className="text-xs text-slate-500 mt-0.5">
                        {doc.subject} · {doc.chapter}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center justify-between text-[11px] text-slate-500 pt-1">
                    <span>By {doc.uploadedByName}</span>
                    <span className="font-mono font-semibold tabular-nums">
                      {doc.topics.length} topics · {myCount} taken
                    </span>
                  </div>
                </button>
              );
            })}
          </div>

          {/* Right: Topic Selector & Unlimited Quiz Builder */}
          {selectedDoc && (
            <div className="lg:col-span-8 space-y-6">
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <p className="text-xs font-medium text-blue-800 dark:text-blue-400">
                      {selectedDoc.subject} · {selectedDoc.chapter} · {selectedDoc.fileName}
                    </p>
                    <h2 className="font-display text-xl font-bold mt-0.5">{selectedDoc.title}</h2>
                    <p className="text-xs text-slate-500 mt-1">
                      Uploaded by {selectedDoc.uploadedByName} · Unlimited quiz creation enabled for all topics below
                    </p>
                  </div>
                  <div className="flex items-center gap-2 text-xs">
                    <button
                      type="button"
                      onClick={() => setSelectedTopicIds(selectedDoc.topics.map((t) => t.id))}
                      className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 font-medium hover:bg-slate-50 dark:hover:bg-slate-800"
                    >
                      Select All Topics
                    </button>
                    {effectiveSelectedTopicIds.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setSelectedTopicIds([])}
                        className="px-3 py-1.5 rounded-lg text-slate-500 hover:underline"
                      >
                        Clear
                      </button>
                    )}
                  </div>
                </div>

                {stuError && (
                  <div
                    role="alert"
                    className="rounded-lg border border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/40 px-4 py-3 text-xs text-red-800 dark:text-red-200"
                  >
                    {stuError}
                  </div>
                )}

                {/* Topic Cards */}
                <div className="space-y-3">
                  {selectedDoc.topics.map((topic) => {
                    const checked = effectiveSelectedTopicIds.includes(topic.id);
                    const myTopicAttempts = getAttemptsForStudyDoc(
                      attempts.filter((a) => a.userId === currentUser?.uid),
                      selectedDoc,
                      topic.id
                    );
                    const bestAcc = myTopicAttempts.length
                      ? Math.max(...myTopicAttempts.map((a) => a.accuracy))
                      : null;

                    return (
                      <div
                        key={topic.id}
                        className={`rounded-xl border p-4 space-y-2.5 transition-colors ${
                          checked
                            ? 'border-blue-800 bg-blue-50/40 dark:bg-blue-950/20'
                            : 'border-slate-200 dark:border-slate-800'
                        }`}
                      >
                        <div className="flex flex-wrap items-start justify-between gap-3">
                          <label className="flex items-start gap-3 cursor-pointer flex-1 min-w-0">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => toggleTopicSelection(topic.id)}
                              className="mt-1 rounded border-slate-300"
                            />
                            <div className="space-y-1 min-w-0">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="font-mono text-[11px] font-bold text-blue-800 dark:text-blue-400">
                                  #{topic.order}
                                </span>
                                <span className="font-display text-sm font-bold text-slate-900 dark:text-slate-100">
                                  {topic.title}
                                </span>
                                <span className="text-[11px] px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                                  {topic.difficulty}
                                </span>
                              </div>
                              <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                                {topic.summary}
                              </p>
                            </div>
                          </label>

                          <div className="flex flex-col items-end gap-1.5 shrink-0">
                            <button
                              type="button"
                              disabled={stuGenerating}
                              onClick={() => handleStudentLaunchQuiz([topic.id], 'practice', 5)}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-800 text-white text-xs font-semibold hover:bg-blue-900 disabled:opacity-60"
                            >
                              <Sparkles className="w-3.5 h-3.5" />
                              Quick Test (5 Qs)
                            </button>
                            <span className="text-[11px] font-mono text-slate-500 tabular-nums">
                              {myTopicAttempts.length} taken
                              {bestAcc !== null ? ` · Best ${bestAcc}%` : ''}
                            </span>
                          </div>
                        </div>

                        <ul className="pl-7 space-y-1 text-xs text-slate-600 dark:text-slate-400">
                          {topic.keyPoints.map((kp, i) => (
                            <li key={i} className="flex items-start gap-2">
                              <Layers className="w-3.5 h-3.5 text-blue-700 shrink-0 mt-0.5" />
                              <span>{kp}</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    );
                  })}
                </div>

                {/* Custom / Unlimited Quiz Launch Controls */}
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950 p-5 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h3 className="font-display text-sm font-bold">
                        Create Custom Quiz on Selected Topics (Unlimited)
                      </h3>
                      <p className="text-xs text-slate-500">
                        {effectiveSelectedTopicIds.length > 0
                          ? `${effectiveSelectedTopicIds.length} topic(s) selected — your teacher sees every score you achieve.`
                          : 'Check one or more topics above, or launch across all topics in this document.'}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setShowCustomQuizOpts((s) => !s)}
                      className="text-xs font-medium text-blue-800 dark:text-blue-400 hover:underline"
                    >
                      {showCustomQuizOpts ? 'Hide Custom Options' : 'Customize Questions & Mode'}
                    </button>
                  </div>

                  {showCustomQuizOpts && (
                    <div className="space-y-3 pt-2 border-t border-slate-200 dark:border-slate-800">
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                        <div>
                          <label htmlFor="st-doc-qs" className="block text-xs font-medium mb-1">
                            Questions (5–30)
                          </label>
                          <input
                            id="st-doc-qs"
                            type="number"
                            min={5}
                            max={30}
                            value={stuNumQuestions}
                            onChange={(e) => setStuNumQuestions(Number(e.target.value))}
                            className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-mono"
                          />
                        </div>
                        <div>
                          <label htmlFor="st-doc-diff" className="block text-xs font-medium mb-1">
                            Difficulty
                          </label>
                          <select
                            id="st-doc-diff"
                            value={stuDifficulty}
                            onChange={(e) =>
                              setStuDifficulty(e.target.value as QuizDifficultyParam)
                            }
                            className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-2 text-xs"
                          >
                            <option value="Mixed">Mixed</option>
                            <option value="Easy">Easy</option>
                            <option value="Medium">Medium</option>
                            <option value="Hard">Hard</option>
                          </select>
                        </div>
                        <div>
                          <label htmlFor="st-doc-bloom" className="block text-xs font-medium mb-1">
                            Bloom Level
                          </label>
                          <select
                            id="st-doc-bloom"
                            value={stuBloom}
                            onChange={(e) => setStuBloom(e.target.value as BloomLevel)}
                            className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-2 text-xs"
                          >
                            <option value="Remember">Remember</option>
                            <option value="Understand">Understand</option>
                            <option value="Apply">Apply</option>
                            <option value="Analyze">Analyze</option>
                            <option value="Evaluate">Evaluate</option>
                          </select>
                        </div>
                        <div>
                          <label htmlFor="st-doc-mode" className="block text-xs font-medium mb-1">
                            Launch Mode
                          </label>
                          <select
                            id="st-doc-mode"
                            value={stuPlayMode}
                            onChange={(e) => setStuPlayMode(e.target.value as 'practice' | 'exam')}
                            className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-2 text-xs"
                          >
                            <option value="practice">Practice (Untimed)</option>
                            <option value="exam">Exam (Timed)</option>
                          </select>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span className="font-medium">Question Types:</span>
                        {QUESTION_TYPES.map((qType) => {
                          const active = stuTypes.includes(qType);
                          return (
                            <button
                              key={qType}
                              type="button"
                              onClick={() =>
                                setStuTypes((prev) =>
                                  active
                                    ? prev.length > 1
                                      ? prev.filter((x) => x !== qType)
                                      : prev
                                    : [...prev, qType]
                                )
                              }
                              className={`px-2.5 py-1 rounded border ${
                                active
                                  ? 'border-blue-800 bg-blue-50 dark:bg-blue-950/40 text-blue-900 dark:text-blue-200 font-medium'
                                  : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900'
                              }`}
                            >
                              {qType}
                            </button>
                          );
                        })}
                      </div>

                      {(() => {
                        const counts = computeProgressiveStageCounts(Math.max(5, Math.min(30, Number(stuNumQuestions) || 5)));
                        return (
                          <div className="rounded-lg border border-blue-200 dark:border-blue-900/60 bg-blue-50/40 dark:bg-blue-950/20 px-3 py-2 text-[11px] text-slate-700 dark:text-slate-300">
                            <span className="font-semibold text-blue-900 dark:text-blue-200">
                              3-Stage Progressive Order ({stuDifficulty}):
                            </span>{' '}
                            Understanding ({counts.understanding}) → Applicative ({counts.applicative}) → Hard Capability Check ({counts.capability}). Results & noticed activity show after submit.
                          </div>
                        );
                      })()}

                      <div className="grid sm:grid-cols-3 gap-3 text-xs">
                        <div>
                          <label htmlFor="st-doc-lang" className="block text-xs font-medium mb-1">
                            Language
                          </label>
                          <select
                            id="st-doc-lang"
                            value={stuLanguage}
                            onChange={(e) => setStuLanguage(e.target.value)}
                            className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-2 text-xs"
                          >
                            <option value="English">English</option>
                            <option value="Hindi">Hindi</option>
                            <option value="Telugu">Telugu</option>
                            <option value="Tamil">Tamil</option>
                          </select>
                        </div>
                        <div>
                          <label htmlFor="st-doc-timer" className="block text-xs font-medium mb-1">
                            Exam Timer (seconds)
                          </label>
                          <input
                            id="st-doc-timer"
                            type="number"
                            min={30}
                            max={3600}
                            value={stuTimerSec}
                            onChange={(e) => {
                              setStuTimerMode('total');
                              setStuTimerSec(Number(e.target.value));
                            }}
                            className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-mono"
                          />
                        </div>
                        <div className="flex items-end pb-1.5">
                          <label className="inline-flex items-center gap-2 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={stuNegative}
                              onChange={(e) => {
                                setStuNegative(e.target.checked);
                                setStuNegValue(0.25);
                              }}
                            />
                            Negative marking (-{stuNegValue})
                          </label>
                        </div>
                      </div>
                    </div>
                  )}

                  <div className="flex flex-wrap items-center gap-3">
                    <button
                      type="button"
                      disabled={stuGenerating}
                      onClick={() => handleStudentLaunchQuiz()}
                      className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-blue-800 text-white text-xs sm:text-sm font-semibold hover:bg-blue-900 disabled:opacity-60"
                    >
                      <Sparkles className="w-4 h-4" />
                      {stuGenerating
                        ? 'Synthesizing Topic Quiz...'
                        : `Create & Launch Quiz (${stuNumQuestions} Qs · ${stuPlayMode === 'practice' ? 'Practice' : 'Exam'})`}
                    </button>
                    <button
                      type="button"
                      disabled={stuGenerating}
                      onClick={() => handleStudentLaunchQuiz(undefined, 'exam', stuNumQuestions)}
                      className="px-4 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-60"
                    >
                      Self-Test in Timed Exam Mode
                    </button>
                  </div>
                </div>
              </div>

              {/* My Attempts History on this Document */}
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-3">
                <h3 className="font-display text-base font-bold">
                  My Attempts on This Document ({myDocAttempts.length})
                </h3>
                {myDocAttempts.length === 0 ? (
                  <p className="text-xs text-slate-500">
                    You have not taken a quiz on this document yet. Select any topic above to begin.
                  </p>
                ) : (
                  <div className="divide-y divide-slate-100 dark:divide-slate-800">
                    {myDocAttempts.map((att) => (
                      <div
                        key={att.id}
                        className="py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs"
                      >
                        <div className="min-w-0">
                          <p className="font-semibold text-slate-900 dark:text-slate-100 truncate">
                            {att.topicTitles?.join(', ') || att.quizTitle}
                          </p>
                          <p className="text-slate-500">
                            {att.mode.toUpperCase()} · {new Date(att.createdAt).toLocaleString()} ·{' '}
                            {att.timeTakenSec}s
                          </p>
                        </div>
                        <span className="font-mono font-bold tabular-nums">
                          {att.score}/{att.maxScore} ({att.accuracy}%)
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
