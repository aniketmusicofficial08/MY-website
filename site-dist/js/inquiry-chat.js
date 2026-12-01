/* Booking & Event Inquiry AI Assistant
 * Zero innerHTML, zero inline styles, read-only public availability lookups,
 * and one-click handoff into the Event Planning Desk form.
 */
(() => {
  "use strict";

  const DRAFT_STORAGE_KEY = "apb_inquiry_draft";
  const MONTHS = ["January", "February", "March", "April", "May", "June",
    "July", "August", "September", "October", "November", "December"];
  const MONTH_INDEX = new Map([
    ["jan", 0], ["january", 0], ["feb", 1], ["february", 1], ["mar", 2], ["march", 2],
    ["apr", 3], ["april", 3], ["may", 4], ["jun", 5], ["june", 5], ["jul", 6], ["july", 6],
    ["aug", 7], ["august", 7], ["sep", 8], ["sept", 8], ["september", 8],
    ["oct", 9], ["october", 9], ["nov", 10], ["november", 10], ["dec", 11], ["december", 11],
  ]);

  const OCCASION_RULES = [
    ["Garba Night", /\b(garba|navratri|raas|dandiya)\b/i],
    ["Weddings", /\b(wedding|sangeet|phera|pheras|baraat|varmala|reception|haldi|mehndi|mehendi|engagement|roka)\b/i],
    ["Corporate Events", /\b(corporate|company|gala|conference|annual day|offsite|awards|office)\b/i],
    ["Private Parties", /\b(private party|private parties|house party|dinner|get together|cocktail|intimate)\b/i],
    ["Birthdays", /\b(birthday|bday|50th|40th|25th)\b/i],
    ["Anniversaries", /\b(anniversary|silver jubilee|golden jubilee)\b/i],
    ["Housewarming Ceremonies", /\b(housewarming|griha pravesh|vastu|new home)\b/i],
    ["Clubs", /\b(club|lounge|gymkhana|pub|nightlife|concert)\b/i],
    ["Cultural Events", /\b(cultural|festival|bhajan|sandhya|temple|community|college|fest)\b/i],
    ["Special Celebrations", /\b(celebration|celebrations|special occasion|milestone)\b/i],
  ];

  const KNOWN_CITIES = [
    "Ahmedabad", "Gandhinagar", "Vadodara", "Baroda", "Surat", "Rajkot",
    "Udaipur", "Jaipur", "Jodhpur", "Mumbai", "Pune", "Delhi", "New Delhi",
    "Goa", "Indore", "Bhavnagar", "Jamnagar", "Anand", "Kutch", "Bhuj",
  ];

  const QUICK_PROMPTS = [
    "Check date availability",
    "Wedding & Sangeet",
    "Repertoire & songs",
    "Pricing & quote",
  ];

  const cfg = window.SUPABASE_CONFIG || null;
  const draft = { eventType: "", eventDate: "", location: "", message: "" };
  const availabilityCache = new Map();
  let serverToday = "";

  const pad = (n) => String(n).padStart(2, "0");
  const localToday = () => {
    const d = new Date();
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  };
  const validIso = (iso) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return false;
    const d = new Date(`${iso}T00:00:00Z`);
    return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === iso;
  };
  const addDaysIso = (iso, days) => {
    const d = new Date(`${iso}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() + days);
    return d.toISOString().slice(0, 10);
  };
  const formatDate = (iso) => {
    if (!validIso(iso)) return iso;
    const [y, m, d] = iso.split("-").map(Number);
    return `${d} ${MONTHS[m - 1]} ${y}`;
  };

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  /* -------------------------------------------------------------------- UI */

  const root = el("aside", "inquiry-chat");
  root.setAttribute("aria-label", "Booking assistant");

  const launcher = el("button", "inquiry-chat__launcher");
  launcher.type = "button";
  launcher.setAttribute("aria-expanded", "false");
  launcher.setAttribute("aria-controls", "inquiry-chat-panel");
  launcher.append(el("span", "inquiry-chat__dot"), el("span", "", "Booking Assistant"));

  const panel = el("section", "inquiry-chat__panel");
  panel.id = "inquiry-chat-panel";
  panel.setAttribute("role", "dialog");
  panel.setAttribute("aria-modal", "false");
  panel.setAttribute("aria-labelledby", "inquiry-chat-heading");
  panel.hidden = true;

  const head = el("header", "inquiry-chat__head");
  const titleWrap = el("div", "inquiry-chat__title-wrap");
  titleWrap.append(el("p", "inquiry-chat__eyebrow", "Aniket Patel & Band"));
  const heading = el("h2", "inquiry-chat__title", "Ask About Bookings");
  heading.id = "inquiry-chat-heading";
  titleWrap.append(heading);

  const headActions = el("div", "inquiry-chat__head-actions");
  const resetBtn = el("button", "inquiry-chat__icon-btn", "New");
  resetBtn.type = "button";
  resetBtn.setAttribute("aria-label", "Start a new chat");
  const closeBtn = el("button", "inquiry-chat__icon-btn", "✕");
  closeBtn.type = "button";
  closeBtn.setAttribute("aria-label", "Close booking assistant");
  headActions.append(resetBtn, closeBtn);
  head.append(titleWrap, headActions);

  const log = el("div", "inquiry-chat__log");
  log.setAttribute("role", "log");
  log.setAttribute("aria-live", "polite");

  const chipsBar = el("div", "inquiry-chat__chips");

  const draftBar = el("div", "inquiry-chat__draft");
  draftBar.hidden = true;
  const draftText = el("span", "inquiry-chat__draft-text");
  const draftBtn = el("button", "inquiry-chat__draft-btn", "Fill Booking Form ↗");
  draftBtn.type = "button";
  draftBar.append(draftText, draftBtn);

  const form = el("form", "inquiry-chat__form");
  const input = el("input", "inquiry-chat__input");
  input.type = "text";
  input.maxLength = 400;
  input.placeholder = "Ask about a date, wedding, city, songs…";
  input.setAttribute("aria-label", "Message booking assistant");
  const sendBtn = el("button", "inquiry-chat__send", "Ask");
  sendBtn.type = "submit";
  form.append(input, sendBtn);

  panel.append(head, log, chipsBar, draftBar, form);
  root.append(launcher, panel);
  document.body.append(root);

  /* --------------------------------------------------------------- helpers */

  function refreshDraftBar() {
    const parts = [
      draft.eventType,
      draft.eventDate ? formatDate(draft.eventDate) : "",
      draft.location,
    ].filter(Boolean);
    if (!parts.length) {
      draftBar.hidden = true;
      draftText.textContent = "";
      return;
    }
    draftText.textContent = `Draft: ${parts.join(" · ")}`;
    draftBar.hidden = false;
  }

  function addMessage(sender, text, { actionChips = [], links = [] } = {}) {
    const item = el("div", `inquiry-msg inquiry-msg--${sender}`);
    const copy = el("span", "", text);
    item.append(copy);

    if (actionChips.length || links.length) {
      const bar = el("div", "inquiry-msg__links");
      actionChips.forEach(({ label, query }) => {
        const chip = el("button", "inquiry-msg__chip", label);
        chip.type = "button";
        chip.addEventListener("click", () => handleQuery(query || label));
        bar.append(chip);
      });
      links.forEach(({ label, href, external }) => {
        const anchor = el("a", "inquiry-msg__chip", label);
        anchor.href = href;
        if (external) {
          anchor.target = "_blank";
          anchor.rel = "noopener noreferrer";
        }
        bar.append(anchor);
      });
      item.append(bar);
    }

    log.append(item);
    log.scrollTop = log.scrollHeight;
  }

  function renderQuickPrompts(items) {
    chipsBar.replaceChildren(
      ...items.map((text) => {
        const chip = el("button", "inquiry-chat__chip", text);
        chip.type = "button";
        chip.addEventListener("click", () => handleQuery(text));
        return chip;
      }),
    );
  }

  function extractEventType(text) {
    for (const [type, pattern] of OCCASION_RULES) {
      if (pattern.test(text)) return type;
    }
    return "";
  }

  function extractLocation(text) {
    for (const city of KNOWN_CITIES) {
      if (new RegExp(`\\b${city}\\b`, "i").test(text)) return city;
    }
    const match = text.match(/\b(?:in|at|venue)\s+([A-Z][A-Za-z]+(?:\s+[A-Z][A-Za-z]+)?)/);
    if (match) {
      const phrase = match[1].trim();
      const firstWord = phrase.split(/\s+/)[0].toLowerCase();
      if (!MONTH_INDEX.has(phrase.toLowerCase()) && !MONTH_INDEX.has(firstWord)) return phrase;
    }
    return "";
  }

  function buildIsoFromParts(year, monthIdx, day) {
    const iso = `${year}-${pad(monthIdx + 1)}-${pad(day)}`;
    return validIso(iso) ? iso : "";
  }

  function extractDate(text) {
    const today = serverToday || localToday();
    const [ty, tm, td] = today.split("-").map(Number);

    if (/\btoday\b/i.test(text)) return today;
    if (/\btomorrow\b/i.test(text)) return addDaysIso(today, 1);

    const isoMatch = text.match(/\b(20\d{2})-(\d{1,2})-(\d{1,2})\b/);
    if (isoMatch) {
      return buildIsoFromParts(Number(isoMatch[1]), Number(isoMatch[2]) - 1, Number(isoMatch[3]));
    }

    const dmyMatch = text.match(/\b(\d{1,2})[\/-](\d{1,2})[\/-](20\d{2})\b/);
    if (dmyMatch) {
      return buildIsoFromParts(Number(dmyMatch[3]), Number(dmyMatch[2]) - 1, Number(dmyMatch[1]));
    }

    const dMonMatch = text.match(/\b(\d{1,2})(?:st|nd|rd|th)?\s+(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)(?:\s*,?\s*(20\d{2}))?\b/i);
    if (dMonMatch) {
      const mIdx = MONTH_INDEX.get(dMonMatch[2].toLowerCase());
      const day = Number(dMonMatch[1]);
      let year = dMonMatch[3] ? Number(dMonMatch[3]) : ty;
      let candidate = buildIsoFromParts(year, mIdx, day);
      if (!dMonMatch[3] && candidate && candidate < today) {
        candidate = buildIsoFromParts(year + 1, mIdx, day);
      }
      return candidate;
    }

    const monDMatch = text.match(/\b(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\s+(\d{1,2})(?:st|nd|rd|th)?(?:\s*,?\s*(20\d{2}))?\b/i);
    if (monDMatch) {
      const mIdx = MONTH_INDEX.get(monDMatch[1].toLowerCase());
      const day = Number(monDMatch[2]);
      let year = monDMatch[3] ? Number(monDMatch[3]) : ty;
      let candidate = buildIsoFromParts(year, mIdx, day);
      if (!monDMatch[3] && candidate && candidate < today) {
        candidate = buildIsoFromParts(year + 1, mIdx, day);
      }
      return candidate;
    }

    if (/\bthis weekend\b/i.test(text)) {
      const base = new Date(Date.UTC(ty, tm - 1, td));
      const offset = (6 - base.getUTCDay() + 7) % 7 || 7;
      return addDaysIso(today, offset);
    }
    return "";
  }

  async function lookupAvailability(iso) {
    if (!cfg?.functionsUrl || !cfg?.publishableKey) return null;
    const from = iso;
    const to = addDaysIso(iso, 21);

    const cachedStatus = availabilityCache.get(iso);
    if (cachedStatus && serverToday) {
      const alternatives = [];
      for (let i = 1; i <= 14 && alternatives.length < 3; i += 1) {
        const nextIso = addDaysIso(iso, i);
        if (availabilityCache.get(nextIso) === "available") alternatives.push(nextIso);
      }
      if (cachedStatus === "available" || alternatives.length) {
        return { status: cachedStatus, alternatives };
      }
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 6500);
    try {
      const res = await fetch(`${cfg.functionsUrl}/get-availability?from=${from}&to=${to}`, {
        headers: { apikey: cfg.publishableKey },
        signal: controller.signal,
      });
      if (!res.ok) return null;
      const data = await res.json();
      if (!data?.ok || !Array.isArray(data.days)) return null;
      if (typeof data.today === "string" && validIso(data.today)) serverToday = data.today;

      let targetStatus = "";
      const alternatives = [];
      data.days.forEach((entry) => {
        if (!entry || typeof entry.date !== "string" || !validIso(entry.date)) return;
        const st = typeof entry.status === "string" ? entry.status : "blocked";
        availabilityCache.set(entry.date, st);
        if (entry.date === iso) targetStatus = st;
        else if (entry.date > iso && st === "available" && alternatives.length < 3) {
          alternatives.push(entry.date);
        }
      });
      return targetStatus ? { status: targetStatus, alternatives } : null;
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  }

  function applyBookingDeskPrefill() {
    const payload = {
      eventType: draft.eventType,
      eventDate: draft.eventDate,
      location: draft.location,
      message: draft.message || (draft.eventType
        ? `Enquiring via assistant for a ${draft.eventType} performance.`
        : ""),
    };

    const formOnPage = document.querySelector("[data-enquiry-form]");
    if (formOnPage) {
      const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      setOpen(false, { restoreFocus: false });
      document.getElementById("connect")?.scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth", block: "start" });
      document.dispatchEvent(new CustomEvent("apb:prefill-booking", { detail: payload }));
      return;
    }

    try {
      sessionStorage.setItem(DRAFT_STORAGE_KEY, JSON.stringify(payload));
    } catch { /* ignore storage restrictions */ }
    location.assign("/#connect");
  }

  /* ------------------------------------------------------------- responder */

  async function handleQuery(rawText) {
    const query = String(rawText || "").trim();
    if (!query) return;

    addMessage("user", query);
    input.value = "";

    const lower = query.toLowerCase();
    const detectedType = extractEventType(query);
    const detectedDate = extractDate(query);
    const detectedCity = extractLocation(query);

    if (detectedType) draft.eventType = detectedType;
    if (detectedCity) draft.location = detectedCity;
    if (query.length > 10 && (detectedType || detectedDate || detectedCity)) {
      draft.message = query;
    }

    // Handle explicit live date availability check first when a date appears.
    if (detectedDate) {
      const today = serverToday || localToday();
      const maxDate = addDaysIso(today, 730);
      if (detectedDate < today) {
        addMessage("bot", `${formatDate(detectedDate)} is in the past. Share an upcoming date within the next two years and I will check live availability.`);
        refreshDraftBar();
        return;
      }
      if (detectedDate > maxDate) {
        addMessage("bot", `${formatDate(detectedDate)} is more than two years ahead. Bookings can be requested up to two years out.`);
        refreshDraftBar();
        return;
      }

      const result = await lookupAvailability(detectedDate);
      if (!result) {
        draft.eventDate = detectedDate;
        refreshDraftBar();
        const deskHref = document.querySelector("[data-enquiry-form]") ? "#connect" : "/#connect";
        addMessage(
          "bot",
          `I noted ${formatDate(detectedDate)}, though the live availability calendar could not be reached right now. You can double-check in the Booking Desk or message +91 88665 66520 on WhatsApp.`,
          {
            links: [
              { label: "Open Booking Desk", href: deskHref },
              { label: "WhatsApp", href: "https://wa.me/918866566520", external: true },
            ],
          },
        );
        return;
      }

      if (result.status === "available") {
        draft.eventDate = detectedDate;
        refreshDraftBar();
        const followUp = !draft.eventType
          ? " Which occasion are you planning (Wedding, Corporate Event, Garba Night, Private Party)?"
          : !draft.location
            ? " Which city and venue will host it?"
            : " Everything looks ready — tap \"Fill Booking Form\" below to submit cleanly.";
        addMessage("bot", `Good news: ${formatDate(detectedDate)} is currently available on the calendar.${followUp}`);
        return;
      }

      const statusWord = result.status === "booked" ? "already booked" : "marked unavailable";
      const altChips = result.alternatives.map((alt) => ({
        label: formatDate(alt),
        query: `Check ${formatDate(alt)}`,
      }));
      const altCopy = result.alternatives.length
        ? " Nearby open dates you can check:"
        : " Try another date or contact management directly to verify.";
      refreshDraftBar();
      addMessage("bot", `${formatDate(detectedDate)} is ${statusWord}.${altCopy}`, { actionChips: altChips });
      return;
    }

    if (/\b(price|pricing|cost|budget|fee|fees|rate|rates|charge|charges|quote|how much)\b/i.test(lower)) {
      refreshDraftBar();
      addMessage(
        "bot",
        "Performance fees vary by formation (Solo, Unplugged, or Full Band), city, sound setup, and date. Share your occasion, date, and city here — I will check availability and prepare your Booking Desk enquiry for a direct quote from management.",
        { links: [{ label: "Call +91 88665 66520", href: "tel:+918866566520" }] },
      );
      return;
    }

    if (/\b(song|songs|repertoire|genre|genres|sing|sufi|ghazal|bollywood|kishore|rafi|unplugged|band|solo|members|formation|academy|suket)\b/i.test(lower)) {
      refreshDraftBar();
      addMessage(
        "bot",
        "Aniket Patel & Band (10+ years, 1000+ live concerts) perform Golden Era Bollywood (Kishore Kumar, Mohammed Rafi, Mukesh), romantic classics, soulful Sufi, Ghazals, unplugged sets, contemporary anthems, Bhajan Sandhya, and Raas-Garba — tailored as Solo acoustic sets or Full On-Stage Band.",
      );
      return;
    }

    if (/\b(contact|phone|call|whatsapp|email|reach|number|instagram|youtube)\b/i.test(lower)) {
      refreshDraftBar();
      addMessage(
        "bot",
        "You can reach Aniket Patel & Band directly by phone/WhatsApp at +91 88665 66520, by email at patelaniket3028@gmail.com, or through the Booking Desk below.",
        {
          links: [
            { label: "Call +91 88665 66520", href: "tel:+918866566520" },
            { label: "WhatsApp", href: "https://wa.me/918866566520", external: true },
            { label: "Email", href: "mailto:patelaniket3028@gmail.com" },
          ],
        },
      );
      return;
    }

    if (/\b(where|city|cities|location|ahmedabad|gujarat|india|travel|destination|venue)\b/i.test(lower) && !detectedCity) {
      refreshDraftBar();
      addMessage(
        "bot",
        "Aniket Patel & Band is based in Ahmedabad, Gujarat and performs across Gujarat and pan-India for weddings, corporate galas, clubs, and cultural festivals.",
      );
      return;
    }

    if (/\b(book|check date availability|availability|available|enquire|enquiry|how)\b/i.test(lower)) {
      refreshDraftBar();
      addMessage(
        "bot",
        "Type a date like \"20 Dec 2026\" (plus your occasion and city, e.g. \"Wedding in Ahmedabad on 20 Dec 2026\"), and I will check real-time calendar availability right here.",
      );
      return;
    }

    refreshDraftBar();
    if (detectedType || detectedCity) {
      const missing = [];
      if (!draft.eventDate) missing.push("your preferred date (e.g. \"20 Dec 2026\")");
      if (!draft.location) missing.push("city/venue");
      if (!draft.eventType) missing.push("occasion type");
      const summary = [draft.eventType, draft.location].filter(Boolean).join(" in ");
      const tail = missing.length
        ? ` Tell me ${missing.join(" and ")} so I can check the calendar and fill your enquiry.`
        : " Tap \"Fill Booking Form\" below to send your enquiry.";
      addMessage("bot", `Got it — noted ${summary}.${tail}`);
      return;
    }

    addMessage(
      "bot",
      "I can help check live calendar dates, explain performance formats & repertoire (Bollywood, Sufi, Ghazal, Garba, Unplugged), or prefill your booking enquiry. Try typing a date + occasion, like \"Wedding in Ahmedabad on 25 Dec 2026\".",
    );
  }

  /* --------------------------------------------------------------- lifecycle */

  function resetConversation() {
    draft.eventType = "";
    draft.eventDate = "";
    draft.location = "";
    draft.message = "";
    refreshDraftBar();
    log.replaceChildren();
    addMessage(
      "bot",
      "Namaste — planning an event with Aniket Patel & Band? Ask me about live date availability (e.g. \"Is 20 Dec 2026 available for a wedding in Udaipur?\"), repertoire, or direct contact.",
    );
    renderQuickPrompts(QUICK_PROMPTS);
  }

  function syncViewportClearance() {
    const enquiryForm = document.querySelector("[data-enquiry-form]");
    const active = document.activeElement;
    const focusedForm = Boolean(enquiryForm && active && enquiryForm.contains(active) && ["INPUT", "TEXTAREA", "SELECT", "BUTTON"].includes(active.tagName));
    const vv = window.visualViewport;
    const keyboardOpen = Boolean(vv && vv.height < window.innerHeight * 0.78);
    root.classList.toggle("is-typing-form", panel.hidden && (focusedForm || keyboardOpen));
    if (!panel.hidden && vv) {
      panel.style.maxHeight = `${Math.max(240, Math.floor(vv.height - 86))}px`;
    } else {
      panel.style.removeProperty("max-height");
    }
  }

  function setOpen(open, { restoreFocus = true } = {}) {
    panel.hidden = !open;
    root.classList.toggle("is-open", open);
    launcher.setAttribute("aria-expanded", String(open));
    syncViewportClearance();
    if (open) {
      if (!log.childElementCount) resetConversation();
      input.focus();
    } else if (restoreFocus) {
      launcher.focus();
    }
  }

  document.addEventListener("focusin", syncViewportClearance);
  document.addEventListener("focusout", () => setTimeout(syncViewportClearance, 60));
  window.visualViewport?.addEventListener("resize", syncViewportClearance, { passive: true });
  window.visualViewport?.addEventListener("scroll", syncViewportClearance, { passive: true });

  launcher.addEventListener("click", () => setOpen(panel.hidden));
  closeBtn.addEventListener("click", () => setOpen(false));
  resetBtn.addEventListener("click", () => {
    resetConversation();
    input.focus();
  });
  draftBtn.addEventListener("click", applyBookingDeskPrefill);

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    handleQuery(input.value);
  });

  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && !panel.hidden) {
      setOpen(false);
    }
  });
})();
