import { validateBookingPayload } from "./validators.js";

const DATE_FORMAT = new Intl.DateTimeFormat("en-IN", {
  day: "numeric",
  month: "short",
  year: "numeric",
});

const MONTH_FORMAT = new Intl.DateTimeFormat("en-US", {
  month: "long",
  year: "numeric",
});

function formatIso(year, monthIndex, day) {
  return `${year}-${String(monthIndex + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function getTodayKolkata() {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const map = Object.fromEntries(parts.map((p) => [p.type, p.value]));
  return `${map.year}-${map.month}-${map.day}`;
}

function initBooking() {
  const cfg = window.SUPABASE_CONFIG || {};
  const form = document.querySelector("[data-enquiry-form]");
  const shell = document.querySelector("[data-booking-shell]");
  const successPanel = document.querySelector("[data-enquiry-success]");
  const summaryEl = document.querySelector("[data-enquiry-summary]");
  const newBtn = document.querySelector("[data-new-enquiry]");
  const statusEl = document.querySelector("[data-form-status]");
  const submitBtn = document.querySelector("[data-form-submit]");
  const availabilityNote = document.querySelector("[data-availability-note]");

  if (!form) return;

  const nameInput = document.getElementById("name");
  const phoneInput = document.getElementById("phone");
  const emailInput = document.getElementById("email");
  const eventInput = document.getElementById("event-type");
  const dateInput = document.getElementById("event-date");
  const locationInput = document.getElementById("location");
  const messageInput = document.getElementById("message");
  const hpInput = document.getElementById("company");

  const eventPicker = document.querySelector("[data-event-picker]");
  const eventTrigger = document.querySelector("[data-event-trigger]");
  const eventDisplay = document.querySelector("[data-event-display]");
  const eventMenu = document.querySelector("[data-event-menu]");
  const eventOptions = Array.from(document.querySelectorAll("[data-event-option]"));

  const datePicker = document.querySelector("[data-date-picker]");
  const dateTrigger = document.querySelector("[data-date-trigger]");
  const dateDisplay = document.querySelector("[data-date-display]");
  const datePopover = document.querySelector("[data-date-popover]");
  const dateLabel = document.querySelector("[data-date-label]");
  const datePrev = document.querySelector("[data-date-prev]");
  const dateNext = document.querySelector("[data-date-next]");
  const dateGrid = document.querySelector("[data-date-grid]");
  const dateStatus = document.querySelector("[data-date-status]");

  const todayIso = getTodayKolkata();
  const lastDate = new Date(todayIso + "T00:00:00Z");
  lastDate.setUTCDate(lastDate.getUTCDate() + 730);
  const lastIso = lastDate.toISOString().slice(0, 10);
  const unavailableSet = new Set();
  let viewYear = Number(todayIso.slice(0, 4));
  let viewMonth = Number(todayIso.slice(5, 7)) - 1;
  let availabilityLoaded = false;
  let availabilityRequest = 0;
  let submitting = false;

  function setStatus(message, tone = "info") {
    if (!statusEl) return;
    statusEl.hidden = !message;
    statusEl.textContent = message || "";
    statusEl.className = "form-status";
    if (tone === "error") statusEl.classList.add("is-error");
    if (tone === "success") statusEl.classList.add("is-success");
  }

  function clearFieldErrors(field) {
    const selector = field ? `.form-field.has-error[data-field-wrap="${field}"]` : ".form-field.has-error";
    form.querySelectorAll(selector).forEach((wrap) => {
      wrap.classList.remove("has-error");
      wrap.querySelector('input:not([type="hidden"]), button, textarea')?.removeAttribute("aria-invalid");
      const err = wrap.querySelector("[data-field-error]");
      if (err) {
        err.hidden = true;
        err.textContent = "";
      }
    });
  }

  function applyFieldErrors(errors) {
    clearFieldErrors();
    let firstInvalid = null;
    for (const [key, msg] of Object.entries(errors)) {
      const wrap = form.querySelector(`[data-field-wrap="${key}"]`);
      if (!wrap) continue;
      wrap.classList.add("has-error");
      wrap.querySelector('input:not([type="hidden"]), button, textarea')?.setAttribute("aria-invalid", "true");
      const err = wrap.querySelector("[data-field-error]");
      if (err) {
        err.hidden = false;
        err.textContent = msg;
      }
      if (!firstInvalid) {
        firstInvalid = wrap.querySelector('input:not([type="hidden"]), button, textarea');
      }
    }
    if (firstInvalid) firstInvalid.focus();
  }

  async function loadAvailability() {
    const requestId = ++availabilityRequest;
    const from = formatIso(viewYear, viewMonth, 1);
    const to = formatIso(viewYear, viewMonth, new Date(viewYear, viewMonth + 1, 0).getDate());
    const isCurrentRequest = () => requestId === availabilityRequest;
    availabilityLoaded = false;
    if (!cfg.functionsUrl || !cfg.publishableKey) {
      if (availabilityNote) {
        availabilityNote.textContent = "Choose your preferred date. Availability is confirmed by Aniket's team.";
      }
      return;
    }
    if (dateStatus) dateStatus.textContent = "Checking this month's availability...";
    if (availabilityNote) availabilityNote.textContent = "Checking date availability...";
    try {
      const query = new URLSearchParams({ from, to });
      const res = await fetch(`${cfg.functionsUrl}/get-availability?${query}`, {
        method: "GET",
        headers: { apikey: cfg.publishableKey },
      });
      if (!res.ok) throw new Error("Availability unavailable");
      const data = await res.json();
      if (!data?.ok || !Array.isArray(data.days)) throw new Error("Invalid availability response");
      if (!isCurrentRequest()) return;
      for (const day of data.days) {
        if (typeof day?.date !== "string" || day.date < from || day.date > to) continue;
        unavailableSet.delete(day.date);
        if (day.status === "booked" || day.status === "blocked") unavailableSet.add(day.date);
      }
      availabilityLoaded = true;
      if (availabilityNote) {
        availabilityNote.textContent = "Calendar updated. Choose a date to request confirmation.";
      }
      if (dateStatus) dateStatus.textContent = "Crossed dates are booked or unavailable.";
      renderCalendar();
    } catch {
      if (!isCurrentRequest()) return;
      if (availabilityNote) {
        availabilityNote.textContent = "Calendar is temporarily unavailable. Contact Aniket's team to confirm your date.";
      }
      if (dateStatus) dateStatus.textContent = "Availability will be checked when your enquiry is sent.";
    }
  }

  function setEventMenuOpen(open) {
    if (!eventMenu || !eventTrigger) return;
    eventMenu.hidden = !open;
    eventTrigger.setAttribute("aria-expanded", String(open));
  }

  function setDatePopoverOpen(open) {
    if (!datePopover || !dateTrigger) return;
    datePopover.hidden = !open;
    dateTrigger.setAttribute("aria-expanded", String(open));
    if (open) renderCalendar();
  }

  function selectEventType(value) {
    if (!eventInput || !eventDisplay || !eventTrigger) return;
    eventInput.value = value;
    eventDisplay.textContent = value || "Choose event category";
    eventTrigger.classList.toggle("is-placeholder", !value);
    eventOptions.forEach((opt) => {
      const match = opt.dataset.value === value;
      opt.classList.toggle("is-selected", match);
      opt.setAttribute("aria-selected", String(match));
    });
    setEventMenuOpen(false);
    clearFieldErrors("eventType");
  }

  function selectDate(iso) {
    if (!dateInput || !dateDisplay || !dateTrigger) return;
    dateInput.value = iso;
    const [y, m, d] = iso.split("-").map(Number);
    dateDisplay.textContent = DATE_FORMAT.format(new Date(y, m - 1, d));
    dateTrigger.classList.remove("is-placeholder");
    setDatePopoverOpen(false);
    clearFieldErrors("eventDate");
  }

  function renderCalendar() {
    if (!dateGrid || !dateLabel) return;
    const first = new Date(viewYear, viewMonth, 1);
    const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
    const startWeekday = first.getDay();

    dateLabel.textContent = MONTH_FORMAT.format(first);
    const month = formatIso(viewYear, viewMonth, 1).slice(0, 7);
    if (datePrev) datePrev.disabled = month <= todayIso.slice(0, 7);
    if (dateNext) dateNext.disabled = month >= lastIso.slice(0, 7);
    dateGrid.innerHTML = "";

    for (let i = 0; i < startWeekday; i += 1) {
      const spacer = document.createElement("span");
      spacer.setAttribute("aria-hidden", "true");
      dateGrid.appendChild(spacer);
    }

    for (let day = 1; day <= daysInMonth; day += 1) {
      const iso = formatIso(viewYear, viewMonth, day);
      const isPast = iso < todayIso;
      const isBooked = unavailableSet.has(iso);
      const isSelected = dateInput?.value === iso;

      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "date-day";
      btn.textContent = String(day);
      btn.dataset.date = iso;

      if (isPast || iso > lastIso) {
        btn.classList.add("is-past");
        btn.disabled = true;
        btn.setAttribute("aria-label", `${iso} outside booking window`);
      } else if (isBooked) {
        btn.classList.add("is-booked");
        btn.disabled = true;
        btn.setAttribute("aria-label", `${iso} booked`);
      } else {
        btn.setAttribute("aria-label", `Select ${iso}`);
        btn.addEventListener("click", () => selectDate(iso));
      }

      if (isSelected) {
        btn.classList.add("is-selected");
        btn.setAttribute("aria-pressed", "true");
      }
      dateGrid.appendChild(btn);
    }

    if (dateStatus && !availabilityLoaded) {
      dateStatus.textContent = "Availability will be checked when your enquiry is sent.";
    }
  }

  eventTrigger?.addEventListener("click", () => {
    setDatePopoverOpen(false);
    setEventMenuOpen(Boolean(eventMenu?.hidden));
  });

  eventOptions.forEach((opt) => {
    opt.addEventListener("click", () => selectEventType(opt.dataset.value || ""));
  });

  dateTrigger?.addEventListener("click", () => {
    setEventMenuOpen(false);
    setDatePopoverOpen(Boolean(datePopover?.hidden));
  });

  datePrev?.addEventListener("click", () => {
    viewMonth -= 1;
    if (viewMonth < 0) {
      viewMonth = 11;
      viewYear -= 1;
    }
    renderCalendar();
    loadAvailability();
  });

  dateNext?.addEventListener("click", () => {
    viewMonth += 1;
    if (viewMonth > 11) {
      viewMonth = 0;
      viewYear += 1;
    }
    renderCalendar();
    loadAvailability();
  });

  document.addEventListener("click", (e) => {
    if (eventPicker && !eventPicker.contains(e.target)) setEventMenuOpen(false);
    if (datePicker && !datePicker.contains(e.target)) setDatePopoverOpen(false);
  });

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      setEventMenuOpen(false);
      setDatePopoverOpen(false);
    }
  });

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (submitting) return;
    setStatus("");

    const payload = {
      name: nameInput?.value || "",
      phone: phoneInput?.value || "",
      email: emailInput?.value || "",
      eventType: eventInput?.value || "",
      eventDate: dateInput?.value || "",
      location: locationInput?.value || "",
      message: messageInput?.value || "",
      company: hpInput?.value || "",
    };

    const validation = validateBookingPayload(payload, Array.from(unavailableSet), { first: todayIso, last: lastIso });
    if (!validation.valid) {
      applyFieldErrors(validation.errors);
      setStatus("Please review the highlighted fields below.", "error");
      return;
    }

    clearFieldErrors();
    submitting = true;
    const originalLabel = submitBtn?.textContent || "Request Date Confirmation";
    if (submitBtn) {
      submitBtn.disabled = true;
      submitBtn.textContent = "Sending enquiry...";
    }

    try {
      if (!cfg.functionsUrl || !cfg.publishableKey) {
        throw new Error("Online enquiries are unavailable. Please call or WhatsApp +91 88665 66520.");
      }

      const res = await fetch(`${cfg.functionsUrl}/create-enquiry`, {
        method: "POST",
        headers: {
          apikey: cfg.publishableKey,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(payload),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok || data?.ok !== true) {
        const messages = {
          rate_limited: "Too many enquiries have been received. Please try later or contact us by phone or WhatsApp.",
          date_unavailable: "That date is no longer available. Please choose another date.",
          event_date_in_past: "Please choose a future event date.",
          event_date_too_far: "Please choose a date within the next two years.",
          invalid_input: "Please check your event details and try again.",
          payload_too_large: "Your enquiry is too long. Please shorten your notes.",
        };
        if (data?.error === "date_unavailable") {
          unavailableSet.add(payload.eventDate);
          renderCalendar();
        }
        throw new Error(messages[data?.error] || "Unable to send your enquiry. Please try again or WhatsApp +91 88665 66520.");
      }

      if (summaryEl) {
        const rows = [
          ["Name", payload.name.trim()],
          ["Event", payload.eventType],
          ["Date", payload.eventDate],
          ["City / Venue", payload.location.trim()],
          ["Phone", payload.phone.trim()],
        ];
        summaryEl.replaceChildren(...rows.map(([label, value]) => {
          const row = document.createElement("div");
          row.className = "booking-summary__row";
          const key = document.createElement("span");
          key.textContent = label;
          const detail = document.createElement("strong");
          detail.textContent = value;
          row.append(key, detail);
          return row;
        }));
      }

      if (shell) shell.hidden = true;
      if (successPanel) successPanel.hidden = false;
      form.reset();
      selectEventType("");
      if (dateDisplay) dateDisplay.textContent = "Select celebration date";
      dateTrigger?.classList.add("is-placeholder");
    } catch (err) {
      setStatus(err?.message || "Could not submit request. Please WhatsApp +91 88665 66520.", "error");
    } finally {
      submitting = false;
      if (submitBtn) {
        submitBtn.disabled = false;
        submitBtn.textContent = originalLabel;
      }
    }
  });

  newBtn?.addEventListener("click", () => {
    if (successPanel) successPanel.hidden = true;
    if (shell) shell.hidden = false;
    setStatus("");
    clearFieldErrors();
  });

  renderCalendar();
  loadAvailability();
  if (submitBtn) submitBtn.disabled = false;
}

document.addEventListener("DOMContentLoaded", initBooking);
