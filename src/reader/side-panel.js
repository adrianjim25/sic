// Which card the Reader's side panel shows (issue #26). It follows the
// provision at the reading line, except just after the lawyer clicks a
// coloured term: then it shows that term's card while the card is on
// screen, so the definition just opened does not vanish at the next scroll.
// As soon as the lawyer goes to a provision (a link, the chapter rail, j or
// k, Back or Forward), the reading line decides again.
//
// The Reader's script loads this module from /side-panel.js. It touches no
// page of its own, so the tests can hand it cards.

/**
 * How far the rail's own box must scroll to bring a link inside it into view: the box's scroll position
 * alone moves, never the page, which would pull the lawyer away from the provision being read.
 */
export function railScrollBy(rail, link) {
  if (link.top < rail.top) return link.top - rail.top;
  if (link.bottom > rail.bottom) return link.bottom - rail.bottom;
  return 0;
}

/** A new follower, showing the card at the reading line. Its types are in side-panel.d.ts. */
export function panelFollower() {
  // The card whose term the lawyer clicked, until the lawyer goes elsewhere.
  let chosen = null;
  return {
    /** A term in this card was clicked: the panel shows the card while it is on screen. */
    choose(card) {
      chosen = card;
    },
    /** The lawyer went to a provision: the card at the reading line is shown again. */
    navigated() {
      chosen = null;
    },
    /** The card to show, given the card at the reading line and whether a card is on screen. */
    cardToShow(inFocus, onScreen) {
      if (chosen !== null && onScreen(chosen)) return chosen;
      chosen = null;
      return inFocus;
    },
  };
}
