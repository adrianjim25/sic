// The main fixture, "huertos", with a second cite printed in its provisions'
// headings (issue #59), as #1's Testing Decisions say it has, on top of its
// front matter and compiler's notes (huertos-notes.ts). Its definition
// declares the cite as "L.P.R.A."; this adds the cites to its base text, in
// a copy signed with the test passphrase. The traps are the LPAU's: a cite
// broken across two lines, a cite followed on its line by a compiler's note,
// and a heading that prints a note and no cite (Artículo 5, from
// huertos-notes.ts).
//
// The cites are written out here by hand, and the tests expect them from here.

import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { copyOfFixtureWithNotes } from "./huertos-notes.ts";
import { signChangedBaseText } from "./passphrase.ts";

/** Each provision's second cite as its heading prints it, with single spaces; Artículo 5 prints none. */
export const HUERTOS_CITES: Record<string, { printed: string; title: string; section: string } | undefined> = {
  "1": { printed: "(99 L.P.R.A. § 101)", title: "99", section: "101" },
  "2": { printed: "(99 L.P.R.A. § 102)", title: "99", section: "102" },
  "3": { printed: "(99 L.P.R.A. § 103)", title: "99", section: "103" },
  "4": { printed: "(99 L.P.R.A. § 104)", title: "99", section: "104" },
  "4-A": { printed: "(99 L.P.R.A. § 104a)", title: "99", section: "104a" },
  "5": undefined,
  "6": { printed: "(99 L.P.R.A. § 106)", title: "99", section: "106" },
};

/** The compiler's note that follows Artículo 4's cite on its heading line. */
export const NOTE_AFTER_A_CITE = "[Nota: Véase también el Reglamento de Riego.]";

/** The fixture's base text, with its front matter and notes, and the cites added to the headings. */
export function withCites(text: string): string {
  const headings: [string, string][] = [
    // On the heading's line.
    ["Artículo 1.- Título breve.\n", "Artículo 1.- Título breve. (99 L.P.R.A. § 101)\n"],
    // Broken after "§", as Sección 2.1 of the LPAU breaks.
    ["Artículo 2.- Propósito.\n", "Artículo 2.- Propósito. (99 L.P.R.A. §\n102)\n"],
    // Broken after "(99", as Sección 2.7 breaks.
    ["Artículo 3.- Definiciones.\n", "Artículo 3.- Definiciones. (99\nL.P.R.A. § 103)\n"],
    // Followed on its line by a compiler's note, as Secciones 3.19 and 3.22.
    ["Artículo 4.- Creación de la Junta.\n", "Artículo 4.- Creación de la Junta. (99 L.P.R.A. § 104) [Nota: Véase también el Reglamento de Riego.]\n"],
    ["Artículo 4-A.- Quórum.\n", "Artículo 4-A.- Quórum. (99  L.P.R.A.  §  104a)\n"],
    ["Artículo 6.- Revocación.\n", "Artículo 6.- Revocación. (99 L.P.R.A. § 106)\n"],
  ];
  return headings.reduce((changed, [from, to]) => {
    assert.equal(changed.split(from).length, 2, `the fixture's text holds "${from.trim()}" once`);
    return changed.replace(from, () => to);
  }, text);
}

/** A copy of the fixture library whose huertos base text has the front matter, the notes and the cites, perhaps changed further, signed with the test passphrase. */
export async function copyOfFixtureWithCites(change: (text: string) => string = (text) => text): Promise<string> {
  return copyOfFixtureWithNotes((text) => change(withCites(text)));
}

/**
 * The cites of Artículo 3 and Artículo 4-A as a lawyer may write them (issue
 * #61), in each written style the definition declares: the compilation's,
 * the Rules' and the Judiciary's rules of citation, without periods.
 */
export const WRITTEN_CITES: [string, string][] = [
  ["99 L.P.R.A. § 103", "huertos 3"],
  ["99 L.P.R.A. sec. 103", "huertos 3"],
  ["99 LPRA sec. 103", "huertos 3"],
  ["99 L.P.R.A. § 104a", "huertos 4-A"],
  ["99 L.P.R.A. sec. 104a", "huertos 4-A"],
  ["99 LPRA sec. 104a", "huertos 4-A"],
];

/** The same cites with their spacing changed, which is forgiven anywhere but inside a number. */
export const RESPACED_CITES: [string, string][] = [
  ["  99   L.P.R.A.   §   103  ", "huertos 3"],
  ["99 L.P.R.A. §103", "huertos 3"],
  ["99L.P.R.A.§103", "huertos 3"],
  ["99 L. P. R. A. § 103", "huertos 3"],
  ["99 L.P.R.A. sec.104a", "huertos 4-A"],
  ["99\tLPRA\tsec. 104a", "huertos 4-A"],
];

/**
 * Cites in a declared style with a number no provision carries: Artículo 5
 * prints none, nothing is in title 98, and a number must match exactly.
 */
export const CITES_NOT_HELD = [
  "99 L.P.R.A. § 105",
  "98 L.P.R.A. § 103",
  "99 LPRA sec. 1030",
  "99 L.P.R.A. sec. 10",
  "99 L.P.R.A. § 0103",
  "99 L.P.R.A. § 104A",
  // A number that runs on past a held section is another number.
  "99 LPRA sec. 103A",
  "99 L.P.R.A. § 103.1",
  "99 L.P.R.A. sec. 103-1",
];

/** Words that are no cite in a declared style, though each is near one. Each reaches nothing. */
export const UNDECLARED_STYLES = [
  "(99 L.P.R.A. § 103)",
  "99 LPRA § 103",
  "99 l.p.r.a. § 103",
  "99 L.P.R.A. §§ 103",
  "99 L.P.R.A. § 103 et seq.",
  "9 9 L.P.R.A. § 103",
  "99 L.P.R.A. § 10 3",
];

/** Norma 1 of riego, the second fixture, as its text prints it. */
const RIEGO_NORMA_1 = "Estas normas rigen el riego de las parcelas comunitarias.\n";

/** Norma 1 as a copy prints it, naming Artículo 3 of huertos by its cite in the Rules' style. */
export const NAMED_BY_CITE = "Estas normas rigen el riego de las parcelas comunitarias, según el 99 L.P.R.A. sec. 103.\n";

/** Norma 1 naming, in the Rules' style, numbers that run on past Artículo 3's section 103: none is its cite. */
export const NUMBERS_RUNNING_ON = ["99 L.P.R.A. sec. 103A", "99 L.P.R.A. sec. 103.1", "99 L.P.R.A. sec. 103-1"];

/** Norma 1 naming, in the Rules' style, numbers whose title runs on before Artículo 3's title 99: none is its cite. */
export const TITLES_RUNNING_ON = ["1.99 L.P.R.A. sec. 103", "1-99 L.P.R.A. sec. 103", "A-99 L.P.R.A. sec. 103"];

/** Artículo 3's cite as Norma 1 may name it in each written style declared, with spacing as the definition permits. */
export const NAMED_IN_EACH_STYLE = [
  "99 L.P.R.A. § 103",
  "99 L.P.R.A. sec. 103",
  "99 LPRA sec. 103",
  "99 L. P. R. A. §103",
  "99 LPRA sec.103",
  // Spaces before a period, and inside LPRA and sec., which the cite matcher forgives too.
  "99 L . P.R.A. sec. 103",
  "99 L.P.R.A. s e c . 103",
  "99 L P R A sec. 103",
];

/** Norma 1's words, naming `cite` and ending with `after`. */
export function norma1Naming(cite: string, after = "."): string {
  return `Estas normas rigen el riego de las parcelas comunitarias, según el ${cite}${after}\n`;
}

/**
 * A copy of the fixture library with huertos' cites, whose riego base text
 * prints `norma1` in place of Norma 1's words, signed with the test passphrase.
 * `changeDefinition` changes riego's definition in the copy; a definition is
 * not signed.
 */
export async function copyOfFixtureWithCiteReference(
  norma1: string = NAMED_BY_CITE,
  changeDefinition: (definition: string) => string = (definition) => definition,
): Promise<string> {
  const library = await copyOfFixtureWithCites();
  const definition = join(library, "bodies", "riego", "definition.json");
  await writeFile(definition, changeDefinition(await readFile(definition, "utf8")));
  const baseText = join(library, "bodies", "riego", "texto.txt");
  const text = await readFile(baseText, "utf8");
  assert.equal(text.split(RIEGO_NORMA_1).length, 2, "riego's text holds Norma 1's words once");
  await writeFile(baseText, text.replace(RIEGO_NORMA_1, () => norma1));
  await signChangedBaseText(library, "riego", baseText);
  return library;
}
