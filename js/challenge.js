(() => {
  "use strict";
  const host = document.querySelector("[data-booking-challenge]");
  const notice = document.querySelector("[data-challenge-status]");
  if (!host || !notice) return;
  let token = "";
  let widget;
  let loading;
  let failed = false;
  let waiter = null;
  const settleWaiter = () => {
    if (!waiter) return;
    const done = waiter;
    waiter = null;
    done();
  };
  const explain = (message) => { notice.textContent = message; notice.hidden = !message; };
  function load() {
    if (loading) return loading;
    loading = new Promise((resolve) => {
      const key = window.BOOKING_SECURITY?.turnstileSiteKey;
      if (!key) { explain("Online verification is unavailable. Please use the phone or WhatsApp contact links below; your details remain in this form."); resolve(); return; }
      const script = document.createElement("script");
      script.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
      script.async = true;
      script.addEventListener("load", () => {
        if (!window.turnstile) { failed = true; explain("Verification could not load. Please retry or contact us using the links below."); resolve(); return; }
        failed = false;
        widget = window.turnstile.render(host, {
          sitekey: key, action: "enquiry", theme: "light",
          callback: (value) => { token = value; failed = false; explain(""); settleWaiter(); },
          "expired-callback": () => { token = ""; explain("Verification expired. Please complete it again."); settleWaiter(); },
          "error-callback": () => { token = ""; failed = true; explain("Verification could not complete. Please retry or use the contact links below."); settleWaiter(); },
        });
        resolve();
      }, { once: true });
      script.addEventListener("error", () => {
        loading = undefined;
        failed = true;
        script.remove();
        explain("Verification could not load. Please retry or use the contact links below.");
        settleWaiter();
        resolve();
      }, { once: true });
      document.head.append(script);
    });
    return loading;
  }
  window.BOOKING_CHALLENGE = Object.freeze({
    async getToken() {
      await load();
      if (!token && widget !== undefined && !failed) {
        await new Promise((resolve) => {
          const timer = setTimeout(() => { waiter = null; resolve(); }, 2500);
          waiter = () => { clearTimeout(timer); resolve(); };
        });
      }
      return token;
    },
    reset() {
      token = "";
      failed = false;
      settleWaiter();
      if (widget !== undefined && window.turnstile) window.turnstile.reset(widget);
    },
  });
  document.querySelector("[data-enquiry-form]")?.addEventListener("focusin", load, { once: true });
})();
