(() => {
  "use strict";

  const motionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
  if (!motionQuery.matches) document.documentElement.classList.add("has-motion");

  const syncMotionPreference = (event) => {
    document.documentElement.classList.toggle("has-motion", !event.matches);
  };

  motionQuery.addEventListener("change", syncMotionPreference);
})();
