/**
 * The printed version of event.html: the same entry as a text document (css/event-page-print.css).
 * The portfolio PDF (js/portfolio-print.js) is made of these documents too, styled by css/portfolio-print.css.
 *
 * On screen the page is a shuffled wall of tiles; on paper it reads from top to bottom:
 *   title and facts, the abstract, the longer text, the piece (for a performance of a piece),
 *   notes under their own titles, photos, recordings / files / links, references.
 * Built from the same data as the wall (event-page.js), hidden on screen. Private notes are never
 * printed: a printed page or PDF gets passed on.
 */

import { SITE, esc, fileUrl, paragraphs, richLine, watchUrl } from "./portfolio-doc.js";

const RULE = /^\s*[_\-=─]{8,}\s*$/;
const NUMBERED = /^\s*\d+[.)]\s+/;
const URLS = /\]\((https?:\/\/[^\s)]+)\)/g;
const MEDIA_LABEL = { video: "Video", audio: "Audio", embed: "Recording", sound: "Sound", file: "File" };

const clean = (value) => (typeof value === "string" ? value.trim() : "");
const capital = (text) => text.charAt(0).toUpperCase() + text.slice(1);
const urlKey = (url) => clean(url).replace(/^https?:\/\/(www\.)?/i, "").replace(/\/+$/, "").toLowerCase();
const isReferences = (block) => /^(references|sources|bibliography|literatura|zdroje)$/i.test(clean(block.title));

/** Text → <p>s and numbered lists. Line breaks are kept; text laid out with spaces keeps them. */
function prose(text, cls = "") {
  return paragraphs(text).map((para) => {
    const lines = para.split("\n");
    if (lines.length > 1 && lines.every((line) => NUMBERED.test(line))) return numbered(lines);
    let html = "";
    let afterRule = true;
    for (const line of lines) {
      if (RULE.test(line)) { html += '<span class="ep-rule"></span>'; afterRule = true; continue; }
      html += (afterRule ? "" : "<br>") + richLine(line);
      afterRule = false;
    }
    const classes = [cls, / {3,}/.test(para) ? "ep-pre" : ""].filter(Boolean).join(" ");
    return `<p${classes ? ` class="${classes}"` : ""}>${html}</p>`;
  }).join("");
}

/** "1. …" lines as a list; on paper a linked title needs its address written out. */
function numbered(lines) {
  return `<ol>${lines.map((line) => {
    const urls = [...line.matchAll(URLS)].map((m) => m[1]);
    return `<li>${richLine(line.replace(NUMBERED, ""))}${urls.map((u) => ` ${address(u)}`).join("")}</li>`;
  }).join("")}</ol>`;
}

/** An address in print: without https://, and only the site when it is too long to type. */
function address(url) {
  const short = url.replace(/^https?:\/\/(www\.)?/i, "").replace(/\/$/, "");
  return `<span class="ep-url">${esc(short.length > 80 ? short.split("/")[0] : short)}</span>`;
}

function section(title, html, cls = "") {
  return html ? `<section${cls ? ` class="${cls}"` : ""}><h2>${esc(title)}</h2>${html}</section>` : "";
}

/** A SoundCloud player address → the track's own page, when the player names it. */
function publicUrl(url) {
  const inner = /w\.soundcloud\.com\/player\/?\?(?:.*&)?url=([^&]+)/.exec(url);
  if (inner) {
    const track = decodeURIComponent(inner[1]);
    if (/^https:\/\/soundcloud\.com\//.test(track)) return track;
  }
  return watchUrl(url);
}

/**
 * data: { title, subtitles: [], facts: [[name, value]], context, id,
 *         parts: [{ folder, abstract, blocks, intro }],      this performance, then the piece
 *         piece: null | { title, performances: ["24 Nov 2026 | …"] } }
 * For the portfolio (js/portfolio-print.js) also:
 *   lead: { src, caption, href }   an image right under the title (a photo, or a video still)
 *   a block's own `folder`         (a piece's performances, each with its own folder)
 *   includePrivate: true           private notes too, labelled; only the signed-in admin page asks.
 *                                  event.html never passes it: the documentation page doesn't print them.
 */
export function printDocumentHtml(data) {
  const [own, piece] = data.parts;
  const all = data.parts.flatMap((part) => part.blocks
    .filter((b) => !b.private || data.includePrivate === true)
    .map((b) => ({ ...b, folder: b.folder || part.folder })));
  const notes = all.filter((b) => b.kind === "note" && clean(b.text));
  const references = notes.filter(isReferences);
  const out = [];

  out.push(`<header><p class="ep-author">Petr Němec</p><h1>${esc(data.title)}</h1>${
    data.subtitles.map((s) => `<p class="ep-subtitle">${esc(s)}</p>`).join("")}<dl>${
    data.facts.filter(([, value]) => value).map(([name, value]) => `<div><dt>${esc(name)}</dt><dd>${esc(value)}</dd></div>`).join("")}</dl></header>`);
  if (data.lead && data.lead.src) {
    const { src, caption, href } = data.lead;
    const cap = clean(caption) ? `<figcaption>${href ? `<a href="${esc(href)}">${esc(caption)}</a>` : esc(caption)}</figcaption>` : "";
    out.push(`<figure class="ep-lead"><img src="${esc(src)}" alt="">${cap}</figure>`);
  }

  out.push(prose(own.abstract, "ep-lede"), prose(own.intro), prose(data.context, "ep-context"));
  if (piece) {
    out.push(section(`${data.piece.title}: the piece`, prose(piece.abstract) + prose(piece.intro)));
    if (data.piece.performances.length > 1) {
      out.push(section("Performances", `<ul>${data.piece.performances.map((p) => `<li>${esc(p)}</li>`).join("")}</ul>`));
    }
  }
  for (const note of notes.filter((n) => !isReferences(n))) {
    out.push(section(capital(clean(note.title).replace(/^[-–—]\s+/, "") || "Note") + (note.private ? " (private)" : ""), prose(note.text), note.private ? "ep-private" : ""));
  }

  const photos = all.filter((b) => b.kind === "photo" && clean(b.src));
  if (photos.length) {
    out.push(section(photos.length > 1 ? "Photographs" : "Photograph", `<div class="ep-photos${photos.length === 1 ? " is-single" : ""}">${photos.map((p) => {
      const caption = [p.caption, p.credit].map(clean).filter(Boolean).join(" · ");
      return `<figure><img src="${esc(fileUrl(p.folder, p.src, ""))}" alt="${esc(clean(p.caption))}">${caption ? `<figcaption>${esc(caption)}</figcaption>` : ""}</figure>`;
    }).join("")}</div>`));
  }

  // every address once: a reference isn't repeated among the links
  const seen = new Set(references.flatMap((n) => [...n.text.matchAll(URLS)].map((m) => urlKey(m[1]))));
  const media = [];
  const links = [];
  const add = (list, url, label, note = "", ownFile = false) => {
    if (!url || seen.has(urlKey(url))) return;
    seen.add(urlKey(url));
    const text = [label, clean(note) !== label ? clean(note) : ""].filter(Boolean).join(": ");
    list.push(`<li>${text ? `<a href="${esc(url)}">${esc(text)}</a>` : ""}${ownFile ? "" : ` ${address(url)}`}</li>`);
  };
  for (const b of all) {
    if (b.kind === "link") add(links, clean(b.url), clean(b.label), b.caption);
    else if (b.kind === "video" || b.kind === "audio" || b.kind === "embed") {
      add(media, publicUrl(clean(b.kind === "embed" ? b.src : b.url)), clean(b.label) || MEDIA_LABEL[b.kind], b.caption);
    } else if ((b.kind === "sound" || b.kind === "file") && clean(b.src)) {
      add(media, fileUrl(b.folder, b.src, SITE), clean(b.label) || (b.score ? "Score" : MEDIA_LABEL[b.kind]), b.caption, true); // found on the page in the footer
    }
  }
  // links inside the text can't be clicked on paper: list them by the words they are on
  const texts = [own.abstract, own.intro, data.context, piece && piece.abstract, piece && piece.intro,
    ...notes.filter((n) => !isReferences(n)).map((n) => n.text)];
  for (const text of texts) {
    for (const m of String(text || "").matchAll(/\[((?:[^[\]]|\[[^[\]]*\])+)\]\((https?:\/\/[^\s)]+)\)/g)) add(links, m[2], m[1]);
  }
  out.push(section("Recordings and files", media.length ? `<ul>${media.join("")}</ul>` : "", "ep-list"));
  out.push(section("Links", links.length ? `<ul>${links.join("")}</ul>` : "", "ep-list"));
  for (const note of references) out.push(section(capital(clean(note.title)), prose(note.text), "ep-list"));

  const page = `${SITE}event.html?e=${encodeURIComponent(data.id)}`;
  out.push(`<footer>${media.length ? "Online, with the recordings and files" : "Online"}: <a href="${esc(page)}">${esc(page.replace(/^https:\/\//, ""))}</a></footer>`);
  return out.join("");
}

/** Put the document into the page (once the wall is there). */
export function renderPrintDocument(data) {
  let doc = document.getElementById("event-print");
  if (!doc) {
    doc = document.createElement("article");
    doc.id = "event-print";
    document.body.appendChild(doc);
  }
  doc.innerHTML = printDocumentHtml(data);
  document.documentElement.classList.add("has-print-doc");
}
