// Public endpoint: date availability for the booking calendar.
// Returns ONLY { date, status } pairs — never any customer information.

import { createClient } from "npm:@supabase/supabase-js@2.115.0";
import { requestContext, validDate } from "../_shared/http.ts";

const MAX_RANGE_DAYS = 400;
const MIN_YEAR_DATE = "2020-01-01";
const MAX_YEAR_DATE = "2035-12-31";

const todayInIndia = () =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());

const addDays = (iso: string, days: number) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};

Deno.serve(async (req: Request) => {
  const { json, failure, early } = requestContext(req, "GET", false);
  if (early) return early;

  try {
    const url = new URL(req.url);
    const today = todayInIndia();
    const from = url.searchParams.get("from") ?? today;
    if (!validDate(from) || from < MIN_YEAR_DATE || from > MAX_YEAR_DATE) {
      return json({ ok: false, error: "invalid_range" }, 400);
    }
    const maxTo = addDays(from, MAX_RANGE_DAYS);
    const defaultTo = addDays(from, 62);
    let to = url.searchParams.get("to") ?? (defaultTo > MAX_YEAR_DATE ? MAX_YEAR_DATE : defaultTo);

    if (!validDate(to) || to < from || to > MAX_YEAR_DATE) {
      return json({ ok: false, error: "invalid_range" }, 400);
    }
    if (to > maxTo) to = maxTo > MAX_YEAR_DATE ? MAX_YEAR_DATE : maxTo;

    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
      { auth: { persistSession: false } },
    );

    const { data, error } = await supabase.rpc("get_availability", { p_from: from, p_to: to });
    if (error) {
      console.error("get_availability_rpc_error");
      return json({ ok: false, error: "server_error" }, 500);
    }

    // Explicit projection: nothing but date + status can escape this endpoint.
    if (!Array.isArray(data)) return json({ ok: false, error: "server_error" }, 500);
    const days = data.map((row: { day: string; status: string }) => ({
      date: row.day,
      status: row.status,
    }));

    return json({ ok: true, today, from, to, days });
  } catch (err) {
    return failure(err);
  }
});
