/**
 * /events/<id>/ or event.html?e=<id>: the page of one entry of assets/releases.json (every entry
 * with an id has one). The first is a published copy of event.html with the entry's own link
 * preview (tools/build-event-pages.mjs); the second still works and turns into the first.
 *
 * Everything about the entry gathers here, each fact typed once:
 *   - from releases.json: the info tile (title, date, place, roles, collaborators, `context`),
 *     the "about" tile right after it (the `abstract`, the entry's annotation) and a tile for each link and for the `embed` player (YouTube / SoundCloud / Vimeo links
 *     play in place);
 *   - from events/<id>/docs.json, if the entry has `"docs": true`: a longer text (`intro`, the
 *     "more" tile, pinned after "about") and photos, notes, sounds, files … (shuffled)
 *     (see release-docs.js). A link or player that docs.json already shows isn't shown twice.
 * The page has the photos.html look (css/event-page.css): the info and every block are tiles of one
 * gapless wall, shuffled on every visit; photos use photo-wall.js; a sound file is a tile that is
 * itself its player (soundTile).
 * In the admin's own browser (signed in on admin/releases.html) private notes from the Firebase
 * database are shown too; nobody else ever loads Firebase here.
 * A performance of a piece (`"work": "<slug>"`, see release-docs.js) gets two labelled walls:
 * "this performance" (all of the above) and "<piece> — the piece": works/<slug>/docs.json, shared
 * by every performance, with a tile listing the performances.
 * Printed, the page is a text document in a fixed order instead of the wall: event-print.js.
 *
 * event.html?portfolio: the portfolio PDF. The documentation pages of the portfolio's works
 * (`"portfolio": true`, ☆ on admin/releases.html) as they print, one after another, each on a new
 * page; a piece is printed from its newest picked performance. The print dialog opens by itself.
 * ?portfolio=<id>,<id>…: those entries instead (the admin's current picks); &private: with the
 * private notes, in the signed-in admin's browser only (the documentation page never prints them).
 */

import { fetchAllReleases } from "./releases-source.js";
import {
  ADMIN_BROWSER_FLAG,
  DOCS_FILE,
  EVENTS_DIR,
  PRIVATE_DOCS_PATH,
  WORKS_DIR,
  eventFolder,
  hasDocs,
  hasPublicPage,
  isValidReleaseId,
  normalizeDocs,
  normalizeWork,
  pageHref,
  playerFromUrl,
  publicPageHref,
  workFolder,
  workOf,
  workPrivateKey
} from "./release-docs.js";
import { renderPhotoWall } from "./photo-wall.js";
import { printDocumentHtml, renderPrintDocument } from "./event-print.js";
import { portfolioUnits } from "./portfolio-doc.js";

const SDK = "10.12.2";
/** A file block tagged `"score": true` gets this contact note (scoreTile). */
const SCORE_CONTACT = "nemecxpetr@gmail.com";
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

const clean = (value) => (typeof value === "string" ? value.trim() : "");

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}

function parseDate(iso) {
  const m = typeof iso === "string" ? iso.match(/^(\d{4})-(\d{2})-(\d{2})$/) : null;
  return m ? { y: Number(m[1]), m: Number(m[2]), d: Number(m[3]) } : null;
}

function formatDate(iso) {
  const p = parseDate(iso);
  return p ? `${p.d} ${MONTHS[p.m - 1]} ${p.y}` : "";
}

function formatDateRange(item) {
  const start = parseDate(item.date);
  const end = parseDate(item.dateEnd);
  if (!start) return clean(item.dateLabel);
  if (!end || (end.y === start.y && end.m === start.m && end.d === start.d)) return formatDate(item.date);
  if (end.y === start.y && end.m === start.m) return `${start.d}–${end.d} ${MONTHS[end.m - 1]} ${end.y}`;
  if (end.y === start.y) return `${start.d} ${MONTHS[start.m - 1]} – ${end.d} ${MONTHS[end.m - 1]} ${end.y}`;
  return `${formatDate(item.date)} – ${formatDate(item.dateEnd)}`;
}

function formatCollaborators(list) {
  return (Array.isArray(list) ? list : [])
    .map((c) => {
      if (typeof c === "string") return clean(c);
      const name = clean(c && c.name);
      const role = clean(c && c.role);
      return name && role ? `${name} (${role})` : name;
    })
    .filter(Boolean)
    .join(", ");
}

function isExternal(url) {
  return /^https?:\/\//i.test(url);
}

function makeLink(url, text, className) {
  const a = el("a", className, text);
  a.href = url;
  if (isExternal(url)) {
    a.target = "_blank";
    a.rel = "noreferrer";
  }
  return a;
}

/**
 * Plain text → paragraphs; single line breaks kept, bare URLs linked. `[name](https://…)` links
 * the name itself and hides the URL (the name may hold one pair of brackets: `[[1]](…)` shows [1]).
 */
function appendRichText(parent, text) {
  const paragraphs = String(text || "").replace(/\r\n/g, "\n").split(/\n{2,}/).map((p) => p.trim()).filter(Boolean);
  for (const para of paragraphs) {
    const p = el("p", "event-text");
    let afterRule = false;
    para.split("\n").forEach((line, i) => {
      // a line of ____ / ---- / ==== is a divider: drawn as a rule the width of the tile
      if (/^\s*[_\-=─]{8,}\s*$/.test(line)) {
        p.appendChild(el("span", "rule"));
        afterRule = true;
        return;
      }
      if (i && !afterRule) p.appendChild(document.createElement("br"));
      afterRule = false;
      let last = 0;
      for (const m of line.matchAll(/\[((?:[^[\]]|\[[^[\]]*\])+)\]\((https?:\/\/[^\s)]+)\)|https?:\/\/[^\s<>"]+[^\s<>".,;:!?)]/g)) {
        p.appendChild(document.createTextNode(line.slice(last, m.index)));
        p.appendChild(m[1] ? makeLink(m[2], m[1]) : makeLink(m[0], m[0]));
        last = m.index + m[0].length;
      }
      p.appendChild(document.createTextNode(line.slice(last)));
    });
    parent.appendChild(p);
  }
}

/** A file or photo path from docs.json: relative to its folder (events/<id>/ or works/<slug>/)
 *  unless it's a full URL. */
function resolveSrc(folder, src) {
  const value = clean(src);
  if (!value) return "";
  if (/^(https?:)?\/\//i.test(value) || value.startsWith("/")) return value;
  return folder + value.replace(/^\.\//, "");
}

function hostLabel(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
}

// ------------------------------------------------------------------ info tile (from releases.json)

function renderInfo(item, id) {
  const title = clean(item.title) || clean(item.event) || "Untitled";
  document.title = `${title} — Petr Němec`;
  document.getElementById("event-title").textContent = title;
  const description = clean(item.abstract) || clean(item.context);
  if (description) {
    const meta = document.querySelector('meta[name="description"]');
    if (meta) meta.setAttribute("content", description);
  }

  const tile = el("div", "tile tile-text event-info");
  tile.appendChild(el("p", "tile-label", "documentation"));
  const alt = [item.titleEn, item.titleCs, item.titleSecondary, item.titleAlt].map(clean).find((t) => t && t !== title);
  if (alt) tile.appendChild(el("p", "", alt));
  const event = clean(item.event);
  if (event && event.toLowerCase() !== title.toLowerCase()) tile.appendChild(el("p", "", event));

  const place = [clean(item.venue) || clean(item.place), clean(item.city), clean(item.country)].filter(Boolean).join(", ");
  const facts = [formatDateRange(item), clean(item.format) || clean(item.type), place].filter(Boolean);
  if (facts.length) {
    const line = el("p", "event-facts");
    facts.forEach((fact, i) => {
      if (i) line.appendChild(document.createTextNode(" | "));
      line.appendChild(i === 0 ? el("strong", "", fact) : document.createTextNode(fact));
    });
    tile.appendChild(line);
  }
  const collaborators = formatCollaborators(item.collaborators);
  if (collaborators) tile.appendChild(el("p", "tile-dim", `With ${collaborators}`));

  const roles = (Array.isArray(item.artistRoles) ? item.artistRoles : [])
    .map((r) => clean(r).replace(/-/g, " "))
    .filter((r) => r && r !== "release artist" && r !== "maker");
  if (roles.length) tile.appendChild(el("p", "tile-dim", roles.join(" · ")));

  // the abstract is a tile of its own ("about", right after this one); the short note stays here
  appendRichText(tile, clean(item.context) || clean(item.notes));

  // The entry's links are tiles of their own (releaseBlocks); this row just leads back to the list.
  const row = el("p", "event-links");
  row.appendChild(makeLink(`dates.html?focus=${encodeURIComponent(id)}`, "All dates"));
  tile.appendChild(row);
  return tile;
}

/** What a link or player points at, so the same video / page isn't shown twice. */
function mediaKey(url) {
  const value = clean(url);
  if (!value) return "";
  const player = playerFromUrl(value);
  let key = player && player.src ? player.src : value;
  if (player && /youtube|vimeo|drive\.google/.test(key)) key = key.replace(/[?#].*$/, ""); // ignore start times
  return key.replace(/^https?:\/\/(www\.)?/i, "").replace(/\/+$/, "").toLowerCase();
}

function releaseLinks(item) {
  const links = item.links && typeof item.links === "object" && !Array.isArray(item.links)
    ? [item.links.primary, ...(Array.isArray(item.links.secondary) ? item.links.secondary : [])]
    : Array.isArray(item.links) ? item.links : [];
  return links.filter((l) => l && clean(l.url));
}

/**
 * The entry's `embed` and links as docs.json-style blocks: a YouTube / Vimeo / SoundCloud link
 * becomes a player, anything else a link tile. Skips what `docsBlocks` already show.
 */
function releaseBlocks(item, docsBlocks) {
  const seen = new Set(docsBlocks.map((b) => mediaKey(b.kind === "embed" ? b.src : b.url)).filter(Boolean));
  const blocks = [];
  const add = (key, block) => {
    if (!key || seen.has(key)) return;
    seen.add(key);
    blocks.push(block);
  };

  const embed = item.embed && typeof item.embed === "object" ? item.embed : null;
  const embedSrc = clean(embed && embed.src);
  let embedHost = "";
  if (embedSrc) {
    embedHost = hostLabel(embedSrc);
    // same rule as the dates cards (releases.js): video is 16:9, an audio player keeps its height
    const type = clean(embed.type).toLowerCase();
    const isVideo = type === "youtube" || type === "video" || /youtube(?:-nocookie)?\.com\/embed\//i.test(embedSrc);
    const height = Number(embed.height);
    add(mediaKey(embedSrc), {
      kind: "embed",
      src: embedSrc,
      height: isVideo ? 0 : Number.isFinite(height) ? Math.max(120, Math.min(520, height)) : 300
    });
  }

  for (const link of releaseLinks(item)) {
    const url = clean(link.url);
    const label = clean(link.label);
    // a link to what the embed already plays (e.g. the SoundCloud page of the embedded track) stays a link
    const player = playerFromUrl(url);
    if (player && player.src && hostLabel(player.src) === embedHost) add(mediaKey(url), { kind: "link", url, label });
    else if (player) add(mediaKey(url), { kind: player.video === false || player.type === "audio" ? "audio" : "video", url, label, caption: label });
    else add(mediaKey(url), { kind: "link", url, label });
  }
  return blocks;
}

// ------------------------------------------------------------------ tiles

function caption(parent, text) {
  const value = clean(text);
  if (value) parent.appendChild(el("p", "tile-caption", value));
}

function iframePlayer(src, title, { video = true, height = 166 } = {}) {
  const wrap = el("div", `player${video ? "" : " is-audio"}`);
  if (!video) wrap.style.height = `${height}px`;
  const iframe = document.createElement("iframe");
  iframe.src = src;
  iframe.title = title;
  iframe.loading = "lazy";
  iframe.allow = "autoplay; encrypted-media; picture-in-picture; fullscreen";
  iframe.allowFullscreen = true;
  iframe.referrerPolicy = "strict-origin-when-cross-origin";
  wrap.appendChild(iframe);
  return wrap;
}

function linkTile(url, label, note, kind = "link") {
  const tile = makeLink(url, "", `tile tile-text tile-link tile-${kind}`);
  tile.appendChild(el("span", "tile-label", kind));
  const name = el("p", "tile-link-label", clean(label) || hostLabel(url) || url);
  tile.appendChild(name);
  const host = hostLabel(url);
  if (host && clean(label)) tile.appendChild(el("p", "tile-dim", host));
  if (clean(note)) tile.appendChild(el("p", "tile-dim", clean(note)));
  return tile;
}

/**
 * A file tagged as a score: the download link plus a standing note with a mail link. Not one big
 * <a> like linkTile, because the mail link can't sit inside another link.
 */
function scoreTile(url, label, note, title) {
  const tile = el("div", "tile tile-text tile-score");
  tile.appendChild(el("p", "tile-label", "score"));
  const file = makeLink(url, "", "tile-file score-file");
  file.appendChild(el("span", "tile-link-label", label));
  tile.appendChild(file);
  if (clean(note)) tile.appendChild(el("p", "tile-dim", clean(note)));

  const contact = el("p", "event-text tile-dim score-note");
  const mail = el("a", "", SCORE_CONTACT);
  mail.href = `mailto:${SCORE_CONTACT}?subject=${encodeURIComponent(`Score: ${title}`)}`;
  contact.append("Please write to ", mail, " if you want to perform or practise this piece, or to learn more about it. " +
    "Thank you for your interest!"
  );
  tile.appendChild(contact);
  return tile;
}

// ------------------------------------------------------------------ sound tiles

const SKIP_SECONDS = 5;
const DRAG_START_PX = 8;   // a sideways move this far turns a tap into scrubbing
let playingSound = null;   // the <audio> playing now: starting another one pauses it

function formatTime(seconds) {
  if (!Number.isFinite(seconds) || seconds < 0) return "";
  const s = Math.floor(seconds);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/**
 * A short sound file as a tile that is itself the player: a tap anywhere plays / pauses, a fill
 * sweeps across the tile as it plays, dragging sideways (or tapping the strip along the bottom)
 * skips to that point, Space / Enter play, ← / → skip 5 s. One sound plays at a time.
 */
function soundTile(src, label, note) {
  const fileName = decodeURIComponent(src.split("/").pop() || "").replace(/\.[^.]+$/, "");
  const name = clean(label) || fileName || "sound";
  const tile = el("div", "tile tile-text tile-sound");
  tile.tabIndex = 0;
  tile.setAttribute("role", "button");

  const audio = document.createElement("audio");
  audio.preload = "metadata";
  audio.src = src;

  const fill = el("span", "sound-fill");
  const bar = el("span", "sound-bar");
  const barLine = el("span", "sound-bar-line");
  bar.appendChild(barLine);
  fill.setAttribute("aria-hidden", "true");
  bar.setAttribute("aria-hidden", "true");

  const head = el("p", "tile-label sound-head");
  const icon = el("span", "sound-icon", "▶");
  const time = el("span", "sound-time");
  head.append(icon, el("span", "sound-kind", "sound"), time);
  tile.append(fill, head, el("p", "sound-name", name));
  if (clean(note)) tile.appendChild(el("p", "tile-dim sound-note", clean(note)));
  tile.append(bar, audio);

  const show = () => {
    const d = audio.duration;
    const p = Number.isFinite(d) && d > 0 ? Math.min(1, audio.currentTime / d) : 0;
    tile.style.setProperty("--progress", String(p));
    const total = formatTime(d);
    time.textContent = !total ? "" : audio.currentTime > 0 || !audio.paused ? `${formatTime(audio.currentTime)} / ${total}` : total;
  };
  let frame = 0;
  const tick = () => {
    show();
    frame = audio.paused ? 0 : requestAnimationFrame(tick);
  };
  const setPlaying = (playing) => {
    tile.classList.toggle("is-playing", playing);
    icon.textContent = playing ? "❚❚" : "▶";
    tile.setAttribute("aria-label", `${playing ? "Pause" : "Play"} ${name}`);
  };
  setPlaying(false);

  audio.addEventListener("loadedmetadata", show);
  audio.addEventListener("play", () => {
    if (playingSound && playingSound !== audio) playingSound.pause();
    playingSound = audio;
    setPlaying(true);
    if (!frame) frame = requestAnimationFrame(tick);
  });
  audio.addEventListener("pause", () => { setPlaying(false); show(); });
  audio.addEventListener("ended", () => { audio.currentTime = 0; show(); });
  audio.addEventListener("seeked", show);
  audio.addEventListener("error", () => {
    tile.classList.add("is-broken");
    time.textContent = "can't play";
  });

  const play = () => audio.play().catch((error) => console.warn("event: sound", error));
  const toggle = () => (audio.paused ? play() : audio.pause());
  const seekBy = (seconds) => {
    if (!Number.isFinite(audio.duration)) return;
    audio.currentTime = Math.max(0, Math.min(audio.duration - 0.05, audio.currentTime + seconds));
    show();
  };
  const seekToPointer = (event) => {
    if (!Number.isFinite(audio.duration)) return;
    const rect = tile.getBoundingClientRect();
    const p = Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width));
    audio.currentTime = Math.min(audio.duration - 0.05, p * audio.duration);
    show();
  };

  // A tap toggles; a sideways drag (or a tap on the bottom strip) scrubs and then plays from there.
  // touch-action: pan-y (CSS) leaves vertical swipes to the page, so scrolling still works.
  let drag = null;
  tile.addEventListener("pointerdown", (event) => {
    if (event.button !== 0) return;
    const onBar = !!event.target.closest(".sound-bar");
    drag = { id: event.pointerId, x: event.clientX, y: event.clientY, scrubbing: onBar };
    if (onBar) {
      tile.setPointerCapture(event.pointerId);
      tile.classList.add("is-scrubbing");
      seekToPointer(event);
    }
  });
  tile.addEventListener("pointermove", (event) => {
    if (!drag || drag.id !== event.pointerId) return;
    if (!drag.scrubbing) {
      const dx = Math.abs(event.clientX - drag.x);
      if (dx < DRAG_START_PX || dx < Math.abs(event.clientY - drag.y)) return;
      drag.scrubbing = true;
      tile.setPointerCapture(event.pointerId);
      tile.classList.add("is-scrubbing");
    }
    seekToPointer(event);
  });
  const endDrag = (event, cancelled) => {
    if (!drag || drag.id !== event.pointerId) return;
    const { scrubbing } = drag;
    drag = null;
    tile.classList.remove("is-scrubbing");
    if (cancelled) return;
    if (!scrubbing) toggle();
    else if (audio.paused) play();
  };
  tile.addEventListener("pointerup", (event) => endDrag(event, false));
  tile.addEventListener("pointercancel", (event) => endDrag(event, true));
  tile.addEventListener("keydown", (event) => {
    if (event.target !== tile) return;
    if (event.key === " " || event.key === "Enter") toggle();
    else if (event.key === "ArrowRight") seekBy(SKIP_SECONDS);
    else if (event.key === "ArrowLeft") seekBy(-SKIP_SECONDS);
    else return;
    event.preventDefault();
  });
  return tile;
}

function renderMedia(block, title) {
  const fig = el("figure", "tile tile-media");
  if (block.kind === "embed") {
    const src = clean(block.src);
    if (!src) return null;
    const height = Number(block.height);
    const looksVideo = /youtube|vimeo|drive\.google/.test(src) || !(height > 0);
    fig.appendChild(iframePlayer(src, title, { video: looksVideo, height: height > 0 ? height : 166 }));
  } else {
    const url = clean(block.url);
    if (!url) return null;
    const player = playerFromUrl(url, block.start);
    if (player && player.type === "audio") return soundTile(player.src, block.label, block.caption);
    if (player && player.type === "iframe") {
      fig.appendChild(iframePlayer(player.src, title, { video: player.video, height: player.height }));
    } else if (player) {
      const media = document.createElement(player.type);
      media.src = player.src;
      media.controls = true;
      media.preload = "metadata";
      fig.appendChild(media);
    } else {
      return linkTile(url, block.label || (block.kind === "video" ? "Watch" : "Listen"), block.caption, block.kind);
    }
  }
  caption(fig, block.caption);
  return fig;
}

function textTile(label, text, { head = "", isPrivate = false } = {}) {
  const tile = el("article", `tile tile-text tile-pre${isPrivate ? " is-private" : ""}`);
  const top = el("p", "tile-label", [label, head].filter(Boolean).join(" · "));
  if (isPrivate) top.appendChild(el("span", "event-private-tag", "private"));
  tile.appendChild(top);
  appendRichText(tile, text);
  return tile.childNodes.length > 1 ? tile : null;
}

function shuffle(values) {
  const result = [...values];
  for (let i = result.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}

/**
 * Every block becomes a tile of one gapless wall (the photos.html look). The `head` tiles (info,
 * about) come first; the rest are shuffled on every visit ("gallery" layout: photos first).
 */
function renderBlocks(container, folder, docs, title, head, extraBlocks = []) {
  if (playingSound) playingSound.pause();
  container.innerHTML = "";
  const tiles = [];
  for (const block of [...extraBlocks, ...docs.blocks]) {
    if (block.kind === "photo") {
      const src = resolveSrc(folder, block.src);
      if (src) tiles.push({ photo: { src, credit: block.credit, caption: block.caption, width: Number(block.w), height: Number(block.h) } });
      continue;
    }
    let node = null;
    if (block.kind === "video" || block.kind === "audio" || block.kind === "embed") node = renderMedia(block, title);
    else if (block.kind === "sound" && clean(block.src)) node = soundTile(resolveSrc(folder, block.src), block.label, block.caption);
    else if (block.kind === "note") node = textTile("note", block.text, { head: [clean(block.title), formatDate(block.date)].filter(Boolean).join(" · "), isPrivate: block.private });
    else if (block.kind === "link" && clean(block.url)) node = linkTile(clean(block.url), block.label, block.caption);
    else if (block.kind === "file" && clean(block.src)) {
      const label = clean(block.label) || clean(block.src).split("/").pop();
      const url = resolveSrc(folder, block.src);
      node = block.score === true
        ? scoreTile(url, label, block.caption, title)
        : linkTile(url, label, block.caption, "file");
    }
    if (node) tiles.push({ node });
  }

  const ordered = docs.layout === "gallery"
    ? [...shuffle(tiles.filter((t) => t.photo)), ...shuffle(tiles.filter((t) => !t.photo))]
    : shuffle(tiles);
  ordered.unshift(...head.map((node) => ({ node })));

  // Photo tiles come from photo-wall.js; rendered into the wall itself so its click handler
  // (open full size) keeps working after they are moved into the columns.
  const photos = ordered.filter((t) => t.photo).map((t) => t.photo);
  renderPhotoWall(container, photos);
  const links = new Map([...container.querySelectorAll(".photo-link")].map((a) => [a.dataset.photoSrc, a]));
  walls.set(container, { tiles: ordered.map((t) => (t.photo ? links.get(t.photo.src) : t.node)).filter(Boolean), columns: 0 });
  layoutWall(container);
  return tiles.length;
}

// ------------------------------------------------------------------ masonry

const TILE_WIDTH = 400; // px: about one column per 400 px of screen, at most one per tile
const walls = new Map(); // wall container → { tiles, columns } (a performance of a piece has two walls)

/** Gapless masonry: each tile goes into the currently shortest column. */
function layoutWall(container, force = false) {
  const wall = walls.get(container);
  if (!wall) return;
  const columns = Math.max(1, Math.min(wall.tiles.length, Math.round(container.clientWidth / TILE_WIDTH) || 1));
  if (columns === wall.columns && !force) return;
  wall.columns = columns;
  const cols = Array.from({ length: columns }, () => el("div", "wall-column"));
  container.replaceChildren(...cols);
  for (const tile of wall.tiles) {
    const shortest = cols.reduce((a, b) => (b.offsetHeight < a.offsetHeight ? b : a));
    shortest.appendChild(tile);
  }
}

let wallResize = 0;
addEventListener("resize", () => {
  clearTimeout(wallResize);
  wallResize = setTimeout(() => {
    for (const container of walls.keys()) layoutWall(container);
  }, 200);
});


/** Insert private notes ([{ text, date, pos }]) at their positions in the full block list. */
function withPrivateNotes(docs, notes) {
  if (!notes.length) return docs;
  const blocks = [...docs.blocks];
  [...notes]
    .sort((a, b) => (Number(a.pos) || 0) - (Number(b.pos) || 0))
    .forEach((n) => {
      const pos = Math.max(0, Math.min(blocks.length, Number.isFinite(Number(n.pos)) ? Number(n.pos) : blocks.length));
      blocks.splice(pos, 0, { kind: "note", text: n.text, date: n.date, title: n.title, private: true });
    });
  return { ...docs, blocks };
}

/** Private notes of each key (an entry id, or workPrivateKey(slug) for a piece): a list per key. */
async function loadPrivateNotes(keys) {
  const none = keys.map(() => []);
  let flag = "";
  try { flag = localStorage.getItem(ADMIN_BROWSER_FLAG) || ""; } catch { /* private mode */ }
  if (flag !== "1") return none;
  try {
    const [{ FIREBASE_CONFIG, ADMIN_UID }, appMod, authMod, dbMod] = await Promise.all([
      import("./firebase-config.js"),
      import(`https://www.gstatic.com/firebasejs/${SDK}/firebase-app.js`),
      import(`https://www.gstatic.com/firebasejs/${SDK}/firebase-auth.js`),
      import(`https://www.gstatic.com/firebasejs/${SDK}/firebase-database.js`)
    ]);
    const app = appMod.initializeApp(FIREBASE_CONFIG);
    const auth = authMod.getAuth(app);
    const user = await new Promise((resolve) => {
      const off = authMod.onAuthStateChanged(auth, (u) => { off(); resolve(u); });
    });
    if (!user || user.uid !== ADMIN_UID) return none;
    const db = dbMod.getDatabase(app);
    return await Promise.all(keys.map(async (key) => {
      const value = (await dbMod.get(dbMod.ref(db, `${PRIVATE_DOCS_PATH}/${key}`))).val();
      const list = value && Array.isArray(value.notes) ? value.notes : value && value.notes ? Object.values(value.notes) : [];
      return list.filter((n) => n && typeof n.text === "string" && n.text.trim());
    }));
  } catch (error) {
    console.warn("event: private notes unavailable", error);
    return none;
  }
}

// ------------------------------------------------------------------ a piece performed more than once

/** "24 Nov 2026 | Komorní sál JAMU, Brno": one performance, for headings and the list. */
function performanceLine(item) {
  return [formatDateRange(item), [clean(item.venue) || clean(item.place), clean(item.city)].filter(Boolean).join(", ")]
    .filter(Boolean).join(" | ");
}

function wallHeading(text) {
  return el("h2", "wall-heading", text);
}

/** Every performance of the piece, oldest first; this one marked, the others linked. */
function performancesTile(performances, currentId) {
  const tile = el("div", "tile tile-text");
  tile.appendChild(el("p", "tile-label", "performances"));
  for (const p of performances) {
    const line = el("p", "event-performance");
    if (p.id === currentId) {
      line.appendChild(el("strong", "", performanceLine(p)));
      line.appendChild(el("span", "tile-dim", " (this page)"));
    } else {
      line.appendChild(makeLink(pageHref(p), `${performanceLine(p)} →`));
    }
    tile.appendChild(line);
  }
  return tile;
}

async function loadPiece(slug, items) {
  let docs = normalizeWork(null);
  try {
    const resp = await fetch(workFolder(slug) + DOCS_FILE, { cache: "no-cache" });
    if (resp.ok) docs = normalizeWork(await resp.json());
  } catch (error) {
    console.warn("event: the piece's docs.json unavailable", error);
  }
  const performances = items
    .filter((i) => i && workOf(i) === slug && isValidReleaseId(i.id))
    .sort((a, b) => String(a.date || "").localeCompare(String(b.date || "")));
  return { slug, docs, performances, title: docs.title || slug.replace(/-/g, " ") };
}

/** events/<id>/docs.json of an entry with `"docs": true`. */
async function loadDocs(item, id) {
  let docs = { layout: "flow", intro: "", blocks: [] };
  if (hasDocs(item)) {
    try {
      const resp = await fetch(eventFolder(id) + DOCS_FILE, { cache: "no-cache" });
      if (resp.ok) docs = normalizeDocs(await resp.json());
    } catch (error) {
      console.warn("event: docs.json unavailable", error);
    }
  }
  return docs;
}

// ------------------------------------------------------------------ the printed document

/** What the page prints for an entry (js/event-print.js). */
function printData(item, id, docs, fromRelease, piece) {
  const title = clean(item.title) || clean(item.event) || "Untitled";
  const isOther = (text) => text && text.toLowerCase() !== title.toLowerCase();
  const alt = [item.titleEn, item.titleCs, item.titleSecondary, item.titleAlt].map(clean).find(isOther);
  const roles = (Array.isArray(item.artistRoles) ? item.artistRoles : [])
    .map((r) => clean(r).replace(/-/g, " "))
    .filter((r) => r && r !== "release artist" && r !== "maker");
  return {
    id,
    title,
    subtitles: alt ? [alt] : [],
    facts: [
      ["Date", formatDateRange(item)],
      ["Place", [clean(item.venue) || clean(item.place), clean(item.city), clean(item.country)].filter(Boolean).join(", ")],
      ["Event", isOther(clean(item.event)) ? clean(item.event) : ""],
      ["Form", clean(item.format) || clean(item.type)],
      ["With", formatCollaborators(item.collaborators)],
      ["Role", roles.join(", ")]
    ],
    context: clean(item.context) || clean(item.notes),
    parts: [
      { folder: `${EVENTS_DIR}/${id}`, abstract: clean(item.abstract), intro: docs.intro, blocks: [...fromRelease, ...docs.blocks] },
      ...(piece ? [{ folder: `${WORKS_DIR}/${piece.slug}`, ...piece.docs }] : [])
    ],
    piece: piece ? { title: piece.title, performances: piece.performances.map((p) => performanceLine(p).replace(" | ", ", ")) } : null
  };
}

function renderPrint(item, id, docs, fromRelease, piece) {
  renderPrintDocument(printData(item, id, docs, fromRelease, piece));
}

// ------------------------------------------------------------------ the portfolio

async function renderPortfolio(params) {
  const title = "Petr Němec — Portfolio"; // also the PDF's suggested file name
  document.title = title;
  document.getElementById("event-title").textContent = "Portfolio";
  let items = [];
  try {
    items = await fetchAllReleases();
  } catch (error) {
    console.warn("portfolio: releases unavailable", error);
  }
  const asked = clean(params.get("portfolio")).split(",").map(clean).filter(isValidReleaseId);
  const isPicked = asked.length ? (i) => asked.includes(i.id) : (i) => i.portfolio === true && i.hidden !== true;
  const units = portfolioUnits(items.filter((i) => i && isValidReleaseId(i.id)), isPicked);
  if (!units.length) {
    showStatus("No works in the portfolio.");
    return;
  }

  // each work: what its documentation page prints (a piece: its newest picked performance's page)
  const pieces = new Map();
  const works = await Promise.all(units.map(async (u) => {
    const item = u.kind === "work" ? u.performances[u.performances.length - 1].item : u.item;
    const slug = workOf(item);
    if (slug && !pieces.has(slug)) pieces.set(slug, loadPiece(slug, items));
    const docs = await loadDocs(item, item.id);
    return { item, docs, piece: slug ? await pieces.get(slug) : null, fromRelease: releaseBlocks(item, docs.blocks) };
  }));

  const withPrivate = params.has("private");
  if (withPrivate) {
    const keys = works.map((w) => [w.item.id, w.piece ? workPrivateKey(w.piece.slug) : ""]);
    const notes = await loadPrivateNotes(keys.flat().filter(Boolean));
    let k = 0;
    for (const w of works) {
      w.docs = withPrivateNotes(w.docs, notes[k++]);
      if (w.piece) w.piece = { ...w.piece, docs: withPrivateNotes(w.piece.docs, notes[k++]) };
    }
  }

  const doc = document.createElement("article");
  doc.id = "event-print";
  doc.innerHTML = works.map((w, n) => {
    const data = { ...printData(w.item, w.item.id, w.docs, w.fromRelease, w.piece), includePrivate: withPrivate };
    return `<div class="event-print-work"${n ? ' style="break-before: page"' : ""}>${printDocumentHtml(data)}</div>`;
  }).join("");
  document.body.appendChild(doc);
  document.documentElement.classList.add("has-print-doc");

  const status = document.getElementById("event-status");
  status.hidden = false;
  status.textContent = `${works.length} ${works.length === 1 ? "work" : "works"}, each as its documentation page prints. In the print dialog choose "Save as PDF". `;
  const again = el("button", "event-print-again", "print again");
  again.type = "button";
  again.style.cssText = "font: inherit; color: inherit; background: none; border: 0; padding: 0; text-decoration: underline; text-underline-offset: 3px; cursor: pointer;";
  again.addEventListener("click", () => window.print());
  status.appendChild(again);

  // print once the photos and video stills are in (a still may first fall back to a smaller one),
  // or after a while without them
  const ready = () => [...doc.querySelectorAll("img")].every((img) => img.complete
    && !(/maxresdefault/.test(img.src) && img.naturalWidth <= 120));
  for (let waited = 0; waited < 10000 && !ready(); waited += 200) await new Promise((r) => setTimeout(r, 200));
  window.print();
}

// ------------------------------------------------------------------ page

function showStatus(text, withDatesLink = true) {
  const status = document.getElementById("event-status");
  status.hidden = false;
  status.textContent = text;
  if (withDatesLink) {
    status.append(" ");
    status.appendChild(makeLink("dates.html", "See all dates."));
  }
}

// Back: to the page that opened this one (dates, CV, home), else to the dates list.
document.querySelector("[data-back]")?.addEventListener("click", (event) => {
  let sameSite = false;
  try { sameSite = !!document.referrer && new URL(document.referrer).origin === location.origin; } catch { /* no referrer */ }
  if (sameSite && history.length > 1) {
    event.preventDefault();
    history.back();
  }
});

/** The entry's id: from /events/<id>/ or ?e=<id>. */
function requestedId(params) {
  const inPath = location.pathname.match(/\/events\/([^/]+)\/(?:index\.html)?$/);
  return inPath ? inPath[1] : clean(params.get("e"));
}

/** Show the public address, so that a link copied from the address bar has the entry's preview. */
function showPublicAddress(item) {
  if (!location.pathname.endsWith("/event.html") || !hasPublicPage(item)) return;
  const root = new URL("./", location.href).href;
  if (!document.querySelector("base")) {
    const base = document.createElement("base"); // relative addresses keep starting at the site's root
    base.href = root;
    document.head.prepend(base);
  }
  history.replaceState(history.state, "", new URL(publicPageHref(item), root).href + location.hash);
}

async function init() {
  const container = document.getElementById("event-blocks");
  if (!container) return;
  const params = new URLSearchParams(location.search);
  if (params.has("portfolio")) {
    await renderPortfolio(params);
    return;
  }
  const id = requestedId(params);
  if (!isValidReleaseId(id)) {
    showStatus("No event given.");
    return;
  }

  let item = null;
  let items = [];
  try {
    items = await fetchAllReleases();
    item = items.find((i) => i && i.id === id) || null;
  } catch (error) {
    console.warn("event: releases unavailable", error);
  }
  if (!item) {
    showStatus("This event isn't listed (anymore).");
    return;
  }
  showPublicAddress(item);
  const info = renderInfo(item, id);
  const about = textTile("about", clean(item.abstract));
  const title = clean(item.title) || clean(item.event) || "Event";

  const docs = await loadDocs(item, id);
  // pinned first, in reading order: info, the abstract ("about"), docs.json's longer text ("more")
  const head = [info, about, docs.intro ? textTile("more", docs.intro) : null].filter(Boolean);
  const fromRelease = releaseBlocks(item, docs.blocks);
  const folder = eventFolder(id);

  // a performance of a piece: this wall is "this performance", the piece gets a wall of its own
  const slug = workOf(item);
  const piece = slug ? await loadPiece(slug, items) : null;
  let pieceWall = null;
  let pieceHead = [];
  if (piece) {
    container.before(wallHeading(`this performance: ${performanceLine(item)}`));
    const section = el("section", "event-piece");
    section.appendChild(wallHeading(`${piece.title}: the piece`));
    pieceWall = el("div", "event-wall");
    section.appendChild(pieceWall);
    container.after(section);
    pieceHead = [
      textTile("the piece", piece.docs.abstract),
      piece.docs.intro ? textTile("more", piece.docs.intro) : null,
      performancesTile(piece.performances, id)
    ].filter(Boolean);
    renderBlocks(pieceWall, workFolder(piece.slug), piece.docs, piece.title, pieceHead);
  }

  const shown = renderBlocks(container, folder, docs, title, head, fromRelease);
  renderPrint(item, id, docs, fromRelease, piece);
  if (!shown && head.length < 2 && !piece) showStatus("No documentation yet.", false);

  const [privateNotes, piecePrivate] = await loadPrivateNotes(piece ? [id, workPrivateKey(piece.slug)] : [id]);
  if (privateNotes.length || (piecePrivate && piecePrivate.length)) document.getElementById("event-status").hidden = true;
  if (privateNotes.length) renderBlocks(container, folder, withPrivateNotes(docs, privateNotes), title, head, fromRelease);
  if (piecePrivate && piecePrivate.length) {
    renderBlocks(pieceWall, workFolder(piece.slug), withPrivateNotes(piece.docs, piecePrivate), piece.title, pieceHead);
  }
}

init();
