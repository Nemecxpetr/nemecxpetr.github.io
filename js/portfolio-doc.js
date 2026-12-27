/**
 * The portfolio: entries of assets/releases.json with `"portfolio": true` (picked with ☆ on
 * admin/releases.html). Shared by
 *   - index.html: the portfolio tiles (title, `medium`, year), each opening the work's
 *     documentation page, and "Portfolio PDF";
 *   - admin/releases.html: the ☆ count and its portfolio PDF;
 *   - event.html?portfolio (js/event-page.js): the PDF itself, which units to print.
 * Performances of one piece (`"work": "<slug>"`) are one work: the piece, with its works/<slug>/
 * documentation and the picked performances under it.
 */

import {
  DOCS_FILE, EVENTS_DIR, WORKS_DIR, normalizeDocs, normalizeWork, workOf, workPrivateKey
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

/** The page a work's box links to: the entry's, or a piece's newest picked performance's. */
export const unitPage = (u) => `event.html?e=${encodeURIComponent((u.kind === "work" ? u.performances[u.performances.length - 1].item : u.item).id)}`;

