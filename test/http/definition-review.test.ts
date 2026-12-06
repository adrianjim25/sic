// Test place two: the review page for a definition (issue #88), where the
// lawyer checks a new or changed definition's split against the base PDF
// before signing its amendment register (ADR 0007). It runs the trial build
// when opened and writes nothing. Expected values are written by hand from the
// fixtures' text.

import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readdir, readFile, writeFile } from "node:fs/promises";
import { join, relative } from "node:path";

import { signRegisterWithTestPassphrase, signWithTestPassphrase } from "../fixtures/passphrase.ts";
import { positionedPdf, textPdf } from "../fixtures/text-pdf.ts";
import { copyWithPlazasText, copyWithUnregisteredMercados, copyWithUnregisteredPlazas, PLAZAS_PAGES } from "../fixtures/trial.ts";
import { copyOfFixture } from "../fixtures/copy.ts";
import { visibleText } from "./cards.ts";
import { startTool } from "./tool.ts";

const REVIEW = (shortName: string) => `/definition-review/${shortName}`;

/** The part of a page in the element with the class given, or "" when there is none. */
function sectionOf(html: string, className: string): string {
  return new RegExp(`<section\\b[^>]*class="${className}"[^>]*>([\\s\\S]*?)</section>`).exec(html)?.[1] ?? "";
}

/** The lines set aside by the rule named, as the page lists them, each as its visible text. */
function linesTakenBy(html: string, rule: string): string[] {
  const group = new RegExp(`<article\\b[^>]*data-rule="${rule}"[^>]*>([\\s\\S]*?)</article>`).exec(sectionOf(html, "set-aside"))?.[1] ?? "";
  return [...group.matchAll(/<li\b[^>]*>([\s\S]*?)<\/li>/g)].map((m) => visibleText(m[1]));
}

// Plazas with a running header on every page, and a rule meant for that header
// whose pattern also takes a line of Artículo 2. Both readings leave the line
// out, so the mechanical check passes: only the review page shows it.
const HEADER = "Reglamento de Plazas";
const TAKEN = "Reglamento de Plazas: en verano abren a las cinco.";
const PAGES_WITH_HEADER: string[][] = [
  [HEADER, "Artículo 1. Alcance.", "Este Reglamento rige las plazas de Villa Inventada."],
  [HEADER, "Artículo 2. Horario.", "Las plazas abren a las seis, salvo lo que dispone el Artículo 3.", TAKEN],
  [HEADER, "Artículo 3. Fiestas.", "En días de fiesta las plazas cierran a la medianoche."],
];
const headerRule = (definition: Record<string, unknown>) => {
  definition.exclusions = [{ name: "Running header", line: "^Reglamento de Plazas" }];
};

test("a rule that sets aside a line of a provision passes the mechanical check, and the review page shows that line in full, under that rule, with its page", async (t) => {
  const library = await copyWithUnregisteredPlazas(PAGES_WITH_HEADER, { definition: headerRule });
  const tool = await startTool(library);
  t.after(() => tool.stop());

  const response = await fetch(new URL(REVIEW("plazas"), tool.url));

  assert.equal(response.status, 200);
  const html = await response.text();
  assert.match(visibleText(sectionOf(html, "trial")), /Trial build Passed/);
  assert.deepEqual(linesTakenBy(html, "Running header"), [
    `Page 1, line 1: ${HEADER}`,
    `Page 2, line 1: ${HEADER}`,
    `Page 2, line 4: ${TAKEN}`,
    `Page 3, line 1: ${HEADER}`,
  ]);
});

/** The headings the review page lists, in order, each as its name and the page it is on. */
function headingsListed(html: string): { name: string; page: string; image?: string }[] {
  return [...sectionOf(html, "headings").matchAll(/<li\b[^>]*class="heading[^"]*"[^>]*data-page="(\d+)"[^>]*>([\s\S]*?)<\/li>/g)].map(([, page, item]) => {
    const image = /<img\b[^>]*src="([^"]*)"/.exec(item)?.[1];
    return { name: visibleText(/<span class="name">([\s\S]*?)<\/span>/.exec(item)?.[1] ?? ""), page, ...(image ? { image: image.replace(/&amp;/g, "&") } : {}) };
  });
}

test("every heading the split found is listed in order, and its PDF page, rendered from the signed PDF, can be shown beside it", async (t) => {
  const pages = [
    ["CAPÍTULO I. DISPOSICIONES GENERALES", "Artículo 1. Alcance.", "Este Reglamento rige las plazas de Villa Inventada."],
    ["CAPÍTULO II. HORARIOS", "Artículo 2. Horario.", "Las plazas abren a las seis, salvo lo que dispone el Artículo 3."],
    ["Artículo 3. Fiestas.", "En días de fiesta las plazas cierran a la medianoche."],
  ];
  const library = await copyWithUnregisteredPlazas(pages, {
    definition: (definition) => {
      definition.structure = [{ name: "Capítulo", word: "CAPÍTULO", number: "[IVXL]+", separator: "." }];
    },
  });
  const tool = await startTool(library);
  t.after(() => tool.stop());

  const html = await (await fetch(new URL(REVIEW("plazas"), tool.url))).text();

  const headings = headingsListed(html);
  assert.deepEqual(
    headings.map(({ name, page }) => [name, page]),
    [
      ["Capítulo I. DISPOSICIONES GENERALES", "1"],
      ["Artículo 1. Alcance.", "1"],
      ["Capítulo II. HORARIOS", "2"],
      ["Artículo 2. Horario.", "2"],
      ["Artículo 3. Fiestas.", "3"],
    ],
  );
  const shown = headings[3].image;
  assert.ok(shown, "Artículo 2's page can be shown beside it");
  const image = await fetch(new URL(shown, tool.url));
  assert.equal(image.status, 200);
  assert.equal(image.headers.get("content-type"), "image/png");
  assert.deepEqual([...new Uint8Array(await image.arrayBuffer()).slice(0, 4)], [0x89, 0x50, 0x4e, 0x47]);
  // A page is rendered only from the PDF the review page showed.
  const other = await fetch(new URL(shown.replace(/pdf=[0-9a-f]{64}/, `pdf=${"0".repeat(64)}`), tool.url));
  assert.equal(other.status, 404);
});

/** The items listed under a heading of a section, each as its visible text. */
function listedUnder(html: string, className: string, heading: string): string[] {
  const after = sectionOf(html, className).split(`<h3>${heading}</h3>`)[1] ?? "";
  const list = /^\s*<ul>([\s\S]*?)<\/ul>/.exec(after)?.[1] ?? "";
  return [...list.matchAll(/<li\b[^>]*>([\s\S]*?)<\/li>/g)].map((m) => visibleText(m[1]));
}

test("a rule group's heading is listed as one, just before its first member, which stands a step further in", async (t) => {
  const tool = await startTool(await copyOfFixture());
  t.after(() => tool.stop());

  const html = await (await fetch(new URL(REVIEW("riego"), tool.url))).text();

  const items = [...sectionOf(html, "headings").matchAll(/<li\b[^>]*class="heading depth-(\d)"[^>]*data-kind="([^"]*)"[^>]*>[\s\S]*?<span class="name">([\s\S]*?)<\/span>/g)].map(
    ([, depth, kind, name]) => [visibleText(name), kind, depth],
  );
  assert.deepEqual(items.slice(0, 5), [
    ["Capítulo I. DISPOSICIONES GENERALES", "structure", "0"],
    ["Norma 1. Alcance.", "provision", "1"],
    ["Norma 2. Turnos de riego., a rule group", "rule group", "1"],
    ["Norma 2.1. Primer turno.", "provision", "2"],
    ["Norma 2.2. Segundo turno.", "provision", "2"],
  ]);
});

test("the compiler's notes and the front matter are shown in full, and so are the headings read as a sentence's next line and the inciso labels that skip ahead", async (t) => {
  const library = await copyWithUnregisteredMercados({
    firstLines: ["EXPOSICIÓN DE MOTIVOS", "La Villa quiere mercados ordenados.", ""],
    lines: [
      "Sección 1.4.- Puestos.",
      "(a) Los puestos se asignan según el apartado Núm.",
      "Sección 1.2.- de esta Ordenanza.",
      "(c) Nadie tiene más de un puesto. [Nota: Véase la Ley 9-2025.]",
      "[Nota: La Sección 1.4 se añadió en 2025.]",
    ],
    definition: (definition) => {
      definition.markedCompilersNotes = [{ name: "Nota entre corchetes", opens: "[Nota:", closes: "]" }];
      definition.frontMatter = [{ name: "Exposición de Motivos", pages: { first: 1, last: 1 }, line: "^(EXPOSICIÓN DE MOTIVOS|La Villa quiere mercados ordenados\\.)$" }];
      definition.compilersNotes = [{ name: "Nota del compilador", line: "^\\[Nota:.*\\]$" }];
    },
  });
  const tool = await startTool(library);
  t.after(() => tool.stop());

  const html = await (await fetch(new URL(REVIEW("mercados"), tool.url))).text();

  assert.match(visibleText(sectionOf(html, "trial")), /Trial build Passed/);
  assert.deepEqual(listedUnder(html, "notes", "Front matter"), ["EXPOSICIÓN DE MOTIVOS La Villa quiere mercados ordenados."]);
  assert.deepEqual(listedUnder(html, "notes", "Compiler's notes set aside by whole lines"), ["[Nota: La Sección 1.4 se añadió en 2025.]"]);
  assert.deepEqual(listedUnder(html, "notes", "Compiler's notes found inside provisions"), ["mercados 1.4, page 2 (Nota entre corchetes): [Nota: Véase la Ley 9-2025.]"]);
  assert.deepEqual(listedUnder(html, "to-check", "Lines that open like a heading of a provision found elsewhere, read as text"), ["Page 2, line 16: Sección 1.2.- de esta Ordenanza."]);
  assert.deepEqual(listedUnder(html, "to-check", "Inciso labels that skip ahead"), ["1.4 (c) follows (a)"]);
});

test("each spacing fix is listed, even where the trial build fails because a text file's second reading cannot confirm it", async (t) => {
  // A text file is read twice the same way, so its second reading keeps the gap and the mechanical check fails.
  // The review page still shows what the split found.
  const library = await copyWithUnregisteredMercados({
    lines: ["Sección 1.4.- Puestos.", "(a) Los puestos se asig nan por sorteo."],
    definition: (definition) => {
      definition.spacingFixes = [{ page: 2, printed: "asig nan", reads: "asignan" }];
    },
  });
  const tool = await startTool(library);
  t.after(() => tool.stop());

  const html = await (await fetch(new URL(REVIEW("mercados"), tool.url))).text();

  assert.match(visibleText(sectionOf(html, "trial")), /Trial build Failed/);
  assert.deepEqual(listedUnder(html, "to-check", "Spacing fixes"), ['Page 2: "asig nan" read as "asignan"']);
});

test("the references to bodies of law the Library does not hold are counted by body of law", async (t) => {
  const pages = [
    ["Artículo 1. Alcance.", "Este Reglamento rige las plazas, según la Ley de Municipios."],
    ["Artículo 2. Horario.", "Las plazas abren a las seis, como dispone la Ley de Aguas."],
    ["Artículo 3. Fiestas.", "En días de fiesta cierran tarde, según la Ley de Municipios", "y la Ley de Huertos Comunitarios."],
  ];
  const library = await copyWithUnregisteredPlazas(pages, {
    definition: (definition) => {
      definition.crossReferences = {
        range: "^a$",
        patterns: [
          {
            name: "A ley by name",
            reads: "body of law",
            pattern: "\\b(?<body>Ley\\s+de\\s+(?:Huertos\\s+Comunitarios|Municipios|Aguas))\\b",
            examples: [
              { phrase: "Ley de Huertos Comunitarios", names: [], body: "Ley de Huertos Comunitarios" },
              { phrase: "Ley de Municipios", names: [], body: "Ley de Municipios" },
            ],
          },
        ],
        notCrossReferences: ["este Reglamento"],
      };
    },
  });
  const tool = await startTool(library);
  t.after(() => tool.stop());

  const html = await (await fetch(new URL(REVIEW("plazas"), tool.url))).text();

  assert.match(visibleText(sectionOf(html, "trial")), /Trial build Passed/);
  // The Library holds the Ley de Huertos Comunitarios, so it is not counted.
  const counted = [...sectionOf(html, "outside").matchAll(/<li\b[^>]*>([\s\S]*?)<\/li>/g)].map((m) => visibleText(m[1]));
  assert.deepEqual(counted, ["Ley de Municipios: 2 references", "Ley de Aguas: 1 reference"]);
});

const sha256 = async (path: string) => createHash("sha256").update(await readFile(path)).digest("hex");

test("the page shows the fingerprints of the definition and the base PDF, and the register as it will be signed", async (t) => {
  const library = await copyWithUnregisteredPlazas();
  const tool = await startTool(library);
  t.after(() => tool.stop());

  const html = await (await fetch(new URL(REVIEW("plazas"), tool.url))).text();

  const reviewed = visibleText(sectionOf(html, "fingerprints"));
  assert.ok(reviewed.includes(`definition.json, SHA-256 fingerprint ${await sha256(join(library, "bodies", "plazas", "definition.json"))}`), reviewed);
  assert.ok(reviewed.includes(`texto.pdf, SHA-256 fingerprint ${await sha256(join(library, "bodies", "plazas", "texto.pdf"))}`), reviewed);
  // Plazas has no register yet: the first is no. 1, with the three provisions found and no law.
  const register = visibleText(sectionOf(html, "register"));
  assert.match(register, /Register number 1\b/);
  assert.match(register, /Provision identities 3\b/);
  assert.match(register, /Laws: none\./);
});

test("a body of law with laws in its register shows each law with the provisions it touches and its link, as the register command shows them", async (t) => {
  const library = await copyOfFixture();
  const tool = await startTool(library);
  t.after(() => tool.stop());

  const html = await (await fetch(new URL(REVIEW("huertos"), tool.url))).text();

  const register = visibleText(sectionOf(html, "register"));
  assert.match(register, /Register number 4\b/);
  assert.ok(register.includes("texto.txt, SHA-256 fingerprint 1d068ea2393b9b4bb9c72b9e8e2017be7801e0cd5c0e5a397842187af98af783"), register);
  assert.ok(register.includes("Ley 12-2024, in the es base text: replaces huertos 4-A [huertos 4-A from compilacion-2025]"), register);
  assert.match(html, /<a href="https:\/\/leyes\.villa-inventada\.example\/ley-12-2024"/);
});

/** Every file under a folder, by its path in the folder, with its contents. */
async function filesIn(folder: string): Promise<Map<string, string>> {
  const files = new Map<string, string>();
  for (const entry of await readdir(folder, { withFileTypes: true, recursive: true })) {
    if (!entry.isFile()) continue;
    const path = join(entry.parentPath, entry.name);
    files.set(relative(folder, path), (await readFile(path)).toString("base64"));
  }
  return files;
}

test("a newly signed base PDF under an unchanged definition, whose layout gives a line of a provision to a rule that sets lines aside, is offered for review, and the page shows that line", async (t) => {
  // The lawyer signed plazas' register over a PDF whose header rule took only headers.
  const library = await copyWithUnregisteredPlazas(PLAZAS_PAGES.map((page) => [HEADER, ...page]), { definition: headerRule });
  await signRegisterWithTestPassphrase(library, "plazas");
  // A new compilation, with the definition unchanged, prints a line of Artículo 2 that the header rule takes.
  const baseText = join(library, "bodies", "plazas", "texto.pdf");
  await writeFile(baseText, textPdf(PAGES_WITH_HEADER));
  await signWithTestPassphrase(library, baseText);
  const tool = await startTool(library);
  t.after(() => tool.stop());
  const before = await filesIn(library);

  const list = await (await fetch(new URL("/review", tool.url))).text();
  assert.match(list, /<a class="button" href="\/definition-review\/plazas">/, "the Review inbox offers plazas");
  const html = await (await fetch(new URL(REVIEW("plazas"), tool.url))).text();

  assert.match(visibleText(sectionOf(html, "trial")), /Its base text is new\. texto\.pdf is not the base text that the amendment register \(no\. 1/);
  assert.ok(linesTakenBy(html, "Running header").includes(`Page 2, line 4: ${TAKEN}`), html);
  // Like every page of the Reader, it writes nothing.
  assert.deepEqual(await filesIn(library), before);
});

/** The heads of the bodies of law in a group of the Review inbox, each as its visible state and title, and the link it opens. */
function bodiesListed(html: string, group: string): string[] {
  const part = new RegExp(`<(?:section|details) class="${group}">([\\s\\S]*?)</(?:section|details)>`).exec(html)?.[1] ?? "";
  return [...part.matchAll(/<li class="item"[^>]*>([\s\S]*?)<\/li>/g)]
    .filter(([, item]) => item.includes("/definition-review/"))
    .map(([, item]) => `${visibleText(/<div class="item-head">([\s\S]*?)<\/div>/.exec(item)?.[1] ?? "")} ${/href="(\/definition-review\/[^"]*)"/.exec(item)?.[1]}`);
}

test("/review lists a body of law with no register as needing you, apart from those in force, and only its review page opens with the checklist", async (t) => {
  const tool = await startTool(await copyWithUnregisteredPlazas());
  t.after(() => tool.stop());

  const list = await (await fetch(new URL("/review", tool.url))).text();
  assert.deepEqual(bodiesListed(list, "needs-you"), ["Needs you Reglamento de Plazas de Villa Inventada /definition-review/plazas"]);
  assert.deepEqual(bodiesListed(list, "done-fold"), [
    "In force Ley de Huertos Comunitarios de Villa Inventada /definition-review/huertos",
    "In force Reglamento de Riego de los Huertos de Villa Inventada /definition-review/riego",
  ]);
  assert.match(list, /<a class="review-link button" href="\/review" aria-current="page">Review <span class="waiting-count">\d+<\/span><\/a>/);

  const checklist = visibleText(sectionOf(await (await fetch(new URL(REVIEW("plazas"), tool.url))).text(), "checklist"));
  assert.match(checklist, /^To turn it on 2 of 4 /);
  assert.match(checklist, /✓ Base PDF signed\.\s+✓ Trial build passed\./);
  assert.doesNotMatch(checklist, /restart|npm start/i, "no step tells the lawyer to restart the tool");
  assert.equal(sectionOf(await (await fetch(new URL(REVIEW("huertos"), tool.url))).text(), "checklist"), "");
});

test("a body of law the library does not hold has no review page", async (t) => {
  const tool = await startTool(await copyOfFixture());
  t.after(() => tool.stop());

  assert.equal((await fetch(new URL(REVIEW("mercados"), tool.url))).status, 404);
  assert.equal((await fetch(new URL("/definition-review/..%2Fregisters", tool.url))).status, 404);
});

test("what is there for reference is folded to one line with its count, and a failed trial build opens itself", async (t) => {
  const library = await copyWithUnregisteredMercados({
    lines: ["Sección 1.4.- Puestos.", "(a) Los puestos se asig nan por sorteo."],
    definition: (definition) => {
      definition.spacingFixes = [{ page: 2, printed: "asig nan", reads: "asignan" }];
    },
  });
  const tool = await startTool(library);
  t.after(() => tool.stop());

  const html = await (await fetch(new URL(REVIEW("mercados"), tool.url))).text();

  assert.match(sectionOf(html, "trial"), /^\s*<details class="fold" open>\s*<summary><h2>Trial build <span class="chip flagged">Failed<\/span><\/h2>/, "the failed trial build is open");
  assert.match(sectionOf(html, "to-check"), /^\s*<details class="fold">\s*<summary><h2>To check against the PDF<\/h2> <span class="count">1 place where the tool changed or doubted what it read<\/span><\/summary>/);
  assert.match(sectionOf(html, "outside"), /^\s*<details class="fold">/, "the outside references are folded");
  assert.doesNotMatch(html, /class="review-steps"/, "one way to move through the page: no second list of its sections");
});

test("a heading with no number is listed as printed, with no level or number before it (issue #195)", async (t) => {
  const library = await copyWithPlazasText(["TÍTULO PRELIMINAR", "", "Artículo 1. Alcance.", "", "Texto uno."], (definition) => {
    definition.structure = [{ name: "Título", word: "TÍTULO", number: "[IVX]+", separator: ".", unnumbered: ["TÍTULO PRELIMINAR"] }];
  });
  const tool = await startTool(library);
  t.after(() => tool.stop());

  const html = await (await fetch(new URL(REVIEW("plazas"), tool.url))).text();

  assert.match(visibleText(sectionOf(html, "headings")), /TÍTULO PRELIMINAR page 1/);
  assert.doesNotMatch(visibleText(sectionOf(html, "headings")), /Título \./);
});

test("lines printed away from the declared positions are listed only where the definition reads positions (issue #195)", async (t) => {
  const byPosition = await copyWithUnregisteredPlazas(
    positionedPdf([[{ x: 150, text: "Artículo 1. Alcance." }, { x: 160, text: "Este Reglamento rige las plazas." }, { x: 255, text: "UNA LÍNEA CENTRADA" }]]),
    {
      definition: (d) => (d.paragraphs = { startsAt: "position", leftEdge: 150, tolerance: 2, headingNameIndent: 100, paragraphIndent: 10, indentStep: 20, laterLines: "at the left edge" }),
    },
  );
  const tool = await startTool(byPosition);
  t.after(() => tool.stop());
  const listed = visibleText(sectionOf(await (await fetch(new URL(REVIEW("plazas"), tool.url))).text(), "to-check"));
  assert.match(listed, /Lines printed away from the usual positions[\s\S]*Page 1, line 3, 105 points from the left edge: UNA LÍNEA CENTRADA/);

  const byColumns = await startTool(await copyWithUnregisteredPlazas());
  t.after(() => byColumns.stop());
  const notRead = visibleText(sectionOf(await (await fetch(new URL(REVIEW("plazas"), byColumns.url))).text(), "to-check"));
  assert.doesNotMatch(notRead, /usual positions/, "no line was measured, so no list says none was off");
});

test("where the definition joins words broken across lines, the page lists every declared pair in full and counts the pairs the text settled, folded (issue #195)", async (t) => {
  const pages = [["Artículo 1. Alcance.", "La co-", "propiedad y el proce-", "dimiento rigen.", "", "Este procedimiento."]];
  const library = await copyWithUnregisteredPlazas(pages, { definition: (d) => (d.lineEndHyphens = { keep: ["co-propiedad"], drop: [] }) });
  const tool = await startTool(library);
  t.after(() => tool.stop());

  const html = await (await fetch(new URL(REVIEW("plazas"), tool.url))).text();

  assert.match(visibleText(sectionOf(html, "trial")), /Trial build Passed/);
  assert.deepEqual(listedUnder(html, "to-check", "Words broken across two lines, joined as the definition declares"), ['"co-" / "propiedad" served as "co-propiedad"']);
  const settled = /<details class="settled-hyphens">([\s\S]*?)<\/details>/.exec(sectionOf(html, "to-check"))?.[1] ?? "";
  assert.match(visibleText(/<summary>([\s\S]*?)<\/summary>/.exec(settled)?.[1] ?? ""), /^1 word broken across two lines, joined as the text prints them whole elsewhere$/);
  assert.deepEqual(listedUnder(html, "to-check", "Joined as printed whole elsewhere"), ['"proce-" / "dimiento" served as "procedimiento"']);
});
