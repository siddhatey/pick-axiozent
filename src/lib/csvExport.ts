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
  const lines = rows.map((row) =>
    [
      escapeCsvCell(row.filename),
      escapeCsvCell(row.drive_file_id),
      escapeCsvCell(row.selected_at),
    ].join(',')
  );
  return [header, ...lines].join('\r\n');
}

export function downloadSelectionsCsv(slug: string, rows: CsvSelectionRow[]): void {
  const csv = buildSelectionsCsv(rows);
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  const safeSlug = slug.replace(/[^a-z0-9-_]/gi, '-');
  link.href = url;
  link.download = `${safeSlug}-selections.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
