// Two small tools for base PDFs: a fingerprint of the bytes read, and a run
// of a poppler program fed those same bytes, so that what is fingerprinted is
// exactly what is read (ADR 0004).

import { spawn } from "node:child_process";
import { createHash } from "node:crypto";

/** The SHA-256 of some bytes, in hexadecimal. */
export function fingerprintOf(bytes: Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex");
}

/** Runs a program with the given bytes on its standard input, and returns what it printed. */
export function runWithInput(command: string, args: string[], input: Uint8Array): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { stdio: ["pipe", "pipe", "pipe"] });
    const out: Buffer[] = [];
    const err: Buffer[] = [];
    child.stdout.on("data", (chunk: Buffer) => out.push(chunk));
    child.stderr.on("data", (chunk: Buffer) => err.push(chunk));
    child.once("error", reject);
    child.once("close", (code) => {
      if (code === 0) resolve(Buffer.concat(out));
      else reject(new Error(`${command} exited with code ${code}: ${Buffer.concat(err).toString("utf8").trim()}`));
    });
    // A program that stops reading early closes its input; that is its own answer, not a failure here.
    child.stdin.once("error", () => {});
    child.stdin.end(input);
  });
}
