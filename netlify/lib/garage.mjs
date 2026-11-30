// Shared bits for Garage's own backend (the standalone app at garage-kk.netlify.app).
export const env = k => (process.env[k] || "").trim();
export const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });
export function authed(req) {
  const key = req.headers.get("x-garage-key") || new URL(req.url).searchParams.get("key") || "";
  return !!env("GARAGE_KEY") && key === env("GARAGE_KEY");
}
