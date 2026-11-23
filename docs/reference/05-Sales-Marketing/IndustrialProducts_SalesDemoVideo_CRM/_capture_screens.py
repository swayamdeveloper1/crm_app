"""Screenshot each prototype scene at 1600x1000 (x1.25 for sharpness) into screens/."""
import datetime
import os
from playwright.sync_api import sync_playwright
from scenes import SCENES

HERE = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.normpath(os.path.join(HERE, "..", "..", "02-Design", "IndustrialProducts_Design_CRM-Screens.html"))
OUT = os.path.join(HERE, "screens")
os.makedirs(OUT, exist_ok=True)

with sync_playwright() as p:
    browser = p.chromium.launch()
    page = browser.new_page(viewport={"width": 1600, "height": 1000}, device_scale_factor=1.25)
    # Fixed mid-morning clock so on-screen times look like a working day.
    page.clock.set_fixed_time(datetime.datetime(2026, 10, 27, 11, 5))
    page.goto("file:///" + SRC.replace("\\", "/"))
    page.evaluate("document.fonts.ready")
    page.wait_for_timeout(600)
    for s in SCENES:
        if s["kind"] != "screen":
            continue
        page.evaluate(s["js"])
        if s["id"] != "09_followups":  # the "Visit saved" toast belongs only on the follow-ups scene
            page.evaluate("document.getElementById('toast').classList.remove('show')")
        page.wait_for_timeout(400)
        path = os.path.join(OUT, s["id"] + ".png")
        page.screenshot(path=path)
        print("wrote", path)
    browser.close()
