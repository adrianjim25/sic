// Test place two: the running tool, started on a copy of the repository's own
// library folder exactly as committed, serves the Reglas de Procedimiento
// Civil because the lawyer signed the PDF's fingerprint and the amendment
// register with their passphrase (issues #9 and #11). Signing is the lawyer's
// step, so until the lawyer's verification key and signed register are
// committed this test is skipped, and says so.

import { test } from "node:test";
import assert from "node:assert/strict";
import { access, cp, readFile } from "node:fs/promises";
import { join } from "node:path";

import { REPOSITORY_LIBRARY } from "../fixtures/passphrase.ts";
import { temporaryFolder } from "../fixtures/temporary-folder.ts";
import { startTool } from "./tool.ts";

const keySetUp = await access(join(REPOSITORY_LIBRARY, "verification-key.json")).then(
  () => true,
  () => false,
);
// A register the lawyer has signed carries a signature; the draft committed with issue #11 does not.
const registerSigned = await readFile(join(REPOSITORY_LIBRARY, "registers", "rpc.json"), "utf8").then(
  (text) => "signature" in JSON.parse(text),
  () => false,
);
const skip = !keySetUp
  ? "the lawyer has not set up the passphrase and signed the Rules' PDF yet (npm run passphrase -- setup, then sign)"
  : !registerSigned
    ? "the lawyer has not signed the Rules' amendment register yet (npm run passphrase -- register rpc)"
    : false;

test(
  "the Rules' PDF, signed by the lawyer, is served",
  { skip },
  async (t) => {
    const library = join(await temporaryFolder(), "library");
    await cp(REPOSITORY_LIBRARY, library, { recursive: true });
    const tool = await startTool(library);
    t.after(() => tool.stop());

    assert.doesNotMatch(tool.output(), /No text of rpc is served/);
    const page = await (await fetch(tool.url)).text();
    const section = /<section\b[^>]*data-body-of-law="rpc"[^>]*>([\s\S]*?)<\/section>/.exec(page)?.[1] ?? "";
    assert.match(section, /<p\b[^>]*class="check passed"/);
    assert.match(section, /<article\b[^>]*data-address="rpc 47"/);
  },
);
