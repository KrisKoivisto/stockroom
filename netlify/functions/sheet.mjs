// Keeps the My Garage Log Google Sheet in step from the standalone app.
// POST /api/sheet { spreadsheetId, range, values } -> forwards to the Apps Script web app in SHEET_HOOK (see sheet-hook.gs).
// Env: SHEET_HOOK (the Apps Script /exec URL), SHEET_SECRET (same value as the script's SECRET), GARAGE_KEY
import { json, whoIs, env } from "../lib/my-garage.mjs";
import { withCors } from "../lib/my-garage.mjs";

export const config = { path: "/api/sheet" };

export default withCors(async req => {
  const user = await whoIs(req);
  if (!user) return json({ error: "Not allowed.", code: "forbidden" }, 403);
  // The My Garage Log sheet is Kris's. Friends' stashes never write to it.
  if (!user.owner) return req.method === "GET" ? json({ ready: false }) : json({ error: "Sheet sync is off for this account.", code: "not_in_manifest" }, 403);
  if (req.method === "GET") return json({ ready: !!env("SHEET_HOOK") });
  if (!env("SHEET_HOOK")) return json({ error: "Sheet sync isn't set up yet.", code: "not_in_manifest" }, 503);
  const body = await req.json().catch(() => ({}));
  if (!Array.isArray(body.values) || !body.range) return json({ error: "Missing range or values." }, 400);
  const r = await fetch(env("SHEET_HOOK"), {
    method: "POST", redirect: "follow", headers: { "content-type": "text/plain" },
    body: JSON.stringify({ secret: env("SHEET_SECRET"), spreadsheetId: body.spreadsheetId, range: body.range, values: body.values }),
  });
  const d = await r.json().catch(() => null);
  if (!r.ok || !d || !d.ok) return json({ error: (d && d.error) || "Sheet didn't take it.", code: "upstream" }, 502);
  return json({ ok: true, updated: d.updated });
});
