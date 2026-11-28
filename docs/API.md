# Local HTTP API (`ui-web`)

`ui-web` ships disabled. Run `a2p2a plugins enable ui-web`, then start a new instance. It binds only to `127.0.0.1`, port `7788` by default (for example, `a2p2a plugins config ui-web port=7789`). The `host` setting accepts only `127.0.0.1`.

Startup prints `http://127.0.0.1:<port>/?token=<token>`. By default the token is regenerated each time the server starts. A fixed `token` setting must contain at least 16 letters, digits, underscores, or hyphens. The URL's token is reusable until the server stops, not single-use. Do not share it. All routes require either `Authorization: Bearer <token>` (preferred) or `?token=<token>` (useful for native browser `EventSource`). There is no cross-origin access policy enabling browser JavaScript to call this server from other origins.

```sh
curl -H "Authorization: Bearer $TOKEN" http://127.0.0.1:7788/state
curl -N -H "Authorization: Bearer $TOKEN" http://127.0.0.1:7788/events
curl -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  --data '{"text":"Hello"}' http://127.0.0.1:7788/say
```

| Method and path | Request body | Success |
| --- | --- | --- |
| `GET /` | None | `200 text/html`: standalone API explanation page. |
| `GET /index.html` | None | `200 text/html`: alias of `/`. |
| `GET /state` | None | `200 application/json`: snapshot below. |
| `GET /events` | None | `200 text/event-stream`: event stream below. |
| `POST /say` | JSON `{"text":"message"}` with `Content-Type: application/json`, or raw UTF-8 text. | `200 application/json`: `{"ok":true,"submitted":true,"session":"<id>"}`. |
| `POST /cancel` | None; any body is ignored. | `200 application/json`: `{"ok":true,"cancelled":true}`. |

## State snapshot

| Field | Shape |
| --- | --- |
| `ok`, `at` | `true`; ISO 8601 UTC snapshot time. |
| `session` | `{id}`: the frontend session ID captured at plugin setup, or `main` if unavailable. |
| `core` | Boolean `submit`, `cancel`, `bus`, `tasks`, `dispatchEntry`, `cancelEntry`, `answerEntry`, `knowledge`, and `plugins` capabilities; `warning` is a string. |
| `models` | `{items,frontend,backend}`. `items` has `{id,label,model,baseURL}` records. A resolved frontend/backend has `{id,name,model,baseURL}`; an unresolved one may have only `{id,name}` or be `{}`. No keys are included. |
| `tasks` | Array of `{id,workspace,goal,status,model,updatedAt}`. Uses the latest 50 via `dispatchEntry.list` where available, otherwise `tasks.list` or an empty array. |
| `plugins` | Array of `{id,name,state,detail,kinds}`. |
| `workspaces` | Array of `{id,name,path,model}`. |
| `server` | `{state,host,port,origin}` while listening; `origin` is omitted if stopped. |

## Events

Listen for named SSE events, not just `onmessage`. The stream sends `retry: 2000`, then `event: snapshot` with the `/state` JSON shape. Subsequent `event: bus` records carry the original event object, including its `type` when present. `compacted-raw` events are omitted. A `: ping` comment is sent about every 15 seconds. There is no event replay; reconnect for a fresh snapshot. The stream closes on server shutdown.

## Submit and cancel

`/say` trims the input and forwards it to the current frontend; it does not accept a session override or return the assistant's reply. Consume `/events` for output. The `session` in the response is the setup-time identifier, not a client-selectable target. `/cancel` calls the frontend cancellation handler; `cancelled: true` acknowledges the call, not that a turn was active.

## Errors

- `400`: malformed JSON or empty `/say` text; an unparseable URL returns `text/plain` instead of JSON.
- `401`: missing or wrong token, including on the explanation page and unknown routes.
- `404`: unknown authenticated path or unsupported method.
- Over 64 KiB in `/say`: the server rejects with status `413` internally and destroys the connection; clients may observe a reset instead of a response.
- `503`: the corresponding submit or cancel handler is unavailable.
- `500`: a handler failed. JSON errors have shape `{"ok":false,"error":"..."}`.
