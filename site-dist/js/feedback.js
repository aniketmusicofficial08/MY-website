import { VIDEOS, findAdjacentItem } from "./catalog.js";

function initFeedbackPage() {
  const modal = document.querySelector("[data-media-modal]");
  if (!modal) return;

  const modalCat = modal.querySelector("[data-modal-category]");
  const modalTitle = modal.querySelector("[data-modal-title]");
  const modalStage = modal.querySelector("[data-modal-stage]");
  const modalCaption = modal.querySelector("[data-modal-caption]");
  const modalPrev = modal.querySelector("[data-modal-prev]");
  const modalNext = modal.querySelector("[data-modal-next]");
  const modalClose = modal.querySelector("[data-modal-close]");

  const featuredCrowd = Array.from(document.querySelectorAll("[data-open-feedback-clip]"),
    (button) => VIDEOS.find((video) => video.id === button.dataset.openFeedbackClip)
  ).filter(Boolean);
  let activeId = null;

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

  function openClip(id) {
    const item = featuredCrowd.find((v) => v.id === id);
    if (!item) return;
    activeId = item.id;
    modal.classList.add("modal--portrait");
    modalCat.textContent = `${item.categoryLabel} · ${item.duration}`;
    modalTitle.textContent = item.title;
    modalCaption.textContent = item.caption;
    clearMediaStage();

    const video = document.createElement("video");
    video.controls = true;
    video.playsInline = true;
    video.autoplay = true;
    video.poster = item.poster;
    const src = document.createElement("source");
    src.src = item.src;
    src.type = "video/mp4";
    video.appendChild(src);
    modalStage.appendChild(video);
    video.play().catch(() => {});

    modalPrev.hidden = featuredCrowd.length < 2;
    modalNext.hidden = featuredCrowd.length < 2;
    if (typeof modal.showModal === "function") {
      if (!modal.open) modal.showModal();
    } else {
      modal.setAttribute("open", "");
    }
    document.body.style.overflow = "hidden";
    modalClose.focus();
  }

  function cleanupModal() {
    clearMediaStage();
    modal.classList.remove("modal--portrait");
    document.body.style.overflow = "";
    activeId = null;
  }

  function closeModal() {
    if (typeof modal.close === "function" && modal.open) {
      modal.close();
    } else {
      modal.removeAttribute("open");
      cleanupModal();
    }
  }

  modal.addEventListener("close", cleanupModal);

  document.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-open-feedback-clip]");
    if (btn) openClip(btn.dataset.openFeedbackClip);
  });

  modalPrev?.addEventListener("click", () => {
    const next = findAdjacentItem(featuredCrowd, activeId, -1);
    if (next) openClip(next.id);
  });
  modalNext?.addEventListener("click", () => {
    const next = findAdjacentItem(featuredCrowd, activeId, 1);
    if (next) openClip(next.id);
  });
  modalClose?.addEventListener("click", closeModal);
  modal.addEventListener("click", (e) => {
    if (e.target === modal) closeModal();
  });
}

document.addEventListener("DOMContentLoaded", initFeedbackPage);
