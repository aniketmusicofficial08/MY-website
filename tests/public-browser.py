"""Chromium checks against local Wrangler. All Supabase requests use test fixtures."""
import os
import sys
import time
from datetime import date, datetime, timedelta
from urllib.parse import parse_qs, urlparse
from zoneinfo import ZoneInfo

from playwright.sync_api import expect, sync_playwright

ORIGIN = sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:3000"
if urlparse(ORIGIN).hostname not in ("localhost", "127.0.0.1", "::1"):
    raise ValueError("Run these interactive tests against the local Pages Worker.")
WIDTHS = [(360, 800), (390, 844), (768, 1024), (1366, 768), (1440, 900)]


class MockBookings:
    def __init__(self):
        self.today = datetime.now(ZoneInfo("Asia/Kolkata")).date()
        next_month = (self.today.replace(day=1) + timedelta(days=32)).replace(day=1)
        self.open_date = next_month.replace(day=9).isoformat()
        self.backup_date = next_month.replace(day=12).isoformat()
        self.available = {self.open_date, self.backup_date}
        self.posts = []
        self.status = 200
        self.offline = False

    def reply(self, route):
        request = route.request
        path = urlparse(request.url).path
        headers = {"Access-Control-Allow-Origin": ORIGIN, "Cache-Control": "no-store"}
        if request.method == "OPTIONS":
            headers.update({"Access-Control-Allow-Headers": "apikey, content-type",
                            "Access-Control-Allow-Methods": "GET, POST, OPTIONS"})
            return route.fulfill(status=204, headers=headers)
        if path.endswith("/get-availability"):
            if self.offline:
                return route.abort()
            query = parse_qs(urlparse(request.url).query)
            first, last = [date.fromisoformat(query[key][0]) for key in ("from", "to")]
            days = []
            for offset in range((last - first).days + 1):
                day = (first + timedelta(days=offset)).isoformat()
                status = "available" if day in self.available else "booked"
                days.append({"date": day, "status": status})
            return route.fulfill(json={"ok": True, "today": self.today.isoformat(), "days": days}, headers=headers)
        if path.endswith("/create-enquiry") and request.method == "POST":
            self.posts.append(request.post_data_json)
            if self.status == 0:
                return route.abort()
            payload = {200: {"ok": True, "enquiryId": "mock-receipt"},
                       409: {"ok": False, "error": "date_unavailable"},
                       503: {"ok": False, "error": "server_error"}}
            return route.fulfill(status=self.status, json=payload[self.status], headers=headers)
        raise AssertionError("Unexpected Supabase call: " + path)


def check_pages(browser):
    for width, height in WIDTHS:
        page = browser.new_page(viewport={"width": width, "height": height}, reduced_motion="reduce")
        requests = []
        errors = []
        page.on("request", lambda request: requests.append(request.url))
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.route("https://*.supabase.co/**", lambda route: route.abort())
        for path in ["/", "/feedback.html", "/ahmedabad-live-singer-band.html"]:
            page.goto(ORIGIN + path)
            page.evaluate("document.fonts.ready")
            assert page.evaluate("document.documentElement.scrollWidth <= innerWidth"), (width, path)
            expect(page.locator("h1")).to_have_count(1)
            expect(page.locator("body")).to_have_css("font-size", "16px")
            if path == "/":
                for link in page.locator(".hero-actions a").all():
                    box = link.bounding_box()
                    assert box["height"] >= 44 and box["y"] + box["height"] <= height, (width, box)
                if width < 681:
                    expect(page.locator(".hero-actions .button")).to_have_css(
                        "width", page.locator(".hero-actions").evaluate("el => getComputedStyle(el).width"))
                if width <= 840:
                    toggle = page.get_by_role("button", name="Menu")
                    toggle.focus()
                    page.keyboard.press("Enter")
                    expect(toggle).to_have_attribute("aria-expanded", "true")
                    page.keyboard.press("Escape")
                    expect(toggle).to_be_focused()
                page.locator(".watch").click()
                assert page.url.endswith("#performances")
                page.locator(".format-card summary").first.click()
                expect(page.locator(".format-card details[open] a").first).to_be_visible()
        assert not errors, errors
        assert not any(".mp4" in url for url in requests), "Video transferred before play"
        print(f"PASS {width}px public pages, actions and lazy video loading", flush=True)
        page.close()


def wait_for_playback(page, seconds=0):
    deadline = time.monotonic() + 10
    while time.monotonic() < deadline:
        if page.locator("video").evaluate("(v, t) => !v.seeking && !v.paused && v.currentTime > t", seconds):
            return
        time.sleep(.1)
    raise AssertionError("Video playback did not advance")


def play_media(page):
    page.goto(ORIGIN + "/")
    opener = page.locator(".featured-track")
    opener.focus()
    page.keyboard.press("Enter")
    expect(page.locator("[data-video-modal]")).to_be_visible()
    wait_for_playback(page)
    page.locator("video").evaluate("v => { v.currentTime = 10; }")
    wait_for_playback(page, 10)
    page.keyboard.press("Escape")
    expect(page.locator("[data-video-modal]")).not_to_be_visible()
    expect(opener).to_be_focused()
    page.locator(".gallery a").first.click()
    page.keyboard.press("ArrowRight")
    expect(page.locator("[data-lightbox-caption]")).to_contain_text("2 of 6")
    page.keyboard.press("Escape")
    page.goto(ORIGIN + "/feedback.html")
    for link in page.locator(".story a").all():
        link.click()
        wait_for_playback(page)
        page.keyboard.press("Escape")
    print("PASS performance and three guest videos play, seeking, keyboard and gallery")


def enquire(page, backend):
    page.goto(ORIGIN + "/#connect")
    form = page.locator("[data-enquiry-form]")
    form.locator("select").select_option("Weddings")
    for name, value in {"location": "Ahmedabad test venue", "name": "Example Guest", "phone": "+91 99999 99999",
                        "email": "guest@example.invalid", "message": "A wedding sangeet."}.items():
        field = form.locator(f'[name="{name}"]')
        field.fill(value)
        expect(field).to_have_css("font-size", "16px")
    submit = form.get_by_role("button", name="Send enquiry")
    submit.click()
    assert not backend.posts
    expect(form.locator("[data-form-status]")).to_contain_text("choose an event date")
    trigger = form.locator("[data-date-trigger]")
    trigger.click()
    form.locator("[data-cal-next]").click()
    choose = lambda day: form.locator(f'[data-date="{day}"]')
    expect(choose(backend.open_date)).to_be_enabled()
    expect(choose(backend.open_date[:-2] + "08")).to_be_disabled()
    box = choose(backend.open_date).bounding_box()
    assert min(box["width"], box["height"]) >= 44, box
    choose(backend.open_date).press("Enter")

    # A calendar outage and a newly occupied date both prevent a POST.
    backend.offline = True
    submit.click()
    expect(form.locator("[data-form-status]")).to_contain_text("could not reach")
    assert not backend.posts
    backend.offline = False
    backend.available.remove(backend.open_date)
    submit.click()
    expect(form.locator("[data-form-status]")).to_contain_text("no longer available")
    assert not backend.posts
    expect(choose(backend.open_date)).to_be_disabled()
    choose(backend.backup_date).click()

    backend.status = 0
    submit.click()
    expect(form.locator("[data-form-status]")).to_contain_text("could not confirm receipt")
    expect(form.locator('[name="message"]')).to_have_value("A wedding sangeet.")
    backend.status = 503
    submit.click()
    expect(form.locator("[data-form-status]")).to_contain_text("try again")
    expect(form.locator('[name="email"]')).to_have_value("guest@example.invalid")
    expect(form.locator('[name="eventDate"]')).to_have_value(backend.backup_date)
    backend.status = 409
    submit.click()
    expect(form.locator("[data-form-status]")).to_contain_text("no longer available")
    expect(form.locator('[name="message"]')).to_have_value("A wedding sangeet.")
    choose(backend.backup_date).click()
    backend.status = 200
    submit.click()
    expect(page.get_by_role("heading", name="Enquiry sent")).to_be_visible()
    expect(page.locator("[data-success-location]")).to_have_text("Ahmedabad test venue")
    assert len(backend.posts) == 4 and all(p["eventDate"] == backend.backup_date for p in backend.posts)
    page.get_by_role("button", name="Send another enquiry").click()
    expect(form.locator('[name="name"]')).to_have_value("")
    print("PASS calendar selection, outage, changed date, server error, conflict, receipt and reset")


def assistant(page, backend):
    page.goto(ORIGIN + "/feedback.html")
    page.locator(".inquiry-chat__launcher").click()
    page.locator(".inquiry-chat__input").fill("Garba in Ahmedabad on " + backend.backup_date)
    page.locator(".inquiry-chat__send").click()
    expect(page.locator(".inquiry-chat__log")).to_contain_text("currently available")
    page.locator(".inquiry-chat__draft-btn").click()
    expect(page.locator('[name="eventType"]')).to_have_value("Cultural Events")
    expect(page.locator('[name="eventDate"]')).to_have_value(backend.backup_date)
    expect(page.locator('[name="location"]')).to_have_value("Ahmedabad")
    assert "Garba" in page.locator('[name="message"]').input_value()
    page.locator(".inquiry-chat__launcher").click()
    panel = page.locator(".inquiry-chat__panel").bounding_box()
    form = page.locator(".enquiry-form").bounding_box()
    assert panel["y"] + panel["height"] <= form["y"] or panel["x"] + panel["width"] <= form["x"]
    print("PASS assistant handoff, date verification and form clearance")


def run():
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(executable_path=os.environ.get("CHROMIUM_PATH"), args=["--disable-dev-shm-usage"])
        check_pages(browser)
        context = browser.new_context(viewport={"width": 360, "height": 800}, reduced_motion="reduce")
        backend = MockBookings()
        context.route("https://*.supabase.co/**", backend.reply)
        page = context.new_page()
        page.set_default_timeout(10000)
        play_media(page)
        enquire(page, backend)
        assistant(page, backend)
        page.evaluate('localStorage.setItem("apb-admin-auth", "expired-test-session")')
        page.goto(ORIGIN + "/admin/")
        page.wait_for_url("**/admin/login.html*")
        expect(page.get_by_role("button", name="Sign In")).to_be_enabled()
        assert page.evaluate('localStorage.getItem("apb-admin-auth")') is None
        print("PASS signed-out admin redirect and sign-in page")
        browser.close()


if __name__ == "__main__":
    run()
