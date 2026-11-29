// The invented layout-kept body of law "mercados" (layout-library/), copied
// into a copy of the fixture library with lines added at the end of its
// second page, and signed there with the test passphrase.

import assert from "node:assert/strict";
import { cp, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { copyOfFixture } from "./copy.ts";
import { signChangedBaseText } from "./passphrase.ts";

const MERCADOS = fileURLToPath(new URL("./layout-library/bodies/mercados", import.meta.url));
// The last line of words on mercados' second page.
const LAST_LINE = " (b) El Alcalde podrá extender el horario en días de fiesta.\n";

/**
 * A copy of the fixture library with mercados in it, `lines` added after its
 * last provision, each printed a column further right as that page is. With
 * `into`, mercados is added to that copy of the fixture library instead.
 */
export async function copyOfFixtureWithMercados(lines: string[] = [], { into }: { into?: string } = {}): Promise<string> {
  const library = into ?? (await copyOfFixture());
  const folder = join(library, "bodies", "mercados");
  await cp(MERCADOS, folder, { recursive: true });
  const baseText = join(folder, "texto.txt");
  const text = await readFile(baseText, "utf8");
  assert.equal(text.split(LAST_LINE).length, 2, "mercados' text holds its last line once");
  const added = lines.length === 0 ? "" : `\n${lines.map((line) => ` ${line}`).join("\n")}\n`;
  await writeFile(baseText, text.replace(LAST_LINE, () => LAST_LINE + added));
  await signChangedBaseText(library, "mercados", baseText);
  return library;
}

/**
 * Sección 1.4 with a cite-looking string inside a title that runs on, then
 * the real cite broken across the title's last line and a line at a
 * paragraph's indent.
 */
export const SOBRE = [
  "Sección 1.4.- Sobre (99 L.P.R.A. § 101)",
  "                         y su alcance (99 L.P.R.A. §",
  "    104)",
  "    Texto.",
];
