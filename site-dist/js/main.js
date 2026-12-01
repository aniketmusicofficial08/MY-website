(() => {
  "use strict";

  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  /* ------------------------------------------------------------- 1. Section reveals

     `js-reveal` is what arms the hidden-then-revealed state in motion.css. It is
     added here, from script, so a page whose JavaScript never runs renders fully
     visible instead of blank. */
  const revealItems = [...document.querySelectorAll("[data-reveal]")];
  document.documentElement.classList.add("js-reveal");

  const showAllReveals = () => {
    document.documentElement.classList.add("reveal-done");
    revealItems.forEach((item) => item.classList.add("is-visible"));
  };

  if (reduceMotion || !("IntersectionObserver" in window)) {
    showAllReveals();
  } else {
    const revealObserver = new IntersectionObserver((entries, observer) => {
      entries.forEach((entry) => {
        if (!entry.isIntersecting) return;
        entry.target.classList.add("is-visible");
        observer.unobserve(entry.target);
      });
    }, { rootMargin: "0px 0px -8% 0px", threshold: 0.05 });

    revealItems.forEach((item) => revealObserver.observe(item));

    /* Safety net: if the observer has not fired within 3s (a broken layout, a
       zero-height container), stop hiding content. */
    window.setTimeout(() => {
      if (revealItems.some((item) => !item.classList.contains("is-visible"))) {
        const stillHidden = revealItems.filter((item) => {
          const rect = item.getBoundingClientRect();
          return !item.classList.contains("is-visible") && rect.top < window.innerHeight;
        });
        stillHidden.forEach((item) => item.classList.add("is-visible"));
      }
    }, 3000);
  }

  /* ------------------------------------------------------------- 2. Hero entrance */
  const arrival = document.querySelector(".arrival");
  if (arrival) {
    // One frame later, so the initial state is painted before the transition runs.
    requestAnimationFrame(() => requestAnimationFrame(() => arrival.classList.add("is-live")));
  }

  /* ------------------------------------------------------------- 3. Current-section spy */
  const sections = [...document.querySelectorAll("main section[id]")];
  const navLinks = [...document.querySelectorAll('.nav-menu a[href^="#"]')];

  if (sections.length && navLinks.length && "IntersectionObserver" in window) {
    const spy = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (!entry.isIntersecting) return;
        navLinks.forEach((link) => {
          const matches = link.getAttribute("href") === `#${entry.target.id}`;
          if (matches) link.setAttribute("aria-current", "true");
          else if (link.getAttribute("aria-current") === "true") link.removeAttribute("aria-current");
        });
      });
    }, { rootMargin: "-45% 0px -50% 0px" });
    sections.forEach((section) => spy.observe(section));
  }

  /* ------------------------------------------------------------- 4. Custom Select (Event Occasion) */
  const customSelect = document.querySelector("[data-custom-select]");
  const selectField = customSelect?.closest(".field");
  const selectTrigger = customSelect?.querySelector(".custom-select__trigger");
  const selectMenu = customSelect?.querySelector(".custom-select__menu");
  const selectLabel = customSelect?.querySelector("#event-type-value");
  const selectValue = customSelect?.querySelector("[data-event-value]");
  const selectOptions = [...(customSelect?.querySelectorAll('[role="option"]') ?? [])];
  let focusedOptionIndex = 0;

  selectOptions.forEach((option, index) => {
    option.id = `event-type-option-${index}`;
  });

  const focusSelectOption = (index) => {
    if (!selectMenu || !selectOptions.length) return;
    focusedOptionIndex = (index + selectOptions.length) % selectOptions.length;
    selectOptions.forEach((option, optionIndex) => option.classList.toggle("is-focused", optionIndex === focusedOptionIndex));
    selectMenu.setAttribute("aria-activedescendant", selectOptions[focusedOptionIndex].id);
    selectOptions[focusedOptionIndex].scrollIntoView({ block: "nearest" });
  };

  const setSelectOpen = (open, focusMenu = false) => {
    if (!selectTrigger || !selectMenu) return;
    selectTrigger.setAttribute("aria-expanded", String(open));
    selectMenu.hidden = !open;
    selectField?.classList.toggle("is-open", open);
    if (open) {
      const selectedIndex = Math.max(selectOptions.findIndex((option) => option.getAttribute("aria-selected") === "true"), 0);
      focusSelectOption(selectedIndex);
      if (focusMenu) selectMenu.focus();
    }
  };

  const chooseSelectOption = (option) => {
    if (!selectLabel || !selectValue || !selectTrigger) return;
    selectOptions.forEach((item) => item.setAttribute("aria-selected", String(item === option)));
    selectLabel.textContent = option.textContent.trim();
    selectValue.value = option.dataset.value ?? "";
    selectTrigger.removeAttribute("aria-invalid");
    setSelectOpen(false);
    selectTrigger.focus();
    selectValue.dispatchEvent(new Event("input", { bubbles: true }));
    selectValue.dispatchEvent(new Event("change", { bubbles: true }));
  };

  selectTrigger?.addEventListener("click", () => {
    setSelectOpen(selectTrigger.getAttribute("aria-expanded") !== "true", true);
  });

  selectTrigger?.addEventListener("keydown", (event) => {
    if (["Enter", " ", "ArrowDown", "ArrowUp"].includes(event.key)) {
      event.preventDefault();
      setSelectOpen(true, true);
      if (event.key === "ArrowDown") focusSelectOption(focusedOptionIndex + 1);
      if (event.key === "ArrowUp") focusSelectOption(focusedOptionIndex - 1);
    }
  });

  selectMenu?.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      event.preventDefault();
      setSelectOpen(false);
      selectTrigger?.focus();
      return;
    }
    if (["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) {
      event.preventDefault();
      if (event.key === "ArrowDown") focusSelectOption(focusedOptionIndex + 1);
      if (event.key === "ArrowUp") focusSelectOption(focusedOptionIndex - 1);
      if (event.key === "Home") focusSelectOption(0);
      if (event.key === "End") focusSelectOption(selectOptions.length - 1);
      return;
    }
    if (["Enter", " "].includes(event.key)) {
      event.preventDefault();
      chooseSelectOption(selectOptions[focusedOptionIndex]);
    }
  });

  selectOptions.forEach((option, index) => {
    option.addEventListener("pointermove", () => focusSelectOption(index));
    option.addEventListener("click", () => chooseSelectOption(option));
  });

  document.addEventListener("pointerdown", (event) => {
    if (customSelect && !customSelect.contains(event.target)) setSelectOpen(false);
  });

  /* ------------------------------------------------------------- 5. Scroll ruler

     A 2px reading-progress rule across the top of the viewport. It writes one
     custom property on one element and is throttled to the frame rate, so it
     costs a single style recalculation per frame at most. */
  const ruler = document.querySelector("[data-scroll-ruler]");
  if (ruler && !reduceMotion) {
    let ticking = false;

    const paint = () => {
      const doc = document.documentElement;
      const max = doc.scrollHeight - window.innerHeight;
      const pct = max > 0 ? Math.min(100, Math.max(0, (window.scrollY / max) * 100)) : 0;
      ruler.style.setProperty("--progress", `${pct.toFixed(2)}%`);
      ticking = false;
    };

    const onScroll = () => {
      if (ticking) return;
      ticking = true;
      requestAnimationFrame(paint);
    };

    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll, { passive: true });
    paint();
  } else if (ruler) {
    ruler.hidden = true;
  }

  /* ------------------------------------------------------------- 6. Mobile booking pill

     Shown only while browsing mid-page — hidden on both the hero and the
     booking desk so it never covers hero buttons or form fields. */
  const pill = document.querySelector("[data-mobile-pill]");
  const connect = document.querySelector("#connect");
  const heroSection = document.querySelector("#home");
  if (pill && connect && "IntersectionObserver" in window) {
    let connectVisible = false;
    let heroVisible = Boolean(heroSection);
    const syncPill = () => pill.classList.toggle("is-hidden", heroVisible || connectVisible);
    const pillObserver = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (entry.target === connect) connectVisible = entry.isIntersecting;
        if (entry.target === heroSection) heroVisible = entry.isIntersecting;
      });
      syncPill();
    }, { threshold: 0.08 });
    pillObserver.observe(connect);
    if (heroSection) pillObserver.observe(heroSection);
    syncPill();
  }

  /* ------------------------------------------------------------- 7. Footer year */
  const year = document.querySelector("[data-year]");
  if (year) year.textContent = String(new Date().getFullYear());
})();
