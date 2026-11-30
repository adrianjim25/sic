// The main fixture, "huertos", with front matter before its first provision
// and compiler's notes marked in its text (issue #57), as #1's Testing
// Decisions say it has. Its definition declares both; this adds them to its
// base text, in a copy, and signs that copy with the test passphrase as the
// lawyer would after replacing a base text. Every provision's title and words
// stay those of huertos-expected.ts: none of the added words is a provision's.
//
// The words added are written out here by hand, and the tests expect them
// from here.

import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { copyOfFixture } from "./copy.ts";
import { signChangedBaseText, signDefinitionWithTestPassphrase } from "./passphrase.ts";

/** The front matter's paragraphs, on a page of their own before the first provision. */
export const FRONT_MATTER = [
  "EXPOSICIÓN DE MOTIVOS",
  "Los vecinos de Villa Inventada cultivan desde hace años terrenos públicos que nadie usa. Esta Ley les da un marco para hacerlo.",
];

/** A compiler's note that opens on Artículo 5's heading line, after its title, and closes on the next line. */
export const NOTE_ON_A_HEADING = "[Nota: Este Artículo fue enmendado por la Ley 9-2024.]";

/** A compiler's note standing on a line of its own, between Artículo 2's two paragraphs. */
export const NOTE_ON_ITS_OWN = "[Nota: El segundo párrafo fue añadido por la Ley 7-2023.]";

/** The publisher the fixture's definition names, whose words the notes are. */
export const HUERTOS_PUBLISHER = "Junta de Huertos Comunitarios de Villa Inventada";

/** The fixture's base text with the front matter and the two notes added, as the text file prints them. */
export function withNotes(text: string): string {
  return replaceOnce(
    replaceOnce(
      `EXPOSICIÓN DE MOTIVOS\n\nLos vecinos de Villa Inventada cultivan desde hace años terrenos\npúblicos que nadie usa. Esta Ley les da un marco para hacerlo.\n\f${text}`,
      "Artículo 5.- Solicitud de permiso.\n",
      "Artículo 5.- Solicitud de permiso. [Nota: Este Artículo fue\nenmendado por la Ley 9-2024.]\n",
    ),
    "terrenos públicos en desuso.\n\n",
    "terrenos públicos en desuso.\n\n[Nota: El segundo párrafo fue añadido por la Ley 7-2023.]\n\n",
  );
}

/**
 * A copy of the fixture library whose huertos base text has the front matter
 * and the notes, perhaps changed further, signed with the test passphrase.
 * With `marksWhenSigned` false, the register is signed while the definition
 * declares no marked notes, which are then declared again: so a text whose
 * notes cannot be split, which no register could be signed over, reaches the
 * build.
 */
export async function copyOfFixtureWithNotes(
  change: (text: string) => string = (text) => text,
  { marksWhenSigned = true }: { marksWhenSigned?: boolean } = {},
): Promise<string> {
  const library = await copyOfFixture();
  const folder = join(library, "bodies", "huertos");
  const baseText = join(folder, "texto.txt");
  await writeFile(baseText, change(withNotes(await readFile(baseText, "utf8"))));
  const definition = await readFile(join(folder, "definition.json"), "utf8");
  if (!marksWhenSigned) await writeFile(join(folder, "definition.json"), withoutMarks(definition));
  await signChangedBaseText(library, "huertos", baseText);
  await writeFile(join(folder, "definition.json"), definition);
  if (!marksWhenSigned) await signDefinitionWithTestPassphrase(library, "huertos");
  return library;
}

/** The fixture's definition with its declaration of marked compiler's notes taken out. */
function withoutMarks(definition: string): string {
  const without = definition.replace(/^\s*"markedCompilersNotes":.*\n/mu, "");
  assert.notEqual(without, definition, "the fixture's definition declares marked compiler's notes");
  return without;
}

function replaceOnce(text: string, from: string, to: string): string {
  assert.equal(text.split(from).length, 2, `the fixture's text holds "${from.trim()}" once`);
  return text.replace(from, () => to);
}
