// Runs a poppler program on a PDF given as bytes on its standard input, so it
// reads exactly the bytes whose signed fingerprint was checked (ADR 0004). The
// page check (issue #89) runs Tesseract the same way, on a page poppler
// rendered from those bytes.

import { spawn } from "node:child_process";

/** What the program printed, or its own error message when it fails. */
export function runPoppler(program: string, args: string[], pdf: Uint8Array, { env, limitMs }: { env?: Record<string, string>; limitMs?: number } = {}): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const child = spawn(program, args, { stdio: ["pipe", "pipe", "pipe"], ...(env ? { env: { ...process.env, ...env } } : {}) });
    // A program that has not finished in time is stopped, and its failure said at once, whatever holds its output open.
    const timer =
      limitMs === undefined
        ? undefined
        : setTimeout(() => {
            child.kill("SIGKILL");
            reject(new Error(`${program} did not finish within ${Math.round(limitMs / 1000)} seconds`));
          }, limitMs);
    const out: Buffer[] = [];
    let stderr = "";
    child.stdout.on("data", (chunk: Buffer) => out.push(chunk));
    child.stderr.setEncoding("utf8").on("data", (chunk: string) => (stderr += chunk));
    child.once("error", reject);
    // The program may stop reading early, as when it refuses an option; its exit says why.
    child.stdin.on("error", () => {});
    child.once("close", (code) => {
      clearTimeout(timer);
      if (code === 0) resolve(Buffer.concat(out));
      else reject(new Error(stderr.trim() || `${program} exited with code ${code}`));
    });
    child.stdin.end(pdf);
  });
}
