export const VALID_EVENT_TYPES = [
  "Weddings",
  "Corporate Events",
  "Private Parties",
  "Birthdays",
  "Anniversaries",
  "Housewarming Ceremonies",
  "Clubs",
  "Cultural Events",
  "Special Celebrations",
];

export function normalizeIndianPhone(value) {
  return String(value || "").replace(/[^\d+]/g, "").trim();
}

export function isValidEmail(value) {
  const email = String(value || "").trim();
  return email.length <= 254 && /^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(email);
}

export function isValidPhone(value) {
  const phone = String(value || "").trim();
  return phone.length <= 32 && /^[\d+()\-\s]+$/.test(phone) && /^\d{10,15}$/.test(phone.replace(/\D/g, ""));
}

export function validateBookingPayload(payload, unavailableDates = [], bookingWindow) {
  const errors = {};
  const name = String(payload?.name || "").trim();
  const phone = String(payload?.phone || "").trim();
  const email = String(payload?.email || "").trim();
  const eventType = String(payload?.eventType || "").trim();
  const eventDate = String(payload?.eventDate || "").trim();
  const location = String(payload?.location || "").trim();

  if (name.length < 2) {
    errors.name = "Please enter your full name.";
  }
  if (!isValidPhone(phone)) {
    errors.phone = "Enter a valid 10-digit phone or WhatsApp number.";
  }
  if (!isValidEmail(email)) {
    errors.email = "Enter a valid email address so we can send your confirmation.";
  }
  if (!VALID_EVENT_TYPES.includes(eventType)) {
    errors.eventType = "Please select your event category.";
  }
  const midnight = new Date(eventDate + "T00:00:00Z");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(eventDate) || !Number.isFinite(midnight.getTime()) || midnight.toISOString().slice(0, 10) !== eventDate) {
    errors.eventDate = "Please pick an event date from the calendar.";
  } else if (bookingWindow && (eventDate < bookingWindow.first || eventDate > bookingWindow.last)) {
    errors.eventDate = "Choose a date between today and the next 730 days.";
  } else if (Array.isArray(unavailableDates) && unavailableDates.includes(eventDate)) {
    errors.eventDate = "That date is already booked. Please choose another available date.";
  }
  if (location.length < 2) {
    errors.location = "Enter your event city or venue (e.g., Ahmedabad, Udaipur).";
  }

  return {
    valid: Object.keys(errors).length === 0,
    errors,
  };
}
