(() => {
  "use strict";

  const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const videoModal = document.querySelector("[data-video-modal]");
  const video = videoModal?.querySelector("[data-modal-video]");
  const videoCaption = videoModal?.querySelector("[data-modal-caption]");
  const lightbox = document.querySelector("[data-lightbox]");
  const lightboxImage = lightbox?.querySelector("[data-lightbox-img]");
  const lightboxCaption = lightbox?.querySelector("[data-lightbox-caption]");
  const shots = [...document.querySelectorAll("[data-full]")];
  let activeShots = shots;
  let shotIndex = 0;
  let lastFocused = null;

  const focusables = (root) => [...root.querySelectorAll('button,[href],video,[tabindex]:not([tabindex="-1"])')]
    .filter((element) => !element.hidden && element.offsetParent !== null);

  const setBackgroundInert = (inert) => {
    document.querySelectorAll("header, main, footer").forEach((element) => {
      if (inert) element.setAttribute("inert", "");
      else element.removeAttribute("inert");
    });
  };

  const openModal = (modal, trigger) => {
    lastFocused = trigger;
    modal.hidden = false;
    document.body.classList.add("is-locked");
    setBackgroundInert(true);
    focusables(modal)[0]?.focus();
  };

  const closeModal = (modal) => {
    modal.hidden = true;
    document.body.classList.remove("is-locked");
    setBackgroundInert(false);
    lastFocused?.focus();
  };

  const closeVideo = () => {
    if (!videoModal || !video) return;
    video.pause();
    video.removeAttribute("src");
    video.removeAttribute("poster");
    video.load();
    closeModal(videoModal);
  };

  document.querySelectorAll("[data-video]").forEach((trigger) => {
    trigger.addEventListener("click", (event) => {
      if (!videoModal || !video) return;
      event.preventDefault();
      video.src = trigger.dataset.video || "";
      video.poster = trigger.dataset.poster || "";
      if (videoCaption) videoCaption.textContent = trigger.dataset.label || "Performance video";
      openModal(videoModal, trigger);
      video.focus();
      video.play().catch(() => {});
    });
  });

  const showShot = (index) => {
    if (!activeShots.length || !lightboxImage) return;
    shotIndex = (index + activeShots.length) % activeShots.length;
    const shot = activeShots[shotIndex];
    lightboxImage.src = shot.dataset.full || "";
    lightboxImage.alt = shot.querySelector("img")?.alt || "Performance photograph";
    if (lightboxCaption) lightboxCaption.textContent = `${shot.dataset.caption || ""} — ${shotIndex + 1} of ${activeShots.length}`;
  };

  shots.forEach((shot) => shot.addEventListener("click", () => {
    if (!lightbox) return;
    const group = shot.dataset.galleryGroup;
    activeShots = group ? shots.filter((item) => item.dataset.galleryGroup === group) : shots;
    showShot(activeShots.indexOf(shot));
    openModal(lightbox, shot);
  }));

  lightbox?.querySelector("[data-lightbox-prev]")?.addEventListener("click", () => showShot(shotIndex - 1));
  lightbox?.querySelector("[data-lightbox-next]")?.addEventListener("click", () => showShot(shotIndex + 1));

  document.querySelectorAll("[data-modal-close]").forEach((button) => button.addEventListener("click", () => {
    const modal = button.closest(".media-modal");
    if (modal === videoModal) closeVideo();
    else if (modal) closeModal(modal);
  }));

  document.querySelectorAll(".media-modal").forEach((modal) => modal.addEventListener("pointerdown", (event) => {
    if (event.target !== modal) return;
    if (modal === videoModal) closeVideo();
    else closeModal(modal);
  }));

  document.addEventListener("keydown", (event) => {
    const modal = [videoModal, lightbox].find((item) => item && !item.hidden);
    if (!modal) return;
    if (event.key === "Escape") {
      event.preventDefault();
      if (modal === videoModal) closeVideo();
      else closeModal(modal);
      return;
    }
    if (modal === lightbox && event.key === "ArrowLeft") showShot(shotIndex - 1);
    if (modal === lightbox && event.key === "ArrowRight") showShot(shotIndex + 1);
    if (event.key !== "Tab") return;
    const items = focusables(modal);
    if (!items.length) return;
    if (event.shiftKey && document.activeElement === items[0]) { event.preventDefault(); items.at(-1)?.focus(); }
    if (!event.shiftKey && document.activeElement === items.at(-1)) { event.preventDefault(); items[0].focus(); }
  });

  /* Rails are matched to their controls by name, not by "the first button in the
     enclosing section". The performances section holds four rails, so a positional
     lookup would wire every one of them to the first pair of arrows. */
  document.querySelectorAll("[data-performance-rail]").forEach((rail) => {
    const name = rail.dataset.performanceRail;
    const scope = name ? document : rail.closest("section") ?? document;
    const previous = scope.querySelector(name ? `[data-rail-prev="${name}"]` : "[data-rail-prev]");
    const next = scope.querySelector(name ? `[data-rail-next="${name}"]` : "[data-rail-next]");

    const move = (direction) => rail.scrollBy({
      left: direction * rail.clientWidth * 0.82,
      behavior: reduceMotion ? "auto" : "smooth",
    });

    /* An arrow that cannot move anything is disabled rather than left looking
       live: a control must not pretend to work. */
    const syncEnds = () => {
      const max = rail.scrollWidth - rail.clientWidth;
      if (previous) previous.disabled = rail.scrollLeft <= 1;
      if (next) next.disabled = rail.scrollLeft >= max - 1;
    };

    previous?.addEventListener("click", () => move(-1));
    next?.addEventListener("click", () => move(1));
    rail.addEventListener("scroll", syncEnds, { passive: true });
    window.addEventListener("resize", syncEnds, { passive: true });

    rail.addEventListener("keydown", (event) => {
      if (event.key === "ArrowLeft") { event.preventDefault(); move(-1); }
      if (event.key === "ArrowRight") { event.preventDefault(); move(1); }
      if (event.key === "Home") { event.preventDefault(); rail.scrollTo({ left: 0, behavior: reduceMotion ? "auto" : "smooth" }); }
      if (event.key === "End") { event.preventDefault(); rail.scrollTo({ left: rail.scrollWidth, behavior: reduceMotion ? "auto" : "smooth" }); }
    });

    syncEnds();
  });
})();
