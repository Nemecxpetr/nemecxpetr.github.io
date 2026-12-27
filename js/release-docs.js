/**
 * Event documentation: shared helpers.
 *
 * Every entry in assets/releases.json has a stable `"id"` (e.g. "2026-11-24-melting-giants-brno")
 * and with it a page, `/events/<id>/` (or `event.html?e=<id>`: the same page, see pageHref): description, facts, links and player come from the
 * entry itself (typed once, in releases.json). An entry with `"docs": true` also has a folder
 * `events/<id>/` holding `docs.json` (the blocks, in edit order) and its photos / files, which
 * the same page shows as well. CV, dates and home link every past entry to its page.
 * Entries and documentation are added on admin/releases.html (phone or computer).
 * `node tools/check-docs.mjs` checks that ids, flags, folders and files agree.
 *
 * docs.json:
 *   { "layout": "flow" | "gallery",   (the page shows every block as a tile of one wall, shuffled on
 *                                       each visit; flow: all mixed, gallery: photos first, then the rest)
 *     "intro": "text",
 *     "blocks": [
 *       { "kind": "photo", "src": "01-soundcheck.webp", "w": 1600, "h": 1067, "caption": "", "credit": "@x" },
 *       { "kind": "video", "url": "https://youtu.be/…", "caption": "" },        (YouTube, Vimeo, Drive, .mp4)
 *       { "kind": "audio", "url": "https://soundcloud.com/…", "caption": "" },  (SoundCloud, .mp3)
 *       { "kind": "sound", "src": "rain.mp3", "label": "rain on the roof", "caption": "" },
 *                                    (a short sound file in the folder: the tile itself is the player)
 *       { "kind": "embed", "src": "https://…player…", "height": 300, "caption": "" },
 *       { "kind": "link",  "url": "https://…", "label": "Review", "caption": "" },
 *       { "kind": "note",  "text": "…", "date": "2026-11-25" },
 *       { "kind": "file",  "src": "programme.pdf", "label": "Programme" },
 *       { "kind": "file",  "src": "score.pdf", "label": "Score", "score": true } ] }
 *                                    ("score": the tile adds the "write to me to perform it" note)
 *
 * Private notes are not in the repo: they live in the Firebase database under
 * `private/docs/<id>` (readable only by the admin account) and appear on the event page only
 * for that account.
 *
 * Pieces performed more than once: entries with the same `"work": "<slug>"` (e.g. the Praha and
 * Brno concerts of Melting Giants) are performances of one piece. The piece has documentation of
 * its own, shared by all of them, in `works/<slug>/docs.json`: the same format as above plus
 *   "title": "Melting Giants", "abstract": "what the piece is"
 * (its private notes: `private/docs/work~<slug>`). Each performance keeps its own
 * events/<id>/ for that night; its page shows both, labelled ("this performance" / "the piece").
 */

export const EVENTS_DIR = "events";
export const DOCS_FILE = "docs.json";
export const PRIVATE_DOCS_PATH = "private/docs";
export const WORKS_DIR = "works";
/** Set by admin/releases.html after signing in, so the public event page only loads Firebase
 *  (to show private notes) in the admin's own browser. */
export const ADMIN_BROWSER_FLAG = "releasesAdmin.signedIn";
export const BLOCK_KINDS = ["photo", "video", "audio", "sound", "embed", "link", "note", "file"];

/** Sound files a "sound" block may hold (formats every current browser plays). */
export const SOUND_FILE_RE = /\.(mp3|m4a|aac|ogg|oga|opus|wav|flac)$/i;

export function slugify(value, maxLength = 40) {
  const slug = String(value || "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return slug.slice(0, maxLength).replace(/-+$/g, "");
}

/** "<date>-<slug of title or event>", made unique against `taken` (a Set of ids). */
export function makeReleaseId(item, taken = new Set()) {
  const date = /^\d{4}-\d{2}-\d{2}$/.test(String(item && item.date)) ? item.date : "undated";
  const slug = slugify((item && (item.title || item.event)) || "") || "event";
  const base = `${date}-${slug}`;
  let id = base;
  for (let n = 2; taken.has(id); n += 1) id = `${base}-${n}`;
  return id;
}

export function isValidReleaseId(id) {
  return typeof id === "string" && /^[a-z0-9][a-z0-9-]{0,79}$/.test(id);
}

/** The entry has a documentation folder (events/<id>/docs.json) with photos, notes, files … */
export function hasDocs(item) {
  return Boolean(item && item.docs === true && isValidReleaseId(item.id));
}

/** Every entry with an id has a page: built from releases.json (description, facts, links,
 *  player), plus the blocks of docs.json when there is one. */
export function hasPage(item) {
  return Boolean(item && isValidReleaseId(item.id));
}

/** Are the /events/<id>/ pages being published? Off while GitHub Actions can't run (the account's
 *  billing lock, 2026-12-27): links then use event.html?e=<id>. To turn them on: set this to true,
 *  uncomment "push" in .github/workflows/publish.yml, and set Settings > Pages > Source to
 *  "GitHub Actions". */
const EVENT_PAGES_PUBLISHED = false;

const scriptPageHref = (item) => `event.html?e=${encodeURIComponent(item.id)}`;

/** The entry's public address, relative to the site: `events/<id>/`. That page is event.html with
 *  the entry's own title, description and picture in it, for link previews (Messenger, WhatsApp …
 *  don't run scripts). tools/build-event-pages.mjs makes it when the site is published, so it
 *  isn't in the repo. */
export function publicPageHref(item) {
  if (!hasPage(item)) return "";
  return EVENT_PAGES_PUBLISHED ? `${EVENTS_DIR}/${encodeURIComponent(item.id)}/` : scriptPageHref(item);
}

/** False where the published pages don't exist: on a local copy of the site, and for an entry that
 *  is only in the database so far (see releases-source.js). */
export function hasPublicPage(item) {
  const host = typeof location === "undefined" ? "" : location.hostname;
  const isLocal = !host || host === "localhost" || /^[\d.]+$/.test(host);
  return EVENT_PAGES_PUBLISHED && hasPage(item) && !item._remoteId && !isLocal;
}

/** Relative link to the entry's page. */
export function pageHref(item) {
  if (!hasPage(item)) return "";
  return hasPublicPage(item) ? publicPageHref(item) : scriptPageHref(item);
}

export function eventFolder(id, base = "") {
  return `${base}${EVENTS_DIR}/${id}/`;
}

export function isValidWorkSlug(slug) {
  return typeof slug === "string" && /^[a-z0-9][a-z0-9-]{0,59}$/.test(slug);
}

/** The piece an entry is a performance of (its `work` slug), or "". */
export function workOf(item) {
  const slug = item && typeof item.work === "string" ? item.work.trim() : "";
  return isValidWorkSlug(slug) ? slug : "";
}

export function workFolder(slug, base = "") {
  return `${base}${WORKS_DIR}/${slug}/`;
}

/** Where a piece's private notes are (next to the entries' ones, so the same database rules apply). */
export function workPrivateKey(slug) {
  return `work~${slug}`;
}

function parseUrl(url) {
  try {
    // "&amp;" from pasted embed code would hide the parameters after it (e.g. a video's start)
    return new URL(String(url || "").trim().replace(/&amp;/gi, "&"));
  } catch {
    return null;
  }
}

function parseStartSeconds(value) {
  if (!value) return 0;
  if (/^\d+$/.test(value)) return Number(value);
  const m = String(value).match(/^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/);
  return m ? (Number(m[1] || 0) * 3600) + (Number(m[2] || 0) * 60) + Number(m[3] || 0) : 0;
}

/**
 * What a pasted video/audio link can be shown as:
 *   { type: "iframe", src, video: true|false, height }  or  { type: "video"|"audio", src }  or  null (show as a link)
 */
export function playerFromUrl(url, start = 0) {
  const u = parseUrl(url);
  if (!u) return null;
  const host = u.hostname.replace(/^www\.|^m\./, "");
  const path = u.pathname;

  // YouTube
  let yt = "";
  if (host === "youtu.be") yt = path.slice(1).split("/")[0];
  else if (/(^|\.)youtube(-nocookie)?\.com$/.test(host)) {
    yt = u.searchParams.get("v") || (path.match(/^\/(?:embed|shorts|live)\/([^/?#]+)/) || [])[1] || "";
  }
  if (yt) {
    const t = Number(start) || parseStartSeconds(u.searchParams.get("t") || u.searchParams.get("start"));
    return { type: "iframe", video: true, src: `https://www.youtube-nocookie.com/embed/${encodeURIComponent(yt)}${t ? `?start=${t}` : ""}` };
  }
  // Vimeo
  if (host === "vimeo.com" || host === "player.vimeo.com") {
    const id = (path.match(/(\d{5,})/) || [])[1];
    if (id) return { type: "iframe", video: true, src: `https://player.vimeo.com/video/${id}` };
  }
  // Google Drive file (share it as "anyone with the link")
  if (host === "drive.google.com") {
    const id = (path.match(/\/file\/d\/([^/]+)/) || [])[1] || u.searchParams.get("id");
    if (id) return { type: "iframe", video: true, src: `https://drive.google.com/file/d/${encodeURIComponent(id)}/preview` };
  }
  // SoundCloud
  if (host === "soundcloud.com" || host === "on.soundcloud.com") {
    return {
      type: "iframe",
      video: false,
      height: 166,
      src: `https://w.soundcloud.com/player/?url=${encodeURIComponent(u.href)}&color=%23e8bc88&auto_play=false&show_comments=false&show_user=true&show_reposts=false&visual=false`
    };
  }
  // Direct media files
  if (/\.(mp4|webm|mov|m4v)$/i.test(path)) return { type: "video", src: u.href };
  if (/\.(mp3|ogg|wav|m4a|flac|aac)$/i.test(path)) return { type: "audio", src: u.href };
  return null;
}

/** Turn a docs.json value into the list of blocks the page can show (unknown/broken ones dropped). */
export function normalizeDocs(raw) {
  const docs = raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
  const blocks = Array.isArray(docs.blocks) ? docs.blocks : Array.isArray(raw) ? raw : [];
  return {
    layout: docs.layout === "gallery" ? "gallery" : "flow",
    intro: typeof docs.intro === "string" ? docs.intro : "",
    blocks: blocks.filter((b) => b && typeof b === "object" && BLOCK_KINDS.includes(b.kind))
  };
}

/** A piece's works/<slug>/docs.json: like normalizeDocs, plus the piece's title and abstract. */
export function normalizeWork(raw) {
  const docs = raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
  const text = (value) => (typeof value === "string" ? value.trim() : "");
  return { title: text(docs.title), abstract: text(docs.abstract), ...normalizeDocs(raw) };
}
