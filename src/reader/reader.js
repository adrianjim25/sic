// The Reader's browser script, with registers-seen.js and side-panel.js, which it loads. The page
// can be read without them. It does five things: copies a card's link or text, or a request for the agent from the Review inbox; loads a provision's official page
// only when the lawyer opens it, so the tool renders each page from the
// verified PDF at that moment and never ahead of time; moves through the page
// by key; warns when a page is built from an older amendment register than one
// this browser has shown before; and shows the side panel of the provision in
// focus beside the page.

import { newerRegisterSeen } from "/registers-seen.js";

// Which card the side panel shows (issue #26, side-panel.js). Until that module
// has loaded, or if it cannot load, the panel follows the reading line alone.
let follower = { choose() {}, navigated() {}, cardToShow: (inFocus) => inFocus };
// How far the rail scrolls to show a link; until the module loads, it stays where it is.
let railScrollBy = () => 0;

document.addEventListener("click", async (event) => {
  const target = event.target instanceof Element ? event.target : null;
  const link = target?.closest("a.copy-link");
  const button = target?.closest("button.copy-text");
  // A request for the agent, in the Review inbox, carries its own words.
  const request = target?.closest("button.copy-request");
  if (!link && !button && !request) return;
  event.preventDefault();

  const card = (link ?? button)?.closest("article.provision");
  const text = request
    ? request.dataset.copy ?? ""
    : link
      ? new URL(link.getAttribute("href"), location.origin).href
      : card?.querySelector("template.copy-text-content")?.content.textContent ?? "";
  const control = link ?? button ?? request;
  // The control's words sit beside its icon, shown only while they say what happened.
  const words = control.querySelector(".tool-label") ?? control;
  const label = words.textContent;
  words.textContent = (await copy(text)) ? "Copied" : "Could not copy";
  control.dataset.said = "";
  setTimeout(() => {
    words.textContent = label;
    delete control.dataset.said;
  }, 1500);
});

/** Puts text on the clipboard; a browser that refuses the clipboard interface gets the older copy command. */
async function copy(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const area = document.createElement("textarea");
    area.value = text;
    area.setAttribute("readonly", "");
    area.style.position = "fixed";
    area.style.opacity = "0";
    document.body.append(area);
    area.select();
    const copied = document.execCommand("copy");
    area.remove();
    return copied;
  }
}

document.addEventListener(
  "toggle",
  (event) => {
    const details = event.target;
    if (!(details instanceof HTMLDetailsElement) || !details.classList.contains("official-page")) return;
    // The page opens in a pane beside the words, which moves them: its provision is brought back to the reading line.
    details.closest("article.provision")?.scrollIntoView({ block: "start" });
    placePanel();
    if (!details.open) return;
    for (const image of details.querySelectorAll("img[data-src]")) loadPage(image);
  },
  true,
);

/**
 * Loads one official page. A page that loads keeps its image. A page that
 * fails shows the tool's reason beside it, such as a PDF changed since the
 * start, and keeps its data-src, so closing and opening it again tries again.
 */
function loadPage(image) {
  if (image.dataset.state === "loading") return;
  const url = image.dataset.src;
  image.dataset.state = "loading";
  const earlier = image.nextElementSibling;
  if (earlier?.classList.contains("page-problem")) earlier.remove();

  image.onload = () => {
    image.dataset.state = "loaded";
    image.removeAttribute("data-src");
  };
  image.onerror = async () => {
    image.dataset.state = "failed";
    image.removeAttribute("src");
    let reason = "The page could not be shown.";
    try {
      const response = await fetch(url, { cache: "no-store" });
      if (!response.ok) reason = (await response.text()).trim() || reason;
    } catch {
      reason = "The page could not be shown: the tool did not answer.";
    }
    const problem = document.createElement("p");
    problem.className = "page-problem";
    problem.textContent = `${reason} Close this page and open it again to try again.`;
    image.after(problem);
  };
  image.removeAttribute("src");
  image.src = url;
}

// Keys to move through the page. Every key does what a click or a typed box
// can also do.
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
  wentTo();
  target.scrollIntoView({ block: "start" });
  history.replaceState(null, "", `#${target.id}`);
}

function typing(element) {
  return element instanceof HTMLElement && (element.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(element.tagName));
}

document.addEventListener("keydown", (event) => {
  if (event.ctrlKey || event.altKey || event.metaKey || typing(event.target)) return;
  const box = { g: "form.jump input", "/": "form.search input" }[event.key];
  const page = document.querySelector("details.official-page[open]");
  if (event.key === "Escape" && page) page.open = false;
  else if (event.key === "j") move(1);
  else if (event.key === "k") move(-1);
  else if (box) document.querySelector(box)?.focus();
  else return;
  event.preventDefault();
});

// Rollback is made visible, not prevented (ADR 0004). This browser remembers,
// outside the repository, the newest amendment register it has been shown
// for each body of law. A register's number rises at every signing, so a page
// built from a lower number than one shown before is built from an older
// register that someone put back. Every such page shows the warning; the
// browser never lowers what it remembers.

// The tool's former name stays in this key: changing it would make the browser forget what it has seen.
const REGISTERS_SEEN = "lex-workbench:newest-registers";

function warnOfOlderRegisters() {
  let seen = {};
  try {
    const stored = JSON.parse(localStorage.getItem(REGISTERS_SEEN) ?? "{}");
    if (stored && typeof stored === "object" && !Array.isArray(stored)) seen = stored;
  } catch {
    // Unreadable memory is replaced by what this page shows.
  }
  const warnings = [];
  for (const register of document.querySelectorAll(".register[data-body-of-law]")) {
    const { bodyOfLaw, signedOn, latestLaw, title } = register.dataset;
    const number = Number(register.dataset.number);
    const newest = newerRegisterSeen(seen[bodyOfLaw], number);
    if (newest) {
      register.classList.add("older");
      warnings.push(
        `${title}: this page is built from amendment register no. ${number}, signed on ${signedOn}, but this browser was shown the newer register no. ${newest.number}, signed on ${newest.signedOn}${newest.latestLaw ? `, whose latest law is ${newest.latestLaw}` : ""}. Older files may have been put back. Check the register in git before relying on this text.`,
      );
    } else {
      seen[bodyOfLaw] = { number, signedOn, latestLaw };
    }
  }
  try {
    localStorage.setItem(REGISTERS_SEEN, JSON.stringify(seen));
  } catch {
    // A browser that keeps nothing cannot compare; the page still shows each register.
  }
  const main = document.querySelector("main");
  for (const text of warnings.reverse()) {
    const warning = document.createElement("p");
    warning.className = "rollback-warning";
    warning.setAttribute("role", "alert");
    warning.textContent = `Rollback warning. ${text}`;
    main?.prepend(warning);
  }
}

warnOfOlderRegisters();

// The side panel follows the provision in focus (issue #26). Each card holds
// its own panel: the definitions of the defined terms its words use, its
// also-read reasons and its pinned cases. On a screen wide enough to hold the
// panel beside the page, the script shows the panel of the card at the reading
// line in #side-panel and hides the cards' own; anywhere else each card's
// panel stays at its foot. Definitions are collapsed at a card's foot and open
// in the panel beside the page; clicking a marked term opens its definition.

const sidePanel = document.querySelector("#side-panel");
const roomForPanel = matchMedia("(min-width: 78rem)");
const panelCards = () => [...document.querySelectorAll("article.provision, div.rule-group")].filter((card) => card.querySelector(":scope > aside.side-panel"));
let following = null;

/** The card being read: the one that spans the reading line, or else the first below it. */
function cardInFocus() {
  const all = panelCards();
  if (all.length === 0) return null;
  const line = readingLine(all[0]) + 2;
  return all.find((card) => card.getBoundingClientRect().bottom > line) ?? all.at(-1);
}

/** Shows a card's own panel in #side-panel. */
function follow(card) {
  if (!sidePanel || card === following) return;
  following?.classList.remove("in-focus");
  following = card;
  card?.classList.add("in-focus");
  markInRail(card);
  const own = card?.querySelector(":scope > aside.side-panel");
  sidePanel.replaceChildren(...(own ? [...own.childNodes].map((node) => node.cloneNode(true)) : []));
  for (const definition of sidePanel.querySelectorAll("details.definition")) definition.open = true;
}

// The rail's contents (the chapters, from the page itself) gain each chapter's provisions, listed under the
// chapter being read only, and mark where the lawyer is. A body of law with no chapters lists its provisions.
const railContents = document.querySelector(".rail .rail-body.current");
const railLinkOf = new Map();
let railChapter = null;
let railCard = null;

function listProvisionsInRail() {
  if (!railContents) return;
  const chapterLinks = new Map([...railContents.querySelectorAll("ol a[href^='#']")].map((a) => [decodeURIComponent(a.hash.slice(1)), a]));
  let list = null;
  for (const element of document.querySelectorAll("h2.structure[id], article.provision")) {
    const chapter = chapterLinks.get(element.id);
    if (element.matches("h2") && !chapter) continue;
    if (chapter || !list) {
      list = document.createElement("ul");
      list.className = "rail-provisions";
      // With chapters, only the one being read shows its provisions.
      list.hidden = chapterLinks.size > 0;
      if (chapter) chapter.after(list);
      else railContents.append(list);
      if (chapter) continue;
    }
    const link = document.createElement("a");
    link.href = `#${encodeURIComponent(element.id)}`;
    const number = document.createElement("span");
    number.className = "number";
    number.textContent = element.dataset.address?.replace(/^\S+ /, "") ?? "";
    link.append(number, element.querySelector("h3 .title")?.textContent ?? "");
    const item = document.createElement("li");
    item.append(link);
    list.append(item);
    railLinkOf.set(element, link);
  }
}

/** Marks the card being read in the rail, and opens its chapter's list. */
function markInRail(card) {
  if (card === railCard) return;
  railCard = card;
  for (const marked of railContents?.querySelectorAll("[aria-current]") ?? []) marked.removeAttribute("aria-current");
  // A rule group stands just before its first member.
  const link = railLinkOf.get(card) ?? railLinkOf.get(card?.nextElementSibling);
  if (!link) return;
  link.setAttribute("aria-current", "location");
  const list = link.closest("ul.rail-provisions");
  if (railChapter && railChapter !== list) railChapter.hidden = true;
  railChapter = list;
  list.hidden = false;
  if (list.previousElementSibling?.matches("ol a")) list.previousElementSibling.setAttribute("aria-current", "location");
  // Only the rail's own box moves. Below the wide shell the rail is part of the page, and bringing the link
  // into view the browser's way would scroll the page back up to it.
  const rail = link.closest(".rail");
  if (rail) rail.scrollTop += railScrollBy(rail.getBoundingClientRect(), link.getBoundingClientRect());
}
listProvisionsInRail();

function placePanel() {
  if (!sidePanel) return;
  // While an official page is open it has the panel's place, so each card shows its own panel at its foot,
  // and a clicked term opens its definition there.
  const beside = roomForPanel.matches && !document.querySelector("details.official-page[open]");
  document.body.classList.toggle("panel-follows", beside);
  sidePanel.hidden = !beside;
  if (!beside) {
    markInRail(cardInFocus());
    return;
  }
  const onScreen = (card) => {
    const { top, bottom } = card.getBoundingClientRect();
    return bottom > readingLine(card) && top < innerHeight;
  };
  follow(follower.cardToShow(cardInFocus(), onScreen));
}

/** The lawyer went to a provision (a link, the chapter rail, j or k, Back or Forward): the card at the reading line is shown again. */
function wentTo() {
  follower.navigated();
  placeSoon();
}

let placing = false;
function placeSoon() {
  if (placing) return;
  placing = true;
  requestAnimationFrame(() => {
    placing = false;
    placePanel();
  });
}
addEventListener("scroll", placeSoon, { passive: true });
addEventListener("resize", placeSoon);
addEventListener("hashchange", wentTo);
// Back and Forward: j and k replace the current entry's #, so two entries in a row can share one, and going
// between them changes no #. The browser restores the scroll after this, and that scroll places the panel.
addEventListener("popstate", wentTo);
// A page the browser kept whole, as when Back returns from a word search, comes back as it was left.
addEventListener("pageshow", (event) => {
  if (event.persisted) wentTo();
});
// A link in the page, such as the chapter rail or a cross-reference, is a choice of where to read. One to
// the place the page is already at changes no #, so the panel is placed again here. A click that opens the
// link elsewhere, with a key held or another button, leaves this page where it is.
document.addEventListener("click", (event) => {
  if (event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
  if (event.target instanceof Element && event.target.closest("a[href^='#']")) wentTo();
});
roomForPanel.addEventListener("change", placeSoon);
placePanel();

document.addEventListener("click", (event) => {
  const term = event.target instanceof Element ? event.target.closest(".text .defined-term, h3 .defined-term, .text .governed-term, h3 .governed-term") : null;
  const card = term?.closest("article.provision, div.rule-group");
  if (!term || !card) return;
  // The panel shows the clicked card, even if the reading line is on another.
  if (sidePanel && !sidePanel.hidden) {
    follower.choose(card);
    follow(card);
  }
  const panel = sidePanel && !sidePanel.hidden ? sidePanel : card.querySelector(":scope > aside.side-panel");
  const definition = [...(panel?.querySelectorAll(term.classList.contains("governed-term") ? "details.governed" : "details.definition") ?? [])].find((d) => d.dataset.term === term.dataset.term);
  if (!definition) return;
  definition.open = true;
  definition.scrollIntoView({ block: "nearest" });
});

// The module is loaded apart and last, so that if it cannot load nothing above stops with it, such as the
// rollback warning (ADR 0004).
import("/side-panel.js").then(
  ({ panelFollower, railScrollBy: scrollBy }) => {
    follower = panelFollower();
    railScrollBy = scrollBy;
  },
  () => console.warn("The side panel's module did not load; the panel follows the reading line only."),
);

// A definition's review page follows its page check while it runs (issue #89), reading its section again until
// the check ends. The section says where its progress is read.
const followPageCheck = async () => {
  for (;;) {
    const section = document.querySelector("section.page-check[data-running]");
    const progress = section?.dataset.progress;
    if (!section || !progress) return;
    await new Promise((resolve) => setTimeout(resolve, 2000));
    let answer;
    try {
      answer = await fetch(progress, { cache: "no-store" });
    } catch {
      continue;
    }
    if (!answer.ok) return;
    section.outerHTML = await answer.text();
    // Once the check ends, the page is opened again so its checklist counts the flagged pages too (issue #173), and the
    // pages the definition sets aside whole, which only the whole page's trial build knows, are set apart (issue #195).
    if (!document.querySelector("section.page-check[data-running]")) location.reload();
  }
};
void followPageCheck();

// An amendment's review page follows the tool's reading of the scan while it runs (issue #191, 2c), and offers the
// comparison once it is read, without reloading by itself, so nothing the lawyer has typed is lost.
const followScanReading = async () => {
  const note = document.querySelector("p.scan-reading[data-reading]");
  const where = note?.dataset.reading;
  if (!note || !where) return;
  for (;;) {
    await new Promise((resolve) => setTimeout(resolve, 2000));
    let answer;
    try {
      answer = await fetch(where, { cache: "no-store" });
    } catch {
      continue;
    }
    if (answer.status === 202) continue;
    note.textContent = "The tool has finished reading the scan. ";
    const link = document.createElement("a");
    link.href = location.pathname;
    link.textContent = "Show the comparison";
    note.append(link);
    return;
  }
};
void followScanReading();

// The masthead's dropdown of bodies of law closes when the lawyer clicks anywhere else.
document.addEventListener("click", (event) => {
  const picker = document.querySelector("details.picker[open]");
  if (picker && !(event.target instanceof Node && picker.contains(event.target))) picker.open = false;
});

// The masthead's light/dark button. The choice is kept in this browser; until the lawyer makes one,
// the page follows the system's setting (theme.js sets it in the page head, before the page paints).
// It is kept in a cookie, which the browser shares between every port of this machine, so it holds in
// every copy of the tool; also in this address's storage, whose change other tabs here hear at once.
const THEME = "theme"; // also read by theme.js, in the page head
const A_YEAR = 365 * 24 * 60 * 60;
const systemDark = matchMedia("(prefers-color-scheme: dark)");
const themeButton = document.querySelector("button.theme-toggle");
function showTheme(theme) {
  document.documentElement.dataset.theme = theme;
  if (!themeButton) return;
  themeButton.textContent = theme === "dark" ? "Light mode" : "Dark mode";
  themeButton.hidden = false;
}
// A browser that refuses storage still switches; it just forgets the choice on the next page.
let chosenTheme;
function storedTheme() {
  const cookie = /(?:^|; )theme=(light|dark)(?:;|$)/.exec(document.cookie)?.[1];
  if (cookie) return cookie;
  try {
    return localStorage.getItem(THEME) ?? undefined;
  } catch {
    return chosenTheme;
  }
}
/** Shows the stored choice, or the system's setting if none: on load, on Back, and when another tab chooses. */
function followChoice() {
  chosenTheme = storedTheme();
  showTheme(chosenTheme ?? (systemDark.matches ? "dark" : "light"));
}
systemDark.addEventListener("change", () => {
  if (!chosenTheme) followChoice();
});
addEventListener("storage", (event) => {
  if (event.key === THEME || event.key === null) followChoice();
});
// A page brought back by the Back button is not loaded again, so it would keep the mode it had.
addEventListener("pageshow", (event) => {
  if (event.persisted) followChoice();
});
// A tab open on another port hears no storage event: Chrome and Edge report the cookie's change at once;
// elsewhere the tab follows when it is looked at again.
globalThis.cookieStore?.addEventListener("change", followChoice);
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible") followChoice();
});
themeButton?.addEventListener("click", () => {
  const next = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
  chosenTheme = next;
  document.cookie = `${THEME}=${next}; path=/; max-age=${A_YEAR}; samesite=strict`;
  try {
    localStorage.setItem(THEME, next);
  } catch {}
  showTheme(next);
});
followChoice();
