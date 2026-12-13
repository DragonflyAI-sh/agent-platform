import { A2UI_BASIC_CATALOG, A2UI_VERSION, plain, type A2uiComponent, type A2uiMessage } from "./a2ui.ts";
import { mdLink } from "./a2ui-catalog.ts";
import type { CalendarItem, CalendarLink, CalendarResult } from "./calendar-results.ts";
import type { EmailResult, GmailLink, LabelsAdded } from "./email-results.ts";

// A2UI surfaces for the typed results a reply carries (docs/a2ui.md, "Results"): email results, the labels a reply added, and
// calendar results. Each is built from the same typed result the page draws (src/email-results.ts, src/calendar-results.ts), which
// comes from ORBIT's stored tool calls, never from model text. Values from mail and calendars are other people's text: every one is
// written through `plain`, so it is shown literally and can never become markup or a link. The only links are the ones the typed
// result already carries (built by ORBIT for the connected account).
//
// A result surface has no buttons: the actions the page offers on a result (pin, draft a reply, mark as read) stay on the page for
// now, and a surface never widens what any interface can do.

const sid = (prefix: string, key: string) => `${prefix}_${key.replace(/[^0-9a-zA-Z]/g, "_").slice(0, 60)}`;

function builder(surfaceId: string) {
  const out: A2uiComponent[] = [];
  const kids: string[] = [];
  let n = 0;
  const add = (c: Omit<A2uiComponent, "id">, prefix: string): string => {
    const id = `${prefix}_${n++}`;
    out.push({ id, ...c } as A2uiComponent);
    return id;
  };
  return {
    text(value: string, variant?: "caption") {
      if (value) kids.push(add({ component: "Text", text: value, ...(variant ? { variant } : {}) }, "t"));
    },
    // A list of rows; each row is a line and, optionally, small supporting text under it.
    rows(rows: { line: string; sub?: string }[]) {
      if (!rows.length) return;
      const ids = rows.map((r) => {
        const a = add({ component: "Text", text: r.line }, "r");
        const b = r.sub ? add({ component: "Text", text: r.sub, variant: "caption" }, "s") : undefined;
        return add({ component: "Column", children: b ? [a, b] : [a] }, "row");
      });
      kids.push(add({ component: "List", children: ids, direction: "vertical" }, "list"));
    },
    done(): A2uiMessage {
      out.push({ id: "body", component: "Column", children: kids }, { id: "root", component: "Card", child: "body" });
      return { version: A2UI_VERSION, createSurface: { surfaceId, catalogId: A2UI_BASIC_CATALOG, components: out } };
    },
  };
}

const gmail = (l: GmailLink | undefined, label = "Open in Gmail") => (l?.url ? mdLink(label, l.url) : "");
const cal = (l: CalendarLink | undefined) => (l?.url ? mdLink(l.label, l.url) : "");
const dot = (...parts: (string | undefined | false)[]) => parts.filter(Boolean).join(" · ");
const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export function emailSurface(r: EmailResult): A2uiMessage {
  const b = builder(sid("email", r.key));
  const n = r.grouped?.messages ?? r.total ?? r.items.length;
  b.text(`### ${r.kind === "message" ? "Email" : count(n, "email")}`);
  if (r.query) b.text(`Search: ${plain(r.query)}`, "caption");
  if (r.stale) b.text("Read from an account that is not the one connected now, so there are no links or actions.");
  if (r.grouped) {
    b.rows(r.grouped.groups.map((g) => ({ line: `**${plain(g.name)}**: ${g.count}`, sub: gmail(g.gmail) || undefined })));
    if (r.grouped.untagged) b.text(`${count(r.grouped.untagged, "email")} without one of your labels.`, "caption");
    if (r.grouped.unknown) b.text(`${count(r.grouped.unknown, "email")} whose labels were not read.`, "caption");
  } else {
    b.rows(r.items.map((i) => ({ line: `${i.unread ? "● " : ""}**${plain(i.subject || "(no subject)")}**`, sub: dot(plain(i.from), plain(i.when), gmail(i.gmail)) })));
    if (typeof r.total === "number" && r.total > r.items.length) b.text(`${r.items.length} of ${r.total} shown.`, "caption");
  }
  if (r.search?.url) b.text(gmail(r.search, "Open this search in Gmail"), "caption");
  b.text(plain(r.untrusted), "caption");
  return b.done();
}

export function labelsAddedSurface(l: LabelsAdded, key: string): A2uiMessage {
  const b = builder(sid("labels", key));
  b.text("### Labels added");
  b.text(`Added to ${l.processed && l.processed > l.messages ? `${l.messages} of ${count(l.processed, "email")}` : count(l.messages, "email")}.`);
  b.rows(l.labels.map((x) => ({ line: `**${plain(x.name)}**${typeof x.count === "number" ? `: ${x.count}` : ""}`, sub: gmail(x.gmail) || undefined })));
  if (l.note) b.text(plain(l.note), "caption");
  return b.done();
}

const itemRow = (i: CalendarItem) => ({
  line: `${plain(i.time)}: **${plain(i.title || "(no title)")}**`,
  sub: dot(i.calendar && plain(i.calendar), i.location && plain(i.location), i.recurring && "repeats", i.busy === "free" ? "free" : i.busy === "tentative" && "tentative", i.overlaps && "overlaps another event", i.disconnected && "calendar not connected now", cal(i.link)) || undefined,
});

export function calendarSurface(r: CalendarResult): A2uiMessage {
  const b = builder(sid("calendar", r.key));
  b.text(`### ${plain(r.heading)}`);
  if (r.window || r.query) b.text(dot(r.window && plain(r.window), r.query && `Search: ${plain(r.query)}`), "caption");
  if (r.summary) b.text(plain(r.summary));
  for (const note of r.notices) b.text(`**Heads up:** ${plain(note)}`);
  if (r.empty) b.text(plain(r.empty));
  for (const d of r.days ?? []) {
    b.text(`**${plain(d.heading)}**${d.link?.url ? ` ${cal(d.link)}` : ""}`);
    b.rows(d.items.map(itemRow));
  }
  if (r.slots?.length) {
    if (r.availability) b.text(r.availability === "confirmed" ? "Free in every calendar that was read." : "Apparently free: not every calendar could be read.", "caption");
    b.rows(r.slots.map((s) => ({ line: `**${plain(s.heading)}**: ${plain(s.time)}`, sub: cal(s.link) || undefined })));
  }
  if (r.plan) {
    const p = r.plan;
    b.text(`**${plain(p.title)}**`);
    b.rows([
      { line: plain(p.when) },
      { line: `Calendar: ${plain(p.calendar)}` },
      ...(p.guests.length ? [{ line: `Guests: ${plain(p.guests.join(", "))}` }] : []),
      ...(p.location ? [{ line: `Where: ${plain(p.location)}` }] : []),
    ]);
    for (const c of p.conflicts) b.text(`**Heads up:** ${plain(c)}`);
    b.text(dot("Not saved to the calendar.", plain(p.invitations), cal(p.handoff)), "caption");
  }
  if (r.link?.url) b.text(cal(r.link), "caption");
  b.text(plain(r.untrusted), "caption");
  return b.done();
}
