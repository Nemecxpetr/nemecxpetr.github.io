#!/usr/bin/env node
/**
 * Check that assets/releases.json and the event documentation folders agree.
 *
 *   node tools/check-docs.mjs
 *
 * Errors (exit code 1): missing / duplicate / malformed ids, a "docs": true entry without
 * events/<id>/docs.json, a folder without its entry, broken docs.json, a block pointing at a
 * file that isn't there, a "private" block in the repo, video files in events/, audio files
 * in events/ that no "sound" block plays. The same for the pieces' works/<slug>/ folders (shared
 * documentation of entries with "work": "<slug>"), which need at least one such entry.
 * Warnings: files nothing uses, big files, big folders.
 * Also runs on GitHub (.github/workflows/check-docs.yml) for commits made from the admin page.
 */

import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const EVENTS = join(ROOT, "events");
const WORKS = join(ROOT, "works");
const WORK_RE = /^[a-z0-9][a-z0-9-]{0,59}$/; // same as isValidWorkSlug in js/release-docs.js
const KINDS = new Set(["photo", "video", "audio", "sound", "embed", "link", "note", "file"]);
const SOUND_RE = /\.(mp3|m4a|aac|ogg|oga|opus|wav|flac)$/i; // same as SOUND_FILE_RE in js/release-docs.js
const AUDIO_RE = /\.(mp3|wav|aif|aiff|flac|m4a|aac|ogg|oga|opus)$/i;
const ID_RE = /^[a-z0-9][a-z0-9-]{0,79}$/;
const MB = 1024 * 1024;
const FILE_WARN = 1 * MB;
const SOUND_WARN = 3 * MB;
const FOLDER_WARN = 20 * MB;
const EVENTS_WARN = 300 * MB;

const errors = [];
const warnings = [];
const err = (m) => errors.push(m);
const warn = (m) => warnings.push(m);
const mb = (b) => `${(b / MB).toFixed(1)} MB`;

let releases = [];
try {
  releases = JSON.parse(readFileSync(join(ROOT, "assets/releases.json"), "utf8").replace(/^﻿/, ""));
  if (!Array.isArray(releases)) throw new Error("not an array");
} catch (e) {
  console.error(`assets/releases.json: ${e.message}`);
  process.exit(1);
}

const byId = new Map();
releases.forEach((item, i) => {
  const where = `releases.json #${i} (${item && item.date} ${item && (item.title || item.event)})`;
  if (!item || typeof item !== "object") return err(`${where}: not an object`);
  if (!item.id) return err(`${where}: no "id"`);
  if (!ID_RE.test(item.id)) return err(`${where}: id "${item.id}" should be lowercase letters, digits and dashes`);
  if (byId.has(item.id)) return err(`${where}: duplicate id "${item.id}"`);
  byId.set(item.id, item);
  if ("docs" in item && typeof item.docs !== "boolean") err(`${where}: "docs" should be true or absent`);
  if ("portfolio" in item && item.portfolio !== true) err(`${where}: "portfolio" should be true or absent`);
  if ("work" in item && !WORK_RE.test(String(item.work))) err(`${where}: "work" should be a slug (lowercase letters, digits and dashes)`);
});

const folders = existsSync(EVENTS) ? readdirSync(EVENTS).filter((n) => statSync(join(EVENTS, n)).isDirectory()) : [];
for (const [id, item] of byId) {
  if (item.docs === true && !folders.includes(id)) err(`${id}: "docs": true but events/${id}/ doesn't exist`);
}

/** The checks every documentation folder gets (events/<id>/ or works/<slug>/); returns its size. */
function checkFolder(dir, rel) {
  const files = readdirSync(dir).filter((n) => statSync(join(dir, n)).isFile());
  let folderBytes = 0;
  for (const name of files) {
    const size = statSync(join(dir, name)).size;
    folderBytes += size;
    if (/\.(mp4|mov|m4v|webm|avi|mkv)$/i.test(name)) err(`${rel}/${name}: video files don't belong in the repo; link them`);
    else if (size > (AUDIO_RE.test(name) ? SOUND_WARN : FILE_WARN) && name !== "docs.json") warn(`${rel}/${name}: ${mb(size)}`);
  }
  if (folderBytes > FOLDER_WARN) warn(`${rel}/: ${mb(folderBytes)} in total`);

  if (!files.includes("docs.json")) {
    err(`${rel}/: no docs.json`);
    return folderBytes;
  }
  let docs;
  try {
    docs = JSON.parse(readFileSync(join(dir, "docs.json"), "utf8").replace(/^﻿/, ""));
  } catch (e) {
    err(`${rel}/docs.json: ${e.message}`);
    return folderBytes;
  }
  const blocks = Array.isArray(docs) ? docs : docs && Array.isArray(docs.blocks) ? docs.blocks : null;
  if (!blocks) {
    err(`${rel}/docs.json: no "blocks" list`);
    return folderBytes;
  }
  if (!blocks.length && !(docs && (docs.intro || docs.abstract))) warn(`${rel}/docs.json: empty`); // a piece's abstract counts
  const used = new Set(["docs.json"]);
  const sounds = new Set();
  blocks.forEach((b, i) => {
    const where = `${rel}/docs.json block ${i + 1}`;
    if (!b || !KINDS.has(b.kind)) return err(`${where}: unknown kind "${b && b.kind}"`);
    if (b.private) err(`${where}: "private" content must not be in the repo (it is public)`);
    if (b.kind === "photo" || b.kind === "file" || b.kind === "sound") {
      const src = String(b.src || "");
      if (!src) return err(`${where}: no "src"`);
      if (/^(https?:)?\/\//.test(src)) return;
      if (src.includes("/") || src.includes("\\")) return err(`${where}: "src" should be a file name in the folder`);
      if (!files.includes(src)) err(`${where}: ${src} doesn't exist`);
      if (b.kind === "sound" && !SOUND_RE.test(src)) err(`${where}: ${src} isn't a sound file browsers play (mp3, m4a, ogg, opus, wav, flac)`);
      if (b.kind === "sound") sounds.add(src);
      used.add(src);
    }
    if ((b.kind === "video" || b.kind === "audio" || b.kind === "link") && !b.url) err(`${where}: no "url"`);
    if (b.kind === "embed" && !b.src) err(`${where}: no "src"`);
    if (b.kind === "note" && !b.text) warn(`${where}: empty note`);
    if ("score" in b && (b.kind !== "file" || b.score !== true)) err(`${where}: "score" belongs on a file block, as true`);
  });
  for (const name of files) {
    if (AUDIO_RE.test(name) && !sounds.has(name)) err(`${rel}/${name}: audio files belong in the repo only as "sound" blocks`);
    else if (!used.has(name)) warn(`${rel}/${name}: not used by docs.json`);
  }
  return folderBytes;
}

let total = 0;
for (const id of folders) {
  const item = byId.get(id);
  if (!item) err(`events/${id}/: no entry in releases.json has this id`);
  else if (item.docs !== true) err(`events/${id}/: the entry has no "docs": true, so the site doesn't link it`);
  total += checkFolder(join(EVENTS, id), `events/${id}`);
}

// pieces: works/<slug>/ is shared by the entries with "work": "<slug>"
const works = existsSync(WORKS) ? readdirSync(WORKS).filter((n) => statSync(join(WORKS, n)).isDirectory()) : [];
for (const slug of works) {
  if (!WORK_RE.test(slug)) err(`works/${slug}/: the folder name should be a slug (lowercase letters, digits and dashes)`);
  if (![...byId.values()].some((i) => i.work === slug)) err(`works/${slug}/: no entry in releases.json has "work": "${slug}"`);
  total += checkFolder(join(WORKS, slug), `works/${slug}`);
}

const documented = [...byId.values()].filter((i) => i.docs === true).length;
if (total > EVENTS_WARN) warn(`events/ and works/ hold ${mb(total)}; GitHub repositories should stay under 1 GB`);
for (const w of warnings) console.log(`warning: ${w}`);
for (const e of errors) console.log(`ERROR: ${e}`);
console.log(`${byId.size} entries, ${documented} documented, ${works.length} piece(s), ${mb(total)} of documentation. ${errors.length} error(s), ${warnings.length} warning(s).`);
process.exit(errors.length ? 1 : 0);
