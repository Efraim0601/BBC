import { PDFDocument } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import { renderClassRosterPdf } from './class-roster-pdf';

describe('class roster PDF export', () => {
  it('creates an A4 roster and paginates a full class', async () => {
    const rows = Array.from({ length: 53 }, (_, index) => ({
      matricule: `BBC-${index + 1}`,
      name: index === 0 ? 'ABOUBAKAR Aïcha' : `Pupil ${index + 1}`,
      sex: index % 2 ? 'F' : 'M',
    }));

    const bytes = await renderClassRosterPdf(rows, {
      french: true,
      className: 'Class 4 A',
      homeroomTeacher: 'Mme Example',
    });

    expect(new TextDecoder().decode(bytes.slice(0, 5))).toBe('%PDF-');
    const document = await PDFDocument.load(bytes);
    expect(document.getPages().length).toBeGreaterThan(1);
    expect(document.getPage(0).getSize().width).toBeCloseTo(595.28, 1);
  });
});
