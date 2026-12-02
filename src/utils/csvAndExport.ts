export interface CsvStudentRow {
  fullName: string;
  studentId?: string;
  defaultPassword?: string;
  rollNo: string;
  batchName: string;
  onboardingComplete?: boolean;
  phone?: string;
  email?: string;
}

function splitCsvLine(line: string): string[] {
  const cols: string[] = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      cols.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  cols.push(current.trim());
  return cols;
}

export function parseStudentsCsv(csvText: string): CsvStudentRow[] {
  const lines = csvText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length === 0) return [];

  const headerCols = splitCsvLine(lines[0]).map((c) => c.toLowerCase());
  const hasHeader = headerCols.some(
    (c) => c.includes('name') || c.includes('roll') || c.includes('batch') || c.includes('student id')
  );
  const dataLines = hasHeader ? lines.slice(1) : lines;

  // Map column indices when header is present (supports both Credentials CSV and Roster CSV)
  const findCol = (preds: string[]) =>
    hasHeader ? headerCols.findIndex((h) => preds.some((p) => h.includes(p))) : -1;

  const nameIdx = findCol(['full name', 'student name', 'name']);
  const studentIdIdx = findCol(['student id', 'studentid']);
  const passwordIdx = findCol(['default password', 'password']);
  const rollIdx = findCol(['roll']);
  const batchIdx = findCol(['batch']);
  const statusIdx = findCol(['onboarding', 'status']);
  const phoneIdx = findCol(['phone', 'mobile']);
  const emailIdx = findCol(['email']);

  const isCredentialFormat = studentIdIdx >= 0 || passwordIdx >= 0;

  const rows: CsvStudentRow[] = [];
  for (const line of dataLines) {
    const cols = splitCsvLine(line);
    const fullName = (nameIdx >= 0 ? cols[nameIdx] : cols[0]) || '';
    if (!fullName) continue;

    if (isCredentialFormat) {
      const rawId = studentIdIdx >= 0 ? cols[studentIdIdx] : '';
      const rawPw = passwordIdx >= 0 ? cols[passwordIdx] : '';
      const rawRoll = rollIdx >= 0 ? cols[rollIdx] : '';
      const rawBatch = batchIdx >= 0 ? cols[batchIdx] : '';
      const rawStatus = statusIdx >= 0 ? cols[statusIdx].toLowerCase() : '';
      const onboardingComplete = rawStatus
        ? rawStatus.includes('active') || rawStatus === 'true' || rawStatus === 'completed'
        : undefined;
      const validPw =
        rawPw && !rawPw.toLowerCase().includes('changed by student') ? rawPw : undefined;

      rows.push({
        fullName,
        studentId: rawId ? rawId.toUpperCase() : undefined,
        defaultPassword: validPw,
        rollNo: rawRoll || '',
        batchName: rawBatch || '',
        onboardingComplete,
        phone: phoneIdx >= 0 ? cols[phoneIdx] || undefined : undefined,
        email: emailIdx >= 0 ? cols[emailIdx] || undefined : undefined,
      });
    } else {
      rows.push({
        fullName,
        rollNo: (rollIdx >= 0 ? cols[rollIdx] : cols[1]) || '',
        batchName: (batchIdx >= 0 ? cols[batchIdx] : cols[2]) || '',
        phone: (phoneIdx >= 0 ? cols[phoneIdx] : cols[3]) || undefined,
        email: (emailIdx >= 0 ? cols[emailIdx] : cols[4]) || undefined,
      });
    }
  }
  return rows;
}

export function exportRowsToCsv(headers: string[], rows: Array<Array<string | number>>): string {
  const escapeCell = (val: string | number) => {
    const str = String(val ?? '');
    if (str.includes(',') || str.includes('"') || str.includes('\n')) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };
  return [headers.map(escapeCell).join(','), ...rows.map((r) => r.map(escapeCell).join(','))].join('\n');
}

export function downloadCsvFile(filename: string, csvContent: string): void {
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
