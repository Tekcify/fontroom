(() => {
  const $ = s => document.querySelector(s);
  const ACCENTS = [
    { v: "#3b5bdb", label: "Blue" }, { v: "#1f7a5c", label: "Green" }, { v: "#b4532a", label: "Terracotta" },
    { v: "#c0262d", label: "Red" }, { v: "#6d4bd8", label: "Violet" }, { v: "ink", label: "Ink" }
  ];
  const SIZES = { 15: "15 px", 16: "16 px", 17: "17 px", 18: "18 px" };
  const VIEWS = [{ v: "both", label: "Both", icon: "split" }, { v: "site", label: "Website", icon: "monitor" }, { v: "app", label: "App", icon: "phone" }];

  const state = { heading: "Fraunces", body: "Inter", slot: "heading", view: "both", template: "startup", weight: 700, size: 16, theme: "light", accent: null, cat: "all", query: "", url: "" };
  const LIVE = "url";
  const isLive = () => state.template === LIVE;
  const tplOf = () => TEMPLATES[state.template] || TEMPLATES.startup;
  let preview = null;
  let previewTimer = 0;
  let activeIndex = -1;
  let visible = [];
  const custom = new Map();
  const info = new Map();
  const local = new Map();
  const SAVED_KEY = "fontroom:saved";
  let saved = [];
  try { saved = JSON.parse(localStorage.getItem(SAVED_KEY) || "[]").filter(x => x && typeof x.h === "string" && typeof x.b === "string").slice(0, 40); } catch (e) { saved = []; }

  const stage = $("#stage"), list = $("#fontList"), q = $("#q");

  const catOf = n => (BY_NAME.get(n.toLowerCase()) || custom.get(n) || { cat: "custom" }).cat;
  const stack = n => `"${n}", ${FALLBACK[catOf(n)]}`;
  const canonical = n => (BY_NAME.get(n.toLowerCase()) || {}).name || n;
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  function toast(msg, kind, key) {
    if (key) document.querySelectorAll("#toasts .toast").forEach(t => { if (t.dataset.key === key) t.remove(); });
    const el = document.createElement("div");
    el.className = "toast" + (kind === "err" ? " err" : "");
    if (key) el.dataset.key = key;
    el.textContent = msg;
    $("#toasts").append(el);
    setTimeout(() => { el.classList.add("out"); setTimeout(() => el.remove(), 220); }, kind === "err" ? 4600 : 2600);
  }

  const reduceMotion = window.matchMedia ? window.matchMedia("(prefers-reduced-motion: reduce)") : null;
  function flash(btn, ok) {
    clearTimeout(btn._flash);
    btn.classList.remove("is-done", "is-err");
    void btn.offsetWidth;
    btn.classList.add(ok ? "is-done" : "is-err");
    btn._flash = setTimeout(() => btn.classList.remove("is-done", "is-err"), ok ? 1800 : 400);
  }

  async function copyText(text) {
    try { await navigator.clipboard.writeText(text); return true; }
    catch (e) {
      const ta = document.createElement("textarea");
      ta.value = text; ta.style.position = "fixed"; ta.style.opacity = "0";
      document.body.append(ta); ta.select();
      let ok = false;
      try { ok = document.execCommand("copy"); } catch (e2) { ok = false; }
      ta.remove();
      return ok;
    }
  }

  function injectCss(css) {
    const s = document.createElement("style");
    s.textContent = css;
    document.head.append(s);
  }
  function linkLoad(url) {
    return new Promise(res => {
      const l = document.createElement("link");
      l.rel = "stylesheet"; l.crossOrigin = "anonymous"; l.href = url;
      l.onload = () => {
        let css = "";
        try { css = [...l.sheet.cssRules].map(r => r.cssText).join("\n"); } catch (e) { css = ""; }
        res({ css });
      };
      l.onerror = () => { l.remove(); res(null); };
      document.head.append(l);
    });
  }

  const TRIES = [":wght@100..900", ":wght@200;300;400;500;600;700;800", ":wght@300;400;500;600;700", ":wght@400;500;600;700", ":wght@400;700", ""];
  function loadFont(name) {
    if (info.has(name)) return info.get(name).promise;
    const rec = { status: "loading", weights: null, reason: "" };
    rec.promise = (async () => {
      let useFetch = true, networkFailed = false;
      for (const t of TRIES) {
        const url = `https://fonts.googleapis.com/css2?family=${familyParam(name)}${t}&display=swap`;
        if (useFetch) {
          try {
            const r = await fetch(url);
            if (!r.ok) continue;
            const css = await r.text();
            injectCss(css);
            rec.weights = parseWeights(css);
            rec.url = url;
            rec.status = "ok";
            return rec;
          } catch (e) { useFetch = false; networkFailed = true; }
        }
        const linked = await linkLoad(url);
        if (linked) {
          rec.weights = /font-weight/.test(linked.css) ? parseWeights(linked.css) : weightsFromQuery(t);
          rec.url = url;
          rec.status = "ok";
          return rec;
        }
      }
      rec.status = "fail";
      rec.reason = networkFailed ? "network" : "missing";
      return rec;
    })();
    info.set(name, rec);
    rec.promise.then(() => { renderSlots(); renderWeight(); applyFonts(); renderCode(); });
    return rec.promise;
  }
  const weightsOf = n => { const r = info.get(n); return r && r.status === "ok" ? r.weights : null; };
  const effWeight = n => nearestWeight(weightsOf(n), state.weight);

  const pvDone = new Set();
  let pvBlocked = false;
  async function loadPreview(name) {
    if (pvDone.has(name) || pvBlocked || local.has(name)) return;
    pvDone.add(name);
    try {
      const r = await fetch(`https://fonts.googleapis.com/css2?family=${familyParam(name)}&text=${encodeURIComponent(name)}&display=swap`);
      if (!r.ok) return;
      const css = (await r.text()).replace(/font-family:\s*'[^']+'/g, `font-family:'pv ${name}'`);
      injectCss(css);
    } catch (e) { pvBlocked = true; }
  }
  const io = new IntersectionObserver(entries => {
    for (const e of entries) if (e.isIntersecting) { loadPreview(e.target.dataset.name); io.unobserve(e.target); }
  }, { root: list, rootMargin: "240px 0px" });

  const effective = slot => (preview && state.slot === slot ? preview : state[slot]);

  function applyFonts() {
    const h = effective("heading"), b = effective("body");
    stage.style.setProperty("--fh", stack(h));
    stage.style.setProperty("--fb", stack(b));
    stage.style.setProperty("--hw", effWeight(h));
    stage.style.setProperty("--bs", state.size + "px");
    const acc = state.accent || tplOf().accent;
    if (acc === "ink") {
      stage.style.setProperty("--acc", "var(--m-fg)");
      stage.style.setProperty("--on-acc", "var(--m-bg)");
    } else {
      stage.style.setProperty("--acc", acc);
      stage.style.setProperty("--on-acc", onAccent(acc));
    }
    stage.dataset.theme = state.theme;
    sendFontsAll();
    if (!$("#typeBar").hidden) renderType();
  }

  function onAccent(hex) {
    const m = /^#([0-9a-f]{6})$/i.exec(hex);
    if (!m) return "#ffffff";
    const ch = [0, 2, 4].map(i => parseInt(m[1].slice(i, i + 2), 16) / 255).map(c => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    const L = 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2];
    return (1.05 / (L + 0.05)) >= ((L + 0.05) / 0.05) ? "#ffffff" : "#111317";
  }

  function slotMeta(n) {
    const r = info.get(n);
    if (!r || r.status === "loading") return { state: "loading", meta: CAT_LABEL[catOf(n)] };
    if (r.status === "fail") return { state: "fail", meta: "Could not load" };
    const c = r.weights.length;
    return { state: "ok", meta: `${CAT_LABEL[catOf(n)]} · ${c} weight${c === 1 ? "" : "s"}` };
  }

  function renderSlots() {
    document.querySelectorAll(".slot").forEach(el => {
      const slot = el.dataset.slot;
      const n = effective(slot);
      const isPrev = !!(preview && state.slot === slot);
      el.setAttribute("aria-checked", String(state.slot === slot));
      el.classList.toggle("previewing", isPrev);
      const nameEl = el.querySelector(".slot-name");
      nameEl.textContent = n;
      nameEl.style.fontFamily = `"${n}", "pv ${n}", var(--ui)`;
      const m = slotMeta(n);
      el.querySelector(".slot-meta").textContent = m.meta;
      el.querySelector(".slot-state").innerHTML = isPrev ? "Previewing" : (m.state === "loading" ? '<span class="loading-dot"></span>Loading' : (state.slot === slot ? "Editing" : ""));
      el.setAttribute("aria-label", `${slot === "heading" ? "Headings" : "Body text"}: ${n}`);
    });
  }

  function filtered() {
    const qq = state.query.trim().toLowerCase();
    let arr = [...FONTS, ...custom.values()];
    if (state.cat !== "all") arr = arr.filter(f => f.cat === state.cat);
    if (qq) {
      arr = arr.filter(f => f.name.toLowerCase().includes(qq));
      arr.sort((a, b) => (b.name.toLowerCase().startsWith(qq) - a.name.toLowerCase().startsWith(qq)) || a.name.localeCompare(b.name));
    }
    return arr;
  }

  function renderList() {
    io.disconnect();
    const arr = filtered();
    const qq = state.query.trim();
    visible = arr.map(f => ({ type: "font", name: f.name, cat: f.cat }));
    if (qq && !arr.some(f => f.name.toLowerCase() === qq.toLowerCase())) visible.push({ type: "custom", name: qq });
    const current = state[state.slot];
    list.innerHTML = visible.map((o, i) => {
      if (o.type === "custom") {
        return `<div class="opt custom" role="option" id="opt-${i}" aria-selected="false" data-i="${i}"><span class="opt-name">Load “${esc(o.name)}” from Google Fonts</span></div>`;
      }
      const cur = o.name === current;
      return `<div class="opt${cur ? " current" : ""}" role="option" id="opt-${i}" aria-selected="${cur}" data-i="${i}" data-name="${esc(o.name)}"><span class="opt-name" style="font-family:'pv ${esc(o.name)}','${esc(o.name)}',var(--ui)">${esc(o.name)}</span>${cur ? '<span class="opt-badge">In use</span>' : `<span class="opt-cat">${CAT_LABEL[o.cat]}</span>`}</div>`;
    }).join("");
    if (!visible.length) list.innerHTML = `<p class="empty">No fonts in this category match. Try All, or type the exact Google Fonts name.</p>`;
    list.querySelectorAll(".opt[data-name]").forEach(el => io.observe(el));
    const n = arr.length;
    $("#listCount").textContent = `${n} font${n === 1 ? "" : "s"}`;
    activeIndex = -1;
    q.removeAttribute("aria-activedescendant");
  }

  function setActive(i, scroll) {
    list.querySelectorAll(".opt.active").forEach(el => el.classList.remove("active"));
    activeIndex = i;
    const el = document.getElementById("opt-" + i);
    if (!el) { q.removeAttribute("aria-activedescendant"); return; }
    el.classList.add("active");
    q.setAttribute("aria-activedescendant", el.id);
    if (scroll) el.scrollIntoView({ block: "nearest" });
    const o = visible[i];
    if (o.type === "font") startPreview(o.name);
    else clearPreview();
  }

  function startPreview(name) {
    clearTimeout(previewTimer);
    previewTimer = setTimeout(() => {
      if (name === state[state.slot]) { clearPreview(); return; }
      preview = name;
      loadFont(name);
      applyFonts(); renderSlots(); renderWeight();
    }, 70);
  }
  function clearPreview() {
    clearTimeout(previewTimer);
    if (preview) { preview = null; applyFonts(); renderSlots(); renderWeight(); }
  }

  async function commit(i) {
    const o = visible[i];
    if (!o) return;
    if (o.type === "custom") {
      clearPreview();
      const raw = o.name.trim();
      const titled = raw.replace(/\b([a-z])/g, c => c.toUpperCase());
      toast(`Looking up “${raw}” on Google Fonts`);
      let name = raw, rec = await loadFont(raw);
      if (rec.status !== "ok" && titled !== raw) { info.delete(raw); name = titled; rec = await loadFont(titled); }
      if (rec.status !== "ok") {
        info.delete(raw); info.delete(titled);
        toast(rec.reason === "network" ? "Couldn't reach Google Fonts. Check your connection and try again." : `“${raw}” isn't on Google Fonts. Check the spelling, then try again.`, "err");
        return;
      }
      if (!BY_NAME.has(name.toLowerCase())) custom.set(name, { name, cat: "custom" });
      setFont(state.slot, name);
      return;
    }
    setFont(state.slot, o.name);
  }

  async function setFont(slot, name) {
    preview = null;
    state[slot] = canonical(name);
    applyFonts(); renderSlots(); renderWeight(); renderList(); syncHash(); renderCode(); renderSaved();
    const rec = await loadFont(state[slot]);
    if (rec.status !== "ok") toast(rec.reason === "network" ? "Couldn't reach Google Fonts. Check your connection and try again." : `“${name}” didn't load from Google Fonts.`, "err");
  }

  function radioGroup(root, items, get, set, render) {
    root.innerHTML = items.map(it => render(it)).join("");
    const btns = [...root.querySelectorAll("[role=radio]")];
    const update = () => btns.forEach(b => {
      const on = b.dataset.v === String(get());
      b.setAttribute("aria-checked", String(on));
      b.tabIndex = on ? 0 : -1;
    });
    btns.forEach((b, i) => {
      b.addEventListener("click", () => { set(b.dataset.v); update(); });
      b.addEventListener("keydown", e => {
        const d = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
        if (!d) return;
        e.preventDefault();
        const n = btns[(i + d + btns.length) % btns.length];
        n.focus(); set(n.dataset.v); update();
      });
    });
    update();
    return update;
  }

  function dropdown(root, cfg) {
    const id = root.id;
    root.innerHTML = `<button type="button" class="dd-btn" id="${id}-btn" aria-haspopup="listbox" aria-expanded="false" aria-controls="${id}-pop"><span class="dd-k">${cfg.label}</span><span class="dd-v"></span><svg class="ic sm"><use href="#i-chev"/></svg></button><ul class="dd-pop" id="${id}-pop" role="listbox" tabindex="-1" aria-label="${cfg.label}" hidden></ul>`;
    const btn = root.querySelector(".dd-btn"), pop = root.querySelector(".dd-pop");
    let opts = [], act = -1;
    const isOpen = () => !pop.hidden;
    function paint() {
      pop.querySelectorAll(".dd-opt").forEach((el, i) => el.classList.toggle("active", i === act));
      const el = pop.children[act];
      if (el) { pop.setAttribute("aria-activedescendant", el.id); el.scrollIntoView({ block: "nearest" }); }
    }
    function build() {
      opts = cfg.options();
      const v = String(cfg.get());
      pop.innerHTML = opts.map((o, i) => `<li class="dd-opt" role="option" id="${id}-o${i}" aria-selected="${String(o.value) === v}"${o.disabled ? ' aria-disabled="true"' : ""} data-i="${i}"><svg class="ic sm tick"><use href="#i-check"/></svg><span>${esc(o.label)}</span>${o.sub ? `<span class="dd-sub">${esc(o.sub)}</span>` : ""}</li>`).join("");
      act = Math.max(0, opts.findIndex(o => String(o.value) === v));
    }
    function open() {
      document.querySelectorAll(".dd-pop:not([hidden])").forEach(p => p !== pop && p.dispatchEvent(new Event("dd-close")));
      build(); pop.hidden = false; btn.setAttribute("aria-expanded", "true"); pop.focus(); paint();
      document.addEventListener("pointerdown", outside, true);
    }
    function close(refocus) {
      if (!isOpen()) return;
      pop.hidden = true; btn.setAttribute("aria-expanded", "false");
      document.removeEventListener("pointerdown", outside, true);
      if (refocus) btn.focus();
    }
    function outside(e) { if (!root.contains(e.target)) close(false); }
    function choose(i) {
      const o = opts[i];
      if (!o || o.disabled) return;
      cfg.set(o.value); close(true); update();
    }
    function move(d) {
      if (!opts.length) return;
      let i = act;
      for (let k = 0; k < opts.length; k++) {
        i = (i + d + opts.length) % opts.length;
        if (!opts[i].disabled) break;
      }
      act = i; paint();
    }
    pop.addEventListener("dd-close", () => close(false));
    btn.addEventListener("click", () => (isOpen() ? close(true) : open()));
    btn.addEventListener("keydown", e => { if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); open(); } });
    pop.addEventListener("keydown", e => {
      if (e.key === "ArrowDown") { e.preventDefault(); move(1); }
      else if (e.key === "ArrowUp") { e.preventDefault(); move(-1); }
      else if (e.key === "Home") { e.preventDefault(); act = -1; move(1); }
      else if (e.key === "End") { e.preventDefault(); act = opts.length; move(-1); }
      else if (e.key === "Enter" || e.key === " ") { e.preventDefault(); choose(act); }
      else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); close(true); }
      else if (e.key === "Tab") close(false);
    });
    pop.addEventListener("click", e => { const li = e.target.closest(".dd-opt"); if (li) choose(+li.dataset.i); });
    pop.addEventListener("pointermove", e => { const li = e.target.closest(".dd-opt"); if (li && +li.dataset.i !== act && !opts[+li.dataset.i].disabled) { act = +li.dataset.i; paint(); } });
    function update() { root.querySelector(".dd-v").textContent = cfg.display(cfg.get()); if (isOpen()) { build(); paint(); } }
    update();
    return { update };
  }

  const tplDD = dropdown($("#tplDD"), {
    label: "Site",
    options: () => [{ value: LIVE, label: "Your website", sub: "Any link" }, ...Object.entries(TEMPLATES).map(([k, t]) => ({ value: k, label: t.label, sub: t.sub }))],
    get: () => state.template,
    set: v => { setTemplate(v); if (v === LIVE && !state.url) setTimeout(() => urlInput.focus(), 0); },
    display: v => (v === LIVE ? "Your website" : TEMPLATES[v].label)
  });
  function setTemplate(v) {
    state.template = v; state.accent = null;
    renderMocks(); applyFonts(); updateSwatches(); layoutStage(); syncHash();
  }
  const weightDD = dropdown($("#weightDD"), {
    label: "Weight",
    options: () => {
      const n = effective("heading"), ws = weightsOf(n);
      return ALL_WEIGHTS.map(w => ({ value: w, label: `${w} ${WEIGHT_LABELS[w]}`, disabled: !!ws && !ws.includes(w), sub: ws && !ws.includes(w) ? "Not in font" : "" }));
    },
    get: () => effWeight(effective("heading")),
    set: v => { state.weight = +v; applyFonts(); syncHash(); renderCode(); },
    display: v => String(v)
  });
  const sizeDD = dropdown($("#sizeDD"), {
    label: "Body",
    options: () => Object.entries(SIZES).map(([v, l]) => ({ value: +v, label: l, sub: +v === 16 ? "Browser default" : "" })),
    get: () => state.size,
    set: v => { state.size = +v; applyFonts(); syncHash(); renderCode(); },
    display: v => SIZES[v]
  });
  function renderWeight() { weightDD.update(); }

  const updateView = radioGroup($("#viewSeg"), VIEWS, () => state.view, v => { state.view = v; stage.dataset.view = v; layoutStage(); syncHash(); },
    it => `<button type="button" role="radio" data-v="${it.v}"><svg class="ic sm"><use href="#i-${it.icon}"/></svg>${it.label}</button>`);
  const updateCats = radioGroup($("#cats"), CATS.map(c => ({ v: c.id, label: c.label })), () => state.cat, v => { state.cat = v; renderList(); },
    it => `<button type="button" class="chip" role="radio" data-v="${it.v}">${it.label}</button>`);
  const updateSwatchRadios = radioGroup($("#swatches"), ACCENTS, () => state.accent || tplOf().accent, v => { state.accent = v; applyFonts(); syncHash(); renderPick(); },
    it => `<button type="button" class="sw" role="radio" data-v="${it.v}" style="--c:${it.v}" aria-label="${it.label}" title="${it.label}"></button>`);
  const pick = $("#accentPick"), pickWrap = $("#pickWrap");
  const isCustomAccent = () => !!state.accent && !ACCENTS.some(a => a.v === state.accent);
  function renderPick() {
    const on = isCustomAccent();
    pickWrap.classList.toggle("on", on);
    pickWrap.style.setProperty("--c", on ? state.accent : "transparent");
    const cur = state.accent || tplOf().accent;
    pick.value = /^#[0-9a-f]{6}$/i.test(cur) ? cur : "#3b5bdb";
    pickWrap.title = on ? `Custom colour ${state.accent}` : "Custom colour";
  }
  function updateSwatches() { updateSwatchRadios(); renderPick(); }
  pick.addEventListener("input", () => { state.accent = pick.value.toLowerCase(); applyFonts(); updateSwatchRadios(); renderPick(); });
  pick.addEventListener("change", () => syncHash());

  const slotBtns = [...document.querySelectorAll(".slot")];
  function selectSlot(s) {
    state.slot = s; preview = null;
    renderSlots(); renderList(); applyFonts(); syncSlotTabs();
  }
  slotBtns.forEach((b, i) => {
    b.addEventListener("click", () => { selectSlot(b.dataset.slot); if (isNarrow()) setSheet(true); else q.focus(); });
    b.addEventListener("keydown", e => {
      if (!["ArrowDown", "ArrowUp", "ArrowLeft", "ArrowRight"].includes(e.key)) return;
      e.preventDefault();
      const n = slotBtns[1 - i]; n.focus(); selectSlot(n.dataset.slot);
    });
  });
  const syncSlotTabs = () => slotBtns.forEach(b => { b.tabIndex = b.dataset.slot === state.slot ? 0 : -1; });

  const appEl = $(".app"), sideEl = $(".side"), sheetBtn = $("#sheetBtn"), sideBody = $("#sideBody");
  const narrowMq = window.matchMedia ? window.matchMedia("(max-width:980px)") : null;
  const isNarrow = () => !!(narrowMq && narrowMq.matches);
  const sheetOpen = () => appEl.classList.contains("sheet-open");
  function setSheet(open) {
    open = !!open && isNarrow();
    appEl.classList.toggle("sheet-open", open);
    sheetBtn.setAttribute("aria-expanded", String(open));
    $("#sheetLabel").textContent = open ? "Hide fonts" : "Show fonts";
    sideBody.inert = isNarrow() && !open;
  }
  sheetBtn.addEventListener("click", () => setSheet(!sheetOpen()));
  $("#stageWrap").addEventListener("pointerdown", () => { if (sheetOpen()) setSheet(false); });
  if (narrowMq && narrowMq.addEventListener) narrowMq.addEventListener("change", () => setSheet(false));
  new ResizeObserver(() => { if (!sheetOpen()) appEl.style.setProperty("--sheet-h", `${sideEl.offsetHeight}px`); }).observe(sideEl);
  setSheet(false);

  function renderTheme() {
    const dark = state.theme === "dark";
    $("#themeBtn").innerHTML = `<svg class="ic"><use href="#i-${dark ? "sun" : "moon"}"/></svg>`;
    $("#themeBtn").setAttribute("aria-label", dark ? "Show preview in light mode" : "Show preview in dark mode");
    $("#themeBtn").title = dark ? "Light preview" : "Dark preview";
  }
  $("#themeBtn").addEventListener("click", () => { state.theme = state.theme === "dark" ? "light" : "dark"; renderTheme(); applyFonts(); syncHash(); });

  const urlInput = $("#urlInput");
  const frames = [
    { el: $("#siteFrame"), msg: $("#siteMsg"), mobile: false, ready: false, sent: new Set(), edits: new Map() },
    { el: $("#phoneFrame"), msg: $("#phoneMsg"), mobile: true, ready: false, sent: new Set(), edits: new Map() }
  ];
  const mockFrames = [
    { root: $("#site"), mock: true, mobile: false, edits: new Map() },
    { root: $("#screen"), mock: true, mobile: true, edits: new Map() }
  ];
  const liveBack = [];
  const hostOf = u => { try { return new URL(u).hostname.replace(/^www\./, ""); } catch (e) { return String(u); } };

  function fontSpec(f, n) {
    const o = { family: n, stack: stack(n) };
    const l = local.get(n);
    if (l) {
      if (l.buf && !f.sent.has(n)) { o.file = { data: l.buf, weight: l.descriptor }; f.sent.add(n); }
    } else {
      const r = info.get(n);
      if (r && r.url) o.url = r.url;
    }
    return o;
  }
  function sendFonts(f) {
    if (!isLive() || !f.ready || !f.el.contentWindow) return;
    const h = effective("heading"), b = effective("body");
    try { f.el.contentWindow.postMessage({ fontroom: 1, type: "fonts", heading: fontSpec(f, h), body: fontSpec(f, b), weight: effWeight(h) }, "*"); } catch (e) { /* frame gone */ }
  }
  function sendFontsAll() { frames.forEach(sendFonts); }

  function setMsg(f, text, loading) {
    f.msg.hidden = !text;
    f.msg.innerHTML = text ? (loading ? '<span class="loading-dot"></span>' : "") + esc(text) : "";
  }
  function unloadFrames() {
    setSelecting(false);
    frames.forEach(f => { f.ready = false; f.sent.clear(); f.edits.clear(); if (f.el.getAttribute("src") && f.el.getAttribute("src") !== "about:blank") f.el.src = "about:blank"; });
  }
  function renderLive(force) {
    const url = state.url;
    $("#domain").textContent = url ? hostOf(url) : "your-website.com";
    if (document.activeElement !== urlInput) urlInput.value = url;
    $("#urlBack").hidden = !liveBack.length;
    frames.forEach(f => {
      if (!url) {
        f.el.hidden = true;
        setMsg(f, f.mobile ? "The mobile version shows here." : "Paste a link above to see your fonts on a real website.");
        return;
      }
      const src = `api/preview?url=${encodeURIComponent(url)}${f.mobile ? "&ua=mobile" : ""}`;
      f.el.hidden = false;
      if (!force && f.el.getAttribute("src") === src) return;
      if (f.el.getAttribute("src") !== src) f.edits.clear();
      if (sel && sel.f === f) { sel = null; renderType(); }
      f.ready = false; f.sent.clear();
      setMsg(f, `Loading ${hostOf(url)}`, true);
      f.el.src = src;
    });
  }
  function openUrl(raw, force) {
    const url = normalizeSiteUrl(raw);
    if (!url) { toast("That doesn't look like a web address. Try something like stripe.com.", "err", "live"); return false; }
    if (state.url && state.url !== url) { liveBack.push(state.url); if (liveBack.length > 30) liveBack.shift(); }
    state.url = url;
    urlInput.value = url;
    renderLive(force); syncHash();
    return true;
  }
  function submitUrl(raw, force) {
    const url = normalizeSiteUrl(raw);
    if (isLive() || !url) return openUrl(raw, force);
    liveBack.length = 0;
    state.url = url; urlInput.value = url;
    setTemplate(LIVE);
    return true;
  }
  frames.forEach(f => f.el.addEventListener("load", () => {
    const src = f.el.getAttribute("src");
    if (src && src !== "about:blank") setMsg(f, "");
  }));

  const typeBar = $("#typeBar"), typeTools = $("#typeTools"), typeInfo = $("#typeInfo");
  const CASE_BTNS = [...document.querySelectorAll("#tCase button")];
  const WEIGHT_NAMES = ALL_WEIGHTS;
  let selecting = false;
  let sel = null;

  function postTo(f, m) {
    try { f.el.contentWindow.postMessage({ fontroom: 1, ...m }, "*"); } catch (e) { /* frame gone */ }
  }
  const selProps = () => (sel && sel.f.edits.get(sel.path)) || {};
  const cur = k => { const p = selProps(); return p[k] !== undefined ? p[k] : sel && sel.vals[k]; };
  const curFamily = () => selProps().family || (sel ? sel.role : "body");
  const famLabel = v => (v === "heading" ? effective("heading") : v === "body" ? effective("body") : (sel && sel.siteName) || "Original font");

  function setProp(k, v) {
    if (!sel) return;
    const p = { ...selProps() };
    if (v === null || v === undefined) delete p[k]; else p[k] = v;
    if (k === "family") { if (v === "site") p.site = sel.site; else delete p.site; }
    if (Object.keys(p).length) sel.f.edits.set(sel.path, p); else sel.f.edits.delete(sel.path);
    pushEdit(sel.f, sel.path, p);
    renderType(); refreshResetAll();
  }
  function resetEdit() {
    if (!sel) return;
    sel.f.edits.delete(sel.path);
    pushEdit(sel.f, sel.path, null);
    renderType(); refreshResetAll();
  }
  function resetAllEdits() {
    frames.forEach(f => { if (f.edits.size) { f.edits.clear(); postTo(f, { type: "edits", list: [] }); } });
    mockFrames.forEach(f => { [...f.edits.keys()].forEach(key => paintMock(key, null)); f.edits.clear(); });
    markSel();
    renderType(); refreshResetAll();
  }
  function refreshResetAll() {
    const n = frames.concat(mockFrames).reduce((a, f) => a + f.edits.size, 0);
    const b = $("#tResetAll");
    b.hidden = n < 1;
    b.textContent = `Reset all (${n})`;
    $("#tReset").disabled = !sel || !sel.f.edits.has(sel.path);
  }

  function stepper(root, cfg) {
    root.setAttribute("role", "group");
    root.setAttribute("aria-label", cfg.label);
    root.innerHTML = `<span class="step-k">${cfg.label}</span><button type="button" class="step-b" tabindex="-1" aria-label="Decrease ${cfg.label.toLowerCase()}">−</button><input class="step-i" type="text" inputmode="decimal" autocomplete="off" spellcheck="false" aria-label="${cfg.label}${cfg.unit ? ` in ${cfg.unit}` : ""}"><button type="button" class="step-b" tabindex="-1" aria-label="Increase ${cfg.label.toLowerCase()}">+</button>`;
    const inp = root.querySelector("input");
    const [dec, inc] = root.querySelectorAll("button");
    const fmt = v => String(+(+v).toFixed(cfg.digits));
    const paint = () => { const v = cfg.get(); if (document.activeElement !== inp) inp.value = v === undefined || v === null || !isFinite(v) ? "" : fmt(v); };
    const commit = v => { if (isFinite(v)) cfg.set(+Math.min(cfg.max, Math.max(cfg.min, v)).toFixed(cfg.digits)); paint(); };
    const bump = (dir, big) => { const v = +cfg.get(); commit((isFinite(v) ? v : cfg.min) + dir * cfg.step * (big ? 10 : 1)); };
    dec.addEventListener("click", e => bump(-1, e.shiftKey));
    inc.addEventListener("click", e => bump(1, e.shiftKey));
    inp.addEventListener("keydown", e => {
      if (e.key === "ArrowUp" || e.key === "ArrowDown") { e.preventDefault(); bump(e.key === "ArrowUp" ? 1 : -1, e.shiftKey); }
      else if (e.key === "Enter") { e.preventDefault(); commit(parseFloat(inp.value)); inp.select(); }
      else if (e.key === "Escape") { inp.value = ""; inp.blur(); }
    });
    inp.addEventListener("change", () => commit(parseFloat(inp.value)));
    inp.addEventListener("blur", paint);
    return { update: paint };
  }

  const famDD = dropdown($("#tFamDD"), {
    label: "Font",
    options: () => (sel && sel.f.mock ? ["heading", "body"] : ["heading", "body", "site"]).map(v => ({ value: v, label: famLabel(v), sub: v === "site" ? "Original" : v === "heading" ? "Heading" : "Body" })),
    get: curFamily,
    set: v => setProp("family", v),
    display: v => famLabel(v)
  });
  const wtDD = dropdown($("#tWeightDD"), {
    label: "Weight",
    options: () => {
      const fam = curFamily();
      const ws = fam === "site" ? null : weightsOf(effective(fam));
      return WEIGHT_NAMES.map(w => ({ value: w, label: `${w} ${WEIGHT_LABELS[w]}`, disabled: !!ws && !ws.includes(w), sub: ws && !ws.includes(w) ? "Not in font" : "" }));
    },
    get: () => cur("weight") || 400,
    set: v => setProp("weight", +v),
    display: v => String(v)
  });
  const sizeStep = stepper($("#tSize"), { label: "Size", unit: "pixels", min: 6, max: 400, step: 1, digits: 1, get: () => cur("size"), set: v => setProp("size", v) });
  const lineStep = stepper($("#tLine"), { label: "Line", unit: "line heights", min: 0.5, max: 4, step: 0.05, digits: 2, get: () => cur("lineHeight"), set: v => setProp("lineHeight", v) });
  const spaceStep = stepper($("#tSpace"), { label: "Track", unit: "em", min: -0.2, max: 1, step: 0.01, digits: 3, get: () => cur("spacing"), set: v => setProp("spacing", v) });
  const ALIGNS = [{ v: "left", label: "Align left" }, { v: "center", label: "Align centre" }, { v: "right", label: "Align right" }, { v: "justify", label: "Justify" }];
  const alignUpdate = radioGroup($("#tAlign"), ALIGNS, () => cur("align") || "left", v => setProp("align", v),
    it => `<button type="button" role="radio" data-v="${it.v}" aria-label="${it.label}" title="${it.label}"><svg class="ic sm"><use href="#i-al-${it.v}"/></svg></button>`);

  const pressed = (b, on) => b.setAttribute("aria-pressed", String(!!on));
  $("#tItalic").addEventListener("click", () => setProp("italic", !cur("italic")));
  $("#tUnder").addEventListener("click", () => setProp("deco", cur("deco") === "underline" ? "none" : "underline"));
  $("#tStrike").addEventListener("click", () => setProp("deco", cur("deco") === "line-through" ? "none" : "line-through"));
  CASE_BTNS.forEach(b => b.addEventListener("click", () => setProp("transform", cur("transform") === b.dataset.v ? "none" : b.dataset.v)));
  $("#tColor").addEventListener("input", e => setProp("color", e.target.value));
  $("#tMark").addEventListener("click", () => setProp("bg", cur("bg") ? null : $("#tMarkColor").value));
  $("#tMarkColor").addEventListener("input", e => setProp("bg", e.target.value));
  $("#tReset").addEventListener("click", resetEdit);
  $("#tResetAll").addEventListener("click", resetAllEdits);

  function syncTypeBar() {
    const open = selecting || !!sel;
    if (typeBar.hidden !== open) return;
    const before = typeBar.offsetHeight;
    typeBar.hidden = !open;
    if (!isLive()) $("#stageWrap").scrollTop += typeBar.offsetHeight - before;
    layoutStage();
  }
  function renderType() {
    syncTypeBar();
    refreshResetAll();
    if (typeBar.hidden) return;
    typeBar.classList.toggle("is-empty", !sel);
    typeTools.inert = !sel;
    $("#tLine").hidden = $("#tAlign").hidden = !!(sel && sel.range);
    typeInfo.hidden = !!sel;
    typeInfo.textContent = sel ? "" : "Click any heading or text, or highlight a few words, to change font, weight, size and more.";
    if (!sel) return;
    famDD.update(); wtDD.update(); sizeStep.update(); lineStep.update(); spaceStep.update(); alignUpdate();
    pressed($("#tItalic"), cur("italic"));
    pressed($("#tUnder"), cur("deco") === "underline");
    pressed($("#tStrike"), cur("deco") === "line-through");
    CASE_BTNS.forEach(b => pressed(b, cur("transform") === b.dataset.v));
    pressed($("#tMark"), cur("bg"));
    if (cur("bg") && document.activeElement !== $("#tMarkColor")) $("#tMarkColor").value = cur("bg");
    if (document.activeElement !== $("#tColor")) $("#tColor").value = cur("color") || "#000000";
  }
  function setSelecting(on) {
    on = !!on && (!isLive() || !!state.url);
    if (on === selecting) {
      if (!on && sel) {
        if (!sel.f.mock) postTo(sel.f, { type: "deselect" });
        clearPicked();
      }
      return;
    }
    selecting = on;
    if (!on) sel = null;
    stage.classList.toggle("is-picking", on);
    frames.forEach(f => { if (f.ready) postTo(f, { type: "select", on }); });
    markSel();
    renderType();
    layoutStage();
  }
  function clearPicked() {
    sel = null;
    markSel();
    renderType();
  }
  function readVals(v) {
    const n = (x, fb) => (isFinite(+x) && x !== null && x !== "" ? +x : fb);
    return {
      size: n(v.size, 16), weight: n(v.weight, 400), italic: v.italic === true,
      align: ["left", "center", "right", "justify"].includes(v.align) ? v.align : "left",
      lineHeight: n(v.lineHeight, 1.4), spacing: n(v.spacing, 0),
      transform: ["none", "uppercase", "lowercase", "capitalize"].includes(v.transform) ? v.transform : "none",
      deco: ["none", "underline", "line-through"].includes(v.deco) ? v.deco : "none",
      color: /^#[0-9a-f]{6}$/i.test(v.color) ? v.color : "#000000"
    };
  }
  function computedVals(el) {
    const cs = getComputedStyle(el);
    const size = parseFloat(cs.fontSize) || 16;
    const lh = parseFloat(cs.lineHeight);
    const ls = parseFloat(cs.letterSpacing);
    const rgb = String(cs.color).match(/[\d.]+/g);
    const line = cs.textDecorationLine || cs.textDecoration || "";
    return readVals({
      size: Math.round(size * 10) / 10,
      weight: Math.round((parseInt(cs.fontWeight, 10) || 400) / 100) * 100,
      italic: cs.fontStyle === "italic",
      align: cs.textAlign === "start" ? "left" : cs.textAlign === "end" ? "right" : cs.textAlign,
      lineHeight: isFinite(lh) ? Math.round((lh > 4 ? lh / size : lh) * 100) / 100 : 1.2,
      spacing: isFinite(ls) ? Math.round((ls / size) * 1000) / 1000 : 0,
      transform: cs.textTransform,
      deco: /underline/.test(line) ? "underline" : /line-through/.test(line) ? "line-through" : "none",
      color: rgb && rgb.length >= 3 ? "#" + rgb.slice(0, 3).map(c => Math.round(+c).toString(16).padStart(2, "0")).join("") : ""
    });
  }
  const MOCK_CSS = {
    size: ["font-size", v => `${v}px`], weight: ["font-weight", String], italic: ["font-style", v => (v ? "italic" : "normal")],
    align: ["text-align", String], lineHeight: ["line-height", String], spacing: ["letter-spacing", v => `${v}em`],
    transform: ["text-transform", String], deco: ["text-decoration", String], color: ["color", String],
    bg: ["background-color", String], family: ["font-family", v => (v === "heading" ? "var(--fh)" : "var(--fb)")]
  };
  function textNodes(root) {
    const walker = document.createTreeWalker(root, 4);
    const out = [];
    while (walker.nextNode()) out.push(walker.currentNode);
    return out;
  }
  function wrapMarks(key) {
    let pos = 0;
    const out = [];
    textNodes(key.base).forEach(node => {
      const len = node.nodeValue.length, from = Math.max(key.s - pos, 0), to = Math.min(key.e - pos, len);
      pos += len;
      if (to <= from || !node.nodeValue.slice(from, to).trim() || node.parentNode.closest("svg")) return;
      if (to < len) node.splitText(to);
      const part = from > 0 ? node.splitText(from) : node;
      const m = document.createElement("fr-mark");
      part.parentNode.insertBefore(m, part);
      m.appendChild(part);
      m.frKey = key;
      out.push(m);
    });
    return out;
  }
  function unwrap(el) {
    const parent = el.parentNode;
    if (!parent) return;
    while (el.firstChild) parent.insertBefore(el.firstChild, el);
    parent.removeChild(el);
    parent.normalize();
  }
  function paintMock(key, props) {
    const whole = !!key.nodeType;
    if (!whole && props && !key.els) {
      key.els = wrapMarks(key);
      const s = window.getSelection && window.getSelection();
      if (s) s.removeAllRanges();
    }
    const els = whole ? [key] : key.els || [];
    els.forEach(el => Object.keys(MOCK_CSS).forEach(k => {
      const [name, format] = MOCK_CSS[k];
      if (props && props[k] !== undefined) el.style.setProperty(name, format(props[k]), "important");
      else el.style.removeProperty(name);
    }));
    if (!whole && !props) { els.forEach(unwrap); key.els = null; }
  }
  function pushEdit(f, path, props) {
    if (!f.mock) { postTo(f, { type: "edit", path, props }); return; }
    paintMock(path, props && Object.keys(props).length ? props : null);
    markSel();
  }
  function markSel() {
    stage.querySelectorAll(".mock [data-fr-sel]").forEach(el => el.removeAttribute("data-fr-sel"));
    if (!sel || !sel.f.mock) return;
    (sel.path.nodeType ? [sel.path] : sel.path.els || []).forEach(el => el.setAttribute("data-fr-sel", ""));
  }
  const mockOf = node => mockFrames.find(f => !f.root.hidden && f.root.contains(node));
  const hasOwnText = el => [...el.childNodes].some(n => n.nodeType === 3 && n.nodeValue.trim());
  function pickMock(f, key, el, tag, text) {
    sel = { f, path: key, range: !key.nodeType, tag, text: text.replace(/\s+/g, " ").trim().slice(0, 80), role: el.closest(".h") ? "heading" : "body", vals: computedVals(el) };
    markSel();
    renderType();
  }
  function readHighlight() {
    if (isLive()) return;
    const s = window.getSelection && window.getSelection();
    if (!s || !s.rangeCount) return;
    const r = s.getRangeAt(0);
    const f = mockOf(r.startContainer);
    if (!f || !f.root.contains(r.endContainer)) return;
    if (r.collapsed || !r.toString().trim()) {
      if (!selecting && sel && sel.f.mock) clearPicked();
      return;
    }
    let base = r.commonAncestorContainer;
    if (base.nodeType !== 1) base = base.parentNode;
    while (base.tagName === "FR-MARK") base = base.parentNode;
    const offset = (node, at) => { const x = document.createRange(); x.selectNodeContents(base); x.setEnd(node, at); return x.toString().length; };
    const from = offset(r.startContainer, r.startOffset), to = offset(r.endContainer, r.endOffset);
    const same = k => !k.nodeType && k.base === base && k.s === from && k.e === to;
    if (sel && sel.f === f && same(sel.path)) return;
    const key = [...f.edits.keys()].find(same) || { base, s: from, e: to, els: null };
    let seen = 0;
    const first = textNodes(base).find(n => (seen += n.nodeValue.length) > from);
    pickMock(f, key, (key.els && key.els[0]) || (first ? first.parentNode : base), "text", r.toString());
  }
  let holding = false, highlightTimer = 0;
  const queueHighlight = () => { clearTimeout(highlightTimer); highlightTimer = setTimeout(() => { if (!holding) readHighlight(); }, 120); };
  stage.addEventListener("pointerdown", () => { holding = true; });
  ["pointerup", "pointercancel"].forEach(name => window.addEventListener(name, () => { if (holding) { holding = false; queueHighlight(); } }));
  document.addEventListener("selectionchange", queueHighlight);
  stage.addEventListener("click", e => {
    if (!selecting || isLive()) return;
    const f = mockOf(e.target);
    if (!f) return;
    const s = window.getSelection && window.getSelection();
    if (s && !s.isCollapsed && s.toString().trim()) return;
    let el = e.target.closest("svg") ? e.target.closest("svg").parentNode : e.target;
    while (el !== f.root && !hasOwnText(el)) el = el.parentNode;
    if (el === f.root) return;
    e.preventDefault();
    if (el.tagName === "FR-MARK" && el.frKey) pickMock(f, el.frKey, el, "text", el.textContent);
    else pickMock(f, el, el, el.tagName.toLowerCase(), el.textContent);
  });
  function onSelected(f, d) {
    if (!selecting && d.path && !String(d.path).includes("@")) return;
    if (!d.path || typeof d.path !== "string") { if (sel && sel.f === f) sel = null; renderType(); return; }
    if (sel && sel.f !== f) postTo(sel.f, { type: "deselect" });
    sel = {
      f, path: d.path, range: d.path.includes("@"),
      tag: String(d.tag || "").slice(0, 20),
      text: String(d.text || "").slice(0, 80),
      role: d.role === "heading" ? "heading" : "body",
      site: String(d.site || "").slice(0, 300),
      siteName: String(d.siteName || "").slice(0, 60),
      vals: readVals(d.vals && typeof d.vals === "object" ? d.vals : {})
    };
    renderType();
  }
  function escapeSelect() {
    if (!sel) { setSelecting(false); return; }
    if (!sel.f.mock) postTo(sel.f, { type: "deselect" });
    clearPicked();
  }
  function toggleSelect() {
    if (isLive() && !state.url) {
      urlInput.focus();
      toast("Paste a link to a website first, then select its text.", "err", "live");
      return;
    }
    setSelecting(!selecting);
  }

  window.addEventListener("message", e => {
    const f = frames.find(x => x.el.contentWindow && x.el.contentWindow === e.source);
    const d = e.data;
    if (!f || !d || d.fontroom !== 1 || !isLive()) return;
    if (d.type === "ready") {
      f.ready = true; setMsg(f, ""); sendFonts(f);
      if (f.edits.size) postTo(f, { type: "edits", list: [...f.edits] });
      if (selecting) postTo(f, { type: "select", on: true });
      refreshResetAll();
    }
    else if (d.type === "selected") onSelected(f, d);
    else if (d.type === "key") { if (d.key === "Escape") escapeSelect(); }
    else if (d.type === "navigate" && typeof d.url === "string") openUrl(d.url);
    else if (d.type === "error") { setMsg(f, ""); toast(String(d.message || "This page couldn't be loaded.").slice(0, 220), "err", "live"); }
  });
  $("#urlBar").addEventListener("submit", e => {
    e.preventDefault();
    if (urlInput.value.trim()) submitUrl(urlInput.value, true);
    else { toast("Paste a link first, like linear.app.", "err", "live"); urlInput.focus(); }
  });
  urlInput.addEventListener("paste", () => setTimeout(() => { if (normalizeSiteUrl(urlInput.value)) submitUrl(urlInput.value); }, 0));
  urlInput.addEventListener("keydown", e => { const shown = isLive() ? state.url : ""; if (e.key === "Escape" && urlInput.value !== shown) { e.preventDefault(); urlInput.value = shown; } });
  $("#urlBack").addEventListener("click", () => {
    const prev = liveBack.pop();
    if (!prev) return;
    state.url = prev; urlInput.value = prev;
    renderLive(); syncHash();
    if (!liveBack.length) urlInput.focus();
  });

  function renderMocks() {
    const live = isLive();
    setSelecting(false);
    mockFrames.forEach(f => f.edits.clear());
    $(".app").classList.toggle("is-live", live);
    $("#urlBar").classList.toggle("is-sample", !live);
    $("#urlTag").hidden = live;
    urlInput.placeholder = live ? "Paste a link to any website, like linear.app" : "paste a link, like linear.app";
    $("#site").hidden = live; $("#screen").hidden = live;
    $("#siteLive").hidden = !live; $("#phoneLive").hidden = !live;
    $("#phoneLabel").textContent = live ? "Mobile" : "Mobile app";
    if (live) { renderLive(); tplDD.update(); return; }
    unloadFrames();
    $("#urlBack").hidden = true;
    if (document.activeElement !== urlInput) urlInput.value = "";
    const t = TEMPLATES[state.template];
    const site = $("#site"), screen = $("#screen");
    site.dataset.t = state.template; screen.dataset.t = state.template;
    site.innerHTML = t.site(); screen.innerHTML = t.app();
    $("#domain").textContent = t.domain;
    document.querySelectorAll(".mock .h, .mock p, .mock .m-btn, .mock .mg-quote").forEach(el => {
      el.setAttribute("contenteditable", "plaintext-only");
      el.spellcheck = false;
    });
    tplDD.update();
  }

  function layoutStage() {
    const browser = $("#browser");
    const live = isLive();
    const w = $("#stageWrap").clientWidth - (window.innerWidth <= 520 ? 32 : 56);
    let stacked = false, siteW = w;
    if (state.view === "both") {
      if (w < 900) stacked = true;
      else siteW = w - 395 - 28;
    }
    stage.classList.toggle("stacked", stacked);
    let zoom = 1, logical = 0;
    if (state.view === "both" && !stacked && siteW < 1040) { logical = 1200; zoom = siteW / 1200; }
    if (live) {
      const frame = $("#siteFrame");
      const visH = Math.round(Math.min(900, Math.max(480, (window.innerHeight || 900) - 190 - (typeBar.hidden ? 0 : typeBar.offsetHeight))));
      browser.style.width = ""; browser.style.zoom = "";
      $("#siteLive").style.height = visH + "px";
      frame.style.width = logical ? logical + "px" : "";
      frame.style.height = logical ? Math.round(visH / zoom) + "px" : "";
      frame.style.transform = logical ? `scale(${zoom.toFixed(4)})` : "";
    } else {
      browser.style.width = logical ? logical + "px" : "";
      browser.style.zoom = zoom === 1 ? "" : zoom.toFixed(4);
    }
    const shown = state.view === "site" ? Math.min(siteW, 1440) : siteW;
    $("#siteWidth").textContent = logical ? `${logical} px wide` : `${Math.round(shown)} px wide`;
    $("#siteScale").textContent = logical ? `Scaled to ${Math.round(zoom * 100)}% to fit` : "Actual size";
    $("#phoneWidth").textContent = `${(live ? $("#phoneLive") : $("#screen")).offsetWidth} px wide`;
  }
  const ro = new ResizeObserver(layoutStage);
  ro.observe($("#stageWrap"));
  ro.observe($("#screen"));
  ro.observe($("#phoneLive"));
  ro.observe(typeBar);
  window.addEventListener("resize", layoutStage);

  let codeTab = "css";
  const TABS = [{ v: "css", label: "HTML + CSS" }, { v: "tailwind", label: "Tailwind" }, { v: "next", label: "Next.js" }, { v: "flutter", label: "Flutter" }, { v: "expo", label: "Expo" }];
  const usesLocal = () => local.has(state.heading) || local.has(state.body);
  const tabsNow = () => (usesLocal() ? TABS.filter(x => x.v === "css" || x.v === "next") : TABS);
  function codeInput() {
    const h = state.heading, b = state.body;
    const hw = weightsOf(h) || ALL_WEIGHTS, bwList = weightsOf(b) || [400, 700];
    return { heading: h, body: b, hWeight: nearestWeight(hw, state.weight), hWeights: hw, bWeights: bodyWeights(bwList), hCat: catOf(h), bCat: catOf(b), bodyPx: state.size, hLocal: local.get(h) || null, bLocal: local.get(b) || null };
  }
  function renderTabs() {
    const t = $("#tabs");
    const tabs = tabsNow();
    if (!tabs.some(x => x.v === codeTab)) codeTab = "css";
    t.innerHTML = tabs.map(x => `<button type="button" role="tab" id="tab-${x.v}" aria-controls="codeBody" aria-selected="${x.v === codeTab}" tabindex="${x.v === codeTab ? 0 : -1}" data-v="${x.v}">${x.label}</button>`).join("");
    $("#codeBody").setAttribute("aria-labelledby", "tab-" + codeTab);
  }
  $("#tabs").addEventListener("click", e => { const b = e.target.closest("[role=tab]"); if (b) { codeTab = b.dataset.v; renderTabs(); renderCode(); } });
  $("#tabs").addEventListener("keydown", e => {
    const d = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
    if (!d) return;
    const tabs = tabsNow();
    const i = tabs.findIndex(x => x.v === codeTab);
    codeTab = tabs[(i + d + tabs.length) % tabs.length].v;
    renderTabs(); renderCode(); $("#tab-" + codeTab).focus();
  });
  let blocks = [];
  function renderCode() {
    if ($("#drawer").hidden) return;
    const inp = codeInput();
    renderTabs();
    $("#drawerSub").textContent = `${inp.heading} ${inp.hWeight} for headings, ${inp.body} for body text` + (usesLocal() ? ". Your own font file needs self-hosting, so this shows HTML + CSS and Next.js setup." : "");
    blocks = (usesLocal() ? buildLocalCode(inp) : buildCode(inp))[codeTab];
    $("#codeBody").innerHTML = blocks.map((bk, i) => `<div class="code-block"><div class="code-head"><span>${esc(bk.label)}</span><button type="button" class="copy" data-i="${i}"><span class="swap"><svg class="ic sm a"><use href="#i-copy"/></svg><svg class="ic sm b tick"><use href="#i-check"/></svg></span><span class="swap swap-lbl"><span class="a">Copy</span><span class="b" aria-hidden="true">Copied</span></span></button></div><pre><code>${esc(bk.code)}</code></pre></div>`).join("");
  }
  $("#codeBody").addEventListener("click", async e => {
    const b = e.target.closest(".copy");
    if (!b) return;
    const ok = await copyText(blocks[+b.dataset.i].code);
    flash(b, ok);
    if (ok) {
      const blk = b.closest(".code-block");
      blk.classList.remove("is-copied"); void blk.offsetWidth; blk.classList.add("is-copied");
      b.setAttribute("aria-label", "Copied");
      setTimeout(() => b.removeAttribute("aria-label"), 1800);
    } else toast("Your browser blocked the clipboard. Select the code and copy it manually.", "err");
  });
  const drawer = $("#drawer");
  const drawerOpen = () => !drawer.hidden && !drawer.classList.contains("closing");
  let drawerTimer = 0;
  function finishClose() { clearTimeout(drawerTimer); drawer.classList.remove("closing"); drawer.hidden = true; }
  function openDrawer() { clearTimeout(drawerTimer); drawer.classList.remove("closing"); drawer.hidden = false; $("#codeBtn").setAttribute("aria-expanded", "true"); renderTabs(); renderCode(); $("#tab-" + codeTab).focus(); }
  function closeDrawer() {
    $("#codeBtn").setAttribute("aria-expanded", "false");
    $("#codeBtn").focus();
    if (drawer.hidden || (reduceMotion && reduceMotion.matches)) { finishClose(); return; }
    drawer.classList.add("closing");
    drawerTimer = setTimeout(finishClose, 260);
  }
  drawer.addEventListener("animationend", e => { if (e.target === drawer && drawer.classList.contains("closing")) finishClose(); });
  $("#codeBtn").addEventListener("click", () => (drawerOpen() ? closeDrawer() : openDrawer()));
  $("#drawerClose").addEventListener("click", closeDrawer);

  $("#shareBtn").addEventListener("click", async () => {
    syncHash();
    const ok = await copyText(location.href);
    flash($("#shareBtn"), ok);
    if (!ok) { toast("Couldn't copy the link. Copy it from the address bar instead.", "err"); return; }
    toast(usesLocal() ? "Link copied. Your own font file stays on this device, so the link opens with the default font in its place." : "Link copied. It opens with this exact setup.");
  });

  function refreshAll() { applyFonts(); renderSlots(); renderWeight(); renderList(); syncHash(); renderCode(); renderSaved(); }
  function swapFonts() {
    preview = null;
    [state.heading, state.body] = [state.body, state.heading];
    refreshAll();
  }
  function shufflePair() {
    const opts = PAIRS.filter(p => p[0] !== state.heading || p[1] !== state.body);
    const [h, b] = opts[Math.floor(Math.random() * opts.length)];
    preview = null;
    state.heading = h; state.body = b;
    loadFont(h); loadFont(b);
    refreshAll();
  }
  $("#swapBtn").addEventListener("click", swapFonts);
  $("#shuffleBtn").addEventListener("click", shufflePair);

  const savedIndex = () => saved.findIndex(x => x.h === state.heading && x.b === state.body);
  function storeSaved() { try { localStorage.setItem(SAVED_KEY, JSON.stringify(saved)); return true; } catch (e) { return false; } }
  function renderSaved() {
    const i = savedIndex();
    const btn = $("#saveBtn");
    btn.setAttribute("aria-pressed", String(i >= 0));
    btn.setAttribute("aria-label", i >= 0 ? "Remove this pairing from Saved" : "Save this pairing");
    btn.title = i >= 0 ? "Saved. Click to remove" : "Save this pairing";
    $("#savedCount").textContent = saved.length ? String(saved.length) : "";
    const el = $("#savedList");
    if (!saved.length) {
      el.innerHTML = `<p class="empty">Nothing saved yet. Press the bookmark next to “Try a pairing” to keep the current pair here. Saved pairings stay in this browser.</p>`;
      return;
    }
    const flip = saved.length > 1 ? `<div class="flip"><button type="button" class="icon-btn flip-btn" data-d="-1" aria-label="Previous saved pairing"><svg class="ic sm"><use href="#i-back"/></svg></button><span>Flip through these on the preview <kbd>[</kbd> <kbd>]</kbd></span><button type="button" class="icon-btn flip-btn" data-d="1" aria-label="Next saved pairing"><svg class="ic sm"><use href="#i-next"/></svg></button></div>` : "";
    el.innerHTML = flip + saved.map((x, k) => `<div class="saved-row${k === i ? " current" : ""}"><button type="button" class="saved-apply" data-i="${k}" aria-label="Use ${esc(x.h)} ${x.w} with ${esc(x.b)}"><span class="saved-h" style="font-family:'pv ${esc(x.h)}','${esc(x.h)}',var(--ui)">${esc(x.h)}</span><span class="saved-b"><span style="font-family:'pv ${esc(x.b)}','${esc(x.b)}',var(--ui)">${esc(x.b)}</span> <small>· heading ${x.w}</small></span></button><button type="button" class="icon-btn saved-del" data-i="${k}" aria-label="Remove ${esc(x.h)} with ${esc(x.b)}"><svg class="ic sm"><use href="#i-x"/></svg></button></div>`).join("");
    saved.forEach(x => { loadPreview(x.h); loadPreview(x.b); });
  }
  function toggleSave() {
    const i = savedIndex();
    if (i >= 0) {
      saved.splice(i, 1);
      storeSaved();
      renderSaved();
      toast("Removed from Saved.");
      return;
    }
    if (usesLocal()) { toast("Pairings with your own font file can't be saved, because the file isn't stored anywhere.", "err"); return; }
    saved.unshift({ h: state.heading, b: state.body, w: effWeight(state.heading) });
    saved = saved.slice(0, 40);
    const ok = storeSaved();
    renderSaved();
    toast(ok ? `Saved ${state.heading} with ${state.body}.${saved.length === 2 ? " Press [ and ] to flip between your saved pairings." : ""}` :"Saved for this visit only. Your browser blocked storage, so it won't be here after a reload.", ok ? "" : "err");
  }
  $("#saveBtn").addEventListener("click", toggleSave);
  $("#savedList").addEventListener("click", e => {
    const del = e.target.closest(".saved-del");
    if (del) {
      saved.splice(+del.dataset.i, 1);
      storeSaved(); renderSaved();
      const next = $("#savedList").querySelector(".saved-del") || $("#tab-saved");
      next.focus();
      return;
    }
    const fb = e.target.closest(".flip-btn");
    if (fb) { flipSaved(+fb.dataset.d); return; }
    const ap = e.target.closest(".saved-apply");
    if (ap) applySaved(+ap.dataset.i);
  });
  function flipSaved(d) {
    if (saved.length < 2) {
      toast(saved.length ? "Save one more pairing, then flip between them with [ and ]." : "Save a few pairings with S, then flip between them with [ and ].", "", "flip");
      return;
    }
    const i = savedIndex();
    const k = i < 0 ? (d > 0 ? 0 : saved.length - 1) : (i + d + saved.length) % saved.length;
    applySaved(k);
    toast(`${k + 1} of ${saved.length}: ${saved[k].h} with ${saved[k].b}`, "", "flip");
  }
  function applySaved(k) {
    const x = saved[k];
    preview = null;
    state.heading = canonical(x.h); state.body = canonical(x.b);
    if (ALL_WEIGHTS.includes(+x.w)) state.weight = +x.w;
    [x.h, x.b].forEach(n => { if (!BY_NAME.has(n.toLowerCase())) custom.set(n, { name: n, cat: "custom" }); });
    loadFont(state.heading); loadFont(state.body);
    refreshAll();
  }

  const sideTabs = [$("#tab-fonts"), $("#tab-saved")];
  function showSideTab(which, focus) {
    sideTabs.forEach(t => {
      const on = t.id === "tab-" + which;
      t.setAttribute("aria-selected", String(on));
      t.tabIndex = on ? 0 : -1;
      $("#" + t.getAttribute("aria-controls")).hidden = !on;
    });
    if (focus) $("#tab-" + which).focus();
  }
  sideTabs.forEach(t => t.addEventListener("click", () => showSideTab(t.id.slice(4))));
  $("#sideTabs").addEventListener("keydown", e => {
    if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key)) return;
    e.preventDefault();
    showSideTab($("#tab-fonts").getAttribute("aria-selected") === "true" ? "saved" : "fonts", true);
  });

  async function addFontFile(file) {
    const ext = (file.name.split(".").pop() || "").toLowerCase();
    if (!FONT_FILE_EXT[ext]) { toast(`“${file.name}” isn't a font file. Use .woff2, .woff, .ttf or .otf.`, "err"); return; }
    if (file.size > 15 * 1024 * 1024) { toast("That file is over 15 MB. Try the .woff2 version of the font.", "err"); return; }
    let buf;
    try { buf = await file.arrayBuffer(); } catch (e) { toast("Couldn't read that file. Try choosing it again.", "err"); return; }
    const meta = parseFontFile(buf);
    let name = familyFromFile(file.name);
    if (BY_NAME.has(name.toLowerCase())) name += " (yours)";
    const descriptor = meta.variable || !meta.weight ? "100 900" : String(meta.weight);
    let face;
    try {
      face = new FontFace(name, buf, { weight: descriptor, style: "normal", display: "swap" });
      await face.load();
    } catch (e) { toast(`“${file.name}” couldn't be read as a font. The file may be damaged.`, "err"); return; }
    const old = local.get(name);
    if (old && old.face) document.fonts.delete(old.face);
    document.fonts.add(face);
    local.set(name, { file: file.name, format: meta.format || FONT_FILE_EXT[ext], variable: meta.variable, weight: meta.weight, face, buf, descriptor });
    custom.set(name, { name, cat: "local" });
    const weights = meta.variable ? ALL_WEIGHTS.slice() : [meta.weight ? nearestWeight(ALL_WEIGHTS, meta.weight) : 400];
    const rec = { status: "ok", weights, reason: "" };
    rec.promise = Promise.resolve(rec);
    info.set(name, rec);
    showSideTab("fonts");
    await setFont(state.slot, name);
    toast(`Showing “${name}” for ${state.slot === "heading" ? "headings" : "body text"}. The file stays on this device.`);
  }
  $("#uploadBtn").addEventListener("click", () => $("#fontFile").click());
  $("#fontFile").addEventListener("change", e => { const f = e.target.files && e.target.files[0]; if (f) addFontFile(f); e.target.value = ""; });
  const hasFiles = e => !!e.dataTransfer && [...(e.dataTransfer.types || [])].includes("Files");
  let dragDepth = 0;
  window.addEventListener("dragenter", e => { if (!hasFiles(e)) return; e.preventDefault(); dragDepth++; $("#drop").hidden = false; });
  window.addEventListener("dragover", e => { if (hasFiles(e)) e.preventDefault(); });
  window.addEventListener("dragleave", e => { if (!hasFiles(e)) return; dragDepth = Math.max(0, dragDepth - 1); if (!dragDepth) $("#drop").hidden = true; });
  window.addEventListener("drop", e => {
    if (!hasFiles(e)) return;
    e.preventDefault(); dragDepth = 0; $("#drop").hidden = true;
    const f = e.dataTransfer.files && e.dataTransfer.files[0];
    if (f) addFontFile(f);
  });

  const keys = $("#keys");
  function openKeys() { if (keys.hasAttribute("open")) return; if (typeof keys.showModal === "function") keys.showModal(); else keys.setAttribute("open", ""); $("#keysClose").focus(); }
  function closeKeys() { if (typeof keys.close === "function") keys.close(); else keys.removeAttribute("open"); }
  $("#keysBtn").addEventListener("click", openKeys);
  $("#keysClose").addEventListener("click", () => { closeKeys(); $("#keysBtn").focus(); });
  keys.addEventListener("click", e => { if (e.target === keys) closeKeys(); });

  const TOUR_KEY = "fontroom:tour";
  const TOUR = [
    { target: "#urlBar", title: "Paste your website link", text: "Paste any address and press Preview to see fonts on your own site. No link yet? Try the sample, and highlight any words to restyle them." },
    { target: ".side", title: "Pick your fonts", text: "Choose Headings or Body text, then pick any font. It shows on the preview straight away." },
    { target: "#codeBtn", title: "Take the code with you", text: "Get code gives you this pairing for CSS, Tailwind, Next.js, Flutter or Expo." }
  ];
  const tour = $("#tour"), tourSpot = $("#tourSpot"), tourCard = $("#tourCard");
  let tourStep = 0;
  const tourOpen = () => tour.hasAttribute("open");
  const tourSeen = () => { try { return localStorage.getItem(TOUR_KEY) === "done"; } catch (e) { return false; } };
  function placeTour() {
    if (!tourOpen()) return;
    const r = $(TOUR[tourStep].target).getBoundingClientRect();
    const vw = document.documentElement.clientWidth || window.innerWidth, vh = window.innerHeight;
    const clamp = (v, min, max) => Math.max(min, Math.min(v, max));
    const left = clamp(r.left - 4, 3, vw), top = clamp(r.top - 4, 3, vh);
    const right = clamp(r.right + 4, 0, vw - 3), bottom = clamp(r.bottom + 4, 0, vh - 3);
    Object.assign(tourSpot.style, { left: `${left}px`, top: `${top}px`, width: `${Math.max(0, right - left)}px`, height: `${Math.max(0, bottom - top)}px` });
    const w = tourCard.offsetWidth, h = tourCard.offsetHeight, gap = 12, edge = 12;
    let x = left, y = bottom + gap;
    if (y + h > vh - edge) {
      if (top - gap - h >= edge) y = top - gap - h;
      else { y = top + 12; x = right + gap + w <= vw - edge ? right + gap : left - gap - w; }
    }
    tourCard.style.left = `${clamp(x, edge, vw - w - edge)}px`;
    tourCard.style.top = `${clamp(y, edge, vh - h - edge)}px`;
  }
  function showTourStep(i) {
    tourStep = i;
    const s = TOUR[i], last = i === TOUR.length - 1;
    $("#tourCount").textContent = `Step ${i + 1} of ${TOUR.length}`;
    $("#tourTitle").textContent = s.title;
    $("#tourText").textContent = s.text;
    $("#tourBack").hidden = i === 0;
    $("#tourSkip").hidden = last;
    $("#tourNext").textContent = last ? "Paste my link" : "Next";
    $(s.target).scrollIntoView({ block: "nearest" });
    placeTour();
    $("#tourNext").focus();
  }
  function startTour() {
    setSheet(false);
    if (drawerOpen()) closeDrawer();
    document.documentElement.scrollTop = 0;
    if (!tourOpen()) { if (typeof tour.showModal === "function") tour.showModal(); else tour.setAttribute("open", ""); }
    showTourStep(0);
  }
  function endTour() {
    if (!tourOpen()) return;
    if (typeof tour.close === "function") tour.close(); else tour.removeAttribute("open");
    try { localStorage.setItem(TOUR_KEY, "done"); } catch (e) { /* storage blocked */ }
  }
  $("#tourNext").addEventListener("click", () => {
    if (tourStep < TOUR.length - 1) { showTourStep(tourStep + 1); return; }
    endTour();
    urlInput.focus();
  });
  $("#tourBack").addEventListener("click", () => showTourStep(tourStep - 1));
  $("#tourSkip").addEventListener("click", endTour);
  tour.addEventListener("cancel", e => { e.preventDefault(); endTour(); });
  tour.addEventListener("keydown", e => {
    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); endTour(); }
    else if (e.key === "ArrowRight" && tourStep < TOUR.length - 1) { e.preventDefault(); showTourStep(tourStep + 1); }
    else if (e.key === "ArrowLeft" && tourStep > 0) { e.preventDefault(); showTourStep(tourStep - 1); }
  });
  $("#tourReplay").addEventListener("click", () => { closeKeys(); startTour(); });
  window.addEventListener("resize", placeTour);
  window.addEventListener("scroll", placeTour, true);

  function setView(v) { state.view = v; stage.dataset.view = v; layoutStage(); syncHash(); updateView(); }

  q.addEventListener("input", () => { state.query = q.value; clearPreview(); renderList(); });
  q.addEventListener("keydown", e => {
    if (e.key === "ArrowDown") { e.preventDefault(); if (visible.length) setActive(Math.min(activeIndex + 1, visible.length - 1), true); }
    else if (e.key === "ArrowUp") { e.preventDefault(); if (visible.length) setActive(Math.max(activeIndex - 1, 0), true); }
    else if (e.key === "Enter") {
      e.preventDefault();
      if (activeIndex >= 0) commit(activeIndex);
      else if (visible.length) commit(0);
    }
    else if (e.key === "Escape") {
      if (preview || activeIndex >= 0) { clearPreview(); setActive(-1); }
      else if (q.value) { q.value = ""; state.query = ""; renderList(); }
    }
  });
  list.addEventListener("pointerover", e => {
    const el = e.target.closest(".opt");
    if (el && +el.dataset.i !== activeIndex) setActive(+el.dataset.i, false);
  });
  list.addEventListener("pointerleave", () => { clearPreview(); setActive(-1); });
  list.addEventListener("click", e => { const el = e.target.closest(".opt"); if (el) commit(+el.dataset.i); });

  document.addEventListener("keydown", e => {
    const tag = (e.target.tagName || "").toLowerCase();
    const typing = tag === "input" || tag === "textarea" || e.target.isContentEditable;
    if (e.key === "Escape" && drawerOpen() && !e.defaultPrevented) { closeDrawer(); return; }
    if (e.key === "Escape" && !typeBar.hidden && !e.defaultPrevented && !keys.hasAttribute("open") && !tourOpen() && (!typing || stage.contains(e.target))) {
      e.preventDefault();
      if (stage.contains(e.target)) e.target.blur();
      const s = window.getSelection && window.getSelection();
      if (s) s.removeAllRanges();
      escapeSelect();
      return;
    }
    if (typing || e.metaKey || e.ctrlKey || e.altKey || keys.hasAttribute("open") || tourOpen()) return;
    if (e.key === "Escape" && sheetOpen()) { setSheet(false); return; }
    const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    const actions = {
      "/": () => { showSideTab("fonts"); setSheet(true); q.focus(); q.select(); },
      "?": openKeys,
      x: swapFonts,
      r: shufflePair,
      s: toggleSave,
      "[": () => flipSaved(-1),
      "]": () => flipSaved(1),
      d: () => $("#themeBtn").click(),
      c: () => $("#codeBtn").click(),
      u: () => $("#fontFile").click(),
      t: toggleSelect,
      l: () => { if (!isLive()) setTemplate(LIVE); urlInput.focus(); urlInput.select(); },
      h: () => selectSlot("heading"),
      b: () => selectSlot("body"),
      1: () => setView("both"),
      2: () => setView("site"),
      3: () => setView("app")
    };
    const fn = actions[k];
    if (fn) { e.preventDefault(); fn(); }
  });

  function syncHash() {
    const p = new URLSearchParams();
    if (!local.has(state.heading)) p.set("h", state.heading);
    if (!local.has(state.body)) p.set("b", state.body);
    p.set("site", state.template);
    if (isLive() && state.url) p.set("url", state.url);
    p.set("view", state.view);
    p.set("w", state.weight); p.set("size", state.size); p.set("theme", state.theme);
    if (state.accent) p.set("accent", state.accent.replace("#", ""));
    history.replaceState(null, "", "#" + p.toString());
    syncSlotTabs();
  }
  function readHash() {
    const p = new URLSearchParams(location.hash.slice(1));
    const h = p.get("h"), b = p.get("b");
    if (h) { state.heading = canonical(h); if (!BY_NAME.has(h.toLowerCase())) custom.set(h, { name: h, cat: "custom" }); }
    if (b) { state.body = canonical(b); if (!BY_NAME.has(b.toLowerCase())) custom.set(b, { name: b, cat: "custom" }); }
    if (TEMPLATES[p.get("site")] || p.get("site") === LIVE) state.template = p.get("site");
    const u = normalizeSiteUrl(p.get("url"));
    if (u) state.url = u;
    if (VIEWS.some(v => v.v === p.get("view"))) state.view = p.get("view");
    if (ALL_WEIGHTS.includes(+p.get("w"))) state.weight = +p.get("w");
    if (SIZES[p.get("size")]) state.size = +p.get("size");
    if (p.get("theme") === "dark" || p.get("theme") === "light") state.theme = p.get("theme");
    const a = p.get("accent");
    if (a) { const v = a === "ink" ? "ink" : "#" + a.toLowerCase(); if (v === "ink" || /^#[0-9a-f]{6}$/.test(v)) state.accent = v; }
  }

  readHash();
  $("#fontCount").textContent = `${FONTS.length} fonts`;
  q.placeholder = `Search ${FONTS.length} Google Fonts`;
  stage.dataset.view = state.view;
  renderMocks(); renderTheme(); updateView(); updateCats(); updateSwatches(); sizeDD.update();
  applyFonts(); renderSlots(); renderList(); renderSaved(); syncHash(); layoutStage();
  loadFont(state.heading); loadFont(state.body);
  if (!tourSeen()) setTimeout(() => { if (!keys.hasAttribute("open") && !drawerOpen()) { startTour(); document.fonts && document.fonts.ready && document.fonts.ready.then(placeTour); } }, 400);
})();
