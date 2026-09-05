(() => {
  "use strict";

  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const isFinePointer = window.matchMedia("(hover: hover) and (pointer: fine)").matches;

  /* ------------------------------------------------------------- 1. Reveal Animations */
  const revealItems = document.querySelectorAll("[data-reveal]");
  document.documentElement.classList.add("js-reveal");

  if (reduceMotion || !("IntersectionObserver" in window)) {
    document.documentElement.classList.add("reveal-done");
    revealItems.forEach((item) => item.classList.add("is-visible"));
  } else {
    const revealObserver = new IntersectionObserver((entries, observer) => {
      entries.forEach((entry) => {
        if (!entry.isIntersecting) return;
        entry.target.classList.add("is-visible");
        observer.unobserve(entry.target);
      });
    }, { threshold: 0.12 });
    revealItems.forEach((item) => revealObserver.observe(item));

    window.setTimeout(() => {
      revealItems.forEach((item) => item.classList.add("is-visible"));
      document.documentElement.classList.add("reveal-done");
    }, 3000);
  }

  /* ------------------------------------------------------------- 2. Animated Stats Counters */
  const counters = document.querySelectorAll("[data-counter]");
  const animateCounter = (element) => {
    const target = Number(element.dataset.counter);
    if (reduceMotion) {
      element.textContent = String(target);
      return;
    }
    const duration = 1600;
    const start = performance.now();
    const tick = (now) => {
      const progress = Math.min((now - start) / duration, 1);
      const eased = 1 - Math.pow(1 - progress, 3);
      element.textContent = String(Math.round(target * eased));
      if (progress < 1) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  };

  if ("IntersectionObserver" in window) {
    const counterObserver = new IntersectionObserver((entries, observer) => {
      entries.forEach((entry) => {
        if (!entry.isIntersecting) return;
        animateCounter(entry.target);
        observer.unobserve(entry.target);
      });
    }, { threshold: 0.6 });
    counters.forEach((counter) => counterObserver.observe(counter));
  } else {
    counters.forEach(animateCounter);
  }

  /* ------------------------------------------------------------- 3. Navigation Spy */
  const sections = [...document.querySelectorAll("main section[id]")];
  const navLinks = [...document.querySelectorAll('.nav-menu a[href^="#"]')];
  if ("IntersectionObserver" in window) {
    const sectionObserver = new IntersectionObserver((entries) => {
      const activeEntry = entries
        .filter((entry) => entry.isIntersecting)
        .sort((a, b) => b.intersectionRatio - a.intersectionRatio)[0];
      if (!activeEntry) return;
      navLinks.forEach((link) => link.toggleAttribute("aria-current", link.getAttribute("href") === `#${activeEntry.target.id}`));
    }, { rootMargin: "-28% 0px -58%", threshold: [0, 0.1] });
    sections.forEach((section) => sectionObserver.observe(section));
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

  /* ------------------------------------------------------------- 5. Acoustic Moodboard Switcher (Act 03) */
  const moodboard = document.querySelector("[data-moodboard]");
  if (moodboard) {
    const moodTabs = [...moodboard.querySelectorAll('[role="tab"]')];
    const moodPanels = [...moodboard.querySelectorAll('[role="tabpanel"]')];

    const switchMood = (tab) => {
      moodTabs.forEach((item) => {
        const isSelected = item === tab;
        item.setAttribute("aria-selected", String(isSelected));
        item.tabIndex = isSelected ? 0 : -1;
      });
      moodPanels.forEach((panel) => {
        const isMatching = panel.id === tab.getAttribute("aria-controls");
        panel.hidden = !isMatching;
        panel.classList.toggle("is-active", isMatching);
      });
    };

    moodTabs.forEach((tab, index) => {
      tab.addEventListener("click", () => switchMood(tab));
      tab.addEventListener("keydown", (event) => {
        if (!["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End"].includes(event.key)) return;
        event.preventDefault();
        const nextIndex = event.key === "Home" ? 0
          : event.key === "End" ? moodTabs.length - 1
          : (index + (["ArrowRight", "ArrowDown"].includes(event.key) ? 1 : -1) + moodTabs.length) % moodTabs.length;
        switchMood(moodTabs[nextIndex]);
        moodTabs[nextIndex].focus();
      });
    });
  }

  /* ------------------------------------------------------------- 6. Story Chapters Sticky Sync (Act 06) */
  const storyCards = [...document.querySelectorAll("[data-story-target]")];
  const storyImages = [...document.querySelectorAll("[data-story-img]")];

  if (storyCards.length && storyImages.length && "IntersectionObserver" in window) {
    const storyObserver = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting && entry.intersectionRatio >= 0.4) {
          const targetId = entry.target.dataset.storyTarget;
          storyCards.forEach((c) => c.classList.toggle("is-active", c === entry.target));
          storyImages.forEach((img) => img.classList.toggle("is-active", img.dataset.storyImg === targetId));
        }
      });
    }, { rootMargin: "-20% 0px -40%", threshold: [0.4] });

    storyCards.forEach((card) => storyObserver.observe(card));
  }

  /* ------------------------------------------------------------- 7. Waveform Scroll Progress Line */
  const waveformBars = [...document.querySelectorAll(".waveform-bar")];
  if (waveformBars.length) {
    const updateWaveform = () => {
      const scrollY = window.scrollY;
      const maxScroll = document.documentElement.scrollHeight - window.innerHeight;
      if (maxScroll <= 0) return;
      const ratio = scrollY / maxScroll;
      const activeCount = Math.ceil(ratio * waveformBars.length);
      waveformBars.forEach((bar, idx) => {
        bar.classList.toggle("is-active", idx < activeCount);
      });
    };
    window.addEventListener("scroll", updateWaveform, { passive: true });
    updateWaveform();
  }

  /* ------------------------------------------------------------- 8. Custom Cursor (Desktop Fine Pointer) */
  const cursor = document.querySelector("[data-cursor]");
  if (cursor && isFinePointer && !reduceMotion) {
    let mouseX = -100;
    let mouseY = -100;
    let currentX = -100;
    let currentY = -100;

    window.addEventListener("pointermove", (event) => {
      mouseX = event.clientX;
      mouseY = event.clientY;
    }, { passive: true });

    const renderCursor = () => {
      currentX += (mouseX - currentX) * 0.2;
      currentY += (mouseY - currentY) * 0.2;
      cursor.style.transform = `translate(${currentX}px, ${currentY}px)`;
      requestAnimationFrame(renderCursor);
    };
    requestAnimationFrame(renderCursor);

    // Contextual cursor states
    document.querySelectorAll("a, button, [role='button']").forEach((el) => {
      el.addEventListener("pointerenter", () => cursor.classList.add("is-hover"));
      el.addEventListener("pointerleave", () => cursor.classList.remove("is-hover"));
    });

    document.querySelectorAll("[data-video], .reel-card").forEach((el) => {
      el.addEventListener("pointerenter", () => {
        cursor.classList.add("is-media");
        cursor.textContent = "PLAY";
      });
      el.addEventListener("pointerleave", () => {
        cursor.classList.remove("is-media");
        cursor.textContent = "";
      });
    });

    document.querySelectorAll("[data-full]").forEach((el) => {
      el.addEventListener("pointerenter", () => {
        cursor.classList.add("is-media");
        cursor.textContent = "VIEW";
      });
      el.addEventListener("pointerleave", () => {
        cursor.classList.remove("is-media");
        cursor.textContent = "";
      });
    });
  }

  /* ------------------------------------------------------------- 9. Magnetic CTA Buttons */
  if (isFinePointer && !reduceMotion) {
    document.querySelectorAll(".btn-magnetic").forEach((btn) => {
      btn.addEventListener("mousemove", (event) => {
        const rect = btn.getBoundingClientRect();
        const x = event.clientX - (rect.left + rect.width / 2);
        const y = event.clientY - (rect.top + rect.height / 2);
        btn.style.transform = `translate(${x * 0.18}px, ${y * 0.18}px)`;
      });
      btn.addEventListener("mouseleave", () => {
        btn.style.transform = "none";
      });
    });
  }

  /* ------------------------------------------------------------- 10. Mobile Sticky Booking Pill */
  const mobilePill = document.querySelector("[data-mobile-pill]");
  const connectSection = document.querySelector("#connect");
  if (mobilePill && connectSection && "IntersectionObserver" in window) {
    const pillObserver = new IntersectionObserver(([entry]) => {
      mobilePill.classList.toggle("is-hidden", entry.isIntersecting);
    }, { rootMargin: "0px", threshold: 0.05 });
    pillObserver.observe(connectSection);
  }

  /* ------------------------------------------------------------- 11. Year Updater */
  const yearEl = document.querySelector("[data-year]");
  if (yearEl) yearEl.textContent = String(new Date().getFullYear());

})();
