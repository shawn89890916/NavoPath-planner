# NavoPath calendar subscription

NavoPath publishes a private, read-only iCalendar feed from the existing Cloudflare Worker. The feed contains scheduled timeline blocks, calendar events, and incomplete task deadlines that do not already have a timeline block.

## Deploy

1. Apply `supabase/migrations/20260719153000_calendar_feed_tokens.sql` to the linked Supabase project.
2. Deploy `mcp-worker` with its existing `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` secrets.
3. Deploy the main web application. If it uses a non-default Worker URL, set `VITE_MCP_ENDPOINT` to the Worker `/mcp` endpoint before building.

The raw subscription token is generated in the browser. Supabase stores only its SHA-256 digest. Replacing the link revokes the previous active token for that user.

## Subscribe

1. Sign in to NavoPath.
2. Open **Settings → Advanced → Calendar & Integrations → Calendar**.
3. Select **Create subscription link**.
4. Copy the HTTPS link and paste it into **Add Subscription Calendar** on iPhone or the equivalent URL subscription option in another calendar client.

New NavoPath links use `https://navopath.com/calendar/…`. To switch an existing link from the default Worker hostname, change only the hostname to `navopath.com` and keep the complete `/calendar/` path, including the token and `.ics` suffix.

Calendar subscriptions are read-only. Changes made in Apple Calendar or Notion Calendar do not update NavoPath, and calendar clients decide when to refresh remote feeds.


## Apple Calendar two-way sync

1. Sign in to NavoPath on the web. Go to **Settings → Calendar & Integrations → Calendar** and generate a CalDAV password.
2. On iPhone, open **Settings → Apps → Calendar → Calendar Accounts → Add Account → Add Other Account → CalDAV Account**.
3. Enter the server **navopath.com**, the generated username and password, and a description such as **NavoPath**.
4. When creating or editing an event in Apple Calendar, select the **NavoPath** calendar. NavoPath uses the time zone shown when the account password is generated.

CalDAV syncs NavoPath tasks and their active timeline schedules in both directions:

- Each active scheduled block is a separate writable event. Moving or resizing one in Apple Calendar changes only that block. Editing its title or notes updates the parent task. Other schedules, the task's deadline, subtasks, project and execution history are preserved.
- An incomplete task with no active schedule appears as an all-day event on its planned date, otherwise its due date, otherwise its creation date in the account time zone. Giving it a time in Apple Calendar creates a timeline block on the same task.
- Deleting a scheduled event in Apple Calendar cancels that block and keeps the task. If it was the last schedule, the task appears as an all-day event. Deleting an unscheduled all-day task or a whole recurring series deletes the task. Completing or deleting a task in NavoPath removes its writable calendar events.
- Existing CalDAV account credentials and Apple-created event identities continue to work. New events created in the **NavoPath** calendar become ordinary NavoPath tasks.
- Supported recurring tasks appear as one series. Invitations, recurrence exceptions and adding recurrence to an individual timeline block are outside this sync. Completed execution history and legacy course blocks remain available through the separate read-only subscription.

The writable calendar reads the cloud workspace, so NavoPath must be signed in and its local changes must finish syncing. Apple Calendar controls its own refresh timing; this is not an instant push connection. Events in other iCloud calendars are not imported. If the full read-only subscription is also enabled, turn off that subscription's display in Apple Calendar to avoid seeing the same schedules twice.

The CalDAV password is dedicated to calendar access and shown only when generated. Revoke it in NavoPath to disconnect all devices that use it.

## Super Productivity timeline history

Open Settings → Connections → Super Productivity (or Add connection). Install or enable the official NavoPath plugin from this page, download the companion SP plugin if needed, and use the existing pairing and first-import controls. Existing pairs do not require re-pairing. The optional history section copies a read-only link and guides manual SP calendar setup. No remote subscription status is inferred.
SP's native task timeline only selects incomplete tasks with one timed slot per task. Keep the NavoPath Sync plugin connected for two-way task and active schedule changes. To display completed execution records, returned-unfinished records and additional blocks, add a separate read-only iCalendar source in SP:

1. Use your existing NavoPath calendar subscription URL (or create one only if none exists).
2. Use **Copy history subscription link** in the Super Productivity connection at any time while the subscription is active. It retrieves a stable, history-only signed capability; the original subscription remains valid and its raw token is never recovered. Legacy links formed by replacing `.ics` with `-history.ics` continue to work.
3. In Super Productivity, add an iCalendar calendar integration with that URL. Leave automatic task import disabled. Do not subscribe to the full NavoPath feed as well, which would duplicate active slots.

The history feed has a stable UID per recorded block, excludes cancelled records and the primary incomplete-task timed slot already mirrored by the plugin, and does not contain task notes. Calendar events are read-only; completion and execution history stay in NavoPath. SP determines its display range and polling frequency. Revoking or replacing the existing calendar token revokes both feeds. Rotating the Worker's service credential also invalidates derived history links; copy a new one if that occurs.

The Connections overview lists verified app credentials or installed sync plugins, without claiming remote calendar subscriptions are active. Use Advanced connections → Shared calendar subscription to manage regular links; replacing or revoking a shared subscription also invalidates its history links. SP pairing and conflict management are available in the SP connection; history setup is optional.
