// Starts the tool the way the lawyer does, with its one command, as a child
// process on a free port, and stops it again.

import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const MAIN = fileURLToPath(new URL("../../src/main.ts", import.meta.url));

export interface RunningTool {
  /** The Reader's address, as the tool printed it. */
  url: string;
  port: number;
  /** Everything the tool has printed so far. */
  output(): string;
  stop(): Promise<void>;
}

export async function startTool(libraryDir: string): Promise<RunningTool> {
  const child = spawn(process.execPath, [MAIN, libraryDir, "--port", "0"], {
    stdio: ["ignore", "pipe", "pipe"],
  });
  let output = "";
  child.stdout.setEncoding("utf8").on("data", (chunk: string) => (output += chunk));
  child.stderr.setEncoding("utf8").on("data", (chunk: string) => (output += chunk));

  const exited = new Promise<void>((resolve) => child.once("exit", () => resolve()));

  const url = await new Promise<string>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`the tool did not start:\n${output}`)), 10_000);
    const look = () => {
      const match = /Reader: (http:\/\/127\.0\.0\.1:\d+\/)/.exec(output);
      if (match) {
        clearTimeout(timer);
        resolve(match[1]);
      }
    };
    child.stdout.on("data", look);
    child.once("exit", (code) => {
      clearTimeout(timer);
      reject(new Error(`the tool exited with code ${code}:\n${output}`));
    });
  });

  return {
    url,
    port: Number(new URL(url).port),
    output: () => output,
    async stop() {
      child.kill("SIGTERM");
      await exited;
    },
  };
}
