export type ExportFormat = 'md' | 'csv' | 'tex';

const MIME: Record<ExportFormat, string> = {
  md: 'text/markdown',
  csv: 'text/csv',
  tex: 'application/x-tex',
};

/** Saves text as a file in the browser. */
export function downloadText(fileName: string, content: string, format: ExportFormat): void {
  const blob = new Blob([content], { type: `${MIME[format]};charset=utf-8` });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

/** Quotes a value for a CSV cell. */
export function csvCell(value: string | number | null): string {
  const str = value == null ? '' : String(value);
  return `"${str.replace(/"/g, '""')}"`;
}

/** Escapes LaTeX special characters in plain text. */
export function texEscape(value: string): string {
  return value.replace(/[\\&%$#_{}~^]/g, (ch) => {
    if (ch === '\\') return '\\textbackslash{}';
    if (ch === '~') return '\\textasciitilde{}';
    if (ch === '^') return '\\textasciicircum{}';
    return `\\${ch}`;
  });
}
