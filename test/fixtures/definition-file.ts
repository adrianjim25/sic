// A fixture body of law's definition.json, changed in a copy of a library the
// way a person editing the file would change it.

import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

export type Json = string | number | boolean | null | Json[] | JsonObject;
export interface JsonObject {
  [field: string]: Json;
}

/** The path of a body of law's definition.json in a library folder. */
export function definitionPath(library: string, shortName: string): string {
  return join(library, "bodies", shortName, "definition.json");
}

/** Changes the parsed definition.json of a body of law in a library folder, and writes it back. */
export async function changeDefinition(library: string, shortName: string, change: (definition: JsonObject) => void): Promise<void> {
  const path = definitionPath(library, shortName);
  const before = await readFile(path, "utf8");
  const definition = objectIn(JSON.parse(before), "the definition");
  change(definition);
  const after = `${JSON.stringify(definition, null, 2)}\n`;
  assert.notEqual(after, before, `the test changed ${shortName}'s definition`);
  await writeFile(path, after);
}

/** Changes the text of a body of law's definition.json in a library folder, and writes it back. */
export async function rewriteDefinition(library: string, shortName: string, change: (text: string) => string): Promise<void> {
  const path = definitionPath(library, shortName);
  const before = await readFile(path, "utf8");
  const after = change(before);
  assert.notEqual(after, before, `the test changed ${shortName}'s definition`);
  await writeFile(path, after);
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
