// Test place two: the running tool, started on a copy of the repository's own
// library folder, which holds the Reglas de Procedimiento Civil (issue #7).
// Expected values are read from the PDF by eye.

import { test } from "node:test";
import assert from "node:assert/strict";
import { cp, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { startTool } from "./tool.ts";

const REPOSITORY = fileURLToPath(new URL("../../", import.meta.url));

// The tool writes into the library folder it is given, so it gets a copy. The
// definition names its PDF by a path relative to itself, so the sources come too.
const library = join(await mkdtemp(join(tmpdir(), "lex-workbench-")), "library");
await cp(join(REPOSITORY, "library"), library, { recursive: true });
const tool = await startTool(library);
test.after(() => tool.stop());

test("starting the tool writes the plain list of every provision as the build found it, with its pages", async () => {
  const list = await readFile(join(library, "provisions", "rpc.txt"), "utf8");
  const lines = list.split("\n");

  assert.ok(lines.includes("Capítulo I. ALCANCE DE ESTAS REGLAS"));
  assert.ok(lines.includes("  Regla 1. Alcance de estas reglas (p. 15)"));
  assert.ok(lines.includes("  Regla 3. Jurisdicción, competencia y traslado (p. 15), a rule group"));
  assert.ok(lines.includes("    Regla 3.1. Jurisdicción (p. 15)"));
  assert.ok(lines.includes("    Regla 4.4. Emplazamiento personal (pp. 17–19)"));
  assert.ok(lines.includes("    Regla 20.6. Sobrante de fondos no distribuidos luego de compensar a la clase y pagar los gastos y honorarios de abogados (p. 40)"));
  assert.ok(lines.includes("  Regla 47. Reconsideración (p. 88)"));
  assert.ok(lines.includes("  Capítulo: 10"));
  assert.ok(lines.includes("  Regla: 74 (55 rule groups with 260 provisions beneath them, and 19 that stand alone)"));
  // Every heading of a Regla, once each.
  assert.equal(lines.filter((line) => /^ *Regla \d/.test(line)).length, 334);
});

test("starting the tool writes the check report, with the excluding rules and the poppler version", async () => {
  const report = await readFile(join(library, "check-report.md"), "utf8");
  assert.match(report, /poppler pdftotext \d+\.\d+\.\d+/);
  assert.ok(report.includes("| Table of contents | exclusion | 2–14 | every line | 389 |"));
  assert.ok(report.includes("| Running header | exclusion | every page | `/^Reglas de Procedimiento Civil de Puerto Rico$/` | 111 |"));
  assert.ok(report.includes("| Page number | exclusion | every page | `/^\\d+$/` | 112 |"));
  assert.ok(report.includes("| The Secretariado's note on the title page | compiler's note | 1 | from `/^1 Aprobadas por el Tribunal Supremo/` to the end of the page | 6 |"));
  assert.ok(report.includes("| Title page | front matter | 1 | every line | 3 |"));
  assert.ok(report.includes("- page 115, line 7: Regla 45. Si se demuestra al Tribunal que la parte demandada tiene alguna reclamación"));
  assert.ok(report.includes("- 4.5 (d) follows (b)"));
});

test("the Reader indents each inciso as the PDF does", async () => {
  const page = await (await fetch(tool.url)).text();
  const card = /<article\b[^>]*data-address="rpc 3\.1"[^>]*>([\s\S]*?)<\/article>/.exec(page)?.[1] ?? "";
  const paragraphs = [...card.matchAll(/<p\b([^>]*)>([^<]{0,12})/g)].map(([, attributes, start]) => ({
    depth: /class="depth-(\d)"/.exec(attributes)?.[1],
    inciso: /data-inciso="([^"]*)"/.exec(attributes)?.[1],
    start,
  }));
  assert.deepEqual(paragraphs, [
    { depth: "0", inciso: "(a)", start: "(a) El Tribu" },
    { depth: "1", inciso: "(a)(1)", start: "(1) sobre to" },
    { depth: "1", inciso: "(a)(2)", start: "(2) sobre la" },
    { depth: "0", inciso: "(b)", start: "(b) El tribu" },
  ]);
  const css = await (await fetch(new URL("/reader.css", tool.url))).text();
  assert.match(css, /\.depth-1\s*\{[^}]*margin-left/);
});

test("the check report and the Reader show that the mechanical check passed on the Rules' PDF", async () => {
  const report = await readFile(join(library, "check-report.md"), "utf8");
  assert.match(report, /^Mechanical check: passed on \d{4}-\d{2}-\d{2}, against poppler pdftotext \d+\.\d+\.\d+, -raw/m);
  assert.ok(report.includes("- page 31: \"d e la Regla 10.2\" read as \"de la Regla 10.2\""));

  const page = await (await fetch(tool.url)).text();
  const section = /<section\b[^>]*data-body-of-law="rpc"[^>]*>([\s\S]*?)<\/section>/.exec(page)?.[1] ?? "";
  assert.match(section, /<p\b[^>]*class="check passed"[^>]*>Mechanical check passed on <time datetime="\d{4}-\d{2}-\d{2}">/);
});

test("each card's text status names the Judiciary's compilation, its publisher, its own currency statement and the page", async () => {
  const page = await (await fetch(tool.url)).text();
  const status = statusOf(cardOf(page, "rpc 47"));
  assert.equal(status?.mark, "unconfirmed");
  assert.ok(status?.detail.includes("Source Reglas de Procedimiento Civil de Puerto Rico (según enmendadas)"), status?.detail);
  assert.ok(status?.detail.includes("Publisher Secretariado de la Conferencia Judicial y Notarial del Tribunal Supremo de Puerto Rico"));
  assert.ok(status?.detail.includes("“contiene las enmiendas aprobadas por vía estatutaria hasta marzo de 2023”"));
  assert.ok(status?.detail.includes("Official The publisher does not say whether it is official."));
  assert.ok(status?.detail.includes("Page p. 88"));
});

test("the Rules show amendments checked through 26 November 2026 and the four bills awaiting signature listed in #1", async () => {
  const page = await (await fetch(tool.url)).text();
  const head = /<section\b[^>]*data-body-of-law="rpc"[^>]*>([\s\S]*?)<article\b/.exec(page)?.[1] ?? "";
  assert.match(visibleText(head), /Amendments checked through 2026-11-26 ?\./);

  const bills = (address: string) => statusOf(cardOf(page, address))?.detail.match(/Bill awaiting signature [^]*?(?= Bill awaiting signature|$)/g) ?? [];
  assert.deepEqual(bills("rpc 40.2"), ["Bill awaiting signature P. de la C. 887, sent to the Governor on 2026-11-17"]);
  assert.deepEqual(bills("rpc 60"), [
    "Bill awaiting signature P. del S. 53, sent to the Governor on a date not recorded",
    "Bill awaiting signature P. de la C. 1393, sent to the Governor on a date not recorded",
  ]);
  for (const address of ["rpc 37.2", "rpc 37.5", "rpc 37.6"]) {
    assert.deepEqual(bills(address), ["Bill awaiting signature P. de la C. 1397, sent to the Governor on a date not recorded"], address);
  }
  assert.deepEqual(bills("rpc 37.3"), []);
  assert.equal(statusOf(cardOf(page, "rpc 40.2"))?.mark, "attention");
});

test("the official page opens beside a provision, rendered from the verified PDF when it is asked for", async () => {
  const page = await (await fetch(tool.url)).text();
  const card = cardOf(page, "rpc 37.2");
  const images = [...card.matchAll(/<img\b[^>]*data-src="([^"]*)"/g)].map((m) => m[1]);
  assert.deepEqual(images, ["/page/rpc/71.png", "/page/rpc/72.png"], "one image for each page the provision is on, loaded only when asked for");
  assert.match(card, /<details\b[^>]*class="official-page"/);

  const image = await fetch(new URL("/page/rpc/88.png", tool.url));
  assert.equal(image.status, 200);
  assert.equal(image.headers.get("content-type"), "image/png");
  const bytes = new Uint8Array(await image.arrayBuffer());
  assert.deepEqual([...bytes.slice(0, 8)], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

  for (const missing of ["/page/rpc/0.png", "/page/rpc/127.png", "/page/rpc/abc.png", "/page/rpc/1e1.png", "/page/nada/1.png"]) {
    assert.equal((await fetch(new URL(missing, tool.url))).status, 404, missing);
  }
});

test("a page is not rendered from a PDF that changed after the build verified it", async (t) => {
  const changed = join(await mkdtemp(join(tmpdir(), "lex-workbench-")), "library");
  await cp(join(REPOSITORY, "library"), changed, { recursive: true });
  const other = await startTool(changed);
  t.after(() => other.stop());
  const pdf = join(changed, "sources", "rpc", "reglas-de-procedimiento-civil-marzo-2023.es.pdf");
  await writeFile(pdf, Buffer.concat([await readFile(pdf), Buffer.from("\n% changed\n")]));

  const image = await fetch(new URL("/page/rpc/88.png", other.url));
  assert.equal(image.status, 409);
  assert.match(await image.text(), /changed since/);
});

/** The inner HTML of the card with this address. */
function cardOf(html: string, address: string): string {
  const pattern = new RegExp(`<article\\b[^>]*\\bdata-address="${address.replace(/\./g, "\\.")}"[^>]*>([\\s\\S]*?)<\\/article>`);
  const card = pattern.exec(html)?.[1];
  assert.ok(card !== undefined, `there is a card for ${address}`);
  return card;
}

function statusOf(card: string): { mark: string; detail: string } | undefined {
  const match = /<details\b[^>]*class="status"[^>]*data-status="([^"]*)"[^>]*>\s*<summary\b[^>]*>[\s\S]*?<\/summary>([\s\S]*?)<\/details>/.exec(card);
  return match ? { mark: match[1], detail: visibleText(match[2]) } : undefined;
}

function visibleText(html: string): string {
  return html
    .replace(/<[^>]*>/g, " ")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim();
}
