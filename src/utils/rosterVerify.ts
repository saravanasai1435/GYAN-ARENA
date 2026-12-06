import { UserProfile } from '../types';
import { CsvStudentRow } from './csvAndExport';
import { normalizeStudentIdInput } from './idGenerator';

export interface CanonicalRosterEntry {
  studentId: string;
  fullName: string;
  rollNo: string;
  batchName: string;
  defaultPassword?: string;
}

export interface MisplacedStudentItem {
  current: UserProfile;
  expected: CanonicalRosterEntry;
  reasons: string[];
}

export interface ExtraStudentItem {
  current: UserProfile;
  reason: string;
}

export interface RosterReconciliationPlan {
  totalCanonical: number;
  totalCurrent: number;
  matchedCount: number;
  missing: CanonicalRosterEntry[];
  misplaced: MisplacedStudentItem[];
  extras: ExtraStudentItem[];
  isExactMatch: boolean;
}

function cleanSpaceUpper(val?: string): string {
  return (val || '').trim().replace(/\s+/g, ' ').toUpperCase();
}

export function rollMatchesCanonical(actualRoll: string | undefined, expectedRoll: string): boolean {
  const normActual = cleanSpaceUpper(actualRoll);
  const normExpected = cleanSpaceUpper(expectedRoll);
  if (!normExpected) return true;
  if (!normActual) return false;
  if (normExpected.includes('(ADM')) {
    return normActual === normExpected;
  }
  return normActual.split(' ')[0] === normExpected.split(' ')[0];
}

export function csvRowsToCanonicalRoster(rows: CsvStudentRow[]): CanonicalRosterEntry[] {
  return rows
    .filter((r) => Boolean(r.fullName?.trim()) && Boolean(r.studentId?.trim()))
    .map((r) => ({
      studentId: normalizeStudentIdInput(r.studentId || ''),
      fullName: r.fullName.trim().replace(/\s+/g, ' '),
      rollNo: (r.rollNo || '').trim().replace(/\s+/g, ' '),
      batchName: (r.batchName || 'I B.Pharm (2026-27)').trim(),
      defaultPassword: r.defaultPassword || 'WELCOME123',
    }));
}

/**
 * Parses extracted text from either:
 * 1) Official Admission PDF ("1 2377 Y26BPH140001 ALLADA CHANDRA KRANTHI NAIDU")
 * 2) Student ID Directory PDF ("1 ALLADA CHANDRA KRANTHI NAIDU KVSR-2026-0001")
 */
export function parseRosterFromPdfText(
  pdfText: string,
  fallbackBatchName = 'I B.Pharm (2026-27)'
): CanonicalRosterEntry[] {
  const byId = new Map<string, CanonicalRosterEntry>();

  // Pattern 1: Admission PDF format -> S.No Adm.No RollNo Name
  const admRegex =
    /\b(\d{1,3})\s+(\d{4})\s+(Y26BPH14(\d{4}))\s+([A-Z][A-Z\s.]+?)(?=\s+(?:\d{1,3}\s+\d{4}\s+Y26BPH14|Page\s+\d|Total students)|\s*$)/g;
  for (const m of pdfText.matchAll(admRegex)) {
    const admNo = m[2];
    const rollCode = m[3];
    const seq = m[4];
    const name = m[5].replace(/\s+/g, ' ').trim();
    const studentId = `KVSR-2026-${seq}`;
    byId.set(studentId, {
      studentId,
      fullName: name,
      rollNo: `${rollCode} (Adm ${admNo})`,
      batchName: fallbackBatchName,
      defaultPassword: 'WELCOME123',
    });
  }

  if (byId.size > 0) {
    return Array.from(byId.values());
  }

  // Pattern 2: Student ID Directory PDF format -> S.No Name KVSR-2026-XXXX
  const idRegex = /\b(\d{1,3})\s+([A-Z][A-Z\s.]+?)\s+(KVSR-2026-(\d{4}))\b/g;
  for (const m of pdfText.matchAll(idRegex)) {
    const name = m[2].replace(/\s+/g, ' ').trim();
    const studentId = m[3].toUpperCase();
    const seq = m[4];
    byId.set(studentId, {
      studentId,
      fullName: name,
      rollNo: `Y26BPH14${seq}`,
      batchName: fallbackBatchName,
      defaultPassword: 'WELCOME123',
    });
  }

  return Array.from(byId.values());
}

export function planRosterReconciliation(
  currentStudents: UserProfile[],
  canonicalRoster: CanonicalRosterEntry[]
): RosterReconciliationPlan {
  const students = currentStudents.filter((u) => u.role === 'student');
  const canonicalById = new Map<string, CanonicalRosterEntry>();
  for (const entry of canonicalRoster) {
    canonicalById.set(normalizeStudentIdInput(entry.studentId), entry);
  }

  const groupedById = new Map<string, UserProfile[]>();
  const extras: ExtraStudentItem[] = [];

  for (const stu of students) {
    const normId = normalizeStudentIdInput(stu.studentId || '');
    if (!normId || !canonicalById.has(normId)) {
      extras.push({
        current: stu,
        reason: normId
          ? `Student ID ${normId} is not in the verified PDF roster`
          : 'Missing Student ID (not in verified PDF roster)',
      });
      continue;
    }
    const list = groupedById.get(normId) || [];
    list.push(stu);
    groupedById.set(normId, list);
  }

  const missing: CanonicalRosterEntry[] = [];
  const misplaced: MisplacedStudentItem[] = [];
  let matchedCount = 0;

  for (const entry of canonicalRoster) {
    const normId = normalizeStudentIdInput(entry.studentId);
    const candidates = groupedById.get(normId) || [];

    if (candidates.length === 0) {
      missing.push(entry);
      continue;
    }

    const sorted = [...candidates].sort((a, b) => {
      const aNameMatch = cleanSpaceUpper(a.fullName) === cleanSpaceUpper(entry.fullName) ? 1 : 0;
      const bNameMatch = cleanSpaceUpper(b.fullName) === cleanSpaceUpper(entry.fullName) ? 1 : 0;
      if (aNameMatch !== bNameMatch) return bNameMatch - aNameMatch;
      const aRollMatch = rollMatchesCanonical(a.rollNo, entry.rollNo) ? 1 : 0;
      const bRollMatch = rollMatchesCanonical(b.rollNo, entry.rollNo) ? 1 : 0;
      if (aRollMatch !== bRollMatch) return bRollMatch - aRollMatch;
      if (Boolean(a.onboardingComplete) !== Boolean(b.onboardingComplete)) {
        return a.onboardingComplete ? -1 : 1;
      }
      return (a.createdAt || '').localeCompare(b.createdAt || '');
    });

    const primary = sorted[0];
    for (const dup of sorted.slice(1)) {
      extras.push({
        current: dup,
        reason: `Duplicate account for ${normId} (${dup.fullName})`,
      });
    }

    const reasons: string[] = [];
    if (cleanSpaceUpper(primary.fullName) !== cleanSpaceUpper(entry.fullName)) {
      reasons.push(`Name "${primary.fullName}" -> "${entry.fullName}"`);
    }
    if (!rollMatchesCanonical(primary.rollNo, entry.rollNo)) {
      reasons.push(`Roll No "${primary.rollNo || '—'}" -> "${entry.rollNo}"`);
    }

    if (reasons.length > 0) {
      misplaced.push({
        current: primary,
        expected: entry,
        reasons,
      });
    } else {
      matchedCount += 1;
    }
  }

  return {
    totalCanonical: canonicalRoster.length,
    totalCurrent: students.length,
    matchedCount,
    missing,
    misplaced,
    extras,
    isExactMatch: missing.length === 0 && misplaced.length === 0 && extras.length === 0,
  };
}
