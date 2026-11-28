// The second fixture, shaped like the Rules, with what issue #19's tests need
// from a rule group: Norma 2 gets words of its own before its first member,
// and a new Norma 6 refers to the group as a whole and to an inciso of it, as
// Regla 10.2 refers to Regla 36. The changed base text is signed again with
// the test passphrase, as the lawyer would sign it.

import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { copyOfFixture } from "./copy.ts";
import { signChangedBaseText } from "./passphrase.ts";

/** Norma 2's own words, before Norma 2.1. */
export const GROUP_OWN_WORDS = "Los turnos se asignan por orden de llegada.";

/** Norma 6, which names the rule group 2 as a whole, and an inciso of it. */
export const NORMA_6 = [
  "Norma 6. Turnos especiales.",
  "(a) Las parcelas escolares siguen la Norma 2 en días de clase.",
  "(b) La hora del inciso (c) de la Norma 2 se cuenta en la parcela.",
].join("\n\n");

/** A copy of the fixture library with the rule-group text above, signed. */
export async function copyOfFixtureWithRuleGroupReferences(): Promise<string> {
  const library = await copyOfFixture();
  const file = join(library, "bodies", "riego", "texto.txt");
  const text = await readFile(file, "utf8");
  const changed = `${text.replace("Norma 2. Turnos de riego.\n", `Norma 2. Turnos de riego.\n${GROUP_OWN_WORDS}\n`).trimEnd()}\n\n${NORMA_6}\n`;
  await writeFile(file, changed);
  await signChangedBaseText(library, "riego", file);
  return library;
}
