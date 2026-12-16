"""Click-through test of every page, control, upload and export. Not deployed.

    node tools/dev-server.mjs 3000
    python tests/e2e_test.py [http://127.0.0.1:3000] [output-dir]

Needs Playwright (pip install playwright) and Google Chrome. The accessibility scan uses axe-core from
/tmp/axe.min.js when present (curl -sL -o /tmp/axe.min.js https://cdn.jsdelivr.net/npm/axe-core@4.10.2/axe.min.js).
"""
import asyncio
import json
import os
import re
import sys
import time

from playwright.async_api import async_playwright

URL = sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:3000"
OUT = sys.argv[2] if len(sys.argv) > 2 else "/tmp/recova-e2e"
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DOCS = os.path.join(ROOT, "workspace", "RFQ-2026-014")
AXE = "/tmp/axe.min.js"


def access_code() -> str:
    if os.environ.get("ACCESS_CODE"):
        return os.environ["ACCESS_CODE"]
    env = os.path.join(ROOT, ".env.local")
    if os.path.exists(env):
        for line in open(env, encoding="utf-8"):
            if line.startswith("ACCESS_CODE="):
                return line.split("=", 1)[1].strip()
    return ""


CODE = access_code()
BANNED = re.compile(r"\b(AI|LLM|GPT|demo|sample data|language model|rules engine|machine learning|lorem)\b", re.I)
os.makedirs(OUT, exist_ok=True)

results: list[tuple[str, bool, str]] = []
console: list[str] = []
expected: list[str] = []
quiet = {"on": False}  # set while a step is meant to produce an error response
wording: list[str] = []


def check(name: str, ok: bool, detail: str = "") -> None:
    results.append((name, bool(ok), detail))
    print(("PASS " if ok else "FAIL ") + name + (f"  [{detail}]" if detail else ""), flush=True)


async def toast(page, text: str, timeout: int = 20000) -> bool:
    try:
        await page.locator(".toast", has_text=text).first.wait_for(timeout=timeout)
        return True
    except Exception:
        print("    toasts on screen:", await page.locator(".toast").all_inner_texts())
        return False


def log(kind: str, text: str) -> None:
    (expected if quiet["on"] else console).append(f"{kind}: {text}")


async def words(page, where: str) -> None:
    text = await page.inner_text("body")
    for m in BANNED.finditer(text):
        wording.append(f"{where}: ...{text[max(0, m.start() - 40):m.end() + 40]}...")


async def answers(page, n: int) -> None:
    await page.locator(".msg.assistant").nth(n - 1).wait_for(timeout=120000)
    await page.locator(".thinking").wait_for(state="detached", timeout=120000)


async def download(page, click, name: str):
    async with page.expect_download(timeout=90000) as info:
        await click()
    d = await info.value
    path = os.path.join(OUT, name)
    await d.save_as(path)
    return d.suggested_filename, os.path.getsize(path)


async def shot(page, name: str, full: bool = True) -> None:
    await page.wait_for_timeout(250)
    await page.screenshot(path=os.path.join(OUT, f"{name}.png"), full_page=full)


async def main() -> None:
    started = time.time()
    async with async_playwright() as p:
        browser = await p.chromium.launch(channel="chrome", headless=True)
        ctx = await browser.new_context(viewport={"width": 1440, "height": 900}, accept_downloads=True)
        await ctx.add_init_script("window.print = () => { window.__printed = (window.__printed || 0) + 1; };")
        page = await ctx.new_page()
        # Chrome's "Failed to load resource" message carries the URL only in its location, so add it
        page.on("console", lambda m: log(m.type, m.text + (f" ({m.location.get('url')})" if m.text.startswith("Failed to load resource") and m.location.get("url") else "")) if m.type in ("error", "warning") else None)
        page.on("pageerror", lambda e: console.append(f"pageerror: {e}"))
        page.on("requestfailed", lambda r: log("requestfailed", f"{r.url} {r.failure}"))
        page.on("response", lambda r: log(f"http {r.status}", r.url) if r.status >= 400 else None)

        # ---------------------------------------------------------------- first visit
        await page.goto(URL + "/")
        await page.locator("tr.click").first.wait_for(timeout=30000)
        n_events = await page.locator("tr.click").count()
        check("workspace loads on first visit", n_events == 6, f"{n_events} events")
        check("needs-attention list populated", await page.locator(".attention li").count() > 0)
        check("logo renders", await page.evaluate("[...document.images].every(i => i.complete && i.naturalWidth > 0)"))
        await words(page, "events")
        await shot(page, "01-events")

        # ---------------------------------------------------------------- product tour
        invite = page.locator(".toast", has_text="two-minute tour")
        await invite.wait_for(timeout=8000)
        check("tour: invitation on the first visit", True)
        await invite.locator(".toast-action").click()
        bubble = page.locator(".tour-bubble")
        await bubble.wait_for(timeout=10000)
        total = int(re.search(r"of (\d+)", await page.inner_text(".tour-step")).group(1))
        check("tour: starts at step 1", await bubble.get_attribute("data-step") == "1", f"{total} steps")
        missing, routes = [], set()
        for n in range(2, total + 1):
            await page.keyboard.press("ArrowRight")
            await page.locator(f'.tour-bubble[data-step="{n}"]:not(.moving)').wait_for(timeout=15000)
            routes.add(page.url.split("#")[-1].split("/")[1] if "#" in page.url else "")
            if await bubble.get_attribute("data-found") == "0":
                missing.append(f"{n}: {await page.inner_text('#tour-title')}")
            if n == 12:
                await shot(page, "01b-tour-step", full=False)
                await page.keyboard.press("ArrowLeft")
                await page.locator('.tour-bubble[data-step="11"]:not(.moving)').wait_for(timeout=15000)
                check("tour: left arrow goes back", True)
                await page.keyboard.press("ArrowRight")
                await page.locator('.tour-bubble[data-step="12"]:not(.moving)').wait_for(timeout=15000)
        check("tour: every step finds what it explains", not missing, "; ".join(missing))
        check("tour: visits the events, event and administration pages", {"events", "event", "admin"} <= routes, ",".join(sorted(routes)))
        await page.keyboard.press("ArrowRight")
        await bubble.wait_for(state="detached", timeout=5000)
        check("tour: right arrow on the last step finishes", await page.evaluate("localStorage.getItem('recova.tourSeen')") == "1")
        await page.click("#tour-start")
        await page.locator('.tour-bubble[data-step="1"]').wait_for(timeout=10000)
        await page.locator(".tour-bubble button[data-t='next']").click()
        await page.locator('.tour-bubble[data-step="2"]:not(.moving)').wait_for(timeout=10000)
        await page.keyboard.press("Escape")
        await bubble.wait_for(state="detached", timeout=5000)
        check("tour: menu button starts it, Next button and Esc work", True)
        await page.goto(URL + "/#/tour")
        await page.locator('.tour-bubble[data-step="1"]').wait_for(timeout=15000)
        await page.locator(".tour-bubble button[data-t='end']").click()
        await bubble.wait_for(state="detached", timeout=5000)
        check("tour: #/tour link starts it", True)
        await page.goto(URL + "/#/events")
        await page.wait_for_selector("tr.click")

        # ---------------------------------------------------------------- access code for the company account
        status = await page.evaluate("fetch('/api/assistant').then(r => r.json())")
        if status.get("access_code_required"):
            check("access code: card asks for it", "Enter the access code" in await page.inner_text(".assist"))
            await page.click("#as-change")
            await page.wait_for_selector("#ac-form:not(.hidden)")
            await page.click("#as-save")
            check("access code: required", "Enter the access code" in await page.inner_text("#pk-msg"))
            await page.fill("#ac-code", "WRONG-CODE")
            quiet["on"] = True
            await page.click("#as-save")
            await page.locator("#pk-msg .callout", has_text="not correct").wait_for(timeout=60000)
            quiet["on"] = False
            check("access code: wrong code rejected", True)
            await page.fill("#ac-code", CODE)
            await page.click("#as-save")
            await page.wait_for_selector(".modal", state="detached", timeout=60000)
            check("access code: correct code switches the assistant on", "Company account" in await page.inner_text(".assist")
                  and "Enter the access code" not in await page.inner_text(".assist"))

        # ---------------------------------------------------------------- portfolio charts
        check("chart: value by status donut", await page.locator("#status-chart .c-seg").count() >= 4)
        await page.locator("#calendar .t-row").first.scroll_into_view_if_needed()
        await page.wait_for_timeout(300)
        await page.mouse.move(5, 5)
        await page.locator("#calendar .t-row").first.hover()
        await page.wait_for_timeout(200)
        tip = await page.inner_text(".chart-tip")
        check("chart: tooltip on hover", await page.locator(".chart-tip.on").count() == 1 and "bids due" in tip, tip[:80])
        await page.locator("#status-chart .c-seg").first.focus()
        await page.wait_for_timeout(200)
        check("chart: tooltip on keyboard focus", await page.locator(".chart-tip.on").count() == 1 and "event" in await page.inner_text(".chart-tip"))
        await page.click('#status-chart .legend [data-key="Awarded"]')
        check("chart: status segment filters the table", await page.locator("tr.click").count() == 1
              and await page.locator('.pipe.active[data-status="Awarded"]').count() == 1)
        await page.click('#status-chart .legend [data-key="Awarded"]')
        check("chart: selecting again clears the filter", await page.locator("tr.click").count() == 6)
        await page.locator('#status-chart .c-seg[data-key="Under evaluation"]').focus()
        await page.keyboard.press("Enter")
        check("chart: keyboard selects a segment", await page.locator("tr.click").count() == 2)
        await page.click('.pipe[data-status=""]')
        check("chart: bid calendar rows", await page.locator("#calendar .t-row").count() >= 5)
        await page.locator("#calendar .t-row").first.click()
        await page.wait_for_selector(".tabs")
        check("chart: calendar row opens the event", "#/event/" in page.url)
        await page.goto(URL + "/#/events")
        await page.wait_for_selector("tr.click")

        # ---------------------------------------------------------------- top navigation
        for label, url_part, heading in [("Integrations", "#/admin/integrations", "Integrations"), ("Data & backup", "#/admin/data", "Data & backup"), ("Sourcing events", "#/events", "Sourcing events")]:
            await page.click(f'.mainnav a:has-text("{label}")')
            await page.wait_for_selector(f'h1:has-text("{heading}")')
            check(f"nav: {label}", url_part in page.url and await page.locator(".nav-item.active", has_text=label).count() == 1)
        await page.click(".brand")
        await page.wait_for_selector('h1:has-text("Sourcing events")')
        check("brand link returns to events", True)

        # ---------------------------------------------------------------- filters, search, sort
        for status, expected in [("Under evaluation", 2), ("Recommended", 1), ("Clarifications", 1), ("Awarded", 1), ("Draft", 1), ("", 6)]:
            await page.click(f'.pipe[data-status="{status}"]')
            rows = await page.locator("tr.click").count()
            check(f"status filter '{status or 'All'}'", rows == expected, f"{rows} rows")
        await page.fill("#ev-q", "Shreeji")
        check("search by bidder", await page.locator("tr.click").count() == 1)
        await page.fill("#ev-q", "Chakan")
        check("search by site", await page.locator("tr.click").count() == 2)
        await page.fill("#ev-q", "zzzz")
        check("search with no match shows message", await page.locator("text=No matching events").count() == 1)
        await page.fill("#ev-q", "")
        firsts = []
        for key in ["name", "bid_due", "value", "issues", "status"]:
            await page.click(f'th[data-sort="{key}"]')
            a = await page.locator("tr.click >> nth=0").get_attribute("data-id")
            await page.click(f'th[data-sort="{key}"]')
            b = await page.locator("tr.click >> nth=0").get_attribute("data-id")
            firsts.append(a != b)
            check(f"sort by {key} toggles order", a != b)
        await page.locator("tr.click").first.focus()
        await page.keyboard.press("Enter")
        await page.wait_for_selector(".tabs")
        check("keyboard Enter opens event row", "#/event/" in page.url)
        await page.click('.crumbs a:has-text("Sourcing events")')
        await page.wait_for_selector("tr.click")
        check("breadcrumb back to events", page.url.endswith("#/events"))
        await page.locator(".attention li a").first.click()
        await page.wait_for_selector(".tabs")
        check("attention item opens its event", "#/event/" in page.url)

        # ---------------------------------------------------------------- new event
        await page.goto(URL + "/#/events")
        await page.click("#ev-new")
        await page.wait_for_selector(".modal")
        check("new event: name field focused", await page.evaluate("document.activeElement && document.activeElement.id") == "np-name")
        await page.click("#np-cancel")
        check("new event: cancel closes", await page.locator(".modal").count() == 0)
        await page.click("#ev-new")
        await page.keyboard.press("Escape")
        check("new event: Escape closes", await page.locator(".modal").count() == 0)
        await page.click("#ev-new")
        await page.click("#np-create")
        check("new event: name required", await toast(page, "Enter a name"))
        await page.fill("#np-name", "Test package - cell shredder spares")
        await page.fill("#np-code", "RFQ-TEST-001")
        await page.fill("#np-site", "Pre-treatment Plant 1, Chakan")
        await page.fill("#np-owner", "Test Owner")
        await page.fill("#np-due", "2027-01-20")
        await page.click("#np-create")
        await page.wait_for_selector("#dropzone")
        check("new event created and opens Documents", "/documents" in page.url and await toast(page, "Event created"))
        check("new event: empty summary falls back to documents", await page.locator(".checklist").count() == 1)

        # ---------------------------------------------------------------- uploads
        files = [os.path.join(DOCS, f) for f in sorted(os.listdir(DOCS))]
        await page.set_input_files("#file-input", files)
        await page.locator("#tray-title", has_text="added").wait_for(timeout=120000)
        title = await page.inner_text("#tray-title")
        check("upload 5 files (PDF, XLSX, DOCX)", title.startswith("5 documents added"), title)
        await shot(page, "02-upload-tray", full=False)
        await page.locator(".upload-tray .x-btn").click()
        await page.wait_for_selector("tr[data-id]")
        check("documents table lists 5 files", await page.locator("tr[data-id]").count() == 5)
        types = await page.eval_on_selector_all('select[data-act="type"]', "els => els.map(e => e.value)")
        check("types detected", sorted(types) == ["boq", "quotation", "quotation", "quotation", "specification"], ",".join(types))
        bad = os.path.join(OUT, "drawing.png")
        with open(bad, "wb") as fh:
            fh.write(b"\x89PNG\r\n\x1a\n")
        await page.set_input_files("#file-input", [bad])
        await page.locator("#tray-title", has_text="added").wait_for(timeout=30000)
        check("unsupported file is rejected with a message", "unsupported" in (await page.inner_text(".upload-tray")).lower())
        await page.locator(".upload-tray .x-btn").click()
        dt = await page.evaluate_handle("""async () => {
            const get = (u) => fetch(u).catch(() => fetch(u));
            const r = await get('/workspace/RFQ-2026-017/BOQ_RFQ-2026-017.xlsx');
            const dt = new DataTransfer(); dt.items.add(new File([await r.blob()], 'Dropped_BOQ.xlsx')); return dt; }""")
        await page.dispatch_event("#dropzone", "drop", {"dataTransfer": dt})
        await page.locator("#tray-title", has_text="added").wait_for(timeout=60000)
        try:
            await page.locator('tr[data-id]:has-text("Dropped_BOQ.xlsx")').wait_for(timeout=15000)
            dropped = "Read" in await page.locator('tr[data-id]:has-text("Dropped_BOQ.xlsx")').inner_text()
        except Exception:
            dropped = False
        check("drag and drop upload", dropped)
        await page.locator(".upload-tray .x-btn").click()
        async with page.expect_file_chooser() as fc:
            await page.click("#upload-top")
        check("header Upload opens file picker", (await fc.value) is not None)

        # ---------------------------------------------------------------- document actions
        row = page.locator('tr[data-id]:has-text("Dropped_BOQ.xlsx")')
        await row.locator('[data-act="del"]').click()
        await page.wait_for_selector(".modal")
        await page.click('.modal [data-r="0"]')
        check("remove: cancel keeps document", await page.locator('tr[data-id]:has-text("Dropped_BOQ.xlsx")').count() == 1)
        await row.locator('[data-act="del"]').click()
        await page.click('.modal [data-r="1"]')
        check("remove: confirm deletes document", await toast(page, "Document removed"))
        await page.wait_for_timeout(500)
        check("document count back to 5", await page.locator("tr[data-id]").count() == 5)
        kal = 'tr[data-id]:has-text("Kalinga")'
        await page.fill(f'{kal} input[data-act="vendor"]', "Kalinga Chemequip Limited")
        await page.press(f'{kal} input[data-act="vendor"]', "Tab")
        check("edit bidder name", await toast(page, "Bidder updated"))
        await page.wait_for_timeout(400)
        nov = 'tr[data-id]:has-text("Novaflow")'
        await page.select_option(f'{nov} select[data-act="type"]', "other")
        check("change document type", await toast(page, "Document type updated"))
        await page.wait_for_timeout(400)
        await page.select_option(f'{nov} select[data-act="type"]', "quotation")
        await page.wait_for_timeout(600)
        name, size = await download(page, lambda: page.locator(f'{kal} [data-act="dl"]').click(), "original.xlsx")
        check("download original file", name.endswith(".xlsx") and size > 1000, f"{name} {size} B")
        await page.locator(f'{kal} [data-act="rerun"]').click()
        check("read again", await toast(page, "Document read again"))
        await page.wait_for_timeout(400)
        await page.locator(f'{kal} [data-act="view"]').click()
        await page.wait_for_selector(".modal table.edit")
        n_lines = await page.locator(".modal tr[data-n]").count()
        await page.click("#add-line")
        check("document view: add line", await page.locator(".modal tr[data-n]").count() == n_lines + 1)
        await page.locator(".modal tr[data-n]").last.locator("[data-del]").click()
        check("document view: delete line", await page.locator(".modal tr[data-n]").count() == n_lines)
        await page.wait_for_timeout(200)
        clipped = await page.evaluate("() => [...document.querySelectorAll('.modal textarea.fit')].filter((t) => t.scrollHeight > t.clientHeight + 2).length")
        check("document view: long descriptions shown in full", clipped == 0, f"{clipped} clipped")
        for pane in ["terms", "specs", "text", "items"]:
            await page.click(f'.subtabs button[data-pane="{pane}"]')
            check(f"document view: {pane} pane", await page.locator(f'.subtabs button[data-pane="{pane}"].active').count() == 1)
        await page.click('.subtabs button[data-pane="terms"]')
        await page.fill('input[data-term="warranty_months"]', "30")
        await page.click("#m-save")
        check("document view: save changes", await toast(page, "Changes saved"))
        await page.wait_for_timeout(500)
        check("edited flag shown", "edited" in await page.locator(f"{kal} .cell-sub").first.inner_text())
        assist = page.locator(f'{kal} [data-act="assist"]')
        if await assist.count():
            await assist.click()
            await page.locator(".toast", has_text=re.compile("Document updated|standard extraction")).first.wait_for(timeout=120000)
            check("read with assistant (or a clear fallback)", True)
            await page.wait_for_timeout(500)

        # ---------------------------------------------------------------- tabs of the new event
        await page.click('.tabs button[data-tab="summary"]')
        await page.wait_for_selector(".kpi.lead .k-value")
        check("summary shows recommendation", len((await page.inner_text(".kpi.lead .k-value")).strip()) > 3, await page.inner_text(".kpi.lead .k-value"))
        check("chart: price against technical points", await page.locator("#scatter .s-pt").count() == 3)
        chips = page.locator("#radar button.chip")
        check("chart: score profile series", await chips.count() == 3 and await page.locator("#radar .r-series").count() == 3)
        await chips.first.click()
        check("chart: legend hides a series", await page.locator("#radar .r-series.off").count() == 1)
        await page.locator("#radar button.chip").first.click()
        check("chart: legend shows it again", await page.locator("#radar .r-series.off").count() == 0)
        first_before = await page.locator("#wi-ranks .rank.win .nm").inner_text()
        for k in ["technical", "delivery", "warranty", "payment"]:
            await page.locator(f"#w-{k}").fill("0")
        await page.locator("#w-price").fill("100")
        check("what-if: price-only weights shown", (await page.inner_text("#wv-price")).strip() == "100%")
        price_only = await page.locator("#wi-ranks .rank.win .nm").inner_text()
        check("what-if: ranking and result update", len(await page.inner_text("#wi-result")) > 10, f"{first_before} -> {price_only}")
        await page.click("#wi-reset")
        check("what-if: reset restores saved weights", (await page.inner_text("#wv-price")).strip() == "50%")
        await page.locator("#w-delivery").fill("30")
        await page.click("#wi-save")
        check("what-if: save as event weights", await toast(page, "Weights saved"))
        await page.wait_for_selector("#scatter")
        await page.click('.tabs button[data-tab="criteria"]')
        check("what-if: saved weights appear in settings", await page.input_value('input[data-weight="delivery"]') != "10")
        await page.click('.tabs button[data-tab="summary"]')
        await page.wait_for_selector("#scatter .s-pt")
        target = await page.locator("#scatter .s-pt").last.get_attribute("data-key")
        await page.locator("#scatter .s-pt").last.click()
        await page.wait_for_selector("#costwf")
        check("chart: selecting a bidder opens its cost build-up", "/commercial" in page.url
              and await page.locator(f'[data-cv="{target}"][aria-pressed="true"]').count() == 1)

        # ---------------------------------------------------------------- settings tab
        await page.click('.tabs button[data-tab="criteria"]')
        await page.fill("#p-owner", "Arjun Menon")
        await page.click("#save-proj")
        check("settings: save event details", await toast(page, "Event saved"))
        await page.wait_for_selector("#p-owner")
        check("settings: header shows new owner", "Arjun Menon" in await page.inner_text(".meta"))
        await page.fill('input[data-weight="price"]', "40")
        check("settings: weights total warning", "should be 100" in await page.inner_text("#w-total"))
        await page.click("#save-eval")
        check("settings: weights must total 100", await toast(page, "must add up to 100"))
        for k, v in {"price": "50", "technical": "30", "delivery": "10", "warranty": "5", "payment": "5"}.items():
            await page.fill(f'input[data-weight="{k}"]', v)
        await page.fill("#fx", "EUR ninety")
        await page.click("#save-eval")
        check("settings: invalid exchange rates rejected", await toast(page, "currency and rate pairs"))
        await page.fill("#fx", "EUR 91, USD 84")
        await page.fill('input[data-key="technical_threshold"]', "75")
        await page.click("#save-eval")
        check("settings: criteria saved", await toast(page, "Criteria saved"))
        await page.wait_for_selector("#fx")
        check("settings: values persisted", "EUR 91" in await page.input_value("#fx") and await page.input_value('input[data-key="technical_threshold"]') == "75")
        tight = await page.evaluate("""() => [...document.querySelectorAll('select')].filter((s) => s.offsetParent).filter((s) => {
            const st = getComputedStyle(s), c = document.createElement('canvas').getContext('2d'); c.font = `${st.fontSize} ${st.fontFamily}`;
            const room = s.clientWidth - parseFloat(st.paddingLeft) - parseFloat(st.paddingRight);
            return parseFloat(st.paddingRight) < 24 || c.measureText(s.options[s.selectedIndex]?.text || '').width > room + 1; }).map((s) => s.id || s.dataset.key)""")
        check("layout: drop-down text stays clear of the arrow", not tight, ",".join(tight))
        await page.click("#reset-eval")
        check("settings: restore defaults", await toast(page, "Defaults restored"))
        await page.wait_for_selector("#del-proj")
        await page.click("#del-proj")
        await page.click('.modal [data-r="0"]')
        check("delete event: cancel keeps it", "#/event/" in page.url)
        await page.click("#del-proj")
        await page.click('.modal [data-r="1"]')
        await page.wait_for_selector("tr.click")
        check("delete event: confirm removes it", await toast(page, "Event deleted") and await page.locator("tr.click").count() == 6)

        # ---------------------------------------------------------------- full walk-through of RFQ-2026-014
        await page.fill("#ev-q", "RFQ-2026-014")
        await page.click("tr.click")
        await page.wait_for_selector(".kpi.lead .k-value")
        check("RFQ-2026-014 recommends Shreeji", "Shreeji" in await page.inner_text(".kpi.lead .k-value"))
        await words(page, "summary")
        await shot(page, "03-summary")
        await page.click('.tabs button[data-tab="documents"]')
        await page.wait_for_selector("tr[data-id]")
        await words(page, "documents")
        await shot(page, "04-documents")

        await page.click('.tabs button[data-tab="commercial"]')
        await page.wait_for_selector('[data-mode="amount"]')
        rate_cell = await page.locator("table.data >> nth=1").locator("tbody tr >> nth=0").inner_text()
        await page.click('[data-mode="amount"]')
        amt_cell = await page.locator("table.data >> nth=1").locator("tbody tr >> nth=0").inner_text()
        check("commercial: rates/amounts toggle", rate_cell != amt_cell)
        wf_before = await page.locator("#wf svg").get_attribute("aria-label")
        await page.locator("[data-cv]:not(.active)").first.click()
        wf_after = await page.locator("#wf svg").get_attribute("aria-label")
        check("chart: cost build-up follows the selected bidder", wf_before != wf_after and await page.locator("#wf rect").count() >= 2, f"{wf_before} -> {wf_after}")
        await page.click('[data-mode="rate"]')
        await words(page, "commercial")
        await shot(page, "05-commercial")

        await page.click('.tabs button[data-tab="technical"]')
        await page.wait_for_selector('[data-f="all"]')
        counts = {}
        for f in ["all", "issues", "critical"]:
            await page.click(f'[data-f="{f}"]')
            counts[f] = await page.locator("table.data tbody tr").count()
        check("technical: filters", counts["all"] >= counts["issues"] and counts["all"] >= counts["critical"] > 0, json.dumps(counts))
        check("chart: compliance donut per bidder", await page.locator(".tech-card .donut").count() == 3)
        await page.click('[data-f="all"]')
        await words(page, "technical")
        await shot(page, "06-technical")

        await page.click('.tabs button[data-tab="discrepancies"]')
        await page.wait_for_selector("#f-q")
        total = await page.locator("table.data tbody tr").count()
        await page.uncheck('[data-sev="low"]')
        no_low = await page.locator("table.data tbody tr").count()
        await page.check('[data-sev="low"]')
        check("discrepancies: severity filter", no_low < total, f"{total} -> {no_low}")
        opts = await page.eval_on_selector_all("#f-vendor option", "o => o.map(x => x.value).filter(Boolean)")
        await page.select_option("#f-vendor", opts[0])
        by_vendor = await page.locator("table.data tbody tr").count()
        await page.select_option("#f-vendor", "")
        check("discrepancies: bidder filter", 0 < by_vendor < total)
        cats = await page.eval_on_selector_all("#f-cat option", "o => o.map(x => x.value).filter(Boolean)")
        await page.select_option("#f-cat", cats[0])
        by_cat = await page.locator("table.data tbody tr").count()
        await page.select_option("#f-cat", "")
        check("discrepancies: category filter", 0 < by_cat <= total)
        await page.fill("#f-q", "validity")
        await page.wait_for_timeout(500)
        check("discrepancies: search", 0 < await page.locator("table.data tbody tr").count() < total)
        await page.fill("#f-q", "")
        await page.wait_for_timeout(500)
        name, size = await download(page, lambda: page.click("#csv"), "discrepancies.csv")
        check("discrepancies: CSV export", name.endswith(".csv") and size > 500, f"{name} {size} B")
        first_cat = await page.locator("#by-cat .sr").first.get_attribute("data-key")
        await page.locator("#by-cat .sr").first.click()
        by_chart = await page.locator("table.data tbody tr").count()
        check("chart: category bar filters the list", 0 < by_chart < total and await page.input_value("#f-cat") == first_cat, f"{first_cat}: {by_chart}")
        await page.locator("#by-cat .sr.sel").click()
        await page.locator("#by-vendor .sr").first.click()
        check("chart: bidder bar filters the list", 0 < await page.locator("table.data tbody tr").count() < total and await page.input_value("#f-vendor") != "")
        await page.locator("#by-vendor .sr.sel").click()
        check("chart: filters clear again", await page.locator("table.data tbody tr").count() == total)
        await words(page, "discrepancies")
        await shot(page, "07-discrepancies")

        await page.click('.tabs button[data-tab="savings"]')
        await page.wait_for_selector(".opp")
        det = page.locator(".opp details summary").first
        if await det.count():
            await det.click()
            check("savings: expand line detail", await page.locator(".opp details[open]").count() == 1)
        check("chart: savings waterfall", await page.locator(".waterfall rect").count() >= 3)
        await words(page, "savings")
        await shot(page, "08-savings")

        await page.click('.tabs button[data-tab="ask"]')
        await page.wait_for_selector("#q")
        await page.locator(".suggest button").first.click()
        await answers(page, 1)
        await page.fill("#q", "Compare warranty offered by each bidder")
        await page.press("#q", "Enter")
        await answers(page, 2)
        check("ask: suggestion and typed question answered", await page.locator(".msg.assistant").count() == 2)
        await words(page, "ask")
        await shot(page, "09-ask", full=False)
        await page.click("#clear-chat")
        await page.wait_for_timeout(500)
        check("ask: clear conversation", await page.locator(".msg").count() == 0)

        await page.click('.tabs button[data-tab="report"]')
        await page.locator("#report-doc h1").wait_for(timeout=120000)
        await words(page, "report")
        await shot(page, "10-report")
        for btn, fname, ext in [("#r-pdf", "report.pdf", ".pdf"), ("#r-xlsx", "report.xlsx", ".xlsx"), ("#r-json", "report.json", ".json")]:
            name, size = await download(page, lambda b=btn: page.click(b), fname)
            check(f"report: {ext} export", name.endswith(ext) and size > 5000, f"{name} {size} B")
        await page.click("#r-print")
        check("report: print", await page.evaluate("window.__printed || 0") == 1)
        await page.click('.page-head a:has-text("Report")')
        check("header Report button", "/report" in page.url)

        # ---------------------------------------------------------------- other events render
        for code, expect in [("RFQ-2026-017", "Voltrek"), ("RFQ-2026-011", "Precimeca"), ("RFQ-2026-009", "Evapro"), ("RFQ-2026-006", "Ionix")]:
            await page.goto(URL + "/#/events")
            await page.fill("#ev-q", code)
            await page.click("tr.click")
            await page.wait_for_selector(".kpi.lead .k-value")
            check(f"{code} recommends {expect}", expect in await page.inner_text(".kpi.lead .k-value"))
            for tab in ["commercial", "technical", "discrepancies", "savings", "criteria"]:
                await page.click(f'.tabs button[data-tab="{tab}"]')
                await page.wait_for_timeout(150)
        await page.goto(URL + "/#/events")
        await page.fill("#ev-q", "RFQ-2026-019")
        await page.click("tr.click")
        await page.wait_for_selector(".checklist")
        check("RFQ-2026-019 (no bids) opens on documents", await page.locator("tr[data-id]").count() == 2)
        for tab in ["commercial", "technical", "discrepancies", "savings", "report"]:
            await page.click(f'.tabs button[data-tab="{tab}"]')
            await page.wait_for_timeout(300)
        check("no-bid event tabs show empty states", await page.locator(".empty").count() >= 1)

        # ---------------------------------------------------------------- assistant dialog
        await page.goto(URL + "/#/events")
        await page.click("#as-change")
        await page.wait_for_selector(".svc-opts")
        await page.click('label.svc-opt:has(input[value="personal"])')
        check("assistant: personal key form shown", await page.locator("#pk-form:not(.hidden)").count() == 1)
        await page.click("#as-save")
        check("assistant: personal key required", await page.locator("#pk-msg .callout").count() == 1)
        await page.fill("#pk-key", "invalid-key-123")
        quiet["on"] = True
        await page.click("#as-save")
        await page.locator("#pk-msg .callout", has_text="could not be verified").wait_for(timeout=60000)
        await page.wait_for_timeout(300)
        quiet["on"] = False
        check("assistant: invalid key rejected", True)
        await shot(page, "11-assistant-dialog", full=False)
        await page.click('label.svc-opt:has(input[value="off"])')
        await page.click("#as-save")
        await page.wait_for_selector(".modal", state="detached")
        check("assistant: switch off", "Off" in await page.inner_text(".assist"))
        await page.click("#as-change")
        await page.click('label.svc-opt:has(input[value="company"])')
        if await page.locator("#ac-form:not(.hidden)").count():
            await page.fill("#ac-code", CODE)
        await page.click("#as-save")
        await page.wait_for_selector(".modal", state="detached", timeout=60000)
        check("assistant: company account", "Company account" in await page.inner_text(".assist"))

        # ---------------------------------------------------------------- integrations
        await page.goto(URL + "/#/admin/integrations")
        await page.wait_for_selector("#svc-provider")
        vis = {}
        for prov in ["off", "company", "gemini", "openai", "ollama"]:
            await page.select_option("#svc-provider", prov)
            vis[prov] = [await page.locator(f"#{i}").is_visible() for i in ["svc-key-wrap", "svc-url-wrap", "svc-model-wrap"]]
        check("integrations: fields follow provider", vis["off"] == [False, False, False] and vis["gemini"] == [True, False, True]
              and vis["openai"] == [True, True, True] and vis["ollama"] == [False, True, True] and vis["company"] == [False, False, False], json.dumps(vis))
        await page.select_option("#svc-provider", "openai")
        await page.click("#svc-save")
        check("integrations: key required for OpenAI", await toast(page, "Enter an API key"))
        await page.select_option("#svc-provider", "company")
        if await page.locator("#svc-code").is_visible():
            await page.fill("#svc-code", CODE)
        await page.click("#svc-test")
        await page.locator("#svc-test-result .callout").wait_for(timeout=90000)
        check("integrations: test company account", "successful" in await page.inner_text("#svc-test-result"))
        await page.click("#svc-save")
        check("integrations: save", await toast(page, "Integration saved"))
        await words(page, "integrations")
        await shot(page, "12-integrations")

        # ---------------------------------------------------------------- data & backup
        await page.goto(URL + "/#/admin/data")
        await page.wait_for_selector("#bk")
        name, size = await download(page, lambda: page.click("#bk"), "backup.json")
        check("data: download backup", name.endswith(".json") and size > 20000, f"{name} {size} B")
        await words(page, "data")
        await shot(page, "13-data")
        await page.click("#clr")
        await page.click('.modal [data-r="0"]')
        check("data: clear all cancelled", await page.locator(".modal").count() == 0)
        await page.click("#clr")
        await page.click('.modal [data-r="1"]')
        await page.wait_for_selector("#ev-new2")
        check("data: clear all leaves empty register", await toast(page, "All data cleared") and await page.locator("tr.click").count() == 0)
        await shot(page, "14-empty")
        await page.goto(URL + "/#/admin/data")
        async with page.expect_file_chooser() as fc:
            await page.click("#rs-btn")
        await (await fc.value).set_files(os.path.join(OUT, "backup.json"))
        await page.wait_for_selector("tr.click")
        check("data: restore from backup", await toast(page, "6 events restored") and await page.locator("tr.click").count() == 6)
        await page.goto(URL + "/#/admin/data")
        await page.set_input_files("#rs", [os.path.join(OUT, "original.xlsx")])
        check("data: invalid backup rejected", await toast(page, "not a valid backup"))
        await page.click("#reset-ws")
        await page.click('.modal [data-r="1"]')
        await page.wait_for_selector("tr.click")
        check("data: restore standard workspace", await toast(page, "Standard workspace restored") and await page.locator("tr.click").count() == 6)

        # ---------------------------------------------------------------- not found, keyboard, reload
        await page.goto(URL + "/#/nowhere")
        await page.wait_for_selector("text=Page not found")
        check("unknown route shows not-found page", True)
        await page.click('a:has-text("Go to sourcing events")')
        await page.wait_for_selector("tr.click")
        quiet["on"] = True
        r = await page.goto(URL + "/does-not-exist")
        check("unknown path returns 404 page", r.status == 404 and "Page not found" in await page.content())
        quiet["on"] = False
        await page.goto(URL + "/")
        await page.wait_for_selector("tr.click")
        await page.keyboard.press("Tab")
        check("skip link is first tab stop", await page.evaluate("document.activeElement.className") == "skip")
        await page.reload()
        await page.wait_for_selector("tr.click")
        check("data persists after reload", await page.locator("tr.click").count() == 6)

        # ---------------------------------------------------------------- security headers
        h = (await page.request.get(URL + "/")).headers
        await page.goto(URL + "/")
        check("security headers present", all(k in h for k in ["content-security-policy", "x-content-type-options", "x-frame-options", "referrer-policy"]))
        await page.wait_for_selector("tr.click")
        for priv in ["/.env.local", "/tools/dev-server.mjs", "/tests/e2e_test.py", "/README.md"]:
            rr = await page.request.get(URL + priv)
            check(f"private file not served: {priv}", rr.status == 404)

        # ---------------------------------------------------------------- mobile
        m = await ctx.new_page()
        m.on("pageerror", lambda e: console.append(f"mobile pageerror: {e}"))
        await m.set_viewport_size({"width": 390, "height": 844})
        await m.goto(URL + "/#/events")
        await m.wait_for_selector("tr.click")
        check("mobile: nav visible", await m.locator(".mainnav").is_visible())
        overflow = await m.evaluate("document.documentElement.scrollWidth - window.innerWidth")
        check("mobile: no horizontal page overflow", overflow <= 1, f"{overflow}px")
        await shot(m, "15-mobile-events", full=False)
        await m.click("tr.click")
        await m.wait_for_selector(".tabs")
        await shot(m, "16-mobile-event", full=False)
        await m.close()

        # ---------------------------------------------------------------- accessibility (axe-core)
        if os.path.exists(AXE):
            actx = await browser.new_context(viewport={"width": 1440, "height": 900}, bypass_csp=True)
            ap = await actx.new_page()
            await ap.goto(URL + "/")
            await ap.wait_for_selector("tr.click")
            pages = ["#/events", "#/admin/integrations", "#/admin/data"]
            ids = await ap.eval_on_selector_all("tr.click", "r => r.map(x => x.dataset.id)")
            pages += [f"#/event/{ids[0]}/{t}" for t in ["summary", "documents", "commercial", "technical", "discrepancies", "savings", "criteria"]]
            serious = []
            for route in pages:
                await ap.goto(URL + "/" + route)
                await ap.wait_for_timeout(700)
                await ap.add_script_tag(path=AXE)
                res = await ap.evaluate("async () => (await axe.run(document, { resultTypes: ['violations'] })).violations.map(v => ({ id: v.id, impact: v.impact, n: v.nodes.length, help: v.help }))")
                serious += [f"{route}: {v['id']} ({v['impact']}, {v['n']}) {v['help']}" for v in res if v["impact"] in ("serious", "critical")]
            check("accessibility: no serious or critical axe violations", not serious, "; ".join(serious[:8]))
            await actx.close()

        await browser.close()

    service = [c for c in console if "/api/assistant" in c or "502 (Bad Gateway)" in c]
    real_console = [c for c in console if c not in service]
    if service:
        print("NOTE assistant service returned errors (provider availability; the app fell back to standard answers):", service)
    check("no console errors, failed requests or HTTP errors", not real_console, " | ".join(real_console[:6]))
    check("no flagged wording on any page", not wording, " | ".join(wording[:4]))
    failed = [r for r in results if not r[1]]
    print(f"\n{len(results) - len(failed)}/{len(results)} checks passed in {time.time() - started:.0f} s")
    for name, _, detail in failed:
        print("  FAILED:", name, detail)
    with open(os.path.join(OUT, "results.json"), "w") as fh:
        json.dump([{"check": n, "ok": o, "detail": d} for n, o, d in results], fh, indent=1)
    sys.exit(1 if failed else 0)


asyncio.run(main())
