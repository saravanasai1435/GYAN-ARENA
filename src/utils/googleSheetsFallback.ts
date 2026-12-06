import type {
  Assignment,
  Batch,
  LeaderboardEntry,
  Quiz,
  StudyDoc,
  DocTopic,
  UserProfile,
} from '../types';
import {
  clearGoogleDocsMirrorCache,
  readEmergencyMirrorFromGoogleDocs,
  syncStudyMirrorToGoogleDocs,
} from './googleDocsMirror';

export const WORKSPACE_SCOPES = [
  'https://www.googleapis.com/auth/spreadsheets',
  'https://www.googleapis.com/auth/documents',
  'https://www.googleapis.com/auth/drive.file',
] as const;

export const FALLBACK_SHEET_FILE_NAME = 'KVSR_HAPpy_LEARN_Fallback_DB';

export const FALLBACK_TAB_NAMES = {
  roster: 'Roster',
  batches: 'Batches',
  curriculumTopics: 'CurriculumTopics',
  quizzes: 'Quizzes',
  assignments: 'Assignments',
  leaderboard: 'Leaderboard',
} as const;

const MAX_SHEET_CELL_CHARS = 45000;

// Strictly in-memory OAuth token cache (never persisted to localStorage/sessionStorage)
let cachedWorkspaceAccessToken: string | null = null;
let cachedFallbackSpreadsheetId: string | null = null;
let cachedKnownTabTitles: Set<string> = new Set();
const appendedRowFingerprints = new Map<string, Set<string>>();

export function setWorkspaceAccessToken(token: string | null): void {
  cachedWorkspaceAccessToken = token && token.trim() ? token.trim() : null;
  if (!cachedWorkspaceAccessToken) {
    cachedFallbackSpreadsheetId = null;
    cachedKnownTabTitles = new Set();
    appendedRowFingerprints.clear();
    clearGoogleDocsMirrorCache();
  }
}

export function getWorkspaceAccessToken(): string | null {
  return cachedWorkspaceAccessToken;
}

export interface SheetFallbackPayload {
  instituteId: string;
  instituteAdminUid: string;
  users: UserProfile[];
  batches: Batch[];
  studyDocs: StudyDoc[];
  quizzes: Quiz[];
  assignments: Assignment[];
  leaderboardEntries: LeaderboardEntry[];
}

export type SheetTabMatrix = Record<keyof typeof FALLBACK_TAB_NAMES, string[][]>;

const HEADERS: Record<keyof typeof FALLBACK_TAB_NAMES, string[]> = {
  roster: [
    'uid',
    'instituteId',
    'instituteAdminUid',
    'studentId',
    'fullName',
    'displayName',
    'rollNo',
    'batchIdsJson',
    'teacherIdsJson',
    'role',
    'onboardingComplete',
    'disabled',
    'xp',
    'streak',
    'battleWins',
    'avatarColor',
    'createdAt',
  ],
  batches: [
    'id',
    'instituteId',
    'instituteAdminUid',
    'name',
    'subjectsJson',
    'chaptersJson',
    'teacherIdsJson',
    'studentIdsJson',
    'createdAt',
  ],
  curriculumTopics: [
    'rowKey',
    'docId',
    'instituteId',
    'instituteAdminUid',
    'uploadedBy',
    'uploadedByName',
    'docTitle',
    'fileName',
    'fileType',
    'subject',
    'docChapter',
    'batchIdsJson',
    'published',
    'docCreatedAt',
    'topicId',
    'topicTitle',
    'chapterTitle',
    'difficulty',
    'readMinutes',
    'quizMinutes',
    'order',
    'summary',
    'keyPointsJson',
    'sourceExcerpt',
  ],
  quizzes: [
    'id',
    'instituteId',
    'instituteAdminUid',
    'ownerId',
    'title',
    'visibility',
    'docId',
    'topicIdsJson',
    'allowedBatchIdsJson',
    'allowedStudentIdsJson',
    'teacherIdsJson',
    'paramsJson',
    'questionsJsonPart1',
    'questionsJsonPart2',
    'createdAt',
  ],
  assignments: [
    'id',
    'instituteId',
    'instituteAdminUid',
    'createdBy',
    'title',
    'instructions',
    'quizId',
    'docId',
    'topicIdsJson',
    'topicTitlesJson',
    'batchIdsJson',
    'teacherIdsJson',
    'targetStudentIdsJson',
    'dueAt',
    'noDeadline',
    'timeLimitMin',
    'attemptsAllowed',
    'createdAt',
  ],
  leaderboard: [
    'uid',
    'instituteId',
    'instituteCode',
    'displayName',
    'avatarColor',
    'batchIdsJson',
    'totalXp',
    'quizXp',
    'battleXp',
    'quizCount',
    'battlePlayed',
    'battleWins',
    'avgAccuracy',
    'level',
    'levelTitle',
    'isPublic',
    'updatedAt',
  ],
};

function safeJsonParse<T>(raw: string | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function splitLongText(raw: string): [string, string] {
  if (raw.length <= MAX_SHEET_CELL_CHARS) {
    return [raw, ''];
  }
  return [
    raw.slice(0, MAX_SHEET_CELL_CHARS),
    raw.slice(MAX_SHEET_CELL_CHARS, MAX_SHEET_CELL_CHARS * 2),
  ];
}

export function serializeDatasetToSheetTables(payload: SheetFallbackPayload): SheetTabMatrix {
  const rosterRows: string[][] = [HEADERS.roster];
  for (const u of payload.users) {
    rosterRows.push([
      u.uid,
      u.instituteId || payload.instituteId,
      u.instituteAdminUid || payload.instituteAdminUid,
      u.studentId || '',
      u.fullName || '',
      u.displayName || '',
      u.rollNo || '',
      JSON.stringify(u.batchIds || []),
      JSON.stringify(u.teacherIds || []),
      u.role,
      u.onboardingComplete ? 'true' : 'false',
      u.disabled ? 'true' : 'false',
      String(u.xp ?? 0),
      String(u.streak ?? 0),
      String(u.battleWins ?? 0),
      u.avatarColor || '#1E40AF',
      u.createdAt || '',
    ]);
  }

  const batchRows: string[][] = [HEADERS.batches];
  for (const b of payload.batches) {
    batchRows.push([
      b.id,
      b.instituteId || payload.instituteId,
      b.instituteAdminUid || payload.instituteAdminUid,
      b.name,
      JSON.stringify(b.subjects || []),
      JSON.stringify(b.chapters || []),
      JSON.stringify(b.teacherIds || []),
      JSON.stringify(b.studentIds || []),
      b.createdAt || '',
    ]);
  }

  const topicRows: string[][] = [HEADERS.curriculumTopics];
  for (const d of payload.studyDocs) {
    for (const t of d.topics) {
      topicRows.push([
        `${d.id}::${t.id}`,
        d.id,
        d.instituteId || payload.instituteId,
        d.instituteAdminUid || payload.instituteAdminUid,
        d.uploadedBy || '',
        d.uploadedByName || '',
        d.title || '',
        d.fileName || '',
        d.fileType || 'application/pdf',
        d.subject || '',
        d.chapter || '',
        JSON.stringify(d.batchIds || []),
        d.published ? 'true' : 'false',
        d.createdAt || '',
        t.id,
        t.title,
        t.chapterTitle || d.chapter || '',
        t.difficulty,
        String(t.readMinutes ?? 20),
        String(t.quizMinutes ?? 10),
        String(t.order ?? 1),
        (t.summary || '').slice(0, MAX_SHEET_CELL_CHARS),
        JSON.stringify(t.keyPoints || []).slice(0, MAX_SHEET_CELL_CHARS),
        (t.sourceExcerpt || '').slice(0, MAX_SHEET_CELL_CHARS),
      ]);
    }
  }

  const quizRows: string[][] = [HEADERS.quizzes];
  for (const q of payload.quizzes) {
    const [qPart1, qPart2] = splitLongText(JSON.stringify(q.questions || []));
    quizRows.push([
      q.id,
      q.instituteId || payload.instituteId,
      q.instituteAdminUid || payload.instituteAdminUid,
      q.ownerId,
      q.title,
      q.visibility,
      q.docId || '',
      JSON.stringify(q.topicIds || []),
      JSON.stringify(q.allowedBatchIds || []),
      JSON.stringify(q.allowedStudentIds || []),
      JSON.stringify(q.teacherIds || []),
      JSON.stringify(q.params),
      qPart1,
      qPart2,
      q.createdAt || '',
    ]);
  }

  const assignmentRows: string[][] = [HEADERS.assignments];
  for (const a of payload.assignments) {
    assignmentRows.push([
      a.id,
      a.instituteId || payload.instituteId,
      a.instituteAdminUid || payload.instituteAdminUid,
      a.createdBy,
      a.title,
      a.instructions || '',
      a.quizId,
      a.docId || '',
      JSON.stringify(a.topicIds || []),
      JSON.stringify(a.topicTitles || []),
      JSON.stringify(a.batchIds || []),
      JSON.stringify(a.teacherIds || []),
      JSON.stringify(a.targetStudentIds || []),
      a.dueAt,
      a.noDeadline ? 'true' : 'false',
      String(a.timeLimitMin ?? 10),
      String(a.attemptsAllowed ?? 999),
      a.createdAt || '',
    ]);
  }

  const leaderboardRows: string[][] = [HEADERS.leaderboard];
  for (const lb of payload.leaderboardEntries) {
    leaderboardRows.push([
      lb.uid,
      lb.instituteId || payload.instituteId,
      lb.instituteCode || '',
      lb.displayName,
      lb.avatarColor || '#1E40AF',
      JSON.stringify(lb.batchIds || []),
      String(lb.totalXp ?? 0),
      String(lb.quizXp ?? 0),
      String(lb.battleXp ?? 0),
      String(lb.quizCount ?? 0),
      String(lb.battlePlayed ?? 0),
      String(lb.battleWins ?? 0),
      String(lb.avgAccuracy ?? 0),
      String(lb.level ?? 1),
      lb.levelTitle || 'Initiate',
      lb.isPublic ? 'true' : 'false',
      lb.updatedAt || '',
    ]);
  }

  return {
    roster: rosterRows,
    batches: batchRows,
    curriculumTopics: topicRows,
    quizzes: quizRows,
    assignments: assignmentRows,
    leaderboard: leaderboardRows,
  };
}

function dedupeByFirstCol(rows: string[][]): string[][] {
  if (rows.length <= 1) return [];
  const map = new Map<string, string[]>();
  for (let i = 0; i < rows.length; i += 1) {
    const row = rows[i];
    if (!row || !row[0]) continue;
    // Skip header row
    if (i === 0 && (row[0] === 'uid' || row[0] === 'id' || row[0] === 'rowKey')) continue;
    if (row[0] === 'uid' || row[0] === 'id' || row[0] === 'rowKey') continue;
    map.set(row[0], row);
  }
  return Array.from(map.values());
}

export function parseSheetTablesToDataset(
  tables: Partial<SheetTabMatrix>,
  fallbackInstituteId: string,
  fallbackAdminUid: string
): Omit<SheetFallbackPayload, 'instituteId' | 'instituteAdminUid'> {
  const users: UserProfile[] = [];
  for (const r of dedupeByFirstCol(tables.roster || [])) {
    if (!r[0] || !r[4]) continue;
    const roleRaw = r[9];
    const role: UserProfile['role'] =
      roleRaw === 'admin' || roleRaw === 'teacher' ? roleRaw : 'student';
    users.push({
      uid: r[0],
      instituteId: r[1] || fallbackInstituteId,
      instituteAdminUid: r[2] || fallbackAdminUid,
      studentId: r[3] || undefined,
      fullName: r[4],
      displayName: r[5] || undefined,
      rollNo: r[6] || undefined,
      batchIds: safeJsonParse<string[]>(r[7], []),
      teacherIds: safeJsonParse<string[]>(r[8], []),
      role,
      onboardingComplete: r[10] === 'true',
      disabled: r[11] === 'true',
      xp: Number(r[12]) || 0,
      streak: Number(r[13]) || 0,
      battleWins: Number(r[14]) || 0,
      avatarColor: r[15] || '#1E40AF',
      badges: [],
      createdAt: r[16] || new Date().toISOString(),
    });
  }

  const batches: Batch[] = [];
  for (const r of dedupeByFirstCol(tables.batches || [])) {
    if (!r[0] || !r[3]) continue;
    batches.push({
      id: r[0],
      instituteId: r[1] || fallbackInstituteId,
      instituteAdminUid: r[2] || fallbackAdminUid,
      name: r[3],
      subjects: safeJsonParse<string[]>(r[4], []),
      chapters: safeJsonParse<string[]>(r[5], []),
      teacherIds: safeJsonParse<string[]>(r[6], []),
      studentIds: safeJsonParse<string[]>(r[7], []),
      createdAt: r[8] || new Date().toISOString(),
    });
  }

  const docMap = new Map<string, StudyDoc>();
  for (const r of dedupeByFirstCol(tables.curriculumTopics || [])) {
    const docId = r[1];
    const topicId = r[14];
    if (!docId || !topicId) continue;
    if (!docMap.has(docId)) {
      docMap.set(docId, {
        id: docId,
        instituteId: r[2] || fallbackInstituteId,
        instituteAdminUid: r[3] || fallbackAdminUid,
        uploadedBy: r[4] || fallbackAdminUid,
        uploadedByName: r[5] || 'KVSR Faculty',
        title: r[6] || 'Study Document',
        fileName: r[7] || 'notes.pdf',
        fileType: r[8] || 'application/pdf',
        subject: r[9] || 'Human Anatomy & Physiology',
        chapter: r[10] || 'Chapter',
        batchIds: safeJsonParse<string[]>(r[11], []),
        published: r[12] !== 'false',
        topics: [],
        createdAt: r[13] || new Date().toISOString(),
      });
    }
    const topic: DocTopic = {
      id: topicId,
      title: r[15] || 'Topic',
      chapterTitle: r[16] || undefined,
      difficulty: r[17] === 'Easy' || r[17] === 'Hard' ? r[17] : 'Medium',
      readMinutes: Number(r[18]) || 20,
      quizMinutes: Number(r[19]) || 10,
      order: Number(r[20]) || 1,
      summary: r[21] || '',
      keyPoints: safeJsonParse<string[]>(r[22], []),
      sourceExcerpt: r[23] || '',
    };
    const parent = docMap.get(docId)!;
    if (!parent.topics.some((t) => t.id === topic.id)) {
      parent.topics.push(topic);
    }
  }
  const studyDocs = Array.from(docMap.values()).map((d) => ({
    ...d,
    topics: [...d.topics].sort((a, b) => a.order - b.order),
  }));

  const quizzes: Quiz[] = [];
  for (const r of dedupeByFirstCol(tables.quizzes || [])) {
    if (!r[0] || !r[4]) continue;
    const params = safeJsonParse<Quiz['params'] | null>(r[11], null);
    const questions = safeJsonParse<Quiz['questions']>(`${r[12] || ''}${r[13] || ''}`, []);
    if (!params || questions.length === 0) continue;
    const visRaw = r[5];
    const visibility: Quiz['visibility'] =
      visRaw === 'public_link' || visRaw === 'batch' || visRaw === 'students'
        ? visRaw
        : 'private';
    quizzes.push({
      id: r[0],
      instituteId: r[1] || fallbackInstituteId,
      instituteAdminUid: r[2] || fallbackAdminUid,
      ownerId: r[3] || fallbackAdminUid,
      title: r[4],
      visibility,
      docId: r[6] || undefined,
      topicIds: safeJsonParse<string[]>(r[7], []),
      allowedBatchIds: safeJsonParse<string[]>(r[8], []),
      allowedStudentIds: safeJsonParse<string[]>(r[9], []),
      teacherIds: safeJsonParse<string[]>(r[10], []),
      params,
      questions,
      createdAt: r[14] || new Date().toISOString(),
    });
  }

  const assignments: Assignment[] = [];
  for (const r of dedupeByFirstCol(tables.assignments || [])) {
    if (!r[0] || !r[4] || !r[6]) continue;
    const createdIso = r[17] || new Date().toISOString();
    assignments.push({
      id: r[0],
      instituteId: r[1] || fallbackInstituteId,
      instituteAdminUid: r[2] || fallbackAdminUid,
      createdBy: r[3] || fallbackAdminUid,
      title: r[4],
      instructions: r[5] || '',
      quizId: r[6],
      docId: r[7] || undefined,
      topicIds: safeJsonParse<string[]>(r[8], []),
      topicTitles: safeJsonParse<string[]>(r[9], []),
      batchIds: safeJsonParse<string[]>(r[10], []),
      teacherIds: safeJsonParse<string[]>(r[11], []),
      targetStudentIds: safeJsonParse<string[]>(r[12], []),
      startAt: createdIso,
      dueAt: r[13] || '2099-12-31T23:59:00.000Z',
      noDeadline: r[14] === 'true',
      timeLimitMin: Number(r[15]) || 10,
      attemptsAllowed: Number(r[16]) || 999,
      shuffleQuestions: true,
      shuffleOptions: true,
      resultsVisibleMode: 'immediate',
      maxViolations: 5,
      createdAt: createdIso,
    });
  }

  const leaderboardEntries: LeaderboardEntry[] = [];
  for (const r of dedupeByFirstCol(tables.leaderboard || [])) {
    if (!r[0] || !r[3]) continue;
    leaderboardEntries.push({
      uid: r[0],
      instituteId: r[1] || fallbackInstituteId,
      instituteCode: r[2] || undefined,
      displayName: r[3],
      avatarColor: r[4] || '#1E40AF',
      batchIds: safeJsonParse<string[]>(r[5], []),
      totalXp: Number(r[6]) || 0,
      quizXp: Number(r[7]) || 0,
      battleXp: Number(r[8]) || 0,
      quizCount: Number(r[9]) || 0,
      battlePlayed: Number(r[10]) || 0,
      battleWins: Number(r[11]) || 0,
      avgAccuracy: Number(r[12]) || 0,
      level: Number(r[13]) || 1,
      levelTitle: r[14] || 'Initiate',
      isPublic: r[15] !== 'false',
      updatedAt: r[16] || new Date().toISOString(),
    });
  }

  return { users, batches, studyDocs, quizzes, assignments, leaderboardEntries };
}

async function fetchJsonWithBearer<T>(
  url: string,
  accessToken: string,
  init?: RequestInit
): Promise<{ ok: boolean; status: number; data: T | null }> {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const res = await fetch(url, {
      ...init,
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
        ...(init?.headers || {}),
      },
    });
    if (res.status === 401 || res.status === 403) {
      return { ok: false, status: res.status, data: null };
    }
    if ((res.status === 429 || res.status === 503) && attempt < 2) {
      await new Promise((r) => setTimeout(r, 800 * (attempt + 1)));
      continue;
    }
    if (!res.ok) {
      return { ok: false, status: res.status, data: null };
    }
    const data = (await res.json()) as T;
    return { ok: true, status: res.status, data };
  }
  return { ok: false, status: 429, data: null };
}

async function discoverFallbackSpreadsheet(
  accessToken: string
): Promise<{ spreadsheetId: string; tabTitles: Set<string> } | null> {
  if (cachedFallbackSpreadsheetId && cachedKnownTabTitles.size > 0) {
    return { spreadsheetId: cachedFallbackSpreadsheetId, tabTitles: cachedKnownTabTitles };
  }

  const q = `name='${FALLBACK_SHEET_FILE_NAME}' and mimeType='application/vnd.google-apps.spreadsheet' and trashed=false`;
  const driveRes = await fetchJsonWithBearer<{ files?: Array<{ id: string; name: string }> }>(
    `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(q)}&fields=files(id,name)&pageSize=1`,
    accessToken
  );
  if (!driveRes.ok || !driveRes.data?.files?.length) {
    return null;
  }

  const spreadsheetId = driveRes.data.files[0].id;
  const metaRes = await fetchJsonWithBearer<{
    sheets?: Array<{ properties?: { title?: string } }>;
  }>(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}?fields=sheets.properties.title`,
    accessToken
  );
  const tabTitles = new Set<string>(
    (metaRes.data?.sheets || [])
      .map((s) => s.properties?.title || '')
      .filter(Boolean)
  );
  cachedFallbackSpreadsheetId = spreadsheetId;
  cachedKnownTabTitles = tabTitles;
  return { spreadsheetId, tabTitles };
}

function recordAppendedFingerprints(tabTitle: string, rows: string[][]): void {
  let set = appendedRowFingerprints.get(tabTitle);
  if (!set) {
    set = new Set<string>();
    appendedRowFingerprints.set(tabTitle, set);
  }
  for (const r of rows) {
    if (r[0]) set.add(r.join('\u0001'));
  }
}

export async function syncFastCacheToGoogleSheets(
  accessToken: string,
  payload: SheetFallbackPayload
): Promise<boolean> {
  if (!accessToken) return false;

  const tables = serializeDatasetToSheetTables(payload);
  const tabEntries = Object.entries(FALLBACK_TAB_NAMES) as Array<
    [keyof typeof FALLBACK_TAB_NAMES, string]
  >;

  let discovered = await discoverFallbackSpreadsheet(accessToken);

  if (!discovered) {
    // Create brand-new dedicated fallback spreadsheet owned by the app
    const createRes = await fetchJsonWithBearer<{
      spreadsheetId?: string;
      sheets?: Array<{ properties?: { title?: string } }>;
    }>('https://sheets.googleapis.com/v4/spreadsheets', accessToken, {
      method: 'POST',
      body: JSON.stringify({
        properties: { title: FALLBACK_SHEET_FILE_NAME },
        sheets: tabEntries.map(([, title]) => ({ properties: { title } })),
      }),
    });
    if (!createRes.ok || !createRes.data?.spreadsheetId) {
      return false;
    }
    const newId = createRes.data.spreadsheetId;
    const newTabs = new Set<string>(
      (createRes.data.sheets || [])
        .map((s) => s.properties?.title || '')
        .filter(Boolean)
    );
    cachedFallbackSpreadsheetId = newId;
    cachedKnownTabTitles = newTabs;
    discovered = { spreadsheetId: newId, tabTitles: newTabs };

    // Populate all 6 tabs into the freshly created spreadsheet in one batchUpdate
    const valueRanges = tabEntries
      .filter(([, title]) => newTabs.has(title))
      .map(([key, title]) => {
        const rows = tables[key];
        recordAppendedFingerprints(title, rows.slice(1));
        return {
          range: `${title}!A1`,
          majorDimension: 'ROWS',
          values: rows,
        };
      });

    const batchWriteRes = await fetchJsonWithBearer(
      `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(newId)}/values:batchUpdate`,
      accessToken,
      {
        method: 'POST',
        body: JSON.stringify({
          valueInputOption: 'RAW',
          data: valueRanges,
        }),
      }
    );
    return batchWriteRes.ok;
  }

  // Hydrate missing tab fingerprints in a single batchGet call to save quota
  const uncachedTabs = tabEntries.filter(
    ([, title]) => discovered!.tabTitles.has(title) && !appendedRowFingerprints.has(title)
  );
  if (uncachedTabs.length > 0) {
    const rangesQuery = uncachedTabs
      .map(([, title]) => `ranges=${encodeURIComponent(title)}`)
      .join('&');
    const batchGetRes = await fetchJsonWithBearer<{
      valueRanges?: Array<{ values?: string[][] }>;
    }>(
      `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(discovered.spreadsheetId)}/values:batchGet?${rangesQuery}`,
      accessToken
    );
    uncachedTabs.forEach(([, title], idx) => {
      const seen = new Set<string>();
      const values = batchGetRes.data?.valueRanges?.[idx]?.values || [];
      for (const r of values) {
        if (r[0] && r[0] !== 'uid' && r[0] !== 'id' && r[0] !== 'rowKey') {
          seen.add(r.join('\u0001'));
        }
      }
      appendedRowFingerprints.set(title, seen);
    });
  }

  // Non-destructive append-only sync for delta rows in parallel across tabs
  const appendTasks = tabEntries.map(async ([key, title]) => {
    if (!discovered!.tabTitles.has(title)) return true;
    const allRows = tables[key].slice(1); // skip header
    if (allRows.length === 0) return true;

    const seen = appendedRowFingerprints.get(title) || new Set<string>();
    const deltaRows = allRows.filter((r) => !seen.has(r.join('\u0001')));
    if (deltaRows.length === 0) return true;

    const appendRes = await fetchJsonWithBearer(
      `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(discovered!.spreadsheetId)}/values/${encodeURIComponent(`${title}!A1`)}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`,
      accessToken,
      {
        method: 'POST',
        body: JSON.stringify({
          majorDimension: 'ROWS',
          values: deltaRows,
        }),
      }
    );
    if (appendRes.ok) {
      recordAppendedFingerprints(title, deltaRows);
    }
    return appendRes.ok;
  });

  const appendResults = await Promise.all(appendTasks);
  return appendResults.every(Boolean);
}

export async function readEmergencyFallbackFromGoogleSheets(
  accessToken: string,
  fallbackInstituteId: string,
  fallbackAdminUid: string
): Promise<Omit<SheetFallbackPayload, 'instituteId' | 'instituteAdminUid'> | null> {
  if (!accessToken) return null;
  const discovered = await discoverFallbackSpreadsheet(accessToken);
  if (!discovered) return null;

  const tabEntries = (
    Object.entries(FALLBACK_TAB_NAMES) as Array<[keyof typeof FALLBACK_TAB_NAMES, string]>
  ).filter(([, title]) => discovered.tabTitles.has(title));

  if (tabEntries.length === 0) return null;

  const rangesQuery = tabEntries
    .map(([, title]) => `ranges=${encodeURIComponent(title)}`)
    .join('&');

  const batchRes = await fetchJsonWithBearer<{
    valueRanges?: Array<{ range?: string; values?: string[][] }>;
  }>(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(discovered.spreadsheetId)}/values:batchGet?${rangesQuery}`,
    accessToken
  );
  if (!batchRes.ok || !batchRes.data?.valueRanges) return null;

  const tables: Partial<SheetTabMatrix> = {};
  batchRes.data.valueRanges.forEach((vr, idx) => {
    const key = tabEntries[idx]?.[0];
    if (key && Array.isArray(vr.values)) {
      tables[key] = vr.values;
    }
  });

  return parseSheetTablesToDataset(tables, fallbackInstituteId, fallbackAdminUid);
}

export function mergeParallelWorkspaceData(
  sheetsData: Omit<SheetFallbackPayload, 'instituteId' | 'instituteAdminUid'> | null,
  docsData: Omit<SheetFallbackPayload, 'instituteId' | 'instituteAdminUid'> | null
): Omit<SheetFallbackPayload, 'instituteId' | 'instituteAdminUid'> | null {
  if (!sheetsData && !docsData) return null;
  if (!sheetsData) return docsData;
  if (!docsData) return sheetsData;

  const mergeByKey = <T>(primary: T[], secondary: T[], keyFn: (item: T) => string): T[] => {
    const map = new Map<string, T>();
    for (const item of secondary) map.set(keyFn(item), item);
    for (const item of primary) map.set(keyFn(item), item);
    return Array.from(map.values());
  };

  return {
    users: mergeByKey(docsData.users, sheetsData.users, (u) => u.uid),
    batches: mergeByKey(sheetsData.batches, docsData.batches, (b) => b.id),
    // Google Docs preserves unabridged study notes/excerpts without cell truncation
    studyDocs: mergeByKey(docsData.studyDocs, sheetsData.studyDocs, (d) => d.id),
    quizzes: mergeByKey(docsData.quizzes, sheetsData.quizzes, (q) => q.id),
    assignments: mergeByKey(sheetsData.assignments, docsData.assignments, (a) => a.id),
    leaderboardEntries: mergeByKey(
      sheetsData.leaderboardEntries,
      docsData.leaderboardEntries,
      (l) => l.uid
    ),
  };
}

export async function syncWorkspaceInParallel(
  accessToken: string,
  payload: SheetFallbackPayload
): Promise<{ sheetsOk: boolean; docsOk: boolean; docsSkipped?: boolean }> {
  if (!accessToken) {
    return { sheetsOk: false, docsOk: false };
  }
  const [sheetsOutcome, docsOutcome] = await Promise.allSettled([
    syncFastCacheToGoogleSheets(accessToken, payload),
    syncStudyMirrorToGoogleDocs(accessToken, payload),
  ]);
  const sheetsOk = sheetsOutcome.status === 'fulfilled' && Boolean(sheetsOutcome.value);
  const docsOk = docsOutcome.status === 'fulfilled' && Boolean(docsOutcome.value.ok);
  const docsSkipped = docsOutcome.status === 'fulfilled' ? docsOutcome.value.skipped : undefined;
  return { sheetsOk, docsOk, docsSkipped };
}

export async function readWorkspaceInParallel(
  accessToken: string,
  fallbackInstituteId: string,
  fallbackAdminUid: string
): Promise<{
  data: Omit<SheetFallbackPayload, 'instituteId' | 'instituteAdminUid'> | null;
  fromSheets: boolean;
  fromDocs: boolean;
}> {
  if (!accessToken) {
    return { data: null, fromSheets: false, fromDocs: false };
  }
  const [sheetsOutcome, docsOutcome] = await Promise.allSettled([
    readEmergencyFallbackFromGoogleSheets(accessToken, fallbackInstituteId, fallbackAdminUid),
    readEmergencyMirrorFromGoogleDocs(accessToken, fallbackInstituteId, fallbackAdminUid),
  ]);
  const sheetsData = sheetsOutcome.status === 'fulfilled' ? sheetsOutcome.value : null;
  const docsData = docsOutcome.status === 'fulfilled' ? docsOutcome.value : null;
  return {
    data: mergeParallelWorkspaceData(sheetsData, docsData),
    fromSheets: Boolean(sheetsData),
    fromDocs: Boolean(docsData),
  };
}
