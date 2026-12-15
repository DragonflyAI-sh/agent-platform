import { after, test } from "node:test";
import { createRequire } from "node:module";
import { call } from "./threads-fixture.ts";
import { stack } from "./tasks-fixture.ts";
import { playwrightReady } from "./helpers/browser.ts";

/* eslint-disable @typescript-eslint/no-explicit-any */
const playwright: any = playwrightReady(createRequire(import.meta.url));
let browser: any;
after(async () => { await browser?.close(); });
const CREATE = { title: "Garden sensor CSV", goal: "A weekly CSV of synthetic garden sensor readings is produced by a tested exporter.", acceptance: ["The exporter writes one row per sensor per day"], project: "example/garden" };

test("repro", async () => {
  browser = await playwright.chromium.launch();
  const x = stack();
  const t = (await x.assistantTool("task_create", CREATE)).result.task;
  x.d.ctl.taskSteps.push({ calls: [call("task_request", { kind: "clarification", text: "Which week counts as the first week?" }, "p1"), call("task_set_next_action", { text: "Wait for an answer" }, "p2")], reply: "I need more info." });
  await x.api(`/tasks/${t.id}/turn`, "POST", { rev: t.rev });
  await x.settled(t.id);
  const base = await x.api("/status").then(() => `http://127.0.0.1:${(x.server.address() as { port: number }).port}`);
  const page = await browser.newPage({ viewport: { width: 900, height: 700 } });
  page.on("response", async (r: any) => { if (r.request().method() === "POST") console.log("POST", r.url().replace(base, ""), r.status(), (await r.text().catch(() => "")).slice(0, 300)); });
  page.on("pageerror", (e: any) => console.log("PAGEERROR", e.message));
  await page.goto(`${base}${t.session.link}`);
  await page.waitForFunction(() => document.querySelector("#log .banner.task"));
  const snap = async (label: string) => console.log(label, JSON.stringify(await page.evaluate(() => ({ banner: [...document.querySelectorAll("#log .banner.task > *")].map((n) => `${n.tagName}${(n as any).disabled ? "[disabled]" : ""}:${n.textContent}`), status: document.getElementById("tstatus")!.textContent }))), "rev", x.tasks.get(t.id)!.rev);
  await snap("LOADED");
  // The Assistant looks at the task between the page load and the click (its turn sees the request).
  const seen = await x.assistantTool("task_update", { id: t.id, rev: x.tasks.get(t.id)!.rev, nextAction: "Ask Rai which week" });
  await page.waitForTimeout(11000); await snap("AFTER a poll");
  console.log("assistant inspect ok", seen.ok, "rev now", x.tasks.get(t.id)!.rev);
  for (const name of ["Allow automatic follow-up", "Stop automatic follow-up", "Run one turn", "Pause"]) {
    const b = await page.$(`#log .banner.task button:has-text('${name}')`);
    if (!b) { console.log("NO BUTTON", name); continue; }
    if (name === "Run one turn") x.d.ctl.taskSteps.push({ calls: [], reply: "Still waiting for an answer." });
    await b.click();
    await page.waitForTimeout(700);
    await snap(`AFTER ${name}`);
    if (name === "Run one turn") { await x.settled(t.id); await page.waitForTimeout(12000); await snap("12s AFTER turn"); }
  }
  await page.close();
});
