/* Public booking: availability calendar + real backend enquiry submission.
 * Talks only to the public Edge Functions. No Supabase SDK, no keys beyond the
 * publishable key, no customer data ever read back from the API. */
(() => {
  "use strict";

  const cfg = window.SUPABASE_CONFIG;
  const form = document.querySelector("[data-enquiry-form]");
  if (!cfg || !form) return;

  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  const picker = form.querySelector("[data-date-picker]");
  const trigger = form.querySelector("[data-date-trigger]");
  const panel = form.querySelector("[data-date-panel]");
  const dateLabel = form.querySelector("[data-date-label]");
  const dateInput = form.querySelector("[data-date-value]");
  const grid = form.querySelector("[data-cal-grid]");
  const calTitle = form.querySelector("[data-cal-title]");
  const prevBtn = form.querySelector("[data-cal-prev]");
  const nextBtn = form.querySelector("[data-cal-next]");
  const calMsg = form.querySelector("[data-cal-msg]");
  const statusEl = form.querySelector("[data-form-status]");
  const submitBtn = form.querySelector('button[type="submit"]');
  const eventTypeInput = form.querySelector("[data-event-value]");
  const eventTypeTrigger = form.querySelector("#event-type-button");
  const eventTypeLabel = form.querySelector("#event-type-value");
  const shell = document.querySelector("[data-booking-shell]");
  const successPanel = document.querySelector("[data-enquiry-success]");
  const stepPips = [...form.querySelectorAll("[data-planner-steps] .step-pip")];

  const updateStepper = (currentStep) => {
    if (!stepPips.length) return;
    stepPips.forEach((pip) => {
      const stepNum = parseInt(pip.dataset.step, 10);
      pip.classList.toggle("is-active", stepNum === currentStep);
      pip.classList.toggle("is-complete", stepNum < currentStep);
    });
  };

  const computeActiveStep = () => {
    const active = document.activeElement;
    if (active === submitBtn) return 5;
    if (active && active.name === "message") return 4;
    if (active && ["name", "phone", "email"].includes(active.name)) return 3;
    if (active && active.name === "location") return 2;
    if (active && (active.id === "event-type-button" || active === trigger || active.closest?.("[data-date-picker]"))) return 1;

    const values = readForm();
    if (!values.eventType || !values.eventDate) return 1;
    if (!values.location) return 2;
    if (!values.name || !values.phone || !values.email) return 3;
    if (!values.message) return 4;
    return 5;
  };

  const clearFieldError = (field) => {
    const errEl = form.querySelector(`[data-field-error="${field}"]`);
    if (errEl) {
      errEl.textContent = "";
      errEl.hidden = true;
    }
    if (field === "eventType") eventTypeTrigger?.removeAttribute("aria-invalid");
    else if (field === "eventDate") trigger?.removeAttribute("aria-invalid");
    else form.querySelector(`[name="${field}"]`)?.removeAttribute("aria-invalid");
  };

  const clearAllFieldErrors = () => {
    ["eventType", "eventDate", "location", "name", "phone", "email", "message"].forEach(clearFieldError);
  };

  const setFieldError = (field, message) => {
    const errEl = form.querySelector(`[data-field-error="${field}"]`);
    if (errEl) {
      errEl.textContent = message;
      errEl.hidden = false;
    }
    if (field === "eventType") eventTypeTrigger?.setAttribute("aria-invalid", "true");
    else if (field === "eventDate") trigger?.setAttribute("aria-invalid", "true");
    else form.querySelector(`[name="${field}"]`)?.setAttribute("aria-invalid", "true");
  };

  form.addEventListener("focusin", () => updateStepper(computeActiveStep()));
  form.addEventListener("input", (event) => {
    if (event.target?.name) clearFieldError(event.target.name);
    updateStepper(computeActiveStep());
  });
  form.addEventListener("change", (event) => {
    if (event.target?.name) clearFieldError(event.target.name);
    updateStepper(computeActiveStep());
  });

  const MONTHS = ["January", "February", "March", "April", "May", "June",
    "July", "August", "September", "October", "November", "December"];
  const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const MAX_MONTHS_AHEAD = 24;
  const AVAILABILITY_TTL_MS = 60_000;
  const DRAFT_STORAGE_KEY = "apb_inquiry_draft";
  const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[A-Za-z]{2,}$/;
  const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
  const CONTROL_MULTI_RE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/;
  /* The closed set of day states this calendar can render. */
  const CAL_STATUSES = new Set(["available", "booked", "blocked", "past", "loading"]);

  const pad = (n) => String(n).padStart(2, "0");
  const isoOf = (y, m, d) => `${y}-${pad(m + 1)}-${pad(d)}`;
  const monthKey = (y, m) => `${y}-${pad(m + 1)}`;
  const daysInMonth = (y, m) => new Date(y, m + 1, 0).getDate();
  const validIsoDate = (iso) => {
    if (!DATE_RE.test(iso)) return false;
    const parsed = new Date(`${iso}T00:00:00Z`);
    return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === iso;
  };
  const addDaysIso = (iso, days) => {
    const parsed = new Date(`${iso}T00:00:00Z`);
    parsed.setUTCDate(parsed.getUTCDate() + days);
    return parsed.toISOString().slice(0, 10);
  };

  const availability = new Map();
  const loadedMonths = new Map();
  let today = null;
  let viewYear;
  let viewMonth;
  let selected = "";
  let rovingDate = "";
  let submitting = false;
  let requestPayload = "";
  let requestId = "";

  const localToday = () => {
    const d = new Date();
    return isoOf(d.getFullYear(), d.getMonth(), d.getDate());
  };

  // Until the server tells us the Asia/Kolkata date, fall back to the device date.
  today = localToday();
  {
    const d = new Date();
    viewYear = d.getFullYear();
    viewMonth = d.getMonth();
  }

  const prettyDate = (iso) => {
    const [y, m, d] = iso.split("-").map(Number);
    return `${d} ${MONTHS[m - 1]} ${y}`;
  };

  const setStatus = (message, variant) => {
    if (!statusEl) return;
    statusEl.textContent = message || "";
    statusEl.hidden = !message;
    statusEl.className = "form-status" + (variant ? ` form-status--${variant}` : "");
  };

  const setCalMsg = (message) => {
    if (calMsg) calMsg.textContent = message || "";
  };

  /* ------------------------------------------------------------------ availability */

  async function loadMonth(year, month, { force = false } = {}) {
    const key = monthKey(year, month);
    const loadedAt = loadedMonths.get(key) ?? 0;
    if (!force && loadedAt && (Date.now() - loadedAt) < AVAILABILITY_TTL_MS) return;

    const from = isoOf(year, month, 1);
    const to = isoOf(year, month, daysInMonth(year, month));

    const res = await fetch(
      `${cfg.functionsUrl}/get-availability?from=${from}&to=${to}`,
      { headers: { apikey: cfg.publishableKey } },
    );
    if (!res.ok) throw new Error("availability_unavailable");

    const data = await res.json();
    if (!data || !data.ok) throw new Error("availability_unavailable");

    /* The response crosses a trust boundary. `status` is constrained to the set
       this UI knows how to render, and `date` must be a plain ISO day, so a
       malformed or hostile payload can never reach the DOM. Anything else is
       recorded as "blocked", which fails closed: an unknown day is offered as
       unavailable rather than bookable. */
    if (typeof data.today === "string" && validIsoDate(data.today)) {
      today = data.today;
      const [ty, tm] = today.split("-").map(Number);
      if (monthsFromToday(viewYear, viewMonth) < 0) {
        viewYear = ty;
        viewMonth = tm - 1;
      }
    }
    if (Array.isArray(data.days)) {
      data.days.forEach((day) => {
        if (!day || typeof day.date !== "string" || !DATE_RE.test(day.date)) return;
        availability.set(day.date, CAL_STATUSES.has(day.status) ? day.status : "blocked");
      });
    }
    loadedMonths.set(key, Date.now());
  }

  async function showMonth(year, month, opts = {}) {
    const { focusDate = "", focusDirection = 1, focus = false, force = false } = opts;
    const offset = monthsFromToday(year, month);
    if (offset < 0 || offset > MAX_MONTHS_AHEAD) return;
    viewYear = year;
    viewMonth = month;
    render();
    try {
      await loadMonth(year, month, { force });
      setCalMsg("");
    } catch {
      setCalMsg("Could not load availability. Please try again.");
    }
    render({ focusDate, focusDirection, focus });
  }

  /* ---------------------------------------------------------------------- rendering */

  const monthsFromToday = (year, month) => {
    const [ty, tm] = today.split("-").map(Number);
    return (year - ty) * 12 + (month - (tm - 1));
  };

  const setRovingTarget = (button, { focus = false } = {}) => {
    if (!grid) return;
    const selectable = [...grid.querySelectorAll('[data-status="available"]:not([disabled])')];
    selectable.forEach((day) => day.setAttribute("tabindex", day === button ? "0" : "-1"));
    rovingDate = button?.dataset.date || "";
    if (focus && button) button.focus();
  };

  const chooseRovingTarget = ({ focusDate = "", focusDirection = 1 } = {}) => {
    if (!grid) return null;
    const selectable = [...grid.querySelectorAll('[data-status="available"]:not([disabled])')];
    if (!selectable.length) return null;

    const exact = (iso) => selectable.find((day) => day.dataset.date === iso);
    const selectedTarget = selected ? exact(selected) : null;
    if (selectedTarget) return selectedTarget;

    const requestedTarget = focusDate ? exact(focusDate) : null;
    if (requestedTarget) return requestedTarget;

    if (focusDate) {
      const ordered = focusDirection < 0 ? [...selectable].reverse() : selectable;
      const directional = ordered.find((day) => (
        focusDirection < 0 ? day.dataset.date < focusDate : day.dataset.date > focusDate
      ));
      if (directional) return directional;
    }

    const currentTarget = rovingDate ? exact(rovingDate) : null;
    if (currentTarget) return currentTarget;

    const todayTarget = exact(today);
    if (todayTarget) return todayTarget;

    return selectable.find((day) => day.dataset.date >= today) || selectable[0];
  };

  function render({ focusDate = "", focusDirection = 1, focus = false } = {}) {
    if (!grid || !calTitle) return;

    calTitle.textContent = `${MONTHS[viewMonth]} ${viewYear}`;
    const offset = monthsFromToday(viewYear, viewMonth);
    if (prevBtn) prevBtn.disabled = offset <= 0;
    if (nextBtn) nextBtn.disabled = offset >= MAX_MONTHS_AHEAD;

    const firstWeekday = new Date(viewYear, viewMonth, 1).getDay();
    const total = daysInMonth(viewYear, viewMonth);

    const LABELS = {
      available: "available",
      booked: "already booked",
      blocked: "unavailable",
      past: "in the past",
      loading: "loading availability",
    };

    /* Built with DOM APIs rather than an HTML string. Nothing here is parsed as
       markup, so `status` - the one value that originates outside this file -
       cannot escape its attribute even if the ingestion guard were bypassed. */
    const frag = document.createDocumentFragment();

    for (let i = 0; i < firstWeekday; i += 1) {
      const filler = document.createElement("span");
      filler.className = "date-picker__day date-picker__day--empty";
      filler.setAttribute("aria-hidden", "true");
      frag.append(filler);
    }

    for (let day = 1; day <= total; day += 1) {
      const iso = isoOf(viewYear, viewMonth, day);
      const known = availability.get(iso);
      const raw = iso < today ? "past" : (known || "loading");
      // Second gate, at the sink: only a known state ever reaches the DOM.
      const status = CAL_STATUSES.has(raw) ? raw : "blocked";
      const isSelected = iso === selected;
      const selectable = status === "available";

      const button = document.createElement("button");
      button.type = "button";
      button.classList.add("date-picker__day", `date-picker__day--${status}`);
      if (isSelected) button.classList.add("date-picker__day--selected");
      button.dataset.date = iso;
      button.dataset.status = status;
      button.tabIndex = -1;
      if (!selectable) {
        button.disabled = true;
        button.setAttribute("aria-disabled", "true");
      }
      if (isSelected) button.setAttribute("aria-current", "date");
      button.setAttribute("aria-label", `${prettyDate(iso)}, ${LABELS[status]}`);
      button.textContent = String(day);
      frag.append(button);
    }

    grid.replaceChildren(frag);
    setRovingTarget(chooseRovingTarget({ focusDate, focusDirection }), { focus });
  }

  /* ----------------------------------------------------------------- picker control */

  const setPickerOpen = async (open) => {
    if (!trigger || !panel) return;
    trigger.setAttribute("aria-expanded", String(open));
    panel.hidden = !open;
    if (open) {
      trigger.removeAttribute("aria-invalid");
      setCalMsg("");
      await showMonth(viewYear, viewMonth, { focus: true });
    }
  };

  const selectDate = (iso) => {
    selected = iso;
    if (dateInput) dateInput.value = iso;
    if (dateLabel) {
      dateLabel.textContent = prettyDate(iso);
      dateLabel.classList.add("is-set");
    }
    clearFieldError("eventDate");
    setPickerOpen(false);
    trigger?.focus();
    updateStepper(computeActiveStep());
  };

  const clearDate = () => {
    selected = "";
    if (dateInput) dateInput.value = "";
    if (dateLabel) {
      dateLabel.textContent = "Check live calendar availability";
      dateLabel.classList.remove("is-set");
    }
  };

  trigger?.addEventListener("click", () => {
    setPickerOpen(trigger.getAttribute("aria-expanded") !== "true");
  });

  prevBtn?.addEventListener("click", () => {
    const d = new Date(viewYear, viewMonth - 1, 1);
    showMonth(d.getFullYear(), d.getMonth(), { focus: true, focusDirection: -1 });
  });

  nextBtn?.addEventListener("click", () => {
    const d = new Date(viewYear, viewMonth + 1, 1);
    showMonth(d.getFullYear(), d.getMonth(), { focus: true, focusDirection: 1 });
  });

  grid?.addEventListener("click", (event) => {
    const button = event.target.closest("[data-date]");
    if (!button) return;
    const { date, status } = button.dataset;

    if (status === "available") {
      selectDate(date);
      return;
    }
    if (status === "booked") setCalMsg("This date is already booked.");
    else if (status === "blocked") setCalMsg("This date is unavailable.");
  });

  grid?.addEventListener("keydown", (event) => {
    const active = document.activeElement.closest?.('[data-status="available"]');
    if (!active || !grid.contains(active)) return;

    if (["Enter", " "].includes(event.key)) {
      event.preventDefault();
      selectDate(active.dataset.date);
      return;
    }

    const steps = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 };
    let target;
    let direction = 1;
    const current = new Date(`${active.dataset.date}T12:00:00`);

    if (event.key in steps) {
      direction = Math.sign(steps[event.key]);
      target = new Date(current);
      target.setDate(target.getDate() + steps[event.key]);
    } else if (event.key === "Home" || event.key === "End") {
      direction = event.key === "Home" ? -1 : 1;
      target = new Date(current);
      target.setDate(target.getDate() + (event.key === "Home" ? -target.getDay() : 6 - target.getDay()));
    } else if (event.key === "PageUp" || event.key === "PageDown") {
      direction = event.key === "PageUp" ? -1 : 1;
      const targetMonth = new Date(current.getFullYear(), current.getMonth() + direction, 1);
      const targetDay = Math.min(current.getDate(), daysInMonth(targetMonth.getFullYear(), targetMonth.getMonth()));
      target = new Date(targetMonth.getFullYear(), targetMonth.getMonth(), targetDay, 12);
    } else {
      return;
    }

    event.preventDefault();
    const targetIso = isoOf(target.getFullYear(), target.getMonth(), target.getDate());
    rovingDate = targetIso;

    if (target.getFullYear() !== viewYear || target.getMonth() !== viewMonth) {
      showMonth(target.getFullYear(), target.getMonth(), {
        focusDate: targetIso,
        focusDirection: direction,
        focus: true,
      });
      return;
    }

    setRovingTarget(chooseRovingTarget({ focusDate: targetIso, focusDirection: direction }), { focus: true });
  });

  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && trigger?.getAttribute("aria-expanded") === "true") {
      setPickerOpen(false);
      trigger.focus();
    }
  });

  document.addEventListener("pointerdown", (event) => {
    if (picker && !picker.contains(event.target)) setPickerOpen(false);
  });

  /* ---------------------------------------------------------------------- submission */

  const FIELD_MESSAGES = {
    name: "Please enter your name.",
    phone: "Please enter a valid phone number.",
    email: "Please enter a valid email address.",
    eventType: "Please choose an event type.",
    eventDate: "Please choose an event date.",
    location: "Please enter the event location.",
    message: "Please tell us about your celebration.",
  };

  const ERROR_MESSAGES = {
    date_unavailable: "That date is no longer available. Please choose another date.",
    event_date_in_past: "Please choose a date in the future.",
    event_date_too_far: "Please choose a date within the next two years.",
    idempotency_conflict: "Your details changed while retrying. Please review and submit again.",
    challenge_required: "Please complete verification above before sending.",
    challenge_failed: "Verification check did not pass. Please try again.",
    challenge_unavailable: "Verification service is temporarily unavailable. Please retry or use WhatsApp.",
    challenge_not_configured: "Online verification is unavailable. Please use the phone or WhatsApp links below.",
    payload_too_large: "Your message is too long. Please shorten it and try again.",
    request_timeout: "Request timed out. Your details are still here; please try again.",
    invalid_input: "Please check your details and try again.",
    server_error: "Something went wrong on our end. Please try again in a moment.",
  };

  function readForm() {
    const data = new FormData(form);
    const get = (key) => String(data.get(key) ?? "").trim();
    return {
      name: get("name"),
      phone: get("phone"),
      email: get("email"),
      eventType: get("eventType"),
      eventDate: get("eventDate"),
      location: get("location"),
      message: get("message"),
      company: get("company"),
    };
  }

  function validate(values) {
    if (!values.eventType) return "eventType";
    if (!validIsoDate(values.eventDate) || values.eventDate < today || values.eventDate > addDaysIso(today, 730)) {
      return "eventDate";
    }
    if (values.location.length < 2 || values.location.length > 200 || CONTROL_MULTI_RE.test(values.location)) {
      return "location";
    }
    if (values.name.length < 2 || values.name.length > 120 || CONTROL_MULTI_RE.test(values.name)) return "name";
    const digits = values.phone.replace(/\D/g, "").length;
    if (!/^[\d+()\-\s]{6,32}$/.test(values.phone) || digits < 6 || digits > 15) return "phone";
    if (values.email.length > 254 || !EMAIL_RE.test(values.email)) return "email";
    if (values.message.length < 1 || values.message.length > 2000 || CONTROL_MULTI_RE.test(values.message)) {
      return "message";
    }
    return null;
  }

  function focusField(field) {
    if (field === "eventType") {
      eventTypeTrigger?.focus();
      return;
    }
    if (field === "eventDate") {
      trigger?.focus();
      return;
    }
    form.querySelector(`[name="${field}"]`)?.focus();
  }

  function resetForm() {
    form.reset();
    clearDate();
    clearAllFieldErrors();
    if (eventTypeInput) eventTypeInput.value = "";
    // Must match the initial label and the placeholder option, or "Send another
    // enquiry" leaves the control reading differently from a fresh page load.
    if (eventTypeLabel) {
      eventTypeLabel.textContent = "Select an event occasion";
      eventTypeLabel.classList.remove("is-set");
    }
    form.querySelectorAll('#event-type-list [role="option"]').forEach((option, index) => {
      option.setAttribute("aria-selected", String(index === 0));
    });
    availability.clear();
    loadedMonths.clear();
    updateStepper(1);
  }

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (submitting) return;

    clearAllFieldErrors();
    const values = readForm();
    const invalidField = validate(values);
    if (invalidField) {
      setFieldError(invalidField, FIELD_MESSAGES[invalidField]);
      setStatus(FIELD_MESSAGES[invalidField], "error");
      focusField(invalidField);
      return;
    }

    submitting = true;
    if (submitBtn) {
      submitBtn.disabled = true;
      submitBtn.setAttribute("aria-busy", "true");
    }
    setStatus("Sending your enquiry…", "busy");

    try {
      const res = await fetch(`${cfg.functionsUrl}/create-enquiry`, {
        method: "POST",
        headers: { "Content-Type": "application/json", apikey: cfg.publishableKey },
        body: JSON.stringify(values),
      });
      const data = await res.json().catch(() => null);

      if (res.ok && data?.ok) {
        requestId = "";
        setStatus("", null);
        showSuccess(values);
        resetForm();
        return;
      }

      const code = data?.error;
      if (res.status === 429) {
        setStatus(`Please wait ${Number(data?.retryAfter) || 60} seconds before trying again. Your details are retained.`, "error");
        return;
      }
      if (res.status >= 400 && res.status < 500 && res.status !== 408) {
        requestId = "";
      }
      if (code === "date_unavailable") {
        clearDate();
        availability.clear();
        loadedMonths.clear();
        setFieldError("eventDate", ERROR_MESSAGES.date_unavailable);
        setStatus(ERROR_MESSAGES.date_unavailable, "error");
        setPickerOpen(true);
        return;
      }

      if (code === "invalid_input" && data?.field) {
        const msg = FIELD_MESSAGES[data.field] ?? "Please check your details and try again.";
        setFieldError(data.field, msg);
        setStatus(msg, "error");
        focusField(data.field);
        return;
      }

      setStatus(ERROR_MESSAGES[code] ?? ERROR_MESSAGES.server_error, "error");
    } catch {
      setStatus("We could not reach the server. Please check your connection and try again.", "error");
    } finally {
      submitting = false;
      if (submitBtn) {
        submitBtn.disabled = false;
        submitBtn.removeAttribute("aria-busy");
      }
    }
  });

  /* The form and the success panel are two states of one container, never two stacked
     elements. Swapping `data-state` shows exactly one of them. */
  function showSuccess(values) {
    if (!successPanel || !shell) return;
    successPanel.querySelector("[data-success-event]").textContent = values.eventType;
    successPanel.querySelector("[data-success-date]").textContent = prettyDate(values.eventDate);
    successPanel.querySelector("[data-success-location]").textContent = values.location;

    shell.dataset.state = "success";
    updateStepper(5);
    shell.scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth", block: "center" });
    successPanel.querySelector(".enquiry-success__title")?.focus();
  }

  successPanel?.querySelector("[data-success-again]")?.addEventListener("click", async () => {
    if (!shell) return;

    // Clear the previous submission's details before the panel is shown again.
    successPanel.querySelector("[data-success-event]").textContent = "";
    successPanel.querySelector("[data-success-date]").textContent = "";
    successPanel.querySelector("[data-success-location]").textContent = "";

    shell.dataset.state = "form";
    updateStepper(1);
    setStatus("", null);
    setCalMsg("");
    trigger?.removeAttribute("aria-invalid");
    eventTypeTrigger?.removeAttribute("aria-invalid");

    // Availability may have changed while the success panel was on screen.
    const now = new Date();
    await showMonth(now.getFullYear(), now.getMonth(), { force: true }).catch(() => {});

    form.querySelector('[name="name"]')?.focus();
  });

  function applyDraft(draft) {
    if (!draft || typeof draft !== "object") return;
    if (shell) shell.dataset.state = "form";

    if (typeof draft.eventType === "string" && draft.eventType.trim()) {
      const targetType = draft.eventType.trim();
      const options = [...form.querySelectorAll('#event-type-list [role="option"]')];
      const match = options.find((opt) => (opt.dataset.value || opt.textContent.trim()) === targetType);
      if (match && eventTypeInput && eventTypeLabel) {
        eventTypeInput.value = targetType;
        eventTypeLabel.textContent = match.textContent.trim();
        eventTypeLabel.classList.add("is-set");
        eventTypeTrigger?.removeAttribute("aria-invalid");
        options.forEach((opt) => opt.setAttribute("aria-selected", String(opt === match)));
      }
    }

    if (typeof draft.eventDate === "string" && validIsoDate(draft.eventDate) && draft.eventDate >= today) {
      const [dy, dm] = draft.eventDate.split("-").map(Number);
      const offset = monthsFromToday(dy, dm - 1);
      if (offset >= 0 && offset <= MAX_MONTHS_AHEAD) {
        viewYear = dy;
        viewMonth = dm - 1;
        selected = draft.eventDate;
        if (dateInput) dateInput.value = selected;
        if (dateLabel) {
          dateLabel.textContent = prettyDate(selected);
          dateLabel.classList.add("is-set");
        }
        trigger?.removeAttribute("aria-invalid");
      }
    }

    [["location", 200], ["name", 120], ["phone", 32], ["email", 254], ["message", 2000]].forEach(([field, max]) => {
      const val = typeof draft[field] === "string" ? draft[field].trim() : "";
      const input = form.querySelector(`[name="${field}"]`);
      if (val && input) input.value = val.slice(0, max);
    });

    setStatus("", null);
    updateStepper(computeActiveStep());
    const nextMissing = validate(readForm());
    if (nextMissing) focusField(nextMissing);
  }

  document.addEventListener("apb:prefill-booking", (event) => applyDraft(event.detail));

  try {
    const rawDraft = sessionStorage.getItem(DRAFT_STORAGE_KEY);
    if (rawDraft) {
      sessionStorage.removeItem(DRAFT_STORAGE_KEY);
      applyDraft(JSON.parse(rawDraft));
    }
  } catch { /* ignore unavailable or corrupt session storage */ }

  // Availability is intentionally loaded on deliberate calendar interaction.
  // This keeps the initial page free of an unnecessary Edge Function request.
  updateStepper(1);
})();
