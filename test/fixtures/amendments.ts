// The fixture amendment: Ley 3-2026 of Villa Inventada, which replaces the
// wording of Artículo 6 and adds an Artículo 5-A. Its record and a stand-in
// for its scan are in test/fixtures/amendments/. Tests copy them into a copy of
// the fixture library, enter the law in the register, and approve the record
// with the test passphrase through the passphrase command, as the lawyer
// would with theirs.

import assert from "node:assert/strict";
import { copyFile, mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { runPassphraseCommand } from "../commands/passphrase-command.ts";
import { TEST_PASSPHRASE, signRegisterWithTestPassphrase } from "./passphrase.ts";

const FIXTURE_AMENDMENTS = fileURLToPath(new URL("./amendments", import.meta.url));

export const LAW_3_LINK = "https://leyes.villa-inventada.example/ley-3-2026";
export const LAW_3_PDF = "https://sutra.villa-inventada.example/leyes/ley-3-2026.pdf";

/** The wording Ley 3-2026 gives Artículo 6, as its record holds it. */
export const LAW_3_WORDING =
  "La Junta podrá revocar un permiso por voto de la mayoría de sus miembros cuando el huerto quede abandonado por más de tres meses.";

/** Artículo 6's words in the 2025 compilation. */
export const COMPILATION_WORDING = "La Junta podrá revocar un permiso por voto unánime de sus miembros cuando el huerto quede abandonado por más de seis meses.";

export const amendmentsFolder = (library: string, shortName = "huertos") => join(library, "amendments", shortName);
export const recordOf = (library: string, name = "ley-3-2026") => join(amendmentsFolder(library), `${name}.json`);
export const approvalOf = (record: string) => `${record}.approval.json`;

/** Enters a law in huertos's register, as not in the base text, and signs the register again. */
export async function enterLaw(
  library: string,
  law: string,
  touches: object[],
  link = `https://leyes.villa-inventada.example/${law.toLowerCase().replace(/\s+/g, "-")}`,
): Promise<void> {
  const file = join(library, "registers", "huertos.json");
  const register = JSON.parse(await readFile(file, "utf8"));
  register.laws.push({ law, link, includedInBaseText: { es: false }, touches });
  await writeFile(file, JSON.stringify(register, null, 2));
  await signRegisterWithTestPassphrase(library, "huertos");
}

/** Enters Ley 3-2026 in huertos's register: it replaces Artículo 6 and adds Artículo 5-A. */
export async function enterLaw3Of2026(library: string): Promise<void> {
  await enterLaw(
    library,
    "Ley 3-2026",
    [
      { operation: "replace", identity: "huertos 6 from compilacion-2025", addressAtTheTime: "huertos 6" },
      { operation: "add", identity: "huertos 5-A from ley-3-2026", addressAtTheTime: "huertos 5-A", after: "huertos 5 from compilacion-2025" },
    ],
    LAW_3_LINK,
  );
}

/** Puts Ley 3-2026's record, a draft, and its scan into the library's amendments folder; returns the record's path. */
export async function addLaw3Record(library: string): Promise<string> {
  await mkdir(amendmentsFolder(library), { recursive: true });
  await copyFile(join(FIXTURE_AMENDMENTS, "ley-3-2026.pdf"), join(amendmentsFolder(library), "ley-3-2026.pdf"));
  await copyFile(join(FIXTURE_AMENDMENTS, "ley-3-2026.json"), recordOf(library));
  return recordOf(library);
}

/** Approves an amendment record with a passphrase, through the passphrase command. */
export async function approve(library: string, record: string, passphrase = TEST_PASSPHRASE): Promise<void> {
  const result = await runPassphraseCommand(["approve", record, library], [passphrase]);
  assert.equal(result.code, 0, `the test could not approve ${record}:\n${result.output}`);
}

/** A copy of the fixture library with Ley 3-2026 entered in the register, and its record approved. */
export async function approveLaw3(library: string): Promise<string> {
  await enterLaw3Of2026(library);
  const record = await addLaw3Record(library);
  await approve(library, record);
  return record;
}
