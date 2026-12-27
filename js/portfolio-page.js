/**
 * The portfolio: the entries with `"portfolio": true` in assets/releases.json (picked with ☆ on
 * admin/releases.html; see js/portfolio-doc.js).
 *   index.html   <nav data-portfolio-tiles>    one tile per work (title, medium, year), opening
 *                                              its documentation page (event.html)
 *                <button data-portfolio-print> prints all of them as one document (Portfolio PDF)
 *   portfolio.html                            no page any more: old links (#work-<key>) go on to
 *                                              that work's documentation, the rest to the home page
 */

import { fetchAllReleases } from "./releases-source.js";
import {
  esc, loadUnits, portfolioDocHtml, portfolioUnits, unitKey, unitMedium, unitPage, unitTitle, unitYears
} from "./portfolio-doc.js";

/** Anchors of the old hand-written portfolio.html that differ from the generated ones. */
const OLD_ANCHORS = { "work-becoming-birdfish": "work-becoming-fish-bird" };

const isShown = (i) => i.portfolio === true && i.hidden !== true;

function tileHtml(u) {
  return `
        <a class="portfolio-tile" href="${esc(unitPage(u))}">
          <span class="portfolio-tile-title">${esc(unitTitle(u))}</span>
          ${unitMedium(u) ? `<span class="portfolio-tile-kind">${esc(unitMedium(u))}</span>` : ""}
          <span class="portfolio-tile-year">${esc(unitYears(u))}</span>
        </a>`;
}

/** The printable document, ready in the page; only the button prints it (Ctrl+P prints the page). */
function initPrint(loaded, button) {
  const view = document.createElement("div");
  view.id = "pf-view";
  view.className = "pf-print-only";
  view.innerHTML = `<article id="pf-doc" class="pf-pages">${portfolioDocHtml(loaded, { heading: "Petr Němec — Portfolio", photos: true, base: "" })}</article>`;
  document.body.append(view);
  const on = (yes) => [document.documentElement, document.body].forEach((el) => el.classList.toggle("pf-on", yes));
  button.hidden = false;
  button.addEventListener("click", () => {
    const title = document.title;
    document.title = "Petr Němec — Portfolio"; // the PDF's suggested file name
    on(true);
    addEventListener("afterprint", () => { on(false); document.title = title; }, { once: true });
    window.print();
  });
}

async function home(tiles, button) {
  let units = [];
  try {
    units = portfolioUnits(await fetchAllReleases(), isShown);
  } catch (error) {
    console.warn("portfolio: releases unavailable", error);
  }
  if (!units.length) return;
  if (tiles) tiles.innerHTML = units.map(tileHtml).join("");
  // then the documentation: a piece's title (the tiles are drawn again with it) and the PDF
  const loaded = await loadUnits(units, { base: "" });
  if (tiles) tiles.innerHTML = loaded.map(tileHtml).join("");
  if (button) initPrint(loaded, button);
}

/** portfolio.html: on to the work's documentation, or to the portfolio on the home page. */
async function forward() {
  const hash = decodeURIComponent(location.hash.slice(1));
  const key = (OLD_ANCHORS[hash] || hash).replace(/^work-/, "");
  let to = "index.html#portfolio";
  if (key) {
    try {
      const items = await fetchAllReleases();
      const unit = portfolioUnits(items, (i) => i.hidden !== true).find((u) => unitKey(u) === key);
      if (unit) to = unitPage(unit);
    } catch (error) {
      console.warn("portfolio: releases unavailable", error);
    }
  }
  location.replace(to);
}

if (document.documentElement.hasAttribute("data-portfolio-forward")) {
  forward();
} else {
  const tiles = document.querySelector("[data-portfolio-tiles]");
  const button = document.querySelector("[data-portfolio-print]");
  if (tiles || button) home(tiles, button);
}
