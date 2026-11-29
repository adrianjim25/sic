// Starts the tool the way the lawyer does, with its one command, as a child
// process on a free port, and stops it again.

import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const MAIN = fileURLToPath(new URL("../../src/main.ts", import.meta.url));

export interface RunningTool {
  /** The Reader's address, as the tool printed it. */
  url: string;
  port: number;
  /** The tool's process id, which names the files it writes before moving them into place. */
  pid: number;
  /** Everything the tool has printed so far. */
  output(): string;
  stop(): Promise<void>;
}

export interface StartOptions {
  /** How long the tool may take to print its Reader address. A Library whose
   * Rules build from a PDF can take tens of seconds on a busy machine. */
  startLimitMs?: number;
  /** Variables added to the tool's environment, such as the stand-in for the opinion sites. */
  env?: Record<string, string>;
}

/** Long enough for the slowest Library build on a busy machine. */
const START_LIMIT_MS = 60_000;
/** How long a stopped tool may take to exit before it is killed outright. */
const STOP_GRACE_MS = 5_000;

export async function startTool(libraryDir: string, options: StartOptions = {}): Promise<RunningTool> {
  const startLimitMs = options.startLimitMs ?? START_LIMIT_MS;
  const child = spawn(process.execPath, [MAIN, libraryDir, "--port", "0"], {
    stdio: ["ignore", "pipe", "pipe"],
    // Opening the Reader may run the amendment watch (issue #27). No test may reach the legislature's real
    // site, so unless a test starts its own stand-in, the watch is turned off and reads nothing.
    env: { ...process.env, LEX_WORKBENCH_LEGISLATURE_STAND_IN: "off", ...options.env },
  });
  let output = "";
  child.stdout.setEncoding("utf8").on("data", (chunk: string) => (output += chunk));
  child.stderr.setEncoding("utf8").on("data", (chunk: string) => (output += chunk));

  const exited = new Promise<void>((resolve) => child.once("exit", () => resolve()));

  // Asks the tool to stop, and kills it if it has not exited after the grace
  // period. A tool left running keeps its pipes open, and they keep the test
  // file's process, and so `npm test`, from ever finishing.
  const stop = async () => {
    if (child.exitCode !== null || child.signalCode !== null) return;
    child.kill("SIGTERM");
    let grace: NodeJS.Timeout | undefined;
    const outlived = new Promise<boolean>((resolve) => {
      grace = setTimeout(() => resolve(true), STOP_GRACE_MS);
    });
    if (await Promise.race([exited.then(() => false), outlived])) {
      child.kill("SIGKILL");
      await exited;
    }
    clearTimeout(grace);
  };

  const url = await new Promise<string>((resolve, reject) => {
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      const printed = output;
      stop().then(
        () => reject(new Error(`the tool did not start within ${startLimitMs} ms:\n${printed}`)),
        reject,
      );
    }, startLimitMs);
    const look = () => {
      const match = /Reader: (http:\/\/127\.0\.0\.1:\d+\/)/.exec(output);
      if (match) {
        clearTimeout(timer);
        resolve(match[1]);
      }
    };
    child.stdout.on("data", look);
    child.once("exit", (code) => {
      if (timedOut) return; // the timeout stopped it, and reports why
      clearTimeout(timer);
      reject(new Error(`the tool exited with code ${code}:\n${output}`));
    });
  });

  return {
    url,
    port: Number(new URL(url).port),
    pid: child.pid ?? 0,
    output: () => output,
    stop,
  };
}
