// Test place one: the Library build finds cross-references by the fixed
// patterns each definition gives (issue #14, ADR 0002). The expected values
// come from #1's Testing Decisions, from reading the Rules' PDF, and from the
// fixtures' text, all written by hand.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { formatAddress } from "../../src/library/address.ts";
import { buildLibrary } from "../../src/library/build.ts";
import type { BuiltBodyOfLaw, CrossReference, Library, NumberedText } from "../../src/library/build.ts";
import type { BodyOfLawDefinition } from "../../src/library/definition.ts";
import { readDefinition } from "../../src/library/definition-file.ts";
import { FIXTURE_LIBRARY, copyOfFixture } from "../fixtures/copy.ts";
import { assertRefused } from "../fixtures/definition-file.ts";
import { signChangedBaseText, signedCopyOfRepositoryLibrary, signDefinitionWithTestPassphrase } from "../fixtures/passphrase.ts";

// The Rules' PDF, with a signed record the test key verifies.
const RULES_LIBRARY = await signedCopyOfRepositoryLibrary();

// Extracting the Rules' PDF takes a few seconds, so the tests share one build of each library.
const rulesBuild = await buildLibrary(RULES_LIBRARY);
const fixtureBuild = await buildLibrary(FIXTURE_LIBRARY);

// Every pattern's example phrases run as tests: the build checks each one, and
// the check report lists each example it checked under its pattern.
for (const [library, build] of [
  [RULES_LIBRARY, rulesBuild],
  [FIXTURE_LIBRARY, fixtureBuild],
] as const) {
  for (const definition of await definitionsIn(library)) {
    const report = build.checkReport.bodiesOfLaw.find((r) => r.shortName === definition.shortName);
    for (const pattern of definition.crossReferences.patterns) {
      for (const example of pattern.examples) {
        test(`${definition.shortName}, pattern "${pattern.name}": "${example.phrase}" is checked by the build to read ${JSON.stringify(example.names)}`, () => {
          const checked = report?.crossReferences?.patterns.find((p) => p.name === pattern.name);
          assert.ok(checked?.examples.includes(example.phrase), `the build checked "${example.phrase}"`);
        });
      }
    }
    for (const phrase of definition.crossReferences.notCrossReferences) {
      test(`${definition.shortName}: "${phrase}" is not a cross-reference`, () => {
        assert.ok(report?.crossReferences?.notCrossReferences.includes(phrase), `the build checked "${phrase}"`);
      });
    }
  }
}

test("an example phrase that does not read as its definition says refuses that definition, naming the pattern and the phrase; the other body of law is still served", async () => {
  const library = await copyOfFixture();
  await rewrite(library, "riego", "definition.json", (d) =>
    d.replace('{ "phrase": "Norma 3(b)", "names": ["3(b)"] }', '{ "phrase": "Norma 3(b)", "names": ["3(c)"] }'),
  );
  assertRefused(await buildLibrary(library), "riego", /"A norma by number"[\s\S]*"Norma 3\(b\)"[\s\S]*3\(c\)/);
});

test("an example phrase the pattern does not match whole refuses that definition", async () => {
  const library = await copyOfFixture();
  await rewrite(library, "riego", "definition.json", (d) =>
    d.replace('{ "phrase": "Norma 9", "names": ["9"] }', '{ "phrase": "la Norma 9", "names": ["9"] }'),
  );
  assertRefused(await buildLibrary(library), "riego", /"A norma by number"[\s\S]*"la Norma 9"/);
});

test("a phrase declared not to be a cross-reference refuses that definition when a pattern finds one in it", async () => {
  const library = await copyOfFixture();
  await rewrite(library, "riego", "definition.json", (d) => d.replace('"notCrossReferences": ["estas normas"', '"notCrossReferences": ["estas Normas 2"'));
  assertRefused(await buildLibrary(library), "riego", /"estas Normas 2"/);
});

test("Regla 47 refers to no provision and is referred to by 42.3, 52.2 and 68.2", () => {
  const rules = body(rulesBuild.library, "rpc");
  assert.deepEqual(refersTo(numbered(rules, "47")), []);
  assert.deepEqual(referredToBy(rulesBuild.library, "rpc 47"), ["rpc 42.3", "rpc 52.2", "rpc 68.2"]);
});

test("Regla 68.2 refers to 43.1, 44.1, 47, 48.2, 48.4, 49.2 and 52.2; Regla 4.3 refers to 4.6", () => {
  const rules = body(rulesBuild.library, "rpc");
  assert.deepEqual(refersTo(numbered(rules, "68.2")), ["rpc 43.1", "rpc 44.1", "rpc 47", "rpc 48.2", "rpc 48.4", "rpc 49.2", "rpc 52.2"]);
  assert.ok(refersTo(numbered(rules, "4.3")).includes("rpc 4.6"), "4.3 refers to 4.6");

  // Each provision in the list keeps its own place in the text.
  const [reference] = references(numbered(rules, "68.2"));
  assert.equal(reference.words, "Reglas 43.1, 44.1, 47, 48.2, 48.4, 49.2 y 52.2");
  assert.equal(reference.kind, "refers");
  if (reference.kind !== "refers") return;
  const words = paragraphWords(numbered(rules, "68.2"), reference.at.paragraph);
  assert.deepEqual(
    reference.targets.map((t) => words.slice(t.at.start, t.at.end)),
    ["43.1", "44.1", "47", "48.2", "48.4", "49.2", "52.2"],
  );
});

test("a fixture range from 2.1 to 2.12 resolves to the twelve provisions between them in the Library's order, each keeping its place", () => {
  const riego = body(fixtureBuild.library, "riego");
  const norma3 = numbered(riego, "3");
  const range = references(norma3).find((r) => r.words === "Normas 2.1 a 2.12");
  assert.ok(range && range.kind === "refers", "3(a) names the range");
  assert.deepEqual(
    range.targets.map((t) => formatAddress(t.address)),
    ["2.1", "2.2", "2.3", "2.4", "2.5", "2.6", "2.7", "2.8", "2.9", "2.10", "2.11", "2.12"].map((n) => `riego ${n}`),
  );
  const words = paragraphWords(norma3, range.at.paragraph);
  for (const target of range.targets) {
    assert.equal(target.status, "found");
    assert.equal(words.slice(target.at.start, target.at.end), "2.1 a 2.12", `${formatAddress(target.address)} sits in the range's words`);
  }
});

test("\"el inciso anterior\" resolves to the inciso before it, and \"dicha regla\" is listed, not linked", () => {
  const riego = body(fixtureBuild.library, "riego");
  const before = references(numbered(riego, "3")).find((r) => r.words === "inciso anterior");
  assert.ok(before && before.kind === "refers");
  assert.deepEqual(before.targets.map((t) => [formatAddress(t.address), t.status]), [["riego 3(b)", "found"]]);

  // In the Rules: 36.3(b)(1) names the first three subincisos of 36.3(a).
  const rules = body(rulesBuild.library, "rpc");
  const subincisos = references(numbered(rules, "36.3")).find((r) => r.words === "subincisos (1), (2) y (3) del inciso anterior");
  assert.ok(subincisos && subincisos.kind === "refers");
  assert.deepEqual(subincisos.targets.map((t) => formatAddress(t.address)), ["rpc 36.3(a)(1)", "rpc 36.3(a)(2)", "rpc 36.3(a)(3)"]);

  const pointing = references(numbered(riego, "4")).find((r) => r.words === "dicha norma");
  assert.deepEqual(pointing && { kind: pointing.kind }, { kind: "points back" });
  const dichaRegla = references(numbered(rules, "10.2")).find((r) => r.words === "dicha regla");
  assert.deepEqual(dichaRegla && { kind: dichaRegla.kind }, { kind: "points back" });
});

test("a reference to an inciso that does not exist resolves to its provision with a flag", () => {
  const riego = body(fixtureBuild.library, "riego");
  const reference = references(numbered(riego, "4")).find((r) => r.words === "Norma 3(z)");
  assert.ok(reference && reference.kind === "refers");
  assert.deepEqual(
    reference.targets.map((t) => ({ address: formatAddress(t.address), status: t.status, inciso: t.status === "inciso not found" ? t.inciso : undefined })),
    [{ address: "riego 3", status: "inciso not found", inciso: "(z)" }],
  );
  // An inciso that does exist resolves to the inciso itself.
  const found = references(numbered(riego, "4")).find((r) => r.words === "Norma 3(b)");
  assert.ok(found && found.kind === "refers");
  assert.deepEqual(found.targets.map((t) => [formatAddress(t.address), t.status]), [["riego 3(b)", "found"]]);
});

test("a reference to the Reglas de Evidencia is an outside reference, not a missing target", () => {
  const riego = body(fixtureBuild.library, "riego");
  const outside = references(numbered(riego, "5")).find((r) => r.words === "Reglas de Evidencia");
  assert.deepEqual(outside && { kind: outside.kind, body: outside.kind === "outside" ? outside.body : undefined }, {
    kind: "outside",
    body: "Reglas de Evidencia",
  });

  const rules = body(rulesBuild.library, "rpc");
  const evidencia = references(numbered(rules, "29.1")).find((r) => r.words === "Reglas de Evidencia");
  assert.equal(evidencia?.kind, "outside");
  // Regla 72 of the 1979 Rules is not Regla 72 of these.
  const of1979 = references(numbered(rules, "73")).find((r) => r.words === "Regla 72 de Procedimiento Civil de 1979");
  assert.equal(of1979?.kind, "outside");

  for (const report of [...rulesBuild.checkReport.bodiesOfLaw, ...fixtureBuild.checkReport.bodiesOfLaw]) {
    const missing = report.crossReferences?.missingTargets ?? [];
    assert.ok(!missing.some((m) => /Evidencia|1979/.test(m.words)), `${report.shortName} reports no outside reference as missing`);
  }
});

test("the check report lists missing targets and words that point back", () => {
  const report = fixtureBuild.checkReport.bodiesOfLaw.find((r) => r.shortName === "riego")?.crossReferences;
  assert.deepEqual(report?.missingTargets, [{ from: "riego 4", words: "Norma 9", address: "riego 9" }]);
  assert.deepEqual(report?.pointsBack, [{ from: "riego 4", words: "dicha norma" }]);
  assert.deepEqual(report?.incisosNotFound, [{ from: "riego 4", words: "Norma 3(z)", provision: "riego 3", inciso: "(z)" }]);
  assert.deepEqual(report?.outside, [{ from: "riego 5", words: "Reglas de Evidencia", body: "Reglas de Evidencia" }]);

  const rules = rulesBuild.checkReport.bodiesOfLaw.find((r) => r.shortName === "rpc")?.crossReferences;
  assert.deepEqual(
    rules?.pointsBack?.map((p) => `${p.from}: ${p.words}`),
    ["rpc 6.2: dicho inciso", "rpc 10.2: dicha regla", "rpc 58.1: dicha regla", "rpc 58.6: dicha regla"],
  );
});

test("words that name the body of law as a whole, such as \"estas reglas\" or \"esta Ley\", are not cross-references", () => {
  const rules = body(rulesBuild.library, "rpc");
  assert.deepEqual(references(numbered(rules, "1")), [], "Regla 1: \"Estas reglas regirán todos los procedimientos…\"");
  const huertos = body(fixtureBuild.library, "huertos");
  assert.deepEqual(references(numbered(huertos, "1")), [], "Artículo 1: \"Esta Ley se conocerá como…\"");
  assert.deepEqual(refersTo(numbered(huertos, "4-A")), ["huertos 6"], "Artículo 4-A: \"Artículo 6 de esta Ley\"");
});

function body(library: Library, shortName: string): BuiltBodyOfLaw {
  const found = library.bodiesOfLaw.find((b) => b.shortName === shortName);
  assert.ok(found, `the Library holds ${shortName}`);
  return found;
}

function numbered(of: BuiltBodyOfLaw, number: string): NumberedText {
  const found = [...of.ruleGroups, ...of.provisions].find((p) => p.address.number === number);
  assert.ok(found, `${of.shortName} has ${number}`);
  return found;
}

function references(of: NumberedText): CrossReference[] {
  return of.crossReferences;
}

function paragraphWords(of: NumberedText, paragraph: number): string {
  return of.text[paragraph]?.words ?? "";
}

/** The provisions and rule groups a provision refers to, found or flagged, each once, in the order first named. Incisos are left off. */
function refersTo(of: NumberedText): string[] {
  const addresses = of.crossReferences.flatMap((r) =>
    r.kind === "refers" ? r.targets.filter((t) => t.status !== "missing").map((t) => formatAddress({ ...t.address, inciso: undefined })) : [],
  );
  return [...new Set(addresses)].filter((a) => a !== formatAddress(of.address));
}

/** Every provision or rule group that refers to the given one, each once, in the Library's order. */
function referredToBy(library: Library, address: string): string[] {
  return library.bodiesOfLaw.flatMap((b) =>
    [...b.ruleGroups, ...b.provisions].filter((p) => refersTo(p).includes(address)).map((p) => formatAddress(p.address)),
  );
}

async function definitionsIn(library: string): Promise<BodyOfLawDefinition[]> {
  const { readdir } = await import("node:fs/promises");
  const bodies = join(library, "bodies");
  const folders = (await readdir(bodies, { withFileTypes: true })).filter((e) => e.isDirectory()).map((e) => e.name).sort();
  return Promise.all(
    folders.map(async (f) => {
      const read = await readDefinition(join(bodies, f));
      assert.ok(read.kind === "read", `the definition of ${f} is read`);
      return read.definition;
    }),
  );
}

async function rewrite(library: string, shortName: string, file: string, change: (text: string) => string): Promise<void> {
  const path = join(library, "bodies", shortName, file);
  await writeFile(path, change(await readFile(path, "utf8")));
  // A changed definition needs the lawyer's signature again (ADR 0007).
  if (file === "definition.json") await signDefinitionWithTestPassphrase(library, shortName);
}

test("a range that crosses a rule group's heading covers the provisions between its ends, not the heading", async () => {
  const library = await copyOfFixture();
  await rewrite(library, "riego", "texto.txt", (t) => t.replace("conforme a las Reglas de Evidencia.", "conforme a las Reglas de Evidencia y a las Normas 1 a 2.2."));
  // A changed base text needs the lawyer's signature again.
  await signChangedBaseText(library, "riego", join(library, "bodies", "riego", "texto.txt"));
  const riego = body((await buildLibrary(library)).library, "riego");
  const range = references(numbered(riego, "5")).find((r) => r.words === "Normas 1 a 2.2");
  assert.ok(range && range.kind === "refers");
  assert.deepEqual(range.targets.map((t) => formatAddress(t.address)), ["riego 1", "riego 2.1", "riego 2.2"]);
});

test("\"de este inciso\" names an inciso inside the one that holds the words, and is flagged, not linked elsewhere, when it is not there", async () => {
  const library = await copyOfFixture();
  // Norma 6 has a (2) under (a) and under (c), but none under (b).
  const norma6 = [
    "Norma 6. Parcelas escolares.",
    "(a) Las escuelas solicitan parcela:",
    "(1) por escrito;",
    "(2) antes de marzo.",
    "(b) Las parcelas escolares se asignan:",
    "(1) conforme al subinciso (2) de este inciso.",
    "(c) Las escuelas devuelven la parcela:",
    "(1) según el subinciso (2) de este inciso;",
    "(2) al terminar el curso.",
  ].join("\n\n");
  await rewrite(library, "riego", "texto.txt", (t) => `${t.trimEnd()}\n\n${norma6}\n`);
  await signChangedBaseText(library, "riego", join(library, "bodies", "riego", "texto.txt"));
  const build = await buildLibrary(library);
  const norma = numbered(body(build.library, "riego"), "6");
  const [inB, inC] = references(norma).filter((r) => r.words === "subinciso (2) de este inciso");
  assert.ok(inB && inB.kind === "refers" && inC && inC.kind === "refers");

  // In (b)(1) there is no (b)(2): the reference goes to Norma 6 with a flag, never to (a)(2) or (c)(2).
  assert.deepEqual(
    inB.targets.map((t) => ({ address: formatAddress(t.address), status: t.status, inciso: t.status === "inciso not found" ? t.inciso : undefined })),
    [{ address: "riego 6", status: "inciso not found", inciso: "(2)" }],
  );
  const report = build.checkReport.bodiesOfLaw.find((r) => r.shortName === "riego");
  assert.ok(report?.crossReferences?.incisosNotFound?.some((n) => n.provision === "riego 6" && n.inciso === "(2)"));

  // In (c)(1), (c)(2) is there.
  assert.deepEqual(inC.targets.map((t) => [formatAddress(t.address), t.status]), [["riego 6(c)(2)", "found"]]);
});

test("an inciso labelled with a capital or a letter past z is read as one, and a number the text runs on names no provision", async () => {
  const library = await copyOfFixture();
  await rewrite(library, "riego", "definition.json", (d) => d.replace('"sequences": ["a", "1"]', '"sequences": ["a", "1", { "labels": ["A", "B", "Ñ", "O"] }]'));
  const norma6 = [
    "Norma 6. Parcelas escolares.",
    "(A) Las escuelas solicitan parcela por escrito.",
    "(B) Las parcelas se asignan antes de marzo.",
    "(Ñ) Lo dispuesto en el inciso anterior no aplica a la Norma 2.5-A, a la Norma 2.5A ni a la Norma 2.5.1, pero sí a la Norma 2.5.",
    "(O) Tampoco aplica al inciso (a) de la Norma 2.5-A, al inciso (a) de la Norma 2.5A ni al inciso (a) de la Norma 2.5.1.",
  ].join("\n\n");
  await rewrite(library, "riego", "texto.txt", (t) => `${t.trimEnd()}\n\n${norma6}\n`);
  await signChangedBaseText(library, "riego", join(library, "bodies", "riego", "texto.txt"));
  const build = await buildLibrary(library);
  const found = references(numbered(body(build.library, "riego"), "6")).map((r) => [
    r.words,
    r.kind === "refers" ? r.targets.map((t) => formatAddress(t.address)) : r.kind,
  ]);
  assert.deepEqual(found, [
    ["inciso anterior", ["riego 6(B)"]],
    ["Norma 2.5", ["riego 2.5"]],
  ]);
});

test("two bodies of law cited by the same name are both set aside, and the build completes (issue #119)", async () => {
  const library = await copyOfFixture();
  await rewrite(library, "riego", "definition.json", (d) => d.replace('"citedAs": ["Reglamento de Riego"]', '"citedAs": ["Ley de Huertos Comunitarios"]'));
  const build = await buildLibrary(library);
  // Which of the two the name means cannot be told, so neither is served.
  assert.deepEqual(build.library.bodiesOfLaw.map((b) => b.shortName), []);
  for (const shortName of ["huertos", "riego"]) {
    const report = build.checkReport.bodiesOfLaw.find((r) => r.shortName === shortName);
    assert.match(report?.problem ?? "", /The definitions of huertos and riego are both cited as "Ley de Huertos Comunitarios"/, `${shortName} says why`);
  }
});

test("Regla 10.2 refers to the rule group 36, which resolves to the group and is not reported as missing (issue #19)", () => {
  const rules = body(rulesBuild.library, "rpc");
  const reference = references(numbered(rules, "10.2")).find((r) => r.words === "Regla 36");
  assert.ok(reference && reference.kind === "refers", "10.2 names \"Regla 36\"");
  assert.deepEqual(reference.targets.map((t) => [formatAddress(t.address), t.status]), [["rpc 36", "found"]]);
  assert.ok(rules.ruleGroups.some((g) => g.address.number === "36"), "36 is a rule group");
  const missing = rulesBuild.checkReport.bodiesOfLaw.find((r) => r.shortName === "rpc")?.crossReferences?.missingTargets ?? [];
  assert.ok(!missing.some((m) => m.address === "rpc 36"));
});
