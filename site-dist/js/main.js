import { MOODS } from "./catalog.js";

function initMobileDrawer() {
  const openBtn = document.querySelector("[data-menu-open]");
  const drawer = document.querySelector("[data-mobile-drawer]");
  if (!openBtn || !drawer) return;

  const closeBtns = drawer.querySelectorAll("[data-menu-close]");
  const navLinks = drawer.querySelectorAll("a");
  const desktop = window.matchMedia("(min-width: 960px)");
  let previousOverflow = "";
  let background = [];
  const focusable = () => Array.from(
    drawer.querySelectorAll('a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])'),
  ).filter((el) => el.getClientRects().length);

  const setOpen = (isOpen, focusTarget = openBtn) => {
    if (drawer.hidden === !isOpen) return;
    drawer.hidden = !isOpen;
    openBtn.setAttribute("aria-expanded", String(isOpen));
    if (isOpen) {
      previousOverflow = document.body.style.overflow;
      background = Array.from(document.body.children)
        .filter((el) => el !== drawer)
        .map((el) => [el, el.inert]);
      background.forEach(([el]) => { el.inert = true; });
      document.body.style.overflow = "hidden";
      focusable()[0]?.focus();
    } else {
      background.forEach(([el, inert]) => { el.inert = inert; });
      background = [];
      document.body.style.overflow = previousOverflow;
      focusTarget.focus();
    }
  };

  openBtn.addEventListener("click", () => setOpen(drawer.hidden));
  closeBtns.forEach((btn) => btn.addEventListener("click", () => setOpen(false)));
  navLinks.forEach((link) => link.addEventListener("click", () => setOpen(false)));
  drawer.addEventListener("click", (e) => {
    if (e.target === drawer) setOpen(false);
  });
  document.addEventListener("keydown", (e) => {
    if (drawer.hidden) return;
    if (e.key === "Escape") setOpen(false);
    if (e.key !== "Tab") return;
    const items = focusable();
    const first = items[0];
    const last = items.at(-1);
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last?.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first?.focus();
    }
  });
  desktop.addEventListener("change", (e) => {
    if (e.matches) setOpen(false, document.querySelector(".top-nav a") || openBtn);
  });
}

function playMoodChord(freqs) {
  const AudioCtx = window.AudioContext || window.webkitAudioContext;
  if (!AudioCtx || !Array.isArray(freqs) || !freqs.length) return;

  try {
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    const master = ctx.createGain();
    master.gain.setValueAtTime(0.001, now);
    master.gain.exponentialRampToValueAtTime(0.11, now + 0.08);
    master.gain.exponentialRampToValueAtTime(0.0008, now + 1.9);
    master.connect(ctx.destination);

    freqs.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const noteGain = ctx.createGain();
      osc.type = idx % 2 === 0 ? "triangle" : "sine";
      osc.frequency.setValueAtTime(freq, now + idx * 0.075);

      noteGain.gain.setValueAtTime(0.001, now + idx * 0.075);
      noteGain.gain.exponentialRampToValueAtTime(0.35 / freqs.length, now + idx * 0.075 + 0.05);
      noteGain.gain.exponentialRampToValueAtTime(0.001, now + 1.85);

      osc.connect(noteGain);
      noteGain.connect(master);
      osc.start(now + idx * 0.075);
      osc.stop(now + 1.95);
    });

    setTimeout(() => {
      ctx.close().catch(() => {});
    }, 2200);
  } catch {
    // Ignore blocked audio contexts
  }
}

function initMoodPlayer() {
  const tabsWrap = document.querySelector("[data-mood-tabs]");
  const visualImg = document.querySelector("[data-mood-image]");
  const trackEl = document.querySelector("[data-mood-track-label]");
  const eyebrowEl = document.querySelector("[data-mood-eyebrow]");
  const titleEl = document.querySelector("[data-mood-title]");
  const descEl = document.querySelector("[data-mood-desc]");
  const chordBtn = document.querySelector("[data-play-chord]");
  if (!tabsWrap || !visualImg || !titleEl || !descEl) return;

  const buttons = Array.from(tabsWrap.querySelectorAll("[data-mood]"));
  let currentMood = "soulful";

  const applyMood = (moodKey) => {
    const data = MOODS[moodKey];
    if (!data) return;
    currentMood = moodKey;

    buttons.forEach((btn) => {
      const active = btn.dataset.mood === moodKey;
      btn.classList.toggle("is-active", active);
      btn.setAttribute("aria-pressed", String(active));
    });

    if (eyebrowEl) eyebrowEl.textContent = data.eyebrow;
    titleEl.textContent = data.title;
    descEl.textContent = data.desc;
    if (trackEl) trackEl.textContent = data.track;
    visualImg.src = data.image;
    visualImg.alt = data.alt;
  };

  buttons.forEach((btn) => {
    btn.addEventListener("click", () => {
      applyMood(btn.dataset.mood);
    });
  });

  if (chordBtn) {
    chordBtn.addEventListener("click", () => {
      const data = MOODS[currentMood];
      if (data?.chordFreqs) playMoodChord(data.chordFreqs);
    });
  }

  applyMood("soulful");
}

function initScrollMeter() {
  const meter = document.querySelector("[data-scroll-meter]");
  if (!meter) return;

  let ticking = false;
  const update = () => {
    const doc = document.documentElement;
    const max = Math.max(doc.scrollHeight - window.innerHeight, 1);
    const progress = Math.min(Math.max(window.scrollY / max, 0), 1);
    meter.style.transform = `scaleX(${progress})`;
    ticking = false;
  };

  window.addEventListener(
    "scroll",
    () => {
      if (!ticking) {
        ticking = true;
        window.requestAnimationFrame(update);
      }
    },
    { passive: true },
  );
  update();
}

function initEventPreselect() {
  const links = document.querySelectorAll("[data-select-event]");
  if (!links.length) return;

  links.forEach((link) => {
    link.addEventListener("click", () => {
      const val = link.dataset.selectEvent;
      if (!val) return;
      const option = document.querySelector(`[data-event-option][data-value="${val}"]`);
      if (option) option.click();
    });
  });
}

function initBottomNavHighlight() {
  const bottomLinks = Array.from(document.querySelectorAll(".bottom-nav a[data-section]"));
  if (!bottomLinks.length || !("IntersectionObserver" in window)) return;

  const targets = bottomLinks
    .map((a) => ({ link: a, el: document.getElementById(a.dataset.section) }))
    .filter((entry) => entry.el);

  if (!targets.length) return;

  const observer = new IntersectionObserver(
    (entries) => {
      const visible = entries
        .filter((e) => e.isIntersecting)
        .sort((a, b) => b.intersectionRatio - a.intersectionRatio)[0];
      if (!visible) return;
      const id = visible.target.id;
      bottomLinks.forEach((link) => {
        link.classList.toggle("is-active", link.dataset.section === id);
      });
    },
    { rootMargin: "-25% 0px -55% 0px", threshold: [0.1, 0.4] },
  );

  targets.forEach(({ el }) => observer.observe(el));
}

document.addEventListener("DOMContentLoaded", () => {
  initMobileDrawer();
  initMoodPlayer();
  initScrollMeter();
  initEventPreselect();
  initBottomNavHighlight();
});
