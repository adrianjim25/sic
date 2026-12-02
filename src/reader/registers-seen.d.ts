// The types of registers-seen.js, the browser module the Reader's script loads,
// so the tests that hand it what the browser remembers are type-checked.

/** A register this browser was shown for a body of law. */
export interface RegisterSeen {
  number: number;
  signedOn: string;
  latestLaw?: string;
}

export function newerRegisterSeen(remembered: unknown, number: number): RegisterSeen | undefined;
