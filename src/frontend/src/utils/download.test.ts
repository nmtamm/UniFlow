import { afterEach, describe, expect, it, vi } from 'vitest';
import { csvCell, downloadText, texEscape } from './download';

afterEach(() => {
  vi.restoreAllMocks();
});

describe('downloadText', () => {
  it.each([
    ['notes.md', '# Hello', 'md', 'text/markdown;charset=utf-8'],
    ['data.csv', 'a,b', 'csv', 'text/csv;charset=utf-8'],
    ['report.tex', '\\section{Hi}', 'tex', 'application/x-tex;charset=utf-8'],
  ] as const)(
    'creates a blob URL, clicks a temporary anchor, and revokes the URL (%s)',
    (fileName, content, format, expectedType) => {
      const createObjectURL = vi.fn((blob: Blob | MediaSource) => { void blob; return 'blob:mock-url'; });
      const revokeObjectURL = vi.fn();
      vi.stubGlobal('URL', { createObjectURL, revokeObjectURL });

      const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
      const appendSpy = vi.spyOn(document.body, 'appendChild');

      downloadText(fileName, content, format);

      expect(createObjectURL).toHaveBeenCalledTimes(1);
      const blob = createObjectURL.mock.calls[0]?.[0] as unknown as Blob;
      expect(blob).toBeInstanceOf(Blob);
      expect(blob.type).toBe(expectedType);

      const anchor = appendSpy.mock.calls[0][0] as HTMLAnchorElement;
      expect(anchor.tagName).toBe('A');
      expect(anchor.href).toBe('blob:mock-url');
      expect(anchor.download).toBe(fileName);
      expect(clickSpy).toHaveBeenCalledTimes(1);
      expect(anchor.isConnected).toBe(false);
      expect(revokeObjectURL).toHaveBeenCalledWith('blob:mock-url');

      vi.unstubAllGlobals();
    },
  );
});

describe('csvCell', () => {
  it('quotes strings, escapes double quotes, and handles numbers and null', () => {
    expect(csvCell('plain')).toBe('"plain"');
    expect(csvCell('say "hi"')).toBe('"say ""hi"""');
    expect(csvCell(42)).toBe('"42"');
    expect(csvCell(null)).toBe('""');
  });
});

describe('texEscape', () => {
  it('escapes all LaTeX special characters', () => {
    expect(texEscape('\\ & % $ # _ { } ~ ^')).toBe(
      '\\textbackslash{} \\& \\% \\$ \\# \\_ \\{ \\} \\textasciitilde{} \\textasciicircum{}',
    );
  });

  it('leaves plain text unchanged', () => {
    expect(texEscape('Sprint 1 summary')).toBe('Sprint 1 summary');
  });
});
