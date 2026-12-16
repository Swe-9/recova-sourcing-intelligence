"""End-to-end test of assistant access : company account and personal key. Not deployed.

    node tools/dev-server.mjs 3000                     # serves the site + /api/assistant using .env.local
    PERSONAL_KEY=... python tests/assistant_test.py [http://127.0.0.1:3000] [output-dir]
"""
import asyncio
import os
import sys

from playwright.async_api import async_playwright

URL = sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:3000"
OUT = sys.argv[2] if len(sys.argv) > 2 else "/tmp/recova-assistant-shots"
KEY = os.environ.get("PERSONAL_KEY", "")
os.makedirs(OUT, exist_ok=True)


async def ask(page, q, n):
    await page.fill("#q", q)
    await page.click("#send")
    await page.locator(".msg.assistant").nth(n - 1).wait_for(timeout=120000)
    await page.locator(".thinking").wait_for(state="detached", timeout=120000)
    msgs = await page.query_selector_all(".msg.assistant")
    return (await msgs[-1].inner_text())[:300].replace("\n", " ")


async def main() -> None:
    async with async_playwright() as p:
        browser = await p.chromium.launch(channel="chrome", headless=True)
        ctx = await browser.new_context(viewport={"width": 1440, "height": 900})
        page = await ctx.new_page()
        errors: list[str] = []
        calls = {"company": 0, "gemini": 0}
        page.on("pageerror", lambda e: errors.append(f"pageerror: {e}"))
        page.on("console", lambda m: errors.append(f"console.{m.type}: {m.text}") if m.type == "error" else None)
        page.on("request", lambda r: calls.__setitem__("company", calls["company"] + 1) if r.method == "POST" and r.url.endswith("/api/assistant")
                else calls.__setitem__("gemini", calls["gemini"] + 1) if "generativelanguage.googleapis.com" in r.url and r.method == "POST" else None)

        await page.goto(URL + "/")
        await page.wait_for_selector(".assist", timeout=30000)
        print("assistant card:", (await page.inner_text(".assist")).replace("\n", " | "))

        await page.click("tr.click >> text=HMP-2")
        await page.wait_for_selector(".tabs")
        await page.click('.tabs button[data-tab="ask"]')
        text = await ask(page, "Which bidder do you recommend and why? Mention the main risks.", 1)
        print("company answer:", text[:200], "| gateway calls:", calls["company"])
        await page.screenshot(path=f"{OUT}/1-ask-company.png")
        await page.click('.tabs button[data-tab="report"]')
        await page.wait_for_selector("#report-doc h1", timeout=120000)
        print("report summary:", (await page.inner_text("#report-doc h2 + p"))[:220])

        if KEY:
            await page.goto(URL + "/#/events")
            await page.click("#as-change")
            await page.click('label.svc-opt:has(input[value="personal"])')
            await page.select_option("#pk-provider", "gemini")
            await page.fill("#pk-key", KEY)
            await page.screenshot(path=f"{OUT}/2-personal-form.png")
            await page.click("#as-save")
            await page.wait_for_selector(".modal", state="detached", timeout=60000)
            print("assistant card:", (await page.inner_text(".assist")).replace("\n", " | "))
            print("key stored in browser:", await page.evaluate("localStorage.getItem('recova.personalKey') !== null"))
            await page.click("tr.click >> text=HMP-2")
            await page.wait_for_selector(".tabs")
            await page.click('.tabs button[data-tab="ask"]')
            before = calls["gemini"]
            text = await ask(page, "Compare the material of construction offered by each bidder.", 2)
            print("personal answer:", text[:200], "| direct provider calls:", calls["gemini"] - before)
            await page.screenshot(path=f"{OUT}/3-ask-personal.png")
            await page.goto(URL + "/#/events")
            await page.click("#as-change")
            await page.click('label.svc-opt:has(input[value="personal"])')
            await page.click("#pk-remove")
            await page.wait_for_timeout(300)
            print("after remove:", (await page.inner_text(".assist")).replace("\n", " | "),
                  "| stored:", await page.evaluate("localStorage.getItem('recova.personalKey') !== null"))
        print("ERRORS:" if errors else "no console errors")
        for e in errors:
            print("  ", e[:300])
        await browser.close()


asyncio.run(main())
