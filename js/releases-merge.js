/**
 * Merge database entries into the text of assets/releases.json.
 *
 * Works on the text, not on parsed JSON, so the hand-made formatting of the existing entries is
 * kept and the commit diff only shows the new entries. Each new entry is placed by date (the file
 * is newest first) and gets `"firebaseId": "<id>"`, which lets the site skip the database copy
 * once the file with the entry is deployed (see releases-source.js).
 */

import { makeReleaseId } from "./release-docs.js";

const KEY_ORDER = [
  "id", "docs", "portfolio", "work", "date", "dateEnd", "dateLabel", "title", "titleEn", "titleCs", "titleAlt", "titleSecondary",
  "event", "type", "format", "abstract", "artistRoles", "venue", "city", "country", "place",
  "placeUrl", "collaborators", "context", "medium", "notes", "links", "embed", "cv", "cvAuthorRole"
];
const DROP_KEYS = new Set(["hidden", "_meta", "releaseKey", "_remoteId", "_index", "firebaseId"]);

/** Key order like the hand-written entries; database bookkeeping dropped; firebaseId last. */
export function toFileEntry(id, item) {
  const out = {};
  for (const k of KEY_ORDER) if (k in item && !DROP_KEYS.has(k)) out[k] = item[k];
  for (const k of Object.keys(item)) if (!(k in out) && !DROP_KEYS.has(k)) out[k] = item[k];
  out.firebaseId = id;
  return out;
}

/** Pretty print: objects one key per line, arrays of plain values on one line. */
export function formatValue(value, indent, step = "  ") {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  const inner = indent + step;
  if (Array.isArray(value)) {
    if (!value.length) return "[]";
    if (value.every((v) => v === null || typeof v !== "object")) return `[${value.map((v) => JSON.stringify(v)).join(", ")}]`;
    return `[\n${value.map((v) => inner + formatValue(v, inner, step)).join(",\n")}\n${indent}]`;
  }
  const keys = Object.keys(value).filter((k) => value[k] !== undefined);
  if (!keys.length) return "{}";
  return `{\n${keys.map((k) => `${inner}${JSON.stringify(k)}: ${formatValue(value[k], inner, step)}`).join(",\n")}\n${indent}}`;
}

/** Start/end offsets of the top-level array and of each of its elements. */
export function scanTopLevel(text) {
  let i = text.indexOf("[");
  if (i < 0) throw new Error("releases.json: no top-level array");
  const arrayStart = i;
  const elements = [];
  let depth = 0;
  let inString = false;
  let elStart = -1;
  for (; i < text.length; i += 1) {
    const c = text[i];
    if (inString) {
      if (c === "\\") i += 1;
      else if (c === '"') inString = false;
      continue;
    }
    if (c === '"') {
      inString = true;
      if (depth === 1 && elStart < 0) elStart = i;
      continue;
    }
    if (c === "{" || c === "[") {
      if (depth === 1 && elStart < 0) elStart = i;
      depth += 1;
    } else if (c === "}" || c === "]") {
      depth -= 1;
      if (depth === 1 && elStart >= 0) {
        elements.push({ start: elStart, end: i + 1 });
        elStart = -1;
      } else if (depth === 0) {
        return { arrayStart, arrayEnd: i, elements };
      }
    } else if (depth === 1 && elStart < 0 && !/[\s,]/.test(c)) {
      elStart = i; // a bare value (number / true / null) — not expected, but keep offsets sane
    } else if (depth === 1 && elStart >= 0 && c === "," ) {
      elements.push({ start: elStart, end: i });
      elStart = -1;
    }
  }
  throw new Error("releases.json: unterminated array");
}

function lineIndentAt(text, pos) {
  const lineStart = text.lastIndexOf("\n", pos - 1) + 1;
  const before = text.slice(lineStart, pos);
  return /^\s*$/.test(before) ? before : "  ";
}

/** Firebase ids already in the file. */
export function firebaseIdsInText(text) {
  const items = JSON.parse(text.replace(/^﻿/, ""));
  return new Set((Array.isArray(items) ? items : []).map((i) => i && i.firebaseId).filter(Boolean));
}

/**
 * Insert `entries` ([{ id, item }]) into the releases.json text.
 * Entries whose id is already in the file are skipped. Returns { text, added: [ids] }.
 */
export function mergeIntoReleasesText(text, entries) {
  const eol = text.includes("\r\n") ? "\r\n" : "\n";
  const present = firebaseIdsInText(text);
  const takenIds = new Set(JSON.parse(text.replace(/^﻿/, "")).map((i) => i && i.id).filter(Boolean));
  const todo = entries
    .filter(({ id }) => !present.has(id))
    .sort((a, b) => String(b.item.date).localeCompare(String(a.item.date)));
  const added = [];

  for (const { id, item } of todo) {
    const entry = toFileEntry(id, item);
    if (!entry.id || takenIds.has(entry.id)) entry.id = makeReleaseId(entry, takenIds);
    takenIds.add(entry.id);
    text = insertEntryText(text, toFileEntry(id, entry), eol);
    added.push(id);
  }

  JSON.parse(text.replace(/^﻿/, "")); // never commit a broken file
  return { text, added };
}

/** Insert one (already key-ordered) entry by date: the file is newest first, and entries on the
 *  same day stay above the new one. */
export function insertEntryText(text, entry, eol = text.includes("\r\n") ? "\r\n" : "\n") {
  const { arrayEnd, elements } = scanTopLevel(text);
  const parsed = elements.map((el) => {
    try { return JSON.parse(text.slice(el.start, el.end)); } catch { return null; }
  });
  const date = String(entry.date || "");
  const target = parsed.findIndex((p) => p && typeof p.date === "string" && p.date < date);
  const indent = elements.length ? lineIndentAt(text, elements[target >= 0 ? target : elements.length - 1].start) : "  ";
  const body = formatValue(entry, indent).split("\n").join(eol);
  if (!elements.length) {
    const arrayStart = text.indexOf("[");
    return `${text.slice(0, arrayStart + 1)}${eol}${indent}${body}${eol}${text.slice(arrayEnd)}`;
  }
  if (target >= 0) {
    const pos = elements[target].start;
    return `${text.slice(0, pos)}${body},${eol}${indent}${text.slice(pos)}`;
  }
  const pos = elements[elements.length - 1].end;
  return `${text.slice(0, pos)},${eol}${indent}${body}${text.slice(pos)}`;
}

/** Cut element `k` out of the array text, with the comma that separates it. */
function removeElementText(text, elements, k) {
  if (elements.length === 1) {
    return text.slice(0, elements[0].start).replace(/\s*$/, "") + text.slice(elements[0].end).replace(/^\s*/, "");
  }
  if (k < elements.length - 1) return text.slice(0, elements[k].start) + text.slice(elements[k + 1].start);
  return text.slice(0, elements[k - 1].end) + text.slice(elements[k].end);
}

/** Same data, whatever the key order. */
export function sameEntry(a, b) {
  const canon = (v) => (Array.isArray(v) ? v.map(canon)
    : v && typeof v === "object" ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, canon(v[k])])) : v);
  return JSON.stringify(canon(a)) === JSON.stringify(canon(b));
}

/** `entry` with the keys in `original`'s order; new keys in the usual order after them. */
export function orderLike(original, entry) {
  const out = {};
  for (const k of Object.keys(original || {})) if (k in entry) out[k] = entry[k];
  for (const k of KEY_ORDER) if (k in entry && !(k in out)) out[k] = entry[k];
  for (const k of Object.keys(entry)) if (!(k in out)) out[k] = entry[k];
  return out;
}

/** The entry with `"id": id` as it is in the text, or null. */
export function findEntryInText(text, id) {
  const { elements } = scanTopLevel(text);
  for (const el of elements) {
    try {
      const parsed = JSON.parse(text.slice(el.start, el.end));
      if (parsed && parsed.id === id) return parsed;
    } catch { /* not an object */ }
  }
  return null;
}

/**
 * Replace the entry with `"id": id` by `entry`, rewriting only that entry's text (moved if its
 * date changed, to keep the file newest first). If `expected` is given and the entry in the text
 * differs from it (changed on GitHub meanwhile), throws an error with code "conflict".
 */
export function replaceEntryInText(text, id, entry, expected = null) {
  if (!entry || entry.id !== id) throw new Error(`entry "${id}": the id can't change`);
  const { elements } = scanTopLevel(text);
  let index = -1;
  let current = null;
  elements.forEach((el, i) => {
    if (index >= 0) return;
    try {
      const parsed = JSON.parse(text.slice(el.start, el.end));
      if (parsed && parsed.id === id) { index = i; current = parsed; }
    } catch { /* not an object */ }
  });
  if (index < 0) throw new Error(`releases.json has no entry with id "${id}"`);
  if (expected && !sameEntry(current, expected)) {
    const error = new Error(`"${id}" was changed on GitHub after you opened it`);
    error.code = "conflict";
    throw error;
  }
  if (sameEntry(current, entry)) return text;
  const eol = text.includes("\r\n") ? "\r\n" : "\n";
  const el = elements[index];
  let out;
  if (String(current.date || "") === String(entry.date || "")) {
    const body = formatValue(entry, lineIndentAt(text, el.start)).split("\n").join(eol);
    out = text.slice(0, el.start) + body + text.slice(el.end);
  } else {
    out = insertEntryText(removeElementText(text, elements, index), entry, eol);
  }
  const check = JSON.parse(out.replace(/^﻿/, ""));
  if (check.length !== elements.length || check.filter((i) => i && i.id === id).length !== 1) {
    throw new Error(`entry "${id}": the edit went wrong, nothing saved`);
  }
  return out;
}

/**
 * Switch `"docs": true` on or off for the entry with `"id": id`, editing only that entry's text.
 * Throws if the entry isn't in the file (e.g. still only in the database: merge it first).
 */
export function setDocsFlagInText(text, id, on) {
  return setFlagInText(text, id, "docs", on);
}

/** Switch a `"<key>": true` flag of one entry on or off (e.g. "docs", "portfolio"), editing only
 *  that line; switched on, it goes right after the entry's "id". */
export function setFlagInText(text, id, key, on) {
  if (!/^[a-zA-Z]+$/.test(key)) throw new Error(`flag "${key}": not a plain key`);
  const { elements } = scanTopLevel(text);
  const el = elements.find((e) => {
    try { return JSON.parse(text.slice(e.start, e.end)).id === id; } catch { return false; }
  });
  if (!el) throw new Error(`releases.json has no entry with id "${id}" (merge it first)`);
  const original = text.slice(el.start, el.end);
  const parsed = JSON.parse(original);
  if (Boolean(parsed[key] === true) === Boolean(on)) return text;
  let body = original;
  if (key in parsed) {
    // drop the existing key (with its comma), then add it back if switching on
    body = body.replace(new RegExp(`(\\r?\\n[ \\t]*|[ \\t]+)?"${key}"\\s*:\\s*[^,\\r\\n}]+,[ \\t]*`), "");
    if (body === original) body = body.replace(new RegExp(`,\\s*"${key}"\\s*:\\s*[^,\\r\\n}]+`), "");
  }
  if (on) {
    const idMatch = body.match(/"id"\s*:\s*"[^"]*"\s*,/);
    if (!idMatch) throw new Error(`entry "${id}": can't find its "id" key`);
    const at = idMatch.index + idMatch[0].length;
    const lineStart = body.lastIndexOf("\n", idMatch.index - 1) + 1;
    const before = body.slice(lineStart, idMatch.index);
    const eol = text.includes("\r\n") ? "\r\n" : "\n";
    const sep = /^\s*$/.test(before) ? `${eol}${before}` : " ";
    body = `${body.slice(0, at)}${sep}"${key}": true,${body.slice(at)}`;
  }
  const check = JSON.parse(body);
  if (check.id !== id || Boolean(check[key] === true) !== Boolean(on)) throw new Error(`entry "${id}": ${key} flag edit failed`);
  const out = text.slice(0, el.start) + body + text.slice(el.end);
  JSON.parse(out.replace(/^\uFEFF/, ""));
  return out;
}
