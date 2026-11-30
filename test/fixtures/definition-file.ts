// A fixture body of law's definition.json, changed in a copy of a library the
// way a person editing the file would change it. The lawyer then signs the
// register again over it, as on the review page, so the build reads the
// changed definition (ADR 0007, issue #92).

import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

import type { LibraryBuild } from "../../src/library/build.ts";
import { signDefinitionWithTestPassphrase } from "./passphrase.ts";

export type Json = string | number | boolean | null | Json[] | JsonObject;
export interface JsonObject {
  [field: string]: Json;
}

/** The path of a body of law's definition.json in a library folder. */
export function definitionPath(library: string, shortName: string): string {
  return join(library, "bodies", shortName, "definition.json");
}

/** Changes the parsed definition.json of a body of law in a library folder, writes it back, and signs the register again over it. */
export async function changeDefinition(library: string, shortName: string, change: (definition: JsonObject) => void): Promise<void> {
  const path = definitionPath(library, shortName);
  const before = await readFile(path, "utf8");
  const definition = objectIn(JSON.parse(before), "the definition");
  change(definition);
  const after = `${JSON.stringify(definition, null, 2)}\n`;
  assert.notEqual(after, before, `the test changed ${shortName}'s definition`);
  await writeFile(path, after);
  await signDefinitionWithTestPassphrase(library, shortName);
}

/** Changes the text of a body of law's definition.json in a library folder, writes it back, and signs the register again over it. */
export async function rewriteDefinition(library: string, shortName: string, change: (text: string) => string): Promise<void> {
  const path = definitionPath(library, shortName);
  const before = await readFile(path, "utf8");
  const after = change(before);
  assert.notEqual(after, before, `the test changed ${shortName}'s definition`);
  await writeFile(path, after);
  await signDefinitionWithTestPassphrase(library, shortName);
}

/** The value as an object of the JSON, or the test fails. */
export function objectIn(value: Json | undefined, what: string): JsonObject {
  assert.ok(typeof value === "object" && value !== null && !Array.isArray(value), `${what} is an object`);
  return value;
}

/** The value as a list of the JSON, or the test fails. */
export function listIn(value: Json | undefined, what: string): Json[] {
  assert.ok(Array.isArray(value), `${what} is a list`);
  return value;
}

/**
 * Checks that a build refused one body of law's definition: none of its text is
 * served, the check report says why in words that match `problem`, and every
 * other body of law in the fixture library is still served.
 */
export function assertRefused(build: LibraryBuild, shortName: string, problem: RegExp): void {
  const served = build.library.bodiesOfLaw.map((body) => body.shortName);
  assert.ok(!served.includes(shortName), `no text of ${shortName} is served`);
  for (const other of ["huertos", "riego"].filter((s) => s !== shortName)) assert.ok(served.includes(other), `${other} is still served`);
  const report = build.checkReport.bodiesOfLaw.find((r) => r.shortName === shortName);
  assert.match(report?.problem ?? "", /^definition\.json is refused: /u);
  assert.match(report?.problem ?? "", problem);
}

/** The file a test finds beside a definition.ts it left, if anything ever ran that definition.ts. */
export const RAN_MARKER = "definition-ts-was-run.txt";

/** What the tool says, at start and in the check report, of a definition.ts it finds in a body of law's folder (issue #86). */
export const DEFINITION_TS_SET_ASIDE = "definition.ts in its folder was set aside and never loaded: a definition is data, read only from definition.json.";

/** Why a body of law with only a definition.ts serves no text (issue #86). */
export const ONLY_DEFINITION_TS = "There is no definition.json in its folder, and the definition.ts there is never loaded.";

/**
 * Leaves a definition.ts in a body of law's folder, as a definition was
 * written before definitions were data: a program that default-exports the
 * definition. Run, it would write RAN_MARKER beside itself and give the body
 * of law another title, so a test can tell whether anything ran it.
 */
export async function leaveDefinitionTs(library: string, shortName: string, definition: JsonObject): Promise<void> {
  const path = join(library, "bodies", shortName, "definition.ts");
  await writeFile(
    path,
    [
      `import { writeFileSync } from "node:fs";`,
      ``,
      `writeFileSync(new URL("./${RAN_MARKER}", import.meta.url), "definition.ts was run\\n");`,
      ``,
      `export default ${JSON.stringify({ ...definition, title: "Cargada desde definition.ts" }, null, 2)};`,
      ``,
    ].join("\n"),
  );
}
