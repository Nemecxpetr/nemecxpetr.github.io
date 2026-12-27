/**
 * portfolio.html and the home page's portfolio tiles, built from the entries with
 * `"portfolio": true` in assets/releases.json (picked with ☆ on admin/releases.html; see
 * js/portfolio-doc.js). Each work links to its documentation page (event.html).
 *   <section id="works" data-portfolio-works>   one box per work + "Download PDF" (portfolio.html)
 *   <nav data-portfolio-tiles>                  title, medium, year (index.html)
 */

import { fetchAllReleases } from "./releases-source.js";
import {
  esc, fmtDate, loadUnits, placeLine, playerHtml, portfolioDocHtml, portfolioUnits, richInline,
  unitCollaborators, unitKey, unitMedium, unitPage, unitPlayer, unitRoles, unitTitle, unitYears
} from "./portfolio-doc.js";

/** Anchors of the old hand-written portfolio.html that differ from the generated ones. */
const OLD_ANCHORS = { "work-becoming-birdfish": "work-becoming-fish-bird" };

const isShown = (i) => i.portfolio === true && i.hidden !== true;

function boxHtml(u) {
  const title = unitTitle(u);
  const desc = u.kind === "work" ? u.docs.abstract : u.item.abstract || u.item.context || "";
  const where = u.kind === "work"
    ? u.all.map((i) => `<a href="event.html?e=${encodeURIComponent(i.id)}">${esc([i.venue, i.city].filter(Boolean).join(", ") || i.title)} (${esc(fmtDate(i.date))})</a>`).join(" &middot; ")
    : esc([placeLine(u.item), u.item.event].filter(Boolean).join(" · "));
  const roles = unitRoles(u);
  const withWho = unitCollaborators(u);
  return `
      <article class="work" id="work-${esc(unitKey(u))}">
        <div class="work-meta">
          <h3>${esc(title)}</h3>
          <p class="work-desc">${desc ? `${richInline(desc)}<br>` : ""}${where ? `${where}<br>` : ""}<b>${esc(unitYears(u))}</b></p>
          ${roles ? `<p class="work-participants"><span class="role">Role:</span> ${esc(roles)}</p>` : ""}
          ${withWho ? `<p class="work-participants"><span class="role">With:</span> ${esc(withWho)}</p>` : ""}
          <div class="work-actions">
            <a class="btn" href="${esc(unitPage(u))}">documentation</a>
          </div>
        </div>
        ${playerHtml(unitPlayer(u), title)}
      </article>`;
}

function tileHtml(u) {
  return `
        <a class="portfolio-tile" href="portfolio.html#work-${esc(unitKey(u))}">
          <span class="portfolio-tile-title">${esc(unitTitle(u))}</span>
          ${unitMedium(u) ? `<span class="portfolio-tile-kind">${esc(unitMedium(u))}</span>` : ""}
          <span class="portfolio-tile-year">${esc(unitYears(u))}</span>
        </a>`;
}

/** After the boxes exist: go to the work in the address (#work-…), old anchors included. */
function scrollToHash() {
  const hash = decodeURIComponent(location.hash.slice(1));
  if (!hash) return;
  const target = document.getElementById(OLD_ANCHORS[hash] || hash);
  if (target) target.scrollIntoView({ block: "start" });
}

function initPrint(loaded) {
  const view = document.createElement("div");
  view.id = "pf-view";
  view.className = "pf-print-only";
  view.innerHTML = `<article id="pf-doc" class="pf-pages">${portfolioDocHtml(loaded, { heading: "Petr Němec — Portfolio", photos: true, base: "" })}</article>`;
  document.body.append(view);
  // Ctrl+P prints the same document as the button
  const on = (yes) => [document.documentElement, document.body].forEach((el) => el.classList.toggle("pf-on", yes));
  addEventListener("beforeprint", () => on(true));
  addEventListener("afterprint", () => on(false));
  const button = document.querySelector("[data-portfolio-print]");
  if (button) {
    button.hidden = false;
    button.addEventListener("click", () => window.print());
  }
}

async function init() {
  const works = document.querySelector("[data-portfolio-works]");
  const tiles = document.querySelector("[data-portfolio-tiles]");
  if (!works && !tiles) return;
  let units = [];
  try {
    units = portfolioUnits(await fetchAllReleases(), isShown);
  } catch (error) {
    console.warn("portfolio: releases unavailable", error);
  }
  const loaded = await loadUnits(units, { base: "" });

  if (tiles) tiles.innerHTML = loaded.map(tileHtml).join("");
  if (works) {
    works.innerHTML = '<h2 class="sr-only">Selected works</h2>' + (loaded.length
      ? loaded.map(boxHtml).join("")
      : '<p class="tagline">The portfolio couldn\'t be loaded. Every work is in <a href="dates.html">dates</a>.</p>');
    if (loaded.length) initPrint(loaded);
    scrollToHash();
  }
}

init();
