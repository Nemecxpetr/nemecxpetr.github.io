/**
 * Photo wall: the photos.html look, shared with the event documentation pages (event.html).
 *
 * - Masonry columns with no gaps (CSS columns, see css/photo-wall.css); with `maxColumns`, a wall
 *   of only a few photos becomes one row of equally tall photos instead.
 * - Optional credit tag in the corner of a photo ("@photographer").
 * - Click opens the photo full size over a blurred page; the browser's back button,
 *   a click anywhere or Escape closes it.
 *
 * Colours come from CSS variables (--photo-accent, --photo-tag-bg, --photo-viewer-tint),
 * so each page keeps its own palette.
 */

let viewerApi = null;

function getViewer() {
  if (viewerApi) {
    return viewerApi;
  }
  const viewer = document.createElement("div");
  viewer.className = "viewer";
  viewer.setAttribute("aria-hidden", "true");
  viewer.innerHTML = `
    <div class="viewer-frame">
      <button class="viewer-close" type="button" aria-label="Close">x</button>
      <img class="viewer-image" alt="" />
      <span class="viewer-credit" hidden></span>
    </div>
    <p class="viewer-caption" hidden></p>`;
  document.body.appendChild(viewer);

  const image = viewer.querySelector(".viewer-image");
  const credit = viewer.querySelector(".viewer-credit");
  const caption = viewer.querySelector(".viewer-caption");
  const infoBySrc = new Map();

  function close() {
    viewer.setAttribute("aria-hidden", "true");
    image.removeAttribute("src");
    credit.hidden = true;
    credit.textContent = "";
    caption.hidden = true;
    caption.textContent = "";
  }

  function show(src, updateHistory) {
    const info = infoBySrc.get(src) || {};
    image.src = src;
    image.alt = info.caption || "";
    viewer.setAttribute("aria-hidden", "false");
    credit.textContent = info.credit || "";
    credit.hidden = !info.credit;
    caption.textContent = info.caption || "";
    caption.hidden = !info.caption;
    if (updateHistory) {
      history.pushState({ photo: src }, "", `${location.pathname}${location.search}#${encodeURIComponent(src)}`); // (a bare "#…" would follow <base>)
    }
  }

  function dismiss() {
    if (history.state && history.state.photo) {
      history.back();
    } else {
      close();
    }
  }

  viewer.addEventListener("click", dismiss);
  viewer.querySelector(".viewer-close").addEventListener("click", (event) => {
    event.stopPropagation();
    dismiss();
  });
  window.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && viewer.getAttribute("aria-hidden") === "false") {
      dismiss();
    }
  });
  window.addEventListener("popstate", (event) => {
    if (event.state && event.state.photo) {
      show(event.state.photo, false);
    } else {
      close();
    }
  });

  viewerApi = {
    register(src, info) {
      infoBySrc.set(src, info);
    },
    open(src) {
      show(src, true);
    }
  };
  return viewerApi;
}

/**
 * Render `photos` ([{ src, credit?, caption?, width?, height? }]) into `container` as a photo wall.
 * Returns the number of photos rendered.
 */
export function renderPhotoWall(container, photos, { maxColumns = 0 } = {}) {
  const viewer = getViewer();
  const list = Array.isArray(photos) ? photos.filter((p) => p && typeof p.src === "string" && p.src) : [];
  container.classList.add("photo-list");
  // A few photos (no more than maxColumns): one gapless row, every photo the same height
  // (CSS columns leave empty columns with so few items). On phones the row stacks.
  const asRow = maxColumns > 0 && list.length <= maxColumns;
  const aspect = (p) => (p.width > 0 && p.height > 0 ? p.width / p.height : 1.5);
  if (asRow) {
    container.classList.add("photo-row");
    const totalAspect = list.reduce((sum, p) => sum + aspect(p), 0);
    container.style.setProperty("--photo-row-max", `calc(75vh * ${totalAspect.toFixed(3)})`);
  } else if (maxColumns > 0) {
    container.style.columnCount = String(maxColumns);
  }

  for (const photo of list) {
    const credit = typeof photo.credit === "string" ? photo.credit.trim() : "";
    const caption = typeof photo.caption === "string" ? photo.caption.trim() : "";
    viewer.register(photo.src, { credit, caption });

    const link = document.createElement("a");
    link.className = "photo-link";
    link.href = photo.src;
    link.dataset.photoSrc = photo.src;
    if (asRow) {
      link.style.flex = `${aspect(photo).toFixed(4)} 1 0`;
    }
    if (caption) {
      link.title = caption;
    }
    const img = document.createElement("img");
    img.src = photo.src;
    img.alt = caption;
    if (photo.width > 0 && photo.height > 0) {
      // known size: the columns balance right away and nothing jumps while loading
      img.width = photo.width;
      img.height = photo.height;
    }
    img.loading = "lazy";
    img.decoding = "async";
    img.addEventListener("error", () => {
      console.warn(`Photo failed to load: ${photo.src}`);
      link.remove();
    });
    link.appendChild(img);
    if (credit) {
      const tag = document.createElement("span");
      tag.className = "photo-credit";
      tag.textContent = credit;
      link.appendChild(tag);
    }
    container.appendChild(link);
  }

  if (!container.dataset.photoWall) {
    container.dataset.photoWall = "1";
    container.addEventListener("click", (event) => {
      const link = event.target.closest("[data-photo-src]");
      if (!link) {
        return;
      }
      event.preventDefault();
      viewer.open(link.dataset.photoSrc);
    });
  }
  return list.length;
}
