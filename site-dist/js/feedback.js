/* Customer stories progressive enhancement: the initial HTML already
 * renders the verified clips so crawlers and no-JS browsers see every title,
 * poster and direct video link immediately. */
(() => {
  "use strict";

  const grid = document.querySelector("[data-feedback-grid]");
  const emptyState = document.querySelector("[data-feedback-empty]");
  if (!grid) return;

  if (grid.children.length > 0) {
    if (emptyState) emptyState.hidden = true;
    return;
  }

  const stories = [
    {
      title: "Wedding celebration",
      video: "assets/feedback/videos/customer-feedback-01.mp4",
      poster: "assets/feedback/posters/customer-feedback-01.webp",
    },
    {
      title: "Family celebration",
      video: "assets/feedback/videos/customer-feedback-02.mp4",
      poster: "assets/feedback/posters/customer-feedback-02.webp",
    },
    {
      title: "Concert guest",
      video: "assets/feedback/videos/customer-feedback-03.mp4",
      poster: "assets/feedback/posters/customer-feedback-03.webp",
    },
  ];

  if (!stories.length) {
    if (emptyState) emptyState.hidden = false;
    return;
  }

  const fragment = document.createDocumentFragment();
  stories.forEach((story, index) => {
    const number = String(index + 1).padStart(2, "0");
    const article = document.createElement("article");
    const indexLabel = document.createElement("span");
    const link = document.createElement("a");
    const poster = document.createElement("img");
    const playMark = document.createElement("span");
    const meta = document.createElement("span");
    const metaInner = document.createElement("span");
    const title = document.createElement("h3");
    const cta = document.createElement("span");

    article.className = "feedback-video-card";
    indexLabel.className = "feedback-video-card__index";
    indexLabel.textContent = number;
    link.className = "media-button";
    link.href = story.video;
    link.dataset.video = story.video;
    link.dataset.poster = story.poster;
    link.dataset.label = story.title;
    link.setAttribute("aria-label", `Play video: ${story.title}`);
    poster.src = story.poster;
    poster.alt = `${story.title} customer feedback video poster`;
    poster.width = 720;
    poster.height = 1280;
    poster.loading = "lazy";
    poster.decoding = "async";
    playMark.className = "play-mark";
    playMark.setAttribute("aria-hidden", "true");
    playMark.textContent = "▶";
    meta.className = "feedback-video-card__meta";
    title.textContent = story.title;
    cta.className = "feedback-video-card__cta";
    cta.textContent = "Watch story →";

    metaInner.append(title, cta);
    meta.append(metaInner);
    link.append(poster, playMark, meta);
    article.append(indexLabel, link);
    fragment.append(article);
  });
  grid.append(fragment);
})();
