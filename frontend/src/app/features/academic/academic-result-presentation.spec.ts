import { describe, expect, it, vi } from 'vitest';
import { academicBulletinTitle, canOpenGradeEntry, canReopenOwnGradePacket, canReviewGradePacket, canReturnGradePacket, computedPeriodCodes, formatAcademicMark, isReadOnlyGradeOversight, isReadOnlyGradeSheet, startAcademicBlobDownload } from './academic';

describe('computed bulletin presentation', () => {
  it('marks locked sheets read-only even for their assigned teacher', () => {
    for (const packetStatus of ['SUBMITTED','ACCEPTED','LOCKED'] as const) {
      expect(isReadOnlyGradeSheet({packetStatus})).toBe(true);
    }
    expect(isReadOnlyGradeSheet({packetStatus:'DRAFT', capabilities:{canEditDraft:false} as any})).toBe(true);
    expect(isReadOnlyGradeSheet({packetStatus:'RETURNED', capabilities:{canEditDraft:true} as any})).toBe(false);
    expect(isReadOnlyGradeSheet(null)).toBe(false);
  });
  it('allows only authorized reviewers to return an accepted sheet for correction', () => {
    expect(canReturnGradePacket({packetStatus:'ACCEPTED',capabilities:{canReview:true} as any})).toBe(true);
    expect(canReturnGradePacket({packetStatus:'ACCEPTED',capabilities:{canReview:false} as any})).toBe(false);
    expect(canReviewGradePacket({packetStatus:'ACCEPTED',capabilities:{canReview:true} as any})).toBe(true);
    expect(canReturnGradePacket({packetStatus:'DRAFT',capabilities:{canReview:true} as any})).toBe(false);
  });

  it('allows a teacher to reopen only their own saved sheet', () => {
    expect(canReopenOwnGradePacket({packetStatus:'ACCEPTED',capabilities:{canReopenOwn:true} as any})).toBe(true);
    expect(canReopenOwnGradePacket({packetStatus:'SUBMITTED',capabilities:{canReopenOwn:true} as any})).toBe(true);
    expect(canReopenOwnGradePacket({packetStatus:'LOCKED',capabilities:{canReopenOwn:true} as any})).toBe(true);
    expect(canReopenOwnGradePacket({packetStatus:'ACCEPTED',capabilities:{canReopenOwn:false} as any})).toBe(false);
  });
  it('keeps missing current marks visible instead of rendering zero', () => {
    expect(formatAcademicMark(null)).toBe('—');
    expect(formatAcademicMark(12.805555555)).toBe('12.81');
  });

  it('uses the configured product and period label in titles', () => {
    expect(academicBulletinTitle({ product: 'TERM', reportingPeriodType: 'TERM_RESULT', reportingPeriodCode: 'T2', reportingPeriodLabel: '2e trimestre', sequence: 2 }, true))
      .toBe('BULLETIN — 2e trimestre');
    expect(academicBulletinTitle({ product: 'ANNUAL', reportingPeriodType: 'ANNUAL_RESULT', reportingPeriodCode: 'ANNUAL', sequence: 1 }, false))
      .toBe('ANNUAL REPORT CARD');
  });

  it('derives computed columns from dependency evidence rather than hard-coded pairs', () => {
    expect(computedPeriodCodes([
      { subjectCode: 'MATH', subjectLabel: 'Maths', coef: 2, mark: 12, weighted: 24, periodMarks: [
        { periodCode: 'S3', mark: 11 }, { periodCode: 'S4', mark: null }, { periodCode: 'S5', mark: 14 },
      ] },
    ])).toEqual(['S3', 'S4', 'S5']);
  });

  it('uses the scoped server decision for grade-packet review instead of a role name', () => {
    expect(canReviewGradePacket({
      packetStatus: 'SUBMITTED',
      capabilities: { canEditDraft: false, canSubmit: false, canReview: true, restrictedTeacher: true, oversightOnly: true },
    })).toBe(true);
    expect(canReviewGradePacket({
      packetStatus: 'SUBMITTED',
      capabilities: { canEditDraft: false, canSubmit: false, canReview: false, restrictedTeacher: true, oversightOnly: true },
    })).toBe(false);
    expect(canReviewGradePacket({
      packetStatus: 'DRAFT',
      capabilities: { canEditDraft: true, canSubmit: true, canReview: true, restrictedTeacher: true, oversightOnly: false },
    })).toBe(false);
  });

  it('labels only server-declared colleague oversight as read-only', () => {
    expect(isReadOnlyGradeOversight({
      capabilities: { canEditDraft: false, canSubmit: false, canReview: false, restrictedTeacher: true, oversightOnly: true },
    })).toBe(true);
    expect(isReadOnlyGradeOversight({
      capabilities: { canEditDraft: false, canSubmit: false, canReview: false, restrictedTeacher: true, oversightOnly: false },
    })).toBe(false);
    expect(isReadOnlyGradeOversight(null)).toBe(false);
  });

  it('does not expose grade entry to a read-only academic user', () => {
    expect(canOpenGradeEntry(() => 'DENY')).toBe(false);
    expect(canOpenGradeEntry((code) => code === 'ACADEMIC_SUBJECT_GRADE_VIEW' ? 'CONTEXT_REQUIRED' : 'DENY')).toBe(true);
  });

  it('attaches a class-PDF link before clicking and keeps it alive for mobile downloads', () => {
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function(this: HTMLAnchorElement) {
      expect(document.body.contains(this)).toBe(true);
      expect(this.download).toBe('bulletins-classe-test.pdf');
    });
    const urlApi = { createObjectURL: vi.fn(() => 'blob:class-report-cards'), revokeObjectURL: vi.fn() };
    const queued: Array<{ callback: () => void; delay: number }> = [];

    try {
      startAcademicBlobDownload(
        new Blob(['report cards'], { type: 'application/pdf' }),
        'bulletins-classe-test.pdf',
        document,
        urlApi,
        (callback, delay) => { queued.push({ callback, delay }); return 1; },
      );

      expect(click).toHaveBeenCalledOnce();
      expect(urlApi.createObjectURL).toHaveBeenCalledOnce();
      expect(queued).toHaveLength(1);
      expect(queued[0].delay).toBe(15_000);
      expect(document.querySelector('a[download="bulletins-classe-test.pdf"]')).not.toBeNull();

      queued[0].callback();
      expect(document.querySelector('a[download="bulletins-classe-test.pdf"]')).toBeNull();
      expect(urlApi.revokeObjectURL).toHaveBeenCalledWith('blob:class-report-cards');
    } finally {
      click.mockRestore();
    }
  });
});
