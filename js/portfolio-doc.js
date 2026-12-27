/**
 * The portfolio: entries of assets/releases.json with `"portfolio": true` (picked with ☆ on
 * admin/releases.html). Shared by
 *   - index.html: the portfolio tiles (title, `medium`, year), each opening the work's
 *     documentation page, and "Portfolio PDF";
 *   - admin/releases.html: the portfolio PDF, optionally with private notes.
 * Performances of one piece (`"work": "<slug>"`) are one work: the piece, with its works/<slug>/
 * documentation and the picked performances under it.
 */

import {
  DOCS_FILE, EVENTS_DIR, WORKS_DIR, normalizeDocs, normalizeWork, playerFromUrl, workOf, workPrivateKey
} from "./release-docs.js";

export const SITE = "https://pjotrgerman.xyz/";
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
export const fmtDate = (iso) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || ""));
  return m ? `${Number(m[3])} ${MONTHS[Number(m[2]) - 1]} ${m[1]}` : String(iso || "");
};
const byDateDesc = (a, b) => String(b.date || "").localeCompare(String(a.date || ""));
const byDateAsc = (a, b) => String(a.date || "").localeCompare(String(b.date || ""));
const absUrl = (url) => { try { return new URL(url, SITE).href; } catch { return ""; } };
/** A photo/file of a folder (events/<id> or works/<slug>): `base` is where the site root is. */
export const fileUrl = (folder, src, base) => (/^(https?:)?\/\//i.test(src) || src.startsWith("/")
  ? src
  : `${base}${folder}/${String(src).replace(/^\.\//, "")}`);
/** A YouTube player URL → a link to watch it (from the same second, if it starts later). */
export const watchUrl = (url) => {
  const yt = /youtube(?:-nocookie)?\.com\/embed\/([\w-]{6,})/.exec(String(url || ""));
  if (!yt) return url;
  const start = /[?&](?:amp;)?start=(\d+)/.exec(url);
  return `https://youtu.be/${yt[1]}${start ? `?t=${start[1]}` : ""}`;
};
const link = (url, text) => `<a href="${esc(url)}">${esc(text)}</a>`;

// The same text rules as the event page (js/event-page.js appendRichText): paragraphs, line
// breaks, bare URLs and [name](https://…) linked, a line of ________ as a rule.
const RICH = /\[((?:[^[\]]|\[[^[\]]*\])+)\]\((https?:\/\/[^\s)]+)\)|https?:\/\/[^\s<>"]+[^\s<>".,;:!?)]/g;
export function richLine(line) {
  let html = "";
  let last = 0;
  for (const m of line.matchAll(RICH)) {
    html += esc(line.slice(last, m.index)) + (m[1] ? link(m[2], m[1]) : link(m[0], m[0]));
    last = m.index + m[0].length;
  }
  return html + esc(line.slice(last));
}
export const paragraphs = (text) => String(text || "").replace(/\r\n/g, "\n").split(/\n{2,}/).map((p) => p.trim()).filter(Boolean);

/** Rich text as <div class="pf-text"> paragraphs (the printable document). */
export function richText(text, cls = "") {
  return paragraphs(text).map((para) => {
    let html = "";
    let afterRule = true;
    for (const line of para.split("\n")) {
      if (/^\s*[_\-=─]{8,}\s*$/.test(line)) { html += "<hr />"; afterRule = true; continue; }
      if (!afterRule) html += "<br />";
      afterRule = false;
      html += richLine(line);
    }
    return `<div class="pf-text${cls ? ` ${cls}` : ""}">${html}</div>`;
  }).join("");
}

/** Rich text inline (inside one <p>): paragraphs separated by an empty line. */
export function richInline(text) {
  return paragraphs(text).map((p) => p.split("\n").map(richLine).join("<br />")).join("<br /><br />");
}

// ------------------------------------------------------------------ the selection

/**
 * The works to show, newest first: each picked entry, except that the picked performances of a
 * piece become one { kind: "work" } unit, placed where its newest picked performance is.
 *   { kind: "event", item }  |  { kind: "work", slug, performances: [picked, oldest first], all: [every performance] }
 */
export function portfolioUnits(items, isPicked = (i) => i.portfolio === true) {
  const list = items.filter((i) => i && typeof i.id === "string" && isPicked(i)).sort(byDateDesc);
  const units = [];
  const pieces = new Map();
  for (const item of list) {
    const slug = workOf(item);
    if (!slug) { units.push({ kind: "event", item }); continue; }
    if (!pieces.has(slug)) {
      const unit = {
        kind: "work", slug, performances: [],
        all: items.filter((i) => i && workOf(i) === slug).sort(byDateAsc)
      };
      pieces.set(slug, unit);
      units.push(unit);
    }
    pieces.get(slug).performances.unshift({ kind: "event", item });
  }
  return units;
}

/** The box / anchor id: "work-<piece slug>", or "work-<entry id without its date>". */
export function unitKey(unit) {
  return unit.kind === "work" ? unit.slug : unit.item.id.replace(/^\d{4}-\d{2}-\d{2}-/, "");
}

async function fetchDocs(url, normalize) {
  try {
    const resp = await fetch(url, { cache: "no-cache" });
    if (resp.ok) return { docs: normalize(await resp.json()), error: "" };
    return { docs: normalize(null), error: resp.status === 404 ? "" : `documentation could not be read (${resp.status})` };
  } catch (error) {
    return { docs: normalize(null), error: `documentation could not be read (${error.message})` };
  }
}

/**
 * Each unit with its docs.json (and its performances', for a piece). `base`: where the site root
 * is from this page ("" or "../"). `privateNotes(key)`: async → notes, only when asked for them.
 */
export async function loadUnits(units, { base = "", privateNotes = null } = {}) {
  const one = async (unit) => {
    const isWork = unit.kind === "work";
    const folder = isWork ? `${WORKS_DIR}/${unit.slug}` : `${EVENTS_DIR}/${unit.item.id}`;
    const normalize = isWork ? normalizeWork : normalizeDocs;
    const errors = [];
    let docs = normalize(null);
    if (isWork || unit.item.docs === true) {
      const got = await fetchDocs(`${base}${folder}/${DOCS_FILE}`, normalize);
      docs = got.docs;
      if (got.error) errors.push(got.error);
    }
    let notes = [];
    if (privateNotes) {
      try {
        notes = await privateNotes(isWork ? workPrivateKey(unit.slug) : unit.item.id);
      } catch (error) {
        errors.push(`private notes could not be read (${error.message})`);
      }
    }
    return { ...unit, folder, docs, notes, errors };
  };
  return Promise.all(units.map(async (u) => (u.kind === "work"
    ? { ...(await one(u)), performances: await Promise.all(u.performances.map(one)) }
    : one(u))));
}

// ------------------------------------------------------------------ facts of a work

export const unitTitle = (u) => (u.kind === "work"
  ? (u.docs && u.docs.title) || u.slug.replace(/-/g, " ")
  : u.item.title || u.item.event || u.item.id);

const unitItems = (u) => (u.kind === "work" ? u.performances.map((p) => p.item) : [u.item]);

export function unitYears(u) {
  const years = [...new Set((u.kind === "work" ? u.all : [u.item]).map((i) => String(i.date || "").slice(0, 4)).filter(Boolean))].sort();
  return years.length > 1 ? `${years[0]}–${years[years.length - 1]}` : years[0] || "";
}

/** The short line for the home tiles: the entry's `medium` (a piece: its newest performance's). */
export const unitMedium = (u) => unitItems(u).slice().reverse().map((i) => i.medium).find(Boolean) || "";

export function unitRoles(u) {
  const roles = unitItems(u).flatMap((i) => (Array.isArray(i.artistRoles) ? i.artistRoles : []))
    .filter((r) => r && r !== "release-artist" && r !== "maker")
    .map((r) => String(r).replace(/-/g, " "));
  return [...new Set(roles)].join(", ");
}

export function unitCollaborators(u) {
  const seen = new Set();
  const out = [];
  for (const c of unitItems(u).flatMap((i) => (Array.isArray(i.collaborators) ? i.collaborators : []))) {
    const name = typeof c === "string" ? c : c && c.name;
    if (!name || seen.has(name)) continue;
    seen.add(name);
    out.push(typeof c === "string" || !c.role ? name : `${name} (${c.role})`);
  }
  return out.join(", ");
}

export const placeLine = (item) => [item.venue, item.city, item.country].filter(Boolean).join(", ");
const whenLine = (item) => fmtDate(item.date) + (item.dateEnd ? ` – ${fmtDate(item.dateEnd)}` : "");

/** The page a work's box links to: the entry's, or a piece's newest picked performance's. */
export const unitPage = (u) => `event.html?e=${encodeURIComponent((u.kind === "work" ? u.performances[u.performances.length - 1].item : u.item).id)}`;

/**
 * The player for a work's box: { kind: "iframe", src, video, height } | { kind: "audio", src } |
 * { kind: "video", src } | null. Looks at the piece's docs, then each entry (newest first): its
 * `embed`, its docs.json players and sounds, its links.
 */
export function unitPlayer(u, base = "") {
  const fromUrl = (url) => {
    const p = playerFromUrl(url);
    if (!p) return null;
    return p.type === "iframe" ? { kind: "iframe", src: p.src, video: p.video !== false, height: p.height || 166 } : { kind: p.type, src: p.src };
  };
  const fromBlocks = (docs, folder) => {
    for (const b of docs.blocks) {
      if ((b.kind === "video" || b.kind === "audio") && b.url) { const p = fromUrl(b.url); if (p) return p; }
      if (b.kind === "embed" && b.src) return { kind: "iframe", src: b.src, video: !(Number(b.height) > 0), height: Number(b.height) || 166 };
      if (b.kind === "sound" && b.src) return { kind: "audio", src: fileUrl(folder, b.src, base) };
    }
    return null;
  };
  const fromEntry = (e) => {
    const { item } = e;
    const embed = item.embed && item.embed.src ? item.embed : null;
    if (embed) {
      const p = fromUrl(embed.src);
      if (p) return p;
      const bandcamp = /bandcamp\.com/i.test(embed.src);
      return { kind: "iframe", src: embed.src, video: false, height: bandcamp ? 120 : Math.max(120, Math.min(520, Number(embed.height) || 166)) };
    }
    const own = fromBlocks(e.docs, e.folder);
    if (own) return own;
    const links = [item.links && item.links.primary, ...((item.links && item.links.secondary) || [])].filter((l) => l && l.url);
    for (const l of links) { const p = fromUrl(l.url); if (p) return p; }
    return null;
  };
  if (u.kind === "work") {
    const piece = fromBlocks(u.docs, u.folder);
    if (piece) return piece;
    for (const p of u.performances.slice().reverse()) { const got = fromEntry(p); if (got) return got; }
    return null;
  }
  return fromEntry(u);
}

/** HTML for a player (the portfolio box's look: .embed for video, .audio-embed for sound). */
export function playerHtml(player, title) {
  if (!player) return "";
  if (player.kind === "audio") return `<div class="audio-embed"><audio controls preload="none" src="${esc(player.src)}"></audio></div>`;
  if (player.kind === "video") return `<div class="embed"><video controls preload="none" src="${esc(player.src)}"></video></div>`;
  const frame = `<iframe src="${esc(player.src)}" title="${esc(title)}" loading="lazy" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowfullscreen referrerpolicy="strict-origin-when-cross-origin"`;
  return player.video
    ? `<div class="embed">${frame}></iframe></div>`
    : `<div class="audio-embed">${frame} style="height: ${Number(player.height) || 166}px"></iframe></div>`;
}

// ------------------------------------------------------------------ the printable document

/** The longer text, notes, links and photos of an entry or a piece. */
function material({ folder, docs, notes, errors }, opts, { ownLinks = [], embed = null, page = "" } = {}) {
  const blocks = [...docs.blocks];
  // private notes at their places among the blocks, as in the docs editor
  [...notes].sort((a, b) => (Number(a.pos) || 0) - (Number(b.pos) || 0)).forEach((n) => {
    blocks.splice(Math.min(blocks.length, Number(n.pos) || 0), 0, { kind: "note", text: n.text, date: n.date, title: n.title, private: true });
  });

  const parts = [];
  if (docs.intro) parts.push(`<div class="pf-block">${richText(docs.intro)}</div>`);
  for (const b of blocks) {
    if (b.kind !== "note" || !String(b.text || "").trim()) continue;
    const label = ["note", b.title, fmtDate(b.date)].filter(Boolean).join(" · ");
    parts.push(`<div class="pf-note${b.private ? " is-private" : ""}"><p class="pf-label">${esc(label)}${b.private ? ' <span class="pf-private">· private</span>' : ""}</p>${richText(b.text)}</div>`);
  }

  const links = [];
  const seen = new Set();
  const addLink = (url, label, caption = "") => {
    if (!url || seen.has(url)) return;
    seen.add(url);
    links.push({ url, text: [label || url, caption].filter(Boolean).join(" — "), showUrl: Boolean(label) && label !== url });
  };
  ownLinks.filter((l) => l && l.url).forEach((l) => addLink(absUrl(l.url), l.label));
  if (embed && embed.src) addLink(absUrl(watchUrl(embed.src)), "player");
  for (const b of blocks) {
    if (b.kind === "video" || b.kind === "audio" || b.kind === "embed" || b.kind === "link") {
      addLink(absUrl(watchUrl(b.kind === "embed" ? b.src : b.url)), b.label || (b.kind === "link" ? "" : b.kind), b.caption);
    } else if ((b.kind === "file" || b.kind === "sound") && b.src) {
      addLink(fileUrl(folder, b.src, SITE), b.label || String(b.src).split("/").pop(), b.caption);
    }
  }
  if (page) addLink(page, "page on pjotrgerman.xyz");
  if (links.length) {
    parts.push(`<p class="pf-label">links</p><ul class="pf-links">${links.map((l) =>
      `<li>${link(l.url, l.text)}${l.showUrl ? ` <span class="pf-url">${esc(l.url)}</span>` : ""}</li>`).join("")}</ul>`);
  }

  const photos = opts.photos ? blocks.filter((b) => b.kind === "photo" && b.src) : [];
  if (photos.length) {
    parts.push(`<div class="pf-photos">${photos.map((p) => {
      const cap = [p.caption, p.credit].filter(Boolean).join(" · ");
      return `<figure><img src="${esc(fileUrl(folder, p.src, opts.base))}" alt="${esc(p.caption || "")}" />${cap ? `<figcaption>${esc(cap)}</figcaption>` : ""}</figure>`;
    }).join("")}</div>`);
  }
  for (const e of errors) parts.push(`<p class="pf-error">${esc(e)}</p>`);
  return parts.join("");
}

/** One entry: h2 on its own, h3 as a performance under its piece. */
function entryHtml(e, opts, level = 2) {
  const { item } = e;
  const title = item.title || item.event || item.id;
  const one = { kind: "event", item };
  const roles = unitRoles(one);
  const withWho = unitCollaborators(one);
  const parts = [`<h${level}>${esc(title)}</h${level}>`];
  if (item.event && item.event !== title) parts.push(`<p class="pf-meta">${esc(item.event)}</p>`);
  parts.push(`<p class="pf-meta">${esc([whenLine(item), item.format || item.type, placeLine(item)].filter(Boolean).join(" · "))}</p>`);
  if (roles) parts.push(`<p class="pf-meta">role: ${esc(roles)}</p>`);
  if (withWho) parts.push(`<p class="pf-meta">with ${esc(withWho)}</p>`);
  if (item.context) parts.push(`<div class="pf-block pf-meta">${richText(item.context)}</div>`);
  if (item.abstract) parts.push(`<div class="pf-block">${richText(item.abstract, "pf-abstract")}</div>`);
  const own = item.links || {};
  parts.push(material(e, opts, {
    ownLinks: [own.primary, ...(Array.isArray(own.secondary) ? own.secondary : [])],
    embed: item.embed,
    page: `${SITE}event.html?e=${encodeURIComponent(item.id)}`
  }));
  const tag = level === 2 ? "section" : "div";
  return `<${tag} class="${level === 2 ? "pf-entry" : "pf-performance"}" id="pf-${esc(item.id)}">${parts.join("")}</${tag}>`;
}

/** A piece: its own text and material, then each picked performance under it. */
function pieceHtml(w, opts) {
  const parts = [`<h2>${esc(unitTitle(w))}</h2>`];
  parts.push(`<p class="pf-meta">piece · performed ${esc(w.all.map((i) => [fmtDate(i.date), i.city].filter(Boolean).join(", ")).join("; "))}</p>`);
  if (w.docs.abstract) parts.push(`<div class="pf-block">${richText(w.docs.abstract, "pf-abstract")}</div>`);
  parts.push(material(w, opts));
  for (const p of w.performances) parts.push(entryHtml(p, opts, 3));
  return `<section class="pf-entry pf-work" id="pf-work-${esc(w.slug)}">${parts.join("")}</section>`;
}

/**
 * The whole printable document (inside <article id="pf-doc">): heading, contents, each work.
 * opts: { heading, editableHeading, photos, base }
 */
export function portfolioDocHtml(loaded, opts) {
  const o = { photos: true, base: "", ...opts };
  const tocLine = (href, text, date) => `<a href="${href}">${esc(text)}</a>${date ? ` <span class="pf-url">${esc(date)}</span>` : ""}`;
  const toc = loaded.length > 1 || (loaded[0] && loaded[0].kind === "work")
    ? `<ol class="pf-toc">${loaded.map((u) => (u.kind === "work"
      ? `<li>${tocLine(`#pf-work-${esc(u.slug)}`, unitTitle(u), "")}<ol>${u.performances.map((p) =>
        `<li>${tocLine(`#pf-${esc(p.item.id)}`, p.item.title || p.item.event || p.item.id, fmtDate(p.item.date))}</li>`).join("")}</ol></li>`
      : `<li>${tocLine(`#pf-${esc(u.item.id)}`, unitTitle(u), fmtDate(u.item.date))}</li>`)).join("")}</ol>`
    : "";
  const h1 = `<h1${o.editableHeading ? ' contenteditable="true" spellcheck="false"' : ""}>${esc(o.heading || "Petr Němec — portfolio")}</h1>`;
  return `${h1}${toc}${loaded.map((u) => (u.kind === "work" ? pieceHtml(u, o) : entryHtml(u, o))).join("")}`;
}
