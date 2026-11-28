// Test place one: rule groups in the Library build (issue #19). A reference
// naming a rule group resolves to it, and one naming an inciso of a group
// resolves to the group with a flag that the member is not determined, which
// the check report lists. Expected values are written by hand from the
// fixture's text (test/fixtures/rule-groups.ts) and the Rules' PDF.

import { test } from "node:test";
import assert from "node:assert/strict";

import { formatAddress } from "../../src/library/address.ts";
import { buildLibrary } from "../../src/library/build.ts";
import type { BuiltBodyOfLaw, CrossReference, NumberedText } from "../../src/library/build.ts";
import { GROUP_OWN_WORDS, copyOfFixtureWithRuleGroupReferences } from "../fixtures/rule-groups.ts";

const build = await buildLibrary(await copyOfFixtureWithRuleGroupReferences());
const riego = build.library.bodiesOfLaw.find((b) => b.shortName === "riego");
assert.ok(riego, "the Library holds riego");
const report = build.checkReport.bodiesOfLaw.find((r) => r.shortName === "riego");

test("a rule group holds its words before its first member, and the mechanical check covers them", () => {
  const group = numbered(riego, "2");
  assert.deepEqual(group.text.map((p) => p.words), [GROUP_OWN_WORDS]);
  assert.equal(report?.check?.passed, true);
});

test("Norma 6 refers to the rule group 2, which resolves to the group and is not reported as missing", () => {
  const reference = referenceIn(numbered(riego, "6"), "Norma 2");
  assert.ok(reference.kind === "refers");
  assert.deepEqual(reference.targets.map((t) => [formatAddress(t.address), t.status]), [["riego 2", "found"]]);
  assert.ok(!report?.crossReferences?.missingTargets?.some((m) => m.address === "riego 2"), "riego 2 is not missing");
});

test("a reference to an inciso of a rule group resolves to the group with a flag that the member is not determined, and the build lists it", () => {
  const reference = referenceIn(numbered(riego, "6"), "inciso (c) de la Norma 2");
  assert.ok(reference.kind === "refers");
  assert.deepEqual(
    reference.targets.map((t) => ({ address: formatAddress(t.address), status: t.status, inciso: "inciso" in t ? t.inciso : undefined })),
    [{ address: "riego 2", status: "member not determined", inciso: "(c)" }],
  );
  assert.deepEqual(report?.crossReferences?.membersNotDetermined, [
    { from: "riego 6", words: "inciso (c) de la Norma 2", ruleGroup: "riego 2", inciso: "(c)" },
  ]);
  assert.ok(!report?.crossReferences?.incisosNotFound?.some((n) => n.provision === "riego 2"), "it is not listed as an inciso not found");
  assert.ok(!report?.crossReferences?.missingTargets?.some((m) => m.address.startsWith("riego 2(")), "nor as missing");
});

function numbered(of: BuiltBodyOfLaw, number: string): NumberedText {
  const found = [...of.ruleGroups, ...of.provisions].find((p) => p.address.number === number);
  assert.ok(found, `${of.shortName} has ${number}`);
  return found;
}

function referenceIn(of: NumberedText, words: string): CrossReference {
  const found = of.crossReferences.find((r) => r.words === words);
  assert.ok(found, `${formatAddress(of.address)} has a reference "${words}"`);
  return found;
}
