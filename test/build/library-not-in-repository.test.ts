// The Library is the user's own and stays on their computer (issue #192): the
// repository tracks no file inside the library folder, so a statute, a
// signature or a verification key cannot be committed by accident.

import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));

test("the repository tracks no file inside the library folder", () => {
  const tracked = execFileSync("git", ["ls-files", "--", "library"], { cwd: ROOT, encoding: "utf8" });
  assert.equal(tracked, "", `the repository tracks these Library files:\n${tracked}`);
});
