import fs from 'node:fs/promises';
import path from 'node:path';
import fontkit from '@pdf-lib/fontkit';
import { PDFDocument, rgb, type PDFFont, type PDFPage, type PDFForm } from 'pdf-lib';

interface Movie {
  id: string;
  title: string;
  year: number;
  director: string;
}

interface Era {
  id: string;
  name: string;
  color: string;
  layout: string;
  movies: Movie[];
}

interface Syllabus {
  title: string;
  subtitle: string;
  eras: Era[];
}

const ROOT = path.resolve(import.meta.dirname, '..');
const SYLLABUS_PATH = path.join(ROOT, 'data', 'syllabus.json');
const FONTS_DIR = path.join(ROOT, 'scripts', 'fonts');
const OUT_PDF = path.join(ROOT, 'site', 'westerns-syllabus-checklist.pdf');

// US Letter in points (8.5 x 11 in)
const PAGE_W = 612;
const PAGE_H = 792;
const MARGIN_X = 46;
const MARGIN_TOP = 46;
const MARGIN_BOTTOM = 42;
const CONTENT_W = PAGE_W - MARGIN_X * 2;
const COL_GAP = 24;
const COL_W = (CONTENT_W - COL_GAP) / 2;

// Monochrome ink palette (#333333 primary ink)
const INK_BLACK = rgb(0x33 / 255, 0x33 / 255, 0x33 / 255);
const INK_MUTED = rgb(0x66 / 255, 0x66 / 255, 0x66 / 255);
const INK_RULE = rgb(0x33 / 255, 0x33 / 255, 0x33 / 255);
const INK_LIGHT_RULE = rgb(0xc4 / 255, 0xc4 / 255, 0xc4 / 255);
const PAPER_WHITE = rgb(1, 1, 1);

interface Fonts {
  regular: PDFFont;
  italic: PDFFont;
  bold: PDFFont;
}

function toTitleCase(str: string): string {
  return str.charAt(0).toUpperCase() + str.slice(1).toLowerCase();
}

function drawRightText(
  page: PDFPage,
  text: string,
  rightX: number,
  y: number,
  font: PDFFont,
  size: number,
  color = INK_BLACK
) {
  const width = font.widthOfTextAtSize(text, size);
  page.drawText(text, { x: rightX - width, y, font, size, color });
}

function drawEraSection(
  page: PDFPage,
  form: PDFForm,
  fonts: Fonts,
  era: Era,
  eraNumber: number,
  startY: number
): number {
  const years = era.movies.map((m) => m.year);
  const yearRange = `${Math.min(...years)}-${Math.max(...years)}`;
  const numStr = String(eraNumber).padStart(2, '0');

  // Section header (title case)
  const headerY = startY;
  page.drawText(`${numStr} / ${toTitleCase(era.name)}`, {
    x: MARGIN_X,
    y: headerY,
    font: fonts.bold,
    size: 9.8,
    color: INK_BLACK,
  });

  drawRightText(
    page,
    `${era.movies.length} Films (${yearRange})`,
    PAGE_W - MARGIN_X,
    headerY + 0.5,
    fonts.regular,
    7.6,
    INK_MUTED
  );

  // Crisp underline beneath era header
  const ruleY = headerY - 6;
  page.drawLine({
    start: { x: MARGIN_X, y: ruleY },
    end: { x: PAGE_W - MARGIN_X, y: ruleY },
    thickness: 0.85,
    color: INK_RULE,
  });

  // Two-column top-to-bottom layout (balanced split)
  const leftCount = Math.ceil(era.movies.length / 2);
  const rowStep = 27.5;
  const firstRowY = ruleY - 16;
  const checkboxSize = 9.2;
  const textIndent = 15.5;

  era.movies.forEach((movie, idx) => {
    const isRight = idx >= leftCount;
    const rowInCol = isRight ? idx - leftCount : idx;
    const colX = isRight ? MARGIN_X + COL_W + COL_GAP : MARGIN_X;
    const baselineY = firstRowY - rowInCol * rowStep;

    // Interactive AcroForm checkbox styled as a crisp minimal ink square
    const cb = form.createCheckBox(`check_${movie.id}`);
    cb.addToPage(page, {
      x: colX,
      y: baselineY - 3.2,
      width: checkboxSize,
      height: checkboxSize,
      borderWidth: 0.85,
      borderColor: INK_BLACK,
      backgroundColor: PAPER_WHITE,
      textColor: INK_BLACK,
    });

    // Line 1: Title (Year) in italic mono
    const titleLine = `${movie.title} (${movie.year})`;
    let titleSize = 8.1;
    const maxTextW = COL_W - textIndent;
    while (fonts.italic.widthOfTextAtSize(titleLine, titleSize) > maxTextW && titleSize > 6.8) {
      titleSize -= 0.2;
    }

    page.drawText(titleLine, {
      x: colX + textIndent,
      y: baselineY,
      font: fonts.italic,
      size: titleSize,
      color: INK_BLACK,
    });

    // Line 2: Dir. Director in regular mono
    const dirLine = `Dir. ${movie.director}`;
    let dirSize = 7.1;
    while (fonts.regular.widthOfTextAtSize(dirLine, dirSize) > maxTextW && dirSize > 6.1) {
      dirSize -= 0.2;
    }

    page.drawText(dirLine, {
      x: colX + textIndent,
      y: baselineY - 9.8,
      font: fonts.regular,
      size: dirSize,
      color: INK_MUTED,
    });
  });

  // Subtle vertical hairline divider between the two columns
  const colDividerX = MARGIN_X + COL_W + COL_GAP / 2;
  const lastRowBottomY = firstRowY - (leftCount - 1) * rowStep - 11.5;
  page.drawLine({
    start: { x: colDividerX, y: ruleY - 6 },
    end: { x: colDividerX, y: lastRowBottomY },
    thickness: 0.4,
    color: INK_LIGHT_RULE,
  });

  return lastRowBottomY - 22;
}

function drawPageFooter(page: PDFPage, fonts: Fonts, pageNum: number, totalPages: number) {
  const y = MARGIN_BOTTOM - 12;
  page.drawLine({
    start: { x: MARGIN_X, y: y + 10 },
    end: { x: PAGE_W - MARGIN_X, y: y + 10 },
    thickness: 0.5,
    color: INK_LIGHT_RULE,
  });

  page.drawText('The Syllabus of Western Films  ·  Viewing Worksheet', {
    x: MARGIN_X,
    y,
    font: fonts.regular,
    size: 7.2,
    color: INK_MUTED,
  });

  drawRightText(
    page,
    `Page ${pageNum} of ${totalPages}`,
    PAGE_W - MARGIN_X,
    y,
    fonts.regular,
    7.2,
    INK_MUTED
  );
}

async function main() {
  const syllabus: Syllabus = JSON.parse(await fs.readFile(SYLLABUS_PATH, 'utf8'));
  const totalMovies = syllabus.eras.reduce((sum, e) => sum + e.movies.length, 0);

  const pdfDoc = await PDFDocument.create();
  pdfDoc.registerFontkit(fontkit);

  pdfDoc.setTitle('The Syllabus of Western Films — Viewing Checklist');
  pdfDoc.setSubject('Printable black-and-white viewing checklist for 71 Westerns across five eras');
  pdfDoc.setCreator('The Syllabus of Western Films');

  const [regBytes, italBytes, boldBytes] = await Promise.all([
    fs.readFile(path.join(FONTS_DIR, 'AtkinsonHyperlegibleMono-Regular.ttf')),
    fs.readFile(path.join(FONTS_DIR, 'AtkinsonHyperlegibleMono-Italic.ttf')),
    fs.readFile(path.join(FONTS_DIR, 'AtkinsonHyperlegibleMono-Bold.ttf')),
  ]);

  const fonts: Fonts = {
    regular: await pdfDoc.embedFont(regBytes, { subset: true }),
    italic: await pdfDoc.embedFont(italBytes, { subset: true }),
    bold: await pdfDoc.embedFont(boldBytes, { subset: true }),
  };

  const form = pdfDoc.getForm();

  // =========================================================================
  // PAGE 1 — Clean Title Header + Classics (27) + Spaghetti (7)
  // =========================================================================
  const page1 = pdfDoc.addPage([PAGE_W, PAGE_H]);
  let cursorY = PAGE_H - MARGIN_TOP;

  // Main worksheet title (title case)
  cursorY -= 14;
  page1.drawText('The Syllabus of Western Films', {
    x: MARGIN_X,
    y: cursorY,
    font: fonts.bold,
    size: 16.5,
    color: INK_BLACK,
  });

  // Double horizontal rule under header block
  cursorY -= 11;
  page1.drawLine({
    start: { x: MARGIN_X, y: cursorY },
    end: { x: PAGE_W - MARGIN_X, y: cursorY },
    thickness: 1.2,
    color: INK_RULE,
  });
  page1.drawLine({
    start: { x: MARGIN_X, y: cursorY - 2.6 },
    end: { x: PAGE_W - MARGIN_X, y: cursorY - 2.6 },
    thickness: 0.45,
    color: INK_RULE,
  });

  cursorY -= 26;

  // Section 01: Classics
  cursorY = drawEraSection(page1, form, fonts, syllabus.eras[0], 1, cursorY);

  // Section 02: Spaghetti
  cursorY -= 4;
  cursorY = drawEraSection(page1, form, fonts, syllabus.eras[1], 2, cursorY);

  drawPageFooter(page1, fonts, 1, 2);

  // =========================================================================
  // PAGE 2 — Running Header + Revisionist (16) + Acid (9) + Modern (12)
  // =========================================================================
  const page2 = pdfDoc.addPage([PAGE_W, PAGE_H]);
  let cursorY2 = PAGE_H - MARGIN_TOP;

  page2.drawText('The Syllabus of Western Films (Continued)', {
    x: MARGIN_X,
    y: cursorY2 - 8,
    font: fonts.bold,
    size: 8.6,
    color: INK_BLACK,
  });

  page2.drawLine({
    start: { x: MARGIN_X, y: cursorY2 - 15 },
    end: { x: PAGE_W - MARGIN_X, y: cursorY2 - 15 },
    thickness: 0.85,
    color: INK_RULE,
  });

  cursorY2 -= 34;

  // Section 03: Revisionist
  cursorY2 = drawEraSection(page2, form, fonts, syllabus.eras[2], 3, cursorY2);

  // Section 04: Acid
  cursorY2 = drawEraSection(page2, form, fonts, syllabus.eras[3], 4, cursorY2);

  // Section 05: Modern
  cursorY2 = drawEraSection(page2, form, fonts, syllabus.eras[4], 5, cursorY2);

  drawPageFooter(page2, fonts, 2, 2);

  // Ensure form field appearances render cleanly across PDF viewers
  form.updateFieldAppearances(fonts.regular);

  const pdfBytes = await pdfDoc.save();
  await fs.mkdir(path.dirname(OUT_PDF), { recursive: true });
  await fs.writeFile(OUT_PDF, pdfBytes);

  console.log(
    `Generated ${path.relative(ROOT, OUT_PDF)} (${(pdfBytes.length / 1024).toFixed(1)} KB, 2 pages, ${totalMovies} checkboxes)`
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
