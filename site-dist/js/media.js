import {
  VIDEOS,
  PHOTOS,
  VIDEO_CATEGORIES,
  PHOTO_CATEGORIES,
  filterMediaItems,
  countByCategory,
  findAdjacentItem,
} from "./catalog.js";

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function createVideoCardHtml(video) {
  return `
    <button class="video-card spotlight-card" type="button" data-open-video="${escapeHtml(video.id)}" aria-label="Play ${escapeHtml(video.title)} (${escapeHtml(video.duration)})">
      <div class="video-card__thumb">
        <img
          src="${escapeHtml(video.poster)}"
          alt="${escapeHtml(video.title)} — ${escapeHtml(video.venueTag)}"
          loading="lazy"
          decoding="async"
          referrerpolicy="no-referrer"
        >
        <div class="video-card__scrim">
          <div class="video-card__top-meta">
            <span>${video.isNew ? "Recent Stage" : "Archive"}</span>
            <span class="tabular">${escapeHtml(video.duration)}</span>
          </div>
          <div class="video-card__play-row">
            <span class="video-card__play" aria-hidden="true">
              <svg viewBox="0 0 24 24"><polygon points="6 4 20 12 6 20 6 4"></polygon></svg>
            </span>
            <span class="video-card__venue">${escapeHtml(video.venueTag)}</span>
          </div>
        </div>
      </div>
      <div class="video-card__body">
        <span class="video-card__cat">${escapeHtml(video.categoryLabel)}</span>
        <h4 class="video-card__title">${escapeHtml(video.title)}</h4>
        <p class="video-card__caption">${escapeHtml(video.caption)}</p>
      </div>
    </button>
  `;
}

function createPhotoCardHtml(photo, index) {
  const wideClass = index === 0 ? " photo-card--wide" : "";
  return `
    <button class="photo-card spotlight-card${wideClass}" type="button" data-open-photo="${escapeHtml(photo.id)}" aria-label="View photo: ${escapeHtml(photo.title)}">
      <div class="photo-card__media">
        <img
          src="${escapeHtml(photo.src)}"
          ${photo.srcset ? `srcset="${escapeHtml(photo.srcset)}" sizes="(max-width: 720px) 100vw, (max-width: 1100px) 50vw, 38vw"` : ""}
          alt="${escapeHtml(photo.title)} — ${escapeHtml(photo.caption)}"
          width="${photo.width}"
          height="${photo.height}"
          loading="lazy"
          decoding="async"
          referrerpolicy="no-referrer"
        >
      </div>
      <div class="photo-card__body">
        <span class="photo-card__cat">${escapeHtml(photo.categoryLabel)}</span>
        <h4 class="photo-card__title">${escapeHtml(photo.title)}</h4>
        <p class="photo-card__caption">${escapeHtml(photo.caption)}</p>
      </div>
    </button>
  `;
}

function initMediaGallery() {
  const videoFilterBar = document.querySelector("[data-video-filters]");
  const videoGrid = document.querySelector("[data-video-grid]");
  const videoStatus = document.querySelector("[data-video-status]");

  const photoFilterBar = document.querySelector("[data-photo-filters]");
  const photoGrid = document.querySelector("[data-photo-grid]");
  const photoStatus = document.querySelector("[data-photo-status]");

  const modal = document.querySelector("[data-media-modal]");
  if (!modal) return;

  const modalCat = modal.querySelector("[data-modal-category]");
  const modalTitle = modal.querySelector("[data-modal-title]");
  const modalStage = modal.querySelector("[data-modal-stage]");
  const modalCaption = modal.querySelector("[data-modal-caption]");
  const modalPrev = modal.querySelector("[data-modal-prev]");
  const modalNext = modal.querySelector("[data-modal-next]");
  const modalClose = modal.querySelector("[data-modal-close]");

  let activeVideoCat = "all";
  let activePhotoCat = "all";
  let modalState = { type: null, id: null, list: [] };
  let lastTrigger = null;

  const videoCounts = countByCategory(VIDEOS, VIDEO_CATEGORIES);
  const photoCounts = countByCategory(PHOTOS, PHOTO_CATEGORIES);

  function renderFilterTabs(container, categories, counts, activeId, type) {
    if (!container) return;
    container.innerHTML = categories
      .map((cat) => {
        const active = cat.id === activeId;
        return `
          <button
            type="button"
            class="filter-tab${active ? " is-active" : ""}"
            aria-pressed="${active}"
            data-filter-${type}="${escapeHtml(cat.id)}"
          >
            <span>${escapeHtml(cat.label)}</span>
            <span class="filter-tab__count">${counts[cat.id] ?? 0}</span>
          </button>
        `;
      })
      .join("");
  }

  function renderVideos() {
    if (!videoGrid) return;
    const items = filterMediaItems(VIDEOS, activeVideoCat);
    renderFilterTabs(videoFilterBar, VIDEO_CATEGORIES, videoCounts, activeVideoCat, "video");
    videoGrid.innerHTML = items.map(createVideoCardHtml).join("");
    if (videoStatus) {
      const catLabel = VIDEO_CATEGORIES.find((c) => c.id === activeVideoCat)?.label || "All";
      videoStatus.textContent = `${items.length} ${items.length === 1 ? "video" : "videos"} · ${catLabel}`;
    }
  }

  function renderPhotos() {
    if (!photoGrid) return;
    const items = filterMediaItems(PHOTOS, activePhotoCat);
    renderFilterTabs(photoFilterBar, PHOTO_CATEGORIES, photoCounts, activePhotoCat, "photo");
    photoGrid.innerHTML = items.map(createPhotoCardHtml).join("");
    if (photoStatus) {
      const catLabel = PHOTO_CATEGORIES.find((c) => c.id === activePhotoCat)?.label || "All";
      photoStatus.textContent = `${items.length} ${items.length === 1 ? "photo" : "photos"} · ${catLabel}`;
    }
  }

  function clearMediaStage() {
    const video = modalStage.querySelector("video");
    if (video) {
      video.pause();
      video.removeAttribute("src");
      video.replaceChildren();
      video.load();
    }
    modalStage.replaceChildren();
  }

  function openModal(type, item, list, triggerEl = null) {
    if (!item) return;
    lastTrigger = triggerEl || document.activeElement;
    modalState = { type, id: item.id, list };

    const isPortrait = item.aspect === "portrait" || item.orientation === "portrait";
    modal.classList.toggle("modal--portrait", isPortrait);
    modal.classList.toggle("modal--landscape", !isPortrait);

    modalCat.textContent =
      type === "video"
        ? `${item.categoryLabel} · ${item.venueTag} · ${item.duration}`
        : item.categoryLabel;
    modalTitle.textContent = item.title;
    modalCaption.textContent = item.caption;

    clearMediaStage();
    if (type === "video") {
      const video = document.createElement("video");
      video.controls = true;
      video.playsInline = true;
      video.autoplay = true;
      video.preload = "auto";
      video.poster = item.poster;

      const primary = document.createElement("source");
      primary.src = item.src;
      primary.type = "video/mp4";
      video.appendChild(primary);

      if (item.fallbackSrc && item.fallbackSrc !== item.src) {
        const secondary = document.createElement("source");
        secondary.src = item.fallbackSrc;
        video.appendChild(secondary);
      }
      modalStage.appendChild(video);
      video.play().catch(() => {});
    } else {
      const img = document.createElement("img");
      img.src = item.src;
      img.alt = `${item.title} — ${item.caption}`;
      img.referrerPolicy = "no-referrer";
      modalStage.appendChild(img);
    }

    const hasMultiple = Array.isArray(list) && list.length > 1;
    modalPrev.hidden = !hasMultiple;
    modalNext.hidden = !hasMultiple;

    if (typeof modal.showModal === "function") {
      if (!modal.open) modal.showModal();
    } else {
      modal.setAttribute("open", "");
    }
    document.body.style.overflow = "hidden";
    modalClose.focus();
  }

  function cleanupModalState() {
    clearMediaStage();
    modal.classList.remove("modal--portrait", "modal--landscape");
    document.body.style.overflow = "";
    modalState = { type: null, id: null, list: [] };
    if (lastTrigger && typeof lastTrigger.focus === "function") {
      lastTrigger.focus();
    }
  }

  function closeModal() {
    if (typeof modal.close === "function" && modal.open) {
      modal.close();
    } else {
      modal.removeAttribute("open");
      cleanupModalState();
    }
  }

  modal.addEventListener("close", cleanupModalState);

  function stepModal(direction) {
    if (!modalState.type || !modalState.list.length) return;
    const nextItem = findAdjacentItem(modalState.list, modalState.id, direction);
    if (nextItem) {
      openModal(modalState.type, nextItem, modalState.list, lastTrigger);
    }
  }

  if (videoFilterBar) {
    videoFilterBar.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-filter-video]");
      if (!btn) return;
      activeVideoCat = btn.dataset.filterVideo;
      renderVideos();
    });
  }

  if (photoFilterBar) {
    photoFilterBar.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-filter-photo]");
      if (!btn) return;
      activePhotoCat = btn.dataset.filterPhoto;
      renderPhotos();
    });
  }

  document.addEventListener("click", (e) => {
    const videoBtn = e.target.closest("[data-open-video]");
    if (videoBtn) {
      const id = videoBtn.dataset.openVideo;
      const list = filterMediaItems(VIDEOS, activeVideoCat);
      const item = list.find((v) => v.id === id) || VIDEOS.find((v) => v.id === id);
      openModal("video", item, list.length ? list : VIDEOS, videoBtn);
      return;
    }

    const photoBtn = e.target.closest("[data-open-photo]");
    if (photoBtn) {
      const id = photoBtn.dataset.openPhoto;
      const list = filterMediaItems(PHOTOS, activePhotoCat);
      const item = list.find((p) => p.id === id) || PHOTOS.find((p) => p.id === id);
      openModal("photo", item, list.length ? list : PHOTOS, photoBtn);
    }
  });

  modalPrev?.addEventListener("click", () => stepModal(-1));
  modalNext?.addEventListener("click", () => stepModal(1));
  modalClose?.addEventListener("click", closeModal);
  modal.addEventListener("click", (e) => {
    if (e.target === modal) closeModal();
  });

  document.addEventListener("keydown", (e) => {
    if (!modal.open) return;
    if (e.key === "ArrowLeft") stepModal(-1);
    else if (e.key === "ArrowRight") stepModal(1);
  });

  let touchStartX = null;
  modalStage.addEventListener(
    "touchstart",
    (e) => {
      touchStartX = e.changedTouches[0]?.clientX ?? null;
    },
    { passive: true },
  );
  modalStage.addEventListener(
    "touchend",
    (e) => {
      if (touchStartX === null) return;
      const delta = (e.changedTouches[0]?.clientX ?? 0) - touchStartX;
      touchStartX = null;
      if (Math.abs(delta) > 48) {
        stepModal(delta < 0 ? 1 : -1);
      }
    },
    { passive: true },
  );

  renderVideos();
  renderPhotos();
}

document.addEventListener("DOMContentLoaded", initMediaGallery);
