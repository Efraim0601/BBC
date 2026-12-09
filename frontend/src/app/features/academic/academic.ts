import { Component, ChangeDetectionStrategy, inject, signal, computed } from '@angular/core';
import { DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { forkJoin, of } from 'rxjs';
import { catchError, switchMap } from 'rxjs/operators';
import { StudentApi } from '../students/students.api';
import { SetupApi, ClassView } from '../../core/setup.api';
import { AcademicApi, BulletinView, BulletinSnapshotView, PvView, GradeEntryView, GradeEntrySubject, ReportCardInputsView, ReportCardInputRow, ReportCardInputUpsert, BulletinBatchJobView, BulletinBatchItemView } from './academic.api';
import { FoundationApi, AcademicReportingPeriodView, GeneratedDocumentView } from '../../core/foundation.api';
import { AuthService } from '../../core/auth.service';
import { ScopeService } from '../../core/scope.service';
import { I18nService } from '../../core/i18n.service';
import { Student } from '../../core/models';
import { ApcBulletinComponent } from './apc-bulletin';
import { SecondaryBulletinComponent } from './secondary-bulletin';
import { PhotoApi } from '../../core/photo.api';
import {
  IconComponent, CardComponent, PageHeaderComponent, EmptyComponent,
  AvatarComponent, TabsComponent,
} from '../../core/ui';

type Mode = 'bulletin' | 'grade-entry' | 'inputs' | 'pv' | 'overview' | 'batch';

const cleanDisplay = (value: string | null | undefined): string => {
  if (!value) return value ?? '';
  return value
    .replace(/\u00c3\u0192\u00c2\u00a9/g, '\u00e9')
    .replace(/\u00c3\u0192\u00c2\u00a8/g, '\u00e8')
    .replace(/\u00c3\u0192\u00c2\u00aa/g, '\u00ea')
    .replace(/\u00c3\u0192\u00c2\u00a0/g, '\u00e0')
    .replace(/\u00c3\u0192\u00c2\u00a2/g, '\u00e2')
    .replace(/\u00c3\u0192\u00c2\u00a7/g, '\u00e7')
    .replace(/\u00c3\u0192\u00c2\u00b4/g, '\u00f4')
    .replace(/\u00c3\u0192\u00c2\u00bb/g, '\u00fb')
    .replace(/\u00c3\u0192\u00c2\u00af/g, '\u00ef')
    .replace(/\u00c3\u0192\u00c2\u00b7/g, '\u00b7')
    .replace(/\u00c3\u0192\u00c2\u00a0/g, ' ')
    .replace(/\u00c3\u0083\u00c2\u2030/g, '\u00c9')
    .replace(/\u00c3\u0083\u00c2\u00a9/g, '\u00e9')
    .replace(/\u00c3\u0083\u00c2\u00a8/g, '\u00e8')
    .replace(/\u00c3\u0083\u00c2\u00aa/g, '\u00ea')
    .replace(/\u00c3\u0083\u00c2\u00a0/g, '\u00e0')
    .replace(/\u00c3\u0083\u00c2\u00a2/g, '\u00e2')
    .replace(/\u00c3\u0083\u00c2\u00a7/g, '\u00e7')
    .replace(/\u00c3\u0083\u00c2\u00b4/g, '\u00f4')
    .replace(/\u00c3\u0083\u00c2\u00bb/g, '\u00fb')
    .replace(/\u00c3\u0083\u00c2\u00af/g, '\u00ef')
    .replace(/\u00c3\u0082\u00c2\u00b7/g, '\u00b7')
    .replace(/\u00c3\u0082\u00c2\u00a0/g, ' ')
    .replace(/\u00c3\u2030/g, '\u00c9')
    .replace(/\u00c3\u00a9/g, '\u00e9')
    .replace(/\u00c3\u00a8/g, '\u00e8')
    .replace(/\u00c3\u00aa/g, '\u00ea')
    .replace(/\u00c3\u00a0/g, '\u00e0')
    .replace(/\u00c3\u00a2/g, '\u00e2')
    .replace(/\u00c3\u00a7/g, '\u00e7')
    .replace(/\u00c3\u00b4/g, '\u00f4')
    .replace(/\u00c3\u00bb/g, '\u00fb')
    .replace(/\u00c3\u00af/g, '\u00ef')
    .replace(/\u00c2\u00b7/g, '\u00b7')
    .replace(/\u00c2\u00a0/g, ' ');
};

export const formatAcademicMark = (mark: number | null | undefined): string =>
  mark == null || !Number.isFinite(mark) ? '—' : mark.toFixed(2);

export const hasAttendanceCorrection = (
  input: Pick<ReportCardInputUpsert, 'justifiedAbsenceHours' | 'unjustifiedAbsenceHours' | 'lateMinutes'>,
): boolean => Number(input.justifiedAbsenceHours) > 0
  || Number(input.unjustifiedAbsenceHours) > 0
  || Number(input.lateMinutes) > 0;

export const academicBulletinTitle = (b: Pick<BulletinView, 'product' | 'reportingPeriodType' | 'reportingPeriodCode' | 'reportingPeriodLabel' | 'sequence'>, fr: boolean): string => {
  const code = b.reportingPeriodCode || '';
  if (b.product === 'ANNUAL' || b.reportingPeriodType === 'ANNUAL_RESULT') return fr ? 'BULLETIN ANNUEL' : 'ANNUAL REPORT CARD';
  if (b.product === 'TERM' || b.reportingPeriodType === 'TERM_RESULT') return `${fr ? 'BULLETIN' : 'REPORT CARD'} — ${b.reportingPeriodLabel?.trim() || code}`;
  return `${fr ? 'BULLETIN' : 'REPORT CARD'} — ${fr ? 'SÉQUENCE' : 'SEQUENCE'} ${code.replace(/^S/i, '') || b.sequence}`;
};

/**
 * Grade-packet review is resource-scoped by the backend (session, class and
 * subject).  Never infer it from a broad role name in the UI: Access Control
 * may deliberately delegate this action to another role for a limited scope.
 */
export const canReviewGradePacket = (
  entry: Pick<GradeEntryView, 'packetStatus' | 'capabilities'>,
): boolean => ['SUBMITTED', 'ACCEPTED', 'LOCKED'].includes(entry.packetStatus)
  && entry.capabilities?.canReview === true;

export const canReturnGradePacket = (
  entry: Pick<GradeEntryView, 'packetStatus' | 'capabilities'>,
): boolean => ['SUBMITTED', 'ACCEPTED', 'LOCKED'].includes(entry.packetStatus)
  && entry.capabilities?.canReview === true;

/** A teacher may reopen only the sheet they personally saved. */
export const canReopenOwnGradePacket = (
  entry: Pick<GradeEntryView, 'packetStatus' | 'capabilities'>,
): boolean => ['SUBMITTED', 'ACCEPTED'].includes(entry.packetStatus)
  && entry.capabilities?.canReopenOwn === true;

/**
 * A Secondary homeroom teacher may inspect a colleague's subject sheet for
 * class oversight. The server remains the source of truth for that distinction.
 */
export const isReadOnlyGradeOversight = (
  entry: Pick<GradeEntryView, 'capabilities'> | null | undefined,
): boolean => entry?.capabilities?.oversightOnly === true;

export const isReadOnlyGradeSheet = (
  entry: Pick<GradeEntryView, 'packetStatus' | 'capabilities'> | null | undefined,
): boolean => !!entry && (['SUBMITTED', 'ACCEPTED', 'LOCKED'].includes(entry.packetStatus)
  || entry.capabilities?.canEditDraft === false || isReadOnlyGradeOversight(entry));

/** The grade-entry workspace is never a generic academic-read screen. */
export const canOpenGradeEntry = (actionState: (code: string) => string): boolean =>
  ['ACADEMIC_SUBJECT_GRADE_VIEW', 'ACADEMIC_SUBJECT_GRADE_EDIT', 'ACADEMIC_GRADE_PACKET_REVIEW']
    .some((code) => ['ALLOW', 'CONTEXT_REQUIRED'].includes(actionState(code)));

export const computedPeriodCodes = (lines: BulletinView['lines']): string[] => {
  const seen = new Set<string>();
  for (const line of lines) for (const mark of line.periodMarks ?? []) if (mark.periodCode) seen.add(mark.periodCode);
  return [...seen];
};

const appreciation = (avg: number, fr: boolean): string => {
  if (avg >= 16) return fr ? 'Excellent' : 'Excellent';
  if (avg >= 14) return fr ? 'Très bien' : 'Very good';
  if (avg >= 12) return fr ? 'Bien' : 'Good';
  if (avg >= 10) return fr ? 'Assez bien' : 'Fair';
  if (avg >= 8) return fr ? 'Passable' : 'Pass';
  return fr ? 'Insuffisant' : 'Insufficient';
};

@Component({
  selector: 'bbc-academic',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    FormsModule, DatePipe, IconComponent, CardComponent, PageHeaderComponent,
    EmptyComponent, AvatarComponent, TabsComponent, ApcBulletinComponent, SecondaryBulletinComponent,
  ],
  template: `
    <div class="fade-in max-w-6xl mx-auto">
      <bbc-page-header [title]="i18n.t('academic')"
        [subtitle]="fr() ? 'Saisie des notes, bulletins, procès-verbaux' : 'Grade entry, report cards, master sheets'">
        <div right class="flex items-center gap-2 print:hidden">
          @if (mode() === 'bulletin' && canUseClassOverview() && selectedClass() && classStudents().length) {
            <button (click)="openBatchGeneration()"
              [attr.title]="fr() ? 'Préparer une archive à télécharger avec les bulletins de la classe et de la période choisies.' : 'Prepare a downloadable archive with the report cards for the selected class and period.'"
              class="inline-flex items-center justify-center gap-2 min-h-11 sm:min-h-9 px-3.5 py-2 text-sm font-semibold rounded-lg bg-brand-600 hover:bg-brand-700 text-white disabled:opacity-50">
              <bbc-icon name="download" [s]="16" />
              {{ fr() ? 'Imprimer la classe (PDF)' : 'Print class report cards (PDF)' }}
            </button>
          }
          @if (mode() === 'bulletin' && bulletin()) {
            <button (click)="print()"
              class="inline-flex items-center justify-center gap-2 min-h-11 sm:min-h-9 px-3.5 py-2 text-sm font-semibold rounded-lg bg-white border border-slate-200 text-ink hover:bg-slate-50">
              <bbc-icon name="printer" [s]="16" /> {{ fr() ? 'Imprimer' : 'Print' }}
            </button>
          }
          @if ((mode() === 'pv' || mode() === 'overview') && pv()) {
            @if (classStudents().length) {
              <button (click)="downloadClassRoster()"
                [attr.title]="fr() ? 'Télécharger la liste des élèves de cette classe au format PDF.' : 'Download this class pupil list as a PDF.'"
                class="inline-flex items-center justify-center gap-2 min-h-11 sm:min-h-9 px-3.5 py-2 text-sm font-semibold rounded-lg bg-white border border-slate-200 text-ink hover:bg-slate-50">
                <bbc-icon name="download" [s]="16" /> {{ fr() ? 'Télécharger la liste' : 'Download pupil list' }}
              </button>
            }
            <button (click)="print()"
              class="inline-flex items-center justify-center gap-2 min-h-11 sm:min-h-9 px-3.5 py-2 text-sm font-semibold rounded-lg bg-white border border-slate-200 text-ink hover:bg-slate-50">
              <bbc-icon name="printer" [s]="16" /> {{ fr() ? 'Imprimer' : 'Print' }}
            </button>
          }
        </div>
      </bbc-page-header>

      @if (notice(); as n) {
        <div class="mb-4 flex items-start gap-3 rounded-lg border px-4 py-3 text-sm" [class]="n.ok ? 'border-emerald-200 bg-emerald-50 text-emerald-800' : 'border-rose-200 bg-rose-50 text-rose-800'" role="status">
          <div class="flex-1 font-semibold">{{ n.text }}</div>
          <button type="button" (click)="notice.set(null)" class="shrink-0 text-current opacity-70 hover:opacity-100" [attr.aria-label]="fr() ? 'Fermer le message' : 'Dismiss message'">×</button>
        </div>
      }

      @if (gradeSaveBusy()) {
        <div class="fixed inset-0 z-[80] flex items-center justify-center bg-slate-950/45 p-5 backdrop-blur-sm" role="status" aria-live="assertive" aria-busy="true">
          <div class="w-full max-w-sm rounded-2xl bg-white p-6 text-center shadow-2xl">
            <div class="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-brand-50 text-brand-700">
              <svg class="h-7 w-7 animate-spin" viewBox="0 0 24 24" fill="none" aria-hidden="true"><circle class="opacity-25" cx="12" cy="12" r="9" stroke="currentColor" stroke-width="3"></circle><path class="opacity-90" d="M21 12a9 9 0 0 0-9-9" stroke="currentColor" stroke-linecap="round" stroke-width="3"></path></svg>
            </div>
            <h2 class="mt-4 text-lg font-bold text-ink">{{ fr() ? 'Enregistrement des notes…' : 'Saving grades…' }}</h2>
            <p class="mt-2 text-sm text-mute">{{ fr() ? 'Veuillez patienter sans fermer cette page.' : 'Please wait and keep this page open.' }}</p>
          </div>
        </div>
      }

      @if (gradeSaveNotice(); as message) {
        <div class="pointer-events-none fixed inset-x-4 top-5 z-[90] flex justify-center" role="status" aria-live="polite">
          <div class="pointer-events-auto flex w-full max-w-lg items-start gap-3 rounded-xl border border-emerald-200 bg-white px-4 py-3 text-emerald-900 shadow-xl">
            <div class="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-emerald-100 text-emerald-700 font-bold">✓</div>
            <div class="flex-1 text-sm font-semibold">{{ message }}</div>
            <button type="button" (click)="dismissGradeSaveNotice()" class="shrink-0 text-emerald-800/70 hover:text-emerald-950" [attr.aria-label]="fr() ? 'Fermer le message' : 'Dismiss message'">×</button>
          </div>
        </div>
      }

      @if (gradeSaveFailure(); as message) {
        <div class="fixed inset-0 z-[90] flex items-center justify-center bg-slate-950/45 p-5 backdrop-blur-sm" role="alertdialog" aria-live="assertive" aria-modal="true">
          <div class="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl">
            <div class="flex h-12 w-12 items-center justify-center rounded-full bg-rose-100 text-xl font-bold text-rose-700">!</div>
            <h2 class="mt-4 text-lg font-bold text-ink">{{ fr() ? 'Les notes ne sont pas encore enregistrées' : 'The grades have not been saved yet' }}</h2>
            <p class="mt-2 text-sm leading-relaxed text-mute">{{ message }}</p>
            <p class="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-xs leading-relaxed text-amber-950">{{ fr() ? 'Vos notes restent sur cette page. Ne fermez pas la page : vous pouvez réessayer sans tout saisir de nouveau.' : 'Your marks remain on this page. Do not close it: you can retry without entering everything again.' }}</p>
            <div class="mt-5 flex flex-wrap justify-end gap-2">
              <button type="button" (click)="dismissGradeSaveFailure()" class="h-10 px-4 rounded-lg border border-slate-300 text-sm font-semibold text-ink hover:bg-slate-50">{{ fr() ? 'Continuer la saisie' : 'Keep editing' }}</button>
              <button type="button" (click)="retryGradeSave()" class="h-10 px-4 rounded-lg bg-brand-600 text-sm font-semibold text-white hover:bg-brand-700">{{ fr() ? 'Réessayer l’enregistrement' : 'Retry saving' }}</button>
            </div>
          </div>
        </div>
      }

      <bbc-tabs [tabs]="tabs()" [value]="mode()" (change)="setMode($any($event))" />

      @if (mode() === 'grade-entry') {
        <div class="mb-4 rounded-xl border border-brand-200 bg-brand-50 px-4 py-3 text-sm text-brand-950 leading-relaxed print:hidden">
          @if (gradeOversight()) {
            <div class="font-bold">{{ fr() ? 'Supervision des notes — lecture seule' : 'Grade-sheet oversight — read-only' }}</div>
            <div class="mt-1 text-brand-900">{{ fr() ? 'Cette feuille appartient à l’enseignant affecté. Consultez les notes et demandez toute correction à cet enseignant ou à la direction ; vous ne pouvez pas modifier sa feuille.' : 'This sheet belongs to the assigned teacher. Review the marks and request corrections from that teacher or management; you cannot edit the sheet.' }}</div>
          } @else if (gradeReadOnly()) {
            <div class="font-bold">{{ fr() ? 'Feuille de notes — lecture seule' : 'Grade sheet — read-only' }}</div>
            <div class="mt-1 text-brand-900">{{ fr() ? 'Choisissez la classe, la période et la matière pour consulter les notes. Cette feuille est verrouillée ; contactez la direction si une correction est nécessaire.' : 'Choose the class, period and subject to view marks. This sheet is locked; contact management if a correction is needed.' }}</div>
          } @else {
            <div class="font-bold">{{ fr() ? 'Saisie des notes : votre feuille de travail' : 'Grade entry: your work sheet' }}</div>
            <div class="mt-1 text-brand-900">{{ fr() ? '1. Choisissez la classe · 2. Choisissez la période · 3. Choisissez la matière · 4. Saisissez une note pour chaque élève · 5. Enregistrez : les notes sont prêtes pour le bulletin.' : '1. Choose the class · 2. Choose the period · 3. Choose the subject · 4. Enter one mark for each student · 5. Save: the grades are ready for the report card.' }}</div>
          }
        </div>
      }

      <!-- Toolbar: class + sequence -->
      <bbc-card className="mb-5 print:hidden">
        <div class="flex flex-col sm:flex-row items-stretch sm:items-start gap-4 flex-wrap">
          <div class="flex-1 min-w-0 sm:min-w-[240px]">
            <div class="text-xs font-semibold text-mute uppercase mb-2">{{ mode() === 'grade-entry' ? (fr() ? '1. Classe' : '1. Class') : (fr() ? 'Classe' : 'Class') }}</div>
            <select [ngModel]="selectedClass()" (ngModelChange)="onClassChange($event)" [disabled]="!academicSessionId()"
              class="w-full h-10 px-3 rounded-lg border border-slate-200 text-sm bg-white text-ink focus:outline-none focus:border-brand-400 font-semibold disabled:cursor-wait disabled:bg-slate-50 disabled:text-mute">
              <option value="">{{ fr() ? '— Choisir une classe —' : '— Pick a class —' }}</option>
              @for (c of classes(); track c.id) {
                <option [value]="c.name">{{ c.name }}</option>
              }
            </select>
          </div>
          @if (reportingPeriods().length) {
            <div class="flex-1 min-w-0 sm:min-w-[220px]">
              <div class="text-xs font-semibold text-mute uppercase mb-2">{{ mode() === 'grade-entry' ? (fr() ? '2. Période de notation' : '2. Grading period') : (fr() ? 'Jalon académique' : 'Academic milestone') }}</div>
              @if (mode() === 'grade-entry') {
                <select [ngModel]="selectedReportingPeriodId()" (ngModelChange)="onReportingPeriodChange($event)"
                  class="w-full h-10 px-3 rounded-lg border border-slate-200 text-sm bg-white text-ink focus:outline-none focus:border-brand-400 font-semibold">
                  @for (p of sequenceReportingPeriods(); track p.id) { <option [value]="p.id">{{ p.code }} · {{ display(p.label) }}</option> }
                </select>
              }
              <select [ngModel]="selectedReportingPeriodId()" (ngModelChange)="onReportingPeriodChange($event)"
                [class.hidden]="mode() === 'grade-entry'"
                class="w-full h-10 px-3 rounded-lg border border-slate-200 text-sm bg-white text-ink focus:outline-none focus:border-brand-400 font-semibold">
                @for (p of reportingPeriods(); track p.id) { <option [value]="p.id">{{ p.code }} · {{ display(p.label) }}</option> }
              </select>
              @if (mode() === 'grade-entry') { <div class="mt-1 text-xs text-mute">{{ fr() ? 'La période sur laquelle les notes seront enregistrées.' : 'The period these marks will be recorded for.' }}</div> }
            </div>
          }
          @if (mode() === 'grade-entry' && gradeEntry(); as entry) {
            <div class="flex-1 min-w-0 sm:min-w-[240px]">
              <div class="text-xs font-semibold text-mute uppercase mb-2">{{ fr() ? '3. Matière' : '3. Subject' }}</div>
              <select [ngModel]="selectedGradeSubjectCode()" (ngModelChange)="onGradeSubjectChange($event)"
                class="w-full h-10 px-3 rounded-lg border border-slate-200 text-sm bg-white text-ink focus:outline-none focus:border-brand-400 font-semibold">
                @for (s of entry.availableSubjects; track s.code) {
                  <option [value]="s.code">{{ gradeSubjectLabel(s) }} · {{ fr() ? 'coefficient' : 'coefficient' }} {{ s.coefficient }}</option>
                }
              </select>
              <div class="mt-1 text-xs text-mute">{{ fr() ? 'Les élèves et les évaluations apparaîtront ci-dessous.' : 'The students and assessments appear below.' }}</div>
            </div>
          }
          @if (mode() === 'pv' || mode() === 'overview') {
            <div class="flex flex-col justify-end shrink-0">
              <div class="text-xs font-semibold text-transparent uppercase mb-2">.</div>
              <button (click)="loadPv()" [disabled]="!selectedClass()"
                class="inline-flex items-center gap-2 h-10 px-4 bg-brand-600 hover:bg-brand-700 text-white rounded-lg text-sm font-semibold disabled:opacity-50">
                <bbc-icon name="doc" [s]="16" /> {{ fr() ? 'Charger le PV' : 'Load master sheet' }}
              </button>
            </div>
          }
        </div>
      </bbc-card>

      @if (mode() === 'bulletin' && selectedPeriodIsComputed()) {
        <div class="mb-4 rounded-xl border border-indigo-200 bg-indigo-50 px-4 py-3 text-sm text-indigo-950 print:hidden"><div class="font-bold">{{ fr() ? 'Résultat calculé' : 'Computed result' }}</div><div class="mt-1">{{ dependencyText() }}</div><div class="mt-1 text-xs text-indigo-800">{{ fr() ? 'Les jalons T1, T2, T3 et annuel sont calculés à partir des dépendances configurées. Les notes brutes restent limitées à S1–S6.' : 'T1, T2, T3 and annual milestones use configured dependencies. Raw marks remain limited to S1–S6.' }}</div></div>
      }

      @if (mode() === 'bulletin') {
        @if (bulletin(); as b) {
          @if (b.workflowMeta; as meta) {
            @if (meta.versionRelation === 'STALE') {
              <div class="mb-4 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-950 print:hidden">
                <div class="flex items-start gap-3">
                  <bbc-icon name="alertTri" [s]="18" />
                  <div class="flex-1">
                    <div class="font-bold">{{ fr() ? 'Brouillon obsolète' : 'Draft is stale' }}</div>
                    <div class="mt-1">{{ fr() ? 'Les données courantes sont affichées, mais le brouillon durable n’a pas encore été actualisé.' : 'Current data is displayed, but the durable draft has not been refreshed yet.' }}</div>
                    <div class="mt-1 text-xs">{{ fr() ? 'Ancienne moyenne' : 'Previous average' }}: {{ formatMark(meta.persistedAverage) }}/20 · {{ fr() ? 'Moyenne actuelle' : 'Current average' }}: {{ formatMark(b.average) }}/20</div>
                  </div>
                  @if (canWrite && meta.capabilities.canRefreshDraft) {
                    <button type="button" (click)="requestRefresh(b)" class="shrink-0 h-9 px-3 rounded-lg bg-amber-600 text-white text-xs font-semibold">{{ fr() ? 'Actualiser le brouillon' : 'Refresh draft' }}</button>
                  }
                </div>
              </div>
            }
            @if (meta.dependencies.length) {
              <div class="mb-4 rounded-xl border border-slate-200 bg-white px-4 py-3 text-xs print:hidden">
                <div class="font-bold text-ink">{{ fr() ? 'État des sources' : 'Source readiness' }}</div>
                <div class="mt-2 flex flex-wrap gap-2">
                  @for (dependency of meta.dependencies; track dependency.periodId) {
                    <span class="rounded-full px-2.5 py-1 font-semibold" [class]="dependency.readiness === 'READY' ? 'bg-emerald-100 text-emerald-800' : dependency.readiness === 'PROVISIONAL' ? 'bg-amber-100 text-amber-800' : 'bg-rose-100 text-rose-800'">{{ dependency.code }} · {{ dependency.readiness }}</span>
                  }
                </div>
              </div>
            }
            @if (b.issues?.length) {
              <div class="mb-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-950 print:hidden">
                <div class="font-bold">{{ fr() ? 'À corriger avant validation' : 'Fix before validation' }}</div>
                <ul class="mt-1 list-disc pl-5">@for (issue of (b.issues ?? []); track issue.code + issue.periodCode + issue.subjectCode) { @if (issue.severity === 'ERROR') { <li>{{ fr() ? issue.messageFr : issue.messageEn }}</li> } }</ul>
              </div>
            }
          }
        }
      }

      <!-- ============ TEACHER GRADE ENTRY ============ -->
      @if (mode() === 'grade-entry') {
        @if (!selectedClass()) {
          <bbc-card className="border-brand-200">
            <div class="flex items-start gap-3">
              <div class="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-brand-100 text-brand-700 font-bold">{{ classes().length ? '1' : '!' }}</div>
              @if (classes().length) {
                <div><h2 class="text-lg font-bold text-ink">{{ fr() ? 'Commencer une feuille de notes' : 'Start a grade sheet' }}</h2><p class="mt-1 text-sm text-mute">{{ fr() ? 'Choisissez une classe ci-dessus. La période et la matière vous permettront ensuite de voir exactement les élèves à noter.' : 'Choose a class above. The period and subject will then show you exactly which students need marks.' }}</p></div>
              } @else {
                <div><h2 class="text-lg font-bold text-ink">{{ fr() ? 'Configuration académique requise' : 'Academic setup required' }}</h2><p class="mt-1 text-sm text-mute">{{ fr() ? 'Aucune classe académique n’est disponible pour cette période. Si une classe vous est affectée, la direction doit encore configurer son curriculum, ses évaluations ou ses affectations.' : 'No academic class is available for this period. If you are assigned to a class, management still needs to configure its curriculum, assessments, or teaching assignments.' }}</p></div>
              }
            </div>
          </bbc-card>
        } @else if (gradeEntryError(); as error) {
          <bbc-card className="border-rose-200 bg-rose-50/40">
            <div class="flex items-start gap-3" role="alert">
              <div class="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-rose-100 text-rose-700 font-bold">!</div>
              <div class="flex-1"><h2 class="text-lg font-bold text-rose-950">{{ fr() ? 'Cette feuille ne peut pas être ouverte' : 'This grade sheet cannot be opened' }}</h2><p class="mt-1 text-sm text-rose-900">{{ error }}</p><p class="mt-2 text-xs text-rose-800">{{ fr() ? 'Vérifiez la classe, la période, l’affectation de la matière et l’enseignant responsable, puis réessayez.' : 'Check the class, period, subject assignment, and responsible teacher, then try again.' }}</p><button type="button" (click)="loadGradeEntry()" class="mt-3 h-9 px-3 rounded-lg bg-white border border-rose-300 text-rose-800 text-sm font-semibold hover:bg-rose-100">{{ fr() ? 'Réessayer' : 'Try again' }}</button></div>
            </div>
          </bbc-card>
        } @else if (!gradeEntry()) {
          <bbc-card><bbc-empty icon="doc" [label]="fr() ? 'Préparation de la feuille de notes…' : 'Preparing the grade sheet…'" /></bbc-card>
        } @else {
          @if (gradeEntry(); as entry) {
            <bbc-card className="mb-4">
              <div class="flex flex-wrap items-start gap-3 justify-between">
                <div>
                  <div class="text-xs font-semibold uppercase tracking-wide text-brand-700">{{ fr() ? 'Feuille de notes' : 'Grade sheet' }}</div>
                  <h2 class="text-xl font-bold text-ink mt-1">{{ gradeEntrySubjectLabel(entry) }}</h2>
                  <div class="text-sm text-mute mt-1">{{ entry.className }} · {{ selectedReportingPeriodCode() }} · {{ fr() ? 'coefficient' : 'coefficient' }} {{ entry.coefficient }}</div>
                  <div class="text-xs text-mute mt-1">{{ fr() ? 'Enseignant responsable :' : 'Responsible teacher:' }} {{ display(entry.teacherName) || (fr() ? 'Non configuré' : 'Not configured') }}</div>
                </div>
                <span class="px-2.5 py-1 rounded-full text-xs font-bold uppercase"
                  [class]="entry.packetStatus === 'ACCEPTED' || entry.packetStatus === 'SUBMITTED' ? 'bg-emerald-100 text-emerald-700' : entry.packetStatus === 'RETURNED' ? 'bg-rose-100 text-rose-700' : 'bg-amber-100 text-amber-800'">
                  {{ gradePacketStatusLabel(entry.packetStatus) }}
                </span>
              </div>
              <div class="mt-4 rounded-lg border border-brand-200 bg-brand-50 px-3 py-3 text-sm text-brand-950">
                @if (gradeOversight()) {
                  <strong>{{ fr() ? 'Votre rôle :' : 'Your role:' }}</strong> {{ fr() ? 'vérifiez les notes de votre collègue en lecture seule. Demandez-lui une correction ou contactez la direction si nécessaire.' : 'review your colleague’s marks in read-only mode. Ask that teacher for a correction or contact management when needed.' }}
                } @else if (entry.packetStatus === 'SUBMITTED' || entry.packetStatus === 'ACCEPTED' || entry.packetStatus === 'LOCKED' || entry.capabilities?.canEditDraft === false) {
                  <strong>{{ fr() ? 'Lecture seule :' : 'Read-only:' }}</strong> {{ canReopenOwnGradePacket(entry) ? (fr() ? 'utilisez « Rouvrir pour modifier » pour corriger votre propre feuille, puis enregistrez-la de nouveau.' : 'use “Reopen for editing” to correct your own sheet, then save it again.') : (fr() ? 'cette feuille ne peut pas être modifiée. Consultez son statut ci-dessus et contactez la direction si une correction est nécessaire.' : 'this sheet cannot be edited. Check its status above and contact management if a correction is needed.') }}
                } @else {
                  <strong>{{ fr() ? 'Votre tâche :' : 'Your task:' }}</strong> {{ gradeSheetComplete(entry) ? (fr() ? 'toutes les notes requises sont renseignées. Enregistrez pour les rendre prêtes pour le bulletin.' : 'all required marks are entered. Save to make them ready for the report card.') : (fr() ? 'enregistrez votre brouillon à tout moment. Il restera modifiable jusqu’à ce que tous les champs obligatoires soient remplis.' : 'save your draft at any time. It stays editable until every required field is completed.') }}
                }
              </div>
              <div class="mt-4 grid grid-cols-2 md:grid-cols-3 gap-3">
                <div class="rounded-lg border border-slate-200 bg-slate-50 p-3"><div class="text-[11px] uppercase text-mute font-semibold">{{ fr() ? 'Élèves à noter' : 'Students to grade' }}</div><div class="text-xl font-bold text-ink mt-1">{{ entry.totalStudents }}</div></div>
                <div class="rounded-lg border border-slate-200 bg-slate-50 p-3"><div class="text-[11px] uppercase text-mute font-semibold">{{ fr() ? 'Saisie complète' : 'Completed' }}</div><div class="text-xl font-bold text-emerald-700 mt-1">{{ entry.completedStudents }}/{{ entry.totalStudents }}</div></div>
                <div class="rounded-lg border border-slate-200 bg-slate-50 p-3"><div class="text-[11px] uppercase text-mute font-semibold">{{ fr() ? 'Colonnes de notes' : 'Mark columns' }}</div><div class="text-xl font-bold text-ink mt-1">{{ entry.assessments.length }}</div></div>
              </div>
              @if (entry.assignmentReadiness && entry.assignmentReadiness.status !== 'RESOLVED') {
                <div class="mt-4 rounded-lg border border-rose-200 bg-rose-50 px-3 py-3 text-sm text-rose-950" role="alert">
                  <div class="font-bold">{{ fr() ? 'Affectation enseignant à réparer' : 'Teacher assignment needs repair' }}</div>
                  <div class="mt-1">{{ fr() ? 'Configurez un enseignant responsable pour que la bonne personne puisse saisir et corriger les notes de cette matière.' : 'Configure a responsible teacher so the right person can enter and correct marks for this subject.' }}</div>
                  <div class="mt-2 flex flex-wrap items-center gap-2">
                    <span class="text-xs font-semibold text-rose-800">{{ display(entry.assignmentReadiness.messageEn || entry.assignmentReadiness.messageFr) }}</span>
                    @if (entry.capabilities?.canEditDraft !== false) {
                      <button type="button" (click)="saveAndOpenAssignmentRepair(entry)" [disabled]="gradeBusy()" class="h-9 px-3 rounded-lg bg-rose-700 text-white text-sm font-semibold hover:bg-rose-800 disabled:opacity-50">{{ fr() ? 'Enregistrer les notes et configurer l’enseignant' : 'Save grades and configure teacher' }}</button>
                    }
                    <button type="button" (click)="openAssignmentRepair(entry)" [disabled]="gradeBusy()" class="h-9 px-3 rounded-lg bg-white border border-rose-300 text-rose-800 text-sm font-semibold hover:bg-rose-100 disabled:opacity-50">{{ fr() ? 'Configurer l’enseignant' : 'Configure teacher' }}</button>
                  </div>
                </div>
              }
              @if (entry.blockers.length) {
                <div class="mt-4 rounded-lg border border-amber-200 bg-amber-50 px-3 py-3 text-sm text-amber-950" role="status">
                  <div class="font-bold">{{ gradeReadOnly() ? (fr() ? 'Données manquantes à signaler à la direction' : 'Missing data to report to management') : (fr() ? 'Il reste des champs à compléter — vous pouvez enregistrer le brouillon' : 'Some fields still need to be completed — you can save your draft') }}</div>
                  <ul class="mt-1 list-disc pl-5">@for (blocker of entry.blockers; track blocker) { <li>{{ gradeBlockerLabel(blocker) }}</li> }</ul>
                </div>
              } @else if (entry.totalStudents > 0 && entry.assessments.length > 0) {
                @if (gradeOversight()) {
                  <div class="mt-4 rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-sm text-slate-800">{{ fr() ? 'La feuille de votre collègue est complète. Elle reste disponible uniquement pour vérification en lecture seule.' : 'Your colleague’s sheet is complete. It remains available for read-only review only.' }}</div>
                } @else if (entry.packetStatus === 'SUBMITTED' || entry.packetStatus === 'ACCEPTED' || entry.packetStatus === 'LOCKED' || entry.capabilities?.canEditDraft === false) {
                  <div class="mt-4 rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-sm text-slate-800">{{ canReopenOwnGradePacket(entry) ? (fr() ? 'Les notes sont prêtes pour les bulletins. Vous pouvez rouvrir votre propre feuille si une correction est nécessaire.' : 'Grades are ready for report cards. You may reopen your own sheet if a correction is needed.') : (fr() ? 'Toutes les notes obligatoires sont renseignées. La feuille est en lecture seule.' : 'All required marks are entered. The sheet is read-only.') }}</div>
                } @else {
                  <div class="mt-4 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-900">{{ fr() ? 'Toutes les notes obligatoires sont renseignées. Enregistrez pour les rendre prêtes pour le bulletin.' : 'All required marks are entered. Save to make them ready for the report card.' }}</div>
                }
              }
              @if (!gradeReadOnly()) {
              <div class="mt-4 text-sm text-mute">{{ fr() ? 'Saisissez la note sur le barème affiché (par exemple /20). Pour un élève absent ou dispensé, choisissez le statut correspondant au lieu de saisir une note.' : 'Enter the mark using the scale shown (for example /20). For an absent or exempt student, choose the matching status instead of entering a mark.' }}</div>
              }
            </bbc-card>
            @if (gradeEntry(); as entry) {
            <bbc-card className="mb-4 border-brand-200 bg-brand-50/40">
              <div class="flex items-start gap-3">
                <div class="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-brand-100 text-brand-700 font-bold">✓</div>
                <div>
                  <div class="font-bold text-ink">{{ gradeReadOnly() ? (fr() ? 'Notes à vérifier' : 'Marks to review') : (fr() ? 'Note à saisir' : 'Mark to enter') }}</div>
                  <div class="mt-1 text-sm text-mute">{{ gradeReadOnly() ? (fr() ? 'Consultez les notes et leurs statuts. Cette feuille reste non modifiable.' : 'Review the marks and their statuses. This sheet remains non-editable.') : (fr() ? 'Saisissez une note pour chaque élève sur le barème affiché. Les détails techniques sont gérés automatiquement par le système.' : 'Enter one mark for each student using the scale shown. Technical details are handled automatically by the system.') }}</div>
                </div>
              </div>
              @if (entry.assessments.length === 1) {
                <div class="mt-3 flex items-center justify-between gap-3 rounded-lg border border-brand-200 bg-white px-3 py-2 text-sm">
                  <span class="font-semibold text-ink">{{ selectedReportingPeriodCode() }} · {{ gradeEntrySubjectLabel(entry) }}</span>
                  <span class="text-mute">{{ fr() ? 'sur' : 'out of' }} {{ entry.assessments[0].maxScore }}</span>
                </div>
              } @else if (entry.assessments.length > 1) {
                <div class="mt-3 rounded-lg border border-brand-200 bg-white px-3 py-2 text-sm text-mute">{{ fr() ? entry.assessments.length + ' colonnes de notes sont prévues pour cette matière.' : entry.assessments.length + ' mark columns are expected for this subject.' }}</div>
              } @else {
                <div class="mt-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-950">{{ fr() ? 'La feuille n’est pas encore prête : aucune colonne de note n’est configurée pour cette matière.' : 'This sheet is not ready yet: no mark column is configured for this subject.' }}</div>
              }
            </bbc-card>
            }
            <bbc-card className="overflow-hidden">
              <div class="flex items-start justify-between gap-3 flex-wrap px-5 pt-5">
                <div><h2 class="text-lg font-bold text-ink">{{ gradeReadOnly() ? (fr() ? '4. Vérifier les notes' : '4. Review marks') : (fr() ? '4. Saisir les notes' : '4. Enter marks') }}</h2><p class="mt-1 text-sm text-mute">{{ gradeReadOnly() ? (fr() ? 'Une ligne = un élève. Les valeurs de cette feuille sont affichées en lecture seule.' : 'One row = one student. Values from this sheet are shown read-only.') : (fr() ? 'Une ligne = un élève. Remplissez chaque colonne obligatoire.' : 'One row = one student. Complete every required column.') }}</p></div>
                @if (entry.assessments.length) { <div class="rounded-lg bg-slate-50 border border-slate-200 px-3 py-2 text-sm font-semibold text-ink">{{ entry.completedStudents }} / {{ entry.totalStudents }} {{ fr() ? 'élève(s) complet(s)' : 'student(s) complete' }}</div> }
              </div>
              @if (!gradeReadOnly() && gradeMarkErrorCount()) {
                <div class="mx-5 mt-4 rounded-xl border border-rose-300 bg-rose-50 px-4 py-3 text-sm text-rose-950" role="alert">
                  <div class="font-bold">{{ gradeMarkErrorCount() === 1 ? (fr() ? 'Une note doit être corrigée avant l’enregistrement.' : 'One mark must be corrected before saving.') : (fr() ? gradeMarkErrorCount() + ' notes doivent être corrigées avant l’enregistrement.' : gradeMarkErrorCount() + ' marks must be corrected before saving.') }}</div>
                  <div class="mt-1 text-rose-900">{{ fr() ? 'Les champs concernés sont encadrés en rouge. Respectez le barème affiché à côté de chaque note.' : 'The affected fields are outlined in red. Use the scale shown next to each mark.' }}</div>
                </div>
              }
              @if (entry.assessments.length) {
              <div class="mt-4 grid gap-3 lg:hidden">
                @for (row of entry.students; track row.studentId) {
                  <article class="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
                    <div class="font-semibold text-ink break-words">{{ row.studentName }}</div>
                    <div class="text-[11px] text-mute font-mono">{{ row.matricule }}</div>
                    <div class="mt-3 grid gap-3">
                      @for (cell of row.values; track cell.assessmentId; let i = $index) {
                        <section class="rounded-lg border border-slate-200 bg-slate-50 p-3">
                          <div class="flex items-start justify-between gap-3">
                            <div class="text-sm font-bold text-ink break-words">{{ gradeAssessmentLabel(entry, entry.assessments[i]) }}</div>
                            <span class="shrink-0 text-xs font-semibold text-mute">{{ fr() ? 'sur' : 'out of' }} {{ entry.assessments[i].maxScore }}</span>
                          </div>
                          <div class="mt-2 grid gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(9rem,auto)]">
                            <label>
                              <span class="mb-1 block text-[11px] font-bold uppercase text-mute">{{ fr() ? 'Note' : 'Mark' }}</span>
                              <input type="number" min="0" [max]="entry.assessments[i].maxScore" step="0.01" [ngModel]="cell.mark" (ngModelChange)="updateGradeMark(row.studentId, i, $event)"
                                [attr.aria-label]="(fr() ? 'Note de ' : 'Mark for ') + row.studentName + ' — ' + gradeAssessmentLabel(entry, entry.assessments[i])"
                                [attr.aria-invalid]="gradeMarkError(row.studentId, cell.assessmentId) ? 'true' : null"
                                [disabled]="entry.packetStatus === 'SUBMITTED' || entry.packetStatus === 'ACCEPTED' || entry.packetStatus === 'LOCKED' || entry.capabilities?.canEditDraft === false"
                                class="field text-center font-semibold disabled:bg-slate-100" [class.border-rose-500]="gradeMarkError(row.studentId, cell.assessmentId)" [class.bg-rose-50]="gradeMarkError(row.studentId, cell.assessmentId)" [class.ring-1]="gradeMarkError(row.studentId, cell.assessmentId)" [class.ring-rose-200]="gradeMarkError(row.studentId, cell.assessmentId)" placeholder="—" />
                              @if (gradeMarkError(row.studentId, cell.assessmentId); as error) { <p class="mt-1 text-xs font-semibold text-rose-700" role="alert">{{ error }}</p> }
                            </label>
                            <label>
                              <span class="mb-1 block text-[11px] font-bold uppercase text-mute">{{ fr() ? 'Statut' : 'Status' }}</span>
                              <select [ngModel]="cell.valueStatus" (ngModelChange)="updateGradeStatus(row.studentId, i, $event)"
                                [disabled]="entry.packetStatus === 'SUBMITTED' || entry.packetStatus === 'ACCEPTED' || entry.packetStatus === 'LOCKED' || entry.capabilities?.canEditDraft === false"
                                class="field disabled:bg-slate-100">
                                <option value="SCORED">{{ fr() ? 'Note saisie' : 'Mark entered' }}</option><option value="ABSENT">{{ fr() ? 'Absent' : 'Absent' }}</option><option value="EXEMPT">{{ fr() ? 'Dispensé' : 'Exempt' }}</option><option value="MISSING">{{ fr() ? 'À compléter' : 'To complete' }}</option>
                              </select>
                            </label>
                          </div>
                        </section>
                      }
                    </div>
                    <label class="mt-3 block">
                      <span class="mb-1 block text-[11px] font-bold uppercase text-mute">{{ fr() ? 'Appréciation (facultative)' : 'Comment (optional)' }}</span>
                      <textarea rows="2" [ngModel]="row.comment" (ngModelChange)="updateGradeComment(row.studentId, $event)" [disabled]="entry.packetStatus === 'SUBMITTED' || entry.packetStatus === 'ACCEPTED' || entry.packetStatus === 'LOCKED' || entry.capabilities?.canEditDraft === false" maxlength="500" class="field resize-y disabled:bg-slate-100" [placeholder]="fr() ? 'Remarque sur le travail…' : 'Comment on the work…'"></textarea>
                    </label>
                  </article>
                } @empty {
                  <div class="p-6 text-center text-mute">{{ fr() ? 'Aucun élève actif dans cette classe pour la session.' : 'No active student in this class for the session.' }}</div>
                }
              </div>
              <div class="hidden lg:block overflow-x-auto mt-4">
                <table class="min-w-[880px] w-full text-sm">
                  <thead class="bg-brand-50 border-y-2 border-brand-600">
                    <tr class="text-brand-700 font-bold uppercase text-[10px]">
                      <th class="text-left py-3 pl-5 sticky left-0 bg-brand-50 z-10 min-w-[220px]">{{ fr() ? 'Élève' : 'Student' }}</th>
                      @for (a of entry.assessments; track a.id) {
                        <th class="text-center py-3 px-2 min-w-[160px]"><span class="normal-case text-sm">{{ gradeAssessmentLabel(entry, a) }}</span><div class="font-normal normal-case">{{ fr() ? 'Note sur' : 'Mark out of' }} {{ a.maxScore }}</div><div class="font-normal normal-case text-mute">{{ a.mandatory ? (fr() ? 'Obligatoire' : 'Required') : (fr() ? 'Facultatif' : 'Optional') }}</div></th>
                      }
                      <th class="text-left py-3 px-2 min-w-[240px]">{{ fr() ? 'Appréciation (facultatif)' : 'Comment (optional)' }}</th>
                    </tr>
                  </thead>
                  <tbody>
                    @for (row of entry.students; track row.studentId) {
                      <tr class="border-b border-slate-100 align-top">
                        <td class="py-3 pl-5 sticky left-0 bg-white z-10">
                          <div class="font-semibold text-ink">{{ row.studentName }}</div><div class="text-[11px] text-mute font-mono">{{ row.matricule }}</div>
                        </td>
                        @for (cell of row.values; track cell.assessmentId; let i = $index) {
                          <td class="p-2">
                            <div class="mb-1 text-[11px] text-mute">{{ fr() ? 'Note /' : 'Mark /' }} {{ entry.assessments[i].maxScore }}</div>
                            <input type="number" min="0" [max]="entry.assessments[i].maxScore" step="0.01" [ngModel]="cell.mark" (ngModelChange)="updateGradeMark(row.studentId, i, $event)"
                              [attr.aria-label]="(fr() ? 'Note de ' : 'Mark for ') + row.studentName + ' — ' + (gradeAssessmentLabel(entry, entry.assessments[i]))"
                              [attr.aria-invalid]="gradeMarkError(row.studentId, cell.assessmentId) ? 'true' : null"
                              [disabled]="entry.packetStatus === 'SUBMITTED' || entry.packetStatus === 'ACCEPTED' || entry.packetStatus === 'LOCKED' || entry.capabilities?.canEditDraft === false"
                              class="w-full h-10 px-2 text-center rounded-md border border-slate-300 bg-white text-base font-semibold focus:outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-100 disabled:bg-slate-100" [class.border-rose-500]="gradeMarkError(row.studentId, cell.assessmentId)" [class.bg-rose-50]="gradeMarkError(row.studentId, cell.assessmentId)" [class.ring-rose-200]="gradeMarkError(row.studentId, cell.assessmentId)" placeholder="—" />
                            @if (gradeMarkError(row.studentId, cell.assessmentId); as error) { <p class="mt-1 text-xs font-semibold text-rose-700" role="alert">{{ error }}</p> }
                            <select [ngModel]="cell.valueStatus" (ngModelChange)="updateGradeStatus(row.studentId, i, $event)"
                              [disabled]="entry.packetStatus === 'SUBMITTED' || entry.packetStatus === 'ACCEPTED' || entry.packetStatus === 'LOCKED' || entry.capabilities?.canEditDraft === false"
                              class="w-full h-8 mt-1 px-2 text-xs rounded border border-slate-200 bg-white text-mute">
                              <option value="SCORED">{{ fr() ? 'Note saisie' : 'Mark entered' }}</option><option value="ABSENT">{{ fr() ? 'Absent' : 'Absent' }}</option><option value="EXEMPT">{{ fr() ? 'Dispensé' : 'Exempt' }}</option><option value="MISSING">{{ fr() ? 'À compléter' : 'To complete' }}</option>
                            </select>
                          </td>
                        }
                        <td class="p-2"><textarea rows="2" [ngModel]="row.comment" (ngModelChange)="updateGradeComment(row.studentId, $event)" [disabled]="entry.packetStatus === 'SUBMITTED' || entry.packetStatus === 'ACCEPTED' || entry.packetStatus === 'LOCKED' || entry.capabilities?.canEditDraft === false" maxlength="500" class="w-full px-2 py-2 rounded-md border border-slate-300 text-sm resize-y focus:outline-none focus:border-brand-500 disabled:bg-slate-100" [placeholder]="fr() ? 'Facultatif : remarque sur le travail…' : 'Optional: comment on the work…'"></textarea></td>
                      </tr>
                    } @empty {
                      <tr><td [attr.colspan]="entry.assessments.length + 2" class="p-8 text-center text-mute">{{ fr() ? 'Aucun élève actif dans cette classe pour la session.' : 'No active student in this class for the session.' }}</td></tr>
                    }
                  </tbody>
                </table>
              </div>
              } @else {
                <div class="mx-5 mt-4 rounded-lg border border-amber-200 bg-amber-50 px-4 py-4 text-sm text-amber-950">{{ fr() ? 'La saisie ne peut pas commencer tant qu’une évaluation n’est pas configurée pour cette matière.' : 'Mark entry cannot start until an assessment is configured for this subject.' }}</div>
              }
              <div class="flex flex-wrap gap-2 items-center mt-5 pt-4 border-t border-slate-100 print:hidden">
                <div class="flex-1 min-w-0 sm:min-w-[260px] text-xs text-mute">{{ gradeOversight() ? (fr() ? 'Lecture seule : vous pouvez rouvrir cette feuille avec un motif si une correction est nécessaire.' : 'Read-only: you may reopen this sheet with a reason if a correction is needed.') : entry.packetStatus === 'RETURNED' ? (fr() ? 'Une correction a été demandée. Enregistrez pour conserver votre brouillon ou terminez toutes les notes pour le bulletin.' : 'A correction was requested. Save to keep your draft, or complete every mark to make it ready for report cards.') : canReopenOwnGradePacket(entry) ? (fr() ? 'Enregistrée et prête pour les bulletins. Vous pouvez la rouvrir pour corriger vos propres notes.' : 'Saved and ready for report cards. You may reopen it to correct your own grades.') : entry.packetStatus === 'ACCEPTED' ? (fr() ? 'Enregistrée et prête pour les bulletins. La direction peut la rouvrir avec un motif si une correction est nécessaire.' : 'Saved and ready for report cards. Management can reopen it with a reason if a correction is needed.') : gradeSheetComplete(entry) ? (fr() ? 'Toutes les notes sont prêtes. Enregistrez pour les rendre disponibles dans les bulletins.' : 'All marks are ready. Save to make them available on report cards.') : (fr() ? 'Enregistrer conserve votre brouillon. Vous pourrez continuer plus tard.' : 'Saving preserves your draft. You can continue later.') }}</div>
                @if (canWrite && (entry.packetStatus === 'DRAFT' || entry.packetStatus === 'RETURNED')) {
                  <button type="button" (click)="saveGradeEntry()" [disabled]="gradeBusy() || gradeMarkErrorCount() > 0 || entry.capabilities?.canEditDraft === false" class="h-10 px-4 rounded-lg bg-brand-600 text-white text-sm font-semibold hover:bg-brand-700 disabled:opacity-50">{{ gradeSaveBusy() ? (fr() ? 'Enregistrement…' : 'Saving…') : gradeSheetComplete(entry) ? (fr() ? 'Enregistrer les notes' : 'Save grades') : (fr() ? 'Enregistrer le brouillon' : 'Save draft') }}</button>
                }
                @if (canReturnGradePacket(entry)) {
                  <button type="button" (click)="reviewGradeEntry()" [disabled]="gradeBusy()" class="h-10 px-4 rounded-lg border border-rose-200 text-rose-700 text-sm font-semibold hover:bg-rose-50 disabled:opacity-50">{{ fr() ? 'Rouvrir pour correction' : 'Reopen for correction' }}</button>
                }
                @if (canReopenOwnGradePacket(entry)) {
                  <button type="button" (click)="reopenOwnGradeEntry()" [disabled]="gradeBusy()" class="h-10 px-4 rounded-lg border border-brand-300 text-brand-800 text-sm font-semibold hover:bg-brand-50 disabled:opacity-50">{{ fr() ? 'Rouvrir pour modifier' : 'Reopen for editing' }}</button>
                }
              </div>
            </bbc-card>
          }
        }
      }

      <!-- ============ ATTENDANCE / COUNCIL INPUTS ============ -->
      @if (mode() === 'inputs') {
        @if (!selectedClass()) {
          <bbc-card><bbc-empty icon="users" [label]="fr() ? 'Choisissez une classe pour saisir l’assiduité et le conseil.' : 'Pick a class to enter attendance and council inputs.'" /></bbc-card>
        } @else if (!reportInputs()) {
          <bbc-card><bbc-empty icon="doc" [label]="fr() ? 'Chargement des fiches…' : 'Loading input sheets…'" /></bbc-card>
        } @else {
          @if (reportInputs(); as inputs) {
            <bbc-card className="mb-4">
              <div class="flex items-start justify-between gap-4 flex-wrap">
                <div>
                  <div class="text-lg font-bold text-ink">{{ fr() ? 'Assiduité et conseil de classe' : 'Attendance and class council' }}</div>
                  <div class="text-sm text-mute mt-1">{{ inputs.className }} · {{ inputs.reportingPeriodCode }} · {{ inputs.reportingPeriodLabel }}</div>
                </div>
                <div class="rounded-full bg-emerald-50 px-3 py-1.5 text-xs font-bold text-emerald-800">
                  {{ fr() ? 'Calcul automatique depuis les appels finalisés' : 'Automatically calculated from finalized calls' }}
                </div>
              </div>
              <div class="mt-5 rounded-xl border border-brand-100 bg-brand-50/60 p-4">
                <div class="flex items-start justify-between gap-4 flex-wrap">
                  <div>
                    <div class="text-sm font-bold text-ink">{{ fr() ? 'Plage d’assiduité de la séquence' : 'Sequence attendance range' }}</div>
                    <div class="mt-1 text-xs text-mute">{{ fr() ? 'Pour toutes les classes, seuls les appels finalisés compris dans cette plage alimentent les totaux et le bulletin.' : 'For every class, only finalized calls in this range are included in totals and the report card.' }}</div>
                  </div>
                  <div class="text-xs text-mute">{{ fr() ? 'Limites de la séquence' : 'Sequence limits' }}: {{ inputs.reportingPeriodStartDate }} → {{ inputs.reportingPeriodEndDate }}</div>
                </div>
                @if (canManageAttendanceWindow() && !selectedPeriodIsComputed()) {
                  <div class="mt-3 grid grid-cols-1 sm:grid-cols-[1fr_1fr_auto] gap-3 items-end">
                    <label class="field-label"><span>{{ fr() ? 'Du' : 'From' }}</span><input type="date" class="field" [min]="inputs.reportingPeriodStartDate" [max]="inputs.reportingPeriodEndDate" [ngModel]="attendanceWindowStart()" (ngModelChange)="attendanceWindowStart.set($event)" /></label>
                    <label class="field-label"><span>{{ fr() ? 'Au' : 'To' }}</span><input type="date" class="field" [min]="inputs.reportingPeriodStartDate" [max]="inputs.reportingPeriodEndDate" [ngModel]="attendanceWindowEnd()" (ngModelChange)="attendanceWindowEnd.set($event)" /></label>
                    <div class="flex gap-2 flex-wrap">
                      <button type="button" (click)="useFullSequenceAttendanceWindow(inputs)" [disabled]="attendanceWindowBusy() || (inputs.attendanceStartDate === inputs.reportingPeriodStartDate && inputs.attendanceEndDate === inputs.reportingPeriodEndDate)" class="h-10 px-3 rounded-lg border border-brand-200 bg-white text-brand-800 text-sm font-semibold disabled:opacity-50">{{ fr() ? 'Toute la séquence' : 'Full sequence' }}</button>
                      <button type="button" (click)="saveAttendanceWindow(inputs)" [disabled]="attendanceWindowBusy() || attendanceWindowInvalid(inputs) || !attendanceWindowChanged(inputs)" class="h-10 px-4 rounded-lg bg-brand-600 text-white text-sm font-semibold disabled:opacity-50">{{ attendanceWindowBusy() ? '…' : (fr() ? 'Appliquer' : 'Apply') }}</button>
                    </div>
                  </div>
                } @else {
                  <div class="mt-3 inline-flex items-center rounded-lg border border-brand-100 bg-white px-3 py-2 text-sm font-semibold text-ink">{{ inputs.attendanceStartDate }} → {{ inputs.attendanceEndDate }}</div>
                }
              </div>
              <div class="mt-4 grid grid-cols-2 lg:grid-cols-4 gap-3">
                <div class="rounded-xl border border-slate-200 p-3"><div class="text-xs font-semibold uppercase tracking-wide text-mute">{{ fr() ? 'Élèves' : 'Students' }}</div><div class="mt-1 text-2xl font-bold text-ink">{{ inputs.rows.length }}</div></div>
                <div class="rounded-xl border border-rose-100 bg-rose-50/60 p-3"><div class="text-xs font-semibold uppercase tracking-wide text-rose-700">{{ fr() ? 'Avec absence' : 'With absence' }}</div><div class="mt-1 text-2xl font-bold text-rose-800">{{ attendanceCouncilSummary().studentsWithAbsence }}</div></div>
                <div class="rounded-xl border border-amber-100 bg-amber-50/60 p-3"><div class="text-xs font-semibold uppercase tracking-wide text-amber-800">{{ fr() ? 'Non justifiées' : 'Unjustified' }}</div><div class="mt-1 text-2xl font-bold text-amber-900">{{ formatAttendanceAmount(attendanceCouncilSummary().unjustified) }} h</div></div>
                <div class="rounded-xl border border-sky-100 bg-sky-50/60 p-3"><div class="text-xs font-semibold uppercase tracking-wide text-sky-800">{{ fr() ? 'Justifiées' : 'Justified' }}</div><div class="mt-1 text-2xl font-bold text-sky-900">{{ formatAttendanceAmount(attendanceCouncilSummary().justified) }} h</div></div>
              </div>
              <div class="mt-4 flex items-center gap-3 rounded-xl border border-slate-200 bg-white px-3">
                <span class="text-mute" aria-hidden="true">⌕</span>
                <input class="h-11 min-w-0 flex-1 bg-transparent text-sm outline-none" [ngModel]="inputStudentQuery()" (ngModelChange)="inputStudentQuery.set($event)" [placeholder]="fr() ? 'Rechercher un élève par nom ou matricule…' : 'Search a student by name or ID…'" />
                @if (inputStudentQuery()) { <button type="button" (click)="inputStudentQuery.set('')" class="text-sm font-semibold text-mute hover:text-ink">{{ fr() ? 'Effacer' : 'Clear' }}</button> }
              </div>
            </bbc-card>
            <div class="space-y-3">
              @for (row of filteredReportInputRows(); track row.studentId) {
                @let attendance = row.attendance;
                @let expanded = expandedInputStudentId() === row.studentId;
                <article class="overflow-hidden rounded-xl border bg-white shadow-soft" [class.border-brand-300]="expanded" [class.border-slate-200]="!expanded">
                  <button type="button" (click)="toggleReportInput(row.studentId)" class="w-full p-4 text-left hover:bg-slate-50/80 transition" [attr.aria-expanded]="expanded">
                    <div class="flex items-center justify-between gap-4 flex-wrap">
                      <div class="min-w-0">
                        <div class="font-bold text-ink break-words">{{ row.studentName }}</div>
                        <div class="mt-0.5 text-xs text-mute font-mono">{{ row.matricule }}</div>
                      </div>
                      <div class="flex flex-1 justify-end items-center gap-2 text-xs flex-wrap">
                        @if ((attendance?.absentCount ?? 0) === 0 && (attendance?.excusedCount ?? 0) === 0 && (attendance?.lateCount ?? 0) === 0) {
                          <span class="rounded-full bg-emerald-50 px-2.5 py-1 font-bold text-emerald-700">{{ fr() ? 'Aucun incident' : 'No attendance issue' }}</span>
                        } @else {
                          <span class="rounded-full bg-rose-50 px-2.5 py-1 font-bold text-rose-700">{{ attendance?.absentCount ?? 0 }} {{ fr() ? 'non just.' : 'unjust.' }}</span>
                          <span class="rounded-full bg-sky-50 px-2.5 py-1 font-bold text-sky-700">{{ attendance?.excusedCount ?? 0 }} {{ fr() ? 'just.' : 'just.' }}</span>
                          <span class="rounded-full bg-amber-50 px-2.5 py-1 font-bold text-amber-800">{{ attendance?.lateMinutes ?? 0 }} min</span>
                        }
                        @if (row.attendanceAdjustment) { <span class="rounded-full px-2.5 py-1 font-bold" [class]="row.attendanceAdjustment.status === 'APPROVED' ? 'bg-emerald-50 text-emerald-700' : row.attendanceAdjustment.status === 'SUBMITTED' ? 'bg-blue-50 text-blue-700' : 'bg-amber-50 text-amber-800'">{{ fr() ? 'Correction' : 'Correction' }} · {{ row.attendanceAdjustment.status }}</span> }
                        @if (row.conduct) { <span class="rounded-full bg-slate-100 px-2.5 py-1 font-bold text-slate-700">{{ fr() ? 'Conseil' : 'Council' }} · {{ row.conduct.status }}</span> }
                        <span class="ml-1 flex h-8 w-8 items-center justify-center rounded-full border border-slate-200 text-lg text-mute" aria-hidden="true">{{ expanded ? '−' : '+' }}</span>
                      </div>
                    </div>
                  </button>
                  @if (expanded) {
                    <div class="border-t border-slate-100 p-4 lg:p-5">
                      <section>
                        <div class="flex items-start justify-between gap-3 flex-wrap">
                          <div><div class="font-bold text-ink">{{ fr() ? 'Assiduité calculée automatiquement' : 'Automatically calculated attendance' }}</div><div class="mt-1 text-xs text-mute">{{ attendance?.finalizedSessions ?? 0 }} {{ fr() ? 'appels finalisés dans la plage choisie.' : 'finalized calls in the selected range.' }}</div></div>
                          <div class="text-xs font-semibold text-mute">{{ fr() ? 'Absent = non justifié · Excusé = justifié' : 'Absent = unjustified · Excused = justified' }}</div>
                        </div>
                        <div class="mt-3 grid grid-cols-1 sm:grid-cols-3 gap-3">
                          <div class="rounded-xl border border-sky-100 bg-sky-50/60 p-3"><div class="text-xs font-semibold text-sky-800">{{ fr() ? 'Absence justifiée' : 'Justified absence' }}</div><div class="mt-1 text-xl font-bold text-sky-900">{{ formatAttendanceAmount(attendance?.justifiedAbsenceHours) }} h</div></div>
                          <div class="rounded-xl border border-amber-100 bg-amber-50/60 p-3"><div class="text-xs font-semibold text-amber-800">{{ fr() ? 'Absence non justifiée' : 'Unjustified absence' }}</div><div class="mt-1 text-xl font-bold text-amber-900">{{ formatAttendanceAmount(attendance?.unjustifiedAbsenceHours) }} h</div></div>
                          <div class="rounded-xl border border-violet-100 bg-violet-50/60 p-3"><div class="text-xs font-semibold text-violet-800">{{ fr() ? 'Retard' : 'Lateness' }}</div><div class="mt-1 text-xl font-bold text-violet-900">{{ attendance?.lateMinutes ?? 0 }} min</div></div>
                        </div>
                      </section>
                      <div class="mt-5 grid grid-cols-1 xl:grid-cols-2 gap-4">
                        <section class="rounded-xl border border-slate-200 bg-slate-50/70 p-4">
                          <div class="font-bold text-sm text-ink">{{ fr() ? 'Correction manuelle (facultative)' : 'Manual correction (optional)' }}</div>
                          <div class="text-xs text-mute mt-1">{{ fr() ? 'À utiliser uniquement si les appels finalisés ne reflètent pas la réalité. Les valeurs sont ajoutées après approbation.' : 'Use only when finalized calls do not reflect reality. Values are added after approval.' }}</div>
                          <div class="grid grid-cols-1 sm:grid-cols-3 gap-2 mt-3">
                            <label class="field-label"><span>{{ fr() ? '+ Justifiées (h)' : '+ Justified (h)' }}</span><input type="number" min="0" step="0.25" [disabled]="!inputs.canEdit" [ngModel]="inputDraft(row.studentId).justifiedAbsenceHours" (ngModelChange)="updateInput(row.studentId, { justifiedAbsenceHours: +$event })" class="field" /></label>
                            <label class="field-label"><span>{{ fr() ? '+ Non justifiées (h)' : '+ Unjustified (h)' }}</span><input type="number" min="0" step="0.25" [disabled]="!inputs.canEdit" [ngModel]="inputDraft(row.studentId).unjustifiedAbsenceHours" (ngModelChange)="updateInput(row.studentId, { unjustifiedAbsenceHours: +$event })" class="field" /></label>
                            <label class="field-label"><span>{{ fr() ? '+ Retards (min)' : '+ Late (min)' }}</span><input type="number" min="0" [disabled]="!inputs.canEdit" [ngModel]="inputDraft(row.studentId).lateMinutes" (ngModelChange)="updateInput(row.studentId, { lateMinutes: +$event })" class="field" /></label>
                          </div>
                          @if (hasInputCorrection(row.studentId) || row.attendanceAdjustment) {
                            <label class="field-label mt-3"><span>{{ fr() ? 'Motif de la correction' : 'Correction reason' }} @if (hasInputCorrection(row.studentId)) { <strong class="text-rose-600">*</strong> }</span><input [disabled]="!inputs.canEdit" [ngModel]="inputDraft(row.studentId).reason" (ngModelChange)="updateInput(row.studentId, { reason: $event })" maxlength="500" class="field" [class.border-rose-400]="correctionReasonMissing(row.studentId)" [placeholder]="fr() ? 'Ex. Certificat médical reçu après l’appel' : 'E.g. Medical certificate received after roll call'" /></label>
                            @if (correctionReasonMissing(row.studentId)) { <div class="mt-1 text-xs font-semibold text-rose-600">{{ fr() ? 'Le motif est requis parce qu’une correction a été saisie.' : 'A reason is required because a correction was entered.' }}</div> }
                            <label class="field-label mt-2"><span>{{ fr() ? 'Référence de preuve (facultative)' : 'Evidence reference (optional)' }}</span><input [disabled]="!inputs.canEdit" [ngModel]="inputDraft(row.studentId).evidenceReference" (ngModelChange)="updateInput(row.studentId, { evidenceReference: $event })" maxlength="240" class="field" placeholder="Ex. CERT-2026-001" /></label>
                          } @else {
                            <div class="mt-3 rounded-lg border border-emerald-100 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-800">{{ fr() ? 'Aucune correction : aucun motif n’est nécessaire.' : 'No correction: no reason is needed.' }}</div>
                          }
                        </section>
                        <section class="rounded-xl border border-slate-200 bg-slate-50/70 p-4">
                          <div class="font-bold text-sm text-ink">{{ fr() ? 'Travail, conduite et décision du conseil' : 'Work, conduct and council decision' }}</div>
                          <div class="grid grid-cols-2 md:grid-cols-3 gap-3 mt-3 text-xs">
                            <label class="flex items-center gap-2"><input type="checkbox" [disabled]="!inputs.canEdit" [ngModel]="inputDraft(row.studentId).workWarning" (ngModelChange)="updateInput(row.studentId, { workWarning: $event })" /> {{ fr() ? 'Avert. travail' : 'Work warning' }}</label>
                            <label class="flex items-center gap-2"><input type="checkbox" [disabled]="!inputs.canEdit" [ngModel]="inputDraft(row.studentId).workBlame" (ngModelChange)="updateInput(row.studentId, { workBlame: $event })" /> {{ fr() ? 'Blâme travail' : 'Work blame' }}</label>
                            <label class="flex items-center gap-2"><input type="checkbox" [disabled]="!inputs.canEdit" [ngModel]="inputDraft(row.studentId).conductWarning" (ngModelChange)="updateInput(row.studentId, { conductWarning: $event })" /> {{ fr() ? 'Avert. conduite' : 'Conduct warning' }}</label>
                            <label class="flex items-center gap-2"><input type="checkbox" [disabled]="!inputs.canEdit" [ngModel]="inputDraft(row.studentId).conductBlame" (ngModelChange)="updateInput(row.studentId, { conductBlame: $event })" /> {{ fr() ? 'Blâme conduite' : 'Conduct blame' }}</label>
                            <label class="flex items-center gap-2"><input type="checkbox" [disabled]="!inputs.canEdit" [ngModel]="inputDraft(row.studentId).honorRoll" (ngModelChange)="updateInput(row.studentId, { honorRoll: $event })" /> {{ fr() ? 'Tableau honneur' : 'Honor roll' }}</label>
                            <label class="flex items-center gap-2"><input type="checkbox" [disabled]="!inputs.canEdit" [ngModel]="inputDraft(row.studentId).encouragement" (ngModelChange)="updateInput(row.studentId, { encouragement: $event })" /> {{ fr() ? 'Encouragement' : 'Encouragement' }}</label>
                            <label class="flex items-center gap-2"><input type="checkbox" [disabled]="!inputs.canEdit" [ngModel]="inputDraft(row.studentId).congratulations" (ngModelChange)="updateInput(row.studentId, { congratulations: $event })" /> {{ fr() ? 'Félicitations' : 'Congratulations' }}</label>
                          </div>
                          <div class="grid grid-cols-1 sm:grid-cols-2 gap-2 mt-3">
                            <label class="field-label"><span>{{ fr() ? 'Exclusion (jours)' : 'Exclusion (days)' }}</span><input type="number" min="0" [disabled]="!inputs.canEdit" [ngModel]="inputDraft(row.studentId).exclusionDays" (ngModelChange)="updateInput(row.studentId, { exclusionDays: +$event })" class="field" /></label>
                            <label class="field-label"><span>{{ fr() ? 'Code de décision' : 'Decision code' }}</span><input [disabled]="!inputs.canEdit" [ngModel]="inputDraft(row.studentId).decisionCode" (ngModelChange)="updateInput(row.studentId, { decisionCode: $event })" class="field" placeholder="PROMOTE / REPEAT / REVIEW" /></label>
                          </div>
                          <label class="field-label mt-2"><span>{{ fr() ? 'Observation du conseil' : 'Council observation' }}</span><textarea rows="2" [disabled]="!inputs.canEdit" [ngModel]="inputDraft(row.studentId).councilObservation" (ngModelChange)="updateInput(row.studentId, { councilObservation: $event })" maxlength="4000" class="field resize-y" [placeholder]="fr() ? 'Observation imprimée sur le bulletin…' : 'Observation printed on the report card…'"></textarea></label>
                        </section>
                      </div>
                      <div class="flex flex-wrap justify-end gap-2 mt-4 pt-4 border-t border-slate-100">
                        <button type="button" (click)="saveReportInput(row)" [disabled]="inputBusy() === row.studentId || !inputs.canEdit || correctionReasonMissing(row.studentId)" class="h-9 px-3 rounded-lg border border-slate-300 text-sm font-semibold hover:bg-slate-50 disabled:opacity-50">{{ inputBusy() === row.studentId ? '…' : (fr() ? 'Enregistrer le brouillon' : 'Save draft') }}</button>
                        @if (!row.conduct || !['SUBMITTED','APPROVED','LOCKED'].includes(row.conduct.status) || (row.attendanceAdjustment && !['SUBMITTED','APPROVED'].includes(row.attendanceAdjustment.status)) || hasInputCorrection(row.studentId)) {
                          <button type="button" (click)="submitReportInput(row)" [disabled]="inputBusy() === row.studentId || !inputs.canEdit || correctionReasonMissing(row.studentId)" class="h-9 px-3 rounded-lg bg-brand-600 text-white text-sm font-semibold disabled:opacity-50">{{ fr() ? 'Enregistrer et soumettre' : 'Save and submit' }}</button>
                        }
                        @if (inputs.canReview && ((row.conduct?.status === 'SUBMITTED') || (row.attendanceAdjustment?.status === 'SUBMITTED'))) {
                          <button type="button" (click)="requestInputReview(row, 'RETURN')" [disabled]="inputBusy() === row.studentId" class="h-9 px-3 rounded-lg border border-rose-200 text-rose-700 text-sm font-semibold">{{ fr() ? 'Retourner' : 'Return' }}</button>
                          <button type="button" (click)="requestInputReview(row, 'APPROVE')" [disabled]="inputBusy() === row.studentId" class="h-9 px-3 rounded-lg bg-emerald-600 text-white text-sm font-semibold">{{ fr() ? 'Approuver' : 'Approve' }}</button>
                        }
                      </div>
                    </div>
                  }
                </article>
              } @empty {
                <bbc-card><bbc-empty icon="users" [label]="inputStudentQuery() ? (fr() ? 'Aucun élève ne correspond à cette recherche.' : 'No student matches this search.') : (fr() ? 'Aucun élève actif dans cette classe.' : 'No active students in this class.')" /></bbc-card>
              }
            </div>
          }
        }
      }

      <!-- ============ BULLETIN ============ -->
      @if (mode() === 'bulletin') {
        @if (!selectedClass()) {
          <bbc-card>
            <bbc-empty icon="users"
              [label]="fr() ? 'Choisissez d’abord une classe pour afficher ses élèves.' : 'Pick a class first to list its students.'" />
          </bbc-card>
        } @else {
          <div class="grid grid-cols-12 gap-4">
            <!-- Class roster -->
            <bbc-card className="col-span-12 lg:col-span-3 print:hidden"
              [title]="selectedClass()"
              [subtitle]="classStudents().length + (fr() ? ' élèves' : ' students')">
              <input [ngModel]="studentQuery()" (ngModelChange)="studentQuery.set($event)"
                [placeholder]="fr() ? 'Rechercher…' : 'Search…'"
                class="w-full h-9 px-3 mb-2 text-sm rounded-lg border border-slate-200 focus:outline-none focus:border-brand-400" />
              <div class="space-y-1 max-h-[32rem] overflow-y-auto pr-1">
                @for (s of filteredClassStudents(); track s.id) {
                  <button type="button" (click)="onStudentChange(s.id)"
                    class="w-full flex items-center gap-2.5 p-2 rounded-lg text-left transition"
                    [class]="selectedStudentId() === s.id ? 'bg-brand-50 border border-brand-200' : 'hover:bg-slate-50 border border-transparent'">
                    <bbc-avatar [name]="s.name" [hue]="s.photoHue" />
                    <div class="flex-1 min-w-0">
                      <div class="text-sm font-semibold text-ink break-words">{{ s.name }}</div>
                      <div class="text-[11px] text-mute font-mono">{{ s.matricule }}</div>
                    </div>
                  </button>
                } @empty {
                  <bbc-empty icon="users" [label]="fr() ? 'Aucun élève' : 'No students'" />
                }
              </div>
            </bbc-card>

            <!-- Single bulletin -->
            <div class="col-span-12 lg:col-span-9">
              @if (bulletin(); as b) {
                @if (isApc()) {
                  <bbc-card className="overflow-x-auto"><bbc-apc-bulletin [view]="b" /></bbc-card>
                } @else if (isSecondary()) {
                  <bbc-card className="overflow-x-auto"><bbc-secondary-bulletin [view]="b" /></bbc-card>
                } @else {
                  <bbc-card className="overflow-hidden">
                    <div class="bg-white rounded-xl2 overflow-hidden -m-5 print:m-0">
                      <div class="bg-gradient-to-br from-brand-700 to-brand-800 text-white p-6 relative overflow-hidden">
                        <div class="absolute -top-8 -right-8 w-40 h-40 rounded-full bg-gold-400/15 blur-2xl"></div>
                        <div class="flex items-start gap-4 relative">
                          <div class="w-14 h-14 bg-white/95 rounded-lg flex items-center justify-center shrink-0 text-brand-700">
                            <bbc-icon name="cap" [s]="30" />
                          </div>
                          <div class="flex-1 min-w-0">
                            <div class="text-[10px] uppercase tracking-wider text-gold-200 font-semibold">
                              République du Cameroun · {{ fr() ? 'MINESEC' : 'MoSEd' }}
                            </div>
                            <div class="font-display text-xl font-bold leading-tight">Bayo Bilingual Complex</div>
                            <div class="text-sm text-brand-100 mt-0.5">Maroua</div>
                            <div class="text-xs text-gold-200 mt-2 font-semibold">
                              {{ bulletinTitle(b) }}
                            </div>
                            <div class="text-xs text-gold-200 mt-2 font-semibold hidden">
                              {{ (fr() ? 'BULLETIN' : 'REPORT CARD') }} — {{ (fr() ? 'SÉQUENCE ' : 'SEQ. ') + b.sequence }}
                            </div>
                          </div>
                          <div class="flex flex-col items-end gap-2">
                            @if (b.state === 'PUBLISHED') {
                              <div class="bg-emerald-500 text-white text-[10px] font-bold uppercase px-2 py-1 rounded flex items-center gap-1">
                                <bbc-icon name="eye" [s]="12" [sw]="3" /> {{ fr() ? 'Publié aux parents' : 'Published to parents' }}
                              </div>
                            } @else if (b.state === 'PREVIEW') {
                              <div class="bg-blue-100 text-blue-800 text-[10px] font-bold uppercase px-2 py-1 rounded flex items-center gap-1">
                                <bbc-icon name="eye" [s]="12" [sw]="3" /> {{ fr() ? 'Aperçu lecture seule' : 'Read-only preview' }}
                              </div>
                            } @else if (b.validated) {
                              <div class="bg-emerald-500 text-white text-[10px] font-bold uppercase px-2 py-1 rounded flex items-center gap-1">
                                <bbc-icon name="check" [s]="12" [sw]="3" /> {{ fr() ? 'Validé' : 'Validated' }}
                              </div>
                            } @else {
                              <div class="bg-amber-400 text-amber-900 text-[10px] font-bold uppercase px-2 py-1 rounded">
                                {{ fr() ? 'En attente' : 'Awaiting' }}
                              </div>
                            }
                            @if (b.financiallyBlocked) {
                              <div class="bg-rose-500 text-white text-[10px] font-bold uppercase px-2 py-1 rounded flex items-center gap-1">
                                <bbc-icon name="alertTri" [s]="12" /> {{ fr() ? 'Bloqué' : 'Blocked' }}
                              </div>
                            }
                          </div>
                        </div>
                          <div class="flex items-center gap-5 mt-5 relative">
                          <bbc-avatar [name]="b.studentName" [hue]="210" [size]="56" [photoUrl]="studentPhotoUrl()" />
                          <div class="flex-1 min-w-0">
                            <div class="text-[10px] uppercase tracking-wider text-gold-200">{{ fr() ? 'Nom' : 'Name' }}</div>
                            <div class="text-lg font-bold truncate">{{ b.studentName }}</div>
                            <div class="text-xs text-brand-100">{{ b.className }}</div>
                          </div>
                          <div class="text-right">
                            <div class="text-[10px] uppercase tracking-wider text-gold-200">{{ fr() ? 'Rang' : 'Rank' }}</div>
                            <div class="font-bold text-2xl text-gold-300">{{ b.rank }}<span class="text-sm text-brand-100">/{{ b.classSize }}</span></div>
                          </div>
                        </div>
                      </div>

                      <div class="p-6">
                        @if (b.state === 'PREVIEW') {
                          <div class="mb-5 rounded-lg border border-blue-200 bg-blue-50 px-4 py-3 text-sm text-blue-900">
                            <div class="font-bold">{{ fr() ? 'Aperçu en lecture seule' : 'Read-only preview' }}</div>
                            <div class="mt-1">{{ fr() ? 'Aucune version de bulletin n’a été créée. Les données affichées proviennent du calcul courant et ne modifient pas le dossier.' : 'No report-card version was created. The displayed data is a current calculation and does not change the record.' }}</div>
                          </div>
                        }
                        @if (b.complete === false && b.blockers?.length) {
                          <div class="mb-5 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
                            <div class="font-bold">{{ fr() ? 'Bulletin non complet' : 'Report card is incomplete' }}</div>
                            <ul class="mt-1 list-disc pl-5 font-normal">@for (blocker of b.blockers; track blocker) { <li>{{ bulletinBlockerLabel(blocker, b) }}</li> }</ul>
                          </div>
                        }
                        @if (b.financiallyBlocked) {
                          <div class="mb-5 flex items-center gap-3 px-4 py-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-sm font-semibold">
                            <bbc-icon name="alertTri" [s]="18" />
                            {{ fr() ? 'Bulletin verrouillé — solde de frais impayé' : 'Report card locked — outstanding fee balance' }}
                          </div>
                        }

                        @if (isComputedBulletin(b)) {
                          <div class="overflow-x-auto">
                            <table class="min-w-[720px] w-full text-sm">
                              <thead>
                                <tr class="border-b-2 border-brand-600 text-[11px] uppercase text-brand-700 font-bold">
                                  <th class="text-left py-2">{{ fr() ? 'Matière' : 'Subject' }}</th>
                                  @for (periodCode of periodColumns(b); track periodCode) { <th class="text-center py-2 w-20">{{ periodCode }}</th> }
                                  <th class="text-center py-2 w-20">{{ b.product === 'ANNUAL' ? (fr() ? 'Annuel' : 'Annual') : (fr() ? 'Trimestre' : 'Term') }}</th>
                                  <th class="text-center py-2 w-16">Coef</th>
                                  <th class="text-center py-2 w-24">{{ fr() ? 'Pondéré' : 'Weighted' }}</th>
                                  <th class="text-left py-2 min-w-[160px]">{{ fr() ? 'Appréciation' : 'Appreciation' }}</th>
                                </tr>
                              </thead>
                              <tbody>
                                @for (l of b.lines; track l.subjectCode) {
                                  <tr class="border-b border-slate-100">
                                    <td class="py-2.5 font-semibold text-ink">{{ l.subjectLabel }} @if (l.subjectGroupLabel) { <div class="text-[10px] font-normal uppercase tracking-wide text-brand-600">{{ l.subjectGroupLabel }}</div> } @if (l.teacherName) { <div class="text-[10px] font-normal text-mute">{{ fr() ? 'Prof. ' : 'Teacher: ' }}{{ l.teacherName }}</div> }</td>
                                    @for (periodCode of periodColumns(b); track periodCode) { <td class="py-2.5 text-center font-mono">{{ formatMark(periodMark(l, periodCode)) }}</td> }
                                    <td class="py-2.5 text-center font-bold">{{ formatMark(l.mark) }}</td>
                                    <td class="py-2.5 text-center text-mute">{{ l.coef }}</td>
                                    <td class="py-2.5 text-center font-mono">{{ formatMark(l.weighted) }}</td>
                                    <td class="py-2.5 pr-2 text-xs italic text-mute">{{ l.teacherRemark || appr(l.mark) }}</td>
                                  </tr>
                                } @empty {
                                  <tr><td [attr.colspan]="periodColumns(b).length + 5" class="py-10"><bbc-empty icon="doc" [label]="fr() ? 'Aucune note' : 'No marks'" /></td></tr>
                                }
                              </tbody>
                            </table>
                          </div>
                        } @else {
                        <table class="w-full text-sm">
                          <thead>
                            <tr class="border-b-2 border-brand-600 text-[11px] uppercase text-brand-700 font-bold">
                              <th class="text-left py-2">{{ fr() ? 'Matière' : 'Subject' }}</th>
                              <th class="text-center py-2 w-16">{{ fr() ? 'Coef' : 'Coef' }}</th>
                              <th class="text-center py-2 w-20">{{ fr() ? 'Note' : 'Mark' }}</th>
                              <th class="text-center py-2 w-24">{{ fr() ? 'Pondéré' : 'Weighted' }}</th>
                              <th class="text-left py-2 min-w-[160px]">{{ fr() ? 'Appréciation' : 'Appreciation' }}</th>
                            </tr>
                          </thead>
                          <tbody>
                            @for (l of b.lines; track l.subjectCode) {
                              <tr class="border-b border-slate-100">
                                <td class="py-2.5 font-semibold text-ink">{{ l.subjectLabel }} @if (l.subjectGroupLabel) { <div class="text-[10px] font-normal uppercase tracking-wide text-brand-600">{{ l.subjectGroupLabel }}</div> } @if (l.teacherName) { <div class="text-[10px] font-normal text-mute">{{ fr() ? 'Prof. ' : 'Teacher: ' }}{{ l.teacherName }}</div> } @if (l.periodMarks?.length) { <div class="text-[10px] font-normal text-mute mt-0.5">@for (part of (l.periodMarks ?? []); track part.periodCode) { {{ part.periodCode }}: {{ part.mark }} @if (!$last) { · } }</div> }</td>
                                <td class="py-2.5 text-center text-mute">{{ l.coef }}</td>
                                <td class="py-2.5 text-center font-bold"
                                  [class]="markClass(l.mark)">{{ formatMark(l.mark) }}</td>
                                <td class="py-2.5 text-center font-mono text-ink">{{ l.weighted }}</td>
                                <td class="py-2.5 pr-2 text-xs italic text-mute">{{ l.teacherRemark || appr(l.mark) }}</td>
                              </tr>
                            } @empty {
                              <tr><td colspan="5" class="py-10"><bbc-empty icon="doc" [label]="fr() ? 'Aucune note' : 'No marks'" /></td></tr>
                            }
                          </tbody>
                        </table>
                        }

                        @if (b.groupStats?.length) {
                          <div class="mt-4 grid grid-cols-1 md:grid-cols-2 gap-2">
                            @for (group of (b.groupStats ?? []); track group.code) {
                              <div class="rounded-lg border border-brand-100 bg-brand-50/50 px-3 py-2">
                                <div class="flex items-center justify-between gap-2 text-xs font-semibold text-brand-900">
                                  <span>{{ group.label || group.code }}</span><span>{{ formatMark(group.average) }}/20</span>
                                </div>
                                <div class="text-[11px] text-mute mt-1">
                                  {{ fr() ? 'Total pondéré' : 'Weighted total' }}: {{ group.total }} · {{ fr() ? 'Coef' : 'Coef' }}: {{ group.coefficient }} · {{ group.subjectCount }} {{ fr() ? 'matières' : 'subjects' }}
                                </div>
                              </div>
                            }
                          </div>
                        }

                        <div class="grid grid-cols-3 gap-3 mt-5">
                          <div class="rounded-lg px-3 py-2.5 ring-2 ring-gold-300"
                            [class]="markClass(b.average)">
                            <div class="text-[10px] uppercase tracking-wide text-mute font-semibold">{{ fr() ? 'Moyenne' : 'Average' }}</div>
                            <div class="text-lg font-bold">{{ formatMark(b.average) }}/20</div>
                          </div>
                          <div class="rounded-lg px-3 py-2.5 bg-slate-50 text-ink">
                            <div class="text-[10px] uppercase tracking-wide text-mute font-semibold">{{ fr() ? 'Rang' : 'Rank' }}</div>
                            <div class="text-lg font-bold">{{ b.rank }}/{{ b.classSize }}</div>
                          </div>
                          <div class="rounded-lg px-3 py-2.5 bg-slate-50 text-ink">
                            <div class="text-[10px] uppercase tracking-wide text-mute font-semibold">{{ fr() ? 'Moy. classe' : 'Class avg' }}</div>
                            <div class="text-lg font-bold">{{ formatMark(b.classAverage) }}/20</div>
                          </div>
                        </div>
                        @if (b.attendance; as attendance) {
                          <div class="mt-5 rounded-lg border border-slate-200 bg-slate-50 p-4">
                            <div class="text-[10px] uppercase tracking-wider text-mute font-semibold">{{ fr() ? 'Présence sur la période' : 'Attendance for period' }}</div>
                            <div class="grid grid-cols-2 md:grid-cols-5 gap-3 mt-2 text-sm">
                              <div><div class="text-xs text-mute">{{ fr() ? 'Séances finalisées' : 'Finalized sessions' }}</div><div class="font-bold">{{ attendance.finalizedSessions }}</div></div>
                              <div><div class="text-xs text-mute">{{ fr() ? 'Absences' : 'Absences' }}</div><div class="font-bold text-rose-700">{{ attendance.absentCount }}</div></div>
                              <div><div class="text-xs text-mute">{{ fr() ? 'Justifiées' : 'Excused' }}</div><div class="font-bold">{{ attendance.excusedCount }}</div></div>
                              <div><div class="text-xs text-mute">{{ fr() ? 'Retards' : 'Late' }}</div><div class="font-bold">{{ attendance.lateCount }} · {{ attendance.lateMinutes }} min</div></div>
                              <div><div class="text-xs text-mute">{{ fr() ? 'Heures ajustées' : 'Adjusted hours' }}</div><div class="font-bold">{{ attendance.adjustedJustifiedHours + attendance.adjustedUnjustifiedHours }}</div></div>
                            </div>
                          </div>
                        }

                        <div class="mt-5 grid grid-cols-1 md:grid-cols-2 gap-4">
                          <div class="border border-slate-200 rounded-lg p-4">
                            <div class="flex items-center justify-between mb-2">
                              <div class="text-[10px] uppercase tracking-wider text-mute font-semibold">
                                {{ fr() ? 'Appréciation générale' : 'General appreciation' }}
                              </div>
                              @if (canValidateReportCards() && b.state !== 'PREVIEW' && !b.validated && !b.financiallyBlocked) {
                                <bbc-icon name="edit" [s]="12" />
                              }
                            </div>
                            @if (canValidateReportCards() && b.state !== 'PREVIEW' && !b.validated && !b.financiallyBlocked) {
                              <textarea [ngModel]="appreciationDraft()" (ngModelChange)="appreciationDraft.set($event)"
                                rows="3" [placeholder]="fr() ? 'Saisissez l’appréciation générale…' : 'Enter overall appreciation…'"
                                class="w-full p-2 text-sm rounded border border-slate-200 italic resize-none focus:outline-none focus:border-brand-400 print:hidden"></textarea>
                            } @else {
                              <div class="text-sm text-ink italic">
                                "{{ b.generalAppreciation || (appr(b.average) + (fr() ? '. Continue ainsi.' : '. Keep it up.')) }}"
                              </div>
                            }
                          </div>
                          <div class="border border-slate-200 rounded-lg p-4">
                            <div class="text-[10px] uppercase tracking-wider text-mute font-semibold">
                              {{ fr() ? 'Visa du Principal' : 'Principal signature' }}
                            </div>
                            <div class="text-sm text-ink italic mt-1.5">
                              {{ b.validated ? (fr() ? 'Bulletin validé. Encouragements.' : 'Validated. Encouragements.') : (fr() ? 'En attente de validation.' : 'Awaiting validation.') }}
                            </div>
                            <div class="text-[11px] text-mute mt-3">— {{ fr() ? 'Cachet' : 'Seal' }}</div>
                          </div>
                        </div>

                      </div>
                    </div>
                  </bbc-card>
                }
                <bbc-card className="mt-3 print:hidden">
                  <div class="flex items-center justify-end gap-2 flex-wrap">
                    @if (b.financiallyBlocked) {
                      <div class="mr-auto flex items-center gap-2 text-xs text-rose-700">
                        <bbc-icon name="alertTri" [s]="16" />
                        {{ fr() ? 'Bulletin bloqué — frais impayés' : 'Blocked — outstanding fees' }}
                      </div>
                    } @else {
                      <div class="mr-auto text-xs text-mute">
                        {{ b.state === 'PREVIEW' ? (fr() ? 'Aperçu calculé — créez un brouillon pour démarrer la validation.' : 'Calculated preview — create a draft to begin validation.') : '' }}
                      </div>
                    }
                    @if (canValidateReportCards() && (b.workflowMeta?.capabilities?.canCreateDraft ?? (b.state === 'PREVIEW')) && !b.financiallyBlocked) {
                      <button (click)="createBulletinDraft(b)" [disabled]="bulletinBusy()"
                        class="inline-flex items-center gap-2 h-10 px-4 bg-brand-600 hover:bg-brand-700 text-white rounded-lg text-sm font-semibold disabled:opacity-50">
                        <bbc-icon name="doc" [s]="16" /> {{ bulletinBusy() ? '…' : (fr() ? 'Créer le brouillon' : 'Create draft') }}
                      </button>
                    }
                    @if (canValidateReportCards() && (b.workflowMeta?.capabilities?.canValidate ?? (!!b.id && b.state !== 'PREVIEW' && !b.validated)) && !b.financiallyBlocked) {
                      <button (click)="validate(b)"
                        class="inline-flex items-center gap-2 h-10 px-4 bg-gold-500 hover:bg-gold-600 text-white rounded-lg text-sm font-semibold">
                        <bbc-icon name="check" [s]="16" [sw]="2.5" /> {{ fr() ? 'Valider le bulletin' : 'Validate report card' }}
                      </button>
                    }
                    @if (canValidateReportCards() && (b.workflowMeta?.capabilities?.canRefreshDraft ?? false)) {
                      <button (click)="requestRefresh(b)"
                        class="inline-flex items-center gap-2 h-10 px-4 bg-amber-600 hover:bg-amber-700 text-white rounded-lg text-sm font-semibold">
                        <bbc-icon name="edit" [s]="16" /> {{ fr() ? 'Actualiser le brouillon' : 'Refresh draft' }}
                      </button>
                    }
                    @if (canPublishReportCards() && (b.workflowMeta?.capabilities?.canPublish ?? (b.state === 'VALIDATED')) && !b.financiallyBlocked) {
                      <button (click)="requestPublication(b)"
                        class="inline-flex items-center gap-2 h-10 px-4 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-sm font-semibold">
                        <bbc-icon name="eye" [s]="16" /> {{ fr() ? 'Publier aux parents' : 'Publish to parents' }}
                      </button>
                    }
                    @if (canGenerateReportCards() && (b.state === 'VALIDATED' || b.state === 'PUBLISHED') && !b.financiallyBlocked) {
                      <button (click)="generateOfficialDocument(b)" [disabled]="officialDocumentBusy()"
                        class="inline-flex items-center gap-2 h-10 px-4 bg-brand-600 hover:bg-brand-700 text-white rounded-lg text-sm font-semibold disabled:opacity-50">
                        <bbc-icon name="download" [s]="16" /> {{ officialDocumentBusy() ? '…' : (fr() ? 'Générer le PDF officiel' : 'Generate official PDF') }}
                      </button>
                    }
                    <button (click)="print()" [disabled]="b.financiallyBlocked"
                      class="inline-flex items-center gap-2 h-10 px-4 bg-white border border-slate-200 text-ink hover:bg-slate-50 rounded-lg text-sm font-semibold disabled:opacity-40">
                      <bbc-icon name="printer" [s]="16" /> {{ fr() ? 'Imprimer' : 'Print' }}
                    </button>
                  </div>
                </bbc-card>
              } @else {
                <bbc-card>
                  <bbc-empty icon="doc"
                    [label]="fr() ? 'Cliquez sur un élève de la classe pour afficher son bulletin.' : 'Click a student in the class to open their report card.'" />
                </bbc-card>
              }
            </div>
          </div>
        }

        <!-- Bulk print stack (hidden on screen, visible when printing) -->
        @if (bulkBulletins().length) {
          <div class="hidden print:block">
            @for (b of bulkBulletins(); track b.studentId) {
              <div class="break-after-page p-6">
                <div class="text-xs font-semibold text-mute uppercase mb-1">{{ b.className }} · {{ fr() ? 'Séquence' : 'Seq' }} {{ b.sequence }}</div>
                <div class="text-xl font-bold text-ink mb-1">{{ b.studentName }}</div>
                <div class="text-sm text-mute mb-4">{{ fr() ? 'Rang' : 'Rank' }} {{ b.rank }}/{{ b.classSize }} · {{ fr() ? 'Moyenne' : 'Average' }} {{ b.average }}/20</div>
                <table class="w-full text-sm">
                  <thead>
                    <tr class="border-b-2 border-brand-600 text-[11px] uppercase text-brand-700 font-bold">
                      <th class="text-left py-2">{{ fr() ? 'Matière' : 'Subject' }}</th>
                      <th class="text-center py-2">Coef</th>
                      <th class="text-center py-2">{{ fr() ? 'Note' : 'Mark' }}</th>
                      <th class="text-center py-2">{{ fr() ? 'Pondéré' : 'Weighted' }}</th>
                    </tr>
                  </thead>
                  <tbody>
                    @for (l of b.lines; track l.subjectCode) {
                      <tr class="border-b border-slate-100">
                        <td class="py-1.5 font-semibold">{{ l.subjectLabel }}</td>
                        <td class="py-1.5 text-center">{{ l.coef }}</td>
                        <td class="py-1.5 text-center font-bold">{{ formatMark(l.mark) }}</td>
                        <td class="py-1.5 text-center font-mono">{{ formatMark(l.weighted) }}</td>
                      </tr>
                    }
                  </tbody>
                </table>
                <div class="mt-4 text-sm italic">
                  {{ b.generalAppreciation || appr(b.average) }}
                </div>
              </div>
            }
          </div>
        }
      }

      <!-- ============ PV ============ -->
      @if (mode() === 'batch' && canUseClassOverview()) {
        @if (!selectedClass()) {
          <bbc-card><bbc-empty icon="users" [label]="fr() ? 'Choisissez une classe pour générer les bulletins.' : 'Pick a class to generate report cards.'" /></bbc-card>
        } @else {
          <bbc-card className="mb-4">
            <div class="flex items-start justify-between gap-4 flex-wrap">
              <div>
                <div class="text-lg font-bold text-ink">{{ fr() ? 'Imprimer les bulletins de la classe' : 'Print the class report cards' }}</div>
                <div class="text-sm text-mute mt-1">{{ selectedClass() }} · {{ selectedReportingPeriodCode() || selectedReportingPeriodId() }}</div>
                <div class="text-xs text-mute mt-2 max-w-2xl">{{ fr() ? '1. Préparez le document de la classe. 2. Attendez « Terminé ». 3. Téléchargez le PDF unique et imprimez-le : un bulletin par élève, dans un seul document. L’archive ZIP reste disponible si vous avez besoin des fichiers séparés.' : '1. Prepare the class document. 2. Wait for “Completed”. 3. Download one PDF and print it: one report card per pupil in a single document. The ZIP remains available if you need separate files.' }}</div>
              </div>
              <button (click)="startBatchGeneration()" [disabled]="batchBusy() || !selectedClassId() || !selectedReportingPeriodId()"
                class="inline-flex items-center gap-2 h-10 px-4 rounded-lg bg-brand-600 hover:bg-brand-700 text-white text-sm font-semibold disabled:opacity-50">
                <bbc-icon name="download" [s]="16" /> {{ batchBusy() ? (fr() ? 'Préparation…' : 'Preparing…') : (fr() ? 'Préparer le document de la classe' : 'Prepare class document') }}
              </button>
            </div>
            @if (batchJob(); as job) {
              <div class="mt-5 rounded-xl border border-brand-100 bg-brand-50/50 p-4">
                <div class="flex items-center justify-between gap-3 flex-wrap">
                  <div class="flex items-center gap-2"><span class="font-bold text-ink">{{ fr() ? 'Lot' : 'Job' }} {{ job.id.slice(0, 8) }}</span><span class="px-2 py-1 rounded-full text-[11px] font-bold" [class]="batchStatusClass(job.status)">{{ batchStatusLabel(job.status) }}</span></div>
                  <div class="text-xs text-mute">{{ job.processedItems }}/{{ job.totalItems }} {{ fr() ? 'traités' : 'processed' }}</div>
                </div>
                <div class="h-2 rounded-full bg-white border border-brand-100 overflow-hidden mt-3"><div class="h-full bg-brand-600 transition-all" [style.width.%]="job.progressPercent"></div></div>
                <div class="grid grid-cols-2 md:grid-cols-6 gap-2 mt-4 text-xs">
                  <div><span class="text-mute">{{ fr() ? 'Générés' : 'Generated' }}</span><div class="font-bold text-emerald-700">{{ job.publishedItems }}</div></div>
                  <div><span class="text-mute">{{ fr() ? 'À revoir' : 'Needs review' }}</span><div class="font-bold text-amber-700">{{ job.blockedItems }}</div></div>
                  <div><span class="text-mute">{{ fr() ? 'Erreurs' : 'Errors' }}</span><div class="font-bold text-rose-700">{{ job.errorItems }}</div></div>
                  <div><span class="text-mute">{{ fr() ? 'Avancement' : 'Progress' }}</span><div class="font-bold text-ink">{{ job.progressPercent }}%</div></div>
                  <div><span class="text-mute">{{ fr() ? 'Document PDF' : 'Class PDF' }}</span><div class="font-bold text-ink">{{ job.classPdfAvailable ? (job.classPdfSizeBytes || 0) + ' B' : '—' }}</div></div>
                  <div><span class="text-mute">{{ fr() ? 'Archive' : 'Archive' }}</span><div class="font-bold text-ink">{{ job.archiveAvailable ? (job.archiveSizeBytes || 0) + ' B' : '—' }}</div></div>
                </div>
                @if (job.lastError) { <div class="mt-3 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">{{ job.lastError }}</div> }
                <div class="flex flex-wrap gap-2 mt-4">
                  @if (job.classPdfAvailable) { <button (click)="downloadBatchClassPdf(job)" class="h-9 px-3 rounded-lg bg-emerald-600 text-white text-sm font-semibold">{{ fr() ? 'Télécharger le document de la classe (PDF)' : 'Download class document (PDF)' }}</button> }
                  @if (job.archiveAvailable) { <button (click)="downloadBatchArchive(job)" class="h-9 px-3 rounded-lg border border-slate-300 bg-white text-ink text-sm font-semibold">{{ fr() ? 'Archive ZIP (fichiers séparés)' : 'ZIP archive (separate files)' }}</button> }
                  @if ((job.blockedItems + job.errorItems) > 0 && job.status !== 'RUNNING' && job.status !== 'QUEUED') { <button (click)="retryBatch(job)" [disabled]="batchBusy()" class="h-9 px-3 rounded-lg border border-amber-300 bg-amber-50 text-amber-800 text-sm font-semibold">{{ fr() ? 'Réessayer les bulletins en échec' : 'Retry failed report cards' }}</button> }
                </div>
              </div>
              <div class="mt-4 overflow-x-auto">
                <table class="w-full text-sm">
                  <thead><tr class="border-b-2 border-slate-200 text-left text-[11px] uppercase text-mute"><th class="py-2">{{ fr() ? 'Élève' : 'Student' }}</th><th class="py-2">{{ fr() ? 'État' : 'Status' }}</th><th class="py-2">{{ fr() ? 'Tentatives' : 'Attempts' }}</th><th class="py-2">{{ fr() ? 'Message' : 'Message' }}</th></tr></thead>
                  <tbody>@for (item of batchItems(); track item.id) { <tr class="border-b border-slate-100"><td class="py-2 font-semibold text-ink">{{ item.studentName }}</td><td class="py-2"><span class="px-2 py-1 rounded-full text-[11px] font-semibold" [class]="batchItemStatusClass(item.status)">{{ batchItemStatusLabel(item.status) }}</span></td><td class="py-2">{{ item.attempts }}</td><td class="py-2 text-xs text-mute">{{ item.error || item.fileName || '—' }}</td></tr> } @empty { <tr><td colspan="4" class="py-5 text-center text-mute">{{ fr() ? 'Aucune ligne dans ce lot.' : 'No rows in this job.' }}</td></tr> }</tbody>
                </table>
              </div>
            }
          </bbc-card>
          @if (batchJobs().length) {
            <bbc-card title="{{ fr() ? 'Documents préparés' : 'Prepared documents' }}" subtitle="{{ fr() ? 'Les PDF de classe et les archives restent disponibles après la fin du traitement.' : 'Class PDFs and archives remain available after processing completes.' }}">
              <div class="space-y-2">@for (job of batchJobs(); track job.id) { <button type="button" (click)="selectBatchJob(job)" class="w-full flex items-center justify-between gap-3 rounded-lg border border-slate-200 px-3 py-2 text-left hover:border-brand-300 hover:bg-brand-50/30"><span class="font-semibold text-ink">{{ job.id.slice(0, 8) }} · {{ job.requestedAt | date:'short' }}</span><span class="text-xs text-mute">{{ batchStatusLabel(job.status) }} · {{ job.publishedItems }}/{{ job.totalItems }}</span></button> }</div>
            </bbc-card>
          }
        }
      }

      <!-- ============ PV ============ -->
      @if (mode() === 'pv' || mode() === 'overview') {
        @if (pv(); as p) {
          <bbc-card [title]="(mode() === 'overview' ? (fr() ? 'Vue de classe (lecture seule)' : 'Class overview (read-only)') : (fr() ? 'Procès-verbal' : 'Master sheet')) + ' — ' + p.className"
            [subtitle]="p.reportingPeriodCode ? p.rows.length + (fr() ? ' élèves · ' : ' students · ') + p.reportingPeriodCode + ' · ' + (p.completeStudents ?? 0) + (fr() ? ' complets' : ' complete') : p.rows.length + (fr() ? ' élèves · Séquence ' : ' students · Sequence ') + p.sequence">
            <div action class="text-right">
              <div class="text-[10px] uppercase tracking-wide text-mute font-semibold">{{ fr() ? 'Moy. classe' : 'Class avg' }}</div>
              <div class="text-lg font-bold text-brand-600">{{ formatMark(p.classAverage) }}/20</div>
            </div>
            @if (p.rows.length === 0) {
              <bbc-empty icon="users" [label]="fr() ? 'Aucun élève' : 'No students'" />
            } @else {
              <div class="overflow-x-auto -mx-5">
                <table class="min-w-full text-sm">
                  <thead class="border-y-2 border-brand-600 bg-brand-50">
                    <tr class="text-brand-700 font-bold uppercase text-[11px]">
                      <th class="text-left py-2 pl-5 w-12">#</th>
                      <th class="text-left py-2">{{ fr() ? 'Élève' : 'Student' }}</th>
                      <th class="text-right py-2 pr-5">{{ fr() ? 'Moyenne' : 'Average' }}</th>
                    </tr>
                  </thead>
                  <tbody>
                    @for (r of p.rows; track r.studentId) {
                      <tr class="border-b border-slate-100 hover:bg-slate-50/50">
                        <td class="py-2 pl-5 text-mute font-mono">{{ r.rank ?? '-' }}</td>
                        <td class="py-2">
                          <div class="flex items-center gap-2.5">
                            <bbc-avatar [name]="r.studentName" [hue]="200" [size]="28" />
                            <span class="font-semibold text-ink">{{ r.studentName }}</span>
                          </div>
                        </td>
                        <td class="py-2 pr-5 text-right">
                          <span class="inline-block px-2 py-0.5 rounded font-bold"
                            [class]="markClass(r.average)">
                            {{ r.complete === false ? (fr() ? 'Incomplet' : 'Incomplete') : formatMark(r.average) + '/20' }}
                          </span>
                        </td>
                      </tr>
                    }
                  </tbody>
                </table>
              </div>
            }
          </bbc-card>
        } @else {
          <bbc-card>
            <bbc-empty icon="doc"
              [label]="fr() ? 'Choisissez une classe et une séquence, puis chargez le PV.' : 'Pick a class and sequence, then load the master sheet.'" />
          </bbc-card>
        }
      }
      @if (refreshDialog()) {
        <div class="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/55" (click)="cancelRefresh()">
          <section class="max-h-[calc(100dvh-2rem)] overflow-y-auto bg-white rounded-xl2 shadow-pop w-full max-w-md p-6" (click)="$event.stopPropagation()" role="dialog" aria-modal="true">
            <h3 class="text-lg font-bold text-ink">{{ fr() ? 'Actualiser ce brouillon ?' : 'Refresh this draft?' }}</h3>
            <p class="text-sm text-mute mt-2">{{ fr() ? 'Les sources courantes seront recalculées. L’ancienne version sera conservée comme supersédée.' : 'Current sources will be recalculated. The previous version will be retained as superseded.' }}</p>
            <label class="block mt-4"><span class="text-xs font-semibold">{{ fr() ? 'Motif obligatoire' : 'Required reason' }}</span><textarea [(ngModel)]="refreshReason" rows="3" maxlength="500" class="w-full mt-1.5 px-3 py-2 border border-slate-200 rounded-lg text-sm" [class.border-rose-400]="!refreshReason.trim()" [placeholder]="fr() ? 'Ex. Notes S1 et S2 contrôlées.' : 'E.g. S1 and S2 grades checked.'"></textarea></label>
            @if (!refreshReason.trim()) { <div class="mt-1 text-xs text-rose-700">{{ fr() ? 'Le motif est obligatoire.' : 'A reason is required.' }}</div> }
            <div class="flex justify-end gap-2 mt-5"><button (click)="cancelRefresh()" class="h-9 px-3 rounded-lg border border-slate-200 text-sm font-semibold">{{ fr() ? 'Annuler' : 'Cancel' }}</button><button (click)="confirmRefresh()" [disabled]="!refreshReason.trim() || refreshBusy()" class="h-9 px-3 rounded-lg bg-amber-600 text-white text-sm font-semibold disabled:opacity-50">{{ refreshBusy() ? '…' : (fr() ? 'Confirmer l’actualisation' : 'Confirm refresh') }}</button></div>
          </section>
        </div>
      }
      @if (publicationDialog()) {
        <div class="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/55" (click)="cancelPublication()">
          <section class="max-h-[calc(100dvh-2rem)] overflow-y-auto bg-white rounded-xl2 shadow-pop w-full max-w-md p-6" (click)="$event.stopPropagation()" role="dialog" aria-modal="true">
            <h3 class="text-lg font-bold text-ink">{{ fr() ? 'Publier ce bulletin ?' : 'Publish this report card?' }}</h3>
            <p class="text-sm text-mute mt-2">{{ fr() ? 'Le bulletin validé deviendra visible dans le portail parent et ne sera plus modifiable comme brouillon.' : 'The validated report card will become visible in the parent portal and will no longer be editable as a draft.' }}</p>
            <label class="block mt-4"><span class="text-xs font-semibold">{{ fr() ? 'Motif obligatoire' : 'Required reason' }}</span><textarea [(ngModel)]="publicationReason" rows="3" class="w-full mt-1.5 px-3 py-2 border border-slate-200 rounded-lg text-sm" [placeholder]="fr() ? 'Ex. Bulletin du 1er trimestre contrôlé par le conseil de classe.' : 'E.g. First-term report card checked by the class council.'"></textarea></label>
            <div class="flex justify-end gap-2 mt-5"><button (click)="cancelPublication()" class="h-9 px-3 rounded-lg border border-slate-200 text-sm font-semibold">{{ fr() ? 'Annuler' : 'Cancel' }}</button><button (click)="confirmPublication()" [disabled]="!publicationReason.trim() || publicationBusy()" class="h-9 px-3 rounded-lg bg-emerald-600 text-white text-sm font-semibold disabled:opacity-50">{{ publicationBusy() ? '…' : (fr() ? 'Confirmer la publication' : 'Confirm publication') }}</button></div>
          </section>
        </div>
      }
      @if (gradeReviewDialog()) {
        <div class="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/55" (click)="cancelGradeReview()">
          <section class="max-h-[calc(100dvh-2rem)] overflow-y-auto bg-white rounded-xl2 shadow-pop w-full max-w-md p-6" (click)="$event.stopPropagation()" role="dialog" aria-modal="true">
            <h3 class="text-lg font-bold text-ink">{{ gradeReviewDialog() === 'SELF_REOPEN' ? (fr() ? 'Rouvrir votre feuille pour la modifier ?' : 'Reopen your grade sheet for editing?') : (fr() ? 'Rouvrir cette feuille pour correction ?' : 'Reopen this grade sheet for correction?') }}</h3>
            <p class="text-sm text-mute mt-2">{{ gradeReviewDialog() === 'SELF_REOPEN' ? (fr() ? 'Vous pourrez modifier vos notes, puis les enregistrer à nouveau. Elles redeviendront immédiatement disponibles pour les bulletins.' : 'You will be able to edit your marks, then save them again. They will immediately be ready for report cards.') : (fr() ? 'L’enseignant pourra modifier la feuille. Après son enregistrement, les notes redeviendront immédiatement disponibles pour les bulletins.' : 'The assigned teacher will be able to edit the sheet. After saving, the grades will immediately be available to report cards again.') }}</p>
            @if (gradeReviewDialog() !== 'SELF_REOPEN') { <label class="block mt-4"><span class="text-xs font-semibold">{{ fr() ? 'Motif de la correction (obligatoire)' : 'Correction reason (required)' }}</span><textarea [(ngModel)]="gradeReviewReason" rows="3" maxlength="500" class="w-full mt-1.5 px-3 py-2 border border-slate-300 rounded-lg text-sm focus:outline-none focus:border-brand-500" [placeholder]="fr() ? 'Ex. Vérifier la note de l’évaluation de mathématiques.' : 'E.g. Check the mathematics assessment mark.'"></textarea></label> }
            <div class="flex justify-end gap-2 mt-5"><button (click)="cancelGradeReview()" class="h-9 px-3 rounded-lg border border-slate-200 text-sm font-semibold">{{ fr() ? 'Annuler' : 'Cancel' }}</button><button (click)="confirmGradeReview()" [disabled]="gradeBusy() || (gradeReviewDialog() !== 'SELF_REOPEN' && !gradeReviewReason.trim())" class="h-9 px-3 rounded-lg bg-rose-600 text-white text-sm font-semibold disabled:opacity-50">{{ fr() ? 'Rouvrir la feuille' : 'Reopen sheet' }}</button></div>
          </section>
        </div>
      }

      @if (inputReviewTarget(); as review) {
        <div class="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/40 p-4" role="presentation">
          <section class="max-h-[calc(100dvh-2rem)] overflow-y-auto w-full max-w-md rounded-xl2 bg-white shadow-pop p-6" role="dialog" aria-modal="true">
            <h3 class="text-lg font-bold text-ink">{{ review.action === 'APPROVE' ? (fr() ? 'Approuver les éléments ?' : 'Approve these inputs?') : (fr() ? 'Retourner les éléments ?' : 'Return these inputs?') }}</h3>
            <p class="text-sm text-mute mt-2">{{ review.row.studentName }} · {{ fr() ? 'Cette décision sera journalisée et recalculera le bulletin si nécessaire.' : 'This decision is audited and recalculates the bulletin when necessary.' }}</p>
            <label class="field-label mt-4"><span>{{ review.action === 'APPROVE' ? (fr() ? 'Motif (facultatif)' : 'Reason (optional)') : (fr() ? 'Motif obligatoire' : 'Required reason') }}</span><textarea [(ngModel)]="inputReviewReason" rows="3" maxlength="500" class="field resize-y" [class.border-rose-400]="review.action !== 'APPROVE' && !inputReviewReason.trim()"></textarea></label>
            <div class="flex justify-end gap-2 mt-5"><button (click)="cancelInputReview()" class="h-9 px-3 rounded-lg border border-slate-200 text-sm font-semibold">{{ fr() ? 'Annuler' : 'Cancel' }}</button><button (click)="confirmInputReview()" [disabled]="inputBusy() === review.row.studentId || (review.action !== 'APPROVE' && !inputReviewReason.trim())" class="h-9 px-3 rounded-lg bg-emerald-600 text-white text-sm font-semibold disabled:opacity-50">{{ review.action === 'APPROVE' ? (fr() ? 'Approuver' : 'Approve') : (fr() ? 'Retourner' : 'Return') }}</button></div>
          </section>
        </div>
      }
    </div>
  `,
})
export class AcademicComponent {
  protected i18n = inject(I18nService);
  private studentApi = inject(StudentApi);
  private setupApi = inject(SetupApi);
  private api = inject(AcademicApi);
  private auth = inject(AuthService);
  private scope = inject(ScopeService);
  private foundationApi = inject(FoundationApi);
  private route = inject(ActivatedRoute);
  private router = inject(Router);

  protected classOverviewIds = signal<string[]>([]);
  protected canUseClassOverview = computed(() => {
    const teacherScoped = ['teacher', 'secondary_teacher', 'form_teacher'].includes(this.auth.user()?.role ?? '');
    if (!teacherScoped) return true;
    const selected = this.selectedClassId();
    return selected
      ? this.classOverviewIds().includes(selected)
      : this.classOverviewIds().length > 0;
  });
  /**
   * Principals keep the academic module at read level in the legacy matrix,
   * while the server grants grade entry per selected class and parcours.  Show
   * the save controls when that contextual grade-edit capability exists; each
   * save remains checked against the actual class and subject by the API.
   */
  protected get canWrite(): boolean {
    return this.auth.can('academic', 'write')
      || ['ALLOW', 'CONTEXT_REQUIRED'].includes(this.auth.actionState('ACADEMIC_SUBJECT_GRADE_EDIT'));
  }
  protected canValidateReportCards = computed(() => this.canUseClassOverview() && ['ALLOW', 'CONTEXT_REQUIRED'].includes(
    this.auth.actionState('ACADEMIC_REPORT_CARD_VALIDATE')));
  protected canPublishReportCards = computed(() => this.canUseClassOverview() && ['ALLOW', 'CONTEXT_REQUIRED'].includes(
    this.auth.actionState('ACADEMIC_REPORT_CARD_PUBLISH')));
  protected canGenerateReportCards = computed(() => this.canUseClassOverview() && ['ALLOW', 'CONTEXT_REQUIRED'].includes(
    this.auth.actionState('DOCUMENT_GENERATE')));
  protected canManageAttendanceWindow = computed(() => this.auth.canAction('SESSION_MANAGE') && this.auth.schoolWide());
  /** A role can open grade entry only for a scoped subject sheet or correction action. */
  protected canUseGradeEntry = computed(() => canOpenGradeEntry((code) => this.auth.actionState(code)));

  /**
   * Maternelle et primaire s'évaluent par compétences, le secondaire par matières.
   * On lit le niveau de la CLASSE choisie : en mode « Tous les parcours », aucun
   * parcours n'est actif et le bulletin par compétences disparaîtrait à tort.
   */
  protected isApc = computed(() => {
    const lvl = (this.bulletin()?.educationalLevel ?? this.scope.scope()?.level ?? '').toLowerCase();
    return lvl === 'maternelle' || lvl === 'primary';
  });

  protected classes = signal<ClassView[]>([]);
  protected selectedClass = signal('');
  protected selectedClassId = signal('');
  protected classStudents = signal<Student[]>([]);
  protected classMasterName = signal('');
  protected studentQuery = signal('');
  protected selectedStudentId = signal('');
  protected academicSessionId = signal('');
  protected academicSessionCode = signal('');
  protected sequence = signal(1);
  protected reportingPeriods = signal<AcademicReportingPeriodView[]>([]);
  protected selectedReportingPeriodId = signal('');
  protected selectedReportingPeriodCode = computed(() => this.reportingPeriods().find((p) => p.id === this.selectedReportingPeriodId())?.code ?? '');
  protected sequenceReportingPeriods = computed(() => this.reportingPeriods().filter((p) => p.periodType === 'SEQUENCE'));
  protected computedReportingPeriods = computed(() => this.reportingPeriods().filter((p) => p.periodType !== 'SEQUENCE'));
  protected selectedPeriodIsComputed = computed(() => { const period = this.reportingPeriods().find((p) => p.id === this.selectedReportingPeriodId()); return !!period && period.periodType !== 'SEQUENCE'; });
  protected reportingDependencies = signal<import('../../core/foundation.api').StructureDependencyView[]>([]);
  protected mode = signal<Mode>('bulletin');
  protected bulletin = signal<BulletinView | null>(null);
  protected pv = signal<PvView | null>(null);
  protected gradeEntry = signal<GradeEntryView | null>(null);
  protected gradeOversight = computed(() => isReadOnlyGradeOversight(this.gradeEntry()));
  protected gradeReadOnly = computed(() => isReadOnlyGradeSheet(this.gradeEntry()));
  protected gradeEntryError = signal<string | null>(null);
  protected reportInputs = signal<ReportCardInputsView | null>(null);
  protected inputDrafts = signal<Record<string, ReportCardInputUpsert>>({});
  protected inputBusy = signal<string | null>(null);
  protected inputStudentQuery = signal('');
  protected expandedInputStudentId = signal<string | null>(null);
  protected attendanceWindowStart = signal('');
  protected attendanceWindowEnd = signal('');
  protected attendanceWindowBusy = signal(false);
  protected filteredReportInputRows = computed(() => {
    const rows = this.reportInputs()?.rows ?? [];
    const query = this.inputStudentQuery().trim().toLowerCase();
    if (!query) return rows;
    return rows.filter((row) => row.studentName.toLowerCase().includes(query)
      || row.matricule.toLowerCase().includes(query));
  });
  protected attendanceCouncilSummary = computed(() => {
    const rows = this.reportInputs()?.rows ?? [];
    return rows.reduce((total, row) => {
      const attendance = row.attendance;
      total.justified += Number(attendance?.justifiedAbsenceHours ?? 0);
      total.unjustified += Number(attendance?.unjustifiedAbsenceHours ?? 0);
      total.lateMinutes += Number(attendance?.lateMinutes ?? 0);
      if (Number(attendance?.absentCount ?? 0) + Number(attendance?.excusedCount ?? 0) > 0) total.studentsWithAbsence += 1;
      return total;
    }, { justified: 0, unjustified: 0, lateMinutes: 0, studentsWithAbsence: 0 });
  });
  protected selectedGradeSubjectCode = signal('');
  protected gradeBusy = signal(false);
  protected appreciationDraft = signal('');
  protected bulkBulletins = signal<BulletinView[]>([]);
  protected studentPhotoUrl = signal<string | null>(null);
  protected publicationDialog = signal(false);
  protected publicationReason = '';
  protected publicationTarget = signal<BulletinView | null>(null);
  protected publicationBusy = signal(false);
  protected refreshDialog = signal(false);
  protected refreshReason = '';
  protected refreshTarget = signal<BulletinView | null>(null);
  protected refreshBusy = signal(false);
  protected bulletinBusy = signal(false);
  protected officialDocumentBusy = signal(false);
  protected officialDocument = signal<GeneratedDocumentView | null>(null);
  protected gradeSaveBusy = signal(false);
  protected gradeSaveNotice = signal<string | null>(null);
  protected gradeSaveFailure = signal<string | null>(null);
  protected gradeMarkErrors = signal<Record<string, string>>({});
  protected gradeMarkErrorCount = computed(() => Object.keys(this.gradeMarkErrors()).length);
  private gradeSaveNoticeTimer: ReturnType<typeof setTimeout> | null = null;
  /** The server state from which the open grade sheet was loaded. */
  private gradeEntryBaseline: GradeEntryView | null = null;
  protected gradeReviewDialog = signal<'RETURN' | 'SELF_REOPEN' | null>(null);
  protected gradeReviewReason = '';
  protected inputReviewTarget = signal<{ row: ReportCardInputRow; action: 'APPROVE' | 'RETURN' | 'REJECT' } | null>(null);
  protected inputReviewReason = '';
  protected batchJob = signal<BulletinBatchJobView | null>(null);
  protected batchJobs = signal<BulletinBatchJobView[]>([]);
  protected batchItems = signal<BulletinBatchItemView[]>([]);
  protected batchBusy = signal(false);
  private batchPollId: string | null = null;
  private rosterRequestKey = '';
  private gradeEntryRequestId = 0;
  protected notice = signal<{ ok: boolean; text: string } | null>(null);
  private photoApi = inject(PhotoApi);

  protected fr = () => this.i18n.lang() === 'fr';
  protected String = String;
  protected display(value: string | null | undefined): string { return cleanDisplay(value); }

  protected tabs = computed(() => [
    ...(this.canUseClassOverview()
      ? [{ id: 'batch', label: this.fr() ? 'Imprimer la classe' : 'Print class' }]
      : []),
    ...(this.canUseClassOverview()
      ? [{ id: 'bulletin', label: this.fr() ? 'Bulletin' : 'Report card' }]
      : []),
    ...(this.canUseGradeEntry()
      ? [{ id: 'grade-entry', label: this.fr() ? 'Saisie des notes' : 'Grade entry' }]
      : []),
    ...(this.canUseClassOverview()
      ? [
          { id: 'inputs', label: this.fr() ? 'Assiduité & conseil' : 'Attendance & council' },
          { id: 'overview', label: this.fr() ? 'Vue de classe (lecture)' : 'Class overview (read-only)' },
          { id: 'pv', label: this.fr() ? 'Procès-verbal' : 'Master sheet' },
        ]
      : []),
  ]);

  protected canReview = computed(() => ['admin', 'principal', 'dean_of_studies', 'censor'].includes(this.auth.user()?.role ?? ''));
  protected readonly canReturnGradePacket = canReturnGradePacket;
  protected readonly canReopenOwnGradePacket = canReopenOwnGradePacket;

  protected filteredClassStudents = computed(() => {
    const q = this.studentQuery().trim().toLowerCase();
    const list = this.classStudents();
    if (!q) return list;
    return list.filter((s) =>
      s.name.toLowerCase().includes(q) || s.matricule.toLowerCase().includes(q));
  });

  protected isSecondary = computed(() => {
    const level = (this.bulletin()?.educationalLevel ?? this.scope.scope()?.level ?? '').toLowerCase();
    return level === 'secondary';
  });

  /** Teacher grade-entry must use the server-filtered academic scope model.
   * The setup class catalogue is intentionally reserved for administration
   * and returns 403 for ordinary teachers. */
  private loadClasses(sessionId?: string, reportingPeriodId?: string, afterLoad?: () => void): void {
    const role = this.auth.user()?.role;
    if (role === 'teacher' || role === 'secondary_teacher' || role === 'form_teacher') {
      this.api.academicMyScope(sessionId, reportingPeriodId).subscribe({
        next: (scope) => {
          const seen = new Set<string>();
          const classes = [...scope.subjects, ...scope.classOverviews]
            .filter((item) => {
              if (seen.has(item.classId)) return false;
              seen.add(item.classId);
              return true;
            })
            .map((item) => ({
              id: item.classId,
              name: item.className,
              sectionId: '',
              sectionLabel: '',
              subsystem: '',
              level: item.level,
              studentCount: 0,
              teacherCount: 0,
            }));
          this.classes.set(classes);
          this.classOverviewIds.set([...new Set(scope.classOverviews.map((item) => item.classId))]);
          // A teacher can arrive with the default report-card mode before the
          // asynchronous scope response proves that no class overview is
          // available. Keep the active mode aligned with the only visible tab
          // so the grade-entry empty state (and its setup guidance) is shown.
          if (!this.canUseClassOverview() && this.canUseGradeEntry() && this.mode() !== 'grade-entry') this.setMode('grade-entry');
          afterLoad?.();
        },
        error: () => {
          this.classes.set([]);
          this.classOverviewIds.set([]);
          if (this.canUseGradeEntry() && this.mode() !== 'grade-entry') this.setMode('grade-entry');
          afterLoad?.();
        },
      });
      return;
    }
    this.setupApi.listClasses().subscribe({
      next: (classes) => { this.classes.set(classes); this.classOverviewIds.set(classes.map((item) => item.id)); afterLoad?.(); },
      error: () => { this.classes.set([]); this.classOverviewIds.set([]); afterLoad?.(); },
    });
  }

  constructor() {
    const requestedMode = this.route.snapshot.queryParamMap.get('mode') as Mode | null;
    const requestedClassId = this.route.snapshot.queryParamMap.get('classId');
    const requestedPeriodId = this.route.snapshot.queryParamMap.get('periodId');
    const requestedSubjectCode = this.route.snapshot.queryParamMap.get('subjectCode');
    const teacherScoped = ['teacher', 'secondary_teacher', 'form_teacher'].includes(this.auth.user()?.role ?? '');
    if (requestedSubjectCode) this.selectedGradeSubjectCode.set(requestedSubjectCode.toUpperCase());
    if (requestedMode && ['bulletin', 'grade-entry', 'inputs', 'pv', 'overview', 'batch'].includes(requestedMode)) this.mode.set(requestedMode);
    if (!teacherScoped) this.loadClasses();
    this.foundationApi.currentSession().subscribe({
      next: (s) => {
        this.academicSessionId.set(s.id);
        this.academicSessionCode.set(s.code || s.label);
        // A class can only be picked after the session is known, but recover
        // safely if an earlier page state or a route restored one first.
        if (this.selectedClass()) this.onClassChange(this.selectedClass());
        this.foundationApi.reportingDependencies(s.id).subscribe({ next: (rows) => this.reportingDependencies.set(rows), error: () => this.reportingDependencies.set([]) });
        this.foundationApi.reportingPeriods(s.id).subscribe({
        next: (periods) => {
          const readablePeriods = periods.map((p) => ({ ...p, label: cleanDisplay(p.label) }));
          this.reportingPeriods.set(readablePeriods);
          const first = readablePeriods.find((p) => p.id === requestedPeriodId && (this.mode() !== 'grade-entry' || p.periodType === 'SEQUENCE'))
            ?? readablePeriods.find((p) => p.code === 'S1') ?? readablePeriods[0];
          if (first) { this.selectedReportingPeriodId.set(first.id); this.sequence.set(this.periodSequence(first)); }
          const openRequestedClass = () => {
            const klass = this.classes().find((c) => c.id === requestedClassId);
            if (klass) this.onClassChange(klass.name, !!requestedSubjectCode);
          };
          if (teacherScoped) this.loadClasses(s.id, first?.id, openRequestedClass);
          else openRequestedClass();
        },
        error: () => this.reportingPeriods.set([]),
        });
      },
      error: () => this.reportingPeriods.set([]),
    });
  }

  protected appr(mark: number | null): string {
    return mark == null ? (this.fr() ? '—' : '—') : appreciation(mark, this.fr());
  }

  protected formatMark(mark: number | null | undefined): string {
    return formatAcademicMark(mark);
  }

  protected markClass(mark: number | null | undefined): string {
    if (mark == null) return 'bg-slate-100 text-mute';
    return mark < 10 ? 'bg-rose-50 text-rose-700' : mark < 14 ? 'bg-slate-50 text-ink' : 'bg-emerald-50 text-emerald-700';
  }

  protected bulletinTitle(b: BulletinView): string {
    return academicBulletinTitle(b, this.fr());
  }

  protected isComputedBulletin(b: BulletinView): boolean {
    return b.product === 'TERM' || b.product === 'ANNUAL' || b.reportingPeriodType === 'TERM_RESULT' || b.reportingPeriodType === 'ANNUAL_RESULT';
  }

  protected periodColumns(b: BulletinView): string[] {
    return computedPeriodCodes(b.lines);
  }

  protected periodMark(line: BulletinView['lines'][number], code: string): number | null {
    return line.periodMarks?.find((mark) => mark.periodCode === code)?.mark ?? null;
  }

  protected setMode(m: Mode): void {
    if (m === 'grade-entry' && !this.canUseGradeEntry()) {
      m = this.canUseClassOverview() ? 'bulletin' : (this.tabs()[0]?.id as Mode ?? 'bulletin');
    }
    if (!this.canUseClassOverview() && this.canUseGradeEntry() && m !== 'grade-entry') m = 'grade-entry';
    if (m === 'grade-entry' && this.reportingPeriods().find((p) => p.id === this.selectedReportingPeriodId())?.periodType !== 'SEQUENCE') {
      const firstSequence = this.sequenceReportingPeriods()[0];
      if (firstSequence) this.selectedReportingPeriodId.set(firstSequence.id);
    }
    this.mode.set(m);
    this.notice.set(null);
    this.gradeEntryError.set(null);
    this.bulkBulletins.set([]);
    if (m === 'grade-entry' && this.selectedClassId() && this.selectedReportingPeriodId()) this.loadGradeEntry();
    if (m === 'inputs' && this.selectedClassId() && this.selectedReportingPeriodId()) this.loadReportInputs();
    if (m === 'batch' && this.selectedClassId() && this.selectedReportingPeriodId()) this.loadBatchJobs();
    if ((m === 'pv' || m === 'overview') && this.selectedClassId() && this.selectedReportingPeriodId()) this.loadPv();
  }

  protected onClassChange(name: string, preserveSubjectCode = false): void {
    this.notice.set(null);
    this.gradeEntryError.set(null);
    this.selectedClass.set(name);
    this.selectedClassId.set(this.classes().find((c) => c.name === name)?.id ?? '');
    if (!this.canUseClassOverview() && this.canUseGradeEntry() && this.mode() !== 'grade-entry') this.mode.set('grade-entry');
    this.selectedStudentId.set('');
    this.clearBulletinState();
    this.pv.set(null);
    this.bulkBulletins.set([]);
    this.gradeEntryRequestId++;
    this.gradeEntry.set(null);
    this.gradeEntryBaseline = null;
    this.gradeMarkErrors.set({});
    this.dismissGradeSaveFailure();
    this.reportInputs.set(null);
    this.inputDrafts.set({});
    if (!preserveSubjectCode) this.selectedGradeSubjectCode.set('');
    this.studentQuery.set('');
    this.classStudents.set([]);
    this.classMasterName.set('');
    this.batchJob.set(null); this.batchJobs.set([]); this.batchItems.set([]);
    if (!name) return;
    const sessionId = this.academicSessionId();
    const classId = this.selectedClassId();
    if (!sessionId || !classId) return;
    const requestKey = `${sessionId}:${classId}`;
    this.rosterRequestKey = requestKey;
    this.studentApi.listRoster(sessionId, classId).subscribe({
      next: (r) => {
        if (this.rosterRequestKey === requestKey && this.academicSessionId() === sessionId && this.selectedClassId() === classId) {
          this.classStudents.set(r);
        }
      },
      error: (e) => {
        if (this.rosterRequestKey === requestKey) {
          this.classStudents.set([]);
          this.notice.set({ ok: false, text: this.explainError(e) });
        }
      },
    });
    this.setupApi.curriculum(sessionId, classId).subscribe({
      next: (curriculum) => {
        if (this.academicSessionId() === sessionId && this.selectedClassId() === classId)
          this.classMasterName.set(curriculum.homeroomTeacher?.employeeName ?? '');
      },
      error: () => this.classMasterName.set(''),
    });
    if (this.mode() === 'pv' || this.mode() === 'overview') this.loadPv();
    if (this.mode() === 'grade-entry') this.loadGradeEntry();
    if (this.mode() === 'inputs') this.loadReportInputs();
    if (this.mode() === 'batch') this.loadBatchJobs();
  }

  protected onStudentChange(id: string): void {
    this.clearBulletinState();
    this.selectedStudentId.set(id);
    this.bulkBulletins.set([]);
    if (!id) return;
    if (!this.classStudents().some((student) => student.id === id)) {
      this.selectedStudentId.set('');
      this.notice.set({ ok: false, text: this.fr()
        ? 'Cet élève n’est pas inscrit activement dans la classe et la session sélectionnées.'
        : 'This student is not actively enrolled in the selected class and session.' });
      return;
    }
    this.photoApi.load('students', id).subscribe((url) => {
      if (this.selectedStudentId() === id) this.studentPhotoUrl.set(url);
    });
    this.loadBulletin();
  }

  protected onReportingPeriodChange(id: string): void {
    const selected = this.reportingPeriods().find((p) => p.id === id);
    if (this.mode() === 'grade-entry' && selected && selected.periodType !== 'SEQUENCE') return;
    this.notice.set(null);
    this.gradeEntryError.set(null);
    this.gradeEntryRequestId++;
    this.selectedReportingPeriodId.set(id);
    this.clearBulletinState();
    this.pv.set(null);
    this.bulkBulletins.set([]);
    const period = selected;
    if (period) this.sequence.set(this.periodSequence(period));
    if (this.mode() === 'bulletin' && this.selectedStudentId()) this.loadBulletin();
    if (this.mode() === 'grade-entry' && this.selectedClassId()) this.loadGradeEntry();
    if (this.mode() === 'inputs' && this.selectedClassId()) this.loadReportInputs();
    if (this.mode() === 'batch' && this.selectedClassId()) this.loadBatchJobs();
    if ((this.mode() === 'pv' || this.mode() === 'overview') && this.selectedClassId()) this.loadPv();
  }

  private loadBatchJobs(): void {
    const classId = this.selectedClassId(); const periodId = this.selectedReportingPeriodId();
    if (!classId || !periodId) { this.batchJobs.set([]); this.batchJob.set(null); this.batchItems.set([]); return; }
    this.api.bulletinBatchJobs(classId, periodId).subscribe({
      next: (jobs) => {
        this.batchJobs.set(jobs);
        const current = this.batchJob();
        const selected = current ? jobs.find((job) => job.id === current.id) : jobs[0];
        if (selected) this.selectBatchJob(selected);
        else { this.batchJob.set(null); this.batchItems.set([]); }
      },
      error: (e) => this.fail(e),
    });
  }

  protected selectBatchJob(job: BulletinBatchJobView): void {
    this.batchJob.set(job);
    this.api.bulletinBatchJobItems(job.id).subscribe({ next: (items) => this.batchItems.set(items), error: (e) => this.fail(e) });
    if (job.status === 'QUEUED' || job.status === 'RUNNING') this.pollBatch(job.id);
  }

  protected startBatchGeneration(): void {
    const classId = this.selectedClassId(); const periodId = this.selectedReportingPeriodId();
    if (!classId || !periodId || this.batchBusy()) return;
    this.batchBusy.set(true);
    this.api.createBulletinBatchJob({ classId, reportingPeriodId: periodId, locale: this.fr() ? 'fr' : 'en' }).subscribe({
      next: (job) => { this.batchBusy.set(false); this.batchJob.set(job); this.loadBatchJobs(); this.pollBatch(job.id); this.notice.set({ ok: true, text: this.fr() ? 'Document de classe en préparation. Attendez « Terminé », puis téléchargez le PDF unique.' : 'Class document is being prepared. Wait for “Completed”, then download the single PDF.' }); },
      error: (e) => { this.batchBusy.set(false); this.fail(e); },
    });
  }

  protected retryBatch(job: BulletinBatchJobView): void {
    if (this.batchBusy()) return;
    this.batchBusy.set(true);
    this.api.retryBulletinBatchJob(job.id).subscribe({
      next: (updated) => { this.batchBusy.set(false); this.batchJob.set(updated); this.loadBatchJobs(); this.pollBatch(updated.id); this.notice.set({ ok: true, text: this.fr() ? 'Les lignes bloquées ou en erreur sont relancées.' : 'Blocked and failed rows were queued again.' }); },
      error: (e) => { this.batchBusy.set(false); this.fail(e); },
    });
  }

  protected downloadBatchArchive(job: BulletinBatchJobView): void {
    this.api.downloadBulletinBatchJob(job.id).subscribe({
      next: (blob) => { const url = URL.createObjectURL(blob); const anchor = window.document.createElement('a'); anchor.href = url; anchor.download = `bulletin-batch-${job.id}.zip`; anchor.click(); setTimeout(() => URL.revokeObjectURL(url), 1000); },
      error: (e) => this.fail(e),
    });
  }

  protected downloadBatchClassPdf(job: BulletinBatchJobView): void {
    this.api.downloadBulletinBatchClassPdf(job.id).subscribe({
      next: (blob) => { const url = URL.createObjectURL(blob); const anchor = window.document.createElement('a'); anchor.href = url; anchor.download = `bulletins-classe-${job.id}.pdf`; anchor.click(); setTimeout(() => URL.revokeObjectURL(url), 1000); },
      error: (e) => this.fail(e),
    });
  }

  private pollBatch(id: string): void {
    if (this.batchPollId === id) return;
    this.batchPollId = id;
    window.setTimeout(() => this.api.bulletinBatchJob(id).subscribe({
      next: (job) => {
        if (this.batchPollId === id) this.batchPollId = null;
        if (this.batchJob()?.id !== id) return;
        this.batchJob.set(job);
        this.api.bulletinBatchJobItems(id).subscribe({ next: (items) => this.batchItems.set(items), error: (e) => this.fail(e) });
        if (job.status === 'QUEUED' || job.status === 'RUNNING') this.pollBatch(id);
        else this.loadBatchJobs();
      },
      error: (e) => { if (this.batchPollId === id) this.batchPollId = null; this.fail(e); },
    }), 1200);
  }

  protected batchStatusLabel(status: BulletinBatchJobView['status']): string {
    if (!this.fr()) return ({ QUEUED: 'Queued', RUNNING: 'Running', COMPLETED: 'Completed', COMPLETED_ERRORS: 'Completed with issues', FAILED: 'Failed' } as any)[status] ?? status;
    return ({ QUEUED: 'En attente', RUNNING: 'En cours', COMPLETED: 'Terminé', COMPLETED_ERRORS: 'Terminé avec alertes', FAILED: 'Échec' } as any)[status] ?? status;
  }
  protected batchStatusClass(status: BulletinBatchJobView['status']): string {
    return status === 'COMPLETED' ? 'bg-emerald-100 text-emerald-700' : status === 'FAILED' ? 'bg-rose-100 text-rose-700' : status === 'COMPLETED_ERRORS' ? 'bg-amber-100 text-amber-800' : 'bg-blue-100 text-blue-700';
  }
  protected batchItemStatusLabel(status: BulletinBatchItemView['status']): string {
    if (!this.fr()) return ({ QUEUED: 'Queued', RUNNING: 'Running', PUBLISHED: 'Published', BLOCKED: 'Blocked', ERROR: 'Error' } as any)[status] ?? status;
    return ({ QUEUED: 'En attente', RUNNING: 'En cours', PUBLISHED: 'Exporté', BLOCKED: 'Bloqué', ERROR: 'Erreur' } as any)[status] ?? status;
  }
  protected batchItemStatusClass(status: BulletinBatchItemView['status']): string {
    return status === 'PUBLISHED' ? 'bg-emerald-100 text-emerald-700' : status === 'ERROR' ? 'bg-rose-100 text-rose-700' : status === 'BLOCKED' ? 'bg-amber-100 text-amber-800' : 'bg-slate-100 text-slate-700';
  }

  protected onGradeSubjectChange(code: string): void {
    this.notice.set(null);
    this.gradeEntryError.set(null);
    this.selectedGradeSubjectCode.set(code);
    this.loadGradeEntry(code);
  }

  protected gradePacketStatusLabel(status: GradeEntryView['packetStatus']): string {
    if (!this.fr()) return ({ DRAFT: 'Draft — to complete', SUBMITTED: 'Saved — ready for report cards', RETURNED: 'Reopened for correction', ACCEPTED: 'Saved — ready for report cards', LOCKED: 'Locked' } as any)[status] ?? status;
    return ({ DRAFT: 'Brouillon — à compléter', SUBMITTED: 'Enregistrée — prête pour les bulletins', RETURNED: 'Rouverte pour correction', ACCEPTED: 'Enregistrée — prête pour les bulletins', LOCKED: 'Verrouillée' } as any)[status] ?? status;
  }

  protected gradeBlockerLabel(blocker: string): string {
    const readable = cleanDisplay(blocker);
    return readable.replace(' · ', ' — ');
  }

  /** Keep API blocker codes stable while presenting actionable staff-facing text. */
  protected bulletinBlockerLabel(blocker: string, bulletin?: BulletinView): string {
    const raw = cleanDisplay(blocker).trim();
    const parts = raw.split(':');
    const code = parts.at(-1)?.toUpperCase() ?? raw.toUpperCase();
    const subjectCode = parts.length > 1 ? parts[0].toUpperCase() : '';
    const subject = bulletin?.lines.find((line) => line.subjectCode.toUpperCase() === subjectCode);
    const subjectLabel = subject ? this.display(subject.subjectLabel) : (this.fr() ? 'Cette matière' : 'This subject');
    if (code === 'MISSING') {
      return this.fr()
        ? `${subjectLabel} : saisissez la note obligatoire ou choisissez « Absent » / « Dispensé ».`
        : `${subjectLabel}: enter the required mark or choose “Absent” / “Exempt”.`;
    }
    if (code === 'REMARK_REQUIRED') {
      return this.fr()
        ? `${subjectLabel} : ajoutez l’appréciation obligatoire de l’enseignant.`
        : `${subjectLabel}: add the teacher’s required comment.`;
    }
    if (code === 'NO_ASSESSMENT') {
      return this.fr()
        ? `${subjectLabel} : configurez au moins une évaluation avant de publier le bulletin.`
        : `${subjectLabel}: configure at least one assessment before publishing the report card.`;
    }
    const labels: Record<string, [string, string]> = {
      PUBLISHED_ANNUAL_REQUIRED: ['Publiez d’abord le bulletin annuel requis.', 'Publish the required annual report card first.'],
      COUNCIL_APPROVAL_REQUIRED: ['Faites approuver les éléments par le conseil de classe.', 'Have the class-council inputs approved.'],
      ATTENDANCE_REQUIRED: ['Finalisez les appels requis avant de publier.', 'Finalize the required attendance calls before publishing.'],
    };
    const message = labels[code];
    return message ? (this.fr() ? message[0] : message[1]) : (this.fr()
      ? 'Complétez l’information indiquée avant de publier le bulletin.'
      : 'Complete the indicated information before publishing the report card.');
  }

  protected gradeSubjectLabel(subject: GradeEntrySubject): string {
    return this.display(this.fr() ? subject.label : (subject.labelEn || subject.label));
  }

  protected gradeEntrySubjectLabel(entry: GradeEntryView): string {
    return this.display(this.fr() ? entry.subjectLabel : (entry.subjectLabelEn || entry.subjectLabel));
  }

  protected gradeSheetComplete(entry: GradeEntryView): boolean {
    return entry.totalStudents > 0 && entry.assessments.length > 0
      && entry.blockers.length === 0 && this.gradeMarkErrorCount() === 0;
  }

  protected gradeAssessmentLabel(entry: GradeEntryView, assessment: GradeEntryView['assessments'][number]): string {
    if (entry.assessments.length === 1) return this.gradeEntrySubjectLabel(entry);
    return this.display(assessment.label) || assessment.code;
  }

  protected loadGradeEntry(subjectCode?: string): void {
    if (!this.canUseGradeEntry()) { this.gradeEntry.set(null); this.gradeEntryBaseline = null; this.gradeMarkErrors.set({}); return; }
    const classId = this.selectedClassId(); const periodId = this.selectedReportingPeriodId();
    if (!classId || !periodId) { this.gradeEntry.set(null); this.gradeEntryBaseline = null; this.gradeMarkErrors.set({}); return; }
    const requestId = ++this.gradeEntryRequestId;
    const requestedSubjectCode = subjectCode || this.selectedGradeSubjectCode() || undefined;
    this.gradeEntryError.set(null);
    this.api.gradeEntry(periodId, classId, requestedSubjectCode).subscribe({
      next: (entry) => { if (requestId !== this.gradeEntryRequestId || this.selectedClassId() !== classId || this.selectedReportingPeriodId() !== periodId) return; this.setLoadedGradeEntry(entry); this.gradeEntryError.set(null); this.selectedGradeSubjectCode.set(entry.subjectCode); },
      error: (e) => { if (requestId !== this.gradeEntryRequestId || this.selectedClassId() !== classId || this.selectedReportingPeriodId() !== periodId) return; this.gradeEntry.set(null); this.gradeEntryBaseline = null; this.gradeMarkErrors.set({}); this.gradeEntryError.set(this.explainError(e, 'grade-entry')); },
    });
  }

  private loadReportInputs(): void {
    const classId = this.selectedClassId(); const periodId = this.selectedReportingPeriodId();
    if (!classId || !periodId) { this.reportInputs.set(null); this.inputDrafts.set({}); return; }
    this.api.reportCardInputs(periodId, classId).subscribe({
      next: (view) => this.applyReportInputs(view, true),
      error: (e) => { this.reportInputs.set(null); this.fail(e); },
    });
  }

  protected inputDraft(studentId: string): ReportCardInputUpsert {
    return this.inputDrafts()[studentId] ?? {
      reportingPeriodId: this.selectedReportingPeriodId(), classId: this.selectedClassId(), studentId,
      justifiedAbsenceHours: 0, unjustifiedAbsenceHours: 0, lateMinutes: 0, reason: '', evidenceReference: null,
      workWarning: false, workBlame: false, conductWarning: false, conductBlame: false,
      honorRoll: false, encouragement: false, congratulations: false, exclusionDays: 0,
      decisionCode: null, councilObservation: null,
    };
  }

  protected updateInput(studentId: string, patch: Partial<ReportCardInputUpsert>): void {
    this.inputDrafts.update((all) => ({ ...all, [studentId]: { ...this.inputDraft(studentId), ...patch } }));
  }

  protected toggleReportInput(studentId: string): void {
    this.expandedInputStudentId.update((current) => current === studentId ? null : studentId);
  }

  protected hasInputCorrection(studentId: string): boolean {
    return hasAttendanceCorrection(this.inputDraft(studentId));
  }

  protected correctionReasonMissing(studentId: string): boolean {
    return this.hasInputCorrection(studentId) && !this.inputDraft(studentId).reason.trim();
  }

  protected formatAttendanceAmount(value: number | null | undefined): string {
    const amount = Number(value ?? 0);
    return Number.isInteger(amount) ? String(amount) : amount.toFixed(2).replace(/0+$/, '').replace(/\.$/, '');
  }

  protected attendanceWindowInvalid(inputs: ReportCardInputsView): boolean {
    const start = this.attendanceWindowStart(); const end = this.attendanceWindowEnd();
    return !start || !end || start > end
      || start < inputs.reportingPeriodStartDate || end > inputs.reportingPeriodEndDate;
  }

  protected attendanceWindowChanged(inputs: ReportCardInputsView): boolean {
    return this.attendanceWindowStart() !== inputs.attendanceStartDate
      || this.attendanceWindowEnd() !== inputs.attendanceEndDate;
  }

  protected saveAttendanceWindow(inputs: ReportCardInputsView): void {
    if (this.attendanceWindowInvalid(inputs)) {
      this.notice.set({ ok: false, text: this.fr()
        ? 'Choisissez une plage valide à l’intérieur des dates de la séquence.'
        : 'Choose a valid range inside the sequence dates.' });
      return;
    }
    this.attendanceWindowBusy.set(true);
    this.api.updateAttendanceWindow({
      reportingPeriodId: inputs.reportingPeriodId,
      classId: inputs.classId,
      startDate: this.attendanceWindowStart(),
      endDate: this.attendanceWindowEnd(),
      reportingPeriodVersion: inputs.reportingPeriodVersion,
    }).subscribe({
      next: (view) => {
        this.attendanceWindowBusy.set(false);
        this.applyReportInputs(view, true);
        this.notice.set({ ok: true, text: this.fr()
          ? 'Plage d’assiduité enregistrée. Les totaux et les prochains bulletins utilisent maintenant ces dates.'
          : 'Attendance range saved. Totals and future report cards now use these dates.' });
      },
      error: (e) => { this.attendanceWindowBusy.set(false); this.fail(e); },
    });
  }

  protected useFullSequenceAttendanceWindow(inputs: ReportCardInputsView): void {
    this.attendanceWindowStart.set(inputs.reportingPeriodStartDate);
    this.attendanceWindowEnd.set(inputs.reportingPeriodEndDate);
    this.saveAttendanceWindow(inputs);
  }

  protected saveReportInput(row: ReportCardInputRow): void {
    if (this.correctionReasonMissing(row.studentId)) {
      this.notice.set({ ok: false, text: this.fr() ? 'Ajoutez un motif pour la correction d’assiduité.' : 'Add a reason for the attendance correction.' });
      return;
    }
    this.inputBusy.set(row.studentId);
    this.api.saveReportCardInputs(this.inputDraft(row.studentId)).subscribe({
      next: (view) => { this.inputBusy.set(null); this.applyReportInputs(view, false); this.notice.set({ ok: true, text: this.fr() ? 'Assiduité et fiche du conseil enregistrées.' : 'Attendance and council inputs saved.' }); },
      error: (e) => { this.inputBusy.set(null); this.fail(e); },
    });
  }

  protected submitReportInput(row: ReportCardInputRow): void {
    if (this.correctionReasonMissing(row.studentId)) {
      this.notice.set({ ok: false, text: this.fr() ? 'Ajoutez un motif pour la correction d’assiduité.' : 'Add a reason for the attendance correction.' });
      return;
    }
    this.inputBusy.set(row.studentId);
    this.api.saveReportCardInputs(this.inputDraft(row.studentId)).pipe(
      switchMap(() => this.api.submitReportCardInput(row.studentId, this.selectedReportingPeriodId(), this.selectedClassId())),
    ).subscribe({
      next: (view) => { this.inputBusy.set(null); this.applyReportInputs(view, false); this.notice.set({ ok: true, text: this.fr() ? 'Fiche enregistrée et soumise à la revue.' : 'Input sheet saved and submitted for review.' }); },
      error: (e) => { this.inputBusy.set(null); this.fail(e); },
    });
  }

  protected requestInputReview(row: ReportCardInputRow, action: 'APPROVE' | 'RETURN' | 'REJECT'): void {
    this.inputReviewTarget.set({ row, action });
    this.inputReviewReason = action === 'APPROVE' ? (this.fr() ? 'Contrôle effectué par la direction.' : 'Reviewed by management.') : '';
  }
  protected cancelInputReview(): void { this.inputReviewTarget.set(null); this.inputReviewReason = ''; }
  protected confirmInputReview(): void {
    const target = this.inputReviewTarget(); if (!target) return;
    if (target.action !== 'APPROVE' && !this.inputReviewReason.trim()) return;
    this.inputBusy.set(target.row.studentId);
    this.api.reviewReportCardInput(target.row.studentId, {
      reportingPeriodId: this.selectedReportingPeriodId(), classId: this.selectedClassId(), action: target.action,
      reason: this.inputReviewReason.trim(), attendanceVersion: target.row.attendanceAdjustment?.version,
      conductVersion: target.row.conduct?.version,
    }).subscribe({
      next: (view) => { this.inputBusy.set(null); this.cancelInputReview(); this.applyReportInputs(view, false); this.notice.set({ ok: true, text: this.fr() ? 'Revue enregistrée et bulletin invalidé si nécessaire.' : 'Review recorded; affected snapshots were invalidated if necessary.' }); },
      error: (e) => { this.inputBusy.set(null); this.fail(e); },
    });
  }

  private cleanReportInputs(view: ReportCardInputsView): ReportCardInputsView {
    return { ...view, className: cleanDisplay(view.className), reportingPeriodLabel: cleanDisplay(view.reportingPeriodLabel) };
  }

  private applyReportInputs(view: ReportCardInputsView, syncWindow: boolean): void {
    const readableView = this.cleanReportInputs(view);
    this.reportInputs.set(readableView);
    this.rebuildInputDrafts(readableView);
    if (syncWindow) {
      this.attendanceWindowStart.set(readableView.attendanceStartDate);
      this.attendanceWindowEnd.set(readableView.attendanceEndDate);
      this.expandedInputStudentId.set(null);
    }
  }

  private rebuildInputDrafts(view: ReportCardInputsView): void {
    const drafts: Record<string, ReportCardInputUpsert> = {};
    for (const row of view.rows) {
      const a = row.attendanceAdjustment; const c = row.conduct;
      drafts[row.studentId] = { reportingPeriodId: view.reportingPeriodId, classId: view.classId, studentId: row.studentId,
        justifiedAbsenceHours: a?.justifiedAbsenceHours ?? 0, unjustifiedAbsenceHours: a?.unjustifiedAbsenceHours ?? 0, lateMinutes: a?.lateMinutes ?? 0,
        reason: a?.reason ?? '', evidenceReference: a?.evidenceReference ?? null,
        workWarning: c?.workWarning ?? false, workBlame: c?.workBlame ?? false, conductWarning: c?.conductWarning ?? false, conductBlame: c?.conductBlame ?? false,
        honorRoll: c?.honorRoll ?? false, encouragement: c?.encouragement ?? false, congratulations: c?.congratulations ?? false, exclusionDays: c?.exclusionDays ?? 0,
        decisionCode: c?.decisionCode ?? null, councilObservation: c?.councilObservation ?? null, attendanceVersion: a?.version, conductVersion: c?.version };
    }
    this.inputDrafts.set(drafts);
  }

  private updateGradeEntry(mutator: (entry: GradeEntryView) => GradeEntryView): void {
    const current = this.gradeEntry(); if (current) this.gradeEntry.set(this.refreshGradeProgress(mutator(current)));
  }

  private refreshGradeProgress(entry: GradeEntryView): GradeEntryView {
    if (!entry.assessments.length) {
      return { ...entry, completedStudents: 0, blockers: [this.fr() ? 'Aucune évaluation n’est configurée pour cette matière.' : 'No assessment is configured for this subject.'] };
    }
    const subject = entry.availableSubjects.find((item) => item.code.toUpperCase() === entry.subjectCode.toUpperCase());
    const blockers: string[] = [];
    const complete = entry.students.filter((row) => {
      let ok = true;
      entry.assessments.forEach((assessment, index) => {
        const cell = row.values[index];
        const invalidMark = !!cell && !!this.gradeMarkValidationMessage(cell.mark, cell.valueStatus, assessment.maxScore);
        if (assessment.mandatory && (!cell || !['SCORED', 'ABSENT', 'EXEMPT'].includes(cell.valueStatus) || invalidMark)) {
          ok = false;
          blockers.push(`${row.studentName} · ${this.gradeAssessmentLabel(entry, assessment)}`);
        }
      });
      if (subject?.remarkRequired && !row.comment?.trim()) {
        ok = false;
        blockers.push(`${row.studentName} · ${this.fr() ? 'Appréciation obligatoire' : 'Required comment'}`);
      }
      return ok;
    }).length;
    return { ...entry, completedStudents: complete, blockers: blockers.length > 12 ? [...blockers.slice(0, 12), this.fr() ? `… et ${blockers.length - 12} autre(s)` : `… and ${blockers.length - 12} more`] : blockers };
  }

  protected updateGradeMark(studentId: string, index: number, raw: unknown): void {
    const value = raw === '' || raw == null ? null : Number(raw);
    const entry = this.gradeEntry();
    const assessment = entry?.assessments[index];
    const mark = Number.isFinite(value) ? value : null;
    this.updateGradeEntry((current) => ({ ...current, students: current.students.map((row) => row.studentId !== studentId ? row : ({ ...row, values: row.values.map((cell, i) => i === index ? { ...cell, mark, valueStatus: mark == null ? 'MISSING' : 'SCORED' } : cell) })) }));
    if (assessment) this.setGradeMarkError(studentId, assessment.id, this.gradeMarkValidationMessage(mark, mark == null ? 'MISSING' : 'SCORED', assessment.maxScore));
  }

  protected updateGradeStatus(studentId: string, index: number, status: string): void {
    const entry = this.gradeEntry();
    const assessment = entry?.assessments[index];
    const existing = entry?.students.find((row) => row.studentId === studentId)?.values[index];
    const mark = status === 'SCORED' ? existing?.mark ?? null : null;
    this.updateGradeEntry((current) => ({ ...current, students: current.students.map((row) => row.studentId !== studentId ? row : ({ ...row, values: row.values.map((cell, i) => i === index ? { ...cell, mark, valueStatus: status as any } : cell) })) }));
    if (assessment) this.setGradeMarkError(studentId, assessment.id, this.gradeMarkValidationMessage(mark, status, assessment.maxScore));
  }

  protected gradeMarkError(studentId: string, assessmentId: string): string | null {
    return this.gradeMarkErrors()[this.gradeMarkErrorKey(studentId, assessmentId)] ?? null;
  }

  private gradeMarkErrorKey(studentId: string, assessmentId: string): string { return `${studentId}:${assessmentId}`; }

  private setGradeMarkError(studentId: string, assessmentId: string, error: string | null): void {
    const key = this.gradeMarkErrorKey(studentId, assessmentId);
    this.gradeMarkErrors.update((errors) => {
      if (!error && !errors[key]) return errors;
      const next = { ...errors };
      if (error) next[key] = error; else delete next[key];
      return next;
    });
  }

  private gradeMarkValidationMessage(mark: number | null, status: string, maxScore: number): string | null {
    if (status !== 'SCORED') return null;
    if (mark == null || !Number.isFinite(mark)) return this.fr()
      ? 'Saisissez une note ou choisissez Absent / Dispensé.'
      : 'Enter a mark or choose Absent / Exempt.';
    if (mark < 0 || mark > maxScore) return this.fr()
      ? `La note doit être comprise entre 0 et ${maxScore}.`
      : `The mark must be between 0 and ${maxScore}.`;
    return null;
  }

  private rebuildGradeMarkErrors(entry: GradeEntryView): void {
    const errors: Record<string, string> = {};
    for (const row of entry.students) {
      row.values.forEach((cell, index) => {
        const assessment = entry.assessments[index];
        if (!assessment) return;
        const error = this.gradeMarkValidationMessage(cell.mark, cell.valueStatus, assessment.maxScore);
        if (error) errors[this.gradeMarkErrorKey(row.studentId, cell.assessmentId)] = error;
      });
    }
    this.gradeMarkErrors.set(errors);
  }

  protected updateGradeComment(studentId: string, comment: string): void {
    this.updateGradeEntry((entry) => ({ ...entry, students: entry.students.map((row) => row.studentId === studentId ? { ...row, comment } : row) }));
  }

  protected saveGradeEntry(afterSave?: () => void): void {
    const entry = this.gradeEntry(); if (!entry || this.gradeBusy()) return;
    if (this.gradeMarkErrorCount() > 0) return;
    this.dismissGradeSaveFailure();
    this.saveGradeEntryAttempt(entry, afterSave, false);
  }

  protected retryGradeSave(): void {
    this.dismissGradeSaveFailure();
    this.saveGradeEntry();
  }

  protected dismissGradeSaveFailure(): void { this.gradeSaveFailure.set(null); }

  private saveGradeEntryAttempt(entry: GradeEntryView, afterSave?: () => void, retriedAfterRefresh = false): void {
    this.gradeBusy.set(true);
    this.gradeSaveBusy.set(true);
    this.dismissGradeSaveNotice();
    this.api.saveGradeEntry({ reportingPeriodId: entry.reportingPeriodId, classId: entry.classId, subjectCode: entry.subjectCode, packetVersion: entry.packetVersion, students: entry.students.map((row) => ({ studentId: row.studentId, comment: row.comment, values: row.values.map((cell) => ({ assessmentId: cell.assessmentId, mark: cell.mark, valueStatus: cell.valueStatus, version: cell.version })) })) }).subscribe({
      next: (updated) => { this.setLoadedGradeEntry(updated); this.selectedGradeSubjectCode.set(updated.subjectCode); this.gradeBusy.set(false); this.gradeSaveBusy.set(false); this.showGradeSaveNotice(updated.packetStatus === 'ACCEPTED' ? (this.fr() ? 'Notes enregistrées. Elles sont prêtes pour les bulletins.' : 'Grades saved. They are ready for report cards.') : (this.fr() ? 'Brouillon enregistré. Vous pouvez continuer plus tard.' : 'Draft saved. You can continue later.')); afterSave?.(); },
      error: (e) => {
        if (this.applyServerGradeMarkErrors(e)) {
          this.gradeBusy.set(false);
          this.gradeSaveBusy.set(false);
          return;
        }
        if (!retriedAfterRefresh && this.isStaleGradeEntrySave(e)) {
          this.refreshAndRetryGradeEntrySave(entry, afterSave);
          return;
        }
        this.gradeBusy.set(false);
        this.gradeSaveBusy.set(false);
        this.showGradeSaveFailure(this.explainError(e, 'grade-entry'));
      },
    });
  }

  /**
   * A teacher can spend a long time entering a whole class. If management has
   * only changed the sheet workflow while that happens, safely carry the
   * teacher's edits onto the newest server version and retry once. If another
   * person changed the same mark, stop rather than silently overwriting it.
   */
  private refreshAndRetryGradeEntrySave(draft: GradeEntryView, afterSave?: () => void): void {
    this.api.gradeEntry(draft.reportingPeriodId, draft.classId, draft.subjectCode).subscribe({
      next: (latest) => {
        const merged = this.mergeGradeEntryAfterStaleSave(draft, latest);
        if (!merged) {
          this.gradeBusy.set(false);
          this.gradeSaveBusy.set(false);
          this.gradeEntry.set(draft);
          this.showGradeSaveFailure(this.fr()
            ? 'Cette feuille a aussi été modifiée pour au moins une des mêmes notes. Rien n’a été écrasé : gardez cette page ouverte et contactez la direction pour décider quelles notes conserver.'
            : 'This sheet was also changed for at least one of the same marks. Nothing was overwritten: keep this page open and contact management to decide which marks to keep.');
          return;
        }
        const preparedLatest = this.refreshGradeProgress(latest);
        this.gradeEntryBaseline = preparedLatest;
        this.gradeEntry.set(merged);
        this.saveGradeEntryAttempt(merged, afterSave, true);
      },
      error: (e) => {
        this.gradeBusy.set(false);
        this.gradeSaveBusy.set(false);
        this.showGradeSaveFailure(this.explainError(e, 'grade-entry'));
      },
    });
  }

  private mergeGradeEntryAfterStaleSave(draft: GradeEntryView, latest: GradeEntryView): GradeEntryView | null {
    const baseline = this.gradeEntryBaseline;
    if (!baseline || baseline.reportingPeriodId !== draft.reportingPeriodId || baseline.classId !== draft.classId
      || baseline.subjectCode !== draft.subjectCode || latest.reportingPeriodId !== draft.reportingPeriodId
      || latest.classId !== draft.classId || latest.subjectCode !== draft.subjectCode) return null;

    const baselineRows = new Map(baseline.students.map((row) => [row.studentId, row]));
    const latestRows = new Map(latest.students.map((row) => [row.studentId, row]));
    let unsafe = false;
    const students = draft.students.map((draftRow) => {
      const baselineRow = baselineRows.get(draftRow.studentId);
      const latestRow = latestRows.get(draftRow.studentId);
      if (!baselineRow || !latestRow) { unsafe = true; return draftRow; }
      const baselineCells = new Map(baselineRow.values.map((cell) => [cell.assessmentId, cell]));
      const latestCells = new Map(latestRow.values.map((cell) => [cell.assessmentId, cell]));
      const values = draftRow.values.map((draftCell) => {
        const baselineCell = baselineCells.get(draftCell.assessmentId);
        const latestCell = latestCells.get(draftCell.assessmentId);
        if (!baselineCell || !latestCell) { unsafe = true; return draftCell; }
        const teacherChanged = !this.sameGradeEntryCell(draftCell, baselineCell);
        const serverChanged = !this.sameGradeEntryCell(latestCell, baselineCell);
        if (teacherChanged && serverChanged && !this.sameGradeEntryCell(draftCell, latestCell)) unsafe = true;
        // Use the current server version even when retaining the teacher's
        // value; it is what makes the retry a safe optimistic update.
        return teacherChanged ? { ...draftCell, version: latestCell.version } : latestCell;
      });
      const teacherChangedComment = (draftRow.comment ?? '') !== (baselineRow.comment ?? '');
      const serverChangedComment = (latestRow.comment ?? '') !== (baselineRow.comment ?? '');
      if (teacherChangedComment && serverChangedComment && (draftRow.comment ?? '') !== (latestRow.comment ?? '')) unsafe = true;
      return { ...latestRow, values, comment: teacherChangedComment ? draftRow.comment : latestRow.comment };
    });
    if (unsafe || students.length !== latest.students.length) return null;
    return this.refreshGradeProgress({ ...latest, students });
  }

  private sameGradeEntryCell(a: GradeEntryView['students'][number]['values'][number], b: GradeEntryView['students'][number]['values'][number]): boolean {
    return a.assessmentId === b.assessmentId && a.valueStatus === b.valueStatus && (a.mark ?? null) === (b.mark ?? null);
  }

  private isStaleGradeEntrySave(e: any): boolean {
    const code = String(e?.error?.code ?? '');
    const message = String(e?.error?.message ?? '').toLowerCase();
    return e?.status === 409 && (code === 'STALE_VERSION' || message.includes('modifiée par un autre utilisateur'));
  }

  private setLoadedGradeEntry(entry: GradeEntryView): void {
    const prepared = this.refreshGradeProgress(entry);
    this.gradeEntry.set(prepared);
    this.gradeEntryBaseline = prepared;
    this.rebuildGradeMarkErrors(prepared);
  }

  /** Defensive fallback for invalid data submitted by an older client. */
  private applyServerGradeMarkErrors(e: any): boolean {
    if (!['GRADE_MARK_OUT_OF_RANGE', 'GRADE_MARK_REQUIRED'].includes(String(e?.error?.code ?? ''))) return false;
    const fieldErrors = e?.error?.fieldErrors;
    if (!fieldErrors || typeof fieldErrors !== 'object') return false;
    const known = new Set<string>();
    for (const row of this.gradeEntry()?.students ?? []) for (const cell of row.values) known.add(this.gradeMarkErrorKey(row.studentId, cell.assessmentId));
    const additions = Object.entries(fieldErrors as Record<string, unknown>)
      .filter(([key, message]) => known.has(key) && typeof message === 'string') as Array<[string, string]>;
    if (!additions.length) return false;
    this.gradeMarkErrors.update((errors) => ({ ...errors, ...Object.fromEntries(additions) }));
    return true;
  }

  protected dismissGradeSaveNotice(): void {
    if (this.gradeSaveNoticeTimer) clearTimeout(this.gradeSaveNoticeTimer);
    this.gradeSaveNoticeTimer = null;
    this.gradeSaveNotice.set(null);
  }

  private showGradeSaveNotice(message: string): void {
    this.dismissGradeSaveNotice();
    this.gradeSaveNotice.set(message);
    this.gradeSaveNoticeTimer = setTimeout(() => this.dismissGradeSaveNotice(), 8_000);
  }

  private showGradeSaveFailure(message: string): void { this.gradeSaveFailure.set(message); }

  protected saveAndOpenAssignmentRepair(entry: GradeEntryView): void {
    if (this.gradeBusy()) return;
    this.saveGradeEntry(() => this.openAssignmentRepair(this.gradeEntry() ?? entry));
  }

  protected openAssignmentRepair(entry: GradeEntryView): void {
    this.router.navigate(['/settings'], {
      queryParams: {
        tab: 'academic', subtab: 'class-subjects', sessionId: entry.academicSessionId,
        classId: entry.classId, subjectCode: entry.subjectCode,
        returnUrl: `/academic?mode=grade-entry&classId=${encodeURIComponent(entry.classId)}&periodId=${encodeURIComponent(entry.reportingPeriodId)}&subjectCode=${encodeURIComponent(entry.subjectCode)}`,
      },
    });
  }

  protected reviewGradeEntry(): void {
    if (!this.gradeEntry()) return;
    this.gradeReviewReason = '';
    this.gradeReviewDialog.set('RETURN');
  }

  protected reopenOwnGradeEntry(): void {
    if (!this.gradeEntry()) return;
    this.gradeReviewReason = '';
    this.gradeReviewDialog.set('SELF_REOPEN');
  }

  protected cancelGradeReview(): void { this.gradeReviewDialog.set(null); this.gradeReviewReason = ''; }

  protected confirmGradeReview(): void {
    const entry = this.gradeEntry(); const action = this.gradeReviewDialog(); if (!entry || !action) return;
    if (action !== 'SELF_REOPEN' && !this.gradeReviewReason.trim()) return;
    this.gradeBusy.set(true);
    const request = action === 'SELF_REOPEN'
      ? this.api.reopenOwnGradeEntry(entry.reportingPeriodId, entry.classId, entry.subjectCode, entry.packetVersion)
      : this.api.gradeEntryWorkflow(entry.reportingPeriodId, entry.classId, entry.subjectCode, action, this.gradeReviewReason.trim(), entry.packetVersion);
    request.subscribe({
      next: (updated) => { this.setLoadedGradeEntry(updated); this.gradeBusy.set(false); this.cancelGradeReview(); this.notice.set({ ok: true, text: this.fr() ? 'Feuille rouverte pour correction.' : 'Grade sheet reopened for correction.' }); },
      error: (e) => { this.gradeBusy.set(false); this.fail(e); },
    });
  }

  private loadBulletin(): void {
    const id = this.selectedStudentId();
    if (!id) {
      this.clearBulletinState();
      return;
    }
    if (!this.classStudents().some((student) => student.id === id)) {
      this.clearBulletinState();
      return;
    }
    this.clearBulletinState();
    const periodId = this.selectedReportingPeriodId();
    if (periodId) {
      this.api.previewBulletinSnapshot(id, periodId, this.selectedClassId() || undefined).subscribe((snapshot) => {
        if (this.selectedStudentId() !== id || this.selectedReportingPeriodId() !== periodId) return;
        this.bulletin.set(this.mapSnapshot(snapshot));
        this.appreciationDraft.set(snapshot.generalAppreciation ?? '');
      }, (e) => {
        if (this.selectedStudentId() === id && this.selectedReportingPeriodId() === periodId) {
          this.clearBulletinState();
          this.fail(e);
        }
      });
    } else {
      const sequence = this.sequence();
      this.api.bulletin(id, sequence).subscribe({
        next: (b) => {
          if (this.selectedStudentId() !== id || this.sequence() !== sequence) return;
          this.bulletin.set(b); this.appreciationDraft.set(b.generalAppreciation ?? '');
        },
        error: (e) => {
          if (this.selectedStudentId() === id && this.sequence() === sequence) {
            this.clearBulletinState();
            this.fail(e);
          }
        },
      });
    }
  }

  private periodSequence(period: AcademicReportingPeriodView): number { const match = period?.code?.match(/^S(\d+)$/); return match ? Number(match[1]) : this.sequence(); }
  protected dependencyText(): string {
    const parent = this.reportingPeriods().find((p) => p.id === this.selectedReportingPeriodId());
    if (!parent) return this.fr() ? 'Dépendances configurées non disponibles.' : 'Configured dependencies are unavailable.';
    const children = this.reportingDependencies().filter((d) => d.parentPeriodId === parent.id);
    if (!children.length) return this.fr() ? 'Aucune dépendance configurée pour ce jalon.' : 'No dependency is configured for this milestone.';
    return (this.fr() ? 'Calcul : ' : 'Formula: ') + children.map((d) => `${d.childCode} × ${d.weight}`).join(' + ');
  }

  protected loadPv(): void {
    const cls = this.selectedClass().trim();
    if (!cls) {
      this.pv.set(null);
      return;
    }
    this.pv.set(null);
    const classId = this.selectedClassId();
    const periodId = this.selectedReportingPeriodId();
    if (this.selectedClassId() && this.selectedReportingPeriodId()) {
      this.api.sessionPv(classId, periodId).subscribe({
        next: (p) => {
          if (this.selectedClassId() === classId && this.selectedReportingPeriodId() === periodId) this.pv.set({ ...p, sequence: this.sequence() });
        },
        error: (e) => {
          if (this.selectedClassId() === classId && this.selectedReportingPeriodId() === periodId) { this.pv.set(null); this.fail(e); }
        },
      });
      return;
    }
    const sequence = this.sequence();
    this.api.pv(cls, sequence).subscribe({
      next: (p) => { if (this.selectedClass() === cls && this.sequence() === sequence) this.pv.set(p); },
      error: (e) => { if (this.selectedClass() === cls && this.sequence() === sequence) { this.pv.set(null); this.fail(e); } },
    });
  }

  /**
   * The roster was fetched through the same session-and-class-scoped endpoint
   * used by the bulletin picker.  It therefore cannot reveal a class that the
   * current teacher is not already allowed to see.
   */
  protected async downloadClassRoster(): Promise<void> {
    const className = this.selectedClass().trim();
    const roster = this.classStudents();
    if (!className || !roster.length) return;

    const { renderClassRosterPdf } = await import('./class-roster-pdf');
    const bytes = await renderClassRosterPdf(roster.map((student) => ({
      matricule: student.matricule,
      name: student.name,
      sex: student.sex,
    })), {
      french: this.fr(),
      className,
      homeroomTeacher: this.classMasterName(),
    });
    const buffer = new Uint8Array(bytes.byteLength);
    buffer.set(bytes);
    const blob = new Blob([buffer.buffer], { type: 'application/pdf' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `liste-eleves-${className.replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '') || 'classe'}.pdf`;
    anchor.style.display = 'none';
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
    URL.revokeObjectURL(url);
  }

  private clearBulletinState(): void {
    this.bulletin.set(null);
    this.studentPhotoUrl.set(null);
    this.appreciationDraft.set('');
    this.officialDocument.set(null);
    this.publicationDialog.set(false);
    this.publicationTarget.set(null);
    this.publicationReason = '';
  }

  protected validate(b: BulletinView): void {
    if (!b.id) return;
    this.api.validateSnapshot(b.id).subscribe({ next: (snapshot) => { this.applySnapshot(snapshot); this.notice.set({ ok: true, text: this.fr() ? 'Bulletin validé. Il peut maintenant être publié aux parents.' : 'Report card validated. It can now be published to parents.' }); }, error: (e) => this.fail(e) });
  }

  protected createBulletinDraft(b: BulletinView): void {
    if (b.id || !b.reportingPeriodId || b.state !== 'PREVIEW' || this.bulletinBusy()) return;
    this.bulletinBusy.set(true);
    this.api.bulletinSnapshot(b.studentId, b.reportingPeriodId, this.selectedClassId() || undefined).subscribe({
      next: (snapshot) => {
        this.bulletinBusy.set(false);
        this.applySnapshot(snapshot);
        this.notice.set({ ok: true, text: this.fr() ? 'Brouillon de bulletin créé. Il peut maintenant être validé.' : 'Report-card draft created. It can now be validated.' });
      },
      error: (e) => { this.bulletinBusy.set(false); this.fail(e); },
    });
  }

  protected requestPublication(b: BulletinView): void { this.publicationTarget.set(b); this.publicationReason = ''; this.publicationDialog.set(true); }
  protected cancelPublication(): void { this.publicationDialog.set(false); this.publicationTarget.set(null); this.publicationReason = ''; }
  protected confirmPublication(): void {
    const target = this.publicationTarget();
    if (!target?.id || !this.publicationReason.trim()) return;
    this.publicationBusy.set(true);
    this.api.publishSnapshot(target.id, this.publicationReason.trim(), target.version).subscribe({
      next: (snapshot) => { this.publicationBusy.set(false); this.cancelPublication(); this.applySnapshot(snapshot); this.notice.set({ ok: true, text: this.fr() ? 'Bulletin publié. Il est maintenant visible dans le portail parent.' : 'Report card published. It is now visible in the parent portal.' }); },
      error: (e) => { this.publicationBusy.set(false); this.fail(e); },
    });
  }

  protected requestRefresh(b: BulletinView): void {
    if (!b.id || b.version == null) return;
    this.refreshTarget.set(b);
    this.refreshReason = '';
    this.refreshDialog.set(true);
  }

  protected cancelRefresh(): void {
    this.refreshDialog.set(false);
    this.refreshTarget.set(null);
    this.refreshReason = '';
  }

  protected confirmRefresh(): void {
    const target = this.refreshTarget();
    if (!target?.id || target.version == null || !this.refreshReason.trim()) return;
    this.refreshBusy.set(true);
    this.api.refreshBulletinDraft(target.id, this.refreshReason.trim(), target.version).subscribe({
      next: (snapshot) => {
        this.refreshBusy.set(false);
        this.cancelRefresh();
        this.applySnapshot(snapshot);
        const average = this.formatMark(snapshot.average);
        this.notice.set({ ok: true, text: this.fr()
          ? `Brouillon actualisé à partir des sources actuelles (${average}/20). L’ancien brouillon a été conservé comme version supersédée.`
          : `Draft refreshed from current sources (${average}/20). The previous draft was retained as a superseded version.` });
      },
      error: (e) => { this.refreshBusy.set(false); this.fail(e); },
    });
  }

  private mapSnapshot(snapshot: BulletinSnapshotView): BulletinView {
    const period = this.reportingPeriods().find((p) => p.id === snapshot.reportingPeriodId);
    const student = this.classStudents().find((value) => value.id === snapshot.studentId);
    return {
      id: snapshot.id,
      studentId: snapshot.studentId,
      studentName: snapshot.studentName,
      matricule: snapshot.matricule,
      schoolYear: this.academicSessionCode(),
      birthDate: student?.dob,
      birthPlace: student?.birthplace,
      sex: student?.sex,
      repeater: student?.repeats,
      parentContact: [student?.parentName, student?.parentPhone].filter(Boolean).join(' / ') || null,
      classMasterName: snapshot.classMasterName || this.classMasterName() || null,
      className: snapshot.className ?? '',
      educationalLevel: snapshot.educationalLevel,
      subsystem: snapshot.subsystem,
      sequence: this.periodSequence(period!),
      reportingPeriodType: snapshot.reportingPeriodType ?? period?.periodType,
      product: snapshot.product,
      lines: snapshot.lines.map((line) => ({
        subjectCode: line.subjectCode,
        subjectLabel: line.subjectLabel,
        coef: line.coefficient,
        mark: line.mark,
        weighted: line.weighted,
        teacherRemark: line.teacherRemark ?? undefined,
        periodMarks: line.periodMarks ?? undefined,
        teacherName: line.teacherName,
        subjectGroupCode: line.subjectGroupCode,
        subjectGroupLabel: line.subjectGroupLabel,
        assessments: line.assessments ?? undefined,
      })),
      average: snapshot.average,
      rank: snapshot.rank,
      classSize: snapshot.classSize,
      classAverage: snapshot.classStats?.average ?? snapshot.average,
      classMinimum: snapshot.classStats?.minimum ?? null,
      classMaximum: snapshot.classStats?.maximum ?? null,
      successCount: snapshot.classStats?.successCount ?? null,
      successRate: snapshot.classStats?.successRate ?? null,
      validated: snapshot.state === 'VALIDATED' || snapshot.state === 'PUBLISHED',
      generalAppreciation: snapshot.generalAppreciation,
      financiallyBlocked: false,
      reportingPeriodId: snapshot.reportingPeriodId,
      reportingPeriodCode: snapshot.reportingPeriodCode,
      reportingPeriodLabel: snapshot.reportingPeriodLabel,
      state: snapshot.state,
      complete: snapshot.complete,
      blockers: snapshot.blockers,
      snapshotHash: snapshot.snapshotHash,
      version: snapshot.version,
      attendance: snapshot.attendance,
      conduct: snapshot.conduct,
      groupStats: snapshot.groupStats ?? undefined,
      workflowMeta: snapshot.workflowMeta,
      issues: snapshot.issues ?? [],
      capabilities: snapshot.workflowMeta?.capabilities,
    };
  }

  private applySnapshot(snapshot: BulletinSnapshotView): void {
    this.bulletin.set(this.mapSnapshot(snapshot));
    this.appreciationDraft.set(snapshot.generalAppreciation ?? '');
  }

  private explainError(e: any, context?: 'grade-entry'): string {
    const raw = cleanDisplay(typeof e?.error?.message === 'string' ? e.error.message : '');
    const code = String(e?.error?.code ?? '').toUpperCase();
    const text = raw.toLowerCase();
    const className = this.selectedClass() || (this.fr() ? 'la classe sélectionnée' : 'the selected class');
    const period = this.selectedReportingPeriodCode() || (this.fr() ? 'la période sélectionnée' : 'the selected period');
    if (code === 'ENROLLMENT_MISSING' || text.includes('inscription active') || text.includes('active enrollment')) {
      return this.fr()
        ? `Cet élève n’est pas inscrit dans ${className} pour ${period}. Vérifiez son inscription dans Élèves → Inscription avant de consulter ou publier son bulletin.`
        : `This student is not enrolled in ${className} for ${period}. Check the student’s enrollment in Students → Enrollment before viewing or publishing the report card.`;
    }
    if (text.includes('matière') && (text.includes('affect') || text.includes('assigned'))) {
      return this.fr()
        ? `Cette matière n’est pas affectée à ${className}. Un administrateur doit la configurer dans Paramètres → Scolarité → Matières par classe.`
        : `This subject is not assigned to ${className}. An administrator must configure it in Settings → Academics → Class subjects.`;
    }
    if (text.includes('enseignant') || text.includes('teacher assignment') || code.includes('ASSIGNMENT_')) {
      return this.fr()
        ? `Aucun enseignant responsable n’est configuré pour cette matière et cette classe. Configurez l’affectation avant la saisie.`
        : `No responsible teacher is configured for this subject and class. Configure the assignment before entering marks.`;
    }
    if (context === 'grade-entry' && raw) return raw;
    return raw || (this.fr() ? 'Impossible de terminer cette opération.' : 'This operation could not be completed.');
  }

  private fail(e: any): void { this.notice.set({ ok: false, text: this.explainError(e) }); }

  protected print(): void {
    this.bulkBulletins.set([]);
    setTimeout(() => window.print(), 50);
  }

  protected generateOfficialDocument(b: BulletinView): void {
    if (!b.id || !b.version || this.officialDocumentBusy()) return;
    const locale = this.fr() ? 'fr' : 'en';
    const key = `report-card:${b.id}:${b.version}:${locale}`;
    this.officialDocumentBusy.set(true);
    this.api.generateOfficialReportCard(b.id, locale, key).subscribe({
      next: (generated) => {
        this.officialDocument.set(generated);
        this.officialDocumentBusy.set(false);
        this.notice.set({ ok: true, text: this.fr()
          ? `Document officiel ${generated.documentNumber} généré (${generated.sizeBytes} octets). Téléchargement en cours.`
          : `Official document ${generated.documentNumber} generated (${generated.sizeBytes} bytes). Download starting.` });
        this.api.reportCardDocumentContent(b.id!, generated.id).subscribe({
          next: (blob) => {
            const url = URL.createObjectURL(blob);
            const anchor = window.document.createElement('a');
            anchor.href = url;
            anchor.download = `${generated.documentNumber}.pdf`;
            anchor.click();
            setTimeout(() => URL.revokeObjectURL(url), 1000);
          },
          error: (e) => this.fail(e),
        });
      },
      error: (e) => { this.officialDocumentBusy.set(false); this.fail(e); },
    });
  }

  /** Opens the durable background archive workflow instead of a long download. */
  protected openBatchGeneration(): void { this.setMode('batch'); }
}
