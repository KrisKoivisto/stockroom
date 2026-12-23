// Fetches a My Garage photo for the page that's being filled. Pages can't always reach My Garage themselves
// (their own security rules block it), so the extension does the fetch and hands the bytes over.
chrome.runtime.onMessage.addListener((msg, sender, send) => {
  if (!msg || msg.type !== "my-garage-photo" || !/^https:\/\/(garage-kk\.netlify\.app|my-garage\.kriskoivisto\.com)\/_blob\/[0-9a-f]{32}$/.test(String(msg.url))) return;
  (async () => {
    try {
      const r = await fetch(msg.url);
      if (!r.ok) throw new Error("photo " + r.status);
      const buf = new Uint8Array(await r.arrayBuffer());
      let bin = "";
      for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode.apply(null, buf.subarray(i, i + 0x8000));
      send({ ok: true, type: (r.headers.get("content-type") || "image/jpeg").split(";")[0], b64: btoa(bin) });
    } catch (e) { send({ ok: false }); }
  })();
  return true; // the answer comes later
});
