/**
 * event.html?e=<id>: the documentation of one entry of assets/releases.json.
 *
 * The header (title, date, place, roles, collaborators, links) comes from releases.json, so it is
 * never typed twice; the blocks come from events/<id>/docs.json (see release-docs.js).
 * Photos use the photos.html wall (photo-wall.js).
 * In the admin's own browser (signed in on admin/releases.html) private notes from the Firebase
 * database are shown too; nobody else ever loads Firebase here.
 */

import { fetchAllReleases } from "./releases-source.js";
import {
  ADMIN_BROWSER_FLAG,
  DOCS_FILE,
  PRIVATE_DOCS_PATH,
  eventFolder,
  isValidReleaseId,
  normalizeDocs,
  playerFromUrl
} from "./release-docs.js";
import { renderPhotoWall } from "./photo-wall.js";

const SDK = "10.12.2";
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

/** Plain text → paragraphs; single line breaks kept, bare URLs linked. */
function appendRichText(parent, text) {
  const paragraphs = String(text || "").replace(/\r\n/g, "\n").split(/\n{2,}/).map((p) => p.trim()).filter(Boolean);
  for (const para of paragraphs) {
    const p = el("p", "event-text");
    para.split("\n").forEach((line, i) => {
      if (i) p.appendChild(document.createElement("br"));
      let last = 0;
      for (const m of line.matchAll(/https?:\/\/[^\s<>"]+[^\s<>".,;:!?)]/g)) {
        p.appendChild(document.createTextNode(line.slice(last, m.index)));
        p.appendChild(makeLink(m[0], m[0]));
        last = m.index + m[0].length;
      }
      p.appendChild(document.createTextNode(line.slice(last)));
    });
    parent.appendChild(p);
  }
}

/** A file or photo path from docs.json: relative to the event's folder unless it's a full URL. */
function resolveSrc(id, src) {
  const value = clean(src);
  if (!value) return "";
  if (/^(https?:)?\/\//i.test(value) || value.startsWith("/")) return value;
  return eventFolder(id) + value.replace(/^\.\//, "");
}

function hostLabel(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
}

// ------------------------------------------------------------------ header

function renderHeader(item, id) {
  const title = clean(item.title) || clean(item.event) || "Untitled";
  document.title = `${title} — Petr Němec`;
  const description = clean(item.abstract) || clean(item.context);
  if (description) {
    const meta = document.querySelector('meta[name="description"]');
    if (meta) meta.setAttribute("content", description);
  }

  const header = document.getElementById("event-header");
  header.innerHTML = "";
  header.appendChild(el("h1", "", title));
  const alt = [item.titleEn, item.titleCs, item.titleSecondary, item.titleAlt].map(clean).find((t) => t && t !== title);
  if (alt) header.appendChild(el("p", "event-subtitle", alt));
  const event = clean(item.event);
  if (event && event.toLowerCase() !== title.toLowerCase()) header.appendChild(el("p", "event-subtitle", event));

  const place = [clean(item.venue) || clean(item.place), clean(item.city), clean(item.country)].filter(Boolean).join(", ");
  const facts = [formatDateRange(item), clean(item.format) || clean(item.type), place].filter(Boolean);
  if (facts.length) {
    const line = el("p", "event-facts");
    facts.forEach((fact, i) => {
      if (i) line.appendChild(document.createTextNode(" | "));
      line.appendChild(i === 0 ? el("strong", "", fact) : document.createTextNode(fact));
    });
    header.appendChild(line);
  }
  const collaborators = formatCollaborators(item.collaborators);
  if (collaborators) header.appendChild(el("p", "event-facts", `With ${collaborators}`));

  const roles = (Array.isArray(item.artistRoles) ? item.artistRoles : [])
    .map((r) => clean(r).replace(/-/g, " "))
    .filter((r) => r && r !== "release artist" && r !== "maker");
  if (roles.length) header.appendChild(el("p", "event-facts event-roles", roles.join(" · ")));

  const about = el("div", "event-about");
  appendRichText(about, clean(item.abstract));
  appendRichText(about, clean(item.context) || clean(item.notes));
  if (about.childNodes.length) header.appendChild(about);

  const links = item.links && typeof item.links === "object" && !Array.isArray(item.links)
    ? [item.links.primary, ...(Array.isArray(item.links.secondary) ? item.links.secondary : [])]
    : Array.isArray(item.links) ? item.links : [];
  const actions = el("div", "release-actions event-actions");
  links.filter((l) => l && clean(l.url) && clean(l.label)).forEach((l, i) => {
    actions.appendChild(makeLink(l.url, l.label, i === 0 ? "release-primary-action" : "release-secondary-action"));
  });
  actions.appendChild(makeLink(`dates.html?focus=${encodeURIComponent(id)}`, "All dates", "release-secondary-action"));
  header.appendChild(actions);
}

// ------------------------------------------------------------------ blocks

function caption(parent, text) {
  const value = clean(text);
  if (value) parent.appendChild(el("p", "event-caption", value));
}

function iframePlayer(src, title, { video = true, height = 166 } = {}) {
  const wrap = el("div", `embed release-embed ${video ? "release-embed-video" : "release-embed-audio"}`);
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

function linkCard(url, label, note) {
  const card = makeLink(url, "", "event-link-card");
  card.appendChild(el("span", "event-link-label", clean(label) || hostLabel(url) || url));
  const host = hostLabel(url);
  if (host && clean(label)) card.appendChild(el("span", "event-link-host", host));
  if (clean(note)) card.appendChild(el("span", "event-link-note", clean(note)));
  return card;
}

function renderMedia(block, title) {
  const fig = el("figure", `event-block event-${block.kind}`);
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
    if (player && player.type === "iframe") {
      fig.appendChild(iframePlayer(player.src, title, { video: player.video, height: player.height }));
    } else if (player) {
      const media = document.createElement(player.type);
      media.src = player.src;
      media.controls = true;
      media.preload = "metadata";
      fig.appendChild(media);
    } else {
      fig.appendChild(linkCard(url, block.label || (block.kind === "video" ? "Watch" : "Listen"), ""));
    }
  }
  caption(fig, block.caption);
  return fig;
}

function renderNote(block) {
  const note = el("article", `event-block event-note${block.private ? " is-private" : ""}`);
  const head = [clean(block.title), formatDate(block.date)].filter(Boolean);
  if (head.length || block.private) {
    const h = el("p", "event-note-head", head.join(" · "));
    if (block.private) h.appendChild(el("span", "event-private-tag", "private"));
    note.appendChild(h);
  }
  appendRichText(note, block.text);
  return note.childNodes.length ? note : null;
}

function renderBlocks(container, id, docs, title) {
  container.innerHTML = "";
  if (docs.intro) {
    const intro = el("div", "event-block event-intro");
    appendRichText(intro, docs.intro);
    container.appendChild(intro);
  }

  const photo = (b) => ({ src: resolveSrc(id, b.src), credit: b.credit, caption: b.caption, width: Number(b.w), height: Number(b.h) });
  const addWall = (photos) => {
    if (!photos.length) return;
    const wall = el("div", "event-photos");
    renderPhotoWall(wall, photos, { maxColumns: 3 });
    container.appendChild(wall);
  };

  let blocks = docs.blocks;
  if (docs.layout === "gallery") {
    addWall(blocks.filter((b) => b.kind === "photo").map(photo));
    blocks = blocks.filter((b) => b.kind !== "photo");
  }

  let run = [];
  for (const block of blocks) {
    if (block.kind === "photo") {
      run.push(photo(block));
      continue;
    }
    addWall(run);
    run = [];
    let node = null;
    if (block.kind === "video" || block.kind === "audio" || block.kind === "embed") node = renderMedia(block, title);
    else if (block.kind === "note") node = renderNote(block);
    else if (block.kind === "link" && clean(block.url)) node = linkCard(clean(block.url), block.label, block.caption);
    else if (block.kind === "file" && clean(block.src)) {
      const label = clean(block.label) || clean(block.src).split("/").pop();
      node = linkCard(resolveSrc(id, block.src), label, block.caption);
      node.classList.add("event-file");
    }
    if (node) {
      if (node.tagName === "A") node.classList.add("event-block");
      container.appendChild(node);
    }
  }
  addWall(run);
}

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

async function loadPrivateNotes(id) {
  let flag = "";
  try { flag = localStorage.getItem(ADMIN_BROWSER_FLAG) || ""; } catch { /* private mode */ }
  if (flag !== "1") return [];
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
    if (!user || user.uid !== ADMIN_UID) return [];
    const snap = await dbMod.get(dbMod.ref(dbMod.getDatabase(app), `${PRIVATE_DOCS_PATH}/${id}`));
    const value = snap.val();
    const list = value && Array.isArray(value.notes) ? value.notes : value && value.notes ? Object.values(value.notes) : [];
    return list.filter((n) => n && typeof n.text === "string" && n.text.trim());
  } catch (error) {
    console.warn("event: private notes unavailable", error);
    return [];
  }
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

async function init() {
  const container = document.getElementById("event-blocks");
  if (!container) return;
  const id = clean(new URLSearchParams(location.search).get("e"));
  if (!isValidReleaseId(id)) {
    showStatus("No event given.");
    return;
  }

  let item = null;
  try {
    const items = await fetchAllReleases();
    item = items.find((i) => i && i.id === id) || null;
  } catch (error) {
    console.warn("event: releases unavailable", error);
  }
  if (!item) {
    showStatus("This event isn't listed (anymore).");
    return;
  }
  renderHeader(item, id);
  const title = clean(item.title) || clean(item.event) || "Event";

  let docs = { layout: "flow", intro: "", blocks: [] };
  try {
    const resp = await fetch(eventFolder(id) + DOCS_FILE, { cache: "no-cache" });
    if (resp.ok) docs = normalizeDocs(await resp.json());
  } catch (error) {
    console.warn("event: docs.json unavailable", error);
  }
  renderBlocks(container, id, docs, title);
  if (!docs.blocks.length && !docs.intro) showStatus("No documentation yet.", false);

  const privateNotes = await loadPrivateNotes(id);
  if (privateNotes.length) {
    document.getElementById("event-status").hidden = true;
    renderBlocks(container, id, withPrivateNotes(docs, privateNotes), title);
  }
}

init();
