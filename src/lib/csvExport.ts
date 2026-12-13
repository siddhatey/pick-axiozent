export interface CsvSelectionRow {
  filename: string;
  drive_file_id: string;
  selected_at: string;
}

function escapeCsvCell(value: string): string {
  const str = String(value ?? '');
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function buildSelectionsCsv(rows: CsvSelectionRow[]): string {
  const header = 'filename,drive_file_id,selected_at';
  const now = new Date().toISOString();
  const lines = rows
    .filter((row) => row && (row.filename || row.drive_file_id))
    .map((row) => {
      const driveId = String(row.drive_file_id ?? '').trim();
      const filename = String(row.filename ?? '').trim() || (driveId ? `${driveId}.jpg` : 'photo.jpg');
      const selectedAt = String(row.selected_at ?? '').trim() || now;
      return [
        escapeCsvCell(filename),
        escapeCsvCell(driveId),
        escapeCsvCell(selectedAt),
      ].join(',');
    });
  return [header, ...lines].join('\r\n');
}

export function downloadRawCsvString(slug: string, csv: string): void {
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  const safeSlug = slug.replace(/[^a-z0-9-_]/gi, '-') || 'gallery';
  link.href = url;
  link.download = `${safeSlug}-selections.csv`;
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}

export function downloadSelectionsCsv(slug: string, rows: CsvSelectionRow[]): void {
  downloadRawCsvString(slug, buildSelectionsCsv(rows));
}
