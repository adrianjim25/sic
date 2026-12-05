// What the build read for one body of law, by the fingerprint of each file's
// bytes (issue #191). The running build keeps it, and the Review pages set it
// against the files on disk now: a body of law, or a law of it, is current only
// when every file is as the build read it and none has been added or removed.
// It is kept in memory only; nothing signed changes form.

import { readdir, readFile } from "node:fs/promises";
import { join, relative, resolve } from "node:path";

import { AMENDMENTS_FOLDER } from "./amendments.ts";
import { readDefinition } from "./definition-file.ts";
import { REGISTERS_FOLDER } from "./register.ts";
import { sha256Of, signatureFileOf } from "./signed-base-text.ts";

/** Each file's place in the library folder, with the fingerprint of its bytes, or "missing". */
export type FilesRead = Readonly<Record<string, string>>;

/**
 * The files the build reads for a body of law, as they are now: every file in
 * its bodies/ folder (the definition and the agent's reading among them), its
 * register, its base text and the base text's signature, and every file in its
 * amendments folder (records, approvals and scans) but the second drafts, which
 * the build never reads.
 */
export async function filesReadFor(libraryDir: string, shortName: string): Promise<FilesRead> {
  const paths = new Set<string>([join(REGISTERS_FOLDER, `${shortName}.json`)]);
  const bodyDir = join("bodies", shortName);
  for (const name of await filesIn(join(libraryDir, bodyDir))) paths.add(join(bodyDir, name));
  const definition = await readDefinition(join(libraryDir, bodyDir));
  if (definition.kind === "read") {
    const baseText = relative(libraryDir, resolve(libraryDir, bodyDir, definition.definition.baseText.file));
    paths.add(baseText);
    paths.add(signatureFileOf(baseText));
  }
  const amendments = join(AMENDMENTS_FOLDER, shortName);
  for (const name of await filesIn(join(libraryDir, amendments))) if (!name.endsWith(".second-draft.json")) paths.add(join(amendments, name));
  const files: Record<string, string> = {};
  for (const path of [...paths].sort()) {
    try {
      files[path] = sha256Of(await readFile(join(libraryDir, path)));
    } catch {
      files[path] = "missing";
    }
  }
  return files;
}

/** Whether two readings of a body of law's files hold the same files with the same bytes. */
export function sameFiles(a: FilesRead, b: FilesRead): boolean {
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every((k) => a[k] === b[k]);
}

async function filesIn(folder: string): Promise<string[]> {
  try {
    return (await readdir(folder, { withFileTypes: true })).filter((e) => e.isFile()).map((e) => e.name);
  } catch {
    return [];
  }
}
