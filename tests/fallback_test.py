"""When the company assistant cannot answer, users are told why and can switch to their own key. Not deployed.

Start a server whose company key does not work, then run this test with a working personal Gemini key:

    GEMINI_API_KEY=not-a-real-key node tools/dev-server.mjs 3001
    PERSONAL_KEY=... python tests/fallback_test.py http://127.0.0.1:3001
"""
import asyncio
import os
import sys

from playwright.async_api import async_playwright

URL = sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:3001"
KEY = os.environ.get("PERSONAL_KEY", "")
results: list[tuple[str, bool]] = []


def check(name: str, ok: bool) -> None:
    results.append((name, bool(ok)))
    print(("PASS " if ok else "FAIL ") + name, flush=True)


async def main() -> None:
    async with async_playwright() as p:
        browser = await p.chromium.launch(channel="chrome", headless=True)
        page = await browser.new_page(viewport={"width": 1440, "height": 900})
        errors: list[str] = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        await page.goto(URL + "/")
        await page.wait_for_selector("tr.click", timeout=30000)
        check("company account is the default", "Company account" in await page.inner_text(".assist"))

        # Ask while the company key fails: standard answer, a reason and a way to use one's own key
        await page.goto(URL + "/#/event/evt-2026-014/ask")
        await page.fill("#q", "Which bidder do you recommend and why?")
        await page.press("#q", "Enter")
        await page.locator(".msg.assistant").first.wait_for(timeout=120000)
        await page.locator(".thinking").wait_for(state="detached", timeout=120000)
        note = page.locator(".msg-note")
        check("failed answer explains why", await note.count() == 1 and "standard analysis" in await note.inner_text())
        check("failed answer offers the user's own key", await page.locator(".msg-note [data-own-key]").count() == 1)

        # Report: the summary falls back and says so
        await page.click('.tabs button[data-tab="report"]')
        await page.locator("#report-doc h1").wait_for(timeout=120000)
        check("report says the summary used standard analysis", await page.locator("#report-doc .callout [data-own-key]").count() == 1)

        if not KEY:
            print("PERSONAL_KEY not set; skipping the switch to a personal key")
        else:
            await page.click('.tabs button[data-tab="ask"]')
            await page.locator(".msg-note [data-own-key]").click()
            await page.wait_for_selector("#pk-form:not(.hidden)")
            check("own-key button opens the dialog on personal key", await page.locator('input[name="svcmode"][value="personal"]:checked').count() == 1)
            check("dialog links to a free key", await page.locator('#pk-form a[href*="aistudio.google.com"]').count() == 1)
            await page.fill("#pk-key", KEY)
            await page.click("#as-save")
            await page.wait_for_selector(".modal", state="detached", timeout=90000)
            check("Ask shows the user's own key in use", "Your own key" in await page.inner_text("#ask-svc"))
            await page.fill("#q", "Compare warranty offered by each bidder")
            await page.press("#q", "Enter")
            await page.locator(".msg.assistant").nth(1).wait_for(timeout=120000)
            await page.locator(".thinking").wait_for(state="detached", timeout=120000)
            last = page.locator(".msg.assistant").nth(1)
            check("answer with own key has no failure note", await last.locator(".msg-note").count() == 0)
            await page.click('.tabs button[data-tab="report"]')
            await page.locator("#report-doc h1").wait_for(timeout=120000)
            check("report summary written with own key", await page.locator("#report-doc .callout [data-own-key]").count() == 0)
            await page.goto(URL + "/#/events")
            await page.wait_for_selector(".assist")
            check("events card shows the personal key", "Personal key" in await page.inner_text(".assist"))

        check("no page errors", not errors)
        await browser.close()
    failed = [n for n, ok in results if not ok]
    print(f"\n{len(results) - len(failed)}/{len(results)} checks passed")
    sys.exit(1 if failed else 0)


asyncio.run(main())
