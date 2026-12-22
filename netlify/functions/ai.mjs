// My Garage's photo ID: sends the item photos + the app's prompt to Claude and returns one JSON object.
// POST /api/ai  { prompt, images: [{ media_type, data(base64) }] }  -> { result } | { error, code }
// Env: ANTHROPIC_API_KEY, GARAGE_KEY
import Anthropic from "@anthropic-ai/sdk";
import { json, whoIs, env, users, month } from "../lib/my-garage.mjs";
import { withCors } from "../lib/my-garage.mjs";

export const config = { path: "/api/ai" };

const MODEL = "claude-opus-5-5";
const TYPES = new Set(["image/jpeg", "image/png", "image/webp", "image/gif"]);

function firstJSON(text) {
  const s = text.indexOf("{"), e = text.lastIndexOf("}");
  if (s < 0 || e <= s) return null;
  try { return JSON.parse(text.slice(s, e + 1)); } catch { return null; }
}

export default withCors(async req => {
  const user = await whoIs(req);
  if (!user) return json({ error: "Not allowed.", code: "forbidden" }, 403);
  // App Store sign-ups get a small monthly allowance each, and all of them together share one, so the Claude bill has a ceiling.
  const rec = user.owner ? null : await users().get("user/" + user.id, { type: "json" });
  const pub = !!(rec && rec.public);
  const CAP = pub ? Number(env("AI_CAP_PUBLIC") || 5) : Number(env("AI_CAP") || 60), tally = "ai/" + user.id + "/" + month();
  const ALL = Number(env("AI_CAP_ALL") || 100), allTally = "ai-all/" + month();
  const all = pub ? (((await users().get(allTally, { type: "json" })) || {}).n || 0) : 0;
  const used = user.owner ? 0 : (((await users().get(tally, { type: "json" })) || {}).n || 0);
  if (req.method === "GET") return json({ ready: !!env("ANTHROPIC_API_KEY"), used, cap: user.owner ? null : CAP });
  if (req.method !== "POST") return json({ error: "Method not allowed." }, 405);
  if (!env("ANTHROPIC_API_KEY")) return json({ error: "Photo ID isn't set up yet.", code: "not_configured" }, 503);
  const body = await req.json().catch(() => ({}));
  const prompt = String(body.prompt || "").slice(0, 20000);
  if (!prompt) return json({ error: "Missing prompt." }, 400);
  const images = (Array.isArray(body.images) ? body.images : []).filter(i => i && TYPES.has(i.media_type) && typeof i.data === "string").slice(0, 4);

  if (!user.owner && used >= CAP) return json({ error: "That's this month's Claude write-ups used up. They reset on the 1st.", code: "rate_limited", reason: "month_cap" }, 429);
  if (pub && all >= ALL) return json({ error: "Claude write-ups are used up for this month. They reset on the 1st.", code: "rate_limited", reason: "month_cap" }, 429);
  if (pub) await users().setJSON(allTally, { n: all + 1, at: new Date().toISOString() });
  if (!user.owner) await users().setJSON(tally, { n: used + 1, at: new Date().toISOString() });

  const client = new Anthropic({ apiKey: env("ANTHROPIC_API_KEY") });
  try {
    const msg = await client.beta.messages.create({
      model: MODEL,
      max_tokens: pub ? 4000 : 16000,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      output_config: { effort: "low" },
      system: "You identify secondhand items for a reseller and price them. Reply with one JSON object only, no prose, no code fences.",
      messages: [{ role: "user", content: [
        ...images.map(i => ({ type: "image", source: { type: "base64", media_type: i.media_type, data: i.data } })),
        { type: "text", text: prompt },
      ] }],
    });
    if (msg.stop_reason === "refusal") return json({ error: "Claude wouldn't look at this one.", code: "refusal" }, 422);
    const text = msg.content.filter(b => b.type === "text").map(b => b.text).join("");
    const result = firstJSON(text);
    if (!result || typeof result !== "object" || Array.isArray(result)) return json({ error: "Claude's answer wasn't readable.", code: "invalid_json" }, 502);
    return json({ result });
  } catch (e) {
    if (e instanceof Anthropic.RateLimitError) return json({ error: "Too many requests. Try again in a minute.", code: "rate_limited" }, 429);
    if (e instanceof Anthropic.AuthenticationError) return json({ error: "The Claude API key is wrong.", code: "not_configured" }, 503);
    if (e instanceof Anthropic.APIError) return json({ error: "Claude had a problem: " + e.message, code: "upstream" }, 502);
    return json({ error: e.message, code: "network" }, 502);
  }
});
