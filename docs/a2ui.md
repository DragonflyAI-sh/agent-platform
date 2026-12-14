# One description, every surface (A2UI)

Anything structured that the assistant shows you (a card that waits for your answer, a card that already ran, email results, calendar results) is described once, on the server, as an [A2UI](https://github.com/a2ui-project/a2ui) v1.0 surface. The web page, the mobile and desktop apps and the Discord channel are renderers of that same description. They do not each decide what a card says.

Code: `src/a2ui-catalog.ts` (the catalog, the check, the block list), `src/a2ui.ts` (card surfaces), `src/result-surfaces.ts` (result surfaces), `src/web/a2ui.js` (the page's renderer, used by the apps too), `src/discord-a2ui.ts` and `src/channel-cards.ts` (the channel's renderer). Tests: `test/a2ui-catalog.test.ts`, `test/discord-cards.test.ts`.

## The catalog

A surface may use only these components. `checkSurface` refuses anything else, and a refused surface is not drawn at all (never half-drawn).

| Component | Properties | Meaning |
| --- | --- | --- |
| `Card` | `child` | The frame; always the root |
| `Column` | `children` | Vertical group |
| `Row` | `children`, `justify` | Horizontal group (the button row) |
| `List` | `children`, `direction`, `collapsed` | Rows. `collapsed` asks the renderer to fold it away where it can |
| `Text` | `text`, `variant` | Markdown, but only `### heading`, `**bold**`, backslash escapes and `[label](https://…)` links. `variant: "caption"` is small supporting text |
| `Divider` | | A rule between parts |
| `Button` | `child` (its `Text` label), `variant`, `action` | Raises one named event with a context |

Inside a `List`, a `Column` of two `Text`s whose first is a caption is a detail row: a label and its value. A list made only of detail rows is folded away as "Details" on the page; any other list (a result's rows) is shown as it is.

Pictures are not in the catalog yet, so photo galleries are still drawn by the page alone.

## How renderers stay the same

- **One block list.** `blocksOf(surface)` turns a surface into an ordered list of blocks (heading, text, caption, detail, divider) plus its buttons. The channel renderer draws from that list. The page's renderer walks the same components in the same order.
- **A conformance test.** `test/a2ui-catalog.test.ts` builds every surface the server can produce (each card kind, waiting and settled, and each kind of result), checks it against the catalog, and draws it with both renderers. It fails if the page and the channel do not show the same words in the same order, or do not offer exactly the same buttons.
- **Other people's text is literal.** Values from mail, calendars and records are escaped when the surface is built, so no renderer can turn a subject line into bold text or a link. The only links are the ones the server built (Gmail and Google Calendar addresses for the connected account), and only `https`.

## What each surface draws

| | Web page and apps | Discord |
| --- | --- | --- |
| Card waiting for your answer | The card with its two buttons | The same text, whole, with the same two buttons, for the kinds a channel may confirm (docs/discord.md). Other kinds are counted with a link to the web app |
| Card that already ran, or was refused or cancelled | The card, details folded away | One message after the reply: title, sentence and what happened; no details, no buttons |
| Card answered on another surface | Redrawn at the next refresh | Its message is rewritten at once with the stored outcome, and its buttons are removed |
| Email results, labels added, calendar results | By default, the page's own result renderers. With `?results=a2ui` (once per browser; `?results=classic` goes back), the surfaces, with their Show and Mark as read buttons. The surfaces are in every reply's view as `surfaces` either way | One message per result after the reply, from the surface. No actions |
| Photo galleries | Drawn by the page | Not shown |

## Result actions

An email result's surface carries buttons when the result allows them: **Show** on each message, **Mark as read** on each unread message, and one **Mark N unread as read** for a search result.

- A button carries only a reference: the conversation, the stored reply, the result, the account, and the message ids. Nothing else.
- The page maps the two events to the routes its own result renderer already uses (`email_show` to `POST /email/show`, `email_mark_read` to `POST /email/mark-read`). Those routes are owner-only, find the result again in the stored conversation and pin the ids to it, so a button cannot reach a message the result did not show or another account. Marking as read still goes through the confirmation policy and its card.
- **Show** answers with the message as a surface too (`surface` in the `/email/show` answer): headers, the text as plain text, and a line saying it is other people's writing. It has no buttons and never marks the message read.
- A result read from an account that is no longer the connected one has no buttons.
- Discord draws the same results without their buttons for now.

Not expressible as a surface yet, so only in the page's own renderers: **Draft reply** (it needs a text field, which the catalog does not have) and editing a proposed calendar event. This is why drawing results from surfaces is opt-in on the page.

## Rules that do not change with the renderer

- **One action path.** A button on any surface sends only the card's id and confirm or cancel. The server decides from its own stored card and digest (`decideProposal`); nothing in a surface or a Discord message carries authority.
- **Policy is applied before rendering.** Which cards a viewer may see (admin-only execution cards, settled Gmail label-change cards) and which a channel may confirm are decided on the server. A renderer never receives what it may not show.
- **Whole or no buttons.** A card that does not fit a Discord message in full gets no buttons there. You never confirm from a surface something you could not read on it.
- **Degrade by rule.** A result longer than one Discord message is cut at a row boundary and ends with "More in the web app."; nothing is cut mid-row.

## Not done yet

- The web page draws results from surfaces only when asked (`?results=a2ui`). Making that the default needs a text field in the catalog (for Draft reply and for editing a proposed event). Until then a result has two descriptions (typed data for the page's default renderers, a surface for everything else) built from the same typed result.
- Result actions in Discord, and photo galleries anywhere but the page.
- A Discord card whose proposal expires keeps its buttons until someone presses one (the press then says it expired).
- Discord's container layout components are not used; surfaces are drawn as message text and buttons, which is what the confirmation flow has been tested with.
