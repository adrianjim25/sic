// The Reader's small browser script: keys to move through the page. The page
// works without it; every key does what a click or a typed box can also do.
//
//   j  the next provision        k  the previous provision
//   g  the box to go to a number /  the search box
//
// A key does nothing while the lawyer is typing in a box, or with Ctrl, Alt or
// the Command key held, so the browser's own shortcuts are left alone.

const cards = () => [...document.querySelectorAll("article.provision")];

/**
 * Where a card's top sits once the page has moved to it: just under the
 * masthead, at the card's scroll margin. The card there is the one being read.
 */
function readingLine(card) {
  const masthead = document.querySelector(".masthead")?.getBoundingClientRect().bottom ?? 0;
  return Math.max(masthead, parseFloat(getComputedStyle(card).scrollMarginTop) || 0);
}

/** Moves to the card after (step 1) or before (step -1) the one being read. */
function move(step) {
  const all = cards();
  if (all.length === 0) return;
  const line = readingLine(all[0]);
  const target =
    step > 0
      ? all.find((card) => card.getBoundingClientRect().top > line + 2)
      : all.findLast((card) => card.getBoundingClientRect().top < line - 2);
  if (!target) return;
  target.scrollIntoView({ block: "start" });
  history.replaceState(null, "", `#${target.id}`);
}

function typing(element) {
  return element instanceof HTMLElement && (element.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(element.tagName));
}

document.addEventListener("keydown", (event) => {
  if (event.ctrlKey || event.altKey || event.metaKey || typing(event.target)) return;
  const box = { g: "form.jump input", "/": "form.search input" }[event.key];
  if (event.key === "j") move(1);
  else if (event.key === "k") move(-1);
  else if (box) document.querySelector(box)?.focus();
  else return;
  event.preventDefault();
});
