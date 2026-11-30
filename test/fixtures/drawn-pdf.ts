// Invented PDFs for the tests of the page check (issue #89), written here and
// never by the tool. Like text-pdf.ts, each page is a list of lines down the
// left margin, one under another, in Helvetica; but a line may be drawn in a
// way neither of the build's text readings sees:
//
// - as a picture of the line, as a scanned paragraph is, which poppler renders
//   from a text PDF of that line;
// - as shapes, the outline of each letter filled as a path, which poppler's
//   cairo output gives for each letter of a text PDF of that line.
//
// Either may carry an invisible reading at its place (text drawn in render
// mode 3, which a reading takes and the eye and OCR do not see), so a test
// can give a page whose reading differs from what is printed on it by exactly
// the words it chooses.

import { spawn } from "node:child_process";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { deflateSync } from "node:zlib";

import { temporaryFolder } from "./temporary-folder.ts";
import { textPdf } from "./text-pdf.ts";

/** A line of a page: drawn as text, or as a picture or shapes of `shows`, with `reads` as its invisible reading at its place. */
export type DrawnLine = string | { image: string; reads?: string } | { shapes: string; reads?: string };

const WIDTH = 612;
const HEIGHT = 792;
/** How finely a line drawn as a picture is rendered: as finely as the page check reads a page, so OCR reads it as it would a scan. */
const IMAGE_DPI = 300;

/** A PDF of one page per entry of `pages`, each page's lines drawn in order from its top, at the places textPdf puts them. */
export async function drawnPdf(pages: DrawnLine[][]): Promise<Buffer> {
  const objects: string[] = [];
  const binary = new Map<number, Buffer>();
  objects[1] = "<< /Type /Catalog /Pages 2 0 R >>";
  objects[3] = "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>";
  const pageIds: number[] = [];
  for (const lines of pages) {
    const pageId = objects.length;
    const contentId = pageId + 1;
    pageIds.push(pageId);
    const images = lines.map((line) => (typeof line !== "string" && "image" in line ? line.image : ""));
    const shapes = lines.map((line) => (typeof line !== "string" && "shapes" in line ? line.shapes : ""));
    let content = "";
    let xObjects = "";
    if (images.some((line) => line !== "")) {
      // The picture covers the whole page, white where no line is drawn, so it is drawn first and the text over it.
      const imageId = contentId + 1;
      const { width, height, gray } = await rendered(textPdf([images]));
      const stream = deflateSync(gray);
      objects[imageId] = `<< /Type /XObject /Subtype /Image /Width ${width} /Height ${height} /ColorSpace /DeviceGray /BitsPerComponent 8 /Filter /FlateDecode /Length ${stream.length} >>\nstream\n`;
      binary.set(imageId, stream);
      xObjects = ` /XObject << /Im1 ${imageId} 0 R >>`;
      content += `q ${WIDTH} 0 0 ${HEIGHT} 0 0 cm /Im1 Do Q\n`;
  }
    if (shapes.some((line) => line !== "")) content += `${await outlines(textPdf([shapes]))}\n`;
    const text = lines.map((line) => (typeof line === "string" ? `0 Tr (${escaped(line)}) Tj T*` : `3 Tr (${escaped(line.reads ?? "")}) Tj 0 Tr T*`));
    content += `BT /F1 11 Tf 14 TL 72 720 Td ${text.join(" ")} ET\n`;
    objects[pageId] = `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${WIDTH} ${HEIGHT}] /Resources << /Font << /F1 3 0 R >>${xObjects} >> /Contents ${contentId} 0 R >>`;
    objects[contentId] = `<< /Length ${Buffer.byteLength(content, "latin1")} >>\nstream\n${content}endstream`;
  }
  objects[2] = `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(" ")}] /Count ${pages.length} >>`;

  const parts: Buffer[] = [Buffer.from("%PDF-1.4\n", "latin1")];
  let length = parts[0].length;
  const push = (part: Buffer) => {
    parts.push(part);
    length += part.length;
  };
  const offsets: number[] = [];
  for (let id = 1; id < objects.length; id++) {
    offsets[id] = length;
    push(Buffer.from(`${id} 0 obj\n${objects[id]}`, "latin1"));
    const stream = binary.get(id);
    if (stream) push(Buffer.concat([stream, Buffer.from("\nendstream", "latin1")]));
    push(Buffer.from("\nendobj\n", "latin1"));
  }
  const xref = length;
  let tail = `xref\n0 ${objects.length}\n0000000000 65535 f \n`;
  for (let id = 1; id < objects.length; id++) tail += `${String(offsets[id]).padStart(10, "0")} 00000 n \n`;
  tail += `trailer\n<< /Size ${objects.length} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  push(Buffer.from(tail, "latin1"));
  return Buffer.concat(parts);
}

/** A one-page PDF rendered by poppler in greyscale, as its width, height and one byte per pixel from the top. */
async function rendered(pdf: Buffer): Promise<{ width: number; height: number; gray: Buffer }> {
  const pgm = await run("pdftoppm", ["-gray", "-r", String(IMAGE_DPI), "-singlefile", "-"], pdf);
  const header = /^P5\s+(\d+)\s+(\d+)\s+255\s/.exec(pgm.subarray(0, 64).toString("latin1"));
  if (!header) throw new Error("pdftoppm did not give a greyscale image");
  const width = Number(header[1]);
  const height = Number(header[2]);
  return { width, height, gray: pgm.subarray(header[0].length, header[0].length + width * height) };
}

/** The letters of a one-page PDF as filled paths in a PDF page's content, from the outlines poppler's cairo output draws them with. */
async function outlines(pdf: Buffer): Promise<string> {
  // pdftocairo writes SVG only to a file.
  const folder = await temporaryFolder();
  const input = join(folder, "page.pdf");
  const output = join(folder, "page.svg");
  await writeFile(input, pdf);
  await run("pdftocairo", ["-svg", input, output], Buffer.alloc(0));
  const svg = await readFile(output, "utf8");
  const glyphs = new Map<string, string>();
  // A glyph with nothing to draw, as a space, has no path.
  for (const [, , id, inside] of svg.matchAll(/<(g|symbol)\b[^>]*\bid="(glyph[^"]*)"[^>]*>([\s\S]*?)<\/\1>/g)) glyphs.set(id, /<path\b[^>]*\bd="([^"]*)"/.exec(inside)?.[1] ?? "");
  const paths: string[] = [];
  for (const [, id, x, y] of svg.matchAll(/<use\b[^>]*xlink:href="#([^"]+)"[^>]*\bx="([-\d.]+)"[^>]*\by="([-\d.]+)"/g)) {
    const d = glyphs.get(id);
    if (d === undefined) throw new Error(`pdftocairo's SVG uses a glyph it does not define: ${id}`);
    if (d.trim() !== "") paths.push(pathOf(d, Number(x), Number(y)));
  }
  if (paths.length === 0) throw new Error("pdftocairo's SVG drew no letters");
  return `0 g ${paths.join(" ")} f`;
}

/** An SVG path of absolute moves, lines and curves, at (x, y) from the page's top, as PDF path operators from its bottom. */
function pathOf(d: string, x: number, y: number): string {
  const tokens = d.trim().split(/[\s,]+/);
  const out: string[] = [];
  const point = (i: number) => `${(x + Number(tokens[i])).toFixed(3)} ${(HEIGHT - (y + Number(tokens[i + 1]))).toFixed(3)}`;
  for (let i = 0; i < tokens.length; ) {
    const command = tokens[i];
    if (command === "M") (out.push(`${point(i + 1)} m`), (i += 3));
    else if (command === "L") (out.push(`${point(i + 1)} l`), (i += 3));
    else if (command === "C") (out.push(`${point(i + 1)} ${point(i + 3)} ${point(i + 5)} c`), (i += 7));
    else if (command === "Z") (out.push("h"), (i += 1));
    else throw new Error(`pdftocairo's SVG has a path command this fixture does not read: ${command}`);
  }
  return out.join(" ");
}

function escaped(line: string): string {
  return line.replace(/[\\()]/g, "\\$&");
}

/** What a poppler program printed, given `input` on its standard input. */
function run(program: string, args: string[], input: Buffer): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const child = spawn(program, args, { stdio: ["pipe", "pipe", "pipe"] });
    const out: Buffer[] = [];
    let stderr = "";
    child.stdout.on("data", (chunk: Buffer) => out.push(chunk));
    child.stderr.setEncoding("utf8").on("data", (chunk: string) => (stderr += chunk));
    child.once("error", reject);
    child.stdin.on("error", () => {});
    child.once("close", (code) => (code === 0 ? resolve(Buffer.concat(out)) : reject(new Error(stderr.trim() || `${program} exited with code ${code}`))));
    child.stdin.end(input);
  });
}
