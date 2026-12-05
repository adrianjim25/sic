// The types of side-panel.js, the browser module the Reader's script loads,
// so the tests that hand it cards are type-checked.

/** Which card the Reader's side panel shows. */
export interface PanelFollower<Card> {
  /** A term in this card was clicked: the panel shows the card while it is on screen. */
  choose(card: Card): void;
  /** The lawyer went to a provision: the card at the reading line is shown again. */
  navigated(): void;
  /** The card to show, given the card at the reading line and whether a card is on screen. A clicked card off screen is forgotten. */
  cardToShow(inFocus: Card, onScreen: (card: Card) => boolean): Card;
}

/** How far the rail's own box scrolls to show a link inside it, from where each sits in the window; 0 when the link is in view. */
export function railScrollBy(rail: { top: number; bottom: number }, link: { top: number; bottom: number }): number;

export function panelFollower<Card>(): PanelFollower<Card>;
