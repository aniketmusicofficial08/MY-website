(() => {
  "use strict";

  window.SUPABASE_CONFIG = {
    functionsUrl: "http://127.0.0.1:4176/functions/v1",
    publishableKey: "fixture-public-key",
  };

  window.fetch = async (request) => {
    const url = new URL(String(request), window.location.href);
    if (!url.pathname.endsWith("/get-availability")) {
      return new Response(JSON.stringify({ ok: false }), { status: 404 });
    }

    const from = url.searchParams.get("from");
    const to = url.searchParams.get("to");
    const noAvailability = new URLSearchParams(window.location.search).get("mode") === "none";
    const days = [];
    const cursor = new Date(`${from}T12:00:00`);
    const end = new Date(`${to}T12:00:00`);

    while (cursor <= end) {
      const iso = cursor.toISOString().slice(0, 10);
      const day = cursor.getDate();
      const status = noAvailability || day === 1 || cursor.getDay() === 0 || day % 7 === 0 ? "blocked" : "available";
      days.push({ date: iso, status });
      cursor.setDate(cursor.getDate() + 1);
    }

    return new Response(JSON.stringify({ ok: true, today: "2026-08-26", days }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  };
})();
