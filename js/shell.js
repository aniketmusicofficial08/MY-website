(() => {
  "use strict";

  const body = document.body;
  const header = document.querySelector("[data-header]");
  const navToggle = document.querySelector(".nav-toggle");
  const navMenu = document.querySelector(".nav-menu");
  const mobileQuery = window.matchMedia("(max-width: 840px)");
  const background = [...body.children].filter((element) => element !== header);
  const fallbackFocusables = [];
  let menuTrigger = null;

  const menuFocusables = () => {
    if (!navMenu || !navToggle) return [];
    return [navToggle, ...navMenu.querySelectorAll('a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])')]
      .filter((element) => element.getClientRects().length);
  };

  const setBackgroundInert = (inert) => {
    if ("inert" in HTMLElement.prototype) {
      background.forEach((element) => { element.inert = inert; });
      return;
    }

    if (inert) {
      background.forEach((element) => {
        element.querySelectorAll('a[href], button, input, textarea, select, [tabindex]').forEach((control) => {
          fallbackFocusables.push({ control, tabindex: control.getAttribute("tabindex") });
          control.setAttribute("tabindex", "-1");
        });
      });
      return;
    }

    fallbackFocusables.splice(0).forEach(({ control, tabindex }) => {
      if (tabindex === null) control.removeAttribute("tabindex");
      else control.setAttribute("tabindex", tabindex);
    });
  };

  const setMenu = (open, { restoreFocus = true } = {}) => {
    if (!navToggle || !navMenu) return;
    const shouldOpen = Boolean(open && mobileQuery.matches);

    if (shouldOpen) menuTrigger = document.activeElement instanceof HTMLElement ? document.activeElement : navToggle;
    navToggle.setAttribute("aria-expanded", String(shouldOpen));
    navToggle.setAttribute("aria-label", shouldOpen ? "Close navigation menu" : "Open navigation menu");
    navMenu.classList.toggle("is-open", shouldOpen);
    navMenu.toggleAttribute("role", shouldOpen);
    if (shouldOpen) {
      navMenu.setAttribute("role", "dialog");
      navMenu.setAttribute("aria-modal", "true");
      navMenu.setAttribute("aria-label", "Primary navigation menu");
    } else {
      navMenu.removeAttribute("role");
      navMenu.removeAttribute("aria-modal");
      navMenu.removeAttribute("aria-label");
    }
    body.classList.toggle("menu-open", shouldOpen);
    setBackgroundInert(shouldOpen);

    if (shouldOpen) {
      navToggle.focus();
    } else if (restoreFocus && menuTrigger?.isConnected && mobileQuery.matches) {
      menuTrigger.focus();
    }
  };

  navToggle?.addEventListener("click", () => {
    setMenu(navToggle.getAttribute("aria-expanded") !== "true");
  });

  navMenu?.querySelectorAll("a").forEach((link) => {
    link.addEventListener("click", () => setMenu(false, { restoreFocus: false }));
  });

  document.addEventListener("keydown", (event) => {
    if (navToggle?.getAttribute("aria-expanded") !== "true") return;

    if (event.key === "Escape") {
      event.preventDefault();
      setMenu(false);
      return;
    }

    if (event.key !== "Tab") return;
    const focusables = menuFocusables();
    if (!focusables.length) return;
    event.preventDefault();
    const activeIndex = Math.max(focusables.indexOf(document.activeElement), 0);
    const nextIndex = event.shiftKey
      ? (activeIndex - 1 + focusables.length) % focusables.length
      : (activeIndex + 1) % focusables.length;
    focusables[nextIndex].focus();
  });

  mobileQuery.addEventListener("change", (event) => {
    if (!event.matches) setMenu(false, { restoreFocus: false });
  });

  if (header && "IntersectionObserver" in window) {
    // The homepage arrival section is `.arrival`; the two secondary pages still use
    // `.hero`. Without both, the header never gains `is-scrolled`, so it stays
    // transparent with ivory text over the ivory chapters - unreadable.
    const marker = document.querySelector(".hero, .arrival");
    if (marker) {
      const observer = new IntersectionObserver(([entry]) => {
        header.classList.toggle("is-scrolled", !entry.isIntersecting);
      }, { rootMargin: "-72px 0px 0px", threshold: 0 });
      observer.observe(marker);
    }
  }
})();
