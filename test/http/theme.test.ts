// Test place two: the lawyer's choice of light or dark holds on every page the
// tool serves, and in every copy of the tool, whatever its port. A browser
// keeps a page's storage per port but shares a cookie between every port of
// the same machine, so the choice is kept in a cookie.

import { test } from "node:test";
import assert from "node:assert/strict";
import { runInNewContext } from "node:vm";

import { copyOfFixture } from "../fixtures/copy.ts";
import { addLaw3Record, enterLaw3Of2026 } from "../fixtures/amendments.ts";
import { startTool } from "./tool.ts";

test("every kind of page the tool serves sets the lawyer's light or dark choice in its head, before it paints", async (t) => {
  const library = await copyOfFixture();
  await enterLaw3Of2026(library);
  await addLaw3Record(library);
  const tool = await startTool(library);
  t.after(() => tool.stop());

  const approval = new URLSearchParams({ fingerprint: "0".repeat(64) });
  const pages: [string, RequestInit?][] = [
    ["/"],
    ["/?body=riego"],
    ["/review"],
    ["/review/huertos/ley-3-2026"],
    ["/definition-review/huertos"],
    ["/terms?in=huertos"],
    ["/terms?in=nada"],
    ["/concept?in=huertos&fingerprint=x"],
    ["/search?q=riego"],
    ["/jump?to=999"],
    [
      "/review/huertos/ley-3-2026/approve",
      { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded", origin: new URL(tool.url).origin, "sec-fetch-site": "same-origin" }, body: approval },
    ],
  ];
  for (const [path, init] of pages) {
    const response = await fetch(new URL(path, tool.url), init);
    assert.match(response.headers.get("content-type") ?? "", /^text\/html/, `${path} is a page`);
    const page = await response.text();
    assert.match(page.slice(0, page.indexOf("</head>")), /<script src="\/theme\.js"><\/script>/, `${path} loads theme.js in its head`);
  }

  // The button keeps the choice in a cookie for the whole site, which every port shares, and a page open on
  // another port follows when that cookie changes.
  const readerScript = await (await fetch(new URL("/reader.js", tool.url))).text();
  assert.match(readerScript, /document\.cookie = `\$\{THEME\}=\$\{next\}; path=\/;/);
  assert.match(readerScript, /cookieStore\?\.addEventListener\("change", followChoice\)/);

  // theme.js, run as the browser runs it: the cookie wins over this port's storage and over the system.
  const themeScript = await (await fetch(new URL("/theme.js", tool.url))).text();
  const run = (cookie: string, stored: string | null, systemDark: boolean) => {
    const documentElement = { dataset: {} as Record<string, string> };
    runInNewContext(themeScript, {
      document: { cookie, documentElement },
      localStorage: { getItem: () => stored },
      matchMedia: () => ({ matches: systemDark }),
    });
    return documentElement.dataset.theme;
  };
  assert.equal(run("theme=light", "dark", true), "light", "the cookie, set on another port, wins");
  assert.equal(run("other=1; theme=dark", null, false), "dark");
  assert.equal(run("", "dark", false), "dark", "a choice kept before, in this port's storage, still counts");
  assert.equal(run("", null, true), "dark", "with no choice, the system decides");
  assert.equal(run("notheme=dark", null, false), "light", "only the theme cookie counts");
});
