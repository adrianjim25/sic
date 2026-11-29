// The recipe an agent follows to add a body of law (issue #93): one file,
// docs/agents/add-a-body-of-law.md, which Codex reaches through AGENTS.md and
// Claude Code through a skill that only points to it. An agent does what the
// recipe says, so these tests read it as the agent does and hold it to the
// tool as it is: the commands and the page it names must exist.

import { test } from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

import { definitionReviewPathOf } from "../../src/reader/definition-review.ts";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const RECIPE = "docs/agents/add-a-body-of-law.md";

const read = (path: string) => readFile(`${ROOT}${path}`, "utf8");

test("AGENTS.md, which Codex reads, links to the recipe", async () => {
  const agents = await read("AGENTS.md");
  assert.match(agents, /\]\(docs\/agents\/add-a-body-of-law\.md\)/);
});

test("a Claude Code skill points to the same recipe, with no second copy of its steps", async () => {
  const skill = await read(".claude/skills/add-a-body-of-law/SKILL.md");
  assert.match(skill, /^---\nname: add-a-body-of-law\ndescription: .+\n---\n/);
  assert.ok(skill.includes(RECIPE), `the skill names ${RECIPE}`);
  // A step would be a list item; the skill has none, only the pointer.
  const listItems = skill.split("\n").filter((line) => /^\s*(?:[-*+]|\d+[.)])\s/.test(line));
  assert.deepEqual(listItems, []);
});

test("the recipe names the trial build's command and the review page as they exist", async () => {
  const recipe = await read(RECIPE);
  const { scripts } = JSON.parse(await read("package.json")) as { scripts: Record<string, string> };
  assert.equal(scripts.trial, "node src/trial.ts");
  assert.ok(recipe.includes("npm run trial -- <short name>"), "the recipe names the trial build's command");
  assert.ok(recipe.includes(definitionReviewPathOf("<short name>")), "the recipe names the review page's path");
  assert.ok(recipe.includes("`/review`"), "the recipe names the page that lists definitions to review");
});

test("the recipe says no agent ever writes a provision's words (ADR 0002)", async () => {
  const recipe = await read(RECIPE);
  assert.match(recipe, /No agent ever writes a provision's words/);
  assert.ok(recipe.includes("ADR 0002"));
});

/** The recipe's command that checks a base PDF's signature, run on a file in a library folder. */
async function checkSignature(file: string, library: string): Promise<{ code: number; output: string }> {
  const recipe = await read(RECIPE);
  const blocks = [...recipe.matchAll(/```bash\n([\s\S]*?)```/g)].map((match) => match[1]);
  const command = blocks.find((block) => block.includes("checkSignedBaseText"));
  assert.ok(command, "the recipe gives a command that checks the base PDF's signature");
  const placeholder = "library/sources/<short name>/<base PDF>";
  assert.ok(command.includes(placeholder), `the command is written for ${placeholder}`);
  const quote = (path: string) => `'${path.replaceAll("'", "'\\''")}'`;
  const run = command.replace(placeholder, `${quote(file)} ${quote(library)}`);
  return new Promise((resolve) => {
    execFile("bash", ["-c", run], { cwd: ROOT }, (error, stdout, stderr) => resolve({ code: error ? Number(error.code ?? 1) : 0, output: stdout + stderr }));
  });
}

test("the recipe's signature check passes a signed base text and refuses an unsigned one", async () => {
  const library = `${ROOT}test/fixtures/library`;
  const signed = await checkSignature(`${library}/bodies/huertos/texto.txt`, library);
  assert.equal(signed.code, 0, signed.output);
  assert.match(signed.output, /^Verified: [0-9a-f]{64}, signed on \d{4}-\d{2}-\d{2}\.$/m);
  const unsigned = await checkSignature(`${library}/bodies/riego/definition.json`, library);
  assert.equal(unsigned.code, 1, unsigned.output);
  assert.match(unsigned.output, /definition\.json has no signed fingerprint/);
});
