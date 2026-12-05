import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { after, before, test } from "node:test";
import { shellServer } from "./helpers/shell-fixture.ts";

// Notched phones in landscape (docs/web-shell.md, "Safe areas"): the header, the side panel's rail and the composer keep
// clear of the system status area and of the cutout on either side, in both landscape rotations, with every header control
// visible and tappable, the conversation scrolling and nothing overflowing sideways.
//
// What this is and is not: Playwright's Chromium on Linux, with phone-sized viewports, touch emulation and safe-area insets
// set through the DevTools protocol (Emulation.setSafeAreaInsetsOverride), so env(safe-area-inset-*) returns the values an
// iPhone reports. It is NOT iOS Safari or an installed Home Screen web app: the insets are the emulator's, there is no real
// status bar, Dynamic Island or system indicator drawn over the page, and the "status area" case below only stands in for a
// device that reports a top inset. Real-device checks are the manual checklist in docs/web-shell.md. Synthetic content from
// the scripted fake of ORBIT's routes (test/helpers/shell-fixture.ts).

/* eslint-disable @typescript-eslint/no-explicit-any */
let playwright: any;
try { playwright = createRequire(import.meta.url)("playwright"); } catch { /* skipped below */ }
const skip = playwright ? false : "Playwright is not installed here; browser safe-area checks skipped";

let chromium: any;
let overrideWhy = "";
const fixture = shellServer();
let url = "";
before(async () => {
  if (skip) return;
  url = await fixture.start();
  chromium = await playwright.chromium.launch();
  // Older Chromium builds have no safe-area override; the checks then skip rather than pass on zero insets.
  const ctx = await chromium.newContext();
  try { await (await ctx.newCDPSession(await ctx.newPage())).send("Emulation.setSafeAreaInsetsOverride", { insets: { top: 1 } }); }
  catch (e) { overrideWhy = String((e as Error).message).split("\n")[0]!; }
  await ctx.close();
});
after(async () => { await chromium?.close(); fixture.close(); });

type Insets = { top: number; right: number; bottom: number; left: number };
type Case = { name: string; width: number; height: number; insets: Insets };
// Inset values as iPhones report them in landscape (6.1" and 6.7" classes). The two rotations put the cutout on opposite
// sides; the symmetric cases are what Safari reports on its own. The status-area case reports a top inset as well.
const CASES: Case[] = [
  { name: "844x390, cutout left (rotated left)", width: 844, height: 390, insets: { top: 0, right: 0, bottom: 21, left: 47 } },
  { name: "844x390, cutout right (rotated right)", width: 844, height: 390, insets: { top: 0, right: 47, bottom: 21, left: 0 } },
  { name: "844x390, both sides (Safari)", width: 844, height: 390, insets: { top: 0, right: 47, bottom: 21, left: 47 } },
  { name: "932x430, both sides (Safari)", width: 932, height: 430, insets: { top: 0, right: 59, bottom: 21, left: 59 } },
  { name: "932x430, status area reported (installed-mode stand-in)", width: 932, height: 430, insets: { top: 24, right: 59, bottom: 21, left: 59 } },
  { name: "568x320, cutout left (smallest landscape)", width: 568, height: 320, insets: { top: 0, right: 0, bottom: 21, left: 44 } },
];

async function open(c: Case, route: string) {
  const ctx = await chromium.newContext({ viewport: { width: c.width, height: c.height }, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
  const page = await ctx.newPage();
  await (await ctx.newCDPSession(page)).send("Emulation.setSafeAreaInsetsOverride", { insets: c.insets });
  await page.goto(url + route);
  const conv = route.includes("sessions") ? "log" : "alog";
  await page.waitForFunction((id: string) => document.getElementById(id)!.querySelectorAll(".msg").length > 0, conv);
  await page.waitForTimeout(150);
  return { page, ctx, conv };
}

// Every visible header control, the rail's buttons and the composer's box and Send: where they are, how big, and whether a
// tap at their centre reaches them.
function measure(page: any, conv: string) {
  return page.evaluate((conv: string) => {
    const p = conv === "alog" ? "a" : "";
    const shown = (e: Element | null): e is HTMLElement => !!e && e.getClientRects().length > 0 && getComputedStyle(e).visibility !== "hidden";
    const box = (e: Element, name: string) => {
      const b = e.getBoundingClientRect();
      const at = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2);
      return { name, left: b.left, right: b.right, top: b.top, bottom: b.bottom, w: b.width, h: b.height, reachable: !!at && (at === e || e.contains(at)) };
    };
    const header = ["#navbtn", "#brandbtn", "#tabs a", "#sessbtn", "#integrationsbtn", "#themebtn"].flatMap((sel) =>
      [...document.querySelectorAll(`header ${sel}`)].filter(shown).map((e) => box(e, (e.id || e.textContent!.trim()) as string)));
    const rail = ["#sidetoggle", "#sidetab-status", "#sidetab-notes"].map((s) => document.querySelector(s)).filter(shown).map((e) => box(e, e.id));
    const composer = [`#${p}input`, `#${p}send`].map((s) => document.querySelector(s)).filter(shown).map((e) => box(e, e.id));
    const c = document.getElementById(conv)!;
    const before = c.scrollTop;
    c.scrollTop = 0;
    const scrolls = c.scrollHeight > c.clientHeight && c.scrollTop !== before;
    const hb = document.querySelector("header")!.getBoundingClientRect();
    const wm = document.querySelector(".brand .wordmark")!.getBoundingClientRect();
    return { vw: window.innerWidth, vh: window.innerHeight, sideways: document.documentElement.scrollWidth > window.innerWidth,
      header, rail, composer, scrolls, headerBottom: hb.bottom, headerH: hb.height, wordmark: wm.width > 20 && wm.height > 10 };
  }, conv);
}

for (const c of CASES) {
  test(`browser (${c.name}): header, rail and composer clear the status area and cutouts; controls visible and tappable`, { skip: skip || undefined }, async (t) => {
    if (overrideWhy) { t.skip(`no safe-area emulation in this Chromium: ${overrideWhy}`); return; }
    fixture.set({ exchanges: 10 });
    for (const route of ["/#assistant", "/sessions"]) {
      const { page, ctx, conv } = await open(c, route);
      const m = await measure(page, conv);
      const where = `${c.name} ${route}`;
      const { top, right, bottom, left } = c.insets;
      assert.equal(m.sideways, false, `${where}: nothing overflows sideways`);
      assert.ok(m.header.length >= 6, `${where}: the header's controls are shown (${m.header.map((h: any) => h.name)})`);
      assert.ok(m.wordmark, `${where}: the ORBIT wordmark is visible`);
      for (const h of m.header) {
        assert.ok(h.top >= top, `${where}: ${h.name} is below the status area (${h.top} < ${top})`);
        assert.ok(h.left >= left && h.right <= m.vw - right, `${where}: ${h.name} is clear of the cutouts (${h.left}..${h.right}, safe ${left}..${m.vw - right})`);
        assert.ok(h.h >= 36, `${where}: ${h.name} is touch-sized (${h.h}px tall)`);
        assert.ok(h.reachable, `${where}: a tap on ${h.name} reaches it`);
      }
      assert.ok(m.headerH <= top + 110, `${where}: the header stays compact (${m.headerH}px)`);
      assert.equal(m.rail.length, 3, `${where}: the rail shows its toggle, Status and Notifications`);
      for (const r of m.rail) {
        assert.ok(r.top >= m.headerBottom - 1 && r.right <= m.vw - right + 1 && r.left >= left, `${where}: ${r.name} is under the header and clear of the cutout (${r.left}..${r.right})`);
        assert.ok(r.reachable, `${where}: a tap on ${r.name} reaches it`);
      }
      assert.equal(m.composer.length, 2, `${where}: the message box and Send are shown`);
      for (const f of m.composer) {
        assert.ok(f.left >= left && f.right <= m.vw - right && f.bottom <= m.vh - bottom, `${where}: ${f.name} is clear of the cutouts and the home indicator (${f.left}..${f.right}, bottom ${f.bottom})`);
        assert.ok(f.reachable, `${where}: a tap on ${f.name} reaches it`);
      }
      assert.equal(m.scrolls, true, `${where}: the conversation scrolls`);
      await ctx.close();
    }
    fixture.set({ exchanges: 3 });
  });
}

// Portrait phones and desktops without insets keep the header's own padding: the safe-area terms add nothing there.
test("browser (390x844 portrait, 1280x800 desktop, no insets): the header's padding is unchanged", { skip: skip || undefined }, async () => {
  for (const [w, h, phone, padTop] of [[390, 844, true, "6px"], [1280, 800, false, "8px"]] as const) {
    const ctx = await chromium.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1, ...(phone ? { isMobile: true, hasTouch: true } : {}) });
    const page = await ctx.newPage();
    await page.goto(url + "/#assistant");
    const pad = await page.evaluate(() => getComputedStyle(document.querySelector("header")!).paddingTop);
    assert.equal(pad, padTop, `${w}x${h}: header top padding`);
    await ctx.close();
  }
});
