// Guided product tour: each step opens a page, highlights one part of it and explains it in a bubble.
// The arrow keys (or the buttons) move between steps; Esc ends the tour.

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const HEADER = 72, GAP = 14, PAD = 6;

export function createTour({ steps, navigate, isRendered, onEnd }) {
  let index = -1, token = 0, target = null, els = null, opener = null;

  const waitFor = (step) => new Promise((resolve) => {
    const started = performance.now();
    const tick = () => {
      const el = step.target ? document.querySelector(step.target) : null;
      const ready = (!step.route || isRendered(step.route)) && (!step.target || (el && el.getBoundingClientRect().height > 0));
      if (ready) return resolve(el);
      if (performance.now() - started > 6000) return resolve(null);
      setTimeout(tick, 60);
    };
    tick();
  });

  function build() {
    els = {
      catcher: Object.assign(document.createElement("div"), { className: "tour-catch" }),
      spot: Object.assign(document.createElement("div"), { className: "tour-spot" }),
      bubble: Object.assign(document.createElement("div"), { className: "tour-bubble" }),
    };
    els.bubble.setAttribute("role", "dialog");
    els.bubble.setAttribute("aria-modal", "true");
    els.bubble.setAttribute("aria-labelledby", "tour-title");
    els.bubble.setAttribute("aria-describedby", "tour-text");
    els.catcher.addEventListener("click", (e) => e.stopPropagation());
    els.bubble.addEventListener("click", (e) => {
      const b = e.target.closest("[data-t]");
      if (!b) return;
      if (b.dataset.t === "next") next(); else if (b.dataset.t === "prev") prev(); else stop();
    });
    document.body.append(els.catcher, els.spot, els.bubble);
    document.addEventListener("keydown", onKey, true);
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, { passive: true });
  }

  function onKey(e) {
    if (e.key === "ArrowRight" || (e.key === "Enter" && !e.target.closest("[data-t]"))) { e.preventDefault(); e.stopPropagation(); next(); }
    else if (e.key === "ArrowLeft") { e.preventDefault(); e.stopPropagation(); prev(); }
    else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); stop(); }
    else if (e.key === "Tab") {
      const f = [...els.bubble.querySelectorAll("button:not([disabled])")];
      if (!f.length) return;
      const i = f.indexOf(document.activeElement);
      e.preventDefault();
      f[(i + (e.shiftKey ? -1 : 1) + f.length) % f.length].focus();
    }
  }

  async function show(n) {
    if (n < 0 || n >= steps.length) return;
    index = n;
    const step = steps[n], mine = ++token;
    els.bubble.classList.add("moving");
    if (step.route) navigate(step.route);
    const el = await waitFor(step);
    if (mine !== token || !els) return;
    target = el;
    const last = n === steps.length - 1;
    els.bubble.dataset.step = String(n + 1);
    els.bubble.dataset.found = step.target ? (el ? "1" : "0") : "none";
    els.bubble.innerHTML = `<div class="tour-progress"><span style="width:${((n + 1) / steps.length) * 100}%"></span></div>
      <div class="tour-step">${esc(step.section || "")}<span>Step ${n + 1} of ${steps.length}</span></div>
      <h3 id="tour-title">${esc(step.title)}</h3><p id="tour-text">${esc(step.text)}</p>
      <div class="tour-actions"><button type="button" class="btn btn-ghost btn-sm" data-t="end">${last ? "Close" : "End tour"}</button><span class="spacer"></span>
        <button type="button" class="btn btn-secondary btn-sm" data-t="prev" ${n === 0 ? "disabled" : ""} aria-label="Previous step">← Back</button>
        <button type="button" class="btn btn-primary btn-sm" data-t="next" aria-label="${last ? "Finish the tour" : "Next step"}">${last ? "Finish" : "Next →"}</button></div>
      <div class="tour-keys"><kbd>←</kbd><kbd>→</kbd> to move · <kbd>Esc</kbd> to leave</div>
      <div class="tour-arrow"></div>`;
    scrollToTarget();
    requestAnimationFrame(() => { place(); els.bubble.classList.remove("moving"); els.bubble.querySelector('[data-t="next"]').focus({ preventScroll: true }); });
  }

  function scrollToTarget() {
    if (!target) { window.scrollTo({ top: 0, behavior: "instant" }); return; }
    const r = target.getBoundingClientRect(), top = r.top + window.scrollY, vh = window.innerHeight;
    const room = vh - HEADER - 230; // leave space for the bubble
    const y = r.height > room ? top - HEADER - 12 : top - HEADER - Math.max(12, (vh - HEADER - r.height - 230) / 2);
    window.scrollTo({ top: Math.max(0, y), behavior: "instant" });
  }

  function place() {
    if (!els || index < 0) return;
    const b = els.bubble, arrow = b.querySelector(".tour-arrow"), vw = window.innerWidth, vh = window.innerHeight;
    const bw = b.offsetWidth, bh = b.offsetHeight;
    if (!target || !document.contains(target)) {
      els.spot.classList.add("none");
      Object.assign(b.style, { left: `${Math.round((vw - bw) / 2)}px`, top: `${Math.round(Math.max(HEADER, (vh - bh) / 2))}px` });
      if (arrow) arrow.style.display = "none";
      return;
    }
    const r = target.getBoundingClientRect();
    const box = { left: Math.max(4, r.left - PAD), top: Math.max(4, r.top - PAD), right: Math.min(vw - 4, r.right + PAD), bottom: Math.min(vh - 4, r.bottom + PAD) };
    els.spot.classList.remove("none");
    Object.assign(els.spot.style, { left: `${box.left}px`, top: `${box.top}px`, width: `${Math.max(0, box.right - box.left)}px`, height: `${Math.max(0, box.bottom - box.top)}px` });
    let side;
    if (box.bottom + GAP + bh <= vh - 8) side = "below";
    else if (box.top - GAP - bh >= HEADER - 50) side = "above";
    else side = "inside";
    const left = Math.min(vw - bw - 12, Math.max(12, (box.left + box.right) / 2 - bw / 2));
    const top = side === "below" ? box.bottom + GAP : side === "above" ? box.top - GAP - bh : Math.max(HEADER, box.bottom - bh - 16);
    Object.assign(b.style, { left: `${Math.round(left)}px`, top: `${Math.round(top)}px` });
    if (arrow) {
      arrow.style.display = side === "inside" ? "none" : "block";
      arrow.className = `tour-arrow ${side}`;
      arrow.style.left = `${Math.round(Math.min(bw - 22, Math.max(14, (box.left + box.right) / 2 - left - 7)))}px`;
    }
  }

  const next = () => (index >= steps.length - 1 ? stop(true) : show(index + 1));
  const prev = () => index > 0 && show(index - 1);

  function stop(finished = false) {
    if (!els) return;
    token++;
    document.removeEventListener("keydown", onKey, true);
    window.removeEventListener("resize", place);
    window.removeEventListener("scroll", place);
    Object.values(els).forEach((x) => x.remove());
    els = null; index = -1; target = null;
    if (opener && document.contains(opener)) opener.focus();
    if (onEnd) onEnd(finished);
  }

  return {
    start(at = 0) { if (els) stop(); opener = document.activeElement; build(); show(at); },
    stop, get active() { return !!els; }, get step() { return index; },
  };
}
