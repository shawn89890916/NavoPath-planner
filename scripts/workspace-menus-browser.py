"""Check real /app select + anchored menu against the actual context menu.
Start an isolated local Vite preview. Requires Python Playwright and Chromium.
Usage: python scripts/workspace-menus-browser.py --url http://127.0.0.1:4173
Optional: --chromium /path/to/chromium --screenshots ./output/menu-check
No existing browser profile, public site or real workspace is used.
"""
import argparse
import json
from pathlib import Path
from urllib.parse import urlsplit

from playwright.sync_api import sync_playwright

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("--url", required=True)
parser.add_argument("--chromium")
parser.add_argument("--screenshots", type=Path)
parser.add_argument("--case", choices=("desktop-light", "desktop-dark", "phone-light", "phone-dark"))
args = parser.parse_args()
parts = urlsplit(args.url)
if parts.scheme not in ("http", "https") or parts.hostname not in ("localhost", "127.0.0.1", "::1"):
    parser.error("This check only runs against a loopback preview.")
url = args.url.rstrip("/")
cases = {"desktop-light": (1440, "light", "en"), "phone-dark": (390, "dark", "zh"),
         "phone-light": (320, "light", "zh"), "desktop-dark": (1440, "dark", "en")}
style = """s=>[s.backgroundColor,s.color,s.borderTopWidth,s.borderTopColor,
                s.borderTopLeftRadius,s.fontSize,s.fontFamily,s.boxShadow]"""


def run(browser, key):
    width, theme, lang = cases[key]
    touch = width < 600
    context = browser.new_context(viewport={"width": width, "height": 850}, color_scheme=theme,
                                  locale="zh-CN" if lang == "zh" else "en-US", has_touch=touch,
                                  is_mobile=touch, reduced_motion="reduce")
    try:
        page = context.new_page()
        page.set_default_timeout(12000)
        page.route("**/*", lambda r: r.continue_() if r.request.url.startswith((url+"/", "data:", "blob:")) else r.abort())
        prefs = {"language": lang, "theme": theme, "useSystemTheme": False, "activeMode": "execute",
                 "onboardingCompleted": True, "onboarding": {"status": "completed"}}
        page.add_init_script("localStorage.setItem('planner-preview-settings', JSON.stringify("+json.dumps(prefs)+"))")
        page.goto(url+"/app?preview=local", wait_until="domcontentloaded")
        page.locator(".df-app.theme-"+theme).wait_for(timeout=45000)
        page.locator("[data-project-title]").first.wait_for(state="attached", timeout=45000)
        drawer = page.locator(".df-mobile-candidates-trigger:visible")
        if touch and drawer.count() and drawer.first.get_attribute("aria-expanded") != "true":
            drawer.first.tap()

        title = page.locator("[data-project-title]:visible").first
        title.click(button="right")
        reference = page.locator(".ui-context-panel[role=menu]:visible").first
        expected = reference.evaluate("n=>("+style+")(getComputedStyle(n))")
        if touch:
            reference.get_by_role("menuitem", name="编辑项目", exact=True).tap()
        else:
            page.keyboard.press("Escape")
            reference.wait_for(state="hidden")
            shelf = page.locator(".df-shelf-title-button:visible").first
            shelf.click()
            menu = page.locator(".ui-narrow-menu:visible").first
            menu.wait_for()
            assert menu.evaluate("n=>("+style+")(getComputedStyle(n))") == expected
            page.keyboard.press("Escape")
            menu.wait_for(state="hidden")
            title.click()

        field = page.locator(".df-project-detail select").first
        field.wait_for()
        field.scroll_into_view_if_needed()
        assert field.evaluate("e=>getComputedStyle(e).appearance==='base-select'")
        (field.tap if touch else field.click)()
        assert field.evaluate("e=>e.matches(':open')")
        assert field.evaluate("n=>("+style+")(getComputedStyle(n,'::picker(select)'))") == expected
        opt = field.locator('option[value="paused"]')
        box = opt.bounding_box()
        assert box and box["x"] >= 0 and box["x"]+box["width"] <= width+1
        assert box["height"] >= (44 if touch else 34)
        if args.screenshots:
            args.screenshots.mkdir(parents=True, exist_ok=True)
            page.screenshot(path=str(args.screenshots / (key+".png")))
        (opt.tap if touch else opt.click)()
        assert field.input_value() == "paused"

        field.focus()
        page.keyboard.press("Space")
        assert field.evaluate("e=>e.matches(':open')")
        page.keyboard.press("ArrowUp")
        page.keyboard.press("Escape")
        assert field.input_value() == "paused"
        assert field.evaluate("e=>!e.matches(':open') && e===document.activeElement")
        if lang == "en":
            page.keyboard.type("In")
            assert field.input_value() == "active"
        page.keyboard.press("Tab")
        assert field.evaluate("e=>e!==document.activeElement")
        print(key, "PASS", "row", box["height"], flush=True)
    finally:
        context.close()


with sync_playwright() as p:
    for case in ([args.case] if args.case else cases):
        browser = p.chromium.launch(executable_path=args.chromium,
                                    args=["--disable-dev-shm-usage", "--disable-gpu", "--renderer-process-limit=2"])
        try:
            run(browser, case)
        finally:
            browser.close()
