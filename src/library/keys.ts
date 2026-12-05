// The lawyer's keys (ADR 0004, issue #9). The lawyer chooses a passphrase,
// which is never stored. The signing key is made from the passphrase each time
// it is needed, and exists only in memory for that one action: scrypt turns
// the passphrase and a stored salt into the 32 bytes of an Ed25519 key. The
// matching verification key is written to <library>/verification-key.json,
// which stays in the Library (ADR 0010), and the build checks every signature
// against it.
//
// Nothing here writes the passphrase or the signing key anywhere, or puts
// either into a message.

import { createPrivateKey, createPublicKey, randomBytes, scrypt, sign, verify, type KeyObject } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";

import { calendarDate, isCalendarDate } from "./calendar.ts";

/** The file in a library folder that holds the verification key. */
export const KEY_FILE = "verification-key.json";

/** The shortest passphrase setting up accepts. Anyone who can read the key file can try passphrases against it. */
export const SHORTEST_PASSPHRASE = 12;

/** How scrypt turns the passphrase into the signing key: what is stored besides the verification key. */
interface ScryptSettings {
  kdf: "scrypt";
  /** Random bytes, base64. */
  salt: string;
  N: number;
  r: number;
  p: number;
}

interface KeyFile {
  algorithm: "Ed25519";
  /** The verification key: the Ed25519 public key's 32 bytes, base64url, as a JWK's "x". */
  verificationKey: string;
  signingKeyFromPassphrase: ScryptSettings;
  setUpOn: string;
}

// OWASP's recommended scrypt cost: 128 MiB of memory for each try at a passphrase.
const SETTINGS = { N: 2 ** 17, r: 8, p: 1 };
const SALT_BYTES = 16;

export type SetUpOutcome = { kind: "set up"; path: string } | { kind: "refused"; reason: string };

/** Sets up the keys from a passphrase the lawyer chose, and writes the verification key. */
export async function setUpKeys(
  libraryDir: string,
  passphrase: string,
  { replace = false, now = new Date() }: { replace?: boolean; now?: Date } = {},
): Promise<SetUpOutcome> {
  if ([...passphrase].length < SHORTEST_PASSPHRASE) {
    return { kind: "refused", reason: `A passphrase needs at least ${SHORTEST_PASSPHRASE} characters.` };
  }
  const path = join(libraryDir, KEY_FILE);
  const settings: ScryptSettings = { kdf: "scrypt", salt: randomBytes(SALT_BYTES).toString("base64"), ...SETTINGS };
  const signingKey = await signingKeyFrom(passphrase, settings);
  const file: KeyFile = {
    algorithm: "Ed25519",
    verificationKey: verificationKeyOf(signingKey),
    signingKeyFromPassphrase: settings,
    setUpOn: calendarDate(now),
  };
  try {
    // A new user's Library may not exist yet: it is not in the repository (issue #192).
    await mkdir(libraryDir, { recursive: true });
    // Without --replace, the file is created only if there is none, in the same step that writes it.
    await writeFile(path, JSON.stringify(file, null, 2) + "\n", { flag: replace ? "w" : "wx" });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
    return {
      kind: "refused",
      reason: `${KEY_FILE} already holds a verification key. Replacing it means signing every base text again; to do that, run setup with --replace.`,
    };
  }
  return { kind: "set up", path };
}

export type Unlocked = { kind: "unlocked"; signingKey: KeyObject } | { kind: "refused"; reason: string };

/** The signing key, made from the passphrase, if it is the passphrase the keys were set up with. */
export async function unlockSigningKey(libraryDir: string, passphrase: string): Promise<Unlocked> {
  const read = await readKeyFile(libraryDir);
  if (read.kind === "problem") return { kind: "refused", reason: read.problem };
  const signingKey = await signingKeyFrom(passphrase, read.file.signingKeyFromPassphrase);
  if (verificationKeyOf(signingKey) !== read.file.verificationKey) {
    return { kind: "refused", reason: "That is not the passphrase the keys were set up with." };
  }
  return { kind: "unlocked", signingKey };
}

export type VerificationKeyOutcome = { kind: "key"; key: KeyObject } | { kind: "problem"; problem: string };

/** The Library's verification key, or why there is none to check against. */
export async function readVerificationKey(libraryDir: string): Promise<VerificationKeyOutcome> {
  const read = await readKeyFile(libraryDir);
  if (read.kind === "problem") return read;
  return { kind: "key", key: createPublicKey({ key: { kty: "OKP", crv: "Ed25519", x: read.file.verificationKey }, format: "jwk" }) };
}

/** Signs a statement; the signature is base64. */
export function signStatement(signingKey: KeyObject, statement: string): string {
  return sign(null, Buffer.from(statement, "utf8"), signingKey).toString("base64");
}

/** Whether a base64 signature was made over this statement with the signing key that matches `key`. */
export function verifyStatement(key: KeyObject, statement: string, signature: string): boolean {
  return verify(null, Buffer.from(statement, "utf8"), key, Buffer.from(signature, "base64"));
}

// An Ed25519 private key in PKCS #8 form is this prefix followed by its 32-byte seed (RFC 8410).
const ED25519_PKCS8_PREFIX = Buffer.from("302e020100300506032b657004220420", "hex");

async function signingKeyFrom(passphrase: string, settings: ScryptSettings): Promise<KeyObject> {
  const { N, r, p } = settings;
  const seed = await promisify<string, Buffer, number, { N: number; r: number; p: number; maxmem: number }, Buffer>(scrypt)(
    passphrase.normalize("NFC"),
    Buffer.from(settings.salt, "base64"),
    32,
    { N, r, p, maxmem: 256 * N * r * p },
  );
  const der = Buffer.concat([ED25519_PKCS8_PREFIX, seed]);
  const key = createPrivateKey({ key: der, format: "der", type: "pkcs8" });
  seed.fill(0);
  der.fill(0);
  return key;
}

function verificationKeyOf(signingKey: KeyObject): string {
  const { x } = createPublicKey(signingKey).export({ format: "jwk" });
  if (typeof x !== "string") throw new Error("An Ed25519 key has no public part.");
  return x;
}

async function readKeyFile(libraryDir: string): Promise<{ kind: "file"; file: KeyFile } | { kind: "problem"; problem: string }> {
  let text: string;
  try {
    text = await readFile(join(libraryDir, KEY_FILE), "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return { kind: "problem", problem: `No verification key has been set up (${KEY_FILE}). The lawyer sets one up with: npm run passphrase -- setup` };
    }
    // A key file that cannot be read is reported, and the tool goes on starting.
    return { kind: "problem", problem: `${KEY_FILE} could not be read: ${error instanceof Error ? error.message : error}` };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    parsed = undefined;
  }
  // The key file is outside what the signatures protect (ADR 0004), and git shows any change to it; its shape is still checked.
  if (!isKeyFile(parsed)) return { kind: "problem", problem: `${KEY_FILE} could not be read as a verification key.` };
  return { kind: "file", file: parsed };
}

function isKeyFile(value: unknown): value is KeyFile {
  if (!isObject(value) || !isObject(value.signingKeyFromPassphrase)) return false;
  const { kdf, salt, N, r, p } = value.signingKeyFromPassphrase;
  return (
    value.algorithm === "Ed25519" &&
    typeof value.verificationKey === "string" &&
    /^[A-Za-z0-9_-]{43}$/.test(value.verificationKey) &&
    isCalendarDate(value.setUpOn) &&
    kdf === "scrypt" &&
    typeof salt === "string" &&
    Buffer.from(salt, "base64").length >= SALT_BYTES &&
    typeof N === "number" && Number.isInteger(Math.log2(N)) && N >= 2 ** 14 &&
    typeof r === "number" && Number.isInteger(r) && r >= 1 &&
    typeof p === "number" && Number.isInteger(p) && p >= 1 &&
    // scrypt needs 128 × N × r × p bytes; a changed file may not ask for more than 1 GiB.
    128 * N * r * p <= 2 ** 30
  );
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
