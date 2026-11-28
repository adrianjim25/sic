// Addresses and provision identities (ADR 0003, issue #1 "Addresses and
// provision identity"). Every link and every addition depends on these two
// forms, so they are the costliest thing in the tool to change later.

/**
 * What a lawyer cites: the body of law, the provision's number as currently
 * printed, and the inciso's label where there is one. A law that renumbers a
 * provision changes its address.
 */
export interface Address {
  /** The body of law's short name: "rpc". */
  bodyOfLaw: string;
  /** The number as currently printed: "52.2", "3.2-A". */
  number: string;
  /** The inciso's label as printed, where there is one: "(e)", "(e)(1)". */
  inciso?: string;
}

/**
 * What stays the same about a provision when a law renumbers it: the body of
 * law, the number it had when it first entered the Library, and the source
 * that brought it in (a base text, or the law that added it). Additions and
 * tool-made links attach to this, never to an address.
 */
export interface ProvisionIdentity {
  bodyOfLaw: string;
  numberOnEntry: string;
  source: string;
}

/** An address as a lawyer would write it: "rpc 52.2(e)". */
export function formatAddress(address: Address): string {
  return `${address.bodyOfLaw} ${address.number}${address.inciso ?? ""}`;
}

/** A provision identity as one string: "rpc 57.5 from compilacion-2023". */
export function formatIdentity(identity: ProvisionIdentity): string {
  return `${identity.bodyOfLaw} ${identity.numberOnEntry} from ${identity.source}`;
}

/**
 * The link the tool makes to a provision (issue #1, "Links made by the tool"):
 * it carries the provision identity and the address at the time, so it opens
 * the same provision after a law renumbers it.
 */
export function provisionLink(identity: ProvisionIdentity, address: Address): string {
  const query = new URLSearchParams({ identity: formatIdentity(identity), address: formatAddress(address) });
  return `/provision?${query.toString().replace(/\+/g, "%20")}`;
}

/**
 * The link the tool makes to quoted words (issue #20): a provision link that
 * also carries the language of the words and the words quoted, so the Reader
 * opens the provision with them highlighted, or says they are not there.
 */
export function quoteLink(identity: ProvisionIdentity, address: Address, language: string, words: string): string {
  const query = new URLSearchParams({ identity: formatIdentity(identity), address: formatAddress(address), language, quote: words });
  return `/provision?${query.toString().replace(/\+/g, "%20")}`;
}
