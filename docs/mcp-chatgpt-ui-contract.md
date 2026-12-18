# ChatGPT self-service UI activation

The control at **Settings → Connections → MCP** is uses OAuth rather than a device token. It remains absent until a deployment deliberately configures all three Vite build variables:

| Variable | Use |
|---|---|
| `VITE_CHATGPT_MCP_RESOURCE_URL` | The verified canonical HTTPS MCP URL (`/mcp`). The server may use the same address for device tokens and ChatGPT OAuth, without granting either token type the other mode’s permissions. |
| `VITE_CHATGPT_MCP_MANAGEMENT_URL` | Verified first-party browser management page (`/app/mcp/manage`). |
| `VITE_CHATGPT_MCP_AUTH_ORIGIN` | Exact eligible first-party authentication origin. This must match the workspace backend and the management issuer's account population. |

Never configure with invitation addresses. Activate publicly only after canonical routing, one-consent owner-only grants, authorized task/schedule operations, and device-token coexistence are verified. No public host, nonce, app login, or flag is embedded in this change. The browser can only call the authenticated management routes on its exact current website origin; desktop opens the first-party management page in the external browser and never shares its desktop session with it. A disabled route or ineligible account does not expose a working setup button.

`GET /mcp-connect/status` returns `{enabled, authorized}` for the session owner. `authorized` means the authorization server issued an active grant, not that ChatGPT's current session is connected. `POST /mcp-connect/disconnect` revokes that owner's grant. The client never supplies an account ID or task data, follows no redirects, and rechecks server state after revoke. ChatGPT’s approved scope lets the signed-in user view their own tasks and calendar, create one task, edit basic task fields, and schedule or move one task. It excludes deletion, bulk operations, settings and notes. `check_connection` verifies the connection; it is not a workspace read. The settings panel never requests workspace data, and this UI does not change the server’s device-token or OAuth permissions.

Navigation labels are based on the [actual ChatGPT custom MCP help](https://help.openai.com/en/articles/12584461-connecting-custom-mcp-servers-in-chatgpt) and [OAuth client documentation](https://developers.openai.com/plugins/build/auth).
