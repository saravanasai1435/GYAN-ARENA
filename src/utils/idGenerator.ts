const SAFE_CHARSET = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
export const DEFAULT_STUDENT_PASSWORD = 'WELCOME123';

const PROFANITY_LIST = [
  'fuck', 'shit', 'bitch', 'asshole', 'bastard', 'damn', 'cunt', 'dick', 'slut', 'whore',
];

export function generateStudentId(instCode: string, year: number, sequenceNumber: number): string {
  const cleanCode = instCode.trim().toUpperCase().replace(/[^A-Z0-9]/g, '') || 'INST';
  const paddedSeq = String(Math.max(1, sequenceNumber)).padStart(4, '0');
  return `${cleanCode}-${year}-${paddedSeq}`;
}

export function generateSafePassword(length = 10): string {
  let result = '';
  const cryptoObj = typeof globalThis !== 'undefined' ? globalThis.crypto : undefined;
  for (let i = 0; i < length; i++) {
    if (cryptoObj && typeof cryptoObj.getRandomValues === 'function') {
      const arr = new Uint32Array(1);
      cryptoObj.getRandomValues(arr);
      result += SAFE_CHARSET[arr[0] % SAFE_CHARSET.length];
    } else {
      result += SAFE_CHARSET[Math.floor(Math.random() * SAFE_CHARSET.length)];
    }
  }
  return result;
}

export function normalizeStudentIdInput(rawInput: string): string {
  const trimmed = rawInput.trim().toUpperCase();
  if (!trimmed) return '';

  // Map official Roll No format (Y26BPH140001..Y26BPH140105) directly to KVSR-2026-0001..0105
  const rollMatch = trimmed.match(/^Y26BPH14(\d{4})$/);
  if (rollMatch) {
    return `KVSR-2026-${rollMatch[1]}`;
  }

  // Collapse spaces/underscores/unicode dashes into standard hyphens
  const hyphenated = trimmed
    .replace(/[\s_\u2010-\u2015]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');

  // Normalize INST-YYYY-N (e.g. KVSR-2026-1, BPH01-2026-0042) or compact KVSR20260001 -> KVSR-2026-0001
  const hyphenMatch = hyphenated.match(/^([A-Z0-9]+)-(\d{4})-(\d{1,4})$/);
  if (hyphenMatch) {
    const [, inst, year, seq] = hyphenMatch;
    return `${inst}-${year}-${seq.padStart(4, '0')}`;
  }
  const compactMatch = hyphenated.match(/^([A-Z]+)(\d{4})(\d{1,4})$/);
  if (compactMatch) {
    const [, inst, year, seq] = compactMatch;
    return `${inst}-${year}-${seq.padStart(4, '0')}`;
  }

  return hyphenated;
}

export function studentIdToSyntheticEmail(studentId: string): string {
  const canonical = normalizeStudentIdInput(studentId);
  const normalized = canonical.toLowerCase().replace(/[^a-z0-9\-]/g, '');
  return `${normalized}@students.quizforge.local`;
}

export function getLegacyKvsrDefaultPasswords(studentId: string): string[] {
  const clean = studentId.trim().toUpperCase();
  const m = clean.match(/^KVSR-2026-(\d{4})$/);
  if (!m) return [DEFAULT_STUDENT_PASSWORD];
  const seq = Number(m[1]);
  if (seq === 1) {
    return [DEFAULT_STUDENT_PASSWORD, 'GyanDemo26'];
  }
  if (seq >= 2 && seq <= 105) {
    const admNum = 2377 + (seq - 1);
    return [DEFAULT_STUDENT_PASSWORD, `Kvsr${admNum}P`];
  }
  return [DEFAULT_STUDENT_PASSWORD];
}

export function computeMissingSequenceIds(
  users: Array<{ role?: string; studentId?: string }>,
  instCode = 'KVSR',
  year = 2026,
  expectedCount = 105
): string[] {
  const activeIds = new Set<string>();
  for (const u of users) {
    if (u.role && u.role !== 'student') continue;
    const norm = normalizeStudentIdInput(u.studentId || '');
    if (norm) activeIds.add(norm);
  }
  const missing: string[] = [];
  for (let seq = 1; seq <= expectedCount; seq += 1) {
    const id = generateStudentId(instCode, year, seq);
    if (!activeIds.has(id)) {
      missing.push(id);
    }
  }
  return missing;
}

export function findNextUnusedStudentSeq(
  users: Array<{ role?: string; studentId?: string }>,
  instCode: string,
  year: number,
  startSeq: number
): number {
  const usedIds = new Set<string>();
  for (const u of users) {
    if (u.role && u.role !== 'student') continue;
    const norm = normalizeStudentIdInput(u.studentId || '');
    if (norm) usedIds.add(norm);
  }
  let seq = Math.max(1, startSeq);
  while (usedIds.has(generateStudentId(instCode, year, seq))) {
    seq += 1;
  }
  return seq;
}

export function resolveRequestedStudentId(params: {
  instCode: string;
  year: number;
  requestedStudentId?: string;
  rollNo?: string;
  existingStudents: Array<{ role?: string; studentId?: string; fullName?: string }>;
  defaultNextSeq: number;
}): {
  studentId: string;
  seq: number;
  isExplicitId: boolean;
  conflictError?: string;
} {
  const { instCode, year, requestedStudentId, rollNo, existingStudents, defaultNextSeq } = params;
  const byId = new Map<string, { fullName?: string }>();
  for (const u of existingStudents) {
    if (u.role && u.role !== 'student') continue;
    const norm = normalizeStudentIdInput(u.studentId || '');
    if (norm) byId.set(norm, u);
  }

  const trimmedExplicit = normalizeStudentIdInput(requestedStudentId || '');
  if (trimmedExplicit) {
    const existing = byId.get(trimmedExplicit);
    if (existing) {
      return {
        studentId: trimmedExplicit,
        seq: defaultNextSeq,
        isExplicitId: true,
        conflictError: `Student ID ${trimmedExplicit} already exists in your roster (${existing.fullName || 'Existing student'}). Leave Student ID blank to assign a new ID automatically.`,
      };
    }
    const seqMatch = /-(\d+)$/.exec(trimmedExplicit);
    return {
      studentId: trimmedExplicit,
      seq: seqMatch ? Number(seqMatch[1]) || defaultNextSeq : defaultNextSeq,
      isExplicitId: true,
    };
  }

  // If admin enters an official KVSR roll number (Y26BPH14XXXX) whose canonical ID is missing, restore that ID
  const rollNorm = normalizeStudentIdInput(rollNo || '');
  if (/^KVSR-2026-\d{4}$/.test(rollNorm) && !byId.has(rollNorm)) {
    const seqMatch = /-(\d+)$/.exec(rollNorm);
    return {
      studentId: rollNorm,
      seq: seqMatch ? Number(seqMatch[1]) || defaultNextSeq : defaultNextSeq,
      isExplicitId: true,
    };
  }

  const seq = findNextUnusedStudentSeq(existingStudents, instCode, year, defaultNextSeq);
  return {
    studentId: generateStudentId(instCode, year, seq),
    seq,
    isExplicitId: false,
  };
}

export function generateShareCode(length = 6): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  for (let i = 0; i < length; i++) {
    out += chars[Math.floor(Math.random() * chars.length)];
  }
  return out;
}

export function validateDisplayName(name: string): { valid: boolean; reason?: string } {
  const trimmed = name.trim();
  if (trimmed.length < 2) {
    return { valid: false, reason: 'Display name must be at least 2 characters.' };
  }
  if (trimmed.length > 30) {
    return { valid: false, reason: 'Display name cannot exceed 30 characters.' };
  }
  const lower = trimmed.toLowerCase();
  for (const word of PROFANITY_LIST) {
    if (lower.includes(word)) {
      return { valid: false, reason: 'Please choose an appropriate display name.' };
    }
  }
  return { valid: true };
}

export function getPasswordStrength(
  password: string,
  defaultPassword?: string
): { score: number; label: 'Weak' | 'Fair' | 'Good' | 'Strong'; valid: boolean; errors: string[] } {
  const errors: string[] = [];
  if (password.length < 8) {
    errors.push('Must be at least 8 characters');
  }
  if (defaultPassword && password === defaultPassword) {
    errors.push('New password must differ from the default password');
  }
  let score = 0;
  if (password.length >= 8) score += 1;
  if (/[A-Z]/.test(password) && /[a-z]/.test(password)) score += 1;
  if (/[0-9]/.test(password)) score += 1;
  if (/[^A-Za-z0-9]/.test(password) || password.length >= 12) score += 1;

  const labels: Array<'Weak' | 'Fair' | 'Good' | 'Strong'> = ['Weak', 'Weak', 'Fair', 'Good', 'Strong'];
  return {
    score,
    label: labels[Math.min(4, score)],
    valid: errors.length === 0,
    errors,
  };
}

export function canChangeDisplayName(lastChangedIso?: string, nowMs = Date.now()): { allowed: boolean; daysLeft: number } {
  if (!lastChangedIso) return { allowed: true, daysLeft: 0 };
  const lastMs = Date.parse(lastChangedIso);
  if (Number.isNaN(lastMs)) return { allowed: true, daysLeft: 0 };
  const sevenDaysMs = 7 * 24 * 60 * 60 * 1000;
  const elapsed = nowMs - lastMs;
  if (elapsed >= sevenDaysMs) return { allowed: true, daysLeft: 0 };
  const daysLeft = Math.ceil((sevenDaysMs - elapsed) / (24 * 60 * 60 * 1000));
  return { allowed: false, daysLeft };
}
