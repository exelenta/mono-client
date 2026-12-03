const API  = "https://tracks.monochrome.st";
const SITE = "https://monochrome.st";
const INFO_HOSTS = ["https://tracks.monochrome.st", "https://data.monochrome.st"];
const PL_HOSTS = ["https://tracks.monochrome.st", "https://data.monochrome.st"];
const JSON_TTL = 300;
const AUDIO_TTL = 604800;

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "Range, Content-Type",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Access-Control-Expose-Headers": "Content-Length, Content-Range, Accept-Ranges",
};

export default {
  async fetch(req, env, ctx) {
    const url = new URL(req.url);
    if (!url.pathname.startsWith("/api/")) return env.ASSETS.fetch(req);
    if (url.pathname === "/api/health") return json({ ok: true, ts: Date.now() });

    if (req.method === "OPTIONS") return new Response(null, { headers: CORS });
    if (req.method !== "GET") return json({ error: "METHOD" }, 405);

    const path = url.pathname.slice(4);
    const isAudio = path.startsWith("/track/");
    const range = req.headers.get("Range");
    const cache = caches.default;
    const key = new Request(url.toString(), req);

    if (!range) {
      const hit = await cache.match(key);
      if (hit) return new Response(hit.body, { status: hit.status, headers: patch(hit.headers, isAudio) });
    }

    let up;
    try {
      up = await handle(path, url.search, range, 2);
    } catch (e) {
      return json({ error: "UPSTREAM", detail: String(e) }, 502);
    }
    if (up.status >= 500) return json({ error: "UPSTREAM", status: up.status }, 502);

    const headers = patch(up.headers, isAudio);
    if (!range && up.ok) {
      headers.set("Cache-Control", `public, max-age=${isAudio ? AUDIO_TTL : JSON_TTL}`);
      ctx.waitUntil(cache.put(key, new Response(up.clone().body, { status: 200, headers })));
    }
    return new Response(up.body, { status: up.status, headers });
  },
};

async function handle(path, search, range, retries) {
if (path.startsWith("/pl/")) {
    const id = path.slice(4);
    for (const host of PL_HOSTS) {
      for (const p of [`/playlist/${id}`, `/playlist/?id=${id}`]) {
        try {
          const r = await fetch(host + p, { headers: base() });
          if (!r.ok) continue;
          const d = await r.json();
          const list = d.tracks || d.items || [];
          if (list.length) {
            return json({ playlistId: id, trackIds: list.map((t) => String(t.trackId || t.id)), count: list.length, source: host + p });
          }
        } catch {}
      }
    }
    const html = await fetch(`${SITE}/playlist/${id}`, { headers: base() }).then((r) => r.text());
    const ids = [...new Set((html.match(/trackId\\?"\s*:\s*\\?"?(\d{17,20})/g) || []).map((m) => m.replace(/\D/g, "")))];
    return json({ playlistId: id, trackIds: ids, count: ids.length, source: "html" });
  }

  if (path.startsWith("/info/")) {
    const id = (url_search_id(path) || "").trim();
    if (!id) return json({ error: "ID" }, 400);
    for (const host of INFO_HOSTS) {
      try {
        const r = await fetch(`${host}/info/?id=${id}`, { headers: base() });
        if (r.ok) return json(await r.json());
      } catch {}
    }
    return json({ error: "NOT_FOUND" }, 404);
  }
  const h = base();
  if (range) h.set("Range", range);
  const res = await fetch(`${API}${path}${search}`, { headers: h });
  if (res.status >= 500 && retries > 0) {
    await new Promise((r) => setTimeout(r, 400));
    return handle(path, search, range, retries - 1);
  }
  return res;
}

function base() {
  return {
    Origin: "https://monochrome.st",
    Referer: "https://monochrome.st/",
    "User-Agent": "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 mono-client/1.0",
    Accept: "*/*",
  };
}

function patch(src, isAudio) {
  const h = new Headers(src);
  for (const [k, v] of Object.entries(CORS)) h.set(k, v);
  h.delete("x-content-type-options");
  h.delete("content-security-policy");
  h.set("Accept-Ranges", "bytes");
  const ct = h.get("content-type") || "";
  if (isAudio || ct.includes("octet-stream")) h.set("Content-Type", "audio/flac");
  else if (!ct.includes("json")) h.set("Content-Type", "application/json");
  return h;
}

const json = (o, status = 200) =>
  new Response(JSON.stringify(o), { status, headers: { ...CORS, "Content-Type": "application/json" } });

const url_search_id = (p) => p.split("/").pop();