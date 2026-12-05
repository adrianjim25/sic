// A base text's signed fingerprint (ADR 0004, issue #9). When the lawyer adds
// a base PDF, they sign its SHA-256 fingerprint with the passphrase, and the
// signed record is written beside the file as <file>.signature.json. Before
// each build, the build checks the file's bytes against that record and the
// Library's verification key, and serves no text from a file that fails.
//
// The signature covers a fixed statement that names what is signed, so it
// can never be taken for the lawyer's signature on anything else, such as an
// approval or an amendment register.

import { createHash } from "node:crypto";
import { readFile } from "./files-read.ts";
import { basename } from "node:path";

import { calendarDate, isCalendarDate } from "./calendar.ts";
import type { VerificationKeyOutcome } from "./keys.ts";
import { signStatement, unlockSigningKey, verifyStatement } from "./keys.ts";
import { writeInPlace } from "./write-in-place.ts";

/** The file beside a base text that holds its signed fingerprint. */
export function signatureFileOf(baseTextPath: string): string {
  return `${baseTextPath}.signature.json`;
}

/** Whether a base text has a signature file beside it at all, whatever it holds (issue #192). */
export async function hasSignatureFile(baseTextPath: string): Promise<boolean> {
  try {
    await readFile(signatureFileOf(baseTextPath));
    return true;
  } catch (error) {
    // A file that is there but cannot be read is a signature that does not verify, never none.
    return (error as NodeJS.ErrnoException).code !== "ENOENT";
  }
}

/** A fingerprint the lawyer signed: which bytes, and on what day. */
export interface SignedOn {
  /** The base text's SHA-256 fingerprint, in hexadecimal. */
  sha256: string;
  /** The day the lawyer signed it. */
  signedOn: string;
}

/** A signed fingerprint, as its file beside the base text holds it. */
interface SignedFingerprint extends SignedOn {
  /** The signature over the statement, base64. */
  signature: string;
}

/** What the lawyer signs: the base text's fingerprint and the day, under words that say what they vouch for. */
function statement(sha256: string, signedOn: string): string {
  // The tool's former name stays in what is signed: changing it would void every signature already made.
  return `lex-workbench: the lawyer vouches for this base text\nsha256 ${sha256}\nsigned on ${signedOn}\n`;
}

export function sha256Of(bytes: Buffer): string {
  return createHash("sha256").update(bytes).digest("hex");
}

/** A file's SHA-256 fingerprint, or why it could not be read. */
export async function fingerprintOf(path: string): Promise<{ kind: "fingerprint"; sha256: string } | { kind: "problem"; problem: string }> {
  try {
    return { kind: "fingerprint", sha256: sha256Of(await readFile(path)) };
  } catch (error) {
    return { kind: "problem", problem: `${basename(path)} could not be read: ${error instanceof Error ? error.message : error}` };
  }
}

/**
 * Signs the fingerprint the lawyer was shown for a base text, with the
 * signing key made from the passphrase, and writes the signed record beside
 * the file. A passphrase that does not unlock the key is refused.
 */
export async function signBaseText(
  libraryDir: string,
  baseTextPath: string,
  sha256: string,
  passphrase: string,
  { now = new Date() }: { now?: Date } = {},
): Promise<{ kind: "signed"; path: string } | { kind: "refused"; reason: string }> {
  const unlocked = await unlockSigningKey(libraryDir, passphrase);
  if (unlocked.kind === "refused") return unlocked;
  const signedOn = calendarDate(now);
  const record: SignedFingerprint = { sha256, signedOn, signature: signStatement(unlocked.signingKey, statement(sha256, signedOn)) };
  const path = signatureFileOf(baseTextPath);
  await writeInPlace(path, JSON.stringify(record, null, 2) + "\n");
  return { kind: "signed", path };
}

export type BaseTextVerdict = ({ kind: "verified" } & SignedOn) | { kind: "problem"; problem: string };

/**
 * Whether a base text's bytes are the ones the lawyer signed: its signed
 * record must verify against the Library's verification key, and name the
 * fingerprint of exactly these bytes. The bytes are the ones the build goes
 * on to read, so nothing can be swapped in between.
 */
export async function checkSignedBaseText(key: VerificationKeyOutcome, baseTextPath: string, bytes: Buffer): Promise<BaseTextVerdict> {
  const file = basename(baseTextPath);
  if (key.kind === "problem") return { kind: "problem", problem: `${file} cannot be checked against its signed fingerprint. ${key.problem}` };

  const recordFile = basename(signatureFileOf(baseTextPath));
  let text: string;
  try {
    text = await readFile(signatureFileOf(baseTextPath), "utf8");
  } catch (error) {
    // A record that cannot be read fails alone, like a missing one.
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
      return { kind: "problem", problem: `The signed fingerprint of ${file} (${recordFile}) could not be read: ${error instanceof Error ? error.message : error}` };
    }
    // A PDF is signed on its body of law's review page, with the register (issue #192); only a text file at the terminal.
    const how = file.toLowerCase().endsWith(".pdf")
      ? "The lawyer signs it with its amendment register, by one passphrase entry on its body of law's review page in the Reader."
      : `The lawyer signs it with: npm run passphrase -- sign <path to ${file}>`;
    return { kind: "problem", problem: `${file} has no signed fingerprint (${recordFile}). ${how}` };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    parsed = undefined;
  }
  // Anything on this computer may have written the record (ADR 0004).
  if (!isSignedFingerprint(parsed)) return { kind: "problem", problem: `The signed fingerprint of ${file} (${recordFile}) could not be read.` };

  if (!verifyStatement(key.key, statement(parsed.sha256, parsed.signedOn), parsed.signature)) {
    return {
      kind: "problem",
      problem: `The signed fingerprint of ${file} (${recordFile}) was not signed with the lawyer's passphrase: its signature does not verify against the verification key.`,
    };
  }
  const sha256 = sha256Of(bytes);
  if (sha256 !== parsed.sha256) {
    return {
      kind: "problem",
      problem: `${file} does not match its signed fingerprint. The file's SHA-256 fingerprint is ${sha256}; the one the lawyer signed on ${parsed.signedOn} is ${parsed.sha256}.`,
    };
  }
  return { kind: "verified", sha256, signedOn: parsed.signedOn };
}

function isSignedFingerprint(value: unknown): value is SignedFingerprint {
  if (!isObject(value)) return false;
  const { sha256, signedOn, signature } = value;
  return (
    typeof sha256 === "string" &&
    /^[0-9a-f]{64}$/.test(sha256) &&
    isCalendarDate(signedOn) &&
    typeof signature === "string" &&
    /^[A-Za-z0-9+/]{86}==$/.test(signature)
  );
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
