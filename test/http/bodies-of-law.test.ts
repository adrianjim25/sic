// Test place two: moving between the bodies of law the Library holds (issue
// #58), on the running tool with the two invented fixture bodies of law:
// huertos, whose provisions are "Artículo", and riego, whose are "Norma". The
// Reader shows one body of law per page, its rail lists every body held, a
// typed jump and a word search know which body is being read, and every link
// the tool makes opens the right body's page at the right card. Expected
// values are written by hand from the fixture's text and the spec.

import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { rm } from "node:fs/promises";
import { join } from "node:path";

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

import { copyOfFixture } from "../fixtures/copy.ts";
import { unescapeHtml, visibleText } from "./cards.ts";
import { startTool, type RunningTool } from "./tool.ts";

const tool = await startTool(await copyOfFixture());
test.after(() => tool.stop());

const HUERTOS = "Ley de Huertos Comunitarios de Villa Inventada";
const RIEGO = "Reglamento de Riego de los Huertos de Villa Inventada";

/** Asks a tool for a path without following a redirect. */
function ask(path: string, running: RunningTool = tool): Promise<Response> {
  return fetch(new URL(path, running.url), { redirect: "manual" });
}

async function pageAt(path: string, running: RunningTool = tool): Promise<string> {
  const response = await ask(path, running);
  assert.equal(response.status, 200, path);
  return response.text();
}

/** The addresses of the cards on a page, in order. */
function cardsOn(page: string): string[] {
  return [...page.matchAll(/<article\b[^>]*class="provision"[^>]*data-address="([^"]*)"/g)].map(([, address]) => address);
}

/** The rail: each body of law it lists, with its link (or none), whether it is the one being read, its chapters and what it says beside its name. */
function railOf(page: string): { title: string; href: string | undefined; current: boolean; chapters: { href: string; text: string }[]; note: string }[] {
  const rail = /<nav class="rail"[^>]*>([\s\S]*?)<\/nav>/.exec(page)?.[1] ?? "";
  return [...rail.matchAll(/<li class="rail-body([^"]*)"([^>]*)>([\s\S]*?)<\/li>\s*(?=<li class="rail-body|<\/ul>)/g)].map(([, classes, attributes, inner]) => {
    const name = /^\s*(?:<a\b[^>]*href="([^"]*)"[^>]*>([\s\S]*?)<\/a>|<span class="name">([\s\S]*?)<\/span>)/.exec(inner);
    const chapters = [...(/<ol>([\s\S]*?)<\/ol>/.exec(inner)?.[1] ?? "").matchAll(/<a\b[^>]*href="([^"]*)"[^>]*>([\s\S]*?)<\/a>/g)].map(([, href, text]) => ({ href: unescapeHtml(href), text: visibleText(text) }));
    const note = visibleText(/<p class="rail-note">([\s\S]*?)<\/p>/.exec(inner)?.[1] ?? "");
    return {
      title: visibleText(name?.[2] ?? name?.[3] ?? ""),
      href: name?.[1] === undefined ? undefined : unescapeHtml(name[1]),
      current: /aria-current="page"/.test(attributes) || classes.includes("current"),
      chapters,
      note,
    };
  });
}

/** The opening section of the body of law a page shows, before its first provision, as visible text. */
function openingOf(page: string): string {
  const section = /<section\b[^>]*class="body-of-law"[^>]*>([\s\S]*?)(?:<h2\b|<article\b)/.exec(page)?.[1] ?? "";
  return visibleText(section);
}

test("the Reader opens on the first body of law, and its page holds only that body's cards, after its opening section", async () => {
  const page = await pageAt("/");
  assert.deepEqual(cardsOn(page), ["huertos 1", "huertos 2", "huertos 3", "huertos 4", "huertos 4-A", "huertos 5", "huertos 6"]);
  assert.equal([...page.matchAll(/<section\b[^>]*class="body-of-law"/g)].length, 1, "one body of law on the page");

  const opening = openingOf(page);
  for (const part of [
    HUERTOS,
    "Source Compilación de la Ley de Huertos Comunitarios, 2025",
    "Publisher Junta de Huertos Comunitarios de Villa Inventada",
    "Publisher's statement of how current it is “Actualizada hasta el 1 de enero de 2025”",
    "Official The publisher says it is not official: “Esta compilación no es oficial.”",
    "Amendment register no. 3, signed on",
  ]) {
    assert.ok(opening.includes(part), `${part}\n${opening}`);
  }

  const riego = await pageAt("/?body=riego");
  assert.deepEqual(cardsOn(riego).slice(0, 3), ["riego 1", "riego 2.1", "riego 2.2"]);
  assert.ok(cardsOn(riego).every((address) => address.startsWith("riego ")), "only riego's cards");
  const riegoOpening = openingOf(riego);
  // Its one line, then the detail behind "More".
  assert.ok(riegoOpening.startsWith(`${RIEGO} Served Amendment register no. 1, signed 2026-11-28 · no law entered · official, its publisher says More Source Reglamento de Riego de los Huertos de Villa Inventada, 2025`), riegoOpening);
  assert.ok(riegoOpening.includes("Official The publisher says it is official: “Texto oficial publicado por la Junta.”"), riegoOpening);
});

test("the rail lists both bodies of law, with chapters only under the one being read, and switches between them", async () => {
  assert.deepEqual(railOf(await pageAt("/")), [
    {
      title: HUERTOS,
      href: "/",
      current: true,
      chapters: [
        { href: "#huertos-titulo-I", text: "Título I DISPOSICIONES GENERALES" },
        { href: "#huertos-titulo-II", text: "Título II ADMINISTRACIÓN DE LOS HUERTOS" },
      ],
      note: "",
    },
    { title: RIEGO, href: "/?body=riego", current: false, chapters: [], note: "" },
  ]);
  assert.deepEqual(railOf(await pageAt("/?body=riego")), [
    { title: HUERTOS, href: "/", current: false, chapters: [], note: "" },
    {
      title: RIEGO,
      href: "/?body=riego",
      current: true,
      chapters: [
        { href: "#riego-capitulo-I", text: "Capítulo I DISPOSICIONES GENERALES" },
        { href: "#riego-capitulo-II", text: "Capítulo II EXCEPCIONES Y SANCIONES" },
      ],
      note: "",
    },
  ]);
  // The first body's own address names it as well.
  assert.deepEqual(cardsOn(await pageAt("/?body=huertos")), cardsOn(await pageAt("/")));
});

test("a body of law the Library does not hold is said so plainly, and one whose text is not served is listed with the reason", async (t: TestContext) => {
  const unknown = await ask("/?body=pesca");
  assert.equal(unknown.status, 404);
  assert.ok(visibleText(await unknown.text()).includes("The Library holds no body of law with the short name “pesca”."));

  const library = await copyOfFixture();
  await rm(join(library, "registers", "riego.json"));
  const other = await startTool(library);
  t.after(() => other.stop());
  const [, riego] = railOf(await pageAt("/", other));
  assert.equal(riego.title, RIEGO);
  assert.equal(riego.href, "/?body=riego", "its page says why");
  assert.match(riego.note, /^No text of this body of law is served\. There is no amendment register \(registers\/riego\.json\)\./);
  const page = await pageAt("/?body=riego", other);
  assert.deepEqual(cardsOn(page), []);
  assert.match(visibleText(page), /No text of this body of law is served\. There is no amendment register/);
});

/** The masthead's dropdown: the title it shows, and each body of law it lists with its link, whether it is the one being read, and its status. */
function pickerOf(page: string): { shown: string; bodies: { title: string; href: string; current: boolean; status: string }[] } {
  const picker = /<details class="picker"><summary>([\s\S]*?)<\/summary>([\s\S]*?)<\/details>/.exec(page);
  const bodies = [...(picker?.[2] ?? "").matchAll(/<li><a href="([^"]*)"([^>]*)>([\s\S]*?)<\/a>([\s\S]*?)<\/li>/g)].map(([, href, attributes, title, status]) => ({
    title: visibleText(title),
    href: unescapeHtml(href),
    current: /aria-current="page"/.test(attributes),
    status: visibleText(status),
  }));
  return { shown: visibleText(picker?.[1] ?? ""), bodies };
}

test("the masthead's dropdown lists every body of law by its title on every page, and each served one opens its page (issue #175)", async () => {
  assert.deepEqual(pickerOf(await pageAt("/")), {
    shown: HUERTOS,
    bodies: [
      { title: HUERTOS, href: "/?body=huertos", current: true, status: "" },
      { title: RIEGO, href: "/?body=riego", current: false, status: "" },
    ],
  });
  const riego = await pageAt("/?body=riego");
  assert.deepEqual(pickerOf(riego).bodies.map(({ current }) => current), [false, true]);
  assert.equal(pickerOf(riego).shown, RIEGO);
  assert.ok(cardsOn(riego).every((address) => address.startsWith("riego ")), "riego's link opens riego's page");
  // Pages that are not about one body of law have it too.
  for (const path of ["/review", "/search?q=huerto&in=all", "/terms?in=riego", "/definition-review/riego"]) {
    assert.deepEqual(pickerOf(await pageAt(path)).bodies.map(({ title }) => title), [HUERTOS, RIEGO], path);
  }
  // A review page is about no one body, so its search still covers every body by default.
  assert.match(await pageAt("/definition-review/riego"), /<option value="all" selected>In every body of law<\/option>/);
});

test("a body of law that is not served is in the dropdown with its status, and opens its definition's review page (issue #175)", async (t: TestContext) => {
  const library = await copyOfFixture();
  await rm(join(library, "registers", "riego.json"));
  const other = await startTool(library);
  t.after(() => other.stop());
  const [huertos, riego] = pickerOf(await pageAt("/", other)).bodies;
  assert.deepEqual(huertos, { title: HUERTOS, href: "/?body=huertos", current: true, status: "" });
  assert.deepEqual(riego, { title: RIEGO, href: "/definition-review/riego", current: false, status: "Not yet turned on: finish its review" });
  assert.ok(visibleText(await pageAt(riego.href, other)).includes(`Review the definition of ${RIEGO}`));
});

test("a typed number lands in the body being read, even when the other body has the same number, and an address with a short name lands in its body", async () => {
  // Both bodies have a 3: Artículo 3 and Norma 3.
  const inHuertos = await ask("/jump?to=3&in=huertos");
  assert.equal(inHuertos.status, 303);
  assert.equal(inHuertos.headers.get("location"), "/#huertos-3");
  const inRiego = await ask("/jump?to=3&in=riego");
  assert.equal(inRiego.headers.get("location"), "/?body=riego#riego-3");

  // From huertos's page, an address with riego's short name lands on riego's card.
  const across = await ask("/jump?to=" + encodeURIComponent("riego 2.12") + "&in=huertos");
  assert.equal(across.status, 303);
  assert.equal(across.headers.get("location"), "/?body=riego#riego-2.12");
  assert.equal((await ask("/jump?to=" + encodeURIComponent("huertos 4-A") + "&in=riego")).headers.get("location"), "/#huertos-4-A");

  // The provision word of the body being read may come before the number.
  assert.equal((await ask("/jump?to=" + encodeURIComponent("Norma 2.12") + "&in=riego")).headers.get("location"), "/?body=riego#riego-2.12");

  // Each body's page carries its short name in the jump box, so a typed number stays in it.
  const riegoPage = await pageAt("/?body=riego");
  assert.match(riegoPage, /<form\b[^>]*action="\/jump"[^>]*>[\s\S]*?<input type="hidden" name="in" value="riego">[\s\S]*?<\/form>/);
  assert.match(await pageAt("/"), /<form\b[^>]*action="\/jump"[^>]*>[\s\S]*?<input type="hidden" name="in" value="huertos">[\s\S]*?<\/form>/);
});

test("an unknown short name, or an address the Library does not hold, says so plainly and makes no nearest guess", async () => {
  // A jump box that names a body of law the Library does not hold lands nowhere either.
  const unheld = await ask("/jump?to=3&in=pesca");
  assert.equal(unheld.status, 404);
  assert.ok(visibleText(await unheld.text()).includes("The Library holds no body of law with the short name “pesca”."));

  const unknown = await ask("/jump?to=" + encodeURIComponent("pesca 2") + "&in=huertos");
  assert.equal(unknown.status, 404);
  assert.equal(unknown.headers.get("location"), null);
  const said = visibleText(await unknown.text());
  assert.ok(said.includes(`The Library holds no body of law with the short name “pesca”. It holds ${HUERTOS} and ${RIEGO}. The Reader has not moved.`), said);

  for (const [typed, reading, answer] of [
    ["riego 2.13", "huertos", `No provision is numbered “2.13” in ${RIEGO}. The Reader has not moved.`],
    ["2.12", "huertos", `No provision is numbered “2.12” in ${HUERTOS}. The Reader has not moved.`],
    ["4-A", "riego", `No provision is numbered “4-A” in ${RIEGO}. The Reader has not moved.`],
  ]) {
    const response = await ask(`/jump?to=${encodeURIComponent(typed)}&in=${reading}`);
    assert.equal(response.status, 404, typed);
    const text = visibleText(await response.text());
    assert.ok(text.includes(answer), `${typed}: ${text}`);
    assert.doesNotMatch(text, /Norma 2\.12|Artículo 4-A/, `no guess is offered for ${typed}`);
  }
});

/** Each search result's link, and the body of law it names when it names one. */
function hitsOf(page: string): { link: string; body: string }[] {
  return [...page.matchAll(/<li class="result">([\s\S]*?)<\/li>/g)].map(([, inner]) => ({
    link: unescapeHtml(/<a\b[^>]*href="([^"]*)"/.exec(inner)?.[1] ?? ""),
    body: visibleText(/<p class="hit-body">([\s\S]*?)<\/p>/.exec(inner)?.[1] ?? ""),
  }));
}

test("a search in one body returns only its hits, and a search across all returns hits from both, each naming its body", async () => {
  // "cinco" is in Artículo 4 and in Norma 2.1.
  assert.deepEqual(hitsOf(await pageAt("/search?q=cinco&in=huertos")), [{ link: "/#huertos-4", body: "" }]);
  assert.deepEqual(hitsOf(await pageAt("/search?q=cinco&in=riego")), [{ link: "/?body=riego#riego-2.1", body: "" }]);
  assert.deepEqual(hitsOf(await pageAt("/search?q=cinco&in=all")), [
    { link: "/#huertos-4", body: `In ${HUERTOS}` },
    { link: "/?body=riego#riego-2.1", body: `In ${RIEGO}` },
  ]);
  const unknown = await ask("/search?q=cinco&in=pesca");
  assert.equal(unknown.status, 404);
  assert.ok(visibleText(await unknown.text()).includes("The Library holds no body of law with the short name “pesca”."));

  // The search box offers the body being read or all of them, the body being read first.
  const box = /<form\b[^>]*action="\/search"[^>]*>([\s\S]*?)<\/form>/.exec(await pageAt("/?body=riego"))?.[1] ?? "";
  const options = [...box.matchAll(/<option value="([^"]*)"([^>]*)>([^<]*)<\/option>/g)].map(([, value, attributes, text]) => ({ value, selected: /selected/.test(attributes), text: unescapeHtml(text) }));
  assert.deepEqual(options, [
    { value: "riego", selected: true, text: `In ${RIEGO}` },
    { value: "all", selected: false, text: "In every body of law" },
  ]);
  assert.match(box, /<input type="hidden" name="from" value="riego">/, "the box carries the body being read");
  // The answer keeps the choice made, and its boxes stay on the body that was being read.
  const answeredPage = await pageAt("/search?q=cinco&in=all&from=riego");
  const answered = /<form\b[^>]*action="\/search"[^>]*>([\s\S]*?)<\/form>/.exec(answeredPage)?.[1] ?? "";
  assert.match(answered, /<option value="riego">In Reglamento/);
  assert.match(answered, /<option value="all" selected>/);
  assert.match(answeredPage, /<form\b[^>]*action="\/jump"[^>]*>[\s\S]*?<input type="hidden" name="in" value="riego">/);
});

test("agent search limited to a body of law returns only its hits, and without a limit returns all", async (t) => {
  const agent = new Client({ name: "test-agent", version: "1.0.0" });
  await agent.connect(new StreamableHTTPClientTransport(new URL("/mcp", tool.url)));
  t.after(() => agent.close());
  const search = async (args: Record<string, string>) => {
    const result = await agent.callTool({ name: "search", arguments: args });
    const content = Array.isArray(result.content) ? result.content : [];
    return { text: String(content[0]?.text), isError: result.isError === true };
  };
  const addresses = (text: string) => (JSON.parse(text) as { results: { address: string }[] }).results.map((r) => r.address);

  assert.deepEqual(addresses((await search({ words: "cinco" })).text), ["huertos 4", "riego 2.1"]);
  assert.deepEqual(addresses((await search({ words: "cinco", body_of_law: "riego" })).text), ["riego 2.1"]);
  assert.deepEqual(addresses((await search({ words: "cinco", body_of_law: "huertos" })).text), ["huertos 4"]);
  const unknown = await search({ words: "cinco", body_of_law: "pesca" });
  assert.match(unknown.text, /^The Library holds no body of law with the short name “pesca”\./);
  assert.ok(!unknown.text.includes("riego 2.1"));
});

test("a quote link and a copy link to a provision in the second body open that body's page at the card, with the highlight", async () => {
  const quote = new URLSearchParams({ identity: "riego 2.1 from reglamento-2025", address: "riego 2.1", language: "es", quote: "comienza a las cinco" });
  const opened = await ask(`/provision?${quote.toString().replace(/\+/g, "%20")}`);
  assert.equal(opened.status, 303);
  const location = opened.headers.get("location") ?? "";
  assert.match(location, /#riego-2\.1$/);
  const page = await pageAt(location);
  assert.ok(cardsOn(page).includes("riego 2.1") && !cardsOn(page).includes("huertos 4"), "riego's page");
  const card = /<article\b[^>]*data-address="riego 2\.1"[^>]*>([\s\S]*?)<\/article>/.exec(page)?.[1] ?? "";
  assert.match(card, /<mark class="quote">comienza a las cinco<\/mark>/);

  // The copy link on riego's card opens riego's page at it.
  const copyLink = unescapeHtml(/<a class="copy-link" href="([^"]*)"/.exec(card)?.[1] ?? "");
  const followed = await ask(copyLink);
  assert.equal(followed.status, 303);
  assert.equal(followed.headers.get("location"), "/?body=riego#riego-2.1");
  assert.ok(cardsOn(await pageAt("/?body=riego")).includes("riego 2.1"));
});

test("every page still shows both register lines", async () => {
  for (const path of ["/", "/?body=riego", "/search?q=cinco&in=riego", "/jump?to=99&in=riego"]) {
    const response = await ask(path);
    const page = await response.text();
    const lines = [...page.matchAll(/<span class="register" data-body-of-law="([^"]*)"/g)].map(([, body]) => body);
    assert.deepEqual(lines, ["huertos", "riego"], path);
  }
});

test("a link to a card in the other body of law opens that body's page: also-read links, the answers after a change, and the count of suggestions waiting", async (t) => {
  const library = await copyOfFixture();
  const other = await startTool(library);
  t.after(() => other.stop());
  const fromTheReader = { origin: new URL(other.url).origin, "sec-fetch-site": "same-origin" };
  const post = (action: string, fields: Record<string, string>) =>
    fetch(new URL(action, other.url), { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded", ...fromTheReader }, body: new URLSearchParams(fields), redirect: "manual" });
  const numbering = /name="numbering" value="([^"]*)"/.exec(await pageAt("/", other))?.[1] ?? "";

  // An also-read link from huertos 6 to riego 3 leads to riego's page; the answer to adding one on riego goes back to riego's page.
  const added = await post("/additions/also-read/add", { from: "huertos 6 from compilacion-2025", numbering, to: "riego 3", reason: "Las excepciones." });
  assert.equal(added.headers.get("location"), "/#huertos-6");
  const huertos6 = /<article\b[^>]*data-address="huertos 6"[^>]*>([\s\S]*?)<\/article>/.exec(await pageAt("/", other))?.[1] ?? "";
  assert.match(huertos6, /<div\b[^>]*class="also-read[^"]*"[^>]*>[\s\S]*?<a href="\/\?body=riego#riego-3">Norma 3<\/a>/);
  const onRiego = await post("/additions/also-read/add", { from: "riego 3 from reglamento-2025", numbering, to: "riego 5", reason: "La prueba." });
  assert.equal(onRiego.headers.get("location"), "/?body=riego#riego-3");
  const refused = await post("/additions/also-read/add", { from: "riego 3 from reglamento-2025", numbering, to: "riego 99", reason: "Nada." });
  assert.equal(refused.status, 404);
  assert.match(await refused.text(), /<a class="button" href="\/\?body=riego#riego-3">Back to the card<\/a>/);

  // A suggestion waiting on riego is counted on huertos's page too, and the count leads to riego's page.
  const agent = new Client({ name: "test-agent", version: "1.0.0" });
  await agent.connect(new StreamableHTTPClientTransport(new URL("/mcp", other.url)));
  t.after(() => agent.close());
  await agent.callTool({ name: "leave_suggestion", arguments: { kind: "also-read", address: "riego 1", to: "huertos 3", agent: "Codex", reason: "Las definiciones." } });
  const waiting = /<p\b[^>]*class="suggestions-waiting"[^>]*>([\s\S]*?)<\/p>/.exec(await pageAt("/", other))?.[1] ?? "";
  assert.equal(visibleText(waiting), "1 suggestion from an agent is waiting, unchecked. Go to the first");
  assert.match(waiting, /href="\/\?body=riego#riego-1"/);
  // In riego's tray, the suggested link leads to huertos's page.
  const riego1 = /<article\b[^>]*data-address="riego 1"[^>]*>([\s\S]*?)<\/article>/.exec(await pageAt("/?body=riego", other))?.[1] ?? "";
  assert.match(riego1, /<div class="link-to">Also read <a href="\/#huertos-3">Artículo 3<\/a>/);
  const dismissed = await post("/suggestions/also-read/dismiss", { from: "riego 1 from reglamento-2025", to: "huertos 3 from compilacion-2025" });
  assert.equal(dismissed.headers.get("location"), "/?body=riego#riego-1");
  assert.doesNotMatch(await pageAt("/?body=riego", other), /class="suggestions-waiting"/, "a dismissed suggestion stays dismissed");
});

test("a jump or a search in a body of law whose text is set aside says so and why, and never lands in another body", async (t) => {
  // riego's register is missing, so its text is set aside; huertos also has a 3 and the word "cinco".
  const library = await copyOfFixture();
  await rm(join(library, "registers", "riego.json"));
  const other = await startTool(library);
  t.after(() => other.stop());
  const notServed = `No text of ${RIEGO} is served. There is no amendment register (registers/riego.json).`;

  for (const path of ["/jump?to=3&in=riego", "/jump?to=" + encodeURIComponent("riego 3") + "&in=huertos"]) {
    const response = await ask(path, other);
    assert.equal(response.status, 404, path);
    assert.equal(response.headers.get("location"), null, `${path} redirects nowhere`);
    const text = visibleText(await response.text());
    assert.ok(text.includes(`${notServed}`) && text.includes("The Reader has not moved."), `${path}: ${text}`);
  }

  const searched = await ask("/search?q=cinco&in=riego", other);
  assert.equal(searched.status, 404);
  const page = await searched.text();
  assert.ok(visibleText(page).includes(notServed) && visibleText(page).includes("Nothing was searched."), visibleText(page));
  assert.deepEqual(hitsOf(page), [], "no hit from huertos");

  const agent = new Client({ name: "test-agent", version: "1.0.0" });
  await agent.connect(new StreamableHTTPClientTransport(new URL("/mcp", other.url)));
  t.after(() => agent.close());
  const result = await agent.callTool({ name: "search", arguments: { words: "cinco", body_of_law: "riego" } });
  const content = Array.isArray(result.content) ? result.content : [];
  const text = String(content[0]?.text);
  assert.match(text, /^No text of Reglamento de Riego de los Huertos de Villa Inventada is served: There is no amendment register \(registers\/riego\.json\)\./);
  assert.ok(!text.includes("huertos 4"), text);
});

test("when the first body of law's text is set aside, a jump with no body named says so, and never lands in the second", async (t) => {
  const library = await copyOfFixture();
  await rm(join(library, "registers", "huertos.json"));
  const other = await startTool(library);
  t.after(() => other.stop());

  // riego also has a 3.
  const response = await ask("/jump?to=3", other);
  assert.equal(response.status, 404);
  assert.equal(response.headers.get("location"), null);
  assert.ok(visibleText(await response.text()).includes(`No text of ${HUERTOS} is served. There is no amendment register (registers/huertos.json).`));
  // Its page says why, and riego is still read on its own page.
  assert.match(visibleText(await pageAt("/", other)), /No text of this body of law is served\. There is no amendment register \(registers\/huertos\.json\)/);
  assert.equal((await ask("/jump?to=3&in=riego", other)).headers.get("location"), "/?body=riego#riego-3");
});

/** The fields a form on a page sends, as the browser sends them: each named input, and each select's chosen option; with what is typed into it. */
function formFields(page: string, action: string, typed: Record<string, string>): URLSearchParams {
  const form = new RegExp(`<form\\b[^>]*action="${action.replace(/\//g, "\\/")}"[^>]*>([\\s\\S]*?)<\\/form>`).exec(page)?.[1];
  assert.ok(form !== undefined, `the page has a form for ${action}`);
  const fields = new URLSearchParams();
  for (const [input] of form.matchAll(/<input\b[^>]*>/g)) {
    const name = /name="([^"]*)"/.exec(input)?.[1];
    if (name !== undefined) fields.set(name, unescapeHtml(/value="([^"]*)"/.exec(input)?.[1] ?? ""));
  }
  for (const [, name, options] of form.matchAll(/<select\b[^>]*name="([^"]*)"[^>]*>([\s\S]*?)<\/select>/g)) {
    const chosen = /<option value="([^"]*)" selected>/.exec(options)?.[1] ?? /<option value="([^"]*)"/.exec(options)?.[1] ?? "";
    fields.set(name, unescapeHtml(chosen));
  }
  for (const [name, value] of Object.entries(typed)) fields.set(name, value);
  return fields;
}

test("the search and jump boxes on a set-aside body of law's page keep it, so what they send is explained and never answered from another body", async (t) => {
  const library = await copyOfFixture();
  await rm(join(library, "registers", "riego.json"));
  const other = await startTool(library);
  t.after(() => other.stop());
  const notServed = `No text of ${RIEGO} is served.`;

  const page = await pageAt("/?body=riego", other);
  const searched = await ask(`/search?${formFields(page, "/search", { q: "cinco" })}`, other);
  assert.equal(searched.status, 404);
  const answer = await searched.text();
  assert.ok(visibleText(answer).includes(notServed) && visibleText(answer).includes("Nothing was searched."), visibleText(answer));
  assert.deepEqual(hitsOf(answer), [], "no hit from huertos");

  // The answer's own search box sends the same again.
  const again = await ask(`/search?${formFields(answer, "/search", { q: "cinco" })}`, other);
  assert.equal(again.status, 404);
  assert.deepEqual(hitsOf(await again.text()), []);

  // The jump boxes on both pages stay on riego, and huertos also has a 3.
  for (const shown of [page, answer]) {
    const jumped = await ask(`/jump?${formFields(shown, "/jump", { to: "3" })}`, other);
    assert.equal(jumped.status, 404);
    assert.equal(jumped.headers.get("location"), null);
    assert.ok(visibleText(await jumped.text()).includes(notServed));
  }

  // Choosing every body of law from that box searches the bodies that are served.
  const everything = await ask(`/search?${formFields(page, "/search", { q: "cinco", in: "all" })}`, other);
  assert.equal(everything.status, 200);
  assert.deepEqual(hitsOf(await everything.text()).map((hit) => hit.link), ["/#huertos-4"]);
});
