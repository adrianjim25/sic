// Runs the passphrase command the way the lawyer does, as a child process,
// with what the lawyer would type piped to it one line at a time.

import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const COMMAND = fileURLToPath(new URL("../../src/passphrase.ts", import.meta.url));

export interface CommandResult {
  code: number | null;
  /** Everything it printed, on standard output and standard error. */
  output: string;
}

/** Runs `node src/passphrase.ts <args>`, typing each of `typed` as a line. */
export async function runPassphraseCommand(
  args: string[],
  typed: string[],
  env: NodeJS.ProcessEnv = process.env,
): Promise<CommandResult> {
  const child = spawn(process.execPath, [COMMAND, ...args], { stdio: ["pipe", "pipe", "pipe"], env });
  let output = "";
  child.stdout.setEncoding("utf8").on("data", (chunk: string) => (output += chunk));
  child.stderr.setEncoding("utf8").on("data", (chunk: string) => (output += chunk));
  child.stdin.end(typed.map((line) => `${line}\n`).join(""));
  const code = await new Promise<number | null>((resolve) => child.once("exit", (c) => resolve(c)));
  return { code, output };
}
