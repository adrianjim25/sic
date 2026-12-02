// The rollback warning (ADR 0004): a page built from an older amendment
// register than one this browser was shown before says so. Neither agreed
// test place can run the Reader's browser script, so, as for the side panel,
// this reaches inside at the closest seam: the browser module that compares
// registers takes no page of its own, and the test hands it what the browser
// remembers. It then checks, through the running tool, that the module is
// served and that the Reader's script uses it.

import { test } from "node:test";
import assert from "node:assert/strict";

import { newerRegisterSeen } from "../../src/reader/registers-seen.js";
import { copyOfFixture } from "../fixtures/copy.ts";
import { startTool } from "./tool.ts";

const seen = { number: 5, signedOn: "2026-11-20", latestLaw: "Ley 12-2026" };

test("a page built from an older register than the one remembered gets the newer one back, to warn with", () => {
  assert.deepEqual(newerRegisterSeen(seen, 4), seen);
});

test("a page built from the register remembered, or a newer one, gets no warning", () => {
  assert.equal(newerRegisterSeen(seen, 5), undefined);
  assert.equal(newerRegisterSeen(seen, 6), undefined);
});

test("what the browser remembers is not trusted when it is not a register", () => {
  assert.equal(newerRegisterSeen(undefined, 1), undefined);
  assert.equal(newerRegisterSeen({ number: "9", signedOn: "2026-11-20" }, 1), undefined);
  assert.equal(newerRegisterSeen({ number: 9 }, 1), undefined);
});

test("the tool serves the module and the Reader's script uses it for the warning", async (t) => {
  const tool = await startTool(await copyOfFixture());
  t.after(() => tool.stop());
  const module = await fetch(new URL("/registers-seen.js", tool.url));
  assert.equal(module.status, 200);
  assert.match(module.headers.get("content-type") ?? "", /^text\/javascript/);
  assert.match(await module.text(), /export function newerRegisterSeen/);
  const script = await (await fetch(new URL("/reader.js", tool.url))).text();
  assert.match(script, /import \{ newerRegisterSeen \} from "\/registers-seen\.js";/);
  assert.match(script, /const newest = newerRegisterSeen\(seen\[bodyOfLaw\], number\);\s*if \(newest\) \{/);
});
