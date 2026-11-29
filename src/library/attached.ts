// The checks an entry kept beside the Library's text shares with others: an
// addition (additions.ts) and an agent's suggestion (#4) each attach to a
// provision identity and record its address at the time (ADR 0003), hold
// lines of text, and know their own fields. Each value is checked as it is
// read, since the file it comes from may have been written by anything on
// this computer (ADR 0004).

import { isObject } from "./record.ts";

/** A provision an addition or a suggestion attaches to: its identity, and its address when the entry was made. */
export interface Attached {
  identity: string;
  addressAtTheTime: string;
}

/** The provision a value is attached to, or undefined when it does not name one by identity and address at the time. */
export function attachedOf(value: unknown): Attached | undefined {
  if (!isObject(value) || !isLine(value.identity, 120) || !isLine(value.addressAtTheTime, 60)) return undefined;
  return { identity: value.identity, addressAtTheTime: value.addressAtTheTime };
}

/** One line of text: not empty, not too long, and with no line breaks or characters that hide what is written. */
export function isLine(value: unknown, max: number): value is string {
  return typeof value === "string" && value.trim() !== "" && value.length <= max && !/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(value);
}

/** The first field of an object that is not one of those named, if there is one. */
export function unknownFieldOf(value: unknown, known: string[]): string | undefined {
  return isObject(value) ? Object.keys(value).find((key) => !known.includes(key)) : undefined;
}
