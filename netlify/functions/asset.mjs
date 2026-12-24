// My Garage's photo store.
// GET    /_blob/:id            -> the image (ids are random 32-hex, so img tags work without the key)
// POST   /api/asset            -> body is the image bytes, content-type set; returns { id }
// DELETE /api/asset?id=...     -> removes it
import { getStore } from "@netlify/blobs";
import { json, whoIs, users, month } from "../lib/my-garage.mjs";
import { withCors } from "../lib/my-garage.mjs";

export const config = { path: ["/_blob/:id", "/api/asset"] };

const files = () => getStore({ name: "my-garage-assets", consistency: "strong" });
const OK_ID = /^[0-9a-f]{32}$/;
const MAX = 6 * 1024 * 1024;

export default withCors(async (req, context) => {
  const url = new URL(req.url);
  const s = files();
  if (url.pathname.startsWith("/_blob/")) {
    const id = decodeURIComponent(context.params.id || "");
    if (!OK_ID.test(id)) return new Response("Not found", { status: 404 });
    const r = await s.getWithMetadata(id, { type: "arrayBuffer" });
    if (!r) return new Response("Not found", { status: 404 });
    return new Response(r.data, { headers: { "content-type": (r.metadata && r.metadata.type) || "image/jpeg", "cache-control": "public, max-age=31536000, immutable", "access-control-allow-origin": "*" } });
  }
  const user = await whoIs(req);
  if (!user) return json({ error: "Not allowed." }, 403);
  if (req.method === "POST") {
    const type = (req.headers.get("content-type") || "image/jpeg").split(";")[0].trim();
    if (!/^image\/(jpeg|png|webp|gif|heic|heif|avif)$/.test(type)) return json({ error: "Images only." }, 415);
    const buf = await req.arrayBuffer();
    if (!buf.byteLength || buf.byteLength > MAX) return json({ error: "Photo is empty or over 6 MB." }, 413);
    if (!user.owner) { // App Store sign-ups: 150 photos a month, so storage can't be run up
      const rec = await users().get("user/" + user.id, { type: "json" });
      if (rec && rec.public) {
        const tally = "up/" + user.id + "/" + month(), n = ((await users().get(tally, { type: "json" })) || {}).n || 0;
        if (n >= 150) return json({ error: "That's this month's photo limit. It resets on the 1st." }, 429);
        await users().setJSON(tally, { n: n + 1 });
      }
    }
    const id = crypto.randomUUID().replace(/-/g, "");
    await s.set(id, buf, { metadata: { type, owner: user.id, at: new Date().toISOString() } });
    return json({ id, url: "/_blob/" + id });
  }
  if (req.method === "DELETE") {
    const id = url.searchParams.get("id") || "";
    if (!OK_ID.test(id)) return json({ error: "Bad id." }, 400);
    // a photo can only be removed by whoever added it (photos from before friends existed are Kris's)
    const m = await s.getMetadata(id);
    const mine = m && ((m.metadata && m.metadata.owner) || "owner") === user.id;
    if (m && !mine) return json({ error: "Not your photo." }, 403);
    await s.delete(id);
    return json({ ok: true });
  }
  return json({ error: "Method not allowed." }, 405);
});
