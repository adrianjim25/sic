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

import { copyOfFixture } from "./copy.ts";
import { signWithTestPassphrase } from "./passphrase.ts";
import { textPdf } from "./text-pdf.ts";

const MERCADOS = fileURLToPath(new URL("./layout-library/bodies/mercados", import.meta.url));
const PLAZAS = fileURLToPath(new URL("./trial/plazas", import.meta.url));
// The last line of words on mercados' second page, its line 12.
const LAST_LINE = " (b) El Alcalde podrá extender el horario en días de fiesta.\n";

/**
 * A copy of the fixture library with mercados in it, signed and without a
 * register. `lines` are added after its last provision, on page 2 from line
 * 13: a blank line, then each line a column further right as that page is.
 * `definition` may change its definition first.
 */
export async function copyWithUnregisteredMercados(
  { lines = [], definition }: { lines?: string[]; definition?: (definition: Record<string, unknown>) => void } = {},
): Promise<string> {
  const library = await copyOfFixture();
  const folder = join(library, "bodies", "mercados");
  await cp(MERCADOS, folder, { recursive: true });
  const baseText = join(folder, "texto.txt");
  const text = await readFile(baseText, "utf8");
  assert.equal(text.split(LAST_LINE).length, 2, "mercados' text holds its last line once");
  const added = lines.length === 0 ? "" : `\n${lines.map((line) => ` ${line}`).join("\n")}\n`;
  await writeFile(baseText, text.replace(LAST_LINE, () => LAST_LINE + added));
  if (definition) {
    const file = join(folder, "definition.json");
    const parsed = JSON.parse(await readFile(file, "utf8"));
    definition(parsed);
    await writeFile(file, JSON.stringify(parsed, null, 2));
  }
  await signWithTestPassphrase(library, baseText);
  return library;
}

/** Three pages of plazas, each with words. Artículo 2 names Artículo 3, and Artículo 3 names the fixture's huertos. */
export const PLAZAS_PAGES: string[][] = [
  ["Artículo 1. Alcance.", "Este Reglamento rige las plazas de Villa Inventada."],
  ["Artículo 2. Horario.", "Las plazas abren a las seis, salvo lo que dispone el Artículo 3."],
  ["Artículo 3. Fiestas.", "En días de fiesta las plazas cierran a la medianoche,", "como en los huertos según la Ley de Huertos Comunitarios."],
];

/** A copy of the fixture library with plazas in it, its texto.pdf drawn from `pages`, signed and without a register. */
export async function copyWithUnregisteredPlazas(pages: string[][] = PLAZAS_PAGES): Promise<string> {
  const library = await copyOfFixture();
  const folder = join(library, "bodies", "plazas");
  await cp(PLAZAS, folder, { recursive: true });
  const baseText = join(folder, "texto.pdf");
  await writeFile(baseText, textPdf(pages));
  await signWithTestPassphrase(library, baseText);
  return library;
}
