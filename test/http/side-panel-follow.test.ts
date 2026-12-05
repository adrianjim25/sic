// Which provision the side panel follows (issue #26), after the lawyer clicks
// a coloured term and then goes to another provision. Neither agreed test
// place can run the Reader's browser script, and the repository has no
// browser to drive, so this reaches inside at the closest seam: the browser
// module that decides which card the panel shows takes no page of its own,
// and the test hands it cards. The test then checks, through the running
// tool, that the Reader's script loads that module and tells it of every
// way the lawyer goes to a provision.

import { test } from "node:test";
import assert from "node:assert/strict";

import { panelFollower, railScrollBy } from "../../src/reader/side-panel.js";
import { copyOfFixture } from "../fixtures/copy.ts";
import { startTool } from "./tool.ts";

// Two cards side by side, as 42.1 and 42.2 are. The card is what the panel
// copies its definitions, also-read reasons and pinned cases from, so the
// card shown decides all three.
const rule421 = { address: "rpc 42.1" };
const rule422 = { address: "rpc 42.2" };
const onScreen = () => true;

// One running tool serves the Reader's script to the tests that read it.
const tool = await startTool(await copyOfFixture());
test.after(() => tool.stop());
const script = await (await fetch(new URL("/reader.js", tool.url))).text();

test("after a term in a card is clicked, the panel stays on that card while it is on screen", () => {
  const follower = panelFollower();
  follower.choose(rule422);
  assert.equal(follower.cardToShow(rule421, onScreen), rule422);
});

test("a clicked card that leaves the screen gives the panel back to the card at the reading line", () => {
  const follower = panelFollower();
  follower.choose(rule422);
  assert.equal(follower.cardToShow(rule421, () => false), rule421);
  // And it does not come back when it is on screen again.
  assert.equal(follower.cardToShow(rule421, onScreen), rule421);
});

test("going to a provision after clicking a term moves the panel to it, even while the clicked card is still on screen", () => {
  const follower = panelFollower();
  follower.choose(rule422);
  follower.navigated();
  assert.equal(follower.cardToShow(rule421, onScreen), rule421, "the panel follows the provision gone to");
});

test("the Reader's script loads the module and tells it of each way the lawyer goes to a provision", async () => {
  const module = await fetch(new URL("/side-panel.js", tool.url));
  assert.equal(module.status, 200);
  assert.match(module.headers.get("content-type") ?? "", /^text\/javascript/);
  assert.match(await module.text(), /export function panelFollower/);
  // Loaded last and apart, so a module that fails to load stops nothing else, such as the rollback warning.
  assert.match(script, /import\("\/side-panel\.js"\)\.then\([\s\S]*follower = panelFollower\(\);/);
  assert.ok(script.indexOf('import("/side-panel.js")') > script.indexOf("warnOfOlderRegisters();"), "after the rollback warning");

  // Going to a provision forgets the clicked card and places the panel again at once, without waiting for a scroll.
  assert.match(script, /function wentTo\(\) \{\s*follower\.navigated\(\);\s*placeSoon\(\);/);
  // A link or the rail changes the address's #; j and k move by the script, when there is a card to move to; a link to where the page already is changes no #.
  assert.match(script, /addEventListener\("hashchange", wentTo\);/);
  assert.match(script, /function move\(step\) \{[^}]*if \(!target\) return;\s*wentTo\(\);/);
  assert.match(script, /closest\("a\[href\^='#'\]"\)\) wentTo\(\);/);
});

test("going back or forward through the browser's history moves the panel, even between two entries with the same #", () => {
  // j and k replace the current entry's #, so Back can land on an entry with the # the page already has: no hashchange, only popstate.
  assert.match(script, /addEventListener\("popstate", wentTo\);/);
  // A page the browser kept whole, as when Back returns from a word search, comes back with its old state: it is placed again.
  assert.match(script, /addEventListener\("pageshow", \(event\) => \{\s*if \(event\.persisted\) wentTo\(\);/);
});

test("marking the provision being read in the rail scrolls the rail's own box, never the page", () => {
  // The rail's box from 100 to 300 down the window; a link in view, one above it and one below it.
  const rail = { top: 100, bottom: 300 };
  assert.equal(railScrollBy(rail, { top: 150, bottom: 170 }), 0);
  assert.equal(railScrollBy(rail, { top: 60, bottom: 80 }), -40);
  assert.equal(railScrollBy(rail, { top: 290, bottom: 310 }), 10);
  // Below the wide shell the rail is part of the page, so the browser's own way of bringing a link into view would move the page.
  assert.doesNotMatch(script, /link\.scrollIntoView/);
  assert.match(script, /rail\.scrollTop \+= railScrollBy\(/);
});

test("while an official page is open, each card shows its own panel, so a clicked term still opens its definition", () => {
  // The page's pane takes the side panel's place; the script must then stop hiding the cards' own panels.
  assert.match(script, /const beside = roomForPanel\.matches && !document\.querySelector\("details\.official-page\[open\]"\);/);
  assert.match(script, /classList\.contains\("official-page"\)\) return;[\s\S]*?placePanel\(\);[\s\S]*?if \(!details\.open\) return;/, "opening or closing a page places the panel again");
});
