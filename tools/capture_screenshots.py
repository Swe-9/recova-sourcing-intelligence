"""Capture the README screenshots into docs/images. Not deployed.

    node tools/dev-server.mjs 3000
    python tools/capture_screenshots.py [http://127.0.0.1:3000]

Needs Playwright (pip install playwright) and Google Chrome.
"""
import asyncio
import os
import sys

from playwright.async_api import async_playwright

URL = sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:3000"
OUT = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "docs", "images")
EVENT = "evt-2026-014"
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def access_code():
    env = os.path.join(ROOT, ".env.local")
    if os.environ.get("ACCESS_CODE") or not os.path.exists(env):
        return os.environ.get("ACCESS_CODE", "")
    return next((l.split("=", 1)[1].strip() for l in open(env, encoding="utf-8") if l.startswith("ACCESS_CODE=")), "")


async def snap(page, name, clip_height=None, full=False):
    await page.wait_for_timeout(400)
    opts = {"path": os.path.join(OUT, f"{name}.jpg"), "type": "jpeg", "quality": 86}
    if full:
        opts["full_page"] = True
    elif clip_height:
        opts["clip"] = {"x": 0, "y": 0, "width": page.viewport_size["width"], "height": clip_height}
    await page.screenshot(**opts)
    print("saved", name)


async def main():
    os.makedirs(OUT, exist_ok=True)
    async with async_playwright() as p:
        browser = await p.chromium.launch(channel="chrome", headless=True)
        ctx = await browser.new_context(viewport={"width": 1440, "height": 900}, device_scale_factor=1.5)
        await ctx.add_init_script("localStorage.setItem('recova.tourSeen', '1')")  # no tour invitation in the pictures
        page = await ctx.new_page()
        await page.goto(URL + "/")
        await page.locator("tr.click").first.wait_for(timeout=30000)
        if (await page.evaluate("fetch('/api/assistant').then(r => r.json())")).get("access_code_required"):
            await page.click("#as-change")
            await page.fill("#ac-code", access_code())
            await page.click("#as-save")
            await page.wait_for_selector(".modal", state="detached", timeout=60000)
        await page.reload()
        await page.locator("tr.click").first.wait_for(timeout=30000)
        await page.wait_for_timeout(900)
        await snap(page, "events", clip_height=900)

        await page.goto(f"{URL}/#/event/{EVENT}/summary")
        await page.wait_for_selector(".kpi.lead")
        await snap(page, "summary", clip_height=900)
        await page.evaluate("window.scrollTo(0, document.querySelector('#scatter').getBoundingClientRect().top + window.scrollY - 76)")
        await page.wait_for_timeout(700)
        await snap(page, "summary-charts")
        for tab in ["commercial", "technical", "discrepancies", "savings"]:
            await page.goto(f"{URL}/#/event/{EVENT}/{tab}")
            await page.wait_for_selector("#tab-content .panel")
            await snap(page, tab, clip_height=900)

        await page.goto(f"{URL}/#/event/{EVENT}/documents")
        await page.wait_for_selector("tr[data-id]")
        await page.locator('tr[data-id]:has-text("Shreeji") [data-act="view"]').click()
        await page.wait_for_selector(".modal table.edit")
        await snap(page, "document", clip_height=900)
        await page.keyboard.press("Escape")

        await page.goto(f"{URL}/#/event/{EVENT}/ask")
        await page.wait_for_selector("#q")
        await page.fill("#q", "Which bidder do you recommend, and what must be closed before award?")
        await page.press("#q", "Enter")
        await page.locator(".msg.assistant").first.wait_for(timeout=120000)
        await page.locator(".thinking").wait_for(state="detached", timeout=120000)
        await snap(page, "ask", clip_height=900)

        await page.goto(f"{URL}/#/event/{EVENT}/report")
        await page.locator("#report-doc h1").wait_for(timeout=120000)
        await snap(page, "report", clip_height=900)

        await page.goto(f"{URL}/#/event/{EVENT}/criteria")
        await page.wait_for_selector("#p-cat")
        await snap(page, "settings", clip_height=900)

        await page.goto(f"{URL}/#/tour")
        await page.locator('.tour-bubble[data-step="1"]').wait_for(timeout=30000)
        for n in range(2, 13):
            await page.keyboard.press("ArrowRight")
            await page.locator(f'.tour-bubble[data-step="{n}"]:not(.moving)').wait_for(timeout=30000)
        await page.wait_for_timeout(500)
        await snap(page, "tour", clip_height=900)
        await page.keyboard.press("Escape")

        m = await ctx.new_page()
        await m.set_viewport_size({"width": 390, "height": 844})
        await m.goto(f"{URL}/#/event/{EVENT}/summary")
        await m.wait_for_selector(".kpi.lead")
        await snap(m, "mobile", clip_height=844)
        await browser.close()


asyncio.run(main())
