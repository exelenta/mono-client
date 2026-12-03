const API = "/api";
const S = {
  q: "", tab: "tracks", queue: [], idx: -1, shuffle: false, repeat: "off",
  liked: JSON.parse(localStorage.getItem("liked") || "[]"),
  recent: JSON.parse(localStorage.getItem("recent") || "[]"),
};
const $ = (s) => document.querySelector(s);
const view = $("#view"), audio = $("#audio");
const isPhone = () => matchMedia("(max-width:720px)").matches;

/* ── API ── */
async function api(path, opt) {
  const r = await fetch(API + path, opt);
  if (!r.ok) throw new Error(String(r.status));
  return r.json();
}
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const mmss = (s) => { s = Math.max(0, Math.round(s || 0)); return `${(s / 60) | 0}:${String(s % 60).padStart(2, "0")}`; };
const tid = (t) => t.trackId || t.id;

/* ── 라우터 ── */
window.addEventListener("hashchange", route);
function route() {
  const [_, kind, id] = location.hash.slice(1).split("/");
  document.querySelectorAll("nav#nav a, #tabbar a")
    .forEach((a) => a.classList.toggle("on", a.getAttribute("href") === `#/${kind || ""}`));
  if (!kind) return home();
  if (kind === "search") return search(S.q);
  if (kind === "album") return album(id);
  if (kind === "artist") return artist(id);
  if (kind === "playlist") return playlist(id);
  if (kind === "liked") return likedView();
  if (kind === "downloads") return downloadsView();
  if (kind === "settings") return settingsView();
  home();
}
$("#back").onclick = () => (history.length > 1 ? history.back() : (location.hash = "#/"));

/* ── 뷰 ── */
const SEEDS = ["new releases", "kendrick lamar", "radiohead", "lofi", "frank ocean", "daft punk"];

async function home() {
  view.innerHTML = `
    <p class="kicker">둘러보기</p>
    <div class="acts" style="margin-bottom:16px">${SEEDS.map((s) =>
      `<button class="btn" data-seed="${esc(s)}">${esc(s)}</button>`).join("")}</div>
    <div id="homefeed"><p class="empty">불러오는 중…</p></div>`;
  view.querySelectorAll("[data-seed]").forEach((b) => (b.onclick = () => {
    $("#q").value = b.dataset.seed; S.q = b.dataset.seed; location.hash = "#/search";
  }));
  try {
    const d = await api(`/search?q=${encodeURIComponent(SEEDS[0])}`);
    $("#homefeed").innerHTML =
      `<h2 style="margin-top:0">추천 앨범</h2>` +
      cardGrid((d.releases || []).slice(0, 12), (r) => `#/album/${r.releaseId}`, (r) => r.title, (r) => r.artistNames?.[0], (r) => r.artwork);
  } catch (e) {
    $("#homefeed").innerHTML = `<p class="empty">피드 실패: ${esc(e.message)}</p>`;
  }
  renderRecent();
}

async function search(q) {
  if (!q) return (view.innerHTML = `<p class="empty">검색어를 입력하세요.</p>`);
  view.innerHTML = `<p class="empty">검색 중…</p>`;
  const d = await api(`/search?q=${encodeURIComponent(q)}`);
  const tabs = [["tracks", `트랙 ${d.tracks?.length || 0}`], ["albums", `앨범 ${d.releases?.length || 0}`],
    ["artists", `아티스트 ${d.artists?.length || 0}`], ["playlists", `플리 ${d.playlists?.length || 0}`]];
  const body = {
    tracks: () => trackTable(d.tracks || []),
    albums: () => cardGrid(d.releases || [], (r) => `#/album/${r.releaseId}`, (r) => r.title, (r) => r.artistNames?.[0], (r) => r.artwork),
    artists: () => cardGrid(d.artists || [], (a) => `#/artist/${a.artistId}`, (a) => a.name, () => "아티스트", (a) => a.avatar, true),
    playlists: () => cardGrid(d.playlists || [], (p) => `#/playlist/${p.playlistId}`, (p) => p.title, (p) => `${p.trackCount}곡`, null),
  }[S.tab]();
  view.innerHTML = `<div class="acts" style="margin-bottom:14px">${tabs.map(([k, l]) =>
    `<button class="btn ${k === S.tab ? "pri" : ""}" data-tab="${k}">${l}</button>`).join("")}</div>${body}`;
  view.querySelectorAll("[data-tab]").forEach((b) => (b.onclick = () => { S.tab = b.dataset.tab; search(q); }));
}

async function album(id) {
  view.innerHTML = `<p class="empty">불러오는 중…</p>`;
  const r = await api(`/releases/${id}`);
  const tracks = r.tracks || [];
  view.innerHTML = hero({ kicker: "album", title: r.title, artist: r.artists?.[0]?.name, artistId: r.artists?.[0]?.artistId,
    cover: r.artwork, sub: `${tracks.length}곡${r.label ? " · " + r.label : ""}${r.releaseDate ? " · " + r.releaseDate.slice(0, 4) : ""}` })
    + `<div class="acts"><button class="btn pri" data-play="1">재생</button>
       <button class="btn" data-dlall="flac">FLAC</button><button class="btn" data-dlall="aac256">AAC 256</button>
       <button class="btn" data-csv="1">CSV</button></div>` + trackTable(tracks);
  bindTrackRows(tracks);
  view.querySelector("[data-play]").onclick = () => enqueue(tracks, 0);
  view.querySelector("[data-dlall='flac']").onclick = () => downloadAll(r, tracks, "flac");
  view.querySelector("[data-dlall='aac256']").onclick = () => downloadAll(r, tracks, "aac256");
  view.querySelector("[data-csv]").onclick = () => exportCsv(r, tracks);
}

async function artist(id) {
  view.innerHTML = `<p class="empty">불러오는 중…</p>`;
  const a = await api(`/artists/${id}`);
  const rel = [...(a.albums || []), ...(a.singles || []), ...(a.compilations || [])];
  view.innerHTML = hero({ kicker: "artist", title: a.name, cover: a.avatar, sub: `${rel.length}개 릴리스` })
    + (a.biography || a.bio ? `<p class="bio">${esc(a.biography || a.bio)}</p>` : "")
    + `<h2>디스코그래피</h2>`
    + cardGrid(rel, (r) => `#/album/${r.releaseId}`, (r) => r.title, (r) => r.releaseType, (r) => r.artwork);
}

async function playlist(id) {
  view.innerHTML = `<p class="empty">불러오는 중…</p>`;
  const d = await api(`/pl/${id}`);
  const metas = await Promise.all((d.trackIds || []).map((x) => api(`/info/?id=${x}`).catch(() => null)));
  const tracks = metas.filter(Boolean);
  if (!tracks.length) {
    view.innerHTML = hero({ kicker: "playlist", title: "플레이리스트", sub: "0곡" })
      + `<p class="empty">이 플레이리스트는 아직 읽지 못했습니다. 플레이리스트 ID와 무관하게 앨범·아티스트는 정상 동작합니다.</p>`;
    return;
  }
  view.innerHTML = hero({ kicker: "playlist", title: `플레이리스트`, sub: `${tracks.length}곡` })
    + `<div class="acts"><button class="btn pri" data-play="1">재생</button>
       <button class="btn" data-dlall="flac">FLAC</button><button class="btn" data-csv="1">CSV</button></div>`
    + trackTable(tracks);
  bindTrackRows(tracks);
  view.querySelector("[data-play]").onclick = () => enqueue(tracks, 0);
  view.querySelector("[data-dlall='flac']").onclick = () => downloadAll({ title: "playlist" }, tracks, "flac");
  view.querySelector("[data-csv]").onclick = () => exportCsv({ title: "playlist" }, tracks);
}

function likedView() {
  view.innerHTML = `<h1>좋아요</h1>` + (S.liked.length ? trackTable(S.liked) : `<p class="empty">아직 없습니다.</p>`);
  bindTrackRows(S.liked);
}
function downloadsView() {
  const d = JSON.parse(localStorage.getItem("downloads") || "[]");
  view.innerHTML = `<h1>다운로드</h1>` + (d.length
    ? `<table><tbody>${d.map((x) => `<tr><td>${esc(x.title)}</td><td class="dur">${esc(x.fmt)}</td></tr>`).join("")}</tbody></table>`
    : `<p class="empty">기록이 없습니다.</p>`);
}
function settingsView() {
  view.innerHTML = `<h1>설정</h1>
    <p class="meta">동시 다운로드</p>
    <input id="setconc" type="number" min="1" max="8" value="${localStorage.getItem("conc") || 3}"
      style="width:80px;padding:6px;background:var(--card);border:1px solid var(--line);border-radius:6px;color:var(--fg)">
    <p class="meta" style="margin-top:14px">AAC 변환 (ffmpeg.wasm, 첫 실행 시 ~30MB)</p>
    <label><input id="setaac" type="checkbox" ${localStorage.getItem("aac") === "1" ? "checked" : ""}> AAC 256 사용</label>
    <p style="margin-top:18px"><button class="btn" id="clear">로컬 데이터 초기화</button></p>`;
  $("#setconc").onchange = (e) => localStorage.setItem("conc", e.target.value);
  $("#setaac").onchange = (e) => localStorage.setItem("aac", e.target.checked ? "1" : "0");
  $("#clear").onclick = () => { localStorage.clear(); location.reload(); };
}
$("#dlopen").onclick = () => (location.hash = "#/downloads");

/* ── 조각 ── */
function hero(o) {
  return `<div class="hero">${o.cover ? `<img class="cover" src="${esc(o.cover)}" alt="">` : `<div class="cover"></div>`}
    <div><p class="kicker">${esc(o.kicker)}</p><h1>${esc(o.title)}</h1>
    <p class="meta">${o.artistId ? `<a href="#/artist/${o.artistId}">${esc(o.artist)}</a>` : esc(o.artist || "")}${o.sub ? ` · ${esc(o.sub)}` : ""}</p></div></div>`;
}
function trackTable(ts) {
  if (!ts.length) return `<p class="empty">결과 없음</p>`;
  return `<table><thead><tr><th class="num">#</th><th>제목</th><th class="dur">시간</th><th style="width:76px"></th></tr></thead><tbody>
    ${ts.map((t, i) => `<tr data-i="${i}">
      <td class="num">${t.trackNumber || i + 1}</td>
      <td>${esc(t.title)}${t.explicit ? `<span class="tag">explicit</span>` : ""}${t.albumTitle ? `<br><span class="sub">${esc(t.albumTitle)}</span>` : ""}</td>
      <td class="dur">${mmss((t.duration || 0) / 1000)}</td>
      <td><div class="racts">
        <button class="icon" data-like="${i}" title="좋아요">♥</button>
        <button class="icon" data-one="${i}" title="다운로드"><svg viewBox="0 0 24 24"><path d="M12 3v12"/><path d="m7 11 5 5 5-5"/><path d="M4 20h16"/></svg></button>
      </div></td></tr>`).join("")}</tbody></table>`;
}
function cardGrid(items, href, title, sub, img, round) {
  if (!items.length) return `<p class="empty">결과 없음</p>`;
  return `<div class="grid">${items.map((x) => `<a class="card" href="${href(x)}">
    ${img && img(x) ? `<img src="${esc(img(x))}" alt="" style="${round ? "border-radius:50%" : ""}">` : `<div class="cover" style="width:100%;aspect-ratio:1;${round ? "border-radius:50%" : ""}"></div>`}
    <p>${esc(title(x))}</p><small>${esc(sub(x) || "")}</small></a>`).join("")}</div>`;
}

/* ── 행 바인딩 (마우스 + 터치) ── */
function bindTrackRows(ts) {
  view.querySelectorAll("tr[data-i]").forEach((tr) => {
    const i = +tr.dataset.i, t = ts[i];
    let sx = 0, sy = 0, moved = false, timer = null;

    tr.addEventListener("touchstart", (e) => {
      sx = e.touches[0].clientX; sy = e.touches[0].clientY; moved = false;
      timer = setTimeout(() => { openSheet(t); navigator.vibrate?.(8); }, 450);
    }, { passive: true });

    tr.addEventListener("touchmove", (e) => {
      const dx = e.touches[0].clientX - sx, dy = e.touches[0].clientY - sy;
      if (Math.hypot(dx, dy) > 10) { clearTimeout(timer); moved = true; }
      if (Math.abs(dx) > 20 && Math.abs(dx) > Math.abs(dy)) tr.style.transform = `translateX(${dx * 0.4}px)`;
    }, { passive: true });

    tr.addEventListener("touchend", (e) => {
      clearTimeout(timer);
      const dx = e.changedTouches[0].clientX - sx;
      tr.style.transition = "transform .16s";
      tr.style.transform = "";
      if (!moved) return enqueue(ts, i);
      if (dx < -55) queueAdd(t);
      else if (dx > 55) downloadOne(t, localStorage.getItem("aac") === "1" ? "aac256" : "flac");
    });

    tr.addEventListener("click", (e) => {
      if (e.target.closest("button")) return;
      if (!isPhone()) enqueue(ts, i);
    });
    tr.querySelector("[data-one]")?.addEventListener("click", (e) => {
      e.stopPropagation(); downloadOne(t, localStorage.getItem("aac") === "1" ? "aac256" : "flac");
    });
    tr.querySelector("[data-like]")?.addEventListener("click", (e) => { e.stopPropagation(); toggleLike(t); });
  });
}

/* ── 재생 ── */
function enqueue(ts, i) { S.queue = ts.slice(); S.idx = i; play(); }
function queueAdd(t) { S.queue.push(t); if (S.idx < 0) { S.idx = 0; play(); } }

async function play() {
  const t = S.queue[S.idx];
  if (!t) return;
  $("#player").hidden = false;
  $("#ptitle").textContent = t.title || "";
  $("#partist").textContent = t.artistNames?.[0] || t.artists?.[0]?.name || "";
  $("#pthumb").src = t.artwork || "";
  $("#fstitle").textContent = t.title || "";
  $("#fsartist").textContent = t.artistNames?.[0] || t.artists?.[0]?.name || "";
  $("#fsart").src = t.artwork || "";
  $("#toggle").classList.add("on");
  $("#fstoggle").classList.add("on");
  audio.src = `${API}/track/${tid(t)}`;
  syncMediaSession(t);
  try { await audio.play(); } catch (e) { console.warn(e); }
  pushRecent(t);
}

function syncMediaSession(t) {
  if (!("mediaSession" in navigator)) return;
  navigator.mediaSession.metadata = new MediaMetadata({
    title: t.title || "",
    artist: t.artistNames?.[0] || t.artists?.[0]?.name || "",
    album: t.albumTitle || "",
    artwork: t.artwork ? [{ src: t.artwork, sizes: "512x512", type: "image/jpeg" }] : [],
  });
  navigator.mediaSession.setActionHandler("play", () => audio.play());
  navigator.mediaSession.setActionHandler("pause", () => audio.pause());
  navigator.mediaSession.setActionHandler("nexttrack", next);
  navigator.mediaSession.setActionHandler("previoustrack", prev);
  navigator.mediaSession.setActionHandler("seekto", (d) => { if (d.seekTime != null) audio.currentTime = d.seekTime; });
}

function pushRecent(t) {
  S.recent = [t, ...S.recent.filter((x) => tid(x) !== tid(t))].slice(0, 12);
  localStorage.setItem("recent", JSON.stringify(S.recent));
  renderRecent();
}
function renderRecent() {
  const box = $("#recent");
  if (!box) return;
  box.innerHTML = S.recent.map((t, i) => `<a href="#" data-r="${i}" class="sub">${esc(t.title)}</a>`).join("");
  box.querySelectorAll("[data-r]").forEach((a) => (a.onclick = (e) => {
    e.preventDefault(); S.queue = S.recent.slice(); S.idx = +a.dataset.r; play();
  }));
}
function toggleLike(t) {
  const i = S.liked.findIndex((x) => tid(x) === tid(t));
  if (i >= 0) S.liked.splice(i, 1); else S.liked.unshift(t);
  localStorage.setItem("liked", JSON.stringify(S.liked));
  if (location.hash === "#/liked") likedView();
}
function next() {
  if (S.shuffle) S.idx = Math.floor(Math.random() * S.queue.length);
  else if (S.idx + 1 < S.queue.length) S.idx++;
  else if (S.repeat === "all") S.idx = 0;
  else return;
  play();
}
function prev() { if (S.idx > 0) { S.idx--; play(); } }

$("#toggle").onclick = () => (audio.paused ? audio.play() : audio.pause());
$("#fstoggle").onclick = $("#toggle").onclick;
$("#next").onclick = next;
$("#fsnext").onclick = next;
$("#prev").onclick = prev;
$("#fsprev").onclick = prev;

audio.addEventListener("play", () => { $("#toggle").classList.add("on"); $("#fstoggle").classList.add("on"); });
audio.addEventListener("pause", () => { $("#toggle").classList.remove("on"); $("#fstoggle").classList.remove("on"); });
audio.addEventListener("ended", next);
audio.addEventListener("timeupdate", () => {
  const p = (audio.currentTime / (audio.duration || 1)) * 100;
  $("#cur").textContent = mmss(audio.currentTime);
  $("#dur").textContent = mmss(audio.duration || 0);
  $("#seek i").style.right = `${100 - p}%`;
  $("#fsseek i").style.right = `${100 - p}%`;
});
$("#seek").onclick = (e) => {
  const r = e.currentTarget.getBoundingClientRect();
  audio.currentTime = ((e.clientX - r.left) / r.width) * (audio.duration || 0);
};
$("#fsseek").onclick = $("#seek").onclick;
$("#vol").oninput = (e) => (audio.volume = e.target.value / 100);

/* 비주얼라이저 */
let analyser, data;
audio.addEventListener("play", async () => {
  if (analyser) return draw();
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    const src = ctx.createMediaElementSource(audio);
    analyser = ctx.createAnalyser();
    analyser.fftSize = 64;
    src.connect(analyser);
    analyser.connect(ctx.destination);
    data = new Uint8Array(analyser.frequencyBinCount);
    draw();
  } catch (e) { console.warn("viz", e); }
});
function draw() {
  const c = $("#viz");
  if (!c) return;
  const g = c.getContext("2d");
  analyser.getByteFrequencyData(data);
  g.clearRect(0, 0, c.width, c.height);
  g.fillStyle = getComputedStyle(document.documentElement).getPropertyValue("--fg").trim() || "#fff";
  data.forEach((v, i) => g.fillRect(i * 3.5, c.height - (v / 255) * c.height, 2.5, (v / 255) * c.height));
  if (!audio.paused) requestAnimationFrame(draw);
}

/* ── 시트 / 전체화면 플레이어 ── */
const sheet = $("#sheet"), sheetBody = $("#sheetbody");
function openSheet(t) {
  sheetBody.innerHTML = `
    <p style="font-size:14px;font-weight:500;margin:0 0 2px">${esc(t.title)}</p>
    <p class="meta" style="margin:0 0 10px">${esc(t.artistNames?.[0] || "")}</p>
    <div class="sheet-opt" data-a="play"><b>지금 재생</b></div>
    <div class="sheet-opt" data-a="queue"><b>큐에 추가</b></div>
    <div class="sheet-opt" data-a="flac"><b>FLAC 다운로드</b><span>원본</span></div>
    <div class="sheet-opt" data-a="aac256"><b>AAC 256 다운로드</b><span>변환</span></div>
    <div class="sheet-opt" data-a="like"><b>좋아요</b></div>
    <button class="sheet-go" data-a="close">닫기</button>`;
  sheet.classList.add("open");
  sheetBody.onclick = (e) => {
    const a = e.target.closest("[data-a]")?.dataset.a;
    if (!a) return;
    if (a === "play") enqueue([t], 0);
    if (a === "queue") queueAdd(t);
    if (a === "like") toggleLike(t);
    if (a === "flac" || a === "aac256") downloadOne(t, a);
    closeSheet();
  };
}
function closeSheet() { sheet.classList.remove("open"); }
sheet.onclick = (e) => { if (e.target === sheet) closeSheet(); };

let my = 0;
$("#minibar").addEventListener("touchstart", (e) => (my = e.touches[0].clientY), { passive: true });
$("#minibar").addEventListener("touchend", (e) => {
  if (my - e.changedTouches[0].clientY > 30) $("#fsplayer").classList.add("open");
});
$("#fsplayer").addEventListener("touchstart", (e) => (my = e.touches[0].clientY), { passive: true });
$("#fsplayer").addEventListener("touchend", (e) => {
  if (e.changedTouches[0].clientY - my > 60) $("#fsplayer").classList.remove("open");
});

/* ── 다운로드 ── */
const safe = (s, n = 110) => String(s || "").replace(/[\\/:*?"<>|]/g, "_").replace(/\s+/g, " ").trim().slice(0, n) || "_";
const conc = () => +localStorage.getItem("conc") || 3;

async function fetchFlac(t) {
  const r = await fetch(`${API}/track/${tid(t)}`);
  if (!r.ok) throw new Error(String(r.status));
  return r.blob();
}
function save(blob, name) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}
async function downloadOne(t, fmt = "flac") {
  const base = `${safe(t.artistNames?.[0] || t.artists?.[0]?.name || "")} - ${safe(t.title)}`;
  try {
    let blob = await fetchFlac(t);
    if (fmt === "aac256") blob = await toAac(blob);
    save(blob, base + (fmt === "aac256" ? ".m4a" : ".flac"));
    const log = JSON.parse(localStorage.getItem("downloads") || "[]");
    log.unshift({ title: base, fmt });
    localStorage.setItem("downloads", JSON.stringify(log.slice(0, 200)));
  } catch (e) {
    console.error(e);
    alert(`실패: ${base} (${e.message})`);
  }
}
async function downloadAll(meta, tracks, fmt) {
  const folder = `${safe(meta.artists?.[0]?.name || meta.artistNames?.[0] || "Unknown")}/${safe(meta.title)}`;
  const q = [...tracks];
  const run = async () => {
    while (q.length) {
      const t = q.shift();
      await downloadOne({ ...t, title: `${folder}/${String(t.trackNumber || 1).padStart(2, "0")} - ${t.title}` }, fmt);
    }
  };
  await Promise.all(Array.from({ length: Math.min(conc(), q.length) }, run));
}

let ff = null;
async function toAac(blob) {
  if (!ff) {
    const { FFmpeg } = await import("https://esm.sh/@ffmpeg/ffmpeg@0.12.10");
    const { toBlobURL } = await import("https://esm.sh/@ffmpeg/util@0.12.1");
    ff = new FFmpeg();
    const b = "https://unpkg.com/@ffmpeg/core@0.12.6/dist/umd";
    await ff.load({
      coreURL: await toBlobURL(`${b}/ffmpeg-core.js`, "text/javascript"),
      wasmURL: await toBlobURL(`${b}/ffmpeg-core.wasm`, "application/wasm"),
    });
  }
  await ff.writeFile("in.flac", new Uint8Array(await blob.arrayBuffer()));
  await ff.exec(["-i", "in.flac", "-c:a", "aac", "-b:a", "256k", "out.m4a"]);
  const out = await ff.readFile("out.m4a");
  return new Blob([out.buffer], { type: "audio/mp4" });
}

function exportCsv(meta, tracks) {
  const rows = [["id", "artist", "title", "album", "trackNumber", "isrc", "url"]];
  tracks.forEach((t) => rows.push([tid(t), t.artistNames?.[0] || "", t.title, t.albumTitle || meta.title || "",
    t.trackNumber || "", t.isrc || "", `https://monochrome.st/track/${tid(t)}`]));
  const csv = "\uFEFF" + rows.map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(",")).join("\n");
  save(new Blob([csv], { type: "text/csv" }), `${safe(meta.title)}.csv`);
}

/* ── 기타 ── */
$("#theme").onclick = () => {
  const d = document.documentElement;
  d.dataset.theme = d.dataset.theme === "dark" ? "light" : "dark";
  localStorage.setItem("theme", d.dataset.theme);
};
document.documentElement.dataset.theme = localStorage.getItem("theme") || "dark";

addEventListener("keydown", (e) => {
  if (e.target.matches("input,textarea")) return;
  if (e.key === "/") { e.preventDefault(); $("#q").focus(); }
  if (e.key === " ") { e.preventDefault(); $("#toggle").click(); }
  if (e.key === "ArrowRight" && e.shiftKey) next();
  if (e.key === "ArrowLeft" && e.shiftKey) prev();
  if (e.key === "Escape") { closeSheet(); $("#fsplayer").classList.remove("open"); }
});

if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js").catch(() => {});
route();