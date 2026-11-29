// The two fixtures, with what issue #60's tests need from cross-references
// between bodies of law: a new Artículo 7 of huertos names a provision of
// riego by that body's name, an inciso of one of its provisions, one of its
// rule groups, riego as a whole, and a body of law the Library does not hold.
// One of the references breaks across a line, as the LPAU's "la Regla" /
// "44 de Procedimiento Civil" does. huertos's definition gains the patterns
// that find them, each read with the numbering of the body it names. The
// changed base text is signed again with the test passphrase, as the lawyer
// would sign it.

import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { copyOfFixture } from "./copy.ts";
import { changeDefinition, listIn, objectIn, type JsonObject } from "./definition-file.ts";
import { signChangedBaseText } from "./passphrase.ts";

/** Artículo 7 of huertos, added after Artículo 6. "Reglamento de" / "Riego" breaks across a line. */
export const ARTICULO_7 = [
  "Artículo 7.- Riego de los huertos.",
  "Los turnos de los huertos siguen la Norma 2 del Reglamento de Riego.",
  "",
  "La multa del inciso (b) de la Norma 3 del Reglamento de Riego se",
  "reduce en los huertos escolares.",
  "",
  "El último turno es el de la Norma 2.12 del Reglamento de",
  "Riego.",
  "",
  "Este artículo se lee con el Reglamento de Riego y con la Norma 4 del",
  "Reglamento de Pesca.",
].join("\n");

/** The patterns huertos's definition gains: each names the body of law its numbers belong to. */
const PATTERNS: JsonObject[] = [
  {
    name: "An inciso of a norma of another body of law",
    reads: "provisions",
    pattern: String.raw`\bincisos?\s+(?<incisos>\([a-z]\))\s+de\s+la\s+Norma\s+(?<numbers>\d+(?:\.\d+)?)\s+del\s+(?<body>Reglamento\s+de\s+\p{Lu}\p{L}+)`,
    examples: [{ phrase: "inciso (b) de la Norma 3 del Reglamento de Riego", names: ["3(b)"], body: "Reglamento de Riego" }],
  },
  {
    name: "A norma of another body of law",
    reads: "provisions",
    pattern: String.raw`\bNormas?\s+(?<numbers>\d+(?:\.\d+)?)\s+del\s+(?<body>Reglamento\s+de\s+\p{Lu}\p{L}+)`,
    examples: [
      { phrase: "Norma 2.12 del Reglamento de Riego", names: ["2.12"], body: "Reglamento de Riego" },
      { phrase: "Norma 4 del Reglamento de Pesca", names: ["4"], body: "Reglamento de Pesca" },
    ],
  },
  {
    name: "The Reglamento de Riego as a whole",
    reads: "body of law",
    pattern: String.raw`\b(?<body>Reglamento\s+de\s+Riego)\b`,
    examples: [{ phrase: "Reglamento de Riego", names: [], body: "Reglamento de Riego" }],
  },
];

/** A copy of the fixture library with Artículo 7 and the patterns above, signed. */
export async function copyOfFixtureWithReferencesAcrossBodies(): Promise<string> {
  const library = await copyOfFixture();
  await changeDefinition(library, "huertos", (definition) => listIn(objectIn(definition.crossReferences, "crossReferences").patterns, "patterns").push(...PATTERNS));
  const file = join(library, "bodies", "huertos", "texto.txt");
  await writeFile(file, `${(await readFile(file, "utf8")).trimEnd()}\n\n${ARTICULO_7}\n`);
  await signChangedBaseText(library, "huertos", file);
  return library;
}
