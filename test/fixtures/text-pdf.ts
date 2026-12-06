// Invented PDFs with text, written by hand here and never by the tool, for the
// tests of the trial build (issue #87). Each page is a list of lines drawn in
// Helvetica down the left margin, one line under another; an empty list is a
// page with no words on it, as a blank or scanned page has none for poppler.

/** A PDF of one page per entry of `pages`, each page's lines drawn in order from its top. */
export function textPdf(pages: string[][]): Buffer {
  return pdfOf(pages.map((lines) => (lines.length === 0 ? "" : `BT /F1 11 Tf 14 TL 72 720 Td ${lines.map((line) => `(${escaped(line)}) Tj T*`).join(" ")} ET\n`)));
}

/**
 * A line drawn at `x` points from the page's left side, 14 points under the
 * line before it, in Helvetica at 11 points or `size`. With `sameRow`, it is
 * drawn on the row of the line before it, as a large capital printed beside
 * two lines of text, whose position no reading can measure.
 */
export interface PositionedLine {
  x: number;
  text: string;
  size?: number;
  sameRow?: true;
}

/** A PDF of one page per entry of `pages`, each line drawn where it says (issue #195). textPdf draws every line at x = 72. */
export function positionedPdf(pages: PositionedLine[][]): Buffer {
  return pdfOf(
    pages.map((lines) => {
      let row = -1;
      const drawn = lines.map(({ x, text, size, sameRow }) => {
        if (!sameRow) row++;
        return `/F1 ${size ?? 11} Tf 1 0 0 1 ${x} ${720 - 14 * row} Tm (${escaped(text)}) Tj`;
      });
      return lines.length === 0 ? "" : `BT ${drawn.join(" ")} ET\n`;
    }),
  );
}

/** A PDF of one page per content stream, in Helvetica. */
function pdfOf(contents: string[]): Buffer {
  const objects: string[] = [];
  const pageIds = contents.map((_, i) => 4 + 2 * i);
  objects[1] = "<< /Type /Catalog /Pages 2 0 R >>";
  objects[2] = `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(" ")}] /Count ${contents.length} >>`;
  objects[3] = "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>";
  contents.forEach((content, i) => {
    objects[pageIds[i]] = `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents ${pageIds[i] + 1} 0 R >>`;
    objects[pageIds[i] + 1] = `<< /Length ${Buffer.byteLength(content, "latin1")} >>\nstream\n${content}endstream`;
  });

  let pdf = "%PDF-1.4\n";
  const offsets: number[] = [];
  for (let id = 1; id < objects.length; id++) {
    offsets[id] = Buffer.byteLength(pdf, "latin1");
    pdf += `${id} 0 obj\n${objects[id]}\nendobj\n`;
  }
  const xref = Buffer.byteLength(pdf, "latin1");
  pdf += `xref\n0 ${objects.length}\n0000000000 65535 f \n`;
  for (let id = 1; id < objects.length; id++) pdf += `${String(offsets[id]).padStart(10, "0")} 00000 n \n`;
  pdf += `trailer\n<< /Size ${objects.length} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(pdf, "latin1");
}

/** A line as a PDF string in WinAnsi, which holds Spanish's accented letters as Latin-1 does. */
function escaped(line: string): string {
  return line.replace(/[\\()]/g, "\\$&");
}
