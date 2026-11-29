// Runs one of the repository's scripts as npm runs it, as a child process.

import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

export interface ScriptResult {
  code: number | null;
  /** Everything it printed, on standard output and standard error. */
  output: string;
}

/** Runs `node scripts/<name> <args>` with the given environment. */
export async function runScript(name: string, args: string[], env: NodeJS.ProcessEnv = process.env): Promise<ScriptResult> {
  const script = fileURLToPath(new URL(`../../scripts/${name}`, import.meta.url));
  const child = spawn(process.execPath, [script, ...args], { stdio: ["ignore", "pipe", "pipe"], env });
  let output = "";
  child.stdout.setEncoding("utf8").on("data", (chunk: string) => (output += chunk));
  child.stderr.setEncoding("utf8").on("data", (chunk: string) => (output += chunk));
  const code = await new Promise<number | null>((resolve) => child.once("exit", (c) => resolve(c)));
  return { code, output };
}
