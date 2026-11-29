// Test place two: a body of law that passes the trial build is still not
// served (issue #87). A trial build serves nothing, and the running tool
// never reads its report back: until the lawyer signs the body of law's
// amendment register, the tool serves none of its text.

import { test } from "node:test";
import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";

import { copyWithUnregisteredMercados } from "../fixtures/trial.ts";
import { runTrialCommand } from "../commands/trial-command.ts";
import { startTool } from "./tool.ts";

const library = await copyWithUnregisteredMercados();
const trial = await runTrialCommand(["mercados", library]);
// Words in the trial's report, as anyone might leave there, are never read.
await writeFile(join(library, "trial", "mercados.md"), "Sección 1.1.- Título.\n    Palabras que nadie firmó.\n");
const tool = await startTool(library);
test.after(() => tool.stop());

/** The addresses of the provision cards on a page, in order. */
function cardsOn(page: string): string[] {
  return [...page.matchAll(/<article\b[^>]*class="provision"[^>]*data-address="([^"]*)"/g)].map(([, address]) => address);
}

test("the running tool serves none of the text of a body of law that passed the trial build", async () => {
  assert.equal(trial.code, 0, trial.output);
  assert.match(tool.output(), /No text of mercados is served: /);

  const page = await (await fetch(new URL("/?body=mercados", tool.url))).text();
  assert.deepEqual(cardsOn(page), []);
  assert.doesNotMatch(page, /Chinchorro|vendedores ambulantes/);
  const search = await (await fetch(new URL("/search?q=vendedores", tool.url))).text();
  assert.deepEqual(cardsOn(search), []);
  assert.doesNotMatch(search, /vendedores ambulantes/);
  const unsigned = await (await fetch(new URL("/search?q=firm%C3%B3", tool.url))).text();
  assert.doesNotMatch(unsigned, /nadie firmó/);
  // The fixture's own bodies of law are still served.
  assert.ok(cardsOn(await (await fetch(new URL("/?body=huertos", tool.url))).text()).length > 0);
});
