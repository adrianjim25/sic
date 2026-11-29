// A time limit on work that runs a definition's patterns (issue #119). A
// definition is data an agent writes (ADR 0007), and a pattern can be written
// so that some text makes it try an enormous number of ways to match before it
// gives up (catastrophic backtracking): "(\p{L}+\s?)+!" over a line of words
// with no "!" would not finish in a lifetime. Plain JavaScript cannot stop a
// pattern once it is running, so one such pattern would hang the build for
// every body of law.
//
// node:vm's timeout can: it stops whatever JavaScript is running when the time
// is up, the tool's own functions and their patterns included, and the build
// carries on. Starting the timer costs about half a millisecond, so the build
// puts a whole step for one body of law under one limit, never a single match.

import vm from "node:vm";

/** How long one step for one body of law may run a definition's patterns, unless the build is told otherwise. */
export const DEFAULT_TIME_LIMIT_MS = 30_000;

const context = vm.createContext({});
const callWork = new vm.Script("work()");

/** The work's result, or "too slow" if it ran longer than `ms`. An error the work throws passes through. */
export function withinTimeLimit<T>(ms: number, work: () => T): { kind: "done"; value: T } | { kind: "too slow" } {
  let result: { kind: "done"; value: T } | undefined;
  context.work = () => {
    result = { kind: "done", value: work() };
  };
  try {
    callWork.runInContext(context, { timeout: ms });
  } catch (error) {
    if (result === undefined && isTimeout(error)) return { kind: "too slow" };
    throw error;
  } finally {
    delete context.work;
  }
  if (result === undefined) throw new Error("The work under a time limit ended without a result.");
  return result;
}

/** Whether vm stopped the work for running past its limit. The error comes from vm's own context, so it is no Error of this one. */
function isTimeout(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error && error.code === "ERR_SCRIPT_EXECUTION_TIMEOUT";
}

/** Why a body of law is set aside when a step for it ran longer than the time limit: `step` names the step, as "splitting its base text". */
export function tooSlowProblem(ms: number, step: string): string {
  const limit = ms === 1000 ? "1 second" : `${ms / 1000} seconds`;
  return `${step.charAt(0).toUpperCase()}${step.slice(1)} ran longer than ${limit}, and was stopped: a definition's pattern runs too slowly on some text, as a pattern that repeats a group with a repeat inside it can. Rewrite that pattern so each piece of text can match it only one way.`;
}
