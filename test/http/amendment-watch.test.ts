// Test place two: the amendment watch (issue #27), on the running tool with
// the invented fixture bodies of law. The watch reads the legislature's site;
// here a stand-in on this machine answers for it (test/fixtures/legislature.ts),
// as the tool is told by LEX_WORKBENCH_LEGISLATURE_STAND_IN. Expected values
// are written by hand from the stand-in's measures, the fixture and the spec.

import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { chmod, readdir, readFile, writeFile } from "node:fs/promises";
import { join, relative } from "node:path";

import { copyOfFixture } from "../fixtures/copy.ts";
import { changeDefinition, objectIn } from "../fixtures/definition-file.ts";
import { legislatureStandIn, type LegislatureStandIn, type StandInMeasure } from "../fixtures/legislature.ts";
import { cardOf, statusOf, visibleText } from "./cards.ts";
import { startTool, type RunningTool } from "./tool.ts";

const FROM_THE_READER = (url: string) => ({ origin: new URL(url).origin, "sec-fetch-site": "same-origin" });
const HOUR = 60 * 60 * 1000;

/** A bill the stand-in holds that would amend huertos 5, still in the House. */
function bill300(): StandInMeasure {
  return {
    id: 9300,
    code: "PC0300",
    kind: "Proyecto de la Cámara",
    title: "Para enmendar el Artículo 5 de la Ley de Huertos Comunitarios de Villa Inventada, a fin de aclarar quién otorga los permisos.",
    filed: "02/03/2026",
    events: [
      { name: "Radicado", date: "02/03/2026" },
      { name: "Aprobado por Cámara en Votación Final", date: "06/17/2026" },
    ],
  };
}

/** A watch file for huertos that follows P. de la C. 300, last checked `checkedAgo` before now. */
function watchFileFollowing300(checkedAgo: number): object {
  return {
    amendmentsCheckedThrough: "2026-11-20",
    lastCheck: { at: new Date(Date.now() - checkedAgo).toISOString() },
    pendingBills: [
      {
        bill: "P. de la C. 300",
        page: "https://sutra.oslpr.org/medidas/9300",
        stage: "in the legislature",
        touches: [{ identity: "huertos 5 from compilacion-2025", addressAtTheTime: "huertos 5" }],
      },
    ],
  };
}

/**
 * A watch file for riego last checked an hour ago. Riego has none in the fixture, so opening the Reader starts a
 * check; a test that must know which checks ran, or must take stock while none is running, gives it this one.
 */
function riegoCheckedAnHourAgo(): object {
  return { lastCheck: { at: new Date(Date.now() - HOUR).toISOString() } };
}

/** The tool on a copy of the fixture, reading the stand-in, with these watch files for huertos and riego. Riego has none in the fixture: it was never checked. */
async function toolWith(t: TestContext, site: LegislatureStandIn, watchFile?: object, riegoWatchFile?: object): Promise<{ tool: RunningTool; library: string }> {
  const library = await copyOfFixture();
  if (watchFile) await writeFile(join(library, "watch", "huertos.json"), JSON.stringify(watchFile, null, 2));
  if (riegoWatchFile) await writeFile(join(library, "watch", "riego.json"), JSON.stringify(riegoWatchFile, null, 2));
  const tool = await startTool(library, { env: { LEX_WORKBENCH_LEGISLATURE_STAND_IN: site.origin } });
  t.after(() => tool.stop());
  return { tool, library };
}

async function readerPage(tool: RunningTool): Promise<string> {
  return (await fetch(tool.url)).text();
}

/** Presses "check now" on the Reader's page, as the lawyer does. */
async function checkNow(tool: RunningTool): Promise<Response> {
  const page = await readerPage(tool);
  const form = /<form\b[^>]*class="check-now"[^>]*>/.exec(page)?.[0];
  assert.ok(form, "the Reader has a check now button");
  const action = /action="([^"]*)"/.exec(form)?.[1];
  assert.ok(action);
  return fetch(new URL(action, tool.url), {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded", ...FROM_THE_READER(tool.url) },
    body: "",
    redirect: "manual",
  });
}

test("a bill that reaches the Governor flags each provision it touches, and becoming law flags it again", async (t) => {
  const measure = bill300();
  const site = await legislatureStandIn(t, [measure]);
  const { tool } = await toolWith(t, site, watchFileFollowing300(HOUR));

  const before = statusOf(cardOf(await readerPage(tool), "huertos 5"));
  assert.ok(!before?.detail.includes("P. de la C. 300"), "a bill still in the House flags nothing");

  measure.events.push({ name: "Enviado a la Gobernadora", date: "11/20/2026" });
  assert.equal((await checkNow(tool)).status, 303);
  const sent = statusOf(cardOf(await readerPage(tool), "huertos 5"));
  assert.equal(sent?.mark, "attention");
  assert.ok(sent?.detail.includes("Bill awaiting signature P. de la C. 300, sent to the Governor on 2026-11-20"), sent?.detail);
  assert.equal(statusOf(cardOf(await readerPage(tool), "huertos 4"))?.mark, "clear", "a provision the bill does not touch is not flagged");

  measure.events.push({ name: "Ley 7-2026", date: "11/27/2026" });
  assert.equal((await checkNow(tool)).status, 303);
  const enacted = statusOf(cardOf(await readerPage(tool), "huertos 5"));
  assert.equal(enacted?.mark, "new-law");
  assert.equal(enacted?.summary, "New law not yet in the register");
  assert.ok(enacted?.detail.includes("New law not yet in the register P. de la C. 300 became Ley 7-2026 on 2026-11-27 (sent to the Governor on 2026-11-20); the amendment register does not hold it yet"), enacted?.detail);
});

test("a new measure whose title names a body of law the Library holds appears as a notice, and one whose title does not is passed over", async (t) => {
  const site = await legislatureStandIn(t, [
    bill300(),
    {
      id: 9410,
      code: "PS0410",
      kind: "Proyecto del Senado",
      title: "Para añadir un nuevo Artículo 6-A a la Ley de Huertos   Comunitarios de Villa Inventada, sobre el riego en verano.",
      filed: "11/24/2026",
      events: [{ name: "Radicado", date: "11/24/2026" }],
    },
    {
      // The legislature's search lists this one for the word "Comunitarios", but its title names no body of law the Library holds.
      id: 9411,
      code: "PC0411",
      kind: "Proyecto de la Cámara",
      title: "Para crear la Ley de Centros Comunitarios de Villa Inventada.",
      filed: "11/25/2026",
      events: [{ name: "Radicado", date: "11/25/2026" }],
    },
    {
      // Riego's definition gives no words of its own, so the watch searches for its title and the names it is cited by.
      id: 9412,
      code: "RCS0012",
      kind: "Resolución Conjunta del Senado",
      title: "Para ordenar que se revise el Reglamento de Riego antes del verano.",
      filed: "11/26/2026",
      events: [
        { name: "Radicado", date: "11/26/2026" },
        { name: "Enviado a la Gobernadora", date: "11/27/2026" },
      ],
    },
  ]);
  const { tool } = await toolWith(t, site, watchFileFollowing300(HOUR));
  assert.equal((await checkNow(tool)).status, 303);
  const page = await readerPage(tool);

  const huertos = /<section\b[^>]*data-body-of-law="huertos"[^>]*>([\s\S]*?)<article\b/.exec(page)?.[1] ?? "";
  const notices = /<details\b[^>]*class="watch-notices"[^>]*>([\s\S]*?)<\/details>/.exec(huertos)?.[1] ?? "";
  assert.match(notices, /<a class="measure" href="https:\/\/sutra\.oslpr\.org\/medidas\/9410"[^>]*>P\. del S\. 410<\/a>/);
  assert.ok(
    visibleText(notices).includes("P. del S. 410 , filed on 2026-11-24 ; in the legislature. Para añadir un nuevo Artículo 6-A a la Ley de Huertos Comunitarios de Villa Inventada, sobre el riego en verano."),
    visibleText(notices),
  );
  assert.ok(!notices.includes("PC0411") && !notices.includes("P. de la C. 411"), "a title that names no body of law held is not a notice");
  assert.ok(!notices.includes("P. de la C. 300"), "a bill the watch already follows is not a notice");

  // riego is read on its own page (issue #58).
  const riegoPage = await (await fetch(new URL("/?body=riego", tool.url))).text();
  const riego = /<section\b[^>]*data-body-of-law="riego"[^>]*>([\s\S]*?)<article\b/.exec(riegoPage)?.[1] ?? "";
  assert.ok(visibleText(riego).includes("R. C. del S. 12 , filed on 2026-11-26 ; sent to the Governor on 2026-11-27."), visibleText(riego));
  assert.ok(site.requests.some((r) => r.includes(`frase_titulo=${encodeURIComponent("Reglamento de Riego").replace(/%20/g, "+")}`)), site.requests.join("\n"));

  // A notice already found is not found again.
  await checkNow(tool);
  const again = await readerPage(tool);
  assert.equal(again.match(/data-bill="P\. del S\. 410"/g)?.length, 1);
});

/** The huertos section's lines about the watch, as visible text. */
function watchLinesOf(page: string): string {
  return visibleText(/<section\b[^>]*data-body-of-law="huertos"[^>]*>([\s\S]*?)<article\b/.exec(page)?.[1] ?? "");
}

async function watchFileOf(library: string): Promise<{ amendmentsCheckedThrough?: string; lastCheck?: { at: string; failed?: string } }> {
  return JSON.parse(await readFile(join(library, "watch", "huertos.json"), "utf8"));
}

function todayHere(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}

test("a successful check advances the checked through date", async (t) => {
  const site = await legislatureStandIn(t, [bill300()]);
  const { tool, library } = await toolWith(t, site, watchFileFollowing300(HOUR));
  assert.match(watchLinesOf(await readerPage(tool)), /Amendments checked through 2026-11-20 ?\./);

  await checkNow(tool);
  const lines = watchLinesOf(await readerPage(tool));
  assert.ok(lines.includes(`Amendments checked through ${todayHere()} .`), lines);
  assert.ok(!lines.includes("failed"), lines);
  assert.equal((await watchFileOf(library)).amendmentsCheckedThrough, todayHere());
});

test("a check whose read fails leaves the checked through date where it was, and the Reader says the check failed", async (t) => {
  const site = await legislatureStandIn(t, [bill300()]);
  const { tool, library } = await toolWith(t, site, watchFileFollowing300(HOUR));

  site.failing = true;
  await checkNow(tool);
  const lines = watchLinesOf(await readerPage(tool));
  assert.match(lines, /Amendments checked through 2026-11-20 ?\./);
  assert.match(lines, /The last check of the legislature's record, at \d{4}-\d{2}-\d{2} \d{2}:\d{2} , failed: the search for “Huertos Comunitarios”: the site answered 500 Internal Server Error\. .*The “checked through” date was left where it was\./);
  const file = await watchFileOf(library);
  assert.equal(file.amendmentsCheckedThrough, "2026-11-20");
  assert.ok(file.lastCheck?.failed);
});

test("a measure's page that does not have the shape the watch reads is a failed read, not a measure that has not moved", async (t) => {
  const measure = bill300();
  measure.events.push({ name: "Enviado a la Gobernadora", date: "11/20/2026" });
  const site = await legislatureStandIn(t, [measure]);
  site.garbled.add(measure.id);
  const { tool, library } = await toolWith(t, site, watchFileFollowing300(HOUR));

  await checkNow(tool);
  const page = await readerPage(tool);
  assert.match(watchLinesOf(page), /failed: https:\/\/sutra\.oslpr\.org\/medidas\/9300: the page has no measure's number where the watch reads it\./);
  assert.equal((await watchFileOf(library)).amendmentsCheckedThrough, "2026-11-20");
  assert.ok(!statusOf(cardOf(page, "huertos 5"))?.detail.includes("P. de la C. 300"));
});

/** Waits until the watch's file records a check other than the one it recorded before. */
async function nextCheckIn(library: string, before: string | undefined): Promise<void> {
  const deadline = Date.now() + 15_000;
  while ((await watchFileOf(library)).lastCheck?.at === before) {
    assert.ok(Date.now() < deadline, "the watch recorded a check");
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
}

test("opening the Reader runs the watch when the last check is more than a day old", async (t) => {
  const site = await legislatureStandIn(t, [bill300()]);
  const stale = watchFileFollowing300(25 * HOUR) as { lastCheck: { at: string } };
  const { tool, library } = await toolWith(t, site, stale);
  assert.equal(site.requests.length, 0, "starting the tool reads nothing from the legislature");

  const page = await readerPage(tool);
  assert.match(watchLinesOf(page), /The amendment watch is checking the legislature's record now\./);
  await nextCheckIn(library, stale.lastCheck.at);
  assert.ok(site.requests.some((r) => r.startsWith("/medidas?frase_titulo=")), site.requests.join("\n"));
  assert.ok(site.requests.includes("/medidas/9300"), site.requests.join("\n"));
  assert.equal((await watchFileOf(library)).amendmentsCheckedThrough, todayHere());
});

test("opening the Reader runs the watch when the last check is dated more than a day in the future", async (t) => {
  const site = await legislatureStandIn(t, [bill300()]);
  const future = watchFileFollowing300(-25 * HOUR) as { lastCheck: { at: string } };
  const { tool, library } = await toolWith(t, site, future, { lastCheck: future.lastCheck });

  await readerPage(tool);
  await nextCheckIn(library, future.lastCheck.at);
  assert.ok(site.requests.includes("/medidas/9300"), site.requests.join("\n"));
});

test("opening the Reader does not run the watch when the last check is less than a day old, and check now runs it all the same", async (t) => {
  const site = await legislatureStandIn(t, [bill300()]);
  const recent = watchFileFollowing300(23 * HOUR) as { lastCheck: { at: string } };
  const { tool, library } = await toolWith(t, site, recent, { lastCheck: recent.lastCheck });

  const page = await readerPage(tool);
  assert.doesNotMatch(watchLinesOf(page), /checking the legislature's record now/);
  await new Promise((resolve) => setTimeout(resolve, 500));
  assert.equal(site.requests.length, 0, site.requests.join("\n"));
  assert.equal((await watchFileOf(library)).lastCheck?.at, recent.lastCheck.at);

  assert.equal((await checkNow(tool)).status, 303);
  assert.ok(site.requests.length > 0);
  assert.notEqual((await watchFileOf(library)).lastCheck?.at, recent.lastCheck.at);
});

/** Waits until the stand-in has been asked for this page. */
async function askedFor(site: LegislatureStandIn, path: string): Promise<void> {
  const deadline = Date.now() + 15_000;
  while (!site.requests.includes(path)) {
    assert.ok(Date.now() < deadline, `the watch asked for ${path}`);
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
}

/** Waits until the tool has printed this line in its terminal. */
async function printed(tool: RunningTool, line: string): Promise<void> {
  const deadline = Date.now() + 15_000;
  while (!tool.output().includes(line)) {
    assert.ok(Date.now() < deadline, `the tool printed “${line}”:\n${tool.output()}`);
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
}

test("check now, pressed while the check that opening the Reader started is still running, reads the legislature again once that check ends", async (t) => {
  const measure = bill300();
  const site = await legislatureStandIn(t, [measure]);
  let answerThePage!: () => void;
  site.slowPages.set(measure.id, new Promise((resolve) => (answerThePage = resolve)));
  // Riego has never been checked, so opening the Reader starts a check.
  const { tool, library } = await toolWith(t, site, watchFileFollowing300(HOUR));
  assert.match(watchLinesOf(await readerPage(tool)), /The amendment watch is checking the legislature's record now\./);
  // That check has read the bill's page while the bill was still in the House, and waits on the answer.
  await askedFor(site, "/medidas/9300");

  measure.events.push({ name: "Enviado a la Gobernadora", date: "11/20/2026" }, { name: "Ley 7-2026", date: "11/27/2026" });
  const pressed = checkNow(tool);
  // The tool says so once the press has reached the watch while the first check still waits on the page.
  await printed(tool, "Check now: the amendment watch is already checking");
  answerThePage();

  assert.equal((await pressed).status, 303);
  assert.equal(site.requests.filter((r) => r === "/medidas/9300").length, 2, `check now read the bill's page again:\n${site.requests.join("\n")}`);
  assert.match(await readFile(join(library, "watch", "huertos.json"), "utf8"), /"becameLaw"/);
  const enacted = statusOf(cardOf(await readerPage(tool), "huertos 5"));
  assert.ok(enacted?.detail.includes("P. de la C. 300 became Ley 7-2026 on 2026-11-27"), enacted?.detail);
});

test("check now is refused unless it comes from the Reader's own pages", async (t) => {
  const site = await legislatureStandIn(t, [bill300()]);
  const { tool } = await toolWith(t, site, watchFileFollowing300(HOUR));
  const refused = await fetch(new URL("/watch/check", tool.url), {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded", origin: "https://elsewhere.example", "sec-fetch-site": "cross-site" },
    body: "",
    redirect: "manual",
  });
  assert.equal(refused.status, 403);
  assert.equal(site.requests.length, 0, site.requests.join("\n"));
});

test("the watch changes no provision's words and writes nothing but its own file", async (t) => {
  const measure = bill300();
  const site = await legislatureStandIn(t, [measure]);
  // No check runs on opening the Reader, so none is writing while the files are taken stock of.
  const { tool, library } = await toolWith(t, site, watchFileFollowing300(HOUR), riegoCheckedAnHourAgo());
  const wordsOf = (page: string) => {
    const card = cardOf(page, "huertos 5");
    return [/<h3>[\s\S]*?<\/h3>/.exec(card)?.[0], /<div class="text">[\s\S]*?<\/div>/.exec(card)?.[0]].join("\n");
  };
  const before = { words: wordsOf(await readerPage(tool)), files: await filesUnder(library) };

  measure.events.push({ name: "Enviado a la Gobernadora", date: "11/20/2026" }, { name: "Ley 7-2026", date: "11/27/2026" });
  await checkNow(tool);
  const after = { words: wordsOf(await readerPage(tool)), files: await filesUnder(library) };

  assert.equal(after.words, before.words);
  const changed = [...new Set([...before.files.keys(), ...after.files.keys()])].filter((f) => before.files.get(f) !== after.files.get(f));
  assert.deepEqual(changed, ["watch/huertos.json", "watch/riego.json"]);
  assert.match(Buffer.from(after.files.get("watch/huertos.json") ?? "", "base64").toString("utf8"), /"becameLaw"/);
});

/** Every file under a folder, by its path inside it, with its contents. */
async function filesUnder(root: string): Promise<Map<string, string>> {
  const files = new Map<string, string>();
  for (const entry of await readdir(root, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile()) continue;
    const path = join(entry.parentPath, entry.name);
    files.set(relative(root, path), (await readFile(path)).toString("base64"));
  }
  return files;
}

test("a bill entered by hand is found by its number, a veto clears its flag, and what the watch does not read is kept", async (t) => {
  // The fixture's watch file names P. de la C. 101 and P. del S. 202 with no page; their titles name the Ley de Huertos Comunitarios.
  const site = await legislatureStandIn(t, [
    {
      id: 9101,
      code: "PC0101",
      kind: "Proyecto de la Cámara",
      title: "Para enmendar el Artículo 4-A de la Ley de Huertos Comunitarios de Villa Inventada.",
      filed: "01/12/2026",
      events: [
        { name: "Radicado", date: "01/12/2026" },
        { name: "Enviado a la Gobernadora", date: "11/10/2026" },
        { name: "Ley 3-2026", date: "11/26/2026" },
      ],
    },
    {
      id: 9202,
      code: "PS0202",
      kind: "Proyecto del Senado",
      title: "Para enmendar los Artículos 4-A y 5 de la Ley de Huertos Comunitarios de Villa Inventada.",
      filed: "02/02/2026",
      events: [
        { name: "Radicado", date: "02/02/2026" },
        { name: "Enviado a la Gobernadora", date: "10/01/2026" },
        { name: "Veto de Bolsillo", date: "10/31/2026" },
      ],
    },
  ]);
  const { tool, library } = await toolWith(t, site);
  const before = await readerPage(tool);
  assert.equal(statusOf(cardOf(before, "huertos 5"))?.mark, "attention", "the hand-entered bill flags huertos 5 before the check");

  await checkNow(tool);
  const page = await readerPage(tool);
  const quorum = statusOf(cardOf(page, "huertos 4-A"));
  assert.equal(quorum?.mark, "new-law");
  assert.ok(quorum?.detail.includes("P. de la C. 101 became Ley 3-2026 on 2026-11-26"), quorum?.detail);
  assert.ok(!quorum?.detail.includes("P. del S. 202"), quorum?.detail);
  assert.equal(statusOf(cardOf(page, "huertos 5"))?.mark, "clear");

  const file = JSON.parse(await readFile(join(library, "watch", "huertos.json"), "utf8"));
  assert.equal(file.pendingBills[0].page, "https://sutra.oslpr.org/medidas/9101");
  assert.equal(file.pendingBills[0].wording, "TEXTO DEL PROYECTO QUE EL READER NUNCA MUESTRA", "a field the watch does not read is kept");
  assert.equal(file.pendingBills[1].stage, "vetoed");
  assert.ok(!page.includes("TEXTO DEL PROYECTO"));
});

test("a notice the lawyer dismissed is not shown and is not found again", async (t) => {
  const site = await legislatureStandIn(t, [
    bill300(),
    {
      id: 9410,
      code: "PS0410",
      kind: "Proyecto del Senado",
      title: "Para declarar la semana de la Ley de Huertos Comunitarios de Villa Inventada.",
      filed: "11/24/2026",
      events: [{ name: "Radicado", date: "11/24/2026" }],
    },
  ]);
  const dismissed = watchFileFollowing300(HOUR) as Record<string, unknown>;
  dismissed.notices = [
    { bill: "P. del S. 410", page: "https://sutra.oslpr.org/medidas/9410", title: "Para declarar la semana de la Ley de Huertos Comunitarios de Villa Inventada.", foundOn: "2026-11-25", dismissed: true },
  ];
  const { tool, library } = await toolWith(t, site, dismissed);
  await checkNow(tool);
  assert.ok(!(await readerPage(tool)).includes("P. del S. 410"));
  const file = JSON.parse(await readFile(join(library, "watch", "huertos.json"), "utf8"));
  assert.equal(file.notices.length, 1);
  assert.equal(file.notices[0].dismissed, true);
  assert.ok(!site.requests.includes("/medidas/9410"), "a dismissed measure's page is not read");
});

test("a measure with a very long title still appears as a notice, and the watch's file stays readable", async (t) => {
  const long = `Para enmendar la Ley de Huertos Comunitarios de Villa Inventada, ${"a fin de disponer sobre los huertos, ".repeat(150)}y para otros fines.`;
  assert.ok(long.length > 4000);
  const site = await legislatureStandIn(t, [{ id: 9500, code: "PC0500", kind: "Proyecto de la Cámara", title: long, filed: "11/02/2026", events: [{ name: "Radicado", date: "11/02/2026" }] }]);
  const { tool } = await toolWith(t, site, watchFileFollowing300(HOUR));
  await checkNow(tool);
  const page = await readerPage(tool);
  assert.doesNotMatch(watchLinesOf(page), /could not be read/);
  assert.match(page, /data-bill="P\. de la C\. 500"/);
  assert.ok(statusOf(cardOf(page, "huertos 4-A")) !== undefined);
});

test("a page that no longer shows a bill sent to the Governor is a failed read, and the bill keeps its flag", async (t) => {
  // P. del S. 202 is entered by hand in the fixture, with no stage: awaiting signature. Its page, as the stand-in serves it, shows no event sending it to the Governor.
  const site = await legislatureStandIn(t, [
    {
      id: 9202,
      code: "PS0202",
      kind: "Proyecto del Senado",
      title: "Para enmendar los Artículos 4-A y 5 de la Ley de Huertos Comunitarios de Villa Inventada.",
      filed: "02/02/2026",
      events: [{ name: "Radicado", date: "02/02/2026" }, { name: "Recibido por la Oficina del Ejecutivo", date: "10/01/2026" }],
    },
    {
      id: 9101,
      code: "PC0101",
      kind: "Proyecto de la Cámara",
      title: "Para enmendar el Artículo 4-A de la Ley de Huertos Comunitarios de Villa Inventada.",
      filed: "01/12/2026",
      events: [{ name: "Radicado", date: "01/12/2026" }, { name: "Enviado a la Gobernadora", date: "11/10/2026" }],
    },
  ]);
  const { tool, library } = await toolWith(t, site);
  await checkNow(tool);
  const page = await readerPage(tool);
  assert.match(watchLinesOf(page), /failed: .*P\. del S\. 202 is entered as sent to the Governor, but its page, https:\/\/sutra\.oslpr\.org\/medidas\/9202, shows no event sending it there, so it was left as entered\./);
  assert.ok(statusOf(cardOf(page, "huertos 5"))?.detail.includes("Bill awaiting signature P. del S. 202"));
  assert.equal((await watchFileOf(library)).amendmentsCheckedThrough, "2026-11-20");
});

test("a vetoed bill is read again, and flagged when the veto is overridden and it becomes law", async (t) => {
  const measure = bill300();
  measure.events.push({ name: "Enviado a la Gobernadora", date: "11/20/2026" }, { name: "Veto Expreso", date: "11/25/2026" });
  const site = await legislatureStandIn(t, [measure]);
  const { tool } = await toolWith(t, site, watchFileFollowing300(HOUR));
  await checkNow(tool);
  assert.equal(statusOf(cardOf(await readerPage(tool), "huertos 5"))?.mark, "clear", "a vetoed bill flags nothing");

  measure.events.push({ name: "Ley 9-2026", date: "11/27/2026" });
  await checkNow(tool);
  assert.equal(statusOf(cardOf(await readerPage(tool), "huertos 5"))?.mark, "new-law");
});

test("each search result keeps its own number and title, whatever attributes its link carries", async (t) => {
  // Codex review, round 1, finding 1: a link with another attribute was passed over, and the result before it took its title.
  const site = await legislatureStandIn(t, [
    bill300(),
    {
      id: 9410,
      code: "PS0410",
      kind: "Proyecto del Senado",
      title: "Para añadir un Artículo 6-A a la Ley de Huertos Comunitarios de Villa Inventada.",
      filed: "11/24/2026",
      events: [{ name: "Radicado", date: "11/24/2026" }],
    },
  ]);
  site.linkAttributes.set(9410, `class="result"`);
  const followingNothing = { ...watchFileFollowing300(HOUR), pendingBills: [] };
  const { tool, library } = await toolWith(t, site, followingNothing);
  await checkNow(tool);
  const file = JSON.parse(await readFile(join(library, "watch", "huertos.json"), "utf8"));
  const titles = Object.fromEntries(file.notices.map((n: { bill: string; title: string }) => [n.bill, n.title]));
  assert.deepEqual(titles, {
    "P. de la C. 300": "Para enmendar el Artículo 5 de la Ley de Huertos Comunitarios de Villa Inventada, a fin de aclarar quién otorga los permisos.",
    "P. del S. 410": "Para añadir un Artículo 6-A a la Ley de Huertos Comunitarios de Villa Inventada.",
  });
});

test("an event whose date the watch cannot read fails the check, and the bill and the date are left as they were", async (t) => {
  // Codex review, round 1, finding 2: the law's event was dropped for its date, and the check passed with the bill only sent to the Governor.
  const measure = bill300();
  measure.events.push({ name: "Enviado a la Gobernadora", date: "11/20/2026" }, { name: "Ley 7-2026", date: "2026-11-27" });
  const site = await legislatureStandIn(t, [measure]);
  const { tool, library } = await toolWith(t, site, watchFileFollowing300(HOUR));
  await checkNow(tool);
  const page = await readerPage(tool);
  assert.match(watchLinesOf(page), /failed: https:\/\/sutra\.oslpr\.org\/medidas\/9300: the event “Ley 7-2026” has no date the watch can read/);
  assert.equal((await watchFileOf(library)).amendmentsCheckedThrough, "2026-11-20");
  const file = JSON.parse(await readFile(join(library, "watch", "huertos.json"), "utf8"));
  assert.equal(file.pendingBills[0].stage, "in the legislature", "the bill is left as it was");
});

test("a search result whose link the watch cannot read fails the search, instead of being passed over", async (t) => {
  const site = await legislatureStandIn(t, [
    bill300(),
    { id: 9410, code: "PS0410", kind: "Proyecto del Senado", title: "Para enmendar la Ley de Huertos Comunitarios de Villa Inventada.", filed: "11/24/2026", events: [{ name: "Radicado", date: "11/24/2026" }] },
  ]);
  site.linkAddresses.set(9410, "https://sutra.oslpr.org/medidas/9410");
  const { tool, library } = await toolWith(t, site, { ...watchFileFollowing300(HOUR), pendingBills: [] });
  await checkNow(tool);
  assert.match(watchLinesOf(await readerPage(tool)), /failed: the search for “Huertos Comunitarios”: the search page links to 2 measures' pages, and only 1 of the links are results the watch can read\./);
  assert.equal((await watchFileOf(library)).amendmentsCheckedThrough, "2026-11-20");
});

test("an event that names a law the watch cannot read fails the check, and the bill is left as it was", async (t) => {
  const measure = bill300();
  measure.events.push({ name: "Enviado a la Gobernadora", date: "11/20/2026" }, { name: "Ley Núm. 7 de 2026", date: "11/27/2026" });
  const site = await legislatureStandIn(t, [measure]);
  const { tool, library } = await toolWith(t, site, watchFileFollowing300(HOUR));
  await checkNow(tool);
  assert.match(watchLinesOf(await readerPage(tool)), /failed: https:\/\/sutra\.oslpr\.org\/medidas\/9300: the event “Ley Núm\. 7 de 2026” names a law, and the watch cannot read its number/);
  const file = JSON.parse(await readFile(join(library, "watch", "huertos.json"), "utf8"));
  assert.equal(file.pendingBills[0].stage, "in the legislature");
  assert.equal(file.amendmentsCheckedThrough, "2026-11-20");
});

test("a search that sends the same full page again fails the check, instead of passing as read to the end", async (t) => {
  // Codex review, round 1, finding 3: a site that ignores the page asked for would hide every measure after the first page.
  const many: StandInMeasure[] = Array.from({ length: 60 }, (_, i) => ({
    id: 9600 + i,
    code: `PC${String(600 + i).padStart(4, "0")}`,
    kind: "Proyecto de la Cámara",
    title: `Para enmendar la Ley de Huertos Comunitarios de Villa Inventada, sobre el huerto número ${i + 1}.`,
    filed: "10/01/2026",
    events: [{ name: "Radicado", date: "10/01/2026" }],
  }));
  const site = await legislatureStandIn(t, many);
  site.ignoresPage = true;
  const { tool, library } = await toolWith(t, site, { ...watchFileFollowing300(HOUR), pendingBills: [] });
  await checkNow(tool);
  assert.match(watchLinesOf(await readerPage(tool)), /failed: the search for “Huertos Comunitarios”: page 2 of the search lists measures already listed/);
  assert.equal((await watchFileOf(library)).amendmentsCheckedThrough, "2026-11-20");
});

test("a search whose site lists fewer measures to a page than asked for is still read to the page that lists nothing", async (t) => {
  const many: StandInMeasure[] = Array.from({ length: 60 }, (_, i) => ({
    id: 9600 + i,
    code: `PC${String(600 + i).padStart(4, "0")}`,
    kind: "Proyecto de la Cámara",
    title: `Para enmendar la Ley de Huertos Comunitarios de Villa Inventada, sobre el huerto número ${i + 1}.`,
    filed: "10/01/2026",
    events: [{ name: "Radicado", date: "10/01/2026" }],
  }));
  const site = await legislatureStandIn(t, many);
  site.perPage = 25;
  const { tool, library } = await toolWith(t, site, { ...watchFileFollowing300(HOUR), pendingBills: [] });
  await checkNow(tool);
  assert.ok(site.requests.some((r) => r.startsWith("/medidas?") && r.endsWith("page=4")), site.requests.join("\n"));
  assert.equal((await watchFileOf(library)).amendmentsCheckedThrough, todayHere());
  assert.ok(site.requests.includes("/medidas/9659"), "the last measure, on the third page, is read");
});

test("a later search page cut short, with no results and no count of them, fails the check instead of ending the list", async (t) => {
  // Codex adversarial review: a page that stops after its filter form lists nothing, as the page past the last does.
  const many: StandInMeasure[] = Array.from({ length: 60 }, (_, i) => ({
    id: 9600 + i,
    code: `PC${String(600 + i).padStart(4, "0")}`,
    kind: "Proyecto de la Cámara",
    title: `Para enmendar la Ley de Huertos Comunitarios de Villa Inventada, sobre el huerto número ${i + 1}.`,
    filed: "10/01/2026",
    events: [{ name: "Radicado", date: "10/01/2026" }],
  }));
  const site = await legislatureStandIn(t, many);
  site.cutShort.add(2);
  const { tool, library } = await toolWith(t, site, { ...watchFileFollowing300(HOUR), pendingBills: [] });
  await checkNow(tool);
  assert.match(watchLinesOf(await readerPage(tool)), /failed: the search for “Huertos Comunitarios”: page 2 of the search lists nothing, and does not say that the 50 measures already listed are all it found/);
  assert.equal((await watchFileOf(library)).amendmentsCheckedThrough, "2026-11-20");
});

test("a check whose outcome cannot be written to the watch's file still tells the Reader it failed, for each body of law", { skip: process.getuid?.() === 0 && "a read-only folder does not stop root from writing" }, async (t) => {
  // Codex review, round 1, finding 4: a failed write was only logged, and the Reader went on showing the check before.
  const site = await legislatureStandIn(t, [bill300()]);
  const { tool, library } = await toolWith(t, site, watchFileFollowing300(HOUR));
  const folder = join(library, "watch");
  await chmod(folder, 0o555);
  t.after(() => chmod(folder, 0o755));
  await checkNow(tool);
  const page = await readerPage(tool);
  assert.match(watchLinesOf(page), /The last check of the legislature's record, at .*, failed: what it found could not be written to the watch's file: .*The “checked through” date was left where it was\./);
  // riego is read on its own page (issue #58).
  const riegoPage = await (await fetch(new URL("/?body=riego", tool.url))).text();
  const riego = visibleText(/<section\b[^>]*data-body-of-law="riego"[^>]*>([\s\S]*?)<article\b/.exec(riegoPage)?.[1] ?? "");
  assert.match(riego, /failed: what it found could not be written to the watch's file/);
  assert.match(watchLinesOf(page), /Amendments checked through 2026-11-20 ?\./);
});

test("a newly found measure whose page turns out to be another measure's takes no stage from it, and the check fails until its own page is read", async (t) => {
  // Codex review, round 2: P. de la C. 300 was recorded as Ley 7-2026, the law another measure's page named, and the date advanced.
  const site = await legislatureStandIn(t, [bill300()]);
  site.wrongPages.set(9300, {
    id: 9410,
    code: "PS0410",
    kind: "Proyecto del Senado",
    title: "Para enmendar la Ley de Huertos Comunitarios de Villa Inventada.",
    filed: "02/02/2026",
    events: [{ name: "Radicado", date: "02/02/2026" }, { name: "Enviado a la Gobernadora", date: "11/20/2026" }, { name: "Ley 7-2026", date: "11/27/2026" }],
  });
  const { tool, library } = await toolWith(t, site, { ...watchFileFollowing300(HOUR), pendingBills: [] });
  await checkNow(tool);
  assert.match(watchLinesOf(await readerPage(tool)), /failed: https:\/\/sutra\.oslpr\.org\/medidas\/9300 is the page of P\. del S\. 410, not of P\. de la C\. 300\./);
  let file = JSON.parse(await readFile(join(library, "watch", "huertos.json"), "utf8"));
  assert.equal(file.notices.length, 1);
  assert.equal(file.notices[0].bill, "P. de la C. 300");
  assert.equal(file.notices[0].stage, undefined, "the notice takes no stage from another measure's page");
  assert.equal(file.notices[0].becameLaw, undefined);
  assert.equal(file.amendmentsCheckedThrough, "2026-11-20");

  site.wrongPages.clear();
  await checkNow(tool);
  file = JSON.parse(await readFile(join(library, "watch", "huertos.json"), "utf8"));
  assert.equal(file.notices.length, 1);
  assert.equal(file.notices[0].stage, "in the legislature");
  assert.equal(file.notices[0].becameLaw, undefined);
  assert.equal(file.amendmentsCheckedThrough, todayHere());
});

test("a notice of a kind of measure the watch does not name keeps the legislature's number, and its page is read again on the next check", async (t) => {
  const site = await legislatureStandIn(t, [
    {
      id: 9700,
      code: "RS0012",
      kind: "Resolución del Senado",
      title: "Para ordenar un estudio sobre la Ley de Huertos Comunitarios de Villa Inventada.",
      filed: "11/03/2026",
      events: [{ name: "Radicado", date: "11/03/2026" }],
    },
  ]);
  // No check runs on opening the Reader, so the page is read by the two presses alone.
  const { tool, library } = await toolWith(t, site, { ...watchFileFollowing300(HOUR), pendingBills: [] }, riegoCheckedAnHourAgo());
  await checkNow(tool);
  await checkNow(tool);
  const file = JSON.parse(await readFile(join(library, "watch", "huertos.json"), "utf8"));
  assert.deepEqual(
    file.notices.map((n: { bill: string; stage?: string }) => [n.bill, n.stage]),
    [["RS0012", "in the legislature"]],
  );
  assert.equal(file.lastCheck.failed, undefined, file.lastCheck.failed);
  assert.equal(file.amendmentsCheckedThrough, todayHere());
  assert.equal(site.requests.filter((r) => r === "/medidas/9700").length, 2);
});

test("a bill whose number the watch cannot compare with its page takes no stage from it, and the check says how to write the number", async (t) => {
  const measure = bill300();
  measure.events.push({ name: "Enviado a la Gobernadora", date: "11/20/2026" });
  const site = await legislatureStandIn(t, [measure]);
  const unreadable = watchFileFollowing300(HOUR) as { pendingBills: Record<string, unknown>[] };
  unreadable.pendingBills[0].bill = "Sustitutivo al P. de la C. 300";
  const { tool, library } = await toolWith(t, site, unreadable);
  await checkNow(tool);
  const page = await readerPage(tool);
  assert.match(
    watchLinesOf(page),
    /failed: Sustitutivo al P\. de la C\. 300 is not a measure's number the watch can compare with its page, https:\/\/sutra\.oslpr\.org\/medidas\/9300, so where it stands was not read from it\. Write its "bill" as the legislature prints it, such as "P\. de la C\. 887", or as the legislature's site numbers it, such as "PC0887"\./,
  );
  const file = JSON.parse(await readFile(join(library, "watch", "huertos.json"), "utf8"));
  assert.equal(file.pendingBills[0].stage, "in the legislature", "the bill is left as entered");
  assert.equal(file.amendmentsCheckedThrough, "2026-11-20");
});

test("a law the lawyer has signed into the amendment register no longer carries the watch's flag", async (t) => {
  const site = await legislatureStandIn(t, []);
  const enacted = watchFileFollowing300(HOUR) as { pendingBills: Record<string, unknown>[] };
  // Ley 12-2024 is in the fixture's signed register for huertos.
  Object.assign(enacted.pendingBills[0], { stage: "law", sentToGovernor: "2024-03-01", becameLaw: { law: "Ley 12-2024", on: "2024-03-20" } });
  const { tool } = await toolWith(t, site, enacted);
  const status = statusOf(cardOf(await readerPage(tool), "huertos 5"));
  assert.ok(!status?.detail.includes("P. de la C. 300"), status?.detail);
});

test("a definition refused after the tool started fails the check of its body of law alone; every other body of law is still checked", async (t) => {
  // Standards review of #85: the watch read every definition at once, so one refused definition stopped the check of all.
  const site = await legislatureStandIn(t, [bill300()]);
  const { tool, library } = await toolWith(t, site, watchFileFollowing300(HOUR), riegoCheckedAnHourAgo());
  await changeDefinition(library, "huertos", (d) => (objectIn(d.provision, "provision").colour = "verde"));

  await checkNow(tool);
  const lines = watchLinesOf(await readerPage(tool));
  assert.match(lines, /failed: its definition is refused: definition\.json is refused: "provision\.colour" is a field the schema does not know\./u);
  assert.match(lines, /Amendments checked through 2026-11-20 ?\./);
  const riego = JSON.parse(await readFile(join(library, "watch", "riego.json"), "utf8"));
  assert.equal(riego.lastCheck.failed, undefined, "riego was checked");
  assert.equal(riego.amendmentsCheckedThrough, todayHere());
});
