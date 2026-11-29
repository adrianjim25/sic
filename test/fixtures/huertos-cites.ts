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

import { copyOfFixtureWithNotes } from "./huertos-notes.ts";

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
