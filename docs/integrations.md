# Integrations page (self-service) — design

Status: **design, not built.** Agreed 2026-11-28. Both instances get it. Jackie will set up Nova's integrations herself from Nova's
web page, and Rai ORBIT's from ORBIT's. Neither of them should need a shell on the host. Rai can send a link that opens one
integration directly.

## What the owner sees

A new owner-only page at `/#integrations`, plus one view per integration at `/#integrations/<name>`. The per-integration view
is the link Rai sends: Nova's calendar is `http://<host>:8792/#integrations/calendar`. As with every owner page, anyone who is
not the instance's owner (Tailscale login) gets the usual fallback.

Each integration shows:

| Part | Content |
| --- | --- |
| State | Connected, not connected, error (with the reason), or managed on the server |
| What it lets the bot do | In plain words, e.g. "read your calendar; cannot add or change events" |
| What it never does | e.g. "never sends email; replies are saved as drafts" |
| Controls | Connect, Test, Change, Disconnect |
| Last activity | Last successful use or check, and the last error |

## The integrations

| Integration | The owner provides | Test shows | First version can |
| --- | --- | --- | --- |
| **Calendar** | Google Calendar's "Secret address in iCal format" | The next 3 events | Read only |
| **Email** | Gmail address and an app password | Inbox and draft counts | Read and search; save drafts; never send |
| **Clients** | CSV upload (Pixieset Studio Manager → Contacts → Export) | Row count, columns found, a 3-row preview | Search and organize; never sends |
| **Discord** | Bot token, channel id, owner's Discord user id | Bot name and channel name (the same check as `curl /channels/<id>`) | The existing Discord channel |
| **ChatGPT** | The existing "Sign in with ChatGPT" flow, moved here | Model live | Unchanged |
| **OpenRouter fallback** | API key, model, caps, and the opening spend for ledger provisioning (`docs/openrouter-ledger-integrity.md`) | "Armed" line and key limit | Unchanged; provisioning happens in the UI instead of by file |
| **Vault** | Repo URL and a fine-grained token | Clone commit and note count | Unchanged |
| **Location** | Home area (persona `homeArea` until changed) | — | Later: orbit#196–198 |

## Secrets

- Typed into a write-only field and sent once over the existing owner-checked, same-origin POST. They are never shown again;
  the page shows "set (…last 4)" and when it was set.
- Stored by the service in `<state>/integrations/<name>.json`: 0600, under the instance's own DynamicUser state directory. So
  Nova's secrets are never readable by ORBIT, and the reverse. The disk is not encrypted beyond that, same as the ChatGPT
  token today.
- Never sent to the model, written to logs, put in notifications, or included in `/status`.
- **Precedence.** A systemd credential (`/etc/credstore/<id>.<name>`) installed by an admin wins, and the page shows the
  integration as "managed on the server" (read-only). Everything set up so far keeps working. To move an integration to
  self-service, delete the file on the host.
- A change takes effect without a restart: the integration's port reloads its configuration.

## Safety

- Owner only. Every route uses the existing policy port (`integrations.view`, `integrations.change`) and the cross-site
  refusal.
- Connect and Change validate first, then test; nothing is saved unless the test passes. Disconnect asks for confirmation and
  deletes the stored secret.
- Every change is recorded in the instance's audit log and posted as a notification in its channel (who, when, which
  integration, connected or disconnected; never the secret).
- Content the bot reads through an integration (email bodies, calendar entries, CSV cells) is untrusted data, never
  instructions, as with vault excerpts.
- Client data stays on the server (`<state>/clients/`). It is never written to the vault repo or GitHub.
- Sending email, SMS, social posts and calendar changes are Phase 3. Each will need an explicit "allow sending" switch here,
  plus per-action confirmation, as the brand plan's levels 2 and 3 describe.

## Build order (one small step each)

1. Integrations page: a list built from `/status`, per-integration views and deep links. Shows the existing integrations
   read-only ("managed on the server").
2. Calendar: self-service connect and test, plus the reader and tools (`calendar_upcoming`, `calendar_search`).
3. Email: Gmail IMAP read, search and drafts.
4. Clients: CSV upload and tools.
5. Move ChatGPT sign-in, OpenRouter provisioning, Discord and the vault into the page.

Tracking: DragonflyAI-sh/orbit (backlog issue "Integrations page").
