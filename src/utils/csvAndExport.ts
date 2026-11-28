export interface CsvStudentRow {
  fullName: string;
  rollNo: string;
  batchName: string;
  phone?: string;
  email?: string;
}

export function parseStudentsCsv(csvText: string): CsvStudentRow[] {
  const lines = csvText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length === 0) return [];

  const firstLower = lines[0].toLowerCase();
  const hasHeader = firstLower.includes('name') || firstLower.includes('roll') || firstLower.includes('batch');
  const dataLines = hasHeader ? lines.slice(1) : lines;

  const rows: CsvStudentRow[] = [];
  for (const line of dataLines) {
    const cols = line.split(',').map((c) => c.trim().replace(/^"|"$/g, ''));
    if (!cols[0]) continue;
    rows.push({
      fullName: cols[0],
      rollNo: cols[1] || '',
      batchName: cols[2] || '',
      phone: cols[3] || undefined,
      email: cols[4] || undefined,
    });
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
