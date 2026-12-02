// Which process owns something left on disk, such as a plain file's lock
// (library/plain-files.ts) or a test run's folder (scripts/run-tests.ts), and
// whether that process has provably ended. A pid alone cannot tell: the same
// pid may be another process later, or another process at once in another pid
// namespace, such as another sandbox. So an owner also names when it started
// and its pid namespace, both read from /proc, which only Linux has.

import { readFile, readlink } from "node:fs/promises";

/** The process that owns something. Start time and pid namespace are undefined without /proc. */
export interface Owner {
  pid: number;
  startTime?: string;
  pidNamespace?: string;
}

/** This process, as an owner. */
export async function thisProcess(): Promise<Owner> {
  return { pid: process.pid, startTime: await startTimeOf(process.pid), pidNamespace: await pidNamespace() };
}

/** An owner record read back, if it has the shape this writes. Anything on this computer may have written it. */
export function ownerFrom(stored: unknown): Owner | undefined {
  if (typeof stored !== "object" || stored === null || !("pid" in stored)) return undefined;
  const { pid } = stored;
  const startTime = "startTime" in stored ? stored.startTime : undefined;
  const pidNamespace = "pidNamespace" in stored ? stored.pidNamespace : undefined;
  // A pid of 0 or below would signal a whole group of processes below.
  if (typeof pid !== "number" || !Number.isSafeInteger(pid) || pid <= 0) return undefined;
  if (startTime !== undefined && typeof startTime !== "string") return undefined;
  if (pidNamespace !== undefined && typeof pidNamespace !== "string") return undefined;
  return { pid, startTime, pidNamespace };
}

/** Whether an owner has provably ended, is provably still going, or this cannot tell. */
export async function ownerState(owner: Owner): Promise<"ended" | "running" | "unknown"> {
  // In another pid namespace, the same pid is a different process.
  if (owner.pidNamespace !== (await pidNamespace())) return "unknown";
  try {
    process.kill(owner.pid, 0);
  } catch (error) {
    return typeof error === "object" && error !== null && "code" in error && error.code === "ESRCH" ? "ended" : "unknown";
  }
  // A process has that pid. It is the owner if it started when the owner did.
  const startTime = await startTimeOf(owner.pid);
  if (owner.startTime === undefined || startTime === undefined) return "unknown";
  return startTime === owner.startTime ? "running" : "ended";
}

function pidNamespace(): Promise<string | undefined> {
  return readlink("/proc/self/ns/pid").catch(() => undefined);
}

/** When a process started, in clock ticks since boot: field 22 of /proc/<pid>/stat. Undefined without /proc. */
async function startTimeOf(pid: number): Promise<string | undefined> {
  try {
    const stat = await readFile(`/proc/${pid}/stat`, "utf8");
    // Field 2, the process's name, is in brackets and may hold spaces, so count from after it.
    return stat.slice(stat.lastIndexOf(")") + 2).split(" ")[22 - 3];
  } catch {
    return undefined;
  }
}
