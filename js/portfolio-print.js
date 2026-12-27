/**
 * The portfolio on paper: a cover with the contents, then each work as the same document a printed
 * documentation page is (js/event-print.js; css/portfolio-print.css, in the look of css/event-page-print.css), each on a new page and led by
 * an image: its first photo, or else a still of its video.
 * Used by the home page's "Portfolio PDF" (js/portfolio-page.js) and the admin's portfolio PDF,
 * the only place that may add private notes.
 */

import { printDocumentHtml } from "./event-print.js";
import {
  SITE, esc, fmtDate, placeLine, unitCollaborators, unitRoles, unitTitle, unitYears
} from "./portfolio-doc.js";
import { EVENTS_DIR, WORKS_DIR, playerFromUrl } from "./release-docs.js";

const clean = (value) => (typeof value === "string" ? value.trim() : "");
const whenLine = (item) => fmtDate(item.date) + (item.dateEnd ? ` – ${fmtDate(item.dateEnd)}` : "");
const whereLine = (item) => [clean(item.venue) || clean(item.place), clean(item.city)].filter(Boolean).join(", ");

/** The entry's `embed` and links as blocks, like the documentation page shows them. */
function releaseBlocks(item) {
  const blocks = [];
  const embed = item.embed && clean(item.embed.src) ? item.embed : null;
  if (embed) blocks.push({ kind: "embed", src: clean(embed.src) });
  const links = [item.links && item.links.primary, ...((item.links && item.links.secondary) || [])].filter((l) => l && clean(l.url));
  for (const l of links) {
    const url = clean(l.url);
    const label = clean(l.label);
    const player = playerFromUrl(url);
    if (player) blocks.push({ kind: player.video === false || player.type === "audio" ? "audio" : "video", url, label });
    else blocks.push({ kind: "link", url: /^https?:/i.test(url) ? url : new URL(url, SITE).href, label });
  }
  return blocks;
}

/** docs.json blocks plus (when asked) the private notes at their places. */
function withNotes(e, includePrivate) {
  const blocks = [...e.docs.blocks];
  if (includePrivate) {
    [...e.notes].sort((a, b) => (Number(a.pos) || 0) - (Number(b.pos) || 0)).forEach((n) => {
      blocks.splice(Math.min(blocks.length, Number(n.pos) || 0), 0, { kind: "note", text: n.text, date: n.date, title: n.title, private: true });
    });
  }
  return blocks;
}

const youtubeId = (url) => {
  const m = /(?:youtu\.be\/|youtube(?:-nocookie)?\.com\/(?:embed\/|shorts\/|live\/|watch\?(?:.*&)?v=))([\w-]{6,})/.exec(clean(url));
  return m ? m[1] : "";
};

/** The large still when YouTube has one (a missing one comes back as a 120 px placeholder). */
function videoStill(id) {
  const big = `https://i.ytimg.com/vi/${id}/maxresdefault.jpg`;
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img.naturalWidth > 120 ? big : `https://i.ytimg.com/vi/${id}/hqdefault.jpg`);
    img.onerror = () => resolve(`https://i.ytimg.com/vi/${id}/hqdefault.jpg`);
    img.src = big;
  });
}

/**
 * The image that leads a work: its first photo (the piece's, then the performances', newest first),
 * else a still of its first YouTube video. { photo, folder } | { videoId } | null
 */
function leadOf(sources) {
  for (const { blocks, folder } of sources) {
    const photo = blocks.find((b) => b.kind === "photo" && clean(b.src));
    if (photo) return { photo, folder };
  }
  for (const { blocks } of sources) {
    for (const b of blocks) {
      const id = (b.kind === "video" || b.kind === "embed" || b.kind === "audio") ? youtubeId(b.kind === "embed" ? b.src : b.url) : "";
      if (id) return { videoId: id };
    }
  }
  return null;
}

async function leadData(lead, base) {
  if (!lead) return null;
  if (lead.photo) {
    const src = /^(https?:)?\/\//i.test(lead.photo.src) ? lead.photo.src : `${base}${lead.folder}/${lead.photo.src.replace(/^\.\//, "")}`;
    return { src, caption: [lead.photo.caption, lead.photo.credit].map(clean).filter(Boolean).join(" · ") };
  }
  const watch = `https://youtu.be/${lead.videoId}`;
  return { src: await videoStill(lead.videoId), caption: `Video still · ${watch.replace(/^https:\/\//, "")}`, href: watch };
}

/** One entry on its own. */
async function entryDoc(e, opts) {
  const { item } = e;
  const folder = `${EVENTS_DIR}/${item.id}`;
  const title = clean(item.title) || clean(item.event) || item.id;
  const isOther = (text) => text && text.toLowerCase() !== title.toLowerCase();
  const blocks = [...releaseBlocks(item), ...withNotes(e, opts.includePrivate)];
  const lead = leadOf([{ blocks, folder }]);
  return printDocumentHtml({
    id: item.id,
    title,
    subtitles: [[item.titleEn, item.titleCs, item.titleSecondary, item.titleAlt].map(clean).find(isOther)].filter(Boolean),
    facts: [
      ["Date", whenLine(item)],
      ["Place", placeLine(item)],
      ["Event", isOther(clean(item.event)) ? clean(item.event) : ""],
      ["Form", clean(item.format) || clean(item.type)],
      ["With", unitCollaborators({ kind: "event", item })],
      ["Role", unitRoles({ kind: "event", item })]
    ],
    context: clean(item.context),
    parts: [{ folder: opts.base + folder, abstract: clean(item.abstract), intro: e.docs.intro, blocks: blocks.filter((b) => !lead || b !== lead.photo) }],
    piece: null,
    lead: await leadData(lead, opts.base),
    includePrivate: opts.includePrivate
  });
}

/** A piece: its own text and material, then each picked performance under its date and place. */
async function pieceDoc(w, opts) {
  const title = unitTitle(w);
  const pieceFolder = `${WORKS_DIR}/${w.slug}`;
  const performances = w.performances.map((p) => ({
    p,
    folder: `${EVENTS_DIR}/${p.item.id}`,
    blocks: [...releaseBlocks(p.item), ...withNotes(p, opts.includePrivate)]
  }));
  const pieceBlocks = withNotes(w, opts.includePrivate);
  const lead = leadOf([{ blocks: pieceBlocks, folder: pieceFolder }, ...performances.slice().reverse()]);
  const notLead = (b) => !lead || b !== lead.photo;
  const newest = w.performances[w.performances.length - 1].item;
  const czech = [...new Set(w.performances.map((p) => clean(p.item.titleCs)).filter((t) => t && t.toLowerCase() !== title.toLowerCase()))];
  const blocks = [
    ...pieceBlocks.filter(notLead),
    // each performance: a section with its own text, then its photos, recordings and links
    ...performances.flatMap(({ p, folder, blocks: own }) => [
      // the piece's text says what it is; a performance adds only what was particular to it
      { kind: "note", title: `${whenLine(p.item)}, ${whereLine(p.item)}`, text: [w.docs.abstract ? "" : clean(p.item.abstract), clean(p.item.context)].filter(Boolean).join("\n\n") || clean(p.item.event) }, // no text: no section (its date is in "Performed")
      ...own.filter(notLead).map((b) => ({ ...b, folder: opts.base + folder }))
    ])
  ];
  return printDocumentHtml({
    id: newest.id,
    title,
    subtitles: czech,
    facts: [
      ["Performed", w.all.map((i) => `${whenLine(i)}, ${whereLine(i)}`).join("; ")],
      ["Form", clean(newest.format) || clean(newest.type)],
      ["With", unitCollaborators(w)],
      ["Role", unitRoles(w)]
    ],
    context: "",
    parts: [{ folder: opts.base + pieceFolder, abstract: w.docs.abstract, intro: w.docs.intro, blocks }],
    piece: null,
    lead: await leadData(lead, opts.base),
    includePrivate: opts.includePrivate
  });
}

/**
 * The inside of <article id="event-print">: cover and contents, then a page per work.
 * opts: { title = "Portfolio", editableTitle, includePrivate, base ("" or "../") }
 */
export async function portfolioPrintHtml(loaded, options = {}) {
  const opts = { title: "Portfolio", editableTitle: false, includePrivate: false, base: "", ...options };
  const works = await Promise.all(loaded.map((u) => (u.kind === "work" ? pieceDoc(u, opts) : entryDoc(u, opts))));
  const years = [...new Set(loaded.flatMap((u) => unitYears(u).split("–")))].filter(Boolean).sort();
  const span = years.length > 1 ? `${years[0]}–${years[years.length - 1]}` : years[0] || "";
  const contents = loaded.map((u) => {
    const where = u.kind === "work" ? u.all.map((i) => clean(i.city)).filter(Boolean).join(", ") : clean(u.item.city);
    return `<li><span class="ep-contents-title">${esc(unitTitle(u))}</span> <span class="ep-url">${esc([unitYears(u), where].filter(Boolean).join(" · "))}</span></li>`;
  }).join("");
  const cover = `<div class="ep-cover"><p class="ep-author">Petr Němec</p><h1${opts.editableTitle ? ' contenteditable="true" spellcheck="false"' : ""}>${esc(opts.title)}</h1>`
    + `<p class="ep-subtitle">Selected works${span ? ` ${esc(span)}` : ""}</p><ol class="ep-contents">${contents}</ol>`
    + `<p class="ep-cover-foot"><a href="${esc(SITE)}">${esc(SITE.replace(/^https:\/\//, "").replace(/\/$/, ""))}</a></p></div>`;
  return cover + works.map((html) => `<div class="ep-work">${html}</div>`).join("");
}
