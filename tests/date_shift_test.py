"""Checks that the workspace calendar moves with the visit date. Not deployed.

    python tests/date_shift_test.py [http://127.0.0.1:3000] [output-dir]
"""
import asyncio
import datetime as dt
import os
import sys

from playwright.async_api import async_playwright

URL = sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:3000"
OUT = sys.argv[2] if len(sys.argv) > 2 else "/tmp/recova-shots"
os.makedirs(OUT, exist_ok=True)


async def main() -> None:
    async with async_playwright() as p:
        browser = await p.chromium.launch(channel="chrome", headless=True)
        ctx = await browser.new_context(viewport={"width": 1440, "height": 900})
        page = await ctx.new_page()
        errors: list[str] = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        await page.clock.install(time=dt.datetime(2027, 4, 14, 10, 0, tzinfo=dt.timezone.utc))
        await page.goto(URL + "/")
        await page.wait_for_selector("tr.click", timeout=30000)
        await page.wait_for_timeout(500)
        for r in await page.locator("tr.click").all():
            cells = await r.locator("td").all_inner_texts()
            print(" | ".join(c.replace("\n", " / ") for c in cells))
        print("attention:")
        for li in await page.locator(".attention li").all_inner_texts():
            print("  -", li.replace("\n", " / "))
        await page.screenshot(path=f"{OUT}/11-future-events.png", full_page=True)
        print("errors:", errors or "none")
        await browser.close()


asyncio.run(main())
