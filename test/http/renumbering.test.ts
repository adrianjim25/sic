// Test place two: the running tool after a renumbering (ADR 0003, issue
// #15). A renumbered provision shows its former number and the law; a link
// made before the renumbering opens the same provision with a notice; a link
// or jump that gives only a number opens today's holder of it and names the
// provision that held it; a reference left behind is flagged with both
// candidates. Expected values are written by hand from the fixture
// renumbering, Ley 7-2026 (test/fixtures/renumbering.ts).

import { test } from "node:test";
import assert from "node:assert/strict";

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

import { copyOfFixture } from "../fixtures/copy.ts";
import { readFile, writeFile } from "node:fs/promises";

import { approve } from "../fixtures/amendments.ts";
import { TEST_PASSPHRASE } from "../fixtures/passphrase.ts";
import { LAW_7, addLaw7Record, approveLaw7, enterRiegoLaw, law7Touches, replaceRiegoWithRevisionContainingLaw7, replaceRiegoWithRevisionMoving25 } from "../fixtures/renumbering.ts";
import { cardOf, statusOf, visibleText } from "./cards.ts";
import { startTool, type RunningTool } from "./tool.ts";

const library = await copyOfFixture();
await approveLaw7(library);
const tool = await startTool(library);
test.after(() => tool.stop());

/** A link the tool made to the former Norma 3 before Ley 7-2026, when its address was riego 3. */
const LINK_MADE_BEFORE = "/provision?identity=riego%203%20from%20reglamento-2025&address=riego%203";

/** Follows a link as a browser does, and returns where it landed and the page. */
async function open(running: RunningTool, path: string): Promise<{ location: string; html: string }> {
  const first = await fetch(new URL(path, running.url), { redirect: "manual" });
  assert.equal(first.status, 303, `${path} redirects to a card`);
  const location = first.headers.get("location") ?? "";
  const page = await fetch(new URL(location, running.url));
  assert.equal(page.status, 200);
  return { location, html: await page.text() };
}

const noticeOf = (html: string) => visibleText(/<p\b[^>]*class="opened-notice"[^>]*>([\s\S]*?)<\/p>/.exec(html)?.[1] ?? "").replace(/ ([,.])/g, "$1");

test("a renumbered provision shows its former number and the law that moved it", async () => {
  const html = await (await fetch(new URL("/?body=riego", tool.url))).text();

  const card = cardOf(html, "riego 4");
  assert.equal(visibleText(/<p\b[^>]*class="renumbered"[^>]*>([\s\S]*?)<\/p>/.exec(card)?.[1] ?? ""), "Formerly Norma 3: Ley 7-2026 renumbered it as Norma 4.");
  assert.match(card, /<a\b[^>]*href="https:\/\/leyes\.villa-inventada\.example\/ley-7-2026"[^>]*>Ley 7-2026<\/a>/);
  assert.ok(statusOf(card)?.detail.includes("Later laws Ley 7-2026 : renumbered it from riego 3 as riego 4; the renumbering is applied."), statusOf(card)?.detail);
  assert.doesNotMatch(card, /class="superseded"/);

  // The provision that took the number is the law's, and shows no former number.
  const added = cardOf(html, "riego 3");
  assert.match(html, /data-address="riego 3" data-identity="riego 3 from ley-7-2026"/);
  assert.doesNotMatch(added, /class="renumbered"/);
  assert.ok(visibleText(added).includes("Ninguna parcela podrá regarse entre la medianoche y las cinco."));
  assert.equal(statusOf(added)?.mark, "hand-applied");
  assert.ok(statusOf(added)?.detail.includes("Source Ley 7-2026, applied by hand"), statusOf(added)?.detail);
  assert.ok(statusOf(added)?.detail.includes("Added by Ley 7-2026"), statusOf(added)?.detail);
  assert.doesNotMatch(added, /class="added-not-approved"/);
  assert.doesNotMatch(html, /data-added-address="riego 3"/, "the added provision is no longer shown as having no wording");
});

test("a link made before the renumbering opens the same provision, with a notice of its former number and the law", async () => {
  const { location, html } = await open(tool, LINK_MADE_BEFORE);

  assert.ok(location.endsWith("#riego-4"), location);
  assert.equal(noticeOf(html), "The link you opened names this provision as riego 3. Ley 7-2026 renumbered it as riego 4, so it is Norma 4 today.");
  assert.match(/<p\b[^>]*class="opened-notice"[^>]*>([\s\S]*?)<\/p>/.exec(html)?.[1] ?? "", /<a\b[^>]*href="#riego-4"/);

  // A link made after the renumbering needs no notice.
  const current = await open(tool, "/provision?identity=riego%203%20from%20reglamento-2025&address=riego%204");
  assert.equal(current.location, "/?body=riego#riego-4");
  assert.equal(noticeOf(current.html), "");
});

test("a number-only link to a reassigned number opens today's provision, with a notice naming the former one", async () => {
  const { location, html } = await open(tool, "/provision?address=riego%203");

  assert.ok(location.endsWith("#riego-3"), location);
  assert.equal(noticeOf(html), "riego 3 is Norma 3 today. Before Ley 7-2026 renumbered it, the number belonged to another provision, which is Norma 4 today.");
  assert.match(/<p\b[^>]*class="opened-notice"[^>]*>([\s\S]*?)<\/p>/.exec(html)?.[1] ?? "", /<a\b[^>]*href="#riego-4"/);

  // A typed jump to the number says the same.
  const jumped = await open(tool, "/jump?to=Norma%203");
  assert.ok(jumped.location.endsWith("#riego-3"), jumped.location);
  assert.equal(noticeOf(jumped.html), noticeOf(html));

  // A number no renumbering touched opens with no notice.
  assert.equal((await open(tool, "/provision?address=riego%202.1")).location, "/?body=riego#riego-2.1");
});

test("a notice is made only from the Library, never from the link's own words", async () => {
  const html = await (await fetch(new URL("/?address=%3Cscript%3Ealert(1)%3C%2Fscript%3E&identity=x", tool.url))).text();
  assert.equal(noticeOf(html), "");
  assert.doesNotMatch(html, /<script>alert/);
});

test("a cross-reference left behind by the renumbering is flagged, and shows both candidate provisions", async () => {
  const html = await (await fetch(new URL("/?body=riego", tool.url))).text();
  const card = cardOf(html, "riego 5");

  assert.match(card, /<a class="xref[^"]*\bleft-behind\b[^"]*"[^>]*href="#riego-3"[^>]*>Norma 3\(b\)<\/a>/);
  assert.match(card, /popovertarget="peek-riego-3"/);
  assert.match(card, /popovertarget="peek-riego-4"/);
  const flag = /<p\b[^>]*class="left-behind"[^>]*>([\s\S]*?)<\/p>/.exec(card)?.[1] ?? "";
  assert.equal(
    // A name that is a link leaves a space after it in the visible text.
    visibleText(flag).replace(/ ,/g, ","),
    "Renumbering flag: “Norma 3(b)” was written before Ley 7-2026 renumbered the provisions. It may name Norma 3, which holds the number today, or Norma 4, which held it before.",
  );
  assert.match(flag, /<a\b[^>]*href="#riego-3"[^>]*>Norma 3<\/a>/);
  assert.match(flag, /<a\b[^>]*href="#riego-4"[^>]*>Norma 4<\/a>/);
});

test("after the base text is replaced by one that contains the renumbering, a link made before still opens the same provision", async (t) => {
  const replaced = await copyOfFixture();
  await approveLaw7(replaced);
  await replaceRiegoWithRevisionContainingLaw7(replaced);
  const other = await startTool(replaced);
  t.after(() => other.stop());

  const { location, html } = await open(other, LINK_MADE_BEFORE);

  assert.ok(location.endsWith("#riego-4"), location);
  assert.match(html, /data-address="riego 4" data-identity="riego 3 from reglamento-2025"/);
  assert.equal(noticeOf(html), "The link you opened names this provision as riego 3. Ley 7-2026 renumbered it as riego 4, so it is Norma 4 today.");
  assert.equal(visibleText(/<p\b[^>]*class="renumbered"[^>]*>([\s\S]*?)<\/p>/.exec(cardOf(html, "riego 4"))?.[1] ?? ""), "Formerly Norma 3: Ley 7-2026 renumbered it as Norma 4.");
});

test("a provision one law added and a later law reworded is still shown as added, in the Reader and for agents", async (t) => {
  const library = await copyOfFixture();
  await approveLaw7(library);
  await enterRiegoLaw(library, "Ley 9-2026", [{ operation: "replace", identity: "riego 3 from ley-7-2026", addressAtTheTime: "riego 3" }], { link: "https://leyes.villa-inventada.example/ley-9-2026" });
  const record = `${library}/amendments/riego/ley-7-2026.json`;
  const law9 = JSON.parse(await readFile(record, "utf8"));
  law9.law = "Ley 9-2026";
  law9.operations = [{ operation: "replace", identity: "riego 3 from ley-7-2026", language: "es", transcribedBy: "typed", wording: [{ depth: 0, words: "Ninguna parcela podrá regarse entre las once de la noche y las cinco." }] }];
  await writeFile(`${library}/amendments/riego/ley-9-2026.json`, JSON.stringify(law9, null, 2));
  await approve(library, `${library}/amendments/riego/ley-9-2026.json`);
  const other = await startTool(library);
  t.after(() => other.stop());

  const card = cardOf(await (await fetch(new URL("/?body=riego", other.url))).text(), "riego 3");
  assert.ok(statusOf(card)?.detail.includes("Source Ley 9-2026, applied by hand"), statusOf(card)?.detail);
  assert.ok(statusOf(card)?.detail.includes("Added by Ley 7-2026"), statusOf(card)?.detail);
  assert.ok(!statusOf(card)?.detail.includes("Replaces the words of"), statusOf(card)?.detail);

  const agent = new Client({ name: "test-agent", version: "1.0.0" });
  await agent.connect(new StreamableHTTPClientTransport(new URL("/mcp", other.url)));
  t.after(() => agent.close());
  const result = await agent.callTool({ name: "get_provision", arguments: { address: "riego 3" } });
  const answer = JSON.parse((result.content as { type: string; text: string }[])[0]?.text ?? "") as { textStatus: { handApplied?: object } };
  assert.deepEqual(Object.keys(answer.textStatus.handApplied ?? {}).filter((k) => k === "replaces" || k === "addedBy"), ["addedBy"]);
});

test("an agent fetching a provision gets the renumbering flag on a reference left behind, with both candidates", async (t) => {
  const agent = new Client({ name: "test-agent", version: "1.0.0" });
  await agent.connect(new StreamableHTTPClientTransport(new URL("/mcp", tool.url)));
  t.after(() => agent.close());
  const result = await agent.callTool({ name: "get_provision", arguments: { address: "riego 5" } });
  const text = (result.content as { type: string; text: string }[])[0]?.text ?? "";
  const answer = JSON.parse(text) as { refersTo: { namingWords: string; address?: string; renumberingFlag?: { statement: string; candidates: string[] } }[] };

  const reference = answer.refersTo.find((r) => r.namingWords === "Norma 3(b)");
  // Today's Norma 3 has no inciso (b), so the reference names the provision.
  assert.equal(reference?.address, "riego 3");
  assert.deepEqual(reference?.renumberingFlag, {
    statement: "“Norma 3(b)” was written before Ley 7-2026 renumbered the provisions. It may name riego 3, which holds the number today, or riego 4, which held it before.",
    candidates: ["riego 3", "riego 4"],
  });
});

test("a renumbered rule group shows its former number and the law, and its members move under it", async (t) => {
  const grouped = await copyOfFixture();
  // Ley 8-2026 renumbers the rule group 2 and every member as 7.
  const members = ["2.1", "2.2", "2.3", "2.4", "2.5", "2.6", "2.7", "2.8", "2.9", "2.10", "2.11", "2.12"];
  const map = ["2", ...members].map((n) => ({ identity: `riego ${n} from reglamento-2025`, addressAtTheTime: `riego ${n}`, becomes: `riego ${n.replace(/^2/, "7")}` }));
  await enterRiegoLaw(grouped, "Ley 8-2026", map.map((entry) => ({ operation: "renumber", ...entry })), { link: "https://leyes.villa-inventada.example/ley-8-2026" });
  const record = await addLaw7Record(grouped);
  const draft = JSON.parse(await readFile(record, "utf8"));
  draft.law = "Ley 8-2026";
  draft.operations = [{ operation: "renumber", language: "es", transcribedBy: "typed", map }];
  await writeFile(record, JSON.stringify(draft));
  await approve(grouped, record);
  const other = await startTool(grouped);
  t.after(() => other.stop());

  const html = await (await fetch(new URL("/?body=riego", other.url))).text();

  const group = /<div class="rule-group"[^>]*data-rule-group="riego 7"[^>]*>([\s\S]*?)<\/div>\n<article/.exec(html)?.[1] ?? "";
  assert.equal(visibleText(/<p\b[^>]*class="renumbered"[^>]*>([\s\S]*?)<\/p>/.exec(group)?.[1] ?? ""), "Formerly Norma 2: Ley 8-2026 renumbered it as Norma 7.");
  assert.ok(html.indexOf('data-rule-group="riego 7"') < html.indexOf('data-address="riego 7.1"'));
  assert.equal(visibleText(/<p\b[^>]*class="renumbered"[^>]*>([\s\S]*?)<\/p>/.exec(cardOf(html, "riego 7.12"))?.[1] ?? ""), "Formerly Norma 2.12: Ley 8-2026 renumbered it as Norma 7.12.");
});

test("a range a renumbering moved a provision out of carries a flag naming it, in the Reader and for agents", async (t) => {
  const moved = await copyOfFixture();
  await replaceRiegoWithRevisionMoving25(moved);
  const other = await startTool(moved);
  t.after(() => other.stop());

  const html = await (await fetch(new URL("/?body=riego", other.url))).text();
  const card = cardOf(html, "riego 3");
  assert.match(card, /<a class="xref[^"]*\bleft-behind\b[^"]*"[^>]*>Normas 2\.1 a 2\.12<\/a>/);
  assert.match(card, /popovertarget="peek-riego-7"/);
  const flag = /<p\b[^>]*class="left-behind"[^>]*>([\s\S]*?)<\/p>/.exec(card)?.[1] ?? "";
  assert.equal(
    visibleText(flag).replace(/ ,/g, ","),
    "Renumbering flag: “Normas 2.1 a 2.12” was written before Ley 8-2026 renumbered the provisions. It covered Norma 2.5, Reglamento de Riego de los Huertos de Villa Inventada, which is Norma 7 today and outside it.",
  );
  assert.match(flag, /<a\b[^>]*href="#riego-7"[^>]*>Norma 7<\/a>/);

  const agent = new Client({ name: "test-agent", version: "1.0.0" });
  await agent.connect(new StreamableHTTPClientTransport(new URL("/mcp", other.url)));
  t.after(() => agent.close());
  const result = await agent.callTool({ name: "get_provision", arguments: { address: "riego 3" } });
  const answer = JSON.parse((result.content as { type: string; text: string }[])[0]?.text ?? "") as {
    refersTo: { namingWords: string; address?: string; renumberingFlag?: { statement: string; candidates: string[] } }[];
  };
  const flagged = answer.refersTo.filter((r) => r.namingWords === "Normas 2.1 a 2.12" && r.renumberingFlag);
  assert.deepEqual(flagged, [
    {
      namingWords: "Normas 2.1 a 2.12",
      renumberingFlag: {
        statement: "“Normas 2.1 a 2.12” was written before Ley 8-2026 renumbered the provisions. It covered riego 2.5, which is riego 7 today and outside it.",
        candidates: ["riego 7"],
      },
    },
  ]);
});

test("the review page shows a law's addition and its whole renumbering, and approving there applies them at the next start", async (t) => {
  const library = await copyOfFixture();
  await enterRiegoLaw(library, LAW_7, law7Touches());
  await addLaw7Record(library);
  const first = await startTool(library);
  t.after(() => first.stop());

  const review = new URL("/review/riego/ley-7-2026", first.url);
  const html = await (await fetch(review)).text();
  const draft = visibleText(/<section\b[^>]*class="draft"[^>]*>([\s\S]*?)<\/section>/.exec(html)?.[1] ?? "");
  assert.ok(draft.includes("Adds riego 3 from ley-7-2026 after riego 2.12 from reglamento-2025 (es), headed “Riego nocturno.”"), draft);
  assert.ok(draft.includes("Ninguna parcela podrá regarse entre la medianoche y las cinco."), draft);
  assert.ok(draft.includes("Renumbers, all at once (es)"), draft);
  for (const line of ["riego 3 [riego 3 from reglamento-2025] becomes riego 4", "riego 4 [riego 4 from reglamento-2025] becomes riego 5", "riego 5 [riego 5 from reglamento-2025] becomes riego 6"]) {
    assert.ok(draft.includes(line), `${line} in: ${draft}`);
  }

  const form = /<form\b[^>]*class="approve"[^>]*action="([^"]*)"[^>]*>([\s\S]*?)<\/form>/.exec(html);
  assert.ok(form, "the review page has a form that approves");
  const body = new URLSearchParams();
  for (const [, fingerprint] of form[2].matchAll(/<input type="hidden" name="fingerprint" value="([0-9a-f]{64})">/g)) body.append("fingerprint", fingerprint);
  assert.equal(body.getAll("fingerprint").length, 2, "one approval for the addition, one for the whole renumbering");
  body.append("passphrase", TEST_PASSPHRASE);
  const answer = await fetch(new URL(form[1], first.url), {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded", origin: new URL(first.url).origin, "sec-fetch-site": "same-origin" },
    body,
    redirect: "manual",
  });
  assert.ok(answer.status < 400, `approving answered ${answer.status}`);
  await first.stop();

  const second = await startTool(library);
  t.after(() => second.stop());
  const page = await (await fetch(new URL("/?body=riego", second.url))).text();
  assert.match(page, /data-address="riego 4" data-identity="riego 3 from reglamento-2025"/);
  assert.match(page, /data-address="riego 3" data-identity="riego 3 from ley-7-2026"/);
});
