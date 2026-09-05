(() => {
  "use strict";

  const stories = [
    {
      video: "assets/feedback/videos/customer-feedback-01.mp4",
      poster: "assets/feedback/posters/customer-feedback-01.webp",
    },
    {
      video: "assets/feedback/videos/customer-feedback-02.mp4",
      poster: "assets/feedback/posters/customer-feedback-02.webp",
    },
    {
      video: "assets/feedback/videos/customer-feedback-03.mp4",
      poster: "assets/feedback/posters/customer-feedback-03.webp",
    },
  ];

  const grid = document.querySelector("[data-feedback-grid]");
  const emptyState = document.querySelector("[data-feedback-empty]");
  if (!grid) return;

  if (!stories.length) {
    if (emptyState) emptyState.hidden = false;
    return;
  }

  const fragment = document.createDocumentFragment();
  stories.forEach((story, index) => {
    const number = String(index + 1).padStart(2, "0");
    const article = document.createElement("article");
    const indexLabel = document.createElement("span");
    const button = document.createElement("button");
    const poster = document.createElement("img");
    const meta = document.createElement("span");
    const title = document.createElement("h3");
    const playMark = document.createElement("span");

    article.className = "feedback-video-card";
    indexLabel.className = "feedback-video-card__index";
    indexLabel.textContent = number;
    button.className = "media-button";
    button.type = "button";
    button.dataset.video = story.video;
    button.dataset.poster = story.poster;
    button.dataset.label = `Customer feedback story ${number}`;
    button.setAttribute("aria-label", `Play customer feedback story ${number}`);
    poster.src = story.poster;
    poster.alt = `Customer feedback video poster ${number}`;
    // Intrinsic size of the supplied posters. Without it the card reserves no
    // space and the grid shifts as each frame decodes.
    poster.width = 720;
    poster.height = 1280;
    poster.loading = "lazy";
    poster.decoding = "async";
    meta.className = "feedback-video-card__meta";
    title.textContent = "Real moment";
    playMark.className = "play-mark";
    playMark.setAttribute("aria-hidden", "true");
    playMark.textContent = "▶";

    meta.append(title, playMark);
    button.append(poster, meta);
    article.append(indexLabel, button);
    fragment.append(article);
  });
  grid.append(fragment);
})();
