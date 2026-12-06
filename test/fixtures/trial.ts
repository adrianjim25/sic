// Bodies of law for the trial build's tests (issue #87), each added to a copy
// of the fixture library with its base text signed with the test passphrase
// and no amendment register, as an agent finds a body of law the lawyer has
// not yet reviewed:
//
// - mercados (layout-library/), whose base text is a text file keeping a
//   PDF's layout;
// - plazas (trial/plazas/), whose base text is a PDF each test writes from
//   the pages it gives.

import assert from "node:assert/strict";
import { cp, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import type { TrialBuild } from "../../src/library/trial.ts";
import { trialBuild } from "../../src/library/trial.ts";
import { copyOfFixture } from "./copy.ts";
import { signWithTestPassphrase } from "./passphrase.ts";
import { textPdf } from "./text-pdf.ts";

const MERCADOS = fileURLToPath(new URL("./layout-library/bodies/mercados", import.meta.url));
const PLAZAS = fileURLToPath(new URL("./trial/plazas", import.meta.url));
// The first line under mercados' running header on its first page.
const FIRST_HEADING = "CAPÍTULO I. DISPOSICIONES GENERALES\n";
// The last line of words on mercados' second page, its line 12.
const LAST_LINE = " (b) El Alcalde podrá extender el horario en días de fiesta.\n";

/**
 * A copy of the fixture library with mercados in it, signed and without a
 * register. `lines` are added after its last provision, on page 2 from line
 * 13: a blank line, then each line a column further right as that page is.
 * `firstLines` are added on page 1 before its first heading, from line 2.
 * `definition` may change its definition first.
 */
export async function copyWithUnregisteredMercados(
  { lines = [], firstLines = [], definition }: { lines?: string[]; firstLines?: string[]; definition?: (definition: Record<string, unknown>) => void } = {},
): Promise<string> {
  const library = await copyOfFixture();
  const folder = join(library, "bodies", "mercados");
  await cp(MERCADOS, folder, { recursive: true });
  const baseText = join(folder, "texto.txt");
  const text = await readFile(baseText, "utf8");
  assert.equal(text.split(LAST_LINE).length, 2, "mercados' text holds its last line once");
  assert.equal(text.split(FIRST_HEADING).length, 2, "mercados' text holds its first heading once");
  const added = lines.length === 0 ? "" : `\n${lines.map((line) => ` ${line}`).join("\n")}\n`;
  const before = firstLines.map((line) => `${line}\n`).join("");
  await writeFile(baseText, text.replace(LAST_LINE, () => LAST_LINE + added).replace(FIRST_HEADING, () => before + FIRST_HEADING));
  if (definition) await changeDefinition(join(folder, "definition.json"), definition);
  await signWithTestPassphrase(library, baseText);
  return library;
}

/** Three pages of plazas, each with words. Artículo 2 names Artículo 3, and Artículo 3 names the fixture's huertos. */
export const PLAZAS_PAGES: string[][] = [
  ["Artículo 1. Alcance.", "Este Reglamento rige las plazas de Villa Inventada."],
  ["Artículo 2. Horario.", "Las plazas abren a las seis, salvo lo que dispone el Artículo 3."],
  ["Artículo 3. Fiestas.", "En días de fiesta las plazas cierran a la medianoche,", "como en los huertos según la Ley de Huertos Comunitarios."],
];

/**
 * A copy of the fixture library with plazas in it, its texto.pdf drawn from `pages` (or those bytes, for a PDF a test drew
 * itself), signed and without a register.
 * `definition` may change its definition first. `unsigned` leaves texto.pdf with no signature file, as an agent finds a
 * PDF it was handed: the lawyer signs it at the end, with the register (issue #192).
 */
export async function copyWithUnregisteredPlazas(
  pages: string[][] | Buffer = PLAZAS_PAGES,
  { definition, unsigned = false }: { definition?: (definition: Record<string, unknown>) => void; unsigned?: boolean } = {},
): Promise<string> {
  const library = await copyOfFixture();
  const folder = join(library, "bodies", "plazas");
  await cp(PLAZAS, folder, { recursive: true });
  if (definition) await changeDefinition(join(folder, "definition.json"), definition);
  const baseText = join(folder, "texto.pdf");
  await writeFile(baseText, Buffer.isBuffer(pages) ? pages : textPdf(pages));
  if (!unsigned) await signWithTestPassphrase(library, baseText);
  return library;
}

/**
 * A copy of the fixture library with plazas in it, its base text a text file
 * of the lines given (a line "\f" starts a new page), with no signature file
 * yet. `definition` may change its definition first.
 */
export async function copyWithPlazasText(lines: string[], definition?: (definition: Record<string, unknown>) => void): Promise<string> {
  const library = await copyOfFixture();
  const folder = join(library, "bodies", "plazas");
  await cp(PLAZAS, folder, { recursive: true });
  await changeDefinition(join(folder, "definition.json"), (parsed) => {
    (parsed.baseText as Record<string, unknown>).file = "texto.txt";
    definition?.(parsed);
  });
  await writeFile(join(folder, "texto.txt"), `${lines.join("\n")}\n`);
  return library;
}

/** The trial build of plazas in a copy made by copyWithPlazasText. */
export async function trialOfPlazasText(lines: string[], definition?: (definition: Record<string, unknown>) => void): Promise<TrialBuild> {
  return trialBuild(await copyWithPlazasText(lines, definition), "plazas");
}

/** Rewrites a definition file with the change given made to it. */
export async function changeDefinition(file: string, change: (definition: Record<string, unknown>) => void): Promise<void> {
  const parsed = JSON.parse(await readFile(file, "utf8"));
  change(parsed);
  await writeFile(file, JSON.stringify(parsed, null, 2));
}
