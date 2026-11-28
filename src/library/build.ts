// The Library build: takes each body of law's definition and base text and
// produces the Library. It is deterministic: the same inputs give the same
// Library, byte for byte, once serialized. The tool runs it at every start and
// serves only its result (ADR 0004).
//
// Splitting is by fixed rules taken from each body of law's definition, and
// no model takes part in it (ADR 0002).

import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

import type { Address, ProvisionIdentity } from "./address.ts";
import { formatAddress } from "./address.ts";
import type { BodyOfLawDefinition, HeadingForm } from "./definition.ts";

export interface Library {
  bodiesOfLaw: BuiltBodyOfLaw[];
}

export interface BuiltBodyOfLaw {
  shortName: string;
  title: string;
  /** The word that heads a provision, as printed, so the Reader can head a card without knowing it. */
  provisionWord: string;
  provisions: Provision[];
}

export interface StructureUnit {
  /** The level's name, as its definition gives it. */
  level: string;
  /** The unit's number as printed: "IV". */
  number: string;
  /** The unit's name as printed. */
  name: string;
}

export interface Provision {
  address: Address;
  identity: ProvisionIdentity;
  /** The title as printed after the heading's separator. */
  title: string;
  /** Where the provision sits, outermost level first. */
  structure: StructureUnit[];
  /** The provision's words, one string per paragraph. Line breaks and runs of spaces are not significant. */
  text: string[];
}

/** The folder inside a library folder that holds one folder per body of law. */
export const BODIES_FOLDER = "bodies";

/**
 * Builds the Library from <libraryDir>/bodies/<shortName>/definition.ts and the
 * base text each definition names. A missing bodies folder is an empty Library.
 */
export async function buildLibrary(libraryDir: string): Promise<Library> {
  const bodiesDir = join(libraryDir, BODIES_FOLDER);
  let folders: string[];
  try {
    const entries = await readdir(bodiesDir, { withFileTypes: true });
    folders = entries.filter((e) => e.isDirectory()).map((e) => e.name);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return { bodiesOfLaw: [] };
    throw error;
  }
  // A fixed order that does not depend on the file system.
  folders.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));

  const bodiesOfLaw: BuiltBodyOfLaw[] = [];
  for (const folder of folders) {
    const dir = join(bodiesDir, folder);
    const definition = await loadDefinition(dir);
    if (definition.shortName !== folder) {
      throw new BuildError(
        `The definition in ${BODIES_FOLDER}/${folder} names the body of law "${definition.shortName}"; its folder must have the same name.`,
      );
    }
    const text = await readFile(join(dir, definition.baseText.file), "utf8");
    bodiesOfLaw.push(buildBodyOfLaw(definition, text));
  }
  return { bodiesOfLaw };
}

/** The Library as its record file holds it. Same Library, same bytes. */
export function serializeLibrary(library: Library): string {
  return JSON.stringify(library, null, 2) + "\n";
}

export class BuildError extends Error {
  override name = "BuildError";
}

async function loadDefinition(dir: string): Promise<BodyOfLawDefinition> {
  const module = await import(pathToFileURL(join(dir, "definition.ts")).href);
  return module.default as BodyOfLawDefinition;
}

/** Splits one body of law's base text into provisions, using its definition only. */
export function buildBodyOfLaw(definition: BodyOfLawDefinition, rawText: string): BuiltBodyOfLaw {
  if (definition.ruleGroups) {
    throw new BuildError(`${definition.shortName}: rule groups are not built yet.`);
  }

  const provisionHeading = headingPattern(definition.provision);
  const levelHeadings = definition.structure.map(headingPattern);

  // The same words in different Unicode forms, or with Windows line ends, are the same text.
  const lines = rawText.normalize("NFC").replace(/\r\n?/g, "\n").split("\n");

  const provisions: Provision[] = [];
  const seen = new Set<string>();
  const path: (StructureUnit | undefined)[] = [];
  // The provision being read: its finished paragraphs, and the lines of the one still open.
  let current: { provision: Provision; paragraphs: string[]; open: string[] } | undefined;

  const where = (lineIndex: number) =>
    `${definition.shortName}, ${definition.baseText.file} line ${lineIndex + 1}`;

  const closeParagraph = () => {
    if (!current || current.open.length === 0) return;
    // Line breaks and runs of spaces left by justified text are not significant.
    current.paragraphs.push(current.open.join(" ").replace(/\s+/g, " ").trim());
    current.open = [];
  };

  const finish = () => {
    if (!current) return;
    closeParagraph();
    current.provision.text = current.paragraphs;
    provisions.push(current.provision);
    current = undefined;
  };

  for (const [i, rawLine] of lines.entries()) {
    const line = rawLine.trim();

    const levelIndex = levelHeadings.findIndex((pattern) => readHeading(pattern, line) !== undefined);
    const levelHeading = levelIndex === -1 ? undefined : readHeading(levelHeadings[levelIndex], line);
    if (levelHeading) {
      finish();
      for (let outer = 0; outer < levelIndex; outer++) {
        if (!path[outer]) {
          throw new BuildError(
            `${where(i)}: a ${definition.structure[levelIndex].name} heading comes before any ${definition.structure[outer].name}.`,
          );
        }
      }
      path.length = levelIndex;
      path[levelIndex] = {
        level: definition.structure[levelIndex].name,
        number: levelHeading.number,
        name: levelHeading.name,
      };
      continue;
    }

    const heading = readHeading(provisionHeading, line);
    if (heading) {
      finish();
      const number = heading.number;
      const address: Address = { bodyOfLaw: definition.shortName, number };
      const key = formatAddress(address);
      if (seen.has(key)) throw new BuildError(`${where(i)}: a second provision has the address ${key}.`);
      seen.add(key);
      current = {
        provision: {
          address,
          // Until the signed amendment register holds the list of identities
          // (ADR 0003), every provision entered the Library with its base text.
          identity: {
            bodyOfLaw: definition.shortName,
            numberOnEntry: number,
            source: definition.baseText.source,
          },
          title: heading.name,
          structure: path.filter((unit): unit is StructureUnit => unit !== undefined).map((u) => ({ ...u })),
          text: [],
        },
        paragraphs: [],
        open: [],
      };
      continue;
    }

    if (line === "") {
      closeParagraph();
      continue;
    }

    if (!current) {
      // Every word must have a place. Front matter and words between a
      // structure heading and the first provision are not built yet, so the
      // build stops rather than drop them.
      throw new BuildError(`${where(i)}: words outside any provision: "${line}"`);
    }
    current.open.push(line);
  }
  finish();

  if (provisions.length === 0) {
    throw new BuildError(`${definition.shortName}: no provision found in ${definition.baseText.file}.`);
  }

  return {
    shortName: definition.shortName,
    title: definition.title,
    provisionWord: definition.provision.word,
    provisions,
  };
}

/** The number and name of a heading line, or undefined when the line is not one. */
function readHeading(pattern: RegExp, line: string): { number: string; name: string } | undefined {
  const groups = pattern.exec(line)?.groups;
  if (groups?.number === undefined) return undefined;
  return { number: groups.number, name: groups.name ?? "" };
}

/** A whole heading line: word, number, separator, then an optional name. */
function headingPattern(form: HeadingForm): RegExp {
  return new RegExp(
    `^${escapeRegExp(form.word)}\\s+(?<number>${form.number.source})${escapeRegExp(form.separator)}(?:\\s+(?<name>.*\\S))?\\s*$`,
    "u",
  );
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
