/**
 * The "rest rest rest" line shown when there are no upcoming events.
 * One line that always fills its column: it starts with the original text and keeps growing with
 * randomly picked pieces until the width is used up. When the column changes size (window, phone
 * rotation, a hidden panel being shown) it gets longer or shorter, keeping what was already there.
 */

const OPENING = ["˚˖𓍢ִ໋❀", " rest", "𓇢𓆸", " rest", "˚r˖e𓍢ִ໋s❀t", " 𓇢", "rest", "𓆸"];
const WORDS = [" rest", " rest", " rest", "˚r˖e𓍢ִ໋s❀t", " r˖e˚s˖t", " re𓇢st"];
const ORNAMENTS = ["𓇢𓆸", "˚˖𓍢ִ໋❀", " 𓇢", "𓆸", "˖❀˚", " ˚˖"];
/** Small signs for the gap that is too narrow for another piece. */
const FILLERS = ["❀", "˖", "˚"];
const MAX_PIECES = 400;

const pick = (list) => list[Math.floor(Math.random() * list.length)];

/** Fill `el` with the line and keep it as wide as `el`. */
export function fillWithRest(el) {
  const pieces = [...OPENING];
  const pieceAt = (i) => {
    while (pieces.length <= i) pieces.push(pick(pieces.length % 2 ? ORNAMENTS : WORDS));
    return pieces[i];
  };

  const line = document.createElement("span");
  line.style.cssText = "display:inline-block;white-space:pre";
  line.setAttribute("aria-hidden", "true"); // the signs would be read out one by one
  const spoken = document.createElement("span");
  spoken.textContent = "No upcoming events: rest";
  spoken.style.cssText = "position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap";
  el.replaceChildren(line, spoken);
  el.style.position = "relative";
  el.style.overflowX = "clip";
  el.style.textAlign = "left";

  let fittedWidth = 0;
  const fit = (force = false) => {
    const width = el.clientWidth;
    if (!width || (!force && width === fittedWidth)) return;
    fittedWidth = width;
    line.style.wordSpacing = "0px";
    const fits = (text) => {
      line.textContent = text;
      return line.offsetWidth <= width;
    };

    let text = "";
    for (let i = 0; i < MAX_PIECES && fits(text + pieceAt(i)); i += 1) text += pieces[i];
    for (const sign of FILLERS) {
      while (fits(text + sign) && text.length < 4000) text += sign;
    }
    line.textContent = text;

    // the last few pixels go into the spaces, so the line ends exactly at the column's edge
    const spaces = text.split(" ").length - 1;
    const rest = width - line.offsetWidth;
    if (spaces && rest > 0) line.style.wordSpacing = `${rest / spaces}px`;
  };

  fit();
  if (typeof ResizeObserver === "function") new ResizeObserver(() => fit()).observe(el);
  else window.addEventListener("resize", () => fit());
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => fit(true));
}
