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
// Buttons (docs/a2ui.md, "Result actions"): an email result may carry "Show" and "Mark as read" buttons. A button only names the
// result and the messages (the same reference the page's own result renderer sends); the interface that draws it maps the event to
// the existing owner-only routes (/email/show, /email/mark-read), where the server finds the result again in the stored
// conversation and pins the ids to it (src/email-results.ts pinAction). So a button can never reach a message the result did not
// show, and marking as read still goes through the confirmation policy. Buttons are added only when the caller says which stored
// message the result is on (`ref`) and the result's own capabilities allow the action. Drafting a reply needs a text field, which
// the catalog does not have yet: it stays with the page's own renderer.
export const EMAIL_SHOW = "email_show";
export const EMAIL_MARK_READ = "email_mark_read";
// Where a result is: the conversation ("assistant" or "thread:<id>") and the stored reply it belongs to.
export type ResultRef = { conversation: string; message: string };

const sid = (prefix: string, key: string) => `${prefix}_${key.replace(/[^0-9a-zA-Z]/g, "_").slice(0, 60)}`;

type Press = { label: string; name: string; context: Record<string, unknown> };
function builder(surfaceId: string) {
  const out: A2uiComponent[] = [];
  const kids: string[] = [];
  let n = 0;
  const add = (c: Omit<A2uiComponent, "id">, prefix: string): string => {
    const id = `${prefix}_${n++}`;
    out.push({ id, ...c } as A2uiComponent);
    return id;
  };
  const row = (buttons: Press[]): string =>
    add({ component: "Row", justify: "start", children: buttons.map((x) => add({ component: "Button", child: add({ component: "Text", text: x.label }, "bl"), variant: "borderless", action: { event: { name: x.name, context: x.context } } }, "b")) }, "actions");
  return {
    text(value: string, variant?: "caption") {
      if (value) kids.push(add({ component: "Text", text: value, ...(variant ? { variant } : {}) }, "t"));
    },
    // A list of rows; each row is a line and, optionally, small supporting text under it.
    rows(rows: { line: string; sub?: string; buttons?: Press[] }[]) {
      if (!rows.length) return;
      const ids = rows.map((r) => {
        const a = add({ component: "Text", text: r.line }, "r");
        const b = r.sub ? add({ component: "Text", text: r.sub, variant: "caption" }, "s") : undefined;
        const c = r.buttons?.length ? row(r.buttons) : undefined;
        return add({ component: "Column", children: [a, ...(b ? [b] : []), ...(c ? [c] : [])] }, "row");
      });
      kids.push(add({ component: "List", children: ids, direction: "vertical" }, "list"));
    },
    buttons(buttons: Press[]) {
      if (buttons.length) kids.push(row(buttons));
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

export function emailSurface(r: EmailResult, ref?: ResultRef): A2uiMessage {
  // "mail", not "email": a surface id is not a tool name and must not read like one (a result key can be "list0").
  const b = builder(sid("mail", r.key));
  // What every button of this result carries: which stored result it is. Never present for a result read from another account.
  const at = ref && !r.stale ? { conversation: ref.conversation, message: ref.message, result: r.key, account: r.account } : undefined;
  const itemButtons = (i: EmailResult["items"][number]): Press[] =>
    at
      ? [
          ...(r.capabilities.show ? [{ label: "Show", name: EMAIL_SHOW, context: { ...at, id: i.id } }] : []),
          ...(r.capabilities.markRead && i.unread ? [{ label: "Mark as read", name: EMAIL_MARK_READ, context: { ...at, ids: [i.id], scope: "one" } }] : []),
        ]
      : [];
  const n = r.grouped?.messages ?? r.total ?? r.items.length;
  b.text(`### ${r.kind === "message" ? "Email" : count(n, "email")}`);
  if (r.query) b.text(`Search: ${plain(r.query)}`, "caption");
  if (r.stale) b.text("Read from an account that is not the one connected now, so there are no links or actions.");
  if (r.grouped) {
    b.rows(r.grouped.groups.map((g) => ({ line: `**${plain(g.name)}**: ${g.count}`, sub: gmail(g.gmail) || undefined })));
    if (r.grouped.untagged) b.text(`${count(r.grouped.untagged, "email")} without one of your labels.`, "caption");
    if (r.grouped.unknown) b.text(`${count(r.grouped.unknown, "email")} whose labels were not read.`, "caption");
  } else {
    b.rows(r.items.map((i) => ({ line: `${i.unread ? "● " : ""}**${plain(i.subject || "(no subject)")}**`, sub: dot(plain(i.from), plain(i.when), gmail(i.gmail)), buttons: itemButtons(i) })));
    if (typeof r.total === "number" && r.total > r.items.length) b.text(`${r.items.length} of ${r.total} shown.`, "caption");
  }
  if (at && r.kind === "group" && r.capabilities.markRead && r.unreadIds?.length) {
    const n = r.unreadIds.length;
    b.buttons([{ label: `Mark ${n} ${r.grouped ? "" : "shown "}unread as read`, name: EMAIL_MARK_READ, context: { ...at, ids: [...r.unreadIds], scope: "unread" } }]);
    b.text("Only the unread emails in this result; nothing else in the mailbox.", "caption");
  }
  if (r.search?.url) b.text(gmail(r.search, "Open this search in Gmail"), "caption");
  b.text(plain(r.untrusted), "caption");
  return b.done();
}

// One message opened with "Show" (the /email/show answer), as a surface: its headers, its text as plain text, and what it is.
export function messageSurface(m: { id: string; from?: string; to?: string; cc?: string; date?: string; subject?: string; unread?: boolean; text?: string; attachments?: unknown[]; truncated?: unknown }, untrusted: string): A2uiMessage {
  const b = builder(sid("message", m.id));
  b.text(`### ${plain(m.subject || "(no subject)")}`);
  b.text(`${m.unread ? "Still unread: showing it did not mark it read. " : ""}Plain text only; nothing from the message is loaded.`, "caption");
  b.rows([["From", m.from], ["To", m.to], ["Cc", m.cc], ["Date", m.date]].filter((x): x is [string, string] => typeof x[1] === "string" && x[1] !== "").map(([k, v]) => ({ line: `**${k}:** ${plain(v)}` })));
  b.text(plain(m.text || "(no readable text)"));
  const files = (m.attachments ?? []).map((a) => (a && typeof a === "object" && typeof (a as { name?: unknown }).name === "string" ? (a as { name: string }).name : String(a)));
  if (files.length) b.text(`Attachments (not opened): ${plain(files.join(", "))}`, "caption");
  if (m.truncated) b.text(plain(String(m.truncated)), "caption");
  b.text(plain(untrusted), "caption");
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
