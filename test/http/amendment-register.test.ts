// Test place two: the running tool serves each body of law under its signed
// amendment register (ADR 0004, issue #11). Every page shows the register's
// number, signing date and latest law; a provision touched by a law the
// register knows but whose wording is not approved shows a "superseded"
// notice, and a provision such a law adds shows no wording. Expected values
// are written by hand from the fixture and the registers the tests sign.

import { test } from "node:test";
import assert from "node:assert/strict";
import { copyFile, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { copyOfFixture } from "../fixtures/copy.ts";
import { signRegisterWithTestPassphrase } from "../fixtures/passphrase.ts";
import { cardOf, statusOf, unescapeHtml, visibleText } from "./cards.ts";
import { startTool } from "./tool.ts";

const REGISTER = (library: string) => join(library, "registers", "huertos.json");
const LAW_LINK = "https://leyes.villa-inventada.example/ley-3-2026";

/** Enters a law in the fixture's register that the base text does not include, and signs the register again. */
async function enterLaw3Of2026(library: string): Promise<void> {
  const register = JSON.parse(await readFile(REGISTER(library), "utf8"));
  register.laws.push({
    law: "Ley 3-2026",
    link: LAW_LINK,
    includedInBaseText: { es: false },
    touches: [
      { operation: "replace", identity: "huertos 6 from compilacion-2025", addressAtTheTime: "huertos 6" },
      { operation: "add", identity: "huertos 5-A from ley-3-2026", addressAtTheTime: "huertos 5-A", after: "huertos 5 from compilacion-2025" },
    ],
  });
  await writeFile(REGISTER(library), JSON.stringify(register, null, 2));
  await signRegisterWithTestPassphrase(library, "huertos");
}

/** The register line every page carries for a body of law, as visible text. */
function registerLine(html: string, shortName: string): string {
  const element = new RegExp(`<[^>]*class="register"[^>]*data-body-of-law="${shortName}"[^>]*>([\\s\\S]*?)</span>`).exec(html);
  // The date is in a <time> element; the space visibleText leaves after it is not the page's.
  return visibleText(element?.[1] ?? "").replace(/ ;/g, ";");
}

const library = await copyOfFixture();
const fixtureNumber: number = JSON.parse(await readFile(REGISTER(library), "utf8")).number;
const tool = await startTool(library);
test.after(() => tool.stop());

test("every page shows each register's number, signing date and latest law", async () => {
  for (const path of ["/", "/search?q=huerto", "/search?q=nada%20de%20esto", "/jump?to=99", "/jump?to=4"]) {
    const html = await (await fetch(new URL(path, tool.url))).text();
    assert.match(
      registerLine(html, "huertos"),
      new RegExp(`^Ley de Huertos Comunitarios de Villa Inventada: amendment register no\\. ${fixtureNumber}, signed on \\d{4}-\\d{2}-\\d{2}; latest law Ley 12-2024$`),
      path,
    );
    assert.match(registerLine(html, "riego"), /^Reglamento de Riego de los Huertos de Villa Inventada: amendment register no\. 1, signed on \d{4}-\d{2}-\d{2}; no law entered$/, path);
  }
});

test("a law the register enters as in the base text is named in the text status, and its provision is served from the base text", async () => {
  const html = await (await fetch(tool.url)).text();
  const card = cardOf(html, "huertos 4-A");
  assert.ok(visibleText(card).includes("Tres miembros constituirán quórum."));
  assert.doesNotMatch(card, /class="superseded"/);
  const status = statusOf(card);
  assert.notEqual(status?.mark, "superseded");
  // The law's name is a link, so the visible text has a space after it.
  assert.ok(status?.detail.includes("Later laws Ley 12-2024 : the base text includes it."), status?.detail);

  const untouched = statusOf(cardOf(html, "huertos 1"));
  assert.equal(untouched?.mark, "clear");
  assert.equal(untouched?.summary, "No unapproved law known");
  assert.ok(untouched?.detail.includes(`Later laws No law in amendment register no. ${fixtureNumber} touches this provision.`), untouched?.detail);
});

test("a provision a known but unapproved law replaces shows its wording under a superseded notice naming the law, with its link", async (t) => {
  const amended = await copyOfFixture();
  await enterLaw3Of2026(amended);
  const other = await startTool(amended);
  t.after(() => other.stop());
  const html = await (await fetch(other.url)).text();

  const card = cardOf(html, "huertos 6");
  const notice = /<p\b[^>]*class="superseded"[^>]*>([\s\S]*?)<\/p>/.exec(card);
  assert.ok(notice, "the card carries the superseded notice");
  assert.equal(
    visibleText(notice[1]),
    "Superseded. Ley 3-2026 amends this provision, and its wording is not approved here. The words below are those of the Compilación de la Ley de Huertos Comunitarios, 2025 (“Actualizada hasta el 1 de enero de 2025”), and are not current.",
  );
  assert.match(notice[1], new RegExp(`<a\\b[^>]*href="${LAW_LINK}"[^>]*>Ley 3-2026</a>`));
  assert.ok(notice.index < card.indexOf('class="text"'), "the notice stands above the words");
  assert.ok(visibleText(card).includes("La Junta podrá revocar un permiso"), "the superseded wording can still be read");

  const status = statusOf(card);
  assert.equal(status?.mark, "superseded");
  assert.equal(status?.summary, "Superseded");
  assert.ok(status?.detail.includes("Later laws Ley 3-2026 : known, and its wording is not approved; the words shown are superseded."), status?.detail);
  assert.match(status?.detail ?? "", /Later laws/);
  assert.match(card, new RegExp(`<dd><a\\b[^>]*href="${LAW_LINK}"[^>]*>Ley 3-2026</a>:`), "the text status links to the law");
  const copied = unescapeHtml(/<template\b[^>]*class="copy-text-content"[^>]*>([\s\S]*?)<\/template>/.exec(card)?.[1] ?? "");
  assert.ok(copied.includes(`Superseded: Ley 3-2026 (${LAW_LINK}) amends this provision, and its wording is not approved here; these words are not current.`), copied);

  assert.match(registerLine(html, "huertos"), new RegExp(`no\\. ${fixtureNumber + 1}, signed on \\d{4}-\\d{2}-\\d{2}; latest law Ley 3-2026$`));
});

test("a search result in superseded words carries the same notice, naming the law, with its link", async (t) => {
  const amended = await copyOfFixture();
  await enterLaw3Of2026(amended);
  const other = await startTool(amended);
  t.after(() => other.stop());
  const html = await (await fetch(new URL("/search?q=revocar", other.url))).text();

  const result = /<li class="result">([\s\S]*?)<\/li>/.exec(html)?.[1] ?? "";
  assert.ok(visibleText(result).includes("La Junta podrá revocar un permiso"), visibleText(result));
  const notice = /<p\b[^>]*class="superseded"[^>]*>([\s\S]*?)<\/p>/.exec(result);
  assert.ok(notice, "the result carries the superseded notice");
  assert.ok(visibleText(notice[1]).startsWith("Superseded. Ley 3-2026 amends this provision, and its wording is not approved here."));
  assert.match(notice[1], new RegExp(`<a\\b[^>]*href="${LAW_LINK}"[^>]*>Ley 3-2026</a>`));
  assert.ok(notice.index < result.indexOf('class="sentence"'), "the notice stands above the words found");

  const untouched = await (await fetch(new URL("/search?q=quórum", other.url))).text();
  assert.doesNotMatch(untouched, /class="superseded"/, "words no law superseded carry no notice");
});

test("a provision a known but unapproved law adds shows no wording, after the provision it follows", async (t) => {
  const amended = await copyOfFixture();
  await enterLaw3Of2026(amended);
  const other = await startTool(amended);
  t.after(() => other.stop());
  const html = await (await fetch(other.url)).text();

  const added = /<article\b[^>]*class="added-not-approved"[^>]*data-added-address="huertos 5-A"[^>]*>([\s\S]*?)<\/article>/.exec(html);
  assert.ok(added, "the added provision has a place on the page");
  assert.equal(
    visibleText(added[1]),
    "Artículo 5-A Ley 3-2026 adds this provision. It has no wording here until its wording is approved.",
  );
  assert.match(added[1], new RegExp(`<a\\b[^>]*href="${LAW_LINK}"[^>]*>Ley 3-2026</a>`));
  assert.ok(html.indexOf('data-address="huertos 5"') < added.index && added.index < html.indexOf('data-address="huertos 6"'), "it stands after Artículo 5");
});

test("a body of law with no register serves no text, and the page and the tool say why", async (t) => {
  const missing = await copyOfFixture();
  await rm(REGISTER(missing));
  const other = await startTool(missing);
  t.after(() => other.stop());
  const html = await (await fetch(other.url)).text();

  const section = /<section\b[^>]*data-body-of-law="huertos"[^>]*>([\s\S]*?)<\/section>/.exec(html)?.[1] ?? "";
  assert.doesNotMatch(section, /<article\b/);
  assert.match(visibleText(section), /No text of this body of law is served\. There is no amendment register \(registers\/huertos\.json\)\. The lawyer creates and signs it on the definition's review page, \/definition-review\/huertos in the Reader\./);
  assert.match(other.output(), /No text of huertos is served: There is no amendment register/);
  const rail = /<nav class="rail"[\s\S]*?<\/nav>/.exec(html)?.[0] ?? "";
  assert.match(rail, /<a class="button" href="\/definition-review\/huertos">Finish setting up<\/a>/, "the rail note links to the review page that finishes setting it up");
  assert.match(section, /<a class="button" href="\/definition-review\/huertos">Finish setting up<\/a>/, "so does the note on its page");
  assert.equal(registerLine(html, "huertos"), "", "there is no register to show");
});

test("an older register put back, validly signed, is served, and every page carries its number and date for the browser to compare", async (t) => {
  // The lawyer signs a newer register; then the older one is put back.
  const rolledBack = await copyOfFixture();
  const older = join(rolledBack, "older-register.json");
  await copyFile(REGISTER(rolledBack), older);
  await enterLaw3Of2026(rolledBack);
  await copyFile(older, REGISTER(rolledBack));
  const other = await startTool(rolledBack);
  t.after(() => other.stop());

  for (const path of ["/", "/search?q=huerto"]) {
    const html = await (await fetch(new URL(path, other.url))).text();
    assert.match(registerLine(html, "huertos"), new RegExp(`no\\. ${fixtureNumber}, signed on \\d{4}-\\d{2}-\\d{2}; latest law Ley 12-2024$`), path);
    // What the Reader's script compares with the newest register this browser has shown.
    assert.match(html, new RegExp(`class="register"[^>]*data-body-of-law="huertos"[^>]*data-number="${fixtureNumber}"[^>]*data-signed-on="\\d{4}-\\d{2}-\\d{2}"`), path);
    assert.match(html, /<script type="module" src="\/reader\.js"><\/script>/, path);
  }
  const html = await (await fetch(other.url)).text();
  assert.doesNotMatch(cardOf(html, "huertos 6"), /class="superseded"/, "the older register does not know Ley 3-2026");
  const script = await (await fetch(new URL("/reader.js", other.url))).text();
  assert.match(script, /localStorage/, "the browser remembers the newest register it was shown");
});
