#!/usr/bin/env node
/**
 * Make a page with its own link preview for every entry of assets/releases.json:
 *
 *   node tools/build-event-pages.mjs [folder]     (default: the repo itself, as on GitHub)
 *
 * writes <folder>/events/<id>/index.html: a copy of event.html whose <head> has the entry's title,
 * description and picture. Messenger, WhatsApp, Signal … read only that; they don't run the
 * scripts that fill event.html. The page itself is the same (js/event-page.js).
 * Runs on GitHub each time the site is published (.github/workflows/publish.yml); the pages are
 * not in the repo.
 *
 * Picture: the still of the entry's video (its `embed`, documentation or links), else its first
 * photo, else the same from the piece's documentation (`work`), else assets/preview.jpg.
 * Photos are .webp, which not every app shows: with SHARP_DIR set (a folder where `sharp` is
 * installed) they are also saved as preview.jpg.
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const OUT = process.argv[2] ? resolve(process.argv[2]) : ROOT;
const SITE = "https://pjotrgerman.xyz/";
const DESCRIPTION_MAX = 220;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

// The site's own rules for ids, blocks and videos (loaded as text: the repo has no package.json
// that would tell older Node versions that js/ holds modules).
const source = readFileSync(join(ROOT, "js/release-docs.js"), "utf8");
const { isValidReleaseId, normalizeDocs, normalizeWork, playerFromUrl, publicPageHref, workOf } =
  await import(`data:text/javascript;base64,${Buffer.from(source).toString("base64")}`);

let sharp = null;
if (process.env.SHARP_DIR) {
  try {
    sharp = createRequire(pathToFileURL(join(resolve(process.env.SHARP_DIR), "x.js")))("sharp");
  } catch (error) {
    console.warn(`sharp unavailable, photos stay .webp: ${error.message}`);
  }
}

const clean = (value) => (typeof value === "string" ? value.trim() : "");
const esc = (value) => String(value).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const readJson = (path) => JSON.parse(readFileSync(path, "utf8").replace(/^\uFEFF/, ""));

function readDocs(folder, normalize) {
  const path = join(ROOT, folder, "docs.json");
  if (!existsSync(path)) return normalize({});
  try {
    return normalize(readJson(path));
  } catch (error) {
    console.warn(`${folder}docs.json: ${error.message}`);
    return normalize({});
  }
}

/** "19 Nov 2026", "3 – 5 Jul 2026", "29 Dec 2025 – 2 Jan 2026" */
function dateText(item) {
  const parse = (value) => (clean(value).match(/^(\d{4})-(\d{2})-(\d{2})$/) || []).slice(1).map(Number);
  const [y, m, d] = parse(item.date);
  if (!y) return "";
  const full = (yy, mm, dd) => `${dd} ${MONTHS[mm - 1]} ${yy}`;
  const [ey, em, ed] = parse(item.dateEnd);
  if (!ey || item.dateEnd === item.date) return full(y, m, d);
  const start = y !== ey ? full(y, m, d) : m !== em ? `${d} ${MONTHS[m - 1]}` : `${d}`;
  return `${start} – ${full(ey, em, ed)}`;
}

/** One line of plain text: [label](url) becomes label; cut at a word. */
function shorten(text, max) {
  const line = text.replace(/\[((?:[^[\]]|\[[^[\]]*\])+)\]\(https?:\/\/[^\s)]+\)/g, "$1").replace(/\s+/g, " ").trim();
  if (line.length <= max) return line;
  return `${line.slice(0, max).replace(/\s+\S*$/, "").replace(/[\s,;:.–-]+$/, "")}…`;
}

function describe(item, docs, work, title) {
  const event = clean(item.event);
  const place = [...new Set([clean(item.venue) || clean(item.place), clean(item.city)])].filter(Boolean).join(", ");
  const facts = [
    dateText(item),
    event.toLowerCase() === title.toLowerCase() ? "" : event,
    place
  ].filter(Boolean).join(" | ");
  const about = [item.abstract, item.context, docs.intro, work.abstract, item.format, item.type].map(clean).find(Boolean) || "";
  return shorten([facts, about].filter(Boolean).join(". "), DESCRIPTION_MAX);
}

const youtubeId = (url) => (((playerFromUrl(url) || {}).src || "").match(/youtube-nocookie\.com\/embed\/([\w-]{11})/) || [])[1] || "";
const blockUrl = (b) => (b.kind === "embed" ? b.src : b.kind === "video" ? b.url : "");

/** The biggest still YouTube has for a video. */
async function videoStill(id) {
  const sizes = [["maxresdefault", 1280, 720], ["sddefault", 640, 480]];
  for (const [name, width, height] of sizes) {
    const url = `https://i.ytimg.com/vi/${id}/${name}.jpg`;
    try {
      const resp = await fetch(url, { method: "HEAD", signal: AbortSignal.timeout(8000) });
      if (resp.ok) return { url, width, height };
    } catch { /* try the next one */ }
  }
  return { url: `https://i.ytimg.com/vi/${id}/hqdefault.jpg`, width: 480, height: 360 };
}

async function photoPicture(folder, block, id) {
  const src = clean(block.src).replace(/^\.\//, "");
  if (/^https?:\/\//i.test(src)) return { url: src };
  const file = join(ROOT, folder, src);
  if (!src || !existsSync(file)) return null;
  if (sharp) {
    try {
      const target = `events/${id}/preview.jpg`;
      const info = await sharp(file).rotate().resize({ width: 1200, height: 1200, fit: "inside", withoutEnlargement: true })
        .jpeg({ quality: 80 }).toFile(join(OUT, target));
      return { url: SITE + target, width: info.width, height: info.height };
    } catch (error) {
      console.warn(`${folder}${src}: ${error.message}`);
    }
  }
  return { url: SITE + folder + src.split("/").map(encodeURIComponent).join("/"), width: block.w, height: block.h };
}

async function findPicture(item, docs, work, workFolder) {
  const links = item.links && !Array.isArray(item.links) ? [item.links.primary, ...(item.links.secondary || [])] : item.links || [];
  const own = [item.embed && item.embed.src, ...docs.blocks.map(blockUrl), ...links.map((l) => l && l.url)];
  const sources = [[own, docs, `events/${item.id}/`], [work.blocks.map(blockUrl), work, workFolder]];
  for (const [urls, { blocks }, folder] of sources) {
    const video = urls.map(youtubeId).find(Boolean);
    if (video) return videoStill(video);
    for (const block of blocks.filter((b) => b.kind === "photo")) {
      const picture = await photoPicture(folder, block, item.id);
      if (picture) return picture;
    }
  }
  return { url: `${SITE}assets/preview.jpg` };
}

const template = readFileSync(join(ROOT, "event.html"), "utf8").replace(/\r\n/g, "\n");
const HEAD_RE = /( *<meta name="description"[^>]*>\n) *<title>[^<]*<\/title>\n/;
if (!HEAD_RE.test(template) || !/<meta charset="utf-8" \/>\n/.test(template)) {
  throw new Error("event.html: <meta charset>, <meta description> or <title> not found");
}

async function buildPage(item) {
  mkdirSync(join(OUT, "events", item.id), { recursive: true });
  const docs = item.docs === true ? readDocs(`events/${item.id}/`, normalizeDocs) : normalizeDocs({});
  const slug = workOf(item);
  const workFolder = `works/${slug}/`;
  const work = slug ? readDocs(workFolder, normalizeWork) : normalizeWork({});

  const name = clean(item.title) || clean(item.event) || "Untitled";
  const title = `${name} — Petr Němec`;
  const description = describe(item, docs, work, name);
  const url = SITE + publicPageHref(item);
  const picture = await findPicture(item, docs, work, workFolder);
  const tags = [
    `<meta name="description" content="${esc(description)}" />`,
    `<title>${esc(title)}</title>`,
    `<link rel="canonical" href="${esc(url)}" />`,
    `<meta property="og:type" content="website" />`,
    `<meta property="og:site_name" content="Petr Němec" />`,
    `<meta property="og:url" content="${esc(url)}" />`,
    `<meta property="og:title" content="${esc(title)}" />`,
    `<meta property="og:description" content="${esc(description)}" />`,
    `<meta property="og:image" content="${esc(picture.url)}" />`,
    picture.width && picture.height ? `<meta property="og:image:width" content="${Number(picture.width)}" />` : "",
    picture.width && picture.height ? `<meta property="og:image:height" content="${Number(picture.height)}" />` : "",
    `<meta property="og:image:alt" content="${esc(name)}" />`,
    `<meta name="twitter:card" content="summary_large_image" />`
  ].filter(Boolean).map((tag) => `  ${tag}\n`).join("");

  const html = template
    .replace(HEAD_RE, () => tags)
    .replace(/<meta charset="utf-8" \/>\n/, (m) => `${m}  <base href="/" />\n`);
  writeFileSync(join(OUT, "events", item.id, "index.html"), html);
  return picture.url;
}

const entries = readJson(join(ROOT, "assets/releases.json")).filter((item) => item && isValidReleaseId(item.id) && item.hidden !== true);
const pictures = await Promise.all(entries.map(buildPage));
const count = (re) => pictures.filter((url) => re.test(url)).length;
const stills = count(/ytimg\.com/);
const general = count(/assets\/preview\.jpg$/);
console.log(`${entries.length} pages: ${stills} with a video still, ${entries.length - stills - general} with a photo, ${general} with the general picture.`);
