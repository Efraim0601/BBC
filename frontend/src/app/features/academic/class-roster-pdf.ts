import { PDFDocument, PDFFont, PDFPage, StandardFonts, rgb } from 'pdf-lib';

export interface ClassRosterRow {
  matricule: string;
  name: string;
  sex: string;
}

export interface ClassRosterPdfOptions {
  french: boolean;
  className: string;
  homeroomTeacher?: string | null;
}

const PAGE_WIDTH = 595.28;
const PAGE_HEIGHT = 841.89;
const MARGIN = 36;
const TABLE_WIDTH = PAGE_WIDTH - (MARGIN * 2);
const HEADER_HEIGHT = 24;
const ROW_HEIGHT = 21;
const FOOTER_Y = 26;
const HEADER_COLOR = rgb(0.04, 0.16, 0.27);
const BORDER_COLOR = rgb(0.79, 0.84, 0.89);
const MUTED_COLOR = rgb(0.35, 0.42, 0.5);
const ALT_ROW_COLOR = rgb(0.97, 0.98, 0.99);

const COLUMNS = [
  { key: 'number', fr: 'N°', en: 'No.', width: 32 },
  { key: 'matricule', fr: 'Matricule', en: 'ID', width: 88 },
  { key: 'name', fr: 'Nom et prénoms', en: 'Pupil name', width: 250 },
  { key: 'sex', fr: 'Sexe', en: 'Sex', width: 42 },
  { key: 'signature', fr: 'Signature', en: 'Signature', width: TABLE_WIDTH - 412 },
] as const;

/**
 * A paper-ready class roster. It deliberately contains only the information a
 * teacher needs in class: the pupil's identifier, name and sex. It does not
 * expose family contacts, grades, attendance or any other protected detail.
 */
export async function renderClassRosterPdf(
  sourceRows: ClassRosterRow[],
  options: ClassRosterPdfOptions,
): Promise<Uint8Array> {
  const document = await PDFDocument.create();
  document.setTitle(options.french ? `Liste des élèves — ${options.className}` : `Pupil list — ${options.className}`);
  document.setAuthor('BBC SMS');

  const normal = await document.embedFont(StandardFonts.Helvetica);
  const bold = await document.embedFont(StandardFonts.HelveticaBold);
  const rows = [...sourceRows].sort((left, right) => left.name.localeCompare(right.name, undefined, { sensitivity: 'base' }));
  const pages: PDFPage[] = [];
  let page = addPage(document, pages, normal, bold, rows.length, options);
  let y = drawTableHeader(page, bold, options.french);

  if (!rows.length) {
    drawText(page, normal, options.french ? 'Aucun élève inscrit dans cette classe.' : 'No pupils are enrolled in this class.', MARGIN + 8, y - 14, 9, MUTED_COLOR);
  } else {
    rows.forEach((row, index) => {
      if (y - ROW_HEIGHT < FOOTER_Y + 18) {
        drawFooter(page, normal, pages.length, options.french);
        page = addPage(document, pages, normal, bold, rows.length, options);
        y = drawTableHeader(page, bold, options.french);
      }
      drawRow(page, normal, row, index + 1, y, index % 2 === 1);
      y -= ROW_HEIGHT;
    });
  }

  drawFooter(page, normal, pages.length, options.french);
  return document.save();
}

function addPage(
  document: PDFDocument,
  pages: PDFPage[],
  normal: PDFFont,
  bold: PDFFont,
  count: number,
  options: ClassRosterPdfOptions,
): PDFPage {
  const page = document.addPage([PAGE_WIDTH, PAGE_HEIGHT]);
  pages.push(page);
  const title = options.french ? 'Liste des élèves' : 'Pupil list';
  const countLabel = options.french
    ? `${count} élève${count === 1 ? '' : 's'}`
    : `${count} pupil${count === 1 ? '' : 's'}`;
  const teacher = options.homeroomTeacher?.trim();
  const teacherLabel = teacher
    ? `${options.french ? 'Enseignant titulaire' : 'Homeroom teacher'} : ${teacher}`
    : null;

  drawText(page, bold, 'Bayo Bilingual Complex', MARGIN, PAGE_HEIGHT - MARGIN, 15, HEADER_COLOR);
  drawText(page, bold, title, MARGIN, PAGE_HEIGHT - MARGIN - 25, 18, HEADER_COLOR);
  drawText(page, normal, `${options.french ? 'Classe' : 'Class'} : ${options.className} · ${countLabel}`, MARGIN, PAGE_HEIGHT - MARGIN - 42, 9, MUTED_COLOR);
  if (teacherLabel) drawText(page, normal, teacherLabel, MARGIN, PAGE_HEIGHT - MARGIN - 56, 8.5, MUTED_COLOR);
  return page;
}

function drawTableHeader(page: PDFPage, font: PDFFont, french: boolean): number {
  const top = PAGE_HEIGHT - 112;
  let x = MARGIN;
  for (const column of COLUMNS) {
    page.drawRectangle({ x, y: top - HEADER_HEIGHT, width: column.width, height: HEADER_HEIGHT, color: HEADER_COLOR });
    drawText(page, font, french ? column.fr : column.en, x + 5, top - 16, 7.5, rgb(1, 1, 1));
    x += column.width;
  }
  return top - HEADER_HEIGHT;
}

function drawRow(page: PDFPage, font: PDFFont, row: ClassRosterRow, index: number, top: number, alternate: boolean): void {
  const values = {
    number: String(index),
    matricule: row.matricule,
    name: row.name,
    sex: row.sex,
    signature: '',
  };
  let x = MARGIN;
  for (const column of COLUMNS) {
    page.drawRectangle({
      x,
      y: top - ROW_HEIGHT,
      width: column.width,
      height: ROW_HEIGHT,
      color: alternate ? ALT_ROW_COLOR : rgb(1, 1, 1),
      borderColor: BORDER_COLOR,
      borderWidth: 0.45,
    });
    const value = fitText(font, values[column.key], column.width - 10, 8);
    drawText(page, font, value, x + 5, top - 13.5, 8, rgb(0.1, 0.15, 0.2));
    x += column.width;
  }
}

function drawFooter(page: PDFPage, font: PDFFont, pageNumber: number, french: boolean): void {
  drawText(page, font, `BBC SMS · ${new Date().toISOString().slice(0, 10)}`, MARGIN, FOOTER_Y, 7, MUTED_COLOR);
  const label = french ? `Page ${pageNumber}` : `Page ${pageNumber}`;
  drawText(page, font, label, PAGE_WIDTH - MARGIN - font.widthOfTextAtSize(label, 7), FOOTER_Y, 7, MUTED_COLOR);
}

function drawText(page: PDFPage, font: PDFFont, value: string, x: number, y: number, size: number, color: ReturnType<typeof rgb>): void {
  page.drawText(encodable(font, value), { x, y, size, font, color });
}

function fitText(font: PDFFont, value: string, maxWidth: number, size: number): string {
  const text = encodable(font, value);
  if (font.widthOfTextAtSize(text, size) <= maxWidth) return text;
  const suffix = '...';
  let result = '';
  for (const character of text) {
    if (font.widthOfTextAtSize(result + character + suffix, size) > maxWidth) break;
    result += character;
  }
  return result ? result + suffix : suffix;
}

function encodable(font: PDFFont, value: string): string {
  const text = String(value ?? '').replace(/\s+/g, ' ').trim();
  try {
    font.encodeText(text);
    return text;
  } catch {
    return text.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^\x20-\x7E\xA0-\xFF]/g, '?');
  }
}
