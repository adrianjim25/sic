// The fixture renumbering: Ley 7-2026 of Villa Inventada, modelled on Ley
// 132-2025's shift of the Rules' 57.5 to 57.8. It adds a new Norma 3 to the
// Reglamento de Riego, after Norma 2.12, and moves the former Normas 3 to 5
// to 4 to 6. Tests enter it in riego's register, write its record and a
// stand-in for its scan into a copy of the fixture library, and approve the
// record with the test passphrase, as the lawyer would with theirs.

import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { rm } from "node:fs/promises";

import { approve } from "./amendments.ts";
import { signRegisterWithTestPassphrase, signWithTestPassphrase } from "./passphrase.ts";

export const LAW_7 = "Ley 7-2026";
export const LAW_7_LINK = "https://leyes.villa-inventada.example/ley-7-2026";
export const LAW_7_PDF = "https://sutra.villa-inventada.example/leyes/ley-7-2026.pdf";

/** The new Norma 3's title and words, as Ley 7-2026 enacts them. */
export const NEW_NORMA_3_TITLE = "Riego nocturno.";
export const NEW_NORMA_3_WORDING = "Ninguna parcela podrá regarse entre la medianoche y las cinco.";

/** Ley 7-2026's renumbering map, as the register and the record both hold it. */
export const LAW_7_MAP = [
  { identity: "riego 3 from reglamento-2025", addressAtTheTime: "riego 3", becomes: "riego 4" },
  { identity: "riego 4 from reglamento-2025", addressAtTheTime: "riego 4", becomes: "riego 5" },
  { identity: "riego 5 from reglamento-2025", addressAtTheTime: "riego 5", becomes: "riego 6" },
];

export const NEW_NORMA_3 = "riego 3 from ley-7-2026";

const riegoAmendments = (library: string) => join(library, "amendments", "riego");
export const law7RecordOf = (library: string) => join(riegoAmendments(library), "ley-7-2026.json");

/** Ley 7-2026's touches as the register enters them: the addition, then the renumbering. */
export function law7Touches(map = LAW_7_MAP): object[] {
  return [
    { operation: "add", identity: NEW_NORMA_3, addressAtTheTime: "riego 3", after: "riego 2.12 from reglamento-2025" },
    ...map.map((entry) => ({ operation: "renumber", ...entry })),
  ];
}

/** Enters a law in riego's register and signs the register again. */
export async function enterRiegoLaw(library: string, law: string, touches: object[], { includedInBaseText = false, link = LAW_7_LINK } = {}): Promise<void> {
  const file = join(library, "registers", "riego.json");
  const register = JSON.parse(await readFile(file, "utf8"));
  register.laws.push({ law, link, includedInBaseText: { es: includedInBaseText }, touches });
  await writeFile(file, JSON.stringify(register, null, 2));
  await signRegisterWithTestPassphrase(library, "riego");
}

/** Ley 7-2026's record, a draft: the new Norma 3's wording, and the renumbering as one operation. */
export function law7Record(scanSha256: string, map = LAW_7_MAP) {
  return {
    bodyOfLaw: "riego",
    law: LAW_7,
    lawApprovedOn: "2026-03-02",
    effectiveDate: "Esta Ley comenzará a regir inmediatamente después de su aprobación.",
    pdf: LAW_7_PDF,
    scan: { file: "ley-7-2026.pdf", sha256: scanSha256 },
    operations: [
      {
        operation: "add",
        identity: NEW_NORMA_3,
        after: "riego 2.12 from reglamento-2025",
        language: "es",
        transcribedBy: "typed",
        title: NEW_NORMA_3_TITLE,
        wording: [{ depth: 0, words: NEW_NORMA_3_WORDING }],
      },
      { operation: "renumber", language: "es", transcribedBy: "typed", map },
    ],
  };
}

/** Writes Ley 7-2026's record and a stand-in for its scan; returns the record's path. */
export async function addLaw7Record(library: string, map = LAW_7_MAP): Promise<string> {
  await mkdir(riegoAmendments(library), { recursive: true });
  // A stand-in for the law's scan: the fixture amendment's one-page PDF, which the review page can render.
  const scan = await readFile(fileURLToPath(new URL("./amendments/ley-3-2026.pdf", import.meta.url)));
  await writeFile(join(riegoAmendments(library), "ley-7-2026.pdf"), scan);
  const record = law7RecordOf(library);
  await writeFile(record, JSON.stringify(law7Record(createHash("sha256").update(scan).digest("hex"), map), null, 2));
  return record;
}

/** A copy of the fixture library with Ley 7-2026 entered in riego's register, and its record approved. */
export async function approveLaw7(library: string): Promise<string> {
  await enterRiegoLaw(library, LAW_7, law7Touches());
  const record = await addLaw7Record(library);
  await approve(library, record);
  return record;
}

/** riego's base text as a newer revision prints it, with Ley 7-2026 worked in. */
export function riegoTextWithLaw7(text: string): string {
  return text
    .replace("Norma 5. Prueba.", "Norma 6. Prueba.")
    .replace("Norma 4. Sanciones.", "Norma 5. Sanciones.")
    .replace("Norma 3. Excepciones.", `Norma 3. ${NEW_NORMA_3_TITLE}\n${NEW_NORMA_3_WORDING}\n\nNorma 4. Excepciones.`);
}

/**
 * Replaces riego's base text with a revision that already contains Ley
 * 7-2026, as the lawyer would: signs it, enters the law in the register as in
 * the base text, takes the law's record and approval away, and signs the
 * register again, which keeps its identity history. `edit` changes the new
 * text further before it is signed.
 */
export async function replaceRiegoWithRevisionContainingLaw7(library: string, edit = (text: string) => text): Promise<void> {
  const file = join(library, "bodies", "riego", "texto.txt");
  await writeFile(file, edit(riegoTextWithLaw7(await readFile(file, "utf8"))));
  await signWithTestPassphrase(library, file);
  const registerFile = join(library, "registers", "riego.json");
  const register = JSON.parse(await readFile(registerFile, "utf8"));
  register.laws = register.laws.map((law: { law: string; includedInBaseText: object }) => (law.law === LAW_7 ? { ...law, includedInBaseText: { es: true } } : law));
  await writeFile(registerFile, JSON.stringify(register, null, 2));
  await rm(law7RecordOf(library), { force: true });
  await rm(`${law7RecordOf(library)}.approval.json`, { force: true });
  await signRegisterWithTestPassphrase(library, "riego");
}

/**
 * Replaces riego's base text with a revision that already contains Ley
 * 8-2026, which moves Norma 2.5 out of the rule group 2 to a Norma 7 at the
 * end, and signs it and the register, as the lawyer would.
 */
export async function replaceRiegoWithRevisionMoving25(library: string): Promise<void> {
  const file = join(library, "bodies", "riego", "texto.txt");
  const text = await readFile(file, "utf8");
  const moved = "Norma 2.5. Quinto turno.\nEl quinto turno comienza a las nueve.\n\n";
  if (!text.includes(moved)) throw new Error("the fixture no longer prints Norma 2.5 as this helper expects");
  await writeFile(file, `${text.replace(moved, "")}\nNorma 7. Quinto turno.\nEl quinto turno comienza a las nueve.\n`);
  await signWithTestPassphrase(library, file);
  const registerFile = join(library, "registers", "riego.json");
  const register = JSON.parse(await readFile(registerFile, "utf8"));
  register.laws.push({
    law: "Ley 8-2026",
    link: "https://leyes.villa-inventada.example/ley-8-2026",
    includedInBaseText: { es: true },
    touches: [{ operation: "renumber", identity: "riego 2.5 from reglamento-2025", addressAtTheTime: "riego 2.5", becomes: "riego 7" }],
  });
  await writeFile(registerFile, JSON.stringify(register, null, 2));
  await signRegisterWithTestPassphrase(library, "riego");
}
