# ChatDeepSeek bridge (DSH host bundle)

Loopback-only HTTP listener (default `http://127.0.0.1:52723`, configured by `port`)
for the companion Chrome extension in `../chrome-extension`. The target is the
Session currently open in the DSH main view, reported by the bundle's browser
half, not a value from the static config.

## Routes

All JSON routes require `x-dsh-bridge-token`; browser calls must also come from an
allowed `Origin`. `OPTIONS` is a CORS preflight only: it needs an allowed origin, a
known route, the route's method, and only `content-type` / `x-dsh-bridge-token` in
`Access-Control-Request-Headers`.

- `GET /chatdeepseek-bridge/status` — returns **200** with `{ok:true, ready:true,
  session, ...}` only when the listener is listening, a current Session is
  reported, that Session exists and is not archived, and `sessionController.list`
  succeeded. Otherwise returns **503** with `ready:false`; `session.id` is `null`
  when no main-view Session has been reported. With `?clientRequestId=<uuid>` it adds
  `delivery: {clientRequestId, state: 'unknown'|'pending'|'accepted'}`.
- `POST /chatdeepseek-bridge/handoff` — JSON body:
  `{clientRequestId: "<uuid>", text: "<non-empty>", title?, source?}`. Only `text`
  is sent to the Session. Returns `{ok:true, sessionId, title, clientRequestId}`.
  The same `clientRequestId` and text replays the stored success without calling
  `prompt` again; the same id with different text is 409. The request id is also
  passed as DSH's `requestId`.
- `POST /chatdeepseek-bridge/activate` — activates the running DSH window using
  `open -b com.deepseek.dsh` on macOS, `WScript.Shell.AppActivate` on Windows, or
  `wmctrl -a` on Linux.

The browser half (`client.js`) separately calls the owner-authenticated,
same-origin DSH route `POST /chatdeepseek-bridge/active-session` with
`{sessionId: "<id>" | null}`. It reads the Session retained by `mainView` from
the DSH Session list and reports changes automatically. This internal route is
not part of the token-protected loopback listener and is not called by the
Chrome extension.

Errors: 400 for empty/invalid input, 401 for a bad token, 403 for a forbidden
Origin/Host or preflight, 409 for no current Session, a missing/archived Session,
or an idempotency conflict, 413 for a body over `maxBodyBytes`, 502 for an
upstream prompt/activate failure, 503 for a not-ready status. A prompt failure includes
`deliveryUnknown:true`; the extension then checks status instead of blindly retrying.

## Idempotency

The host keeps accepted and in-flight `clientRequestId` UUIDs in memory for
10 minutes. The first request performs the Session check and `prompt`; concurrent
duplicates await the same in-flight promise. A rejected attempt is removed so the
same id can be retried, while an accepted id returns the same response. Entries are
not persisted and expire by TTL. `GET /status?clientRequestId=…` is the safe way to
resolve an unknown delivery.

## Handoff audit log

Every request that reaches `/handoff` (after Origin, Host and token checks) emits one
structured `ctx.logger.info` record: `ts` (ISO-8601 UTC), `clientRequestId` (normalized
UUID or `null`), `sessionId`, `result` (`accepted` | `duplicate` | `rejected`) and
`reason` (`queued`, `already-accepted`, or an error code such as `empty-text` or
`prompt-failed`). The prompt text and token are never included. The record goes to the
normal DSH logger; there is no separate tamper-evident audit store, and source URL/client
IP are not part of the agreed fields.

## Settings (`cordis.patch.yml` of this bundle)

| Key | Default | Meaning |
| --- | --- | --- |
| `token` | — | Shared secret; must equal the token in chrome.storage.local. |
| `maxBodyBytes` | `1000000` | Request-body ceiling (integer, 1…10 000 000). |
| `port` | `52723` | Loopback listener port (integer, 1…65535). |
| `allowedOrigins` | `[]` | Exact Chrome-extension origins; only `chrome-extension://<32-char-id>` is accepted. |

`token` must be random 64+ hex characters with at least 10 distinct hex digits
(≥32 bytes). Generate with `openssl rand -hex 32`. The token is a local secret:
do not publish it or commit it to a public repository. The extension has no token
in `config.js`; its stored value lives in `chrome.storage.local`. Keep both in sync
while rotating. The endpoint must be `http://127.0.0.1:<port>` or
`http://localhost:<port>`.

`sessionId` is no longer a setting. The main-view Session reported by the DSH
browser half is used, and the legacy field in an old config is ignored.

## Behaviour

1. Receives JSON with `text` and a `clientRequestId` UUID. `title`/`source` are
   accepted but ignored; the text is never wrapped with instructions or URLs.
2. Validates Host, Origin (when present), token, input and size.
3. Resolves the currently reported main-view Session without creating, resuming,
   renaming or reconfiguring it; rejects no Session, a missing Session or an
   archived Session with 409.
4. Submits exactly the received text with `mode: 'queue'`.
5. Stores the successful result under the idempotency key for 10 minutes and
   returns it (including on retries).

The listener binds `127.0.0.1` only. It checks the socket's remote address, the
`Host` header (to block DNS rebinding) and, for browser requests, an exact Origin
allowlist. It never answers with `Access-Control-Allow-Origin: *`.

## Tests

From the repository root run `./scripts/test.sh` (or `npm test` when Node is in
PATH). The suite starts real loopback servers for the HTTP cases and uses jsdom
fixtures for Shadow DOM, `isTrusted`, `.ds-message` / `.ds-virtual-list` extraction
and the audit log; HTML fixtures live in `../scripts/html-fixtures/`. The suite has
29 passing tests on the current 1.5.0 slice.
