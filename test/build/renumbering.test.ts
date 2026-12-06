// Test place one: added provisions, renumbering and the history of provision
// identities (ADR 0003, issue #15). A law's renumbering is one operation,
// approved and applied as a whole or not at all; the register keeps the
// identity history for good, and a base text is read through it. Expected
// values are written by hand from the fixture renumbering, Ley 7-2026
// (test/fixtures/renumbering.ts), and the riego fixture's text.

import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { buildLibrary } from "../../src/library/build.ts";
import type { LibraryBuild } from "../../src/library/build.ts";
import { formatProvisionList } from "../../src/library/outputs.ts";
import { signRegister } from "../../src/library/register.ts";
import { approve } from "../fixtures/amendments.ts";
import { copyOfFixture } from "../fixtures/copy.ts";
import { TEST_PASSPHRASE, signRegisterWithTestPassphrase, signWithTestPassphrase } from "../fixtures/passphrase.ts";
import { runPassphraseCommand } from "../commands/passphrase-command.ts";
import {
  LAW_7,
  LAW_7_MAP,
  NEW_NORMA_3,
  NEW_NORMA_3_TITLE,
  NEW_NORMA_3_WORDING,
  addLaw7Record,
  approveLaw7,
  enterRiegoLaw,
  law7Touches,
  replaceRiegoWithRevisionContainingLaw7,
  replaceRiegoWithRevisionMoving25,
} from "../fixtures/renumbering.ts";

const REGISTER = (library: string) => join(library, "registers", "riego.json");
const readJson = async (path: string) => JSON.parse(await readFile(path, "utf8"));
const writeJson = (path: string, value: unknown) => writeFile(path, JSON.stringify(value, null, 2));
const riego = (build: LibraryBuild) => build.library.bodiesOfLaw.find((b) => b.shortName === "riego");
const report = (build: LibraryBuild) => build.checkReport.bodiesOfLaw.find((r) => r.shortName === "riego");
const identityAt = (build: LibraryBuild, number: string) => {
  const p = riego(build)?.provisions.find((p) => p.address.number === number);
  return p && `${p.identity.bodyOfLaw} ${p.identity.numberOnEntry} from ${p.identity.source}`;
};

test("after an approved renumbering, each provision has its new address and keeps its identity, and the one that took the old number names the law", async () => {
  const library = await copyOfFixture();
  await approveLaw7(library);

  const build = await buildLibrary(library);

  assert.equal(report(build)?.problem, undefined);
  assert.deepEqual(report(build)?.amendments?.problems, []);
  assert.deepEqual(
    riego(build)?.provisions.map((p) => p.address.number),
    ["1", "2.1", "2.2", "2.3", "2.4", "2.5", "2.6", "2.7", "2.8", "2.9", "2.10", "2.11", "2.12", "3", "4", "5", "6"],
  );
  assert.equal(identityAt(build, "3"), NEW_NORMA_3);
  assert.equal(identityAt(build, "4"), "riego 3 from reglamento-2025");
  assert.equal(identityAt(build, "5"), "riego 4 from reglamento-2025");
  assert.equal(identityAt(build, "6"), "riego 5 from reglamento-2025");

  const added = riego(build)?.provisions.find((p) => p.address.number === "3");
  assert.equal(added?.title, NEW_NORMA_3_TITLE);
  assert.deepEqual(added?.text, [{ depth: 0, words: NEW_NORMA_3_WORDING }]);
  // The former Norma 3 keeps its words under its new number.
  assert.equal(riego(build)?.provisions.find((p) => p.address.number === "4")?.title, "Excepciones.");
  assert.deepEqual(
    report(build)?.amendments?.applied.map((a) => [a.law, a.operation, a.identity]),
    // In the order the law is applied: its renumbering, then the provision it adds in the number freed.
    [
      [LAW_7, "renumber", "riego 3 from reglamento-2025"],
      [LAW_7, "renumber", "riego 4 from reglamento-2025"],
      [LAW_7, "renumber", "riego 5 from reglamento-2025"],
      [LAW_7, "add", NEW_NORMA_3],
    ],
  );
});

test("a valid approval does not count for a changed renumbering map, even where the register enters the same change", async () => {
  const library = await copyOfFixture();
  const record = await approveLaw7(library);
  // The former Norma 5 is now to become 7, in the record and in the register alike, so only the approval decides.
  const changed = LAW_7_MAP.map((e) => (e.becomes === "riego 6" ? { ...e, becomes: "riego 7" } : e));
  const draft = await readJson(record);
  draft.operations[1].map = changed;
  await writeJson(record, draft);
  const register = await readJson(REGISTER(library));
  register.laws.at(-1).touches = law7Touches(changed);
  await writeJson(REGISTER(library), register);
  await signRegisterWithTestPassphrase(library, "riego");

  const build = await buildLibrary(library);

  assert.deepEqual(report(build)?.amendments?.drafts, ["Ley 7-2026 for the renumbering (es)"]);
  assert.ok(!report(build)?.amendments?.applied.some((a) => a.operation === "renumber"), "the renumbering is not applied");
  assert.match(
    report(build)?.amendments?.problems.join("\n") ?? "",
    /The approval of Ley 7-2026 for the renumbering \(es\), made on [\d-]+ \(amendments\/riego\/ley-7-2026\.json\.approval\.json\), matches no operation in amendments\/riego\/ley-7-2026\.json as it now stands/,
  );
  // Without its renumbering, the new Norma 3 would share the former Norma 3's number, so the law cannot apply in part.
  assert.equal(riego(build), undefined);
  assert.match(report(build)?.problem ?? "", /would leave two provisions with the address riego 3/);
});

test("a law whose renumbering is applied only in part, so that two provisions would share an address, fails the build", async () => {
  // The register enters only the first move of the map; the command refuses to sign that, so the test signs it directly.
  const library = await copyOfFixture();
  const register = await readJson(REGISTER(library));
  register.laws.push({ law: LAW_7, link: "https://leyes.villa-inventada.example/ley-7-2026", includedInBaseText: { es: false }, touches: law7Touches(LAW_7_MAP.slice(0, 1)) });
  const { signature: _signature, ...contents } = register;
  await writeJson(REGISTER(library), register);
  const refused = await runPassphraseCommand(["register", "riego", library], [TEST_PASSPHRASE]);
  assert.notEqual(refused.code, 0);
  assert.match(refused.output, /After Ley 7-2026, two provisions would share the address riego 4; a law's renumbering is applied as a whole or not at all\. Nothing was signed\./);
  assert.equal((await signRegister(library, { ...contents, number: contents.number + 1 }, TEST_PASSPHRASE)).kind, "signed");
  await approve(library, await addLaw7Record(library, LAW_7_MAP.slice(0, 1)));

  const build = await buildLibrary(library);

  assert.equal(riego(build), undefined);
  assert.equal(report(build)?.problem, "After Ley 7-2026, two provisions would share the address riego 4; a law's renumbering is applied as a whole or not at all.");
  assert.deepEqual(build.library.bodiesOfLaw.map((b) => b.shortName), ["huertos"], "the other body of law is still built");
});

test("approving a law's addition without its renumbering fails the build, since the new provision would take a number still held", async () => {
  const library = await copyOfFixture();
  await enterRiegoLaw(library, LAW_7, law7Touches());
  const record = await addLaw7Record(library);
  const onlyTheAddition = await readJson(record);
  onlyTheAddition.operations = onlyTheAddition.operations.slice(0, 1);
  await writeJson(record, onlyTheAddition);
  await approve(library, record);

  const build = await buildLibrary(library);

  assert.equal(riego(build), undefined);
  assert.match(report(build)?.problem ?? "", /^Applying the approved operations of Ley 7-2026 would leave two provisions with the address riego 3, so no text of riego is served\./);
});

test("a newer base text that already contains the renumbering, with the operation removed, is read through the history: each provision keeps its identity", async () => {
  const library = await copyOfFixture();
  await approveLaw7(library);
  await replaceRiegoWithRevisionContainingLaw7(library);

  const build = await buildLibrary(library);

  assert.equal(report(build)?.problem, undefined);
  assert.deepEqual(report(build)?.amendments, { applied: [], drafts: [], problems: [] });
  assert.equal(identityAt(build, "3"), NEW_NORMA_3);
  assert.equal(identityAt(build, "4"), "riego 3 from reglamento-2025");
  assert.equal(identityAt(build, "5"), "riego 4 from reglamento-2025");
  assert.equal(identityAt(build, "6"), "riego 5 from reglamento-2025");
  assert.deepEqual(riego(build)?.provisions.find((p) => p.address.number === "3")?.text, [{ depth: 0, words: NEW_NORMA_3_WORDING }]);
});

test("a provision in a newer base text that no law in the register explains fails the build", async () => {
  const library = await copyOfFixture();
  await approveLaw7(library);
  const file = join(library, "bodies", "riego", "texto.txt");
  const withUnexplained = (text: string) => `${text}\nNorma 7. Disposición nueva.\nEsta norma no la añade ninguna ley del registro.\n`;
  // The register command refuses to sign a history the new base text does not follow.
  await assert.rejects(replaceRiegoWithRevisionContainingLaw7(library, withUnexplained), /found but not in the history: riego 7 from reglamento-2025/);
  // Signed directly, the build refuses it too.
  const register = await readJson(REGISTER(library));
  const { signature: _signature, ...contents } = register;
  contents.baseTexts.es.sha256 = createHash("sha256").update(await readFile(file)).digest("hex");
  assert.equal((await signRegister(library, { ...contents, number: contents.number + 1 }, TEST_PASSPHRASE)).kind, "signed");

  const build = await buildLibrary(library);

  assert.equal(riego(build), undefined);
  assert.equal(
    report(build)?.problem,
    "The provisions found in the base text differ from the identity history in the amendment register, and no law in the register explains it (found but not in the history: riego 7 from reglamento-2025).",
  );
});

test("a cross-reference left behind by the renumbering is flagged, naming today's holder of the number and the provision that held it", async () => {
  // The former Norma 4, now 5, names "Norma 3(b)": written before Ley 7-2026, it meant the provision now numbered 4.
  const library = await copyOfFixture();
  await approveLaw7(library);

  const build = await buildLibrary(library);

  const sanciones = riego(build)?.provisions.find((p) => p.address.number === "5");
  const reference = sanciones?.crossReferences.find((r) => r.words === "Norma 3(b)");
  assert.equal(reference?.kind, "refers");
  const [target] = reference?.kind === "refers" ? reference.targets : [];
  assert.deepEqual(target?.address, { bodyOfLaw: "riego", number: "3" });
  assert.equal(target?.status, "inciso not found", "today's Norma 3 has no inciso (b)");
  assert.deepEqual(target?.leftBehind, [{ law: LAW_7, identity: "riego 3 from reglamento-2025", formerly: { bodyOfLaw: "riego", number: "4" } }]);

  // A reference to the provision's own incisos is not by number, and is never flagged.
  const excepciones = riego(build)?.provisions.find((p) => p.address.number === "4");
  const own = excepciones?.crossReferences.find((r) => r.words === "inciso (a) de esta norma");
  assert.equal(own?.kind === "refers" ? own.targets[0]?.leftBehind : "not a reference", undefined);
  // A reference to numbers no law moved is not flagged.
  const range = excepciones?.crossReferences.find((r) => r.words === "Normas 2.1 a 2.12");
  assert.ok(range?.kind === "refers" && range.targets.every((t) => t.leftBehind === undefined));
});

test("a reference in words the renumbering law itself replaced is not left behind", async () => {
  const library = await copyOfFixture();
  await approveLaw7(library);
  // Ley 7-2026 also gives the former Norma 4 new words that still say "Norma 3(b)".
  const register = await readJson(REGISTER(library));
  register.laws.at(-1).touches.push({ operation: "replace", identity: "riego 4 from reglamento-2025", addressAtTheTime: "riego 4" });
  await writeJson(REGISTER(library), register);
  await signRegisterWithTestPassphrase(library, "riego");
  const record = join(library, "amendments", "riego", "ley-7-2026.json");
  const draft = await readJson(record);
  draft.operations.push({ operation: "replace", identity: "riego 4 from reglamento-2025", language: "es", transcribedBy: "typed", wording: [{ depth: 0, words: "Quien riegue fuera de turno pagará la multa que fija la Norma 3(b)." }] });
  await writeJson(record, draft);
  await approve(library, record);

  const build = await buildLibrary(library);

  const reference = riego(build)?.provisions.find((p) => p.address.number === "5")?.crossReferences.find((r) => r.words === "Norma 3(b)");
  assert.ok(reference?.kind === "refers");
  assert.equal(reference.targets[0]?.leftBehind, undefined);
});

test("a law may add a provision after another it adds, and the words of a provision a law adds are not left behind by that law", async () => {
  const library = await copyOfFixture();
  // Ley 7-2026 also adds a Norma 3-A after its own new Norma 3, whose words name "Norma 4" as the law numbers it.
  const touches = [...law7Touches(), { operation: "add", identity: "riego 3-A from ley-7-2026", addressAtTheTime: "riego 3-A", after: NEW_NORMA_3 }];
  await enterRiegoLaw(library, LAW_7, touches);
  const record = await addLaw7Record(library);
  const draft = await readJson(record);
  draft.operations.push({
    operation: "add",
    identity: "riego 3-A from ley-7-2026",
    after: NEW_NORMA_3,
    language: "es",
    transcribedBy: "typed",
    title: "Remisión.",
    wording: [{ depth: 0, words: "Lo dispuesto en la Norma 4 aplica al riego nocturno." }],
  });
  await writeJson(record, draft);
  await approve(library, record);

  const build = await buildLibrary(library);

  assert.deepEqual(report(build)?.amendments?.problems, []);
  assert.deepEqual(riego(build)?.provisions.map((p) => p.address.number).slice(-5), ["3", "3-A", "4", "5", "6"]);
  const reference = riego(build)?.provisions.find((p) => p.address.number === "3-A")?.crossReferences.find((r) => r.words === "Norma 4");
  assert.ok(reference?.kind === "refers");
  assert.equal(reference.targets[0]?.leftBehind, undefined);
});

test("a renumbering that moves a rule group's member keeps it under its rule group", async () => {
  const library = await copyOfFixture();
  const touches = [{ operation: "renumber", identity: "riego 2.12 from reglamento-2025", addressAtTheTime: "riego 2.12", becomes: "riego 2.13" }];
  await enterRiegoLaw(library, "Ley 8-2026", touches);
  const record = await addLaw7Record(library);
  const draft = await readJson(record);
  draft.law = "Ley 8-2026";
  draft.operations = [{ operation: "renumber", language: "es", transcribedBy: "typed", map: touches.map(({ operation: _operation, ...entry }) => entry) }];
  await writeJson(record, draft);
  await approve(library, record);

  const build = await buildLibrary(library);

  assert.deepEqual(report(build)?.amendments?.problems, []);
  assert.deepEqual(riego(build)?.ruleGroups.find((g) => g.address.number === "2")?.members.slice(-2), ["2.11", "2.13"]);
});

test("a renumbering operation whose map cannot be read is reported, and nothing in its record is applied", async () => {
  const library = await copyOfFixture();
  await enterRiegoLaw(library, LAW_7, law7Touches());
  const record = await addLaw7Record(library);
  const draft = await readJson(record);
  draft.operations[1].map = [LAW_7_MAP[0], LAW_7_MAP[0]];
  await writeJson(record, draft);

  const build = await buildLibrary(library);

  assert.deepEqual(riego(build)?.provisions.map((p) => p.address.number).slice(-3), ["3", "4", "5"]);
  assert.match(report(build)?.amendments?.problems.join("\n") ?? "", /^The amendment record amendments\/riego\/ley-7-2026\.json could not be read, and nothing in it is applied: operation 2 in "operations" has no renumbering "map"/);
});

test("a later law that amends a provision an earlier law added, neither in the base text, applies once both are approved", async () => {
  // Ley 9-2026 replaces the words of the Norma 3 that Ley 7-2026 added; the base text includes neither.
  const library = await copyOfFixture();
  const record7 = await approveLaw7(library);
  await enterRiegoLaw(library, "Ley 9-2026", [{ operation: "replace", identity: NEW_NORMA_3, addressAtTheTime: "riego 3" }], { link: "https://leyes.villa-inventada.example/ley-9-2026" });
  const law9 = await readJson(record7);
  law9.law = "Ley 9-2026";
  law9.operations = [{ operation: "replace", identity: NEW_NORMA_3, language: "es", transcribedBy: "typed", wording: [{ depth: 0, words: "Ninguna parcela podrá regarse entre las once de la noche y las cinco." }] }];
  const record9 = join(library, "amendments", "riego", "ley-9-2026.json");
  await writeJson(record9, law9);
  await approve(library, record9);

  const build = await buildLibrary(library);

  assert.equal(report(build)?.problem, undefined);
  assert.deepEqual(report(build)?.amendments?.problems, []);
  assert.equal(identityAt(build, "3"), NEW_NORMA_3);
  assert.deepEqual(riego(build)?.provisions.find((p) => p.address.number === "3")?.text, [
    { depth: 0, words: "Ninguna parcela podrá regarse entre las once de la noche y las cinco." },
  ]);
});

test("a law that renumbers a rule group and adds a member under its new number applies the addition too", async () => {
  // Ley 8-2026 moves the rule group 2 and its members to 7, and adds a Norma 7.13 after the former 2.12.
  const library = await copyOfFixture();
  const members = ["2.1", "2.2", "2.3", "2.4", "2.5", "2.6", "2.7", "2.8", "2.9", "2.10", "2.11", "2.12"];
  const map = ["2", ...members].map((n) => ({ identity: `riego ${n} from reglamento-2025`, addressAtTheTime: `riego ${n}`, becomes: `riego ${n.replace(/^2/, "7")}` }));
  const added = { identity: "riego 7.13 from ley-8-2026", after: "riego 2.12 from reglamento-2025" };
  await enterRiegoLaw(library, "Ley 8-2026", [
    { operation: "add", ...added, addressAtTheTime: "riego 7.13" },
    ...map.map((entry) => ({ operation: "renumber", ...entry })),
  ]);
  const record = await addLaw7Record(library);
  const draft = await readJson(record);
  draft.law = "Ley 8-2026";
  // The addition comes first in the record, as in the register.
  draft.operations = [
    { operation: "add", ...added, language: "es", transcribedBy: "typed", title: "Turno de emergencia.", wording: [{ depth: 0, words: "En emergencia, la Junta fija un turno adicional." }] },
    { operation: "renumber", language: "es", transcribedBy: "typed", map },
  ];
  await writeJson(record, draft);
  await approve(library, record);

  const build = await buildLibrary(library);

  assert.equal(report(build)?.problem, undefined);
  assert.deepEqual(report(build)?.amendments?.problems, []);
  assert.equal(identityAt(build, "7.13"), "riego 7.13 from ley-8-2026");
  assert.deepEqual(riego(build)?.ruleGroups.find((g) => g.address.number === "7")?.members.slice(-2), ["7.12", "7.13"]);
  // The provision list says the added provision is on no page of the base text, not "p. undefined".
  const body = riego(build);
  assert.ok(body);
  const list = formatProvisionList(body, "texto.txt").split("\n").map((line) => line.trim());
  assert.ok(list.includes("Norma 7.13. Turno de emergencia. (added by a later law; on no page of the base text)"), list.join("\n"));
});

test("a range that a renumbering left behind names each provision it covered that the renumbering moved out of it", async () => {
  // “Las Normas 2.1 a 2.12” in Norma 3(a) was written when 2.5 was among them; Ley 8-2026 makes it Norma 7.
  const library = await copyOfFixture();
  await replaceRiegoWithRevisionMoving25(library);

  const build = await buildLibrary(library);

  assert.equal(report(build)?.problem, undefined);
  const range = riego(build)?.provisions.find((p) => p.address.number === "3")?.crossReferences.find((r) => r.words === "Normas 2.1 a 2.12");
  assert.ok(range?.kind === "refers");
  assert.equal(range.targets.length, 11, "today's range does not reach Norma 7");
  assert.deepEqual(range.leftOut, [{ law: "Ley 8-2026", identity: "riego 2.5 from reglamento-2025", from: "riego 2.5", now: { bodyOfLaw: "riego", number: "7" } }]);
  // A reference to a single number no law moved has nothing left out.
  const single = riego(build)?.provisions.find((p) => p.address.number === "4")?.crossReferences.find((r) => r.words === "Norma 3(b)");
  assert.ok(single?.kind === "refers");
  assert.equal(single.leftOut, undefined);
});

/** Writes and approves a riego record for a law, from Ley 7-2026's record with other operations. */
async function approveRiegoRecord(library: string, law: string, operations: object[]): Promise<void> {
  const record = await addLaw7Record(library);
  const draft = await readJson(record);
  draft.law = law;
  draft.operations = operations;
  const path = join(library, "amendments", "riego", `${law.toLowerCase().replace(/\s+/g, "-")}.json`);
  await writeJson(path, draft);
  if (path !== record) await rm(record);
  await approve(library, path);
}

test("a renumbering that moves a provision out of its rule group places it where the law says, and a range no longer covers it", async () => {
  // Ley 8-2026 makes Norma 2.5 a Norma 7, placed after Norma 5: as a newer base text would print it.
  const library = await copyOfFixture();
  const entry = { identity: "riego 2.5 from reglamento-2025", addressAtTheTime: "riego 2.5", becomes: "riego 7", after: "riego 5 from reglamento-2025" };
  await enterRiegoLaw(library, "Ley 8-2026", [{ operation: "renumber", ...entry }]);
  await approveRiegoRecord(library, "Ley 8-2026", [{ operation: "renumber", language: "es", transcribedBy: "typed", map: [entry] }]);

  const build = await buildLibrary(library);

  assert.deepEqual(report(build)?.amendments?.problems, []);
  assert.deepEqual(riego(build)?.provisions.map((p) => p.address.number).slice(-4), ["3", "4", "5", "7"]);
  assert.ok(!riego(build)?.ruleGroups.find((g) => g.address.number === "2")?.members.includes("7"));
  const range = riego(build)?.provisions.find((p) => p.address.number === "3")?.crossReferences.find((r) => r.words === "Normas 2.1 a 2.12");
  assert.ok(range?.kind === "refers");
  // The same as when a newer base text brings the change in.
  assert.equal(range.targets.length, 11);
  assert.deepEqual(range.leftOut, [{ law: "Ley 8-2026", identity: "riego 2.5 from reglamento-2025", from: "riego 2.5", now: { bodyOfLaw: "riego", number: "7" } }]);
});

test("a renumbering that moves a provision out of its rule group without saying where it goes is not applied", async () => {
  const library = await copyOfFixture();
  const entry = { identity: "riego 2.5 from reglamento-2025", addressAtTheTime: "riego 2.5", becomes: "riego 7" };
  await enterRiegoLaw(library, "Ley 8-2026", [{ operation: "renumber", ...entry }]);
  await approveRiegoRecord(library, "Ley 8-2026", [{ operation: "renumber", language: "es", transcribedBy: "typed", map: [entry] }]);

  const build = await buildLibrary(library);

  assert.ok(riego(build)?.provisions.some((p) => p.address.number === "2.5"), "Norma 2.5 keeps its number");
  assert.match(report(build)?.amendments?.problems.join("\n") ?? "", /moves riego 2\.5 from reglamento-2025 out of the rule group 2 without saying, in "after", which provision it follows/);
});

test("provisions two laws add after the same provision are in the history's order", async () => {
  // Ley 8-2026 adds a Norma 1-B after Norma 1; Ley 9-2026 then adds a Norma 1-A after Norma 1, which comes before 1-B.
  const library = await copyOfFixture();
  const add = (identity: string, number: string) => ({ operation: "add", identity, after: "riego 1 from reglamento-2025", addressAtTheTime: `riego ${number}` });
  const wording = (identity: string, title: string) => ({
    operation: "add",
    identity,
    after: "riego 1 from reglamento-2025",
    language: "es",
    transcribedBy: "typed",
    title,
    wording: [{ depth: 0, words: `${title} Texto de prueba.` }],
  });
  await enterRiegoLaw(library, "Ley 8-2026", [add("riego 1-B from ley-8-2026", "1-B")]);
  await approveRiegoRecord(library, "Ley 8-2026", [wording("riego 1-B from ley-8-2026", "Segunda.")]);
  await enterRiegoLaw(library, "Ley 9-2026", [add("riego 1-A from ley-9-2026", "1-A")]);
  await approveRiegoRecord(library, "Ley 9-2026", [wording("riego 1-A from ley-9-2026", "Primera.")]);

  const build = await buildLibrary(library);

  assert.deepEqual(report(build)?.amendments?.problems, []);
  assert.deepEqual(riego(build)?.provisions.map((p) => p.address.number).slice(0, 4), ["1", "1-A", "1-B", "2.1"]);
});

test("a unit declared to have no provision stays where the text prints it when a law renumbers the provision after it and gives its old number to a new one (issue #195)", async () => {
  const library = await copyOfFixture();
  const text = join(library, "bodies", "riego", "texto.txt");
  const before = await readFile(text, "utf8");
  assert.equal(before.split("CAPÍTULO II. EXCEPCIONES Y SANCIONES\n").length, 2, "riego prints its second chapter once");
  await writeFile(text, before.replace("CAPÍTULO II. EXCEPCIONES Y SANCIONES\n", "CAPÍTULO V. DEROGADO.\n\nCAPÍTULO II. EXCEPCIONES Y SANCIONES\n"));
  const definition = join(library, "bodies", "riego", "definition.json");
  await writeJson(definition, { ...(await readJson(definition)), emptyUnits: [{ level: "Capítulo", number: "V" }] });
  await signWithTestPassphrase(library, text);
  const register = await readJson(REGISTER(library));
  register.baseTexts.es.sha256 = createHash("sha256").update(await readFile(text)).digest("hex");
  await writeJson(REGISTER(library), register);
  await signRegisterWithTestPassphrase(library, "riego");
  await approveLaw7(library);

  const build = await buildLibrary(library);

  assert.equal(report(build)?.problem, undefined);
  const body = riego(build);
  assert.ok(body);
  const list = formatProvisionList(body, "texto.txt");
  // The new Norma 3 follows 2.12 under the first chapter; the empty chapter stands before the second, and the former Norma 3, now 4.
  assert.match(list, /Norma 2\.12\. Duodécimo turno\. \(p\. 1\)\n {2}Norma 3\. Riego nocturno\. \(added by a later law[^)]*\)\nCapítulo V\. DEROGADO\.\nCapítulo II\. EXCEPCIONES Y SANCIONES\n {2}Norma 4\. Excepciones\. \(p\. 1\)\n/);
});
