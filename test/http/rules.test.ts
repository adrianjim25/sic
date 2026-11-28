// Test place two: the running tool, started on a copy of the repository's own
// library folder, which holds the Reglas de Procedimiento Civil (issue #7).
// Expected values are read from the PDF by eye.

import { test } from "node:test";
import assert from "node:assert/strict";
import { cp, mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { searchResults } from "./search-results.ts";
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

test("the chapter rail lists the ten chapters of the Rules, and each one jumps to its heading", async () => {
  const page = await (await fetch(tool.url)).text();
  const rail = /<nav class="rail"[^>]*>([\s\S]*?)<\/nav>/.exec(page)?.[1] ?? "";
  const hrefs = [...rail.matchAll(/href="#([^"]*)"/g)].map(([, id]) => id);
  assert.deepEqual(hrefs, ["I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X"].map((n) => `rpc-capitulo-${n}`));
  for (const id of hrefs) assert.match(page, new RegExp(`<h2\\b[^>]*\\bid="${id}"`));
  assert.ok(rail.includes("Capítulo I</span> <span class=\"name\">ALCANCE DE ESTAS REGLAS"));
});

test("typing 52.2 jumps to Regla 52.2, and a rule group's number to the group", async () => {
  const jump = (to: string) => fetch(new URL(`/jump?to=${encodeURIComponent(to)}`, tool.url), { redirect: "manual" });
  assert.equal((await jump("52.2")).headers.get("location"), "/#rpc-52.2");
  assert.equal((await jump("Regla 47")).headers.get("location"), "/#rpc-47");
  assert.equal((await jump("36")).headers.get("location"), "/#rpc-36");
  const page = await (await fetch(tool.url)).text();
  assert.match(page, /<article\b[^>]*\bid="rpc-52\.2"/);
  assert.match(page, /<div class="rule-group" id="rpc-36"/);

  // There is no Regla 52.9 and no Regla 75; neither lands on a neighbour.
  for (const to of ["52.9", "75"]) {
    const response = await jump(to);
    assert.equal(response.status, 404);
    assert.equal(response.headers.get("location"), null);
  }
});

test("searching \"apelacion\" finds \"apelación\", whatever the case", async () => {
  for (const q of ["apelacion", "APELACIÓN"]) {
    const page = await (await fetch(new URL(`/search?q=${encodeURIComponent(q)}`, tool.url))).text();
    const marked = [...page.matchAll(/<mark>([^<]*)<\/mark>/g)].map(([, words]) => words);
    assert.ok(marked.includes("apelación"), `searching ${q} marks "apelación"`);
    assert.ok(marked.every((words) => /^apelaci[oó]n$/i.test(words)), `searching ${q} marks only the word: ${marked.join(", ")}`);
  }
});

test("a search for a citation with periods in it finds it, and shows its whole sentence", async () => {
  const search = async (q: string) =>
    searchResults(await (await fetch(new URL(`/search?q=${encodeURIComponent(q)}`, tool.url))).text());

  // Regla 44.2, third sentence: the law's number follows "Núm.".
  const fondo =
    "Las cantidades recaudadas por sanciones económicas impuestas a las partes o a sus abogados o abogadas ingresarán en el Fondo Especial de la Rama Judicial creado mediante la Ley Núm. 235 de 12 de agosto de 1998, según enmendada, para ser utilizados de la forma y para los fines allí expuestos.";
  assert.deepEqual(
    (await search("ley num. 235")).filter((r) => r.link === "/#rpc-44.2"),
    [{ link: "/#rpc-44.2", heading: "Regla 44.2 Costas y sanciones interlocutorias", sentence: fondo.replace("Ley Núm. 235", "[Ley Núm. 235]") }],
  );
  assert.deepEqual(
    (await search("Fondo Especial")).filter((r) => r.link === "/#rpc-44.2").map((r) => r.sentence),
    [fondo.replace("Fondo Especial", "[Fondo Especial]")],
  );

  // Regla 55.4(b) is one sentence, ending with a cite to the L.P.R.A.
  const inciso =
    "(b) Al Ministerio Fiscal, en todo caso en que, a los fines de lograr su posterior inscripción en el Registro de la Propiedad, se solicite la convalidación de las sentencias a las cuales se refiere el Art. 45 de la Ley Hipotecaria y del Registro de la Propiedad, 30 L.P.R.A. sec. 2208.";
  for (const [q, printed] of [
    ["Art. 45", "Art. 45"],
    ["30 L.P.R.A. sec. 2208", "30 L.P.R.A. sec. 2208"],
    ["lprA", undefined],
  ] as const) {
    const sentences = (await search(q)).filter((r) => r.link === "/#rpc-55.4").map((r) => r.sentence);
    assert.deepEqual(sentences, printed === undefined ? [] : [inciso.replace(printed, `[${printed}]`)], `searching ${q}`);
  }
});
