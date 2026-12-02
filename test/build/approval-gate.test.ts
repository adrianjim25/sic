// Test place one: the approval gate for replaced wording (ADR 0002, issue
// #12). The build applies an amendment record's replace operation only when
// the lawyer's approval, made with the passphrase, verifies against the
// committed verification key and its fingerprint still matches the record.
// Anything else leaves the provision amended and not approved, and the check
// report says why. Expected values are written by hand from the fixture
// amendment (test/fixtures/amendments/ley-3-2026.json).

import { test } from "node:test";
import assert from "node:assert/strict";
import { cp, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { buildLibrary } from "../../src/library/build.ts";
import type { LibraryBuild } from "../../src/library/build.ts";
import { copyOfFixture } from "../fixtures/copy.ts";
import { temporaryFolder } from "../fixtures/temporary-folder.ts";
import { runPassphraseCommand } from "../commands/passphrase-command.ts";
import {
  COMPILATION_WORDING,
  LAW_3_PDF,
  LAW_3_WORDING,
  addLaw3Record,
  amendmentsFolder,
  approvalOf,
  approve,
  approveLaw3,
  enterLaw,
  enterLaw3Of2026,
  recordOf,
} from "../fixtures/amendments.ts";

const huertos = (build: LibraryBuild) => build.library.bodiesOfLaw.find((b) => b.shortName === "huertos");
const report = (build: LibraryBuild) => build.checkReport.bodiesOfLaw.find((r) => r.shortName === "huertos");
const problems = (build: LibraryBuild) => report(build)?.amendments?.problems ?? [];
const readJson = async (path: string) => JSON.parse(await readFile(path, "utf8"));
const writeJson = (path: string, value: unknown) => writeFile(path, JSON.stringify(value, null, 2));
const wordsOf = (build: LibraryBuild, number: string) =>
  huertos(build)?.provisions.find((p) => p.address.number === number)?.text.map((p) => p.words);

test("an approved amendment replaces the provision's wording, and the report records it as applied by hand", async () => {
  const library = await copyOfFixture();
  await approveLaw3(library);

  const build = await buildLibrary(library, { now: new Date("2026-12-01T12:00:00") });

  assert.deepEqual(wordsOf(build, "6"), [LAW_3_WORDING]);
  assert.deepEqual(wordsOf(build, "5"), [
    "Todo grupo de vecinos podrá solicitar a la Junta un permiso para cultivar un huerto & cuidarlo por un término de dos años.",
  ]);
  const applied = report(build)?.amendments?.applied;
  assert.equal(applied?.length, 1);
  assert.equal(applied?.[0]?.law, "Ley 3-2026");
  assert.equal(applied?.[0]?.identity, "huertos 6 from compilacion-2025");
  assert.equal(applied?.[0]?.language, "es");
  assert.equal(applied?.[0]?.pdf, LAW_3_PDF);
  assert.equal(applied?.[0]?.transcribedBy, "typed");
  assert.match(applied?.[0]?.approvedOn ?? "", /^\d{4}-\d{2}-\d{2}$/);
  assert.deepEqual(report(build)?.amendments?.problems, []);
  assert.ok(!JSON.stringify(build.library).includes(COMPILATION_WORDING), "the replaced words are not in the Library");
});

test("a draft with no approval leaves its wording out of the Library entirely, and the provision stays amended and not applied", async () => {
  const library = await copyOfFixture();
  await enterLaw3Of2026(library);
  await addLaw3Record(library);

  const build = await buildLibrary(library);

  assert.deepEqual(wordsOf(build, "6"), [COMPILATION_WORDING]);
  assert.ok(!JSON.stringify(build.library).includes("tres meses"), "no word of the draft is in the Library");
  assert.deepEqual(report(build)?.amendments?.applied, []);
  assert.deepEqual(report(build)?.amendments?.drafts, ["Ley 3-2026 for huertos 6 from compilacion-2025 (es)"]);
  assert.deepEqual(problems(build), []);
});

test("editing a draft after it was approved stops it applying, and the build reports the stale approval", async () => {
  const library = await copyOfFixture();
  const record = await approveLaw3(library);
  const edited = await readJson(record);
  edited.operations[0].wording[0].words = edited.operations[0].wording[0].words.replace("tres meses", "cuatro meses");
  await writeJson(record, edited);

  const build = await buildLibrary(library);

  assert.deepEqual(wordsOf(build, "6"), [COMPILATION_WORDING]);
  assert.ok(!JSON.stringify(build.library).includes("cuatro meses"));
  assert.deepEqual(report(build)?.amendments?.applied, []);
  assert.equal(problems(build).length, 1);
  assert.match(
    problems(build)[0],
    /^The approval of Ley 3-2026 for huertos 6 from compilacion-2025 \(es\), made on \d{4}-\d{2}-\d{2} \(amendments\/huertos\/ley-3-2026\.json\.approval\.json\), matches no operation in amendments\/huertos\/ley-3-2026\.json as it now stands: what it approved has changed since, so it no longer counts\./,
  );
});

test("an edit that changes only the spacing of a draft's wording also withdraws its approval", async () => {
  const library = await copyOfFixture();
  const record = await approveLaw3(library);
  const edited = await readJson(record);
  edited.operations[0].wording[0].words = edited.operations[0].wording[0].words.replace("tres meses", "tres  meses");
  await writeJson(record, edited);

  const build = await buildLibrary(library);

  assert.deepEqual(wordsOf(build, "6"), [COMPILATION_WORDING]);
  assert.match(problems(build).join("\n"), /matches no operation in amendments\/huertos\/ley-3-2026\.json as it now stands/);
});

for (const field of ["effectiveDate", "lawApprovedOn"]) {
  test(`changing the record's ${field} after it was approved also withdraws its approval`, async () => {
    const library = await copyOfFixture();
    const record = await approveLaw3(library);
    const edited = await readJson(record);
    edited[field] = field === "lawApprovedOn" ? "2026-01-02" : "Esta Ley comenzará a regir el 1 de enero de 2027.";
    await writeJson(record, edited);

    const build = await buildLibrary(library);

    assert.deepEqual(wordsOf(build, "6"), [COMPILATION_WORDING]);
    assert.match(problems(build).join("\n"), /matches no operation in amendments\/huertos\/ley-3-2026\.json as it now stands/);
  });
}

test("hand-applied wording typed with decomposed accents is served in composed form, as a quotation is compared", async () => {
  const library = await copyOfFixture();
  const record = await addLaw3Record(library);
  const edited = await readJson(record);
  edited.operations[0].wording[0].words = edited.operations[0].wording[0].words.normalize("NFD");
  await writeJson(record, edited);
  await enterLaw3Of2026(library);
  await approve(library, record);

  const build = await buildLibrary(library);

  assert.deepEqual(wordsOf(build, "6"), [LAW_3_WORDING]);
});

test("an approval entry that cannot be read as one is reported as such, not as a forgery", async () => {
  const library = await copyOfFixture();
  const record = await approveLaw3(library);
  const approvals = await readJson(approvalOf(record));
  approvals.approvals.push({ law: "Ley 3-2026" });
  await writeJson(approvalOf(record), approvals);

  const build = await buildLibrary(library);

  assert.deepEqual(wordsOf(build, "6"), [LAW_3_WORDING], "the valid approval still counts");
  assert.deepEqual(problems(build), ["Approval 2 in amendments/huertos/ley-3-2026.json.approval.json could not be read as an approval, and nothing is applied on it."]);
});

test("two approved laws that replace one provision: the later law's wording is served, and both are applied", async () => {
  const library = await copyOfFixture();
  const record3 = await approveLaw3(library);
  await enterLaw(library, "Ley 4-2026", [{ operation: "replace", identity: "huertos 6 from compilacion-2025", addressAtTheTime: "huertos 6" }]);
  const law4 = await readJson(record3);
  law4.law = "Ley 4-2026";
  law4.operations[0].wording[0].words = "La Junta podrá revocar un permiso cuando el huerto quede abandonado por más de un año.";
  const record4 = join(amendmentsFolder(library), "ley-4-2026.json");
  await writeJson(record4, law4);
  await approve(library, record4);

  const build = await buildLibrary(library);

  assert.deepEqual(wordsOf(build, "6"), ["La Junta podrá revocar un permiso cuando el huerto quede abandonado por más de un año."]);
  assert.deepEqual(report(build)?.amendments?.applied.map((a) => a.law), ["Ley 3-2026", "Ley 4-2026"]);
  assert.deepEqual(problems(build), []);
});

test("a scan changed after the record was approved is reported", async () => {
  const library = await copyOfFixture();
  await approveLaw3(library);
  await writeFile(join(amendmentsFolder(library), "ley-3-2026.pdf"), "otra cosa");

  const build = await buildLibrary(library);

  // The approval covers the fingerprint the record names, so the wording still applies; the lawyer is told the scan on file is another.
  assert.deepEqual(wordsOf(build, "6"), [LAW_3_WORDING]);
  assert.deepEqual(problems(build), [
    "The scan beside amendments/huertos/ley-3-2026.json, ley-3-2026.pdf, is not the scan the record names (SHA-256 0ed9dd34b0b6193698b215886d8619e0310419dcd1b50910456cd3176453ac28), so the wording cannot be read against it here.",
  ]);
});

test("a record whose wording holds characters a terminal acts on is not applied, even with an approval, and is reported", async () => {
  // An approval made before such characters were refused does not let them in.
  const library = await copyOfFixture();
  const record = await approveLaw3(library);
  const draft = await readJson(record);
  draft.operations[0].wording[0].words = `UNREVIEWED WORDING\u001b[2K\r${LAW_3_WORDING}`;
  await writeJson(record, draft);

  const build = await buildLibrary(library);

  assert.deepEqual(wordsOf(build, "6"), [COMPILATION_WORDING]);
  assert.ok(!JSON.stringify(build.library).includes("UNREVIEWED"));
  assert.match(
    problems(build).join("\n"),
    /The amendment record amendments\/huertos\/ley-3-2026\.json could not be read, and nothing in it is applied: operation 1 in "operations" has wording with a character that a terminal could act on instead of showing \(U\+001B\)\./,
  );
});

test("an amendment record nested thousands of levels deep is reported, and every body of law is still built", async () => {
  // Anything on the computer may write a record; one shaped to exhaust the stack must fail alone.
  const library = await copyOfFixture();
  await enterLaw3Of2026(library);
  const record = await addLaw3Record(library);
  const text = await readFile(record, "utf8");
  const deep = "[".repeat(100_000) + "]".repeat(100_000);
  await writeFile(record, text.replace(/"scan": \{[^}]*\}/, `"scan": ${deep}`));

  const build = await buildLibrary(library);

  assert.deepEqual(build.library.bodiesOfLaw.map((b) => b.shortName), ["huertos", "riego"]);
  assert.deepEqual(wordsOf(build, "6"), [COMPILATION_WORDING]);
  assert.match(problems(build).join("\n"), /^The amendment record amendments\/huertos\/ley-3-2026\.json could not be read, and nothing in it is applied: /);
});

test("an approval written without the passphrase is not applied, and is reported", async () => {
  const library = await copyOfFixture();
  const record = await approveLaw3(library);
  const approvals = await readJson(approvalOf(record));
  // A forger keeps the fingerprint, and puts a signature of their own.
  approvals.approvals[0].signature = Buffer.alloc(64, 7).toString("base64");
  await writeJson(approvalOf(record), approvals);

  const build = await buildLibrary(library);

  assert.deepEqual(wordsOf(build, "6"), [COMPILATION_WORDING]);
  assert.deepEqual(problems(build), [
    "An approval in amendments/huertos/ley-3-2026.json.approval.json was not made with the lawyer's passphrase: its signature does not verify against the verification key. Nothing is applied on it.",
  ]);
});

test("an approval signed with another key is not applied, and is reported", async () => {
  // Someone sets up keys of their own in a copy, and approves the record there.
  const library = await copyOfFixture();
  const record = await approveLaw3(library);
  const elsewhere = join(await temporaryFolder(), "library");
  await cp(library, elsewhere, { recursive: true });
  const other = "una frase que no es del abogado";
  assert.equal((await runPassphraseCommand(["setup", elsewhere, "--replace"], [other, other])).code, 0);
  await approve(elsewhere, recordOf(elsewhere), other);
  await cp(approvalOf(recordOf(elsewhere)), approvalOf(record));

  const build = await buildLibrary(library);

  assert.deepEqual(wordsOf(build, "6"), [COMPILATION_WORDING]);
  assert.match(problems(build).join("\n"), /was not made with the lawyer's passphrase/);
});

test("a valid approval copied onto another provision does not verify and is not applied", async () => {
  // Ley 3-2026 is entered as replacing both Artículos 5 and 6, so only the approval decides.
  const library = await copyOfFixture();
  await enterLaw(
    library,
    "Ley 3-2026",
    [
      { operation: "replace", identity: "huertos 5 from compilacion-2025", addressAtTheTime: "huertos 5" },
      { operation: "replace", identity: "huertos 6 from compilacion-2025", addressAtTheTime: "huertos 6" },
    ],
  );
  const record = await addLaw3Record(library);
  await approve(library, record);
  // The same wording, moved to Artículo 5 in the record; the approval is left as it was made.
  const moved = await readJson(record);
  moved.operations[0].identity = "huertos 5 from compilacion-2025";
  await writeJson(record, moved);

  const asMade = await buildLibrary(library);
  assert.ok(!JSON.stringify(asMade.library).includes("tres meses"));
  assert.deepEqual(report(asMade)?.amendments?.applied, []);
  assert.deepEqual(report(asMade)?.amendments?.drafts, ["Ley 3-2026 for huertos 5 from compilacion-2025 (es)"]);
  assert.match(problems(asMade).join("\n"), /The approval of Ley 3-2026 for huertos 6 from compilacion-2025 \(es\), made on [\d-]+ .* matches no operation/);

  // Relabelling the approval to name Artículo 5 breaks its signature.
  const approvals = await readJson(approvalOf(record));
  approvals.approvals[0].identity = "huertos 5 from compilacion-2025";
  await writeJson(approvalOf(record), approvals);
  const relabelled = await buildLibrary(library);
  assert.deepEqual(report(relabelled)?.amendments?.applied, []);
  assert.match(problems(relabelled).join("\n"), /was not made with the lawyer's passphrase/);
});

test("a valid approval copied onto another law does not verify and is not applied", async () => {
  // Ley 4-2026 also replaces Artículo 6; Ley 3-2026's record and approval are copied to it unchanged but for the law.
  const library = await copyOfFixture();
  const record3 = await approveLaw3(library);
  await enterLaw(library, "Ley 4-2026", [{ operation: "replace", identity: "huertos 6 from compilacion-2025", addressAtTheTime: "huertos 6" }]);
  const record4 = join(amendmentsFolder(library), "ley-4-2026.json");
  await writeJson(record4, { ...(await readJson(record3)), law: "Ley 4-2026" });
  await cp(join(amendmentsFolder(library), "ley-3-2026.pdf"), join(amendmentsFolder(library), "ley-4-2026.pdf"));
  await cp(approvalOf(record3), approvalOf(record4));
  await rm(record3);
  await rm(approvalOf(record3));

  const build = await buildLibrary(library);

  assert.deepEqual(wordsOf(build, "6"), [COMPILATION_WORDING]);
  assert.deepEqual(report(build)?.amendments?.applied, []);
  assert.match(problems(build).join("\n"), /The approval of Ley 3-2026 for huertos 6 from compilacion-2025 \(es\), made on [\d-]+ \(amendments\/huertos\/ley-4-2026\.json\.approval\.json\), matches no operation/);
});

test("a valid approval of the other language's wording does not count for the Spanish, even with its language changed", async () => {
  // The lawyer approves the same words as English wording; the approval is then copied onto the Spanish record.
  const library = await copyOfFixture();
  await enterLaw3Of2026(library);
  const record = await addLaw3Record(library);
  const spanish = await readJson(record);
  await writeJson(record, { ...spanish, operations: [{ ...spanish.operations[0], language: "en" }] });
  await approve(library, record);
  const english = await readJson(approvalOf(record));
  await writeJson(record, spanish);

  const asApproved = await buildLibrary(library);
  assert.deepEqual(wordsOf(asApproved, "6"), [COMPILATION_WORDING]);
  assert.match(problems(asApproved).join("\n"), /The approval of Ley 3-2026 for huertos 6 from compilacion-2025 \(en\), made on [\d-]+ .* matches no operation/);

  english.approvals[0].language = "es";
  await writeJson(approvalOf(record), english);
  const relabelled = await buildLibrary(library);
  assert.deepEqual(wordsOf(relabelled, "6"), [COMPILATION_WORDING]);
  assert.match(problems(relabelled).join("\n"), /was not made with the lawyer's passphrase/);
});

test("deleting an approved amendment and its approval, register unchanged, leaves the provision amended and not approved, never the old wording as current", async () => {
  const library = await copyOfFixture();
  const record = await approveLaw3(library);
  await rm(record);
  await rm(approvalOf(record));

  const build = await buildLibrary(library);

  // The compilation's words are what is held; the register still enters Ley 3-2026 as not in the base text, so they are superseded.
  assert.deepEqual(wordsOf(build, "6"), [COMPILATION_WORDING]);
  assert.deepEqual(report(build)?.amendments?.applied, []);
  const law = report(build)?.register?.laws.find((l) => l.law === "Ley 3-2026");
  assert.equal(law?.includedInBaseText.es, false);
});

test("an amendment not in the register is not applied, and is reported", async () => {
  const library = await copyOfFixture();
  const record = await addLaw3Record(library);
  await approve(library, record);

  const build = await buildLibrary(library);

  assert.deepEqual(wordsOf(build, "6"), [COMPILATION_WORDING]);
  assert.deepEqual(report(build)?.amendments?.applied, []);
  assert.match(
    problems(build).join("\n"),
    /^Ley 3-2026 \(amendments\/huertos\/ley-3-2026\.json\) is not in the amendment register \(no\. 3, signed on 2026-11-28\), so it is not applied\./,
  );
});
