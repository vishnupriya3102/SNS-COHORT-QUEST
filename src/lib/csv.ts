import type { MascaType } from '../types';
import { MASCA_TYPES } from '../types';

export function escapeCsvCell(value: unknown): string {
  const str = String(value ?? '');
  const neutralized = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  if (/[",\n\r]/.test(neutralized)) {
    return `"${neutralized.replace(/"/g, '""')}"`;
  }
  return neutralized;
}

export function downloadCsv(filename: string, headers: string[], rows: unknown[][]): void {
  const csvLines = [
    headers.map(escapeCsvCell).join(','),
    ...rows.map((row) => row.map(escapeCsvCell).join(',')),
  ];
  const blob = new Blob([csvLines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', filename);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export interface ParsedStudentCsvRow {
  registerNumber: string;
  studentName: string;
  mascaType: MascaType;
  email: string;
}

function splitCsvLine(line: string): string[] {
  const cells: string[] = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"' && inQuotes && line[i + 1] === '"') {
      current += '"';
      i++;
    } else if (ch === '"') {
      inQuotes = !inQuotes;
    } else if (ch === ',' && !inQuotes) {
      cells.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  cells.push(current.trim());
  return cells;
}

export function parseStudentCsv(rawCsv: string): { rows: ParsedStudentCsvRow[]; errors: string[] } {
  const lines = rawCsv
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  if (lines.length === 0) {
    return { rows: [], errors: ['CSV file is empty.'] };
  }

  const firstCells = splitCsvLine(lines[0]).map((c) => c.toLowerCase());
  const hasHeader =
    firstCells.some((c) => c.includes('reg') || c.includes('name') || c.includes('masca') || c.includes('email') || c.includes('batch'));
  const emailColumn = hasHeader ? firstCells.findIndex((cell) => cell.includes('email')) : -1;

  const startIndex = hasHeader ? 1 : 0;
  const rows: ParsedStudentCsvRow[] = [];
  const errors: string[] = [];

  for (let i = startIndex; i < lines.length; i++) {
    const cols = splitCsvLine(lines[i]);
    if (cols.length < 3) {
      errors.push(`Line ${i + 1}: Expected at least Register Number, Student Name, MASCA.`);
      continue;
    }
    const registerNumber = cols[0].trim();
    const studentName = cols[1].trim();
    const rawMasca = cols[2].trim();
    const email = (emailColumn >= 0 ? cols[emailColumn] : cols.slice(3).find((cell) => cell.includes('@')) || '').trim();

    if (!registerNumber || !studentName) {
      errors.push(`Line ${i + 1}: Register Number and Student Name are required.`);
      continue;
    }

    const matchedMasca = MASCA_TYPES.find((m) => m.toLowerCase() === rawMasca.toLowerCase());
    if (!matchedMasca) {
      errors.push(
        `Line ${i + 1}: Invalid MASCA type "${rawMasca}". Use one of: ${MASCA_TYPES.join(', ')}.`
      );
      continue;
    }

    rows.push({
      registerNumber,
      studentName,
      mascaType: matchedMasca,
      email,
    });
  }

  return { rows, errors };
}
