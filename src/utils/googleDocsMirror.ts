import type { SheetFallbackPayload } from './googleSheetsFallback';
import type {
  Assignment,
  Batch,
  LeaderboardEntry,
  Quiz,
  StudyDoc,
  UserProfile,
} from '../types';

export const FALLBACK_DOC_FILE_NAME = 'KVSR_HAPpy_LEARN_Docs_Mirror';
export const DOC_SYNC_START_MARKER = '<<<KVSR_DOC_MIRROR_V1>>>';
export const DOC_SYNC_END_MARKER = '<<<END_KVSR_DOC_MIRROR_V1>>>';

let cachedMirrorDocId: string | null = null;
let lastSyncedDocFingerprint: string | null = null;

export function clearGoogleDocsMirrorCache(): void {
  cachedMirrorDocId = null;
  lastSyncedDocFingerprint = null;
}

function computeSimpleHash(input: string): string {
  let h1 = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    h1 ^= input.charCodeAt(i);
    h1 = Math.imul(h1, 0x01000193);
  }
  return `${input.length}:${(h1 >>> 0).toString(16)}`;
}

function sanitizeMirrorUser(u: UserProfile): UserProfile {
  return {
    uid: u.uid,
    instituteId: u.instituteId,
    instituteAdminUid: u.instituteAdminUid,
    role: u.role,
    fullName: u.fullName,
    displayName: u.displayName,
    studentId: u.studentId,
    rollNo: u.rollNo,
    batchIds: u.batchIds || [],
    teacherIds: u.teacherIds || [],
    onboardingComplete: Boolean(u.onboardingComplete),
    disabled: Boolean(u.disabled),
    xp: Number(u.xp) || 0,
    streak: Number(u.streak) || 0,
    battleWins: Number(u.battleWins) || 0,
    avatarColor: u.avatarColor || '#1E40AF',
    badges: u.badges || [],
    preferredLanguage: u.preferredLanguage || 'en',
    createdAt: u.createdAt || '',
  };
}

export interface ParsedGoogleDocMirror {
  users: UserProfile[];
  batches: Batch[];
  studyDocs: StudyDoc[];
  quizzes: Quiz[];
  assignments: Assignment[];
  leaderboardEntries: LeaderboardEntry[];
  updatedAt?: string;
}

export function buildGoogleDocMirrorText(payload: SheetFallbackPayload): string {
  const safeUsers = payload.users.map(sanitizeMirrorUser);
  const students = safeUsers
    .filter((u) => u.role === 'student')
    .sort((a, b) =>
      (a.studentId || '').localeCompare(b.studentId || '', undefined, { numeric: true })
    );

  const lines: string[] = [
    'K.V.S.R. Siddhartha College of Pharmaceutical Sciences — KVSR HAPpy LEARN Parallel Docs Mirror',
    `Institute ID: ${payload.instituteId}`,
    `Students: ${students.length} | Study Docs: ${payload.studyDocs.length} | Quizzes: ${payload.quizzes.length} | Assignments: ${payload.assignments.length}`,
    '',
    '=== STUDENT ID DIRECTORY ===',
  ];

  students.forEach((s, idx) => {
    lines.push(
      `${idx + 1}. ${s.studentId || '—'} | ${s.fullName} | ${s.rollNo || '—'} | ${s.onboardingComplete ? 'Active' : 'Pending First Login'}`
    );
  });

  if (payload.studyDocs.length > 0) {
    lines.push('', '=== STUDY MATERIAL INDEX ===');
    for (const d of payload.studyDocs) {
      lines.push(`- ${d.title} (${d.subject} · ${d.topics.length} topics)`);
    }
  }

  const snapshot: ParsedGoogleDocMirror = {
    users: safeUsers,
    batches: payload.batches,
    studyDocs: payload.studyDocs,
    quizzes: payload.quizzes,
    assignments: payload.assignments,
    leaderboardEntries: payload.leaderboardEntries,
    updatedAt: new Date().toISOString(),
  };

  lines.push('', DOC_SYNC_START_MARKER, JSON.stringify(snapshot), DOC_SYNC_END_MARKER, '');
  return lines.join('\n');
}

export function extractPlainTextFromGoogleDocJson(docJson: {
  body?: {
    content?: Array<{
      paragraph?: {
        elements?: Array<{ textRun?: { content?: string } }>;
      };
    }>;
  };
}): string {
  const chunks: string[] = [];
  for (const block of docJson?.body?.content || []) {
    for (const el of block.paragraph?.elements || []) {
      if (el.textRun?.content) {
        chunks.push(el.textRun.content);
      }
    }
  }
  return chunks.join('');
}

export function getGoogleDocBodyEndIndex(docJson: {
  body?: {
    content?: Array<{ endIndex?: number }>;
  };
}): number {
  const content = docJson?.body?.content || [];
  let maxEnd = 1;
  for (const item of content) {
    if (typeof item.endIndex === 'number' && item.endIndex > maxEnd) {
      maxEnd = item.endIndex;
    }
  }
  return maxEnd;
}

export function parseGoogleDocMirrorText(
  rawText: string,
  fallbackInstituteId: string,
  fallbackAdminUid: string
): ParsedGoogleDocMirror | null {
  const startIdx = rawText.indexOf(DOC_SYNC_START_MARKER);
  const endIdx = rawText.indexOf(DOC_SYNC_END_MARKER);
  if (startIdx === -1 || endIdx === -1 || endIdx <= startIdx) {
    return null;
  }
  const jsonSlice = rawText
    .slice(startIdx + DOC_SYNC_START_MARKER.length, endIdx)
    .trim();
  if (!jsonSlice) return null;

  try {
    const parsed = JSON.parse(jsonSlice) as Partial<ParsedGoogleDocMirror>;
    const users = Array.isArray(parsed.users)
      ? parsed.users.map((u) => ({
          ...u,
          instituteId: u.instituteId || fallbackInstituteId,
          instituteAdminUid: u.instituteAdminUid || fallbackAdminUid,
        }))
      : [];
    return {
      users,
      batches: Array.isArray(parsed.batches) ? parsed.batches : [],
      studyDocs: Array.isArray(parsed.studyDocs) ? parsed.studyDocs : [],
      quizzes: Array.isArray(parsed.quizzes) ? parsed.quizzes : [],
      assignments: Array.isArray(parsed.assignments) ? parsed.assignments : [],
      leaderboardEntries: Array.isArray(parsed.leaderboardEntries)
        ? parsed.leaderboardEntries
        : [],
      updatedAt: parsed.updatedAt,
    };
  } catch {
    return null;
  }
}

async function fetchDocsJsonWithRetry<T>(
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

async function discoverMirrorDocument(accessToken: string): Promise<string | null> {
  if (cachedMirrorDocId) return cachedMirrorDocId;
  const q = `name='${FALLBACK_DOC_FILE_NAME}' and mimeType='application/vnd.google-apps.document' and trashed=false`;
  const driveRes = await fetchDocsJsonWithRetry<{ files?: Array<{ id: string; name: string }> }>(
    `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(q)}&fields=files(id,name)&pageSize=1`,
    accessToken
  );
  if (!driveRes.ok || !driveRes.data?.files?.length) {
    return null;
  }
  cachedMirrorDocId = driveRes.data.files[0].id;
  return cachedMirrorDocId;
}

export async function syncStudyMirrorToGoogleDocs(
  accessToken: string,
  payload: SheetFallbackPayload
): Promise<{ ok: boolean; skipped?: boolean; documentId?: string }> {
  if (!accessToken) return { ok: false };

  // Exclude updatedAt timestamp when hashing so unchanged state skips redundant API calls cleanly
  const stableKey = computeSimpleHash(
    JSON.stringify({
      instituteId: payload.instituteId,
      users: payload.users.map((u) => [u.uid, u.studentId, u.fullName, u.rollNo, u.onboardingComplete, u.disabled, u.xp]),
      batches: payload.batches.map((b) => [b.id, b.studentIds?.length, b.name]),
      studyDocs: payload.studyDocs.map((d) => [d.id, d.title, d.topics.length]),
      quizzes: payload.quizzes.map((q) => [q.id, q.questions.length]),
      assignments: payload.assignments.map((a) => [a.id, a.targetStudentIds?.length]),
      leaderboardEntries: payload.leaderboardEntries.map((l) => [l.uid, l.totalXp]),
    })
  );

  if (cachedMirrorDocId && lastSyncedDocFingerprint === stableKey) {
    return { ok: true, skipped: true, documentId: cachedMirrorDocId };
  }

  const bodyText = buildGoogleDocMirrorText(payload);
  let documentId = await discoverMirrorDocument(accessToken);

  if (!documentId) {
    const createRes = await fetchDocsJsonWithRetry<{ documentId?: string }>(
      'https://docs.googleapis.com/v1/documents',
      accessToken,
      {
        method: 'POST',
        body: JSON.stringify({ title: FALLBACK_DOC_FILE_NAME }),
      }
    );
    if (!createRes.ok || !createRes.data?.documentId) {
      return { ok: false };
    }
    documentId = createRes.data.documentId;
    cachedMirrorDocId = documentId;
  }

  const docRes = await fetchDocsJsonWithRetry<{
    body?: { content?: Array<{ endIndex?: number }> };
  }>(
    `https://docs.googleapis.com/v1/documents/${encodeURIComponent(documentId)}?fields=body.content.endIndex`,
    accessToken
  );

  const endIndex = docRes.ok && docRes.data ? getGoogleDocBodyEndIndex(docRes.data) : 1;
  const requests: Array<Record<string, unknown>> = [];
  if (endIndex > 2) {
    requests.push({
      deleteContentRange: {
        range: { startIndex: 1, endIndex: endIndex - 1 },
      },
    });
  }
  requests.push({
    insertText: {
      location: { index: 1 },
      text: bodyText,
    },
  });

  const updateRes = await fetchDocsJsonWithRetry(
    `https://docs.googleapis.com/v1/documents/${encodeURIComponent(documentId)}:batchUpdate`,
    accessToken,
    {
      method: 'POST',
      body: JSON.stringify({ requests }),
    }
  );
  if (!updateRes.ok) {
    return { ok: false, documentId };
  }

  lastSyncedDocFingerprint = stableKey;
  return { ok: true, skipped: false, documentId };
}

export async function readEmergencyMirrorFromGoogleDocs(
  accessToken: string,
  fallbackInstituteId: string,
  fallbackAdminUid: string
): Promise<ParsedGoogleDocMirror | null> {
  if (!accessToken) return null;
  const documentId = await discoverMirrorDocument(accessToken);
  if (!documentId) return null;

  const docRes = await fetchDocsJsonWithRetry<{
    body?: {
      content?: Array<{
        paragraph?: {
          elements?: Array<{ textRun?: { content?: string } }>;
        };
      }>;
    };
  }>(
    `https://docs.googleapis.com/v1/documents/${encodeURIComponent(documentId)}`,
    accessToken
  );

  if (!docRes.ok || !docRes.data) return null;
  const rawText = extractPlainTextFromGoogleDocJson(docRes.data);
  return parseGoogleDocMirrorText(rawText, fallbackInstituteId, fallbackAdminUid);
}
