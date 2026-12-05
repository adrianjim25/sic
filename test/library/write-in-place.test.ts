// Writing a trust file whole or not at all (issue #191, 1f), on its own. This
// test reaches inside the module, which CODING_STANDARDS.md allows only when
// neither agreed place can observe the behaviour: two writes to one file at
// the same moment, and a process killed while it writes, cannot be timed from
// a request to the running tool.

import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { readdir, readFile, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { writeInPlace } from "../../src/library/write-in-place.ts";
import { temporaryFolder } from "../fixtures/temporary-folder.ts";

const MODULE = fileURLToPath(new URL("../../src/library/write-in-place.ts", import.meta.url));

test("writes to one file at the same moment each finish, and the file is one of them, whole", async () => {
  const file = join(await temporaryFolder(), "register.json");
  await writeFile(file, "earlier");
  const contents = Array.from({ length: 12 }, (_, i) => `${String(i).repeat(1 + i)}:${"x".repeat(2_000_000)}`);
  await Promise.all(contents.map((c) => writeInPlace(file, c)));
  assert.ok(contents.includes(await readFile(file, "utf8")), "the file is one write's contents, whole");
  assert.deepEqual(await readdir(join(file, "..")), ["register.json"], "no unfinished file is left");
});

test("a process killed after it started writing leaves the earlier file as it was", async () => {
  const folder = await temporaryFolder();
  const file = join(folder, "register.json");
  await writeFile(file, "earlier, signed");
  // A child that writes a very large file, so it is killed in the middle of the write.
  const child = spawn(process.execPath, ["--input-type=module", "-e", `import { writeInPlace } from ${JSON.stringify(MODULE)}; await writeInPlace(${JSON.stringify(file)}, "y".repeat(400_000_000));`], { stdio: "ignore" });
  const exited = new Promise((resolve) => child.once("exit", resolve));
  const until = Date.now() + 30_000;
  for (;;) {
    const writing = (await readdir(folder)).find((name) => name.endsWith(".writing"));
    if (writing && (await stat(join(folder, writing)).catch(() => undefined))?.size) break;
    assert.ok(Date.now() < until, "the child started writing");
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  child.kill("SIGKILL");
  await exited;
  assert.equal(await readFile(file, "utf8"), "earlier, signed");
});
