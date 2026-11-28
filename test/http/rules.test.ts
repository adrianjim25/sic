// Test place two: the running tool, started on a copy of the repository's own
// library folder, which holds the Reglas de Procedimiento Civil (issue #7).
// Expected values are read from the PDF by eye.

import { test } from "node:test";
import assert from "node:assert/strict";
import { cp, mkdtemp, readFile } from "node:fs/promises";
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
