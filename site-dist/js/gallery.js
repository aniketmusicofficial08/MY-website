(() => {
  const player = document.querySelector("[data-video-modal]");
  const video = player?.querySelector("video");
  const gallery = document.querySelector("[data-lightbox]");
  const photos = [...document.querySelectorAll("[data-full]")];
  let photoIndex = 0;

  const showPhoto = (index) => {
    photoIndex = (index + photos.length) % photos.length;
    const link = photos[photoIndex];
    const image = gallery.querySelector("[data-lightbox-img]");
    image.src = link.href;
    image.alt = link.querySelector("img").alt;
    gallery.querySelector("[data-lightbox-caption]").textContent =
      `${link.dataset.caption} · ${photoIndex + 1} of ${photos.length}`;
  };

  document.addEventListener("click", (event) => {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const link = event.target.closest("a[data-video], a[data-full]");
    if (!link) return;
    const dialog = link.hasAttribute("data-video") ? player : gallery;
    if (!dialog?.showModal) return;
    event.preventDefault();
    if (dialog === player) {
      video.poster = link.dataset.poster;
      video.src = link.href;
      player.querySelector("[data-modal-caption]").textContent = link.dataset.label;
      player.showModal();
      video.play().catch(() => { /* Native controls allow manual playback. */ });
    } else {
      showPhoto(photos.indexOf(link));
      gallery.showModal();
    }
  });

  for (const dialog of [player, gallery]) {
    if (!dialog) continue;
    dialog.querySelector("[data-modal-close]").addEventListener("click", () => dialog.close());
    dialog.addEventListener("click", (event) => {
      if (event.target === dialog) dialog.close();
    });
  }
  player?.addEventListener("close", () => {
    video.pause();
    video.removeAttribute("src");
    video.removeAttribute("poster");
    video.load();
  });
  gallery?.querySelector("[data-lightbox-prev]").addEventListener("click", () => showPhoto(photoIndex - 1));
  gallery?.querySelector("[data-lightbox-next]").addEventListener("click", () => showPhoto(photoIndex + 1));
  gallery?.addEventListener("keydown", (event) => {
    if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
      event.preventDefault();
      showPhoto(photoIndex + (event.key === "ArrowRight" ? 1 : -1));
    }
  });
})();
