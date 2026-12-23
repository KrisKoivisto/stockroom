// My Garage's database: one JSON blob per document ("items/abc", "config/app", "trends/current", "stock/images").
// GET  /api/data            -> { rev, docs: [{ path, data, v, at }] }   (?rev=N returns { rev, same: true } when nothing changed)
// POST /api/data  { op: "set" | "update" | "delete", path, data }  -> { rev, v }
// POST /api/data  { op: "batch", writes: [...] }                   -> { rev }
import { json, whoIs, dbFor } from "../lib/my-garage.mjs";
import { withCors } from "../lib/my-garage.mjs";

export const config = { path: "/api/data" };

const OK_PATH = /^[A-Za-z0-9_\-.~:@+]{1,200}\/[A-Za-z0-9_\-.~:@+]{1,200}$/;

async function bump(s) {
  const m = (await s.get("_meta/rev", { type: "json" })) || { rev: 0 };
  const rev = (m.rev || 0) + 1;
  await s.setJSON("_meta/rev", { rev, at: new Date().toISOString() });
  return rev;
}

async function write(s, w) {
  const path = String(w.path || "");
  if (!OK_PATH.test(path) || path.startsWith("_meta/")) throw Object.assign(new Error("Bad path: " + path), { code: 400 });
  const cur = await s.get(path, { type: "json" });
  if (w.op === "delete") { await s.delete(path); return 0; }
  const data = w.data && typeof w.data === "object" && !Array.isArray(w.data) ? w.data : null;
  if (!data) throw Object.assign(new Error("Missing data for " + path), { code: 400 });
  let next;
  if (w.op === "set") next = data;
  else if (w.op === "update") {
    if (!cur) throw Object.assign(new Error("No such document: " + path), { code: 404 });
    next = { ...cur.data };
    for (const [k, val] of Object.entries(data)) {
      if (val && typeof val === "object" && val.__delete__ === true) delete next[k]; else next[k] = val;
    }
  } else throw Object.assign(new Error("Unknown op: " + w.op), { code: 400 });
  const v = ((cur && cur.v) || 0) + 1;
  await s.setJSON(path, { data: next, v, at: new Date().toISOString() });
  return v;
}

export default withCors(async req => {
  const user = await whoIs(req);
  if (!user) return json({ error: "Not allowed." }, 403);
  const s = dbFor(user);
  try {
    if (req.method === "GET") {
      const meta = (await s.get("_meta/rev", { type: "json" })) || { rev: 0 };
      const since = Number(new URL(req.url).searchParams.get("rev"));
      if (since && since === meta.rev) return json({ rev: meta.rev, same: true });
      const { blobs } = await s.list();
      const docs = [];
      await Promise.all(blobs.filter(b => !b.key.startsWith("_meta/")).map(async b => {
        const d = await s.get(b.key, { type: "json" });
        if (d) docs.push({ path: b.key, data: d.data, v: d.v, at: d.at });
      }));
      if (!user.owner) {
        // Heat and Bricks are the same list for everyone: Kris's weekly refresh, read-only here.
        const t = await dbFor({ owner: true }).get("trends/current", { type: "json" });
        const at = docs.findIndex(x => x.path === "trends/current");
        if (at >= 0) docs.splice(at, 1);
        if (t) docs.push({ path: "trends/current", data: t.data, v: t.v, at: t.at });
      }
      return json({ rev: meta.rev, docs });
    }
    if (req.method === "POST") {
      const body = await req.json();
      if (body.op === "batch") {
        const writes = Array.isArray(body.writes) ? body.writes.slice(0, 200) : [];
        for (const w of writes) await write(s, w);
        return json({ rev: await bump(s) });
      }
      const v = await write(s, body);
      return json({ rev: await bump(s), v });
    }
    return json({ error: "Method not allowed." }, 405);
  } catch (e) {
    return json({ error: e.message }, e.code || 500);
  }
});
