// Runs the trial build's command the way an agent does, as a child process:
// `npm run trial -- <short name> [library folder]` (issue #87).

import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

import type { CommandResult } from "./passphrase-command.ts";

const COMMAND = fileURLToPath(new URL("../../src/trial.ts", import.meta.url));

/** Runs `node src/trial.ts <args>`, with nothing typed. */
export async function runTrialCommand(args: string[], env: NodeJS.ProcessEnv = process.env): Promise<CommandResult> {
  const child = spawn(process.execPath, [COMMAND, ...args], { stdio: ["ignore", "pipe", "pipe"], env });
  let output = "";
  child.stdout.setEncoding("utf8").on("data", (chunk: string) => (output += chunk));
  child.stderr.setEncoding("utf8").on("data", (chunk: string) => (output += chunk));
  const code = await new Promise<number | null>((resolve) => child.once("exit", (c) => resolve(c)));
  return { code, output };
}
