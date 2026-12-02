// Whether a page is built from an older amendment register than one this
// browser was shown before (ADR 0004). A register's number rises at every
// signing, so a lower number means an older register someone put back.
//
// The Reader's script loads this module from /registers-seen.js. It touches
// no page of its own, so the tests can hand it what the browser remembers.

/** The newer register this browser remembers for a body of law, when what it remembers is one and is newer than `number`. Its types are in registers-seen.d.ts. */
export function newerRegisterSeen(remembered, number) {
  // What the browser remembers is checked before use, like anything else the tool reads.
  const newest = remembered && Number.isInteger(remembered.number) && typeof remembered.signedOn === "string" ? remembered : undefined;
  return newest && newest.number > number ? newest : undefined;
}
