// Test place two: the Reader's first page on a Library that holds no body of
// law yet (issue #192), as a new user sees it right after installing. It says
// how to add the first one: give your agent a PDF and say "Ingest this".

import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";

import { temporaryFolder } from "../fixtures/temporary-folder.ts";
import { visibleText } from "./cards.ts";
import { startTool } from "./tool.ts";

test("the first page of an empty Library says to give your agent a PDF and say “Ingest this”", async (t) => {
  const library = join(await temporaryFolder(), "library");
  await mkdir(library);
  const tool = await startTool(library);
  t.after(() => tool.stop());

  const page = visibleText(await (await fetch(tool.url)).text());
  assert.match(page, /The Library holds no body of law yet\./);
  assert.match(page, /To add one, give your agent \(Claude Code or Codex\) the law's PDF and say “Ingest this”\./);
});
