/* Android app (offline copy) only. tools/android/build-www.js adds this file as android.js; it is not part of the website.
   Inside the Android app a page can't download files or use the browser's share menu, so:
   - saving a file (Excel, PDF, backup…) keeps a copy in Documents › LPN Pallet Log, then opens Android's share menu
     (to email it, put it in Drive, or send it to a printer app);
   - sharing (Email PDF, Share missing list…) uses Android's share menu;
   - barcodes are read by Google's ML Kit on the phone (behind the page's own BarcodeDetector path), for Live scan,
     Scan by photo and Share log codes;
   - Print opens Android's print screen; Keep the screen on holds the screen on natively;
   - files opened or shared into the app (manifest PDFs, logs, photos, backups) and the Scan / Manifest check shortcuts
     go to the right place; Back closes what's open, and on the main screen asks before leaving;
   - Settings and the footer show which Android build this is. */
(function () {
  "use strict";
  window.LPN_APK = true;

  /* Storage: the app's own (LpnStore, native/LpnStore.java) instead of the browser's, which Android caps at about 10 MB.
     The first time, everything already saved is copied across; the browser's copy is left as it was. */
  const S = window.LpnStore;
  if (S && typeof S.get === "function") {
    try {
      if (!S.migrated()) {
        const old = window.localStorage;
        for (let i = 0; i < old.length; i++) { const k = old.key(i); if (k !== null) S.set(k, old.getItem(k)); }
        S.markMigrated();
      }
      const keys = () => { try { return JSON.parse(S.keys()); } catch (e) { return []; } };
      const store = {
        getItem: k => { const v = S.get(String(k)); return v === undefined ? null : v; },
        setItem: (k, v) => { if (!S.set(String(k), String(v))) { const e = new Error("The phone is out of space, so this couldn’t be saved."); e.name = "QuotaExceededError"; throw e; } },
        removeItem: k => { S.remove(String(k)); },
        clear: () => { S.clear(); },
        key: i => { const k = keys()[i]; return k === undefined ? null : k; },
        get length() { return keys().length; }
      };
      Object.defineProperty(window, "localStorage", { value: store, configurable: true });
      window.LPN_APK_STORE = true;
    } catch (e) {}
  }
  // The photo reader's files inside the app (filled in by build-www.js), as full addresses.
  const t = /*TESS*/null;
  if (t) window.LPN_TESS = { workerPath: new URL(t.workerPath, location.href).href, corePath: new URL(t.corePath, location.href).href, langPath: new URL(t.langPath, location.href).href, workerBlobURL: false, gzip: t.gzip !== false };

  const P = () => (window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform() && window.Capacitor.Plugins) || null;
  const b64 = blob => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(",")[1] || ""); r.onerror = () => rej(r.error); r.readAsDataURL(blob); });
  const clean = n => String(n || "file").replace(/[\\/:*?"<>|]+/g, "_").slice(0, 120);
  const cancelled = e => /cancel/i.test(String((e && (e.message || e.errorMessage)) || e));
  const say = t => { const m = document.getElementById("msg"); if (m && t) m.textContent = t; };
  async function toCache(blob, name) {
    const r = await P().Filesystem.writeFile({ path: "share/" + clean(name), data: await b64(blob), directory: "CACHE", recursive: true });
    return r.uri;
  }
  async function keep(blob, name) {
    try { await P().Filesystem.writeFile({ path: "LPN Pallet Log/" + clean(name), data: await b64(blob), directory: "DOCUMENTS", recursive: true }); return true; }
    catch (e) { return false; }
  }
  const shareFile = async (blob, name) => {
    try { await P().Share.share({ title: name, files: [await toCache(blob, name)], dialogTitle: "Send or save " + name }); }
    catch (e) { if (!cancelled(e)) throw e; }
  };
  /* The folder chosen in Settings (for example a synced OneDrive or Google Drive folder): every export also goes there. */
  const dirGet = () => { try { const v = JSON.parse(localStorage.getItem("lpnapkdir") || "null"); return v && v.uri ? v : null; } catch (e) { return null; } };
  async function toFolder(blob, name) {
    const d = dirGet(); if (!d || !N() || typeof N().saveToFolder !== "function") return "";
    const ext = (String(name).match(/\.([a-z0-9]+)$/i) || [])[1] || "";
    try { const r = await N().saveToFolder({ uri: d.uri, name: clean(name), data: await b64(blob), mime: blob.type || MIME[ext.toLowerCase()] || "application/octet-stream" }); return r && r.saved ? " and in " + (r.folder || d.name) : ""; }
    catch (e) { toast("Couldn’t save " + name + " in " + d.name + ": " + ((e && (e.message || e.errorMessage)) || e)); return ""; }
  }
  window.LPN_APK_SAVE = async function (blob, name) {
    const kept = await keep(blob, name), also = await toFolder(blob, name);
    say(kept ? "Saved " + name + " in Documents › LPN Pallet Log" + also + "." : also ? "Saved " + name + also.replace(/^ and/, "") + "." : "");
    if (kept) { savedBar(blob, name, also); return; }
    // Couldn't keep a copy (older Android): straight to the share menu, to save or send it.
    try { await shareFile(blob, name); } catch (e) { say("Couldn’t save " + name + ": " + ((e && e.message) || e)); }
  };
  /* Save to…: Android's own save screen, to put a copy in any folder or in Drive. */
  const MIME = { xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", xls: "application/vnd.ms-excel", pdf: "application/pdf", csv: "text/csv", json: "application/json" };
  async function saveTo(data, name, mime) {
    const ext = (String(name).match(/\.([a-z0-9]+)$/i) || [])[1] || "";
    const r = await P().LpnNative.saveAs({ data, name: clean(name), mime: mime || MIME[ext.toLowerCase()] || "application/octet-stream" });
    if (r && r.saved) say("Saved a copy of " + name + " where you chose.");
  }
  /* After saving: a bar at the bottom with Open and Share, so the file needn't be looked for. */
  let barT = 0;
  function savedBar(blob, name, also) {
    let b = document.getElementById("apkSaved"); if (b) b.remove();
    b = document.createElement("div"); b.id = "apkSaved"; b.className = "apksaved"; b.setAttribute("role", "status");
    const t = document.createElement("p"); t.textContent = "Saved " + name + " in Documents › LPN Pallet Log" + (also || "") + "."; b.appendChild(t);
    const row = document.createElement("div"); row.className = "row"; b.appendChild(row);
    const done = () => { clearTimeout(barT); b.remove(); };
    const btn = (label, fn, cls) => { const x = document.createElement("button"); x.type = "button"; x.textContent = label; if (cls) x.className = cls; x.onclick = fn; row.appendChild(x); return x; };
    btn("Open", async () => { done(); try { await P().LpnNative.openFile({ name: clean(name) }); } catch (e) { say((e && e.message) || "No app on this phone can open that file."); } }, "p");
    btn("Share", async () => { done(); try { await shareFile(blob, name); } catch (e) { say("Couldn’t share " + name + ": " + ((e && e.message) || e)); } });
    btn("Save to…", async () => { done(); try { await saveTo(await b64(blob), name, blob.type); } catch (e) { say("Couldn’t save " + name + " there: " + ((e && e.message) || e)); } });
    btn("✕", done).setAttribute("aria-label", "Close");
    b.style.bottom = (12 + dockH()) + "px";
    document.body.appendChild(b);
    // Stays while it's being used; otherwise goes after 12 seconds.
    const later = () => { clearTimeout(barT); barT = setTimeout(() => { if (!b.contains(document.activeElement)) done(); else later(); }, 12000); };
    later();
  }

  // Downloads: the app saves files by clicking a hidden link with a download name.
  const click = HTMLAnchorElement.prototype.click;
  HTMLAnchorElement.prototype.click = function () {
    if (P() && this.download && /^(blob|data):/.test(this.href)) {
      const name = this.download, href = this.href;
      fetch(href).then(r => r.blob()).then(b => window.LPN_APK_SAVE(b, name)).catch(e => say("Couldn’t save " + name + ": " + ((e && e.message) || e)));
      return;
    }
    return click.call(this);
  };

  // Sharing uses Android's share menu.
  if (P()) {
    navigator.canShare = () => true;
    navigator.share = async function (d) {
      d = d || {};
      const files = [];
      for (const f of d.files || []) files.push(await toCache(f, f.name));
      // Email PDF: ask who it's for (the last addresses are offered), then open the email app with To filled in.
      if (typeof emailMode !== "undefined" && emailMode && files.length === 1 && N() && typeof N().emailFile === "function") {
        const to = await mailTo((d.files[0] || {}).name || d.title || "the file");
        if (to === null) { const x = new Error("Share cancelled"); x.name = "AbortError"; throw x; }
        if (to !== "share") { await N().emailFile({ uri: files[0], to, subject: d.title || "", text: d.text || "", mime: (d.files[0] || {}).type || "application/pdf" }); return; }
      }
      try { await P().Share.share({ title: d.title, text: d.text, url: d.url, files: files.length ? files : undefined, dialogTitle: d.title || "Share" }); }
      catch (e) { if (cancelled(e)) { const x = new Error("Share cancelled"); x.name = "AbortError"; throw x; } throw e; }
    };
  }
  /* Email PDF's "Send to": the last three addresses are kept on this phone (lpnapkmailto) and offered as buttons.
     Resolves the address ("" to leave To empty), "share" for the share menu instead, or null when closed. */
  const mailList = () => { try { const a = JSON.parse(localStorage.getItem("lpnapkmailto") || "[]"); return Array.isArray(a) ? a.filter(x => typeof x === "string" && okMail(x)).slice(0, 3) : []; } catch (e) { return []; } };
  const okMail = v => /^[^\s@<>,;"]+@[^\s@<>,;"]+\.[^\s@<>,;"]+$/.test(v) && v.length <= 120;
  function mailTo(name) {
    return new Promise(res => {
      document.querySelectorAll(".apkask").forEach(a => a.remove());
      const list = mailList(), d = document.createElement("div"); d.className = "apkask"; d.setAttribute("role", "dialog"); d.setAttribute("aria-modal", "true"); d.setAttribute("aria-label", "Email " + name);
      d.innerHTML = '<div class="apksheet card"><p class="apkasktitle"></p><label for="apkMailTo" class="apkmaill">Send to</label><input type="email" id="apkMailTo" autocomplete="email" inputmode="email" placeholder="name@example.com"><div class="row apkmailr" id="apkMailR"></div><p class="note" id="apkMailMsg" role="status"></p><div class="row apkmailb"><button type="button" class="p" id="apkMailGo">Open email</button><button type="button" id="apkMailShare">Other apps</button><button type="button" id="apkMailNo">Cancel</button></div></div>';
      d.querySelector(".apkasktitle").textContent = "Email " + name;
      const inp = d.querySelector("#apkMailTo"); inp.value = list[0] || "";
      list.forEach(a => { const b = document.createElement("button"); b.type = "button"; b.className = "apkmailc"; b.textContent = a; b.onclick = () => { inp.value = a; inp.focus(); }; d.querySelector("#apkMailR").appendChild(b); });
      let settled = false; const done = v => { if (settled) return; settled = true; d.remove(); res(v); };
      // Closed some other way (Back, another question): counts as Cancel, so Email PDF doesn't wait for ever.
      const mo = new MutationObserver(() => { if (!d.isConnected) { mo.disconnect(); if (!settled) { settled = true; res(null); } } }); mo.observe(document.body, { childList: true });
      d.addEventListener("click", e => { if (e.target === d) done(null); });
      d.querySelector("#apkMailNo").onclick = () => done(null);
      d.querySelector("#apkMailShare").onclick = () => done("share");
      d.querySelector("#apkMailGo").onclick = () => {
        const v = inp.value.trim();
        if (v && !okMail(v)) { d.querySelector("#apkMailMsg").textContent = "That doesn’t look like an email address. Check it, or leave it empty."; inp.focus(); return; }
        if (v) { try { localStorage.setItem("lpnapkmailto", JSON.stringify([v].concat(list.filter(x => x.toLowerCase() !== v.toLowerCase())).slice(0, 3))); } catch (e) {} }
        done(v);
      };
      inp.addEventListener("keydown", e => { if (e.key === "Enter") { e.preventDefault(); d.querySelector("#apkMailGo").click(); } });
      document.body.appendChild(d); (list[0] ? d.querySelector("#apkMailGo") : inp).focus();
    });
  }
  window.LPN_APK_MAILTO = mailTo;

  /* ---- Android-only native helpers (tools/android/native) ---- */
  const N = () => (P() && P().LpnNative) || null;
  const A = () => (P() && P().App) || null;
  const $ = id => document.getElementById(id);
  // Styles for the two small things this file adds: a short message at the bottom, and a question (Open a PDF as…).
  const css = document.createElement("style");
  css.textContent = ".apktoast{position:fixed;left:50%;bottom:calc(96px + env(safe-area-inset-bottom));transform:translateX(-50%);max-width:calc(100vw - 32px);padding:10px 16px;border-radius:12px;background:#1f2a41;color:#fff;font-size:.95rem;z-index:1000;box-shadow:0 4px 16px rgba(0,0,0,.35)}"
    + ".apkask{position:fixed;top:0;right:0;bottom:0;left:0;z-index:1000;background:rgba(0,0,0,.45);display:flex;align-items:flex-end}"
    + ".apksheet{width:100%;margin:0;background:var(--paper,#13264a);color:var(--ink,#eaf0fa);border-top:2px solid var(--ac,#ff8a2a);border-radius:18px 18px 0 0;padding:28px 16px 18px;position:relative;box-shadow:0 -6px 24px rgba(0,0,0,.35);animation:apkup .2s ease-out}"
    + ".apksheet::before{content:'';position:absolute;top:10px;left:50%;width:36px;height:4px;margin-left:-18px;border-radius:2px;background:var(--mu,#9db0d0);opacity:.6}"
    + "@keyframes apkup{from{transform:translateY(40px);opacity:.4}}@media (prefers-reduced-motion:reduce){.apksheet{animation:none}}.apkask .apkasktitle{margin:0 0 10px;font-weight:700}"
    + ".apksaved{position:fixed;left:12px;right:12px;bottom:calc(12px + env(safe-area-inset-bottom));z-index:1000;padding:12px 14px;border-radius:12px;background:#1f2a41;color:#fff;box-shadow:0 6px 24px rgba(0,0,0,.4)}.apksaved p{margin:0 0 8px;overflow-wrap:anywhere}"
    + "#apkDcExp{border:0;margin:12px 0 0;padding:0;min-width:0}#apkDcExp legend{padding:0;font-weight:700;margin-bottom:6px}#apkDcExp .apkopt{font-weight:400;opacity:.8}"
    + ".apkdcgrid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px 12px}.apkdcgrid label{display:flex;flex-direction:column;gap:4px;font-size:.9rem;min-width:0}.apkdcgrid input{width:100%;min-height:44px;box-sizing:border-box}#apkDcExp .note{margin:6px 0 0}"
    + "#flash.apktap{pointer-events:auto;cursor:pointer}"
    + "html.rd #body button.d{display:inline-flex;align-items:center;justify-content:center}html.rd #body td:last-child{padding-left:10px}"
    + ".apkdctag{display:inline-block;margin-left:8px;padding:1px 7px;border:1px solid var(--line,#35507f);border-radius:999px;font:600 .72rem/1.4 system-ui,sans-serif;color:var(--mu,#9db0d0);vertical-align:middle;white-space:nowrap}"
    + ".apkmaill{display:block;font-weight:700;margin:4px 0}#apkMailTo{width:100%;min-height:46px;box-sizing:border-box}.apkmailr{flex-wrap:wrap;gap:6px;margin:8px 0 0}.apkmailr:empty{display:none}.apkmailc{min-height:40px;max-width:100%;overflow:hidden;text-overflow:ellipsis}.apkmailb{margin-top:10px;flex-wrap:wrap}#apkMailMsg:empty{display:none}"
    + ".apkoldbar{border:1px solid var(--rule,#223a63);border-radius:12px;padding:10px 12px;margin:8px 0}.apkoldbar p{margin:0 0 8px}"
    + ".apkfiles{list-style:none;padding:0;margin:8px 0}.apkfiles li{padding:10px 0;border-bottom:1px solid var(--rule,#223a63)}.apkfname{margin:0;font-weight:700;overflow-wrap:anywhere}.apkfiles .note{margin:2px 0 8px}";
  document.head.appendChild(css);
  /* Android-style controls (the app's own colours): a ripple where a button is pressed, and switches for the on/off
     settings. They still work as checkboxes for TalkBack and the keyboard. */
  const mat = document.createElement("style");
  mat.textContent = "button{-webkit-tap-highlight-color:transparent}.apkripwrap{position:absolute;top:0;right:0;bottom:0;left:0;overflow:hidden;border-radius:inherit;pointer-events:none}"
    + ".apkripple{position:absolute;border-radius:50%;pointer-events:none;background:currentColor;opacity:.22;transform:scale(0);animation:apkrip .45s ease-out forwards}"
    + "@keyframes apkrip{to{transform:scale(1);opacity:0}}@media (prefers-reduced-motion:reduce){.apkripple{display:none}}"
    + "#panelBody label.chk{align-items:center}"
    + "#panelBody label.chk>input[type=checkbox]{appearance:none;-webkit-appearance:none;flex:0 0 auto;width:44px;height:26px;margin:0 12px 0 0;border-radius:13px;background:var(--rule,#223a63);border:2px solid var(--mu,#9db0d0);position:relative;cursor:pointer;transition:background .15s,border-color .15s}"
    + "#panelBody label.chk>input[type=checkbox]::after{content:'';position:absolute;top:3px;left:3px;width:16px;height:16px;border-radius:50%;background:var(--mu,#9db0d0);transition:transform .15s,background .15s}"
    + "#panelBody label.chk>input[type=checkbox]:checked{background:var(--ac,#ff8a2a);border-color:var(--ac,#ff8a2a)}"
    + "#panelBody label.chk>input[type=checkbox]:checked::after{transform:translateX(18px);background:#fff}"
    + "#panelBody label.chk>input[type=checkbox]:focus-visible{outline:2px solid var(--ink,#eaf0fa);outline-offset:2px}";
  document.head.appendChild(mat);
  document.addEventListener("pointerdown", e => {
    const b = e.target && e.target.closest && e.target.closest("button"); if (!b || b.disabled) return;
    // A light tap on the main buttons, like Android's keyboard (with Vibrate on in Settings).
    if (N() && typeof cfg !== "undefined" && cfg.vibrate && b.matches("#add,#tyb button,#scanBtn,#scan,#photo,#upload,#undoLast,#noLpn,.apkgo,#apkCarryBtn,#apkBack,#rdLive,#rdWays")) N().tap().catch(() => {});
    const r = b.getBoundingClientRect(), d = Math.max(r.width, r.height) * 2, s = document.createElement("span");
    if (getComputedStyle(b).position === "static") b.style.position = "relative"; // the ripple sits inside the button; its tap area isn't clipped
    const w = document.createElement("span"); w.className = "apkripwrap"; w.setAttribute("aria-hidden", "true");
    s.className = "apkripple"; s.style.width = s.style.height = d + "px"; s.style.left = (e.clientX - r.left - d / 2) + "px"; s.style.top = (e.clientY - r.top - d / 2) + "px";
    w.appendChild(s); b.appendChild(w); setTimeout(() => w.remove(), 500);
  }, { passive: true });
  // On a phone the entry bar (Add, Scan) is fixed at the bottom: messages and the Saved bar sit just above it.
  function dockH() {
    const en = document.querySelector(".card.entry");
    if (!en || en.hidden || document.body.classList.contains("cmpfocus") || getComputedStyle(en).position !== "fixed") return 0;
    return Math.round(en.getBoundingClientRect().height);
  }
  window.LPN_APK_DOCKH = dockH;
  let toastT = 0;
  function toast(t) {
    let e = $("apkToast");
    if (!e) { e = document.createElement("div"); e.id = "apkToast"; e.className = "apktoast"; e.setAttribute("role", "status"); e.setAttribute("aria-live", "polite"); document.body.appendChild(e); }
    e.style.bottom = (16 + dockH()) + "px";
    e.textContent = t; e.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => { e.hidden = true; }, 3000);
  }
  window.LPN_APK_TOAST = toast;

  // Which of several barcodes on one label to use: a Share log code, then an LPN, then anything LPN-shaped.
  const rankCode = v => /^LPNM\d+ /.test(v) ? 0 : typeof lpnDigitsOk === "function" && lpnDigitsOk(tidyLpn(v)) ? 1 : /^[A-Z]{1,3}\d+$/i.test(String(v).replace(/[\s-]+/g, "")) ? 2 : 3;
  // Barcodes: ML Kit, given a still of the camera picture or the photo.
  function still(src) {
    const w = src.videoWidth || src.naturalWidth || src.width, h = src.videoHeight || src.naturalHeight || src.height;
    if (!w || !h) return null;
    const max = typeof HTMLVideoElement !== "undefined" && src instanceof HTMLVideoElement ? 1280 : 2000, k = Math.min(1, max / Math.max(w, h));
    const c = document.createElement("canvas"); c.width = Math.round(w * k); c.height = Math.round(h * k);
    c.getContext("2d").drawImage(src, 0, 0, c.width, c.height);
    return c;
  }
  if (N()) {
    window.BarcodeDetector = class {
      constructor() {}
      static async getSupportedFormats() { return ["aztec", "code_128", "code_39", "code_93", "codabar", "data_matrix", "ean_13", "ean_8", "itf", "pdf417", "qr_code", "upc_a", "upc_e"]; }
      async detect(src) {
        const c = still(src); if (!c) return [];
        const r = await N().decodeBarcodes({ data: c.toDataURL("image/jpeg", 0.85).split(",")[1] });
        // A label can have several barcodes (an LPN and a shipping code): the LPN comes first, so it's the one used.
        return ((r && r.barcodes) || []).map((b, i) => ({ rawValue: b.rawValue, format: String(b.format), i })).sort((a, b) => rankCode(a.rawValue) - rankCode(b.rawValue) || a.i - b.i).map(({ rawValue, format }) => ({ rawValue, format }));
      }
    };
    window.LPN_APK_MLKIT = true;
  }

  // Buzzes: Android's own vibrator at full strength (the browser's is faint or missing on many phones). Added is one
  // short buzz, a warning a double one (core.js sfx), and copying an LPN a tick.
  if (N()) {
    const vib = p => { const a = (Array.isArray(p) ? p : [p]).map(Number).filter(n => n >= 0); if (a.length && a.some(n => n > 0)) N().vibrate({ pattern: a }).catch(() => {}); return true; };
    try { Object.defineProperty(navigator, "vibrate", { value: vib, configurable: true }); } catch (e) {}
  }

  // Keep the screen on: the page asks for a "wake lock"; the app holds the screen on itself.
  if (N()) {
    let held = null;
    const wl = { request: async () => {
      await N().keepAwake({ on: true });
      const fns = new Set(), s = { type: "screen", released: false, onrelease: null,
        addEventListener: (t, f) => { if (t === "release") fns.add(f); }, removeEventListener: (t, f) => fns.delete(f),
        release: async () => { if (s.released) return; s.released = true; if (held === s) { held = null; await N().keepAwake({ on: false }); } fns.forEach(f => { try { f({ type: "release" }); } catch (e) {} }); } };
      held = s; return s; } };
    try { Object.defineProperty(navigator, "wakeLock", { value: wl, configurable: true }); } catch (e) {}
  }

  // Print: Android's print screen (compare.js printBuf calls this first; it saves and shares if this fails).
  window.LPN_APK_PRINT = async (buf, name) => {
    if (!N()) return false;
    try { await N().printPdf({ data: await b64(new Blob([buf], { type: "application/pdf" })), name: String(name || "LPN Pallet Log").replace(/\.pdf$/i, "") }); return true; }
    catch (e) { return false; }
  };

  // Files opened or shared into the app, and the home-screen shortcuts.
  const has = k => typeof feat !== "function" || feat(k);
  function openManifest() {
    if (!has("manifestCheck")) { toast("The Manifest check is switched off in this app."); return false; }
    if (typeof closeHelp === "function") closeHelp();
    if (mode) { setMode("cmp"); return true; }
    const body = $("cmpBody"); if (body && body.hidden) $("cmpToggle").click();
    const card = $("cmpCard"); if (card) card.scrollIntoView({ block: "start" });
    return true;
  }
  function give(id, file) {
    const inp = $(id); if (!inp) return;
    const dt = new DataTransfer(); dt.items.add(file); inp.files = dt.files;
    inp.dispatchEvent(new Event("change", { bubbles: true }));
  }
  function ask(title, choices, noCancel) {
    const old = document.querySelector(".apkask"); if (old) old.remove();
    // An Android-style bottom sheet over a dimmed page: tapping the dimmed part closes it (unless it must be answered).
    const d = document.createElement("div"); d.className = "apkask"; d.setAttribute("role", "dialog"); d.setAttribute("aria-modal", "true"); d.setAttribute("aria-label", title);
    const sheet = document.createElement("div"); sheet.className = "apksheet card"; d.appendChild(sheet);
    d.addEventListener("click", e => { if (e.target === d && !d.dataset.keep) d.remove(); });
    const h = document.createElement("p"); h.className = "apkasktitle"; h.textContent = title; sheet.appendChild(h);
    const row = document.createElement("div"); row.className = "row"; sheet.appendChild(row);
    if (noCancel) d.dataset.keep = "1"; // Back doesn't close it: it must be answered
    choices.concat(noCancel ? [] : [["Cancel", null]]).forEach(([label, fn], i) => {
      const b = document.createElement("button"); b.type = "button"; b.textContent = label; if (i === 0) b.className = "p";
      b.onclick = () => { d.remove(); if (fn) fn(); }; row.appendChild(b);
    });
    document.body.appendChild(d); row.querySelector("button").focus();
  }
  /* Back to the log: on a phone the entry bar slides away while the open Manifest check fills the screen, so bring
     the log into view and the bar back before using it. */
  /* Focus a box without the on-screen keyboard (a handheld scanner still types into it); a tap on it brings the keyboard. */
  function quietFocus(el) {
    const had = el.getAttribute("inputmode");
    el.setAttribute("inputmode", "none"); el.focus();
    const back = () => { if (had === null) el.removeAttribute("inputmode"); else el.setAttribute("inputmode", had); el.removeEventListener("pointerdown", back); el.removeEventListener("blur", back); };
    el.addEventListener("pointerdown", back); el.addEventListener("blur", back);
  }
  function toLog() {
    if (mode) setMode("log");
    const lc = $("logCard"); if (lc && !lc.hidden) lc.scrollIntoView({ block: "start" });
    document.body.classList.remove("cmpfocus"); const en = document.querySelector(".card.entry"); if (en) en.inert = false;
  }
  function opened(r) {
    if (!r) return;
    if (r.error) { toast(r.error); return; }
    if (r.action === "scan") {
      if (typeof closeHelp === "function") closeHelp();
      if (has("palletLog")) toLog();
      const id = has("liveScan") ? "scan" : has("scanByPhoto") ? "photo" : "";
      if (!id) { const l = $("lpn"); if (l) l.focus(); return; }
      const row = $("btnrow"), sb = $("scanBtn");
      if (row && sb && !sb.hidden && !row.classList.contains("open")) sb.click();
      $(id).click(); return;
    }
    if (r.action === "manifest") { openManifest(); return; }
    if (r.action === "show") { // the screenshot check on GitHub (tools/android/shots.sh)
      if (r.what === "settings") { if (typeof closeHelp === "function") closeHelp(); openHelp("settings", "Settings"); }
      else if (r.what === "carry") carryOn();
      else if (r.what === "ocrtest") ocrTest();
      else if (r.what === "export") { if (has("palletLog")) toLog(); if (window.LPN_APK_EXPORTSHEET) window.LPN_APK_EXPORTSHEET(); else { const b = $("expBtn"); if (b) b.click(); } } // the screenshots and the bug hunt
      else if (r.what === "delivery") { if (has("palletLog")) toLog(); if (window.LPN_APK_DELSHEET) window.LPN_APK_DELSHEET(); }
      else if (r.what === "liveread") { const b = $("apkLiveRead"); if (b) b.click(); }
      else if (r.what === "big-on" || r.what === "big-off") { try { localStorage.setItem("lpnapkbig", r.what === "big-on" ? "on" : "off"); } catch (e) {} applyBig(); }
      // Settings › Colours › Follow phone, switched on or off (for the bug hunt's light and dark check).
      else if ((r.what === "follow-on" || r.what === "follow-off") && typeof applyTheme === "function") {
        try { theme = r.what === "follow-on" ? Object.assign({}, theme, { follow: true }) : { bg: THEME_DEFAULT.bg, ac: THEME_DEFAULT.ac }; saveTheme(); applyTheme(); } catch (e) {}
        console.warn("LPNQA theme follow=" + (r.what === "follow-on") + " phone dark=" + !!(window.matchMedia && matchMedia("(prefers-color-scheme: dark)").matches) + " bg=" + getComputedStyle(document.documentElement).getPropertyValue("--bg").trim());
      }
      return;
    }
    if (r.action === "continue") { if (typeof closeHelp === "function") closeHelp(); const l = $("lpn"); if (l && has("palletLog")) { toLog(); quietFocus(l); } return; }
    if (typeof r.text === "string") { sharedText(r.text); return; }
    if (!r.file) return;
    const bin = atob(r.file.data), u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
    const name = r.file.name || "file", mime = r.file.mime || "", file = new File([u], name, { type: mime });
    const ext = (name.match(/\.([a-z0-9]+)$/i) || [])[1] || "";
    if (/json/i.test(mime) || /^json$/i.test(ext)) {
      if (typeof closeHelp === "function") closeHelp();
      openHelp("settings", "Settings"); give("bkFile", file); return;
    }
    if (/^image\//.test(mime) || /^(jpe?g|png|webp|heic)$/i.test(ext)) {
      if (!has("manifestPhotos")) { toast("Reading photos is switched off in this app."); return; }
      if (openManifest()) give("cmpPhotoFile", file); return;
    }
    if (/pdf/i.test(mime) || /^pdf$/i.test(ext)) {
      if (!has("manifestCheck")) { toast("The Manifest check is switched off in this app."); return; }
      ask("Open " + name + " in the Manifest check as:", [["The manifest", () => { if (openManifest()) give("cmpPdfFile", file); }], ["The log", () => { if (openManifest()) give("cmpLogFile", file); }]]);
      return;
    }
    if (/sheet|excel|csv/i.test(mime) || /^(xlsx|xls|csv)$/i.test(ext)) {
      if (openManifest()) { give("cmpLogFile", file); toast("Opened " + name + " as the log in the Manifest check."); } return;
    }
    toast("This app can’t open " + name + ".");
  }
  window.LPN_APK_OPENED = opened;

  /* Back, with Android's predictive back gesture: while you swipe, an open panel or question eases back with your
     finger; letting go closes it (cancelling puts it back). On the main screen the first Back asks, and the next one
     within 2 seconds closes the app with Android's own animation. */
  const openPanel = () => ["panel", "fbBox", "instBox"].map($).find(e => e && !e.hidden) || null;
  const backTarget = () => { const a = document.querySelector(".apkask"); return (a && !a.dataset.keep && a) || openPanel(); };
  function backMove(p) { const t = backTarget(); if (!t) return; t.style.transition = "none"; t.style.transform = "translateX(" + Math.round(p * 48) + "px) scale(" + (1 - p * 0.06).toFixed(3) + ")"; t.style.opacity = String(1 - p * 0.25); }
  function backReset() { [document.querySelector(".apkask"), openPanel()].forEach(t => { if (t) { t.style.transition = "transform .15s, opacity .15s"; t.style.transform = ""; t.style.opacity = ""; } }); }
  function back() {
    backReset();
    if (window.LPN_APK_INTRODONE && window.LPN_APK_INTRODONE()) return;
    if (window.LPN_APK_MORE && window.LPN_APK_MORE()) return;
    const a = document.querySelector(".apkask"); if (a) { if (!a.dataset.keep) a.remove(); return; }
    const sv = $("apkSaved"); if (sv) { sv.remove(); return; }
    if (openPanel()) { history.back(); return; }
    const m = $("expMenu"); if (m && !m.hidden) { m.hidden = true; const b = $("expBtn"); if (b) b.setAttribute("aria-expanded", "false"); return; }
    const sb = $("scanbox"); if (sb && !sb.hidden && typeof stopScan === "function") { stopScan(); return; }
    if (mode && mode !== "menu") { setMode("menu"); return; }
    toast("Press Back again to close the app.");
    N().allowExit({ ms: 2000 }).catch(() => {});
  }
  if (N()) {
    try { N().addListener("back", back); N().addListener("backProgress", e => backMove(Math.max(0, Math.min(1, Number(e && e.progress) || 0)))); N().addListener("backCancelled", backReset); } catch (e) {}
  }
  /* Text shared into the app: the LPNs in it, as manifest numbers or as pallets for the log (with the usual checks). */
  function sharedText(text) {
    // LPN-shaped numbers only; not PO or SO (order) numbers, and only the Manifest check's prefixes when some are set.
    const found = [], pf = typeof getPfx === "function" ? getPfx() : [];
    for (const m of String(text).matchAll(/\b[A-Za-z]{1,3}[ -]?\d{6,12}\b/g)) {
      const v = tidyLpn(m[0]), p = (v.match(/^[A-Z]+/) || [""])[0];
      if (!lpnDigitsOk(v) || /^(PO|SO)$/.test(p) || (pf.length && !pf.includes(p)) || found.includes(v)) continue;
      found.push(v);
    }
    if (!found.length) { toast("No LPNs found in the shared text."); return; }
    const n = found.length + (found.length === 1 ? " LPN" : " LPNs"), choices = [];
    if (has("manifestCheck")) choices.push(["Manifest numbers", () => {
      if (!openManifest()) return;
      const box = $("cmpNums"), have = box.value.split(/\r?\n/).map(x => x.trim()).filter(Boolean), add = found.filter(v => !have.includes(v));
      box.value = have.concat(add).join("\n"); box.dispatchEvent(new Event("input", { bubbles: true }));
      toast(add.length ? "Added " + add.length + " to the manifest numbers." : "Those are already in the manifest numbers.");
    }]);
    if (has("palletLog")) choices.push(["Pallets in the log", () => {
      if (typeof closeHelp === "function") closeHelp();
      addPasted(found.join("\n")); const l = $("lpn"); if (l) l.scrollIntoView({ block: "center" });
    }]);
    if (!choices.length) { toast("This app can’t use shared LPNs."); return; }
    ask("Found " + n + " in the shared text. Use " + (found.length === 1 ? "it" : "them") + " as:", choices);
  }
  if (N()) {
    const take = async () => { try { opened(await N().takePending()); } catch (e) {} };
    try { N().addListener("opened", take); } catch (e) {}
    window.addEventListener("load", () => setTimeout(take, 300));
  }

  // Back: closes what's open (panels go back through the page's own history); on the main screen it asks first.
  if (A()) {
    // Which Android build this is (footer), and what's new after an Android update.
    A().getInfo().then(i => {
      const v = /^Android APK build \d+$/.test(i.version || "") ? i.version : "Android app: " + i.version; window.LPN_APK_VER = v;
      const f = $("verText"); if (f && !$("apkFoot")) { const s = document.createElement("span"); s.id = "apkFoot"; s.textContent = " " + v + " ·"; f.after(s); } // (the website's line already ends with a dot)
      whatsNew(String(i.build || ""));
    }).catch(() => {});
  }
  // Settings › Android app: which build this is, the volume button, and the exported files.
  if (P()) {
    const add = () => {
      if (!$("panelTitle") || $("panelTitle").textContent !== "Settings" || $("apkSet")) return;
      const box = document.createElement("div"); box.id = "apkSet";
      box.innerHTML = '<h3>Android app</h3><p class="note" id="apkVer"></p>'
        + '<h4 class="apksub">Scanning</h4>'
        + (has("liveScan") ? '<label class="chk"><input type="checkbox" id="apkVol"><span><b class="apkt">Volume-down starts Live scan</b><small class="apkd">Press it again to stop. Volume-up still changes the volume.</small></span></label>'
          + '<label class="chk"><input type="checkbox" id="apkCam"><span><b class="apkt">Phone’s own camera scanner</b><small class="apkd">Faster, with tap-to-focus and automatic zoom. Off uses the scanner inside the app.</small></span></label>' : "")
        + (has("palletLog") ? '<label class="chk"><input type="checkbox" id="apkSpeak"><span><b class="apkt">Say the count out loud</b><small class="apkd">After each pallet, “already logged” or “check” for a warning, and the totals by type when you export.</small></span></label>' : "")
        + (has("palletLog") ? '<label class="chk"><input type="checkbox" id="apkDcWarn"><span><b class="apkt">Warn about unknown DCs</b><small class="apkd">When an LPN doesn’t start with a Vault, Runcorn, Qube or Rugby prefix, so a misread or wrong label is caught at the dock.</small></span></label>' : "")
        + (has("palletLog") ? '<label class="chk"><input type="checkbox" id="apkFpp"><span><b class="apkt">FPP prefixes set FPP</b><small class="apkd">LPNs starting V, R, Q or IM are logged as FPP, whatever type is chosen.</small></span></label>' : "")
        + (has("liveScan") && has("torch") ? '<label class="chk"><input type="checkbox" id="apkAutoTorch"><span><b class="apkt">Torch on in the dark</b><small class="apkd">The camera scanner turns the torch on when it’s too dark to read a label.</small></span></label>' : "")
        + (has("palletLog") ? '<label class="chk"><input type="checkbox" id="apkTen"><span><b class="apkt">Longer buzz every 10 pallets</b><small class="apkd">To keep count without looking.</small></span></label>' : "")
        + (has("liveScan") ? '<label class="chk"><input type="checkbox" id="apkNight"><span><b class="apkt">Night mode in the scanner</b><small class="apkd">Darker around the aiming frame and a dimmer screen, so the glare doesn’t reflect off shrink-wrap in a dark trailer.</small></span></label>' : "")
        + '<label class="chk"><input type="checkbox" id="apkQuiet"><span><b class="apkt">Quiet on silent</b><small class="apkd">On silent, vibrate or Do Not Disturb: no scan sounds or spoken count (it still buzzes).</small></span></label>'
        + '<label class="chk"><input type="checkbox" id="apkHand"><span><b class="apkt">Warehouse handheld scanner</b><small class="apkd">Zebra or Honeywell scans come straight into the app, so they can’t land in the wrong box. Turn off if your scanner types like a keyboard.</small></span></label>'
        + '<h4 class="apksub">Display</h4>'
        + (has("palletLog") ? '<label class="chk"><input type="checkbox" id="apkBig"><span><b class="apkt">Bigger buttons, for gloves</b><small class="apkd">Add, Scan, the pallet types, Undo, and the camera scanner’s buttons.</small></span></label>' : "")
        + '<div class="row"><button type="button" id="apkColours" hidden>Use the phone’s colours</button></div>'
        + (has("palletLog") ? '<h4 class="apksub">Notifications</h4><label class="chk"><input type="checkbox" id="apkGlasses"><span><b class="apkt">Delivery progress notification</b><small class="apkd">Keeps a notification with the pallet count, the types and the last LPN up to date while you scan. It makes no sound.</small></span></label>'
          + '<label class="chk"><input type="checkbox" id="apkGlassCounts"><span><b class="apkt">Send counts to glasses</b><small class="apkd">Sends the pallet total and the count for each type to the smart-glasses companion app after each change and when a delivery is finished. No LPNs or other details are sent.</small></span></label>' : "")
        + '<h4 class="apksub">Exports</h4><p class="note" id="apkDirNote"></p><div class="row"><button type="button" id="apkDirPick">Choose a folder for exports</button><button type="button" id="apkDirOff" hidden>Stop saving there</button></div>'
        + '<div class="row"><button type="button" id="apkFilesSet">Exported files</button></div>';
      $("panelBody").prepend(box);
      $("apkVer").textContent = (window.LPN_APK_VER || "Android app") + (window.LPN_APK_STORE ? " · Data on this phone: " + mb(S.size()) : "");
      if ($("apkVol")) { $("apkVol").checked = volOn(); $("apkVol").onchange = () => { try { localStorage.setItem("lpnapkvol", $("apkVol").checked ? "on" : "off"); } catch (e) {} syncVol(); }; }
      $("apkFilesSet").onclick = () => showFiles();
      const sw = (id, key, def) => { const c = $(id); if (!c) return; c.checked = pref(key, def); c.onchange = () => { try { localStorage.setItem(key, c.checked ? "on" : "off"); } catch (e) {} }; };
      sw("apkQuiet", "lpnapkquiet", true); sw("apkDcWarn", "lpnapkdcwarn", true); sw("apkFpp", "lpnapkfpp", true); sw("apkAutoTorch", "lpnapkautotorch", true);
      sw("apkCam", "lpnapkcamscan", true); sw("apkSpeak", "lpnapkspeak", false); sw("apkBig", "lpnapkbig", false); sw("apkHand", "lpnapkhand", true); sw("apkTen", "lpnapkten", true); sw("apkNight", "lpnapknight", false); sw("apkGlasses", "lpnapkglasses", false); sw("apkGlassCounts", "lpnapkglasscounts", false);
      if ($("apkGlasses")) $("apkGlasses").addEventListener("change", () => { if ($("apkGlasses").checked && N() && typeof N().askNotify === "function") N().askNotify().catch(() => {}); syncGlasses(); });
      if ($("apkHand")) $("apkHand").addEventListener("change", syncHand);
      const dirShow = () => { const d = dirGet(), n = $("apkDirNote"); if (!n) return;
        n.textContent = "Exports are saved in Documents › LPN Pallet Log" + (d ? " and in " + d.name + "." : ". Choose a folder (for example a OneDrive or Google Drive folder on this phone) to put a copy of every export there too.");
        $("apkDirOff").hidden = !d; $("apkDirPick").textContent = d ? "Choose another folder" : "Choose a folder for exports"; };
      dirShow();
      $("apkDirPick").onclick = async () => { try { const r = await N().pickFolder(); if (r && r.picked) { localStorage.setItem("lpnapkdir", JSON.stringify({ uri: r.uri, name: r.name })); dirShow(); toast("Every export will also be saved in " + r.name + "."); } } catch (e) { toast((e && e.message) || "That folder can’t be used."); } };
      $("apkDirOff").onclick = () => { try { localStorage.removeItem("lpnapkdir"); } catch (e) {} dirShow(); toast("Exports are saved in Documents › LPN Pallet Log only."); };
      if ($("apkBig")) $("apkBig").addEventListener("change", applyBig);
      if (N()) N().phoneColours().then(c => { const b = $("apkColours"); if (!b || !c || !c.available) return; b.hidden = false;
        b.onclick = () => { theme = { bg: c.bg, ac: c.ac }; applyTheme(); saveTheme(); closeHelp(); openHelp("settings", "Settings"); toast("Using your phone’s colours. Reset to default colours (in Settings) goes back."); }; }).catch(() => {});
    };
    if ($("panelBody")) new MutationObserver(add).observe($("panelBody"), { childList: true });
  }

  /* What's new: after each Android update (not on a first install), once, a card with tools/android/whats-new.json. */
  const NOTES = /*NOTES*/[];
  function whatsNew(build) {
    let seen = null; try { seen = localStorage.getItem("lpnapkseen"); } catch (e) {}
    const done = () => { try { localStorage.setItem("lpnapkseen", build); } catch (e) {} };
    if (!build) return;
    if (seen === null || seen === build || !NOTES.length) { done(); return; }
    const old = $("apkNew"); if (old) old.remove();
    const c = document.createElement("div"); c.className = "hello"; c.id = "apkNew"; c.setAttribute("role", "region"); c.setAttribute("aria-label", "What's new in this Android update");
    const h = document.createElement("p"); h.innerHTML = "<b>What’s new in this Android update</b>"; c.appendChild(h);
    const ul = document.createElement("ul"); NOTES.forEach(t => { const li = document.createElement("li"); li.textContent = t; ul.appendChild(li); }); c.appendChild(ul);
    const row = document.createElement("div"); row.className = "row"; const b = document.createElement("button"); b.type = "button"; b.className = "p"; b.textContent = "OK";
    b.onclick = () => { done(); c.remove(); }; row.appendChild(b); c.appendChild(row);
    const main = document.querySelector("main"); if (main) main.prepend(c);
  }
  window.LPN_APK_WHATSNEW = whatsNew;
  const pref = (key, def) => { try { const v = localStorage.getItem(key); return v === null ? def : v === "on"; } catch (e) { return def; } };

  /* Live scan with the phone's own camera scanner (native/ScanActivity.java). What it reads comes here and goes through
     the page's own scan handling (onCode: same checks, beeps and Share log codes); the scanner shows the result. A
     warning closes the scanner, so the check can be answered in the app. */
  window.LPN_APK_NATIVESCAN = false;
  // What the scanner shows besides the last message: type, FSDU, the last three pallets, bigger buttons.
  const typeColours = () => { const cs = getComputedStyle(document.documentElement); return ["--bb", "--fm", "--fp", "--mx"].map(v => cs.getPropertyValue(v).trim()).filter(c => /^#[0-9a-f]{6}$/i.test(c)).join(","); };
  const expected = () => parseInt(($("expect") || {}).value, 10);
  const allIn = () => { const ex = expected(); return ex > 0 && rows.length >= ex; };
  /* Pallets per DC from the LPN prefixes (compare.js's DCS list: Vault, Runcorn, Qube, Rugby), most first, for example
     "Rugby 12 · Vault 8 · Other 1". Pallets with no LPN are left out; refused pallets count (as they do towards the expected pallets). Empty when none of the
     pallets is from a known DC, so test numbers or another site's labels show nothing. */
  window.LPN_APK_DCS = (list, exp) => typeof dcLogText === "function" ? dcLogText(list, exp) : ""; // compare.js
  /* Expected pallets per DC (Delivery details, optional): kept with the delivery (dcExp beside the app's own details,
     in the log, saved deliveries and backups; the website ignores it), shown as "Rugby 8 of 10" on the home card and in
     the camera scanner. Entering them fills Expected pallets with the total, unless a different total was typed. */
  let dcExp = {};
  const dcNames = () => typeof DCS === "undefined" ? [] : Object.keys(DCS);
  const cleanDcExp = o => { const out = {}; if (o && typeof o === "object") dcNames().forEach(k => { const n = parseInt(o[k], 10); if (n > 0 && n < 10000) out[k] = n; }); return out; };
  const dcSum = e => Object.keys(e).reduce((a, k) => a + e[k], 0);
  window.LPN_APK_DCEXP = () => dcExp;
  /* A DC under its expected number (Expected per DC) gets a reminder when Done is tapped in the camera scanner and
     before Start new delivery, for example "Rugby: 2 of 4". Nothing is asked when no numbers per DC were set. */
  function shortDcs() {
    const ks = Object.keys(dcExp); if (!ks.length || typeof dcOf !== "function") return [];
    const c = {}; rows.forEach(r => { if (!r || (typeof isNoLpn === "function" && isNoLpn(r.lpn))) return; const d = dcOf(r.lpn); c[d] = (c[d] || 0) + 1; });
    return ks.filter(k => (c[k] || 0) < dcExp[k]).map(k => k + ": " + (c[k] || 0) + " of " + dcExp[k]);
  }
  window.LPN_APK_SHORT = shortDcs;
  /* The large line in the camera scanner after each pallet: its DC and how many from that DC so far ("RUGBY · 3 of 4"). */
  function dcBig(l) {
    if (typeof dcOf !== "function" || typeof DCS === "undefined") return "";
    const d = dcOf(l); if (!d) return ""; if (!DCS[d]) return "UNKNOWN DC";
    let n = 0; rows.forEach(r => { if (r && !(typeof isNoLpn === "function" && isNoLpn(r.lpn)) && dcOf(r.lpn) === d) n++; });
    return d.toUpperCase() + " · " + (dcExp[d] > 0 ? n + " of " + dcExp[d] : n);
  }
  window.LPN_APK_DCBIG = dcBig;
  /* DC tags and a DC filter on the log, when it has pallets from more than one DC: a small "Rugby" tag on each row, and
     "All DCs / Vault / Rugby…" beside the type and FSDU filters (core.js's render reads #fltDc). */
  function dcGroups() { if (typeof dcGroup !== "function") return []; const c = {}; rows.forEach(r => { const g = dcGroup(r.lpn); if (g) c[g] = (c[g] || 0) + 1; }); return Object.keys(c).sort((a, b) => (a === "Other") - (b === "Other") || c[b] - c[a] || a.localeCompare(b)); }
  function syncDcFilter() {
    const ff = $("fltFsdu"); if (!ff || !has("palletLog")) return false;
    let sel = $("fltDc");
    if (!sel) { sel = document.createElement("select"); sel.id = "fltDc"; sel.setAttribute("aria-label", "Filter by DC"); sel.hidden = true; ff.after(sel); sel.addEventListener("change", () => { if (typeof render === "function") render(); }); }
    const gs = dcGroups(), many = gs.length > 1, was = sel.value;
    const want = [""].concat(gs).join("|");
    if (sel.dataset.opts !== want) { sel.innerHTML = ""; [["", "All DCs"]].concat(gs.map(g => [g, g])).forEach(([v, t]) => { const o = document.createElement("option"); o.value = v; o.textContent = t; sel.appendChild(o); }); sel.dataset.opts = want; sel.value = gs.indexOf(was) >= 0 ? was : ""; }
    const changed = sel.hidden === many || (was && sel.value !== was);
    sel.hidden = !many; if (!many) sel.value = "";
    return changed;
  }
  function dcTags() {
    if (typeof dcGroup !== "function") return;
    const many = dcGroups().length > 1;
    document.querySelectorAll("#body .lpnedit").forEach(b => {
      const td = b.closest("td"), old = td && td.querySelector(".apkdctag"); if (old) old.remove();
      if (!many || !td) return; const r = rows[+b.dataset.i]; const g = r && dcGroup(r.lpn); if (!g) return;
      const t = document.createElement("span"); t.className = "apkdctag"; t.textContent = g; t.setAttribute("aria-hidden", "true"); b.after(t);
    });
  }
  /* Follow phone on by default in the Android app (1 Dec 2026): light when the phone is in light mode, navy and orange
     when it's dark. Done once (lpnapkfollow1), and only while the colours are still the standard navy and orange, so
     anyone who chose their own colours keeps them; turning Follow phone off afterwards sticks. */
  function followOnce() {
    try {
      if (localStorage.getItem("lpnapkfollow1") || typeof theme === "undefined" || typeof THEME_DEFAULT === "undefined" || typeof applyTheme !== "function") return;
      localStorage.setItem("lpnapkfollow1", "1");
      const std = String(theme.bg).toLowerCase() === THEME_DEFAULT.bg && String(theme.ac).toLowerCase() === THEME_DEFAULT.ac;
      if (std && !theme.follow) { theme = Object.assign({}, theme, { follow: true }); saveTheme(); applyTheme(); if (window.themeSync) window.themeSync(); }
    } catch (e) {}
  }
  window.LPN_APK_FOLLOW1 = followOnce;
  document.addEventListener("DOMContentLoaded", followOnce);
  // Each row's remove button: the app's line cross instead of the ✕ character (its label stays "Delete <LPN>").
  const CROSS = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true" focusable="false"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>';
  function rowIcons() { document.querySelectorAll("#body button.d").forEach(b => { if (b.textContent === "✕") b.innerHTML = CROSS; }); }
  document.addEventListener("DOMContentLoaded", () => {
    if (typeof render !== "function" || render.dcf) return;
    const r0 = render;
    render = function () { const x = r0.apply(this, arguments); try { if (syncDcFilter()) r0.apply(this, arguments); dcTags(); rowIcons(); } catch (e) {} return x; };
    render.dcf = true;
    // Tapping a total above the table, and Simple view (which hides the filters), clear the DC filter as they do the others.
    document.addEventListener("click", e => { if (e.target && e.target.closest && e.target.closest("#sum .sumbtn")) { const f = $("fltDc"); if (f) f.value = ""; } }, true);
    if (typeof applySimple === "function" && !applySimple.dcf) { const a0 = applySimple; applySimple = function () { const x = a0.apply(this, arguments); const g = $("fltDc"); if (g && document.documentElement.classList.contains("simple") && g.value) { g.value = ""; render(); } return x; }; applySimple.dcf = true; }
    try { render(); } catch (e) {}
  });
  let shortOk = "";
  function shortAsk(when, go) {
    const a = shortDcs(); if (!a.length) { if (go) go(); return; }
    const t = (a.length === 1 ? "Still short from one DC: " : "Still short from " + a.length + " DCs: ") + a.join(", ") + ".";
    if (when === "scan") ask(t, [["Carry on scanning", () => { const b = $("scan"); if (b) b.click(); }], ["Finish for now", null]], true);
    else ask(t + " Start a new delivery anyway?", [["Start new delivery", () => { shortOk = JSON.stringify(rows.length) + a.join(); go(); }]]);
  }
  window.LPN_APK_SHORTASK = shortAsk;
  // Start new delivery (the Delivery button and the prompt after exporting): asked first when a DC is short.
  document.addEventListener("click", e => {
    const b = e.target && e.target.closest && e.target.closest("#newDel,#nextNew"); if (!b || b.dataset.shortGo) return;
    const a = shortDcs(); if (!a.length || shortOk === JSON.stringify(rows.length) + a.join()) return;
    e.preventDefault(); e.stopImmediatePropagation();
    shortAsk("new", () => { b.dataset.shortGo = "1"; try { b.click(); } finally { delete b.dataset.shortGo; } });
  }, true);
  function fillDcExp() { dcNames().forEach(k => { const i = $("apkDcExp-" + k); if (i) i.value = dcExp[k] || ""; }); }
  function buildDcExp() {
    const at = document.querySelector(".dc-exp"); if (!at || $("apkDcExp") || !dcNames().length || !has("palletLog")) return;
    const f = document.createElement("fieldset"); f.id = "apkDcExp"; f.className = "dc-dcexp";
    f.innerHTML = '<legend>Expected per DC <span class="apkopt">(optional)</span></legend><div class="apkdcgrid"></div><p class="note">Shown on the home screen, in the camera scanner and on the exports, for example “Rugby 8 of 10”.</p>';
    const g = f.querySelector(".apkdcgrid");
    dcNames().forEach(k => { const l = document.createElement("label"); l.innerHTML = '<span></span><input type="number" min="0" max="9999" inputmode="numeric" autocomplete="off">';
      l.querySelector("span").textContent = k; const i = l.querySelector("input"); i.id = "apkDcExp-" + k; g.appendChild(l);
      i.addEventListener("input", () => {
        const before = dcSum(dcExp), o = {}; dcNames().forEach(n => { const v = $("apkDcExp-" + n); o[n] = v ? v.value : ""; }); dcExp = cleanDcExp(o);
        const ex = $("expect"), now = dcSum(dcExp), cur = parseInt(ex.value, 10);
        if (ex && (!ex.value || cur === before) && now !== cur && (now || ex.value)) { ex.value = now || ""; ex.dispatchEvent(new Event("input", { bubbles: true })); ex.dispatchEvent(new Event("change", { bubbles: true })); }
        if (typeof save === "function") save(); if (typeof render === "function") render();
      }); });
    at.after(f); fillDcExp();
  }
  document.addEventListener("DOMContentLoaded", () => {
    if (typeof getDel !== "function" || getDel.dc) return;
    const g0 = getDel; getDel = function () { const o = g0.apply(this, arguments); if (Object.keys(dcExp).length) o.dcExp = Object.assign({}, dcExp); return o; }; getDel.dc = true;
    const s0 = setDel; setDel = function (o) { const x = s0.apply(this, arguments); dcExp = cleanDcExp(o && o.dcExp); fillDcExp(); return x; };
    const c0 = cleanDel; cleanDel = function (o) { const x = c0.apply(this, arguments); const e = cleanDcExp(o && o.dcExp); if (Object.keys(e).length) x.dcExp = e; return x; };
    // The log and saved deliveries were read before these wrappers (core.js and panels.js), so dcExp is put back.
    try { const raw = JSON.parse(localStorage.getItem("lpnlog") || "null"); dcExp = cleanDcExp(raw && raw.dcExp); } catch (e) {}
    try { const raw = JSON.parse(localStorage.getItem("lpnhist") || "[]"); if (Array.isArray(raw) && typeof hist !== "undefined") hist.forEach(h => { const r = raw.find(x => x && x.id === h.id), e = cleanDcExp(r && r.dcExp); if (Object.keys(e).length) h.dcExp = e; }); } catch (e) {}
    buildDcExp();
  });
  /* An LPN whose letters aren't a known DC prefix (DCS in compare.js) gets a warning as it's added: a misread, or a
     label from somewhere else. The pallet is still added (Undo takes it off). Settings › Android app can turn it off. */
  window.LPN_APK_DCWARN = v => {
    try {
      if (!pref("lpnapkdcwarn", true) || typeof dcOf !== "function" || typeof DCS === "undefined" || typeof lpnPfx !== "function") return false;
      if (typeof isNoLpn === "function" && isNoLpn(v)) return false;
      return !!lpnPfx(v) && !DCS[dcOf(v)];
    } catch (e) { return false; }
  };
  document.addEventListener("DOMContentLoaded", () => {
    if (typeof flashAdded !== "function" || flashAdded.dc) return;
    const f = flashAdded;
    flashAdded = function (v) {
      const x = f.apply(this, arguments);
      try {
        // Tap the note to change the pallet's type; it stays a little longer so there's time to.
        const el = $("flash"); el.classList.add("apktap"); el.dataset.lpn = v;
        if (fppSet === v) { el.append(" · FPP from the prefix"); fppSet = ""; }
        if (!el.classList.contains("warn")) { clearTimeout(flashTimer); flashTimer = setTimeout(() => { el.hidden = true; }, 4000); }
      } catch (e) {}
      try {
        if (window.LPN_APK_DCWARN(v)) {
          const el = $("flash"), was = el.classList.contains("warn");
          el.append(" · ⚠ Not a known DC: check the label"); el.classList.add("warn");
          clearTimeout(flashTimer); flashTimer = setTimeout(() => { el.hidden = true; }, 4000);
          if (!was && typeof sfx === "function") sfx("warn");
        }
      } catch (e) {}
      try { if (window.LPN_APK_GLYPHS) window.LPN_APK_GLYPHS($("flash")); } catch (e) {}
      // On Log pallets the bottom bar sits under the entry bar: the note goes above both.
      try { const el = $("flash"), nh = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--navh")) || 0; if (nh && document.documentElement.classList.contains("apkm-log") && el.style.bottom) el.style.bottom = (parseFloat(el.style.bottom) + nh) + "px"; } catch (e) {}
      return x;
    };
    flashAdded.dc = true;
    // FPP from the prefix: V, R, Q and IM are the DCs' FPP prefixes, so those pallets are FPP whatever type is chosen.
    if (typeof addValue === "function" && !addValue.fpp) {
      const av = addValue;
      addValue = function (v, o) {
        if (!window.LPN_APK_FPPAUTO(v) || (o && o.type === "FPP") || (!o && ($("type") || {}).value === "FPP")) return av.apply(this, arguments);
        const given = arguments.length > 1 && !!o;
        fppSet = v;
        const r = av.call(this, v, Object.assign({ type: ($("type") || {}).value, fsdu: !!($("fsdu") || {}).checked }, o || {}, { type: "FPP" }));
        if (!given && $("fsdu")) $("fsdu").checked = false; // as for any pallet added without a type given
        return r;
      };
      addValue.fpp = true;
    }
    // A pasted list follows the same rule: pallets with an FPP prefix are FPP (Undo still takes the whole paste away).
    if (typeof addPasted === "function" && !addPasted.fpp) {
      const ap = addPasted;
      addPasted = function () {
        const before = rows.length, x = ap.apply(this, arguments);
        let n = 0; rows.slice(before).forEach(r => { if (r.type !== "FPP" && window.LPN_APK_FPPAUTO(r.lpn)) { r.type = "FPP"; n++; } });
        if (n) { save(); render(); const m = $("msg"); if (m) m.textContent = (m.textContent ? m.textContent + " " : "") + n + (n === 1 ? " pallet was" : " pallets were") + " set to FPP from the prefix."; }
        return x;
      };
      addPasted.fpp = true;
    }
    // The Added note: tap it to change the type of the pallet just added (with Undo).
    const fl = $("flash");
    if (fl) fl.addEventListener("click", () => {
      const v = fl.dataset.lpn; let i = -1; rows.forEach((r, k) => { if (r.lpn === v) i = k; }); if (i < 0) return;
      const r = rows[i], types = typeof TYPES !== "undefined" ? TYPES : ["BB", "FMCG", "FPP", "Mixed"];
      fl.hidden = true;
      ask("Change the type of " + v + " (now " + r.type + ")", types.filter(t => t !== r.type).map(t => [t, () => {
        const old = r.type; r.type = t; save(); render();
        if (typeof showUndo === "function") showUndo("Changed " + v + " to " + t, () => { r.type = old; save(); render(); });
      }]));
    });
  });
  const FPP_PFX = ["V", "R", "Q", "IM"];
  let fppSet = "";
  window.LPN_APK_FPPAUTO = v => { try { return pref("lpnapkfpp", true) && typeof lpnPfx === "function" && FPP_PFX.indexOf(lpnPfx(v)) >= 0; } catch (e) { return false; } };
  const scanState = () => ({ allIn: allIn(), type: ($("type") || {}).value || "BB", fsdu: !!($("fsdu") || {}).checked, canUndo: rows.length > 0 && !(typeof checkScan !== "undefined" && checkScan), big: pref("lpnapkbig", false), colours: typeColours(), dcs: window.LPN_APK_DCS(rows, dcExp), autoTorch: has("torch") && pref("lpnapkautotorch", true), night: pref("lpnapknight", false),
    recent: rows.slice(-3).reverse().map(r => r.lpn + " · " + r.type + (r.fsdu ? " + FSDU" : "")).join("\n") });
  function pushScan(text) { if (N()) N().scanStatus(text ? { text, state: scanState() } : { state: scanState() }).catch(() => {}); }
  window.LPN_APK_SCANSTATE = scanState;
  const countText = () => { const n = rows.length, ex = parseInt(($("expect") || {}).value, 10); return ex > 0 ? n + " of " + ex : n + (n === 1 ? " pallet" : " pallets"); };
  if (N()) {
    document.addEventListener("click", e => {
      const b = e.target && e.target.closest && e.target.closest("#scan");
      if (!b || !pref("lpnapkcamscan", true)) return;
      e.preventDefault(); e.stopImmediatePropagation();
      cameraOk().then(() => { pushScan(typeof checkScan !== "undefined" && checkScan ? "Checking only: scan a pallet to see if it’s in this log. Nothing is added." : undefined); return N().startScanner(); }).then(() => { window.LPN_APK_NATIVESCAN = true; }).catch(() => { if (typeof startScan === "function") { $("video").hidden = false; startScan(); } });
    }, true);
    try {
      N().addListener("nativeScan", e => {
        const vals = ((e && e.values) || []).slice().sort((a, b) => rankCode(a) - rankCode(b)); const v = vals[0]; if (!v) return;
        if (pendingAdd) { N().scanStatus({ text: "Answer the check in the app first.", close: true }); return; }
        onCode(v);
        const said = ($("smsg") || {}).textContent || "";
        if (pendingAdd) N().scanStatus({ text: (($("chkTxt") || {}).textContent || said) + " Answer it in the app.", close: true, flash: "warn" });
        else {
          const ex = expected(), n = rows.length, done = /^Added/.test(said) && ex > 0 && n >= ex;
          const tail = done ? (n === ex ? countText() + ", all in" : countText() + ", more than expected") : countText();
          const odd = /^Added/.test(said) && rows.length && window.LPN_APK_DCWARN(rows[rows.length - 1].lpn);
          const added = /^Added/.test(said) && rows.length ? rows[rows.length - 1].lpn : "";
          // "Is this logged?": green for a pallet in the log, orange for one that isn't (nothing was added).
          if (/^(Logged as|Not in this log)/.test(said)) { N().scanStatus({ text: said, state: scanState(), flash: /^Logged/.test(said) ? "ok" : "warn" }); return; }
          N().scanStatus({ text: /^LPNM/.test(v) ? said : said + " · " + tail + (odd ? " · ⚠ Not a known DC: check the label" : ""), state: scanState(), flash: odd ? "warn" : /^Added/.test(said) ? "ok" : undefined, dc: added ? dcBig(added) : undefined });
        }
      });
      // The scanner's own buttons change the page's controls, and the scanner shows the result.
      N().addListener("scanType", e => { const b = document.querySelector('#tyb button[data-t="' + e.type + '"]'); if (b) b.click(); pushScan(); });
      N().addListener("scanFsdu", e => { const f = $("fsdu"); if (f) f.checked = !!e.on; pushScan(); });
      N().addListener("scanUndo", () => {
        if (!rows.length) { pushScan("There’s nothing to remove."); return; }
        const last = rows[rows.length - 1].lpn; $("undoLast").click(); pushScan("Removed " + last + " · " + countText() + ". Undo is in the app.");
      });
      N().addListener("nativeScanClosed", e => {
        window.LPN_APK_NATIVESCAN = false;
        if (typeof checkScan !== "undefined" && checkScan) { setCheckScan(false); $("msg").textContent = "Finished checking. Scanning adds pallets again."; }
        if (e && e.reason === "denied") { $("scanbox").hidden = false; $("smsg").textContent = "Camera access was blocked. Allow the camera for LPN Pallet Log in your phone’s Settings › Apps."; }
        else if (e && e.reason === "check") { const c = $("chkBar"); if (c) c.scrollIntoView({ block: "center" }); }
        else if (e && e.reason === "done") shortAsk("scan");
      });
    } catch (e) {}
  }

  /* The status and navigation bars take the app's background colour, with dark icons on a light one. */
  function syncBars() {
    if (!N()) return;
    const bg = getComputedStyle(document.documentElement).getPropertyValue("--bg").trim() || "#0c1830";
    const m = /^#?([0-9a-f]{6})$/i.exec(bg); if (!m) return;
    const c = [0, 2, 4].map(i => parseInt(m[1].substr(i, 2), 16) / 255).map(v => v <= .03928 ? v / 12.92 : Math.pow((v + .055) / 1.055, 2.4));
    const lum = .2126 * c[0] + .7152 * c[1] + .0722 * c[2];
    N().setBars({ colour: "#" + m[1], light: lum > 0.4 }).catch(() => {});
  }
  window.LPN_APK_BARS = syncBars;
  if (N()) window.addEventListener("load", () => {
    syncBars();
    if (typeof window.applyTheme === "function") { const orig = window.applyTheme; window.applyTheme = function () { const r = orig.apply(this, arguments); setTimeout(syncBars, 0); return r; }; }
    try { matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => setTimeout(syncBars, 50)); } catch (e) {}
  });

  /* Bigger buttons, for gloves (Settings › Android app). */
  function applyBig() { document.documentElement.classList.toggle("apkbig", pref("lpnapkbig", false) && has("palletLog")); }
  window.addEventListener("load", applyBig);
  const bigCss = document.createElement("style");
  bigCss.textContent = "html.apkbig #add,html.apkbig #scanBtn,html.apkbig #undoLast,html.apkbig #tyb button,html.apkbig #btnrow button,html.apkbig #noLpn{min-height:60px;font-size:1.15rem}"
    + "html.apkbig #fsdu{width:30px;height:30px}html.apkbig #tyb button{min-width:64px}";
  document.head.appendChild(bigCss);

  /* Warehouse handheld scanners (Zebra, Honeywell): each scan arrives from Android as one whole code, so it goes where
     it belongs whatever has focus: an open pallet edit closes first, a box someone is filling in (manifest numbers,
     search, the scanner test) gets it, the Manifest check's page adds it to the manifest numbers, and otherwise it is
     logged as the next pallet, with the usual checks. */
  function handScan(code) {
    code = String(code || "").trim(); if (!code) return;
    const a = document.activeElement;
    if (a && a.closest && a.closest(".dmgrow")) a.blur();
    else if (a && /^(INPUT|TEXTAREA)$/.test(a.tagName) && a.id !== "lpn" && !/^(checkbox|radio|button|submit|file|date|color|range)$/i.test(a.type || "")) {
      if (a.tagName === "TEXTAREA") { const v = a.value; a.value = v + (v && !/\n$/.test(v) ? "\n" : "") + code + "\n"; a.dispatchEvent(new Event("input", { bubbles: true })); }
      else { a.value = code; a.dispatchEvent(new Event("input", { bubbles: true })); a.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })); }
      return;
    }
    if (openPanel()) { toast("Close this to log scans."); return; }
    if (mode === "cmp" || !has("palletLog")) {
      if (!has("manifestCheck") || typeof addNums !== "function") return;
      const r = addNums([code], "cmpNums"); $("cmpNums").dispatchEvent(new Event("input", { bubbles: true }));
      if (typeof sfx === "function") sfx(r.added ? "ok" : "warn"); glow(r.added ? "ok" : "warn");
      toast(r.added ? "Added " + code + " to the manifest numbers." : code + " is already in the manifest numbers."); return;
    }
    if (mode && mode !== "log") setMode("log");
    const l = $("lpn"); if (!l || typeof add !== "function") return;
    const n = rows.length; l.value = code; add();
    // The same buzz and sound as a camera scan come with adding; the screen's edge flashes green, or orange for a check.
    setTimeout(() => { const chk = $("chkBar"); glow(chk && !chk.hidden ? "warn" : rows.length > n ? "ok" : "warn"); }, 60);
  }
  let glowT = 0;
  function glow(kind) {
    let g = $("apkGlow"); if (!g) { g = document.createElement("div"); g.id = "apkGlow"; g.setAttribute("aria-hidden", "true"); document.body.appendChild(g); }
    clearTimeout(glowT); g.className = kind; glowT = setTimeout(() => { g.className = ""; }, 450);
  }
  /* The Manifest date shown the app's way (day/month/year unless Settings says otherwise), like the delivery date,
     instead of the phone's own date box format. */
  function cmpDateShow() {
    const d = $("cmpDate"); if (!d) return;
    if (!d.parentElement.classList.contains("dwrap")) {
      const w = document.createElement("div"); w.className = "dwrap"; d.before(w); w.appendChild(d);
      const s = document.createElement("span"); s.className = "dshow"; s.id = "cmpDateShow"; s.setAttribute("aria-hidden", "true"); w.appendChild(s);
      const desc = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value");
      Object.defineProperty(d, "value", { configurable: true, get() { return desc.get.call(this); }, set(v) { desc.set.call(this, v); cmpDateShow(); } });
      ["input", "change"].forEach(k => d.addEventListener(k, cmpDateShow));
    }
    const v = d.value, s = $("cmpDateShow"); s.textContent = v ? (typeof ukDate === "function" ? ukDate(v) : v) : "Pick a date"; s.classList.toggle("ph", !v);
  }
  window.LPN_APK_HANDSCAN = handScan;
  function syncHand() { if (N() && typeof N().setHandheld === "function") N().setHandheld({ on: pref("lpnapkhand", true) }).catch(() => {}); }
  window.LPN_APK_SYNCHAND = syncHand;
  if (N()) { try { N().addListener("hwScan", e => handScan(e && e.code)); } catch (e) {} window.addEventListener("load", syncHand); }

  /* (Until build 10 a setting could read manifest photos with the phone's own text reader, ML Kit, instead of the
     app's own. It got 53 of 54 LPNs on the test photos against the app's 54, was off by default, and was removed on
     2 Dec 2026. ML Kit's text reader stays in the app for Live read manifest.) */
  /* The photo check on GitHub's virtual phone (tools/android/shots.sh): reads the manifest photos put in a test copy
     of the app and writes what was right, missing and extra to Documents › LPN Pallet Log › ocrtest.txt (one line per
     photo, then a "done" line), for the workflow to read. */
  async function ocrTest() {
    const lines = [];
    const log = async o => { lines.push(JSON.stringify(o)); try { await P().Filesystem.writeFile({ path: "LPN Pallet Log/ocrtest.txt", data: lines.join("\n") + "\n", directory: "DOCUMENTS", encoding: "utf8", recursive: true }); } catch (e) {} };
    const tot = { done: true, engine: "app", right: 0, want: 0, missing: [], extra: [], ms: 0 };
    // Can the photo reader's files be reached from a background worker (where the reader runs), as well as from the page?
    try {
      const t = window.LPN_TESS || {}, files = [t.workerPath, t.corePath, t.langPath && t.langPath.replace(/\/?$/, "/") + "eng.traineddata" + (t.gzip === false ? "" : ".gz")].filter(Boolean);
      const page = await Promise.all(files.map(u => fetch(u).then(r => r.status + " " + (r.headers.get("content-type") || "") + " " + (r.headers.get("content-encoding") || ""), e => "error " + e.message)));
      const src = "onmessage=async e=>{const out=[];for(const u of e.data){try{const r=await fetch(u);out.push(r.status+' '+(await r.arrayBuffer()).byteLength)}catch(x){out.push('error '+x.message)}}postMessage(out)}";
      const w = new Worker(URL.createObjectURL(new Blob([src], { type: "text/javascript" })));
      const worker = await Promise.race([new Promise(r => { w.onmessage = e => r(e.data); w.onerror = e => r(["worker error " + e.message]); w.postMessage(files); }), new Promise(r => setTimeout(() => r(["no answer in 20 s"]), 20000))]);
      w.terminate(); await log({ probe: true, files, page, worker });
    } catch (e) { await log({ probe: true, error: String((e && e.message) || e) }); }
    try {
      const exp = await (await fetch("ocrtest/expected.json")).json();
      for (const name of Object.keys(exp).filter(k => !k.startsWith("_"))) {
        const want = exp[name], blob = await (await fetch("ocrtest/" + name)).blob(), t0 = Date.now();
        let got = [];
        try { got = [...await readPhoto(new File([blob], name, { type: "image/jpeg" }))]; } catch (e) { await log({ name, error: String((e && e.message) || e) }); }
        const g = new Set(got), w = new Set(want), o = { name, ms: Date.now() - t0, right: want.filter(x => g.has(x)).length, of: want.length, missing: want.filter(x => !g.has(x)), extra: got.filter(x => !w.has(x)) };
        tot.right += o.right; tot.want += want.length; tot.missing.push(...o.missing); tot.extra.push(...o.extra); tot.ms += o.ms; await log(o);
      }
    } catch (e) { tot.error = String((e && e.message) || e); }
    await log(tot);
    // Live read manifest's rule on the same photos, as if each were one camera picture: the phone's text reader,
    // then only numbers after "LPN:" (the same rule as TextScanActivity.afterLabels), tidied as on the page.
    const lt = { liveDone: true, right: 0, want: 0, missing: [], extra: [] };
    try {
      const exp = await (await fetch("ocrtest/expected.json")).json();
      for (const name of Object.keys(exp).filter(k => !k.startsWith("_"))) {
        const want = exp[name], blob = await (await fetch("ocrtest/" + name)).blob(), bmp = await createImageBitmap(blob);
        const c = document.createElement("canvas"); c.width = bmp.width; c.height = bmp.height; c.getContext("2d").drawImage(bmp, 0, 0);
        const r = await N().readText({ data: c.toDataURL("image/jpeg", 0.9).split(",")[1] }); c.width = c.height = 0;
        // In reading order, each against the ones taken before it from the same page (as in a live session).
        const got = []; afterLabels((r.words || []).map(w => w.text)).forEach(v => { const t = liveTidy(v, got, true); if (t.lpn && !got.includes(t.lpn)) got.push(t.lpn); });
        const g = new Set(got), w = new Set(want);
        lt.right += want.filter(x => g.has(x)).length; lt.want += want.length; lt.missing.push(...want.filter(x => !g.has(x))); lt.extra.push(...got.filter(x => !w.has(x)));
      }
    } catch (e) { lt.error = String((e && e.message) || e); }
    await log(lt);
  }

  /* Start menu: the app opens on a menu to choose Log pallets or Manifest check, and each is its own page instead of
     one long page. "‹ Menu" at the top, or Back, goes back to the menu. Only while both are switched on and Simple view
     (which hides the Manifest check) is off; otherwise the app opens straight on the one that's there. */
  const menuOn = () => has("palletLog") && has("manifestCheck") && !(typeof cfg !== "undefined" && cfg && cfg.simple);
  let mode = "";
  const scrollAt = {};
  const menuCss = document.createElement("style");
  menuCss.textContent = "#apkMenu,#apkBar{display:none}"
    + "html.apkm-menu #apkMenu{display:block}html.apkm-log #apkBar,html.apkm-cmp #apkBar{display:flex}"
    + "html.apkm-menu main>.card:not(#apkMenu),html.apkm-menu #flash{display:none!important}"
    + "html.apkm-log #cmpCard{display:none!important}"
    + "html.apkm-cmp #delCard,html.apkm-cmp #entryCard,html.apkm-cmp #logCard{display:none!important}html.apkm-cmp #cmpCard{display:block!important}"
    + "html.apkm-cmp #cmpCard .chev{display:none}html.apkm-cmp #cmpToggle{cursor:default}"
    + "html.apkm-log #delCard,html.apkm-cmp #cmpCard{margin-top:0;border-top:0;padding-top:0}"
    + "html.apkm-menu main,html.apkm-cmp main{padding-bottom:40px}"
    + "#apkBar{align-items:center;gap:10px;margin:2px 0 14px}#apkBar button{min-height:44px;padding:8px 12px;font-weight:700;white-space:nowrap;flex:none}"
    + "#apkMenu{border-top:0!important;margin-top:0!important;padding-top:4px!important}#apkMenu h2{margin:4px 0 14px}"
    + "#apkMenu .apkgo{display:block;width:100%;text-align:left;padding:18px 18px 16px;margin:0 0 12px;border:2px solid var(--line,#35507f);border-radius:14px;background:var(--sel,#1a3562);min-height:88px}"
    + "#apkMenu .apkgo b{display:block;font-size:1.25rem;margin-bottom:4px}#apkMenu .apkgo span{display:block;color:var(--mu,#9db0d0);font-size:.95rem}"
    + "#apkMenu .apkgo.on{border-color:var(--ac,#ff8a2a)}#apkMenu .apkgo span.ip{color:var(--ink,#eaf0fa);font-weight:700}"
    + "#apkCarry{margin:-2px 0 14px}"
    + "#apkBar{position:sticky;top:0;z-index:12;background:var(--paper,#13264a);margin:-6px -18px 12px;padding:8px 18px;border-bottom:1px solid var(--line,#35507f)}"
    + "#apkBarHelp{margin-left:auto;flex:none;width:40px;height:40px;min-height:0;padding:0;border-radius:20px}"
    + "#apkBarT{font-weight:700;font-size:1.15rem;margin:0;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}"
    + "html.apkm-log th{top:var(--apkbarh,60px)}html.apkm-cmp #cmpCard>.tglh{display:none}"
    + "#apkRecent h3{margin:18px 0 8px;font-size:1rem;color:var(--mu,#9db0d0)}#apkRecent .apkrec{display:block;width:100%;text-align:left;margin:0 0 8px;min-height:48px}"
    + "#apkRecent .apkrec span{color:var(--mu,#9db0d0);font-weight:400}"
    + ".apksub{margin:16px 0 6px;font-size:.95rem;color:var(--ac,#ff8a2a)}"
    + "#apkGlow{position:fixed;top:0;right:0;bottom:0;left:0;z-index:2000;pointer-events:none;border:8px solid transparent;opacity:0;transition:opacity .35s}"
    + "#apkGlow.ok{border-color:#3ccf6e;opacity:1;transition:none}#apkGlow.warn{border-color:#ff9f1a;opacity:1;transition:none}"
    + "@media (prefers-reduced-motion:reduce){#apkGlow{transition:none}}"
    + "@keyframes apkin{from{transform:translateX(36px);opacity:.4}}@keyframes apkout{from{transform:translateX(-36px);opacity:.4}}"
    + "main.apkin{animation:apkin .2s ease-out}main.apkout{animation:apkout .2s ease-out}#apkBarT:focus{outline:none}"
    + "@media (prefers-reduced-motion:reduce){main.apkin,main.apkout{animation:none}}"
    + "@media (min-width:1100px){html.apkm-menu main,html.apkm-log main,html.apkm-cmp main{display:block;max-width:760px}}"; // one page at a time, not the wide two-column layout
  document.head.appendChild(menuCss);
  // No flash of the whole page before the menu: android.js runs before the app's own scripts, so the menu is put up
  // straight away (and taken down again if the settings leave only one part of the app).
  if (document.querySelector("main")) { buildMenu(); document.documentElement.classList.add("apkm-menu"); }
  function buildMenu() {
    const main = document.querySelector("main"); if (!main || $("apkMenu")) return;
    const m = document.createElement("div"); m.className = "card"; m.id = "apkMenu"; m.setAttribute("role", "region"); m.setAttribute("aria-labelledby", "apkMenuH");
    m.innerHTML = '<h2 id="apkMenuH">What do you want to do?</h2>'
      + '<button type="button" class="apkgo" id="apkGoLog"><b>Log pallets</b><span id="apkGoLogT"></span></button>'
      + '<div id="apkCarry" hidden><button type="button" class="p" id="apkCarryBtn">Carry on scanning</button></div>'
      + '<button type="button" class="apkgo" id="apkGoCmp"><b>Manifest check</b><span id="apkGoCmpT">Compare a delivery’s LPNs with the supplier’s manifest: what’s missing and what’s extra.</span></button>'
      + '<div id="apkRecent"></div>';
    const bar = document.createElement("div"); bar.id = "apkBar";
    bar.innerHTML = '<button type="button" id="apkBack" aria-label="Back to the menu">‹ Menu</button><h2 id="apkBarT"></h2><button type="button" class="helpq" id="apkBarHelp" aria-label="Help with the Manifest check" hidden>?</button>';
    main.prepend(bar); main.prepend(m);
    $("apkGoLog").onclick = () => setMode("log");
    $("apkGoCmp").onclick = () => setMode("cmp");
    $("apkCarryBtn").onclick = () => opened({ action: "scan" });
    $("apkBack").onclick = () => setMode("menu");
    // (the Manifest check's own heading, with its ?, is hidden under the title bar on its page)
    $("apkBarHelp").onclick = () => { const q = document.querySelector("#cmpCard .tglh .helpq, #cmpCard .helpq"); if (q) q.click(); };
    // On its own page the Manifest check stays open: its heading doesn't fold it away.
    // The log's keyboard shortcuts (1 to 4, F, /, Ctrl+Z) only on the log's page, where you can see what they change.
    document.addEventListener("keydown", e => { if (!mode || mode === "log") return; const t = e.target; if (t && /^(INPUT|SELECT|TEXTAREA)$/.test(t.tagName)) return;
      if (/^[1-4fF/]$/.test(e.key) || (e.key.toLowerCase() === "z" && (e.ctrlKey || e.metaKey))) e.stopImmediatePropagation(); }, true);
    document.addEventListener("click", e => { if (mode === "cmp" && e.target.closest && e.target.closest("#cmpToggle") && !$("cmpBody").hidden) { e.stopPropagation(); e.preventDefault(); } }, true);
  }
  function updMenu() {
    const t = $("apkGoLogT"); if (!t) return;
    const n = typeof rows !== "undefined" ? rows.length : 0;
    t.textContent = n ? "Delivery in progress: " + countText() + "." : "Scan or type each pallet as it comes off the trailer, then export the log.";
    t.className = n ? "ip" : ""; $("apkGoLog").classList.toggle("on", !!n);
    $("apkCarry").hidden = !(n && has("liveScan"));
    // The last few saved deliveries (tap for Saved deliveries), and the way to the files made.
    const rc = $("apkRecent"), list = typeof hist !== "undefined" && Array.isArray(hist) ? hist.slice(0, 3) : [];
    const fmt = d => (typeof ukDate === "function" ? ukDate(d.date) : d.date) || "No date";
    rc.innerHTML = (list.length ? '<h3 id="apkRecH">Recent deliveries</h3>' : "") + '<div id="apkRecL"></div><div class="row"><button type="button" id="apkGoHist">Saved deliveries</button>' + (P() ? '<button type="button" id="apkGoFiles">Exported files</button>' : "") + "</div>";
    list.forEach(d => { const b = document.createElement("button"); b.type = "button"; b.className = "apkrec";
      const k = (d.rows || []).filter(r => !r.ref).length; b.innerHTML = "<b></b> <span></span>";
      b.firstChild.textContent = fmt(d) + " · " + (d.recv || "No name"); b.lastChild.textContent = "· " + k + (k === 1 ? " pallet" : " pallets");
      b.onclick = () => openHelp("history", "Saved deliveries"); $("apkRecL").appendChild(b); });
    $("apkGoHist").onclick = () => openHelp("history", "Saved deliveries");
    if ($("apkGoFiles")) $("apkGoFiles").onclick = () => showFiles();
  }
  function setMode(m) {
    const H = document.documentElement;
    if (!menuOn()) { mode = ""; H.classList.remove("apkm-menu", "apkm-log", "apkm-cmp"); return; }
    buildMenu();
    if (typeof closeHelp === "function" && m !== mode) closeHelp();
    const was = mode; if (was) scrollAt[was] = window.scrollY; mode = m;
    H.classList.toggle("apkm-menu", m === "menu"); H.classList.toggle("apkm-log", m === "log"); H.classList.toggle("apkm-cmp", m === "cmp");
    const body = $("cmpBody");
    if (m === "cmp" && body && body.hidden) $("cmpToggle").click();
    // (fold it on the log's page, or the page's own Manifest-focus mode would hide the entry bar)
    if (m === "log" && body && !body.hidden) $("cmpToggle").click();
    document.body.classList.remove("cmpfocus");
    const en = document.querySelector(".card.entry"); if (en) en.inert = m !== "log";
    if (m === "menu") updMenu();
    const bt = $("apkBarT"); if (bt) bt.textContent = m === "cmp" ? "Manifest check" : "Log pallets";
    if ($("apkBarHelp")) $("apkBarHelp").hidden = m !== "cmp" || !document.querySelector("#cmpCard .helpq");
    if (m !== "menu") requestAnimationFrame(() => { const b = $("apkBar"); if (b) H.style.setProperty("--apkbarh", b.offsetHeight + "px"); });
    if (m === "cmp") { cmpDateShow(); setTimeout(warmOcr, 600); }
    if (m !== was) {
      // Each page keeps its place: back on a page, it's where it was left (the menu always starts at the top).
      window.scrollTo(0, m === "menu" ? 0 : scrollAt[m] || 0);
      // Pages slide in from the side and back out to the menu, as in other Android apps (still with Remove animations on).
      const main = document.querySelector("main");
      if (main && was) { main.classList.remove("apkin", "apkout"); void main.offsetWidth; main.classList.add(m === "menu" ? "apkout" : "apkin"); }
      // TalkBack: a page says its name as it opens; back on the menu, focus is on the button you came from.
      if (was) {
        if (m === "menu") { const f = was === "cmp" ? $("apkGoCmp") : $("apkGoLog"); if (f) f.focus({ preventScroll: true }); }
        else { const t = $("apkBarT"); if (t) { t.tabIndex = -1; t.focus({ preventScroll: true }); } }
      }
    }
  }
  window.LPN_APK_MODE = m => { if (m) setMode(m); return mode; };
  /* The app's photo reader is got ready as the Manifest check opens, and again as a photo button is pressed (while
     the camera or picker is open), so the first photo doesn't wait for it to start. It closes by itself when idle. */
  const TESSJS = /*TESSJS*/"";
  let warming = false;
  const WARM_MS = 60000;
  async function warmOcr() {
    if (warming || !TESSJS || typeof ocrWorker !== "function" || typeof loadScript !== "function" || !has("manifestPhotos")) return;
    if (typeof ocrW !== "undefined" && ocrW) return; // already running (or reading a photo): leave it alone
    if (navigator.deviceMemory && navigator.deviceMemory < 2) return; // very little memory: start it only when needed
    warming = true;
    // It takes its turn with photo reads (ocrQ), so a photo started meanwhile simply waits for it, and once ready it
    // stays open for a minute (not the usual 15 seconds), long enough to line up the camera. A photo read clears
    // that timer and sets its own.
    const run = (typeof ocrQ !== "undefined" ? ocrQ : Promise.resolve()).then(async () => {
      await loadScript(TESSJS, () => window.Tesseract); if (typeof ocrW !== "undefined" && ocrW) return;
      const w = await ocrWorker(), mine = ocrW; clearTimeout(ocrIdle);
      ocrIdle = setTimeout(() => { if (ocrW === mine) { ocrW = null; try { Promise.resolve(w.terminate()).catch(() => {}); } catch (e) {} } }, WARM_MS);
    });
    if (typeof ocrQ !== "undefined") ocrQ = run.catch(() => {});
    try { await run; } catch (e) {} finally { warming = false; }
  }
  window.LPN_APK_WARMOCR = warmOcr;
  document.addEventListener("pointerdown", e => { const b = e.target.closest && e.target.closest("#cmpCamBtn,#cmpPhotoBtn,#cmpLogPhotoBtn,#photo,#upload"); if (b) warmOcr(); }, true);
  // (android.js loads before the app's own scripts, so this waits for them)
  document.addEventListener("DOMContentLoaded", () => {
    // Simple view switched on or off in Settings: the menu goes or comes back.
    if (typeof applySimple === "function") { const was = applySimple; applySimple = function () { const r = was.apply(this, arguments); if (menuOn() !== !!mode) setMode(menuOn() ? "menu" : ""); return r; }; }
    setMode("menu");
    cmpDateShow();
  });

  /* ---- A professional app's frame: an app bar with a ⋮ menu (Guide, Changelog, Settings, Exported files, About)
     instead of the row of three buttons; an About screen with the open-source licences; a short introduction on a
     first install; a progress bar with Cancel while photos or PDFs are read; a notification when photo reading
     finishes in the background; and Material-style corners throughout. */
  const proCss = document.createElement("style");
  proCss.textContent = ":root{--r:10px}#side{display:none!important}"
    + ".top .brand{position:relative}#apkMoreBtn{margin-left:auto;min-width:48px;min-height:48px;padding:0;font-size:1.6rem;line-height:1;border-radius:24px;background:transparent;border:0;color:var(--ink,#eaf0fa)}"
    + "#apkMore{position:fixed;z-index:1500;right:10px;min-width:220px;background:var(--paper,#13264a);border:1px solid var(--line,#35507f);border-radius:12px;padding:6px 0;box-shadow:0 8px 24px rgba(0,0,0,.45)}"
    + "#apkMore button{display:block;width:100%;text-align:left;border:0;border-radius:0;background:transparent;min-height:48px;padding:10px 18px;font-weight:400}"
    + "#apkMore button:focus-visible{outline:2px solid var(--ac,#ff8a2a);outline-offset:-2px}"
    + ".apksheet{border-radius:28px 28px 0 0!important}"
    + "#apkIntro{position:fixed;top:0;right:0;bottom:0;left:0;z-index:3000;background:var(--bg,#0c1830);display:flex;flex-direction:column;padding:calc(24px + env(safe-area-inset-top,0px)) 0 calc(18px + env(safe-area-inset-bottom,0px))}"
    + "#apkIntro .cards{flex:1;display:flex;overflow-x:auto;scroll-snap-type:x mandatory;scrollbar-width:none}#apkIntro .cards::-webkit-scrollbar{display:none}"
    + "#apkIntro .cd{flex:0 0 100%;scroll-snap-align:center;padding:24px 28px;display:flex;flex-direction:column;justify-content:center;gap:14px}"
    + "#apkIntro .cd .ic{width:84px;height:84px;border-radius:24px;background:var(--ac,#ff8a2a);color:#1b1b1b;display:flex;align-items:center;justify-content:center;font-size:2.4rem;font-weight:700}"
    + "#apkIntro h2{margin:0;font-size:1.6rem}#apkIntro p{margin:0;color:var(--mu,#9db0d0);font-size:1.05rem;line-height:1.5}"
    + "#apkIntro .dots{display:flex;justify-content:center;gap:8px;margin:10px 0 16px}#apkIntro .dots i{width:8px;height:8px;border-radius:4px;background:var(--line,#35507f)}#apkIntro .dots i.on{width:22px;background:var(--ac,#ff8a2a)}"
    + "#apkIntro .row{display:flex;justify-content:space-between;padding:0 20px}#apkIntro .row button{min-height:48px;min-width:110px}"
    + "#apkProg{position:sticky;top:var(--apkbarh,60px);z-index:11;background:var(--paper,#13264a);margin:-12px -18px 12px;padding:10px 18px;border-bottom:1px solid var(--line,#35507f)}"
    + "#apkProg .t{display:flex;align-items:center;gap:10px;justify-content:space-between}#apkProg .t span{font-weight:700}#apkProg .t button{min-height:40px}"
    + "#apkProg .bar{height:6px;border-radius:3px;background:var(--line,#35507f);margin-top:8px;overflow:hidden}#apkProg .bar i{display:block;height:100%;width:100%;transform:scaleX(0);transform-origin:left center;background:var(--ac,#ff8a2a);transition:transform .3s}"
    + "@media (prefers-reduced-motion:reduce){#apkProg .bar i{transition:none}}";
  document.head.appendChild(proCss);

  /* The ⋮ menu. */
  function moreClose(focusBtn) { const m = $("apkMore"); if (m) m.remove(); const b = $("apkMoreBtn"); if (b) { b.setAttribute("aria-expanded", "false"); if (focusBtn) b.focus(); } }
  function moreOpen() {
    if ($("apkMore")) { moreClose(true); return; }
    const b = $("apkMoreBtn"), r = b.getBoundingClientRect();
    const m = document.createElement("div"); m.id = "apkMore"; m.setAttribute("role", "menu"); m.style.top = Math.round(r.bottom + 4) + "px";
    const item = (label, fn) => { const x = document.createElement("button"); x.type = "button"; x.setAttribute("role", "menuitem"); x.textContent = label; x.onclick = () => { moreClose(false); fn(); }; m.appendChild(x); };
    item("Settings", () => $("btnSet").click()); // (no Guide or Changelog in the Android app)
    if (P()) item("Exported files", () => showFiles());
    item("About", about);
    document.body.appendChild(m); b.setAttribute("aria-expanded", "true"); m.querySelector("button").focus();
    m.addEventListener("keydown", e => { const it = [...m.querySelectorAll("button")], i = it.indexOf(document.activeElement);
      if (e.key === "Escape") { e.preventDefault(); moreClose(true); } else if (e.key === "ArrowDown") { e.preventDefault(); it[(i + 1) % it.length].focus(); } else if (e.key === "ArrowUp") { e.preventDefault(); it[(i - 1 + it.length) % it.length].focus(); } });
  }
  window.LPN_APK_MORE = () => $("apkMore") ? (moreClose(false), true) : false;
  document.addEventListener("pointerdown", e => { const m = $("apkMore"); if (m && !m.contains(e.target) && e.target !== $("apkMoreBtn")) moreClose(false); }, true);
  function addMoreBtn() {
    const brand = document.querySelector(".top .brand"); if (!brand || $("apkMoreBtn")) return;
    const b = document.createElement("button"); b.type = "button"; b.id = "apkMoreBtn"; b.textContent = "⋮"; b.setAttribute("aria-label", "More: Settings, Exported files, About");
    b.setAttribute("aria-haspopup", "menu"); b.setAttribute("aria-expanded", "false"); b.onclick = moreOpen; brand.appendChild(b);
  }
  if (document.querySelector(".top .brand")) addMoreBtn();

  /* About: version, privacy, and the open-source parts inside the app with their licences. */
  const LICENCES = [
    ["ExcelJS 4.4.0", "Excel files", "MIT"], ["jsPDF 2.5.1 and jsPDF-AutoTable 3.8.2", "PDF files", "MIT"], ["PDF.js 6.4.299", "reading PDFs", "Apache 2.0"],
    ["pdf-lib 1.17.1", "PDF files", "MIT"], ["Tesseract.js 5.1.1, with Tesseract and its English data", "reading photos", "Apache 2.0"],
    ["ZXing 0.21.3", "barcodes", "Apache 2.0"], ["Capacitor", "the Android app around the page", "MIT"], ["AndroidX and CameraX", "the camera scanner and Android parts", "Apache 2.0"],
    ["Google ML Kit (barcode and text reading)", "barcodes and the phone’s text reader", "ML Kit terms of service"], ["Atkinson Hyperlegible and IBM Plex Mono", "the fonts", "SIL Open Font Licence 1.1"]];
  function about() {
    if (typeof HELP === "undefined") return;
    const esc = t => String(t).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
    HELP.apkabout = '<p><b>LPN Pallet Log</b>, the Android app. ' + esc(window.LPN_APK_VER || "") + '</p>'
      + '<p>Made by Jamie, for logging pallets at goods-in and checking them against the supplier’s manifest.</p>'
      + '<h3>Your data</h3><p>Everything stays on this phone: the log, saved deliveries, photos and exported files. The app works with no internet and sends nothing anywhere. A file only leaves the phone when you share, email or save it somewhere else yourself.</p>'
      + '<h3>Open-source parts</h3><p class="note">This app is built with these, under their licences:</p><ul>'
      + LICENCES.map(l => "<li><b>" + esc(l[0]) + "</b> (" + esc(l[1]) + "): " + esc(l[2]) + "</li>").join("") + "</ul>"
      + '<p class="note">MIT and Apache 2.0 allow use and sharing as long as the copyright and licence notices are kept; the full texts are at opensource.org.</p>';
    openHelp("apkabout", "About");
  }
  window.LPN_APK_ABOUT = about;

  /* A short introduction on a first install (three cards to swipe), instead of the website's welcome card. */
  function intro() {
    if ($("apkIntro")) return;
    const cards = [["✓", "Log every pallet", "Scan or type each LPN as it comes off the trailer, pick its type, and export the log as Excel or PDF."],
      ["☰", "Two parts, one menu", "The app opens on a menu: Log pallets, or Manifest check to compare a delivery with the supplier’s manifest. ‹ Menu or Back takes you back."],
      ["📷", "The camera", "The first time you scan, Android asks to use the camera: choose While using the app. Photos and logs stay on this phone."]];
    const d = document.createElement("div"); d.id = "apkIntro"; d.setAttribute("role", "dialog"); d.setAttribute("aria-modal", "true"); d.setAttribute("aria-label", "Welcome to LPN Pallet Log");
    d.innerHTML = '<div class="cards">' + cards.map((c, i) => '<section class="cd" aria-label="' + (i + 1) + ' of 3"><div class="ic" aria-hidden="true">' + c[0] + '</div><h2>' + c[1] + '</h2><p>' + c[2] + '</p></section>').join("") + '</div>'
      + '<div class="dots" aria-hidden="true"><i class="on"></i><i></i><i></i></div><div class="row"><button type="button" id="apkIntroSkip">Skip</button><button type="button" class="p" id="apkIntroNext">Next</button></div>';
    document.body.appendChild(d);
    const sc = d.querySelector(".cards"), dots = d.querySelectorAll(".dots i"), next = $("apkIntroNext");
    const at = () => Math.round(sc.scrollLeft / Math.max(1, sc.clientWidth));
    const upd = () => { const i = at(); dots.forEach((x, k) => x.classList.toggle("on", k === i)); next.textContent = i >= 2 ? "Get started" : "Next"; };
    const done = () => { try { localStorage.setItem("lpnapkintro", "seen"); } catch (e) {} d.remove(); const g = $("apkGoLog"); if (g) g.focus(); };
    sc.addEventListener("scroll", () => requestAnimationFrame(upd), { passive: true });
    next.onclick = () => { const i = at(); if (i >= 2) done(); else sc.scrollTo({ left: (i + 1) * sc.clientWidth, behavior: matchMedia("(prefers-reduced-motion:reduce)").matches ? "auto" : "smooth" }); };
    $("apkIntroSkip").onclick = done; next.focus();
  }
  window.LPN_APK_INTRO = intro;
  window.LPN_APK_INTRODONE = () => { const d = $("apkIntro"); if (d) { $("apkIntroSkip").click(); return true; } return false; };

  /* Progress while photos or PDFs are read (from the Manifest check's own messages), with Cancel for photos; and a
     notification if photo reading finishes while the app is in the background. */
  let ocrStop = false, progOn = false, progPhotos = false;
  function progress() {
    const m = $("cmpMsg"); if (!m) return;
    const t = m.textContent || "", k = /(?:Reading (log )?photo|Photo|PDF|reading page) (\d+) of (\d+)/i.exec(t);
    let p = $("apkProg");
    if (k) {
      if (!p) { p = document.createElement("div"); p.id = "apkProg"; p.setAttribute("role", "status");
        p.innerHTML = '<div class="t"><span></span><button type="button" id="apkProgStop">Cancel</button></div><div class="bar"><i></i></div>';
        const card = $("cmpCard"); (card || document.querySelector("main")).prepend(p);
        $("apkProgStop").onclick = () => { ocrStop = true; $("apkProgStop").disabled = true; p.querySelector("span").textContent = "Stopping after this photo…"; }; }
      const n = +k[2], of = +k[3], photo = /photo/i.test(k[0]) || /Photo/.test(k[0]);
      if (!ocrStop) p.querySelector("span").textContent = (photo ? "Reading photo " : /PDF/i.test(k[0]) ? "Reading PDF " : "Reading page ") + n + " of " + of;
      p.querySelector(".bar i").style.transform = "scaleX(" + Math.min(1, ((n - 1) / of) + 1 / of / 2).toFixed(3) + ")"; // scale, not width: smoother on slower phones
      $("apkProgStop").hidden = !photo; if (photo && !progPhotos) { progPhotos = true; askNotifyOnce(); }
      progOn = true;
    } else if (progOn) {
      if (p) p.remove(); progOn = false;
      if (progPhotos && document.visibilityState === "hidden" && N() && typeof N().notify === "function")
        N().notify({ title: ocrStop ? "Photo reading stopped" : "Manifest photos read", text: t.slice(0, 300) || "Open the app to see what was found." }).catch(() => {});
      progPhotos = false; ocrStop = false;
    }
  }
  /* The photo reader is restarted after every four photos (once nothing is being read): its memory grows with each
     photo, and on phones with little memory the page was stopped by Android part-way through a long batch. */
  let readsSince = 0;
  function recycle(p) {
    const after = () => { if (++readsSince < 4 || typeof ocrQ === "undefined") return; readsSince = 0;
      ocrQ = ocrQ.then(async () => { try { if (typeof ocrW !== "undefined" && ocrW) { const w = await ocrW; if (!w.phone) ocrDone(w, false); } } catch (e) {} }); };
    p.then(after, after); return p;
  }
  window.LPN_APK_RECYCLE = () => readsSince;
  function askNotifyOnce() { let asked = null; try { asked = localStorage.getItem("lpnapknotify"); } catch (e) {} if (asked || !N() || typeof N().askNotify !== "function") return;
    try { localStorage.setItem("lpnapknotify", "asked"); } catch (e) {} N().askNotify().catch(() => {}); }
  document.addEventListener("DOMContentLoaded", () => {
    const m = $("cmpMsg"); if (m) new MutationObserver(progress).observe(m, { childList: true, characterData: true, subtree: true });
    // Cancel: the photos not started yet are skipped (the one being read finishes).
    if (typeof ocrLpns === "function") { const real = ocrLpns; ocrLpns = function (f) { if (ocrStop) return Promise.reject(new Error("stopped: you tapped Cancel")); return recycle(real.apply(this, arguments)); }; }
    addMoreBtn();
    let seen = null; try { seen = localStorage.getItem("lpnapkintro"); } catch (e) {}
    const fresh = (typeof rows === "undefined" || !rows.length) && (typeof hist === "undefined" || !hist.length);
    if (!seen && fresh && N()) intro(); else if (!seen) { try { localStorage.setItem("lpnapkintro", "seen"); } catch (e) {} }
  });

  /* ---- Finishing touches: a "Saved" tick after each change, a friendly screen if something goes wrong, the app's
     status messages at the bottom when their own line is out of sight, and Next on the keyboard in Delivery. */
  const fin = document.createElement("style");
  fin.textContent = "#apkSavedTick{margin-left:auto;color:#3ccf6e;font-weight:700;font-size:.9rem;opacity:0;transition:opacity .3s;white-space:nowrap}"
    + "#apkSavedTick.on{opacity:1;transition:none}#apkBar #apkBarHelp{margin-left:10px}"
    + "@media (prefers-reduced-motion:reduce){#apkSavedTick{transition:none}}";
  document.head.appendChild(fin);
  let tickT = 0;
  function tick() {
    const bar = $("apkBar"); if (!bar || getComputedStyle(bar).display === "none") return;
    let t = $("apkSavedTick"); if (!t) { t = document.createElement("span"); t.id = "apkSavedTick"; t.setAttribute("aria-hidden", "true"); t.textContent = "✓ Saved"; const h = $("apkBarHelp"); bar.insertBefore(t, h || null); }
    clearTimeout(tickT); t.classList.add("on"); tickT = setTimeout(() => t.classList.remove("on"), 1200);
  }
  window.LPN_APK_TICK = tick;
  // Something unexpected went wrong: say so plainly (the log is already saved), with Try again and a problem report.
  let oopsAt = 0;
  function oops(what) {
    if (Date.now() - oopsAt < 30000 || document.querySelector(".apkask") || $("apkIntro")) return; oopsAt = Date.now();
    try { if (typeof diag === "function") diag("error", String(what).slice(0, 300)); } catch (e) {}
    ask("Something went wrong. Your log is safe on this phone.", [["Try again", () => location.reload()], ["Save problem report", () => { openHelp("settings", "Settings"); setTimeout(() => { const b = $("diagDl"); if (b) { b.scrollIntoView({ block: "center" }); b.click(); } }, 150); }]]);
  }
  window.LPN_APK_OOPS = oops;
  window.addEventListener("error", e => { if (e && e.error && !(e.target && e.target !== window && e.target.tagName)) oops((e.error && e.error.stack) || e.message); });
  window.addEventListener("unhandledrejection", e => { const r = e && e.reason; if (r && r instanceof Error && !/cancel|abort/i.test(r.message || "")) oops(r.stack || r.message); });
  document.addEventListener("DOMContentLoaded", () => {
    // The "Saved" tick after each change to the log or the delivery.
    if (typeof save === "function") { const real = save; save = function () { const r = real.apply(this, arguments); tick(); return r; }; }
    // The status line under the entry bar, when it can't be seen (on another page or scrolled away), also shows at the bottom.
    const m = $("msg"); if (m) new MutationObserver(() => { const t = (m.textContent || "").trim(); if (!t) return; const r = m.getBoundingClientRect();
      if (!m.getClientRects().length || r.bottom < 0 || r.top > innerHeight) toast(t); }).observe(m, { childList: true, characterData: true, subtree: true });
    // Delivery: Next on the keyboard goes to the next box; names start with a capital.
    const order = ["recv", "expect", "trailer", "sealIn", "sealOut", "notes"].map($).filter(Boolean);
    const r = $("recv"); if (r) r.setAttribute("autocapitalize", "words");
    order.forEach((el, i) => { el.setAttribute("enterkeyhint", i < order.length - 1 ? "next" : "done");
      if (el.tagName === "INPUT") el.addEventListener("keydown", e => { if (e.key === "Enter" && !e.isComposing) { e.preventDefault(); const nx = order[i + 1]; if (nx) nx.focus(); else el.blur(); } }); });
  });

  /* Silent mode: with the phone on silent, vibrate or Do Not Disturb, scan sounds and the spoken count stay quiet and
     only the buzz is left (Settings › Android app can turn this off). */
  let phoneSilent = false;
  const hushed = () => phoneSilent && pref("lpnapkquiet", true);
  window.LPN_APK_HUSHED = hushed;
  if (N()) {
    const ring = () => { if (typeof N().ringer === "function") N().ringer().then(r => { phoneSilent = !!(r && r.silent); }).catch(() => {}); };
    try { N().addListener("ringer", e => { phoneSilent = !!(e && e.silent); }); } catch (e) {}
    window.addEventListener("load", ring); document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") ring(); });
  }
  document.addEventListener("DOMContentLoaded", () => {
    if (typeof sfx === "function") { const real = sfx; sfx = function () { if (!hushed() || typeof cfg === "undefined") return real.apply(this, arguments);
      const was = cfg.sound; cfg.sound = false; try { return real.apply(this, arguments); } finally { cfg.sound = was; } }; }
  });

  /* Live read manifest: the camera reads the printed manifest as it's moved down the page (TextScanActivity, the
     phone's own text reader). Each number printed after "LPN:", once read the same way twice, comes here; it is
     tidied with the app's own photo rules and prefix list and added to the manifest numbers, and the camera screen
     shows what happened. Remove last takes the last one added back out. */
  const liveRead = { added: [], recent: [], target: "manifest" };
  const liveBox = () => liveRead.target === "log" ? "cmpLogNums" : "cmpNums", liveName = () => liveRead.target === "log" ? "log numbers" : "manifest list";
  function liveStatus(text, flash, forget) {
    if (!N() || typeof N().textScanStatus !== "function") return;
    N().textScanStatus({ text, flash: flash || "", recent: liveRead.recent.slice(-3).reverse().join("\n"), canUndo: liveRead.added.length > 0, forget: forget || null }).catch(() => {});
  }
  function liveCount() { const b = $(liveBox()); return b ? b.value.split(/\r?\n/).map(x => x.trim()).filter(Boolean).length : 0; }
  /* One number read live, tidied with the app's photo rules against the numbers already in the list, so a misread
     that doesn't match the page (such as a digit too many) is caught rather than added. Returns { lpn } to add (or
     already listed), { skipped } for a prefix not in the list, { odd } to check by hand, or {} to leave out. */
  function liveTidy(raw, have, lab) {
    const v = String(raw || "").toUpperCase().replace(/[^A-Z0-9]/g, ""), first = extractLpns(v, true)[0];
    if (!first) return {}; // not shaped like an LPN after all
    const known = new Set(have), split = x => /^([A-Z]+)([0-9]+)$/.exec(x || "");
    const out = photoLpns(have.filter(x => split(x)).map(x => ({ raw: x, first: x, again: null, lab: true })).concat([{ raw: v, first, again: null, lab }]));
    const fresh = out.filter(x => !known.has(x)), sk = (out.skipped || []).find(x => !known.has(x));
    const cand = fresh[0] || (out.includes(first) || known.has(first) ? first : null);
    if (!cand) return sk ? { skipped: sk } : (typeof lpnDigitsOk === "function" && lpnDigitsOk(first)) ? { odd: first } : {};
    if (known.has(cand)) return { lpn: cand };
    if (typeof lpnDigitsOk === "function" && !lpnDigitsOk(cand)) return {}; // an order or phone number, not an LPN
    // Two or more numbers with this prefix already, all the same length, and this one isn't: a digit misread.
    const s = split(cand), same = have.map(split).filter(m => m && s && m[1] === s[1]);
    if (s && same.length >= 2 && same.every(m => m[2].length === same[0][2].length) && s[2].length !== same[0][2].length) return { odd: cand };
    return { lpn: cand };
  }
  window.LPN_APK_LIVETIDY = liveTidy;
  function liveGot(raw) {
    if (typeof extractLpns !== "function" || typeof photoLpns !== "function" || typeof addNums !== "function") return;
    const have = $(liveBox()).value.split(/\r?\n/).map(x => x.trim().toUpperCase()).filter(Boolean);
    // (labelled in both modes: a live read is already shaped like an LPN and read the same way twice, so a log with a
    // second supplier's prefix isn't held back as "not like the others")
    const t = liveTidy(raw, have, true);
    if (t.skipped) { liveRead.recent.push(t.skipped + " · skipped (prefix)"); if (typeof sfx === "function") sfx("warn");
      liveStatus(t.skipped + " skipped: its prefix isn't in your prefix list. " + liveCount() + " in the " + liveName() + ".", "warn"); return; }
    if (t.odd) { liveRead.recent.push(t.odd + " · check"); if (typeof sfx === "function") sfx("warn");
      liveStatus(t.odd + " doesn't look like the others on this page, so it wasn't added. Check the paper and type it in if it's right.", "warn"); return; }
    if (!t.lpn) return; // not an LPN: left out quietly
    const lpn = t.lpn;
    const r = addNums([lpn], liveBox()); $(liveBox()).dispatchEvent(new Event("input", { bubbles: true }));
    if (r.added) { liveRead.added.push(lpn); liveRead.recent.push(lpn); if (typeof sfx === "function") sfx("ok");
      liveStatus("Added " + lpn + ". " + liveCount() + " in the " + liveName() + ".", "ok"); }
    else { liveRead.recent.push(lpn + " · already listed"); liveStatus(lpn + " is already in the list. " + liveCount() + " in the " + liveName() + ".", ""); }
    try { if (typeof diag === "function") diag("manifest", "Live read (" + liveRead.target + "): " + raw + " → " + lpn + (r.added ? " added" : " already listed")); } catch (e) {}
  }
  function liveUndo() {
    const lpn = liveRead.added.pop(); if (!lpn) return;
    const b = $(liveBox()); b.value = b.value.split(/\r?\n/).filter(x => x.trim().toUpperCase() !== lpn).join("\n"); b.dispatchEvent(new Event("input", { bubbles: true }));
    liveRead.recent.push(lpn + " · removed"); liveStatus("Removed " + lpn + ". " + liveCount() + " in the " + liveName() + ".", "", lpn);
  }
  window.LPN_APK_LIVEREAD = { got: liveGot, undo: liveUndo, state: liveRead };
  /* The same rule as TextScanActivity.afterLabels (keep the two alike), for the photo test on the virtual phone. */
  function afterLabels(words) {
    const out = [], clean = s => String(s || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
    for (let i = 0; i < words.length; i++) {
      const m = /^LPN[:;.,]?(.*)$/.exec(String(words[i]).toUpperCase().trim()); if (!m) continue;
      let n = clean(m[1]), next = i + 1;
      if (!n && next < words.length) { n = clean(words[next]); next++; }
      if (n.length >= 4 && n.length < 11 && next < words.length && /^[0-9]{1,8}$/.test(clean(words[next]))) n += clean(words[next]);
      if (n.length >= 9 && n.length <= 16 && /[0-9]{6,}/.test(n)) out.push(n);
    }
    return out;
  }
  window.LPN_APK_AFTERLABELS = afterLabels;
  /* The same rule as TextScanActivity.lpnWords (keep the two alike): a printed log's LPNs, standing on their own. */
  window.LPN_APK_LPNWORDS = words => { const out = [], clean = s => String(s || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
    for (let i = 0; i < words.length; i++) { let n = clean(words[i]);
      if (n.length >= 4 && n.length < 11 && /^[A-Z]{1,4}[0-9]+$/.test(n) && i + 1 < words.length && /^[0-9]{1,8}$/.test(clean(words[i + 1]))) { n += clean(words[i + 1]); i++; }
      if (/^[A-Z]{1,4}[0-9OIDLSBZ]{8,12}$/.test(n) && n.replace(/[^0-9]/g, "").length >= 6) out.push(n); }
    return out; };
  function liveStart(target) {
    liveRead.added = []; liveRead.recent = []; liveRead.target = target;
    if (mode && mode !== "cmp") setMode("cmp");
    cameraOk().then(() => N().startTextScan({ target })).catch(() => toast("The camera couldn’t start."));
  }
  if (N()) {
    try { N().addListener("textScan", e => liveGot(e && e.value)); N().addListener("textScanUndo", liveUndo);
      N().addListener("textScanClosed", () => { const n = liveRead.added.length; if (typeof cmpMsg === "function") cmpMsg(n ? "Live read added " + n + " LPN" + (n === 1 ? "" : "s") + " to the " + (liveRead.target === "log" ? "log numbers" : "manifest numbers") + ". Check them against the paper copy." : "Live read didn’t add any LPNs."); }); } catch (e) {}
  }
  document.addEventListener("DOMContentLoaded", () => {
    // Take manifest photo: the phone always has a camera (Android's web view doesn't always say it's a touch screen).
    const cam = $("cmpCamBtn"); if (cam && N() && has("manifestPhotos") && has("manifestCheck")) cam.hidden = false;
    const b = $("cmpPhotoBtn"); if (!b || !N() || typeof N().startTextScan !== "function" || !has("manifestPhotos") || !has("manifestCheck")) return;
    const l = document.createElement("button"); l.type = "button"; l.id = "apkLiveRead"; l.textContent = "Live read manifest"; l.onclick = () => liveStart("manifest");
    b.before(l);
    // The same for a printed log (step 1), where the LPNs stand on their own without an "LPN:" label.
    const lp = $("cmpLogPhotoBtn"); if (lp) { const k = document.createElement("button"); k.type = "button"; k.id = "apkLiveLog"; k.textContent = "Live read log"; k.onclick = () => liveStart("log"); lp.after(k); }
  });

  /* Carry on: opening the app with a delivery in progress offers to go straight back to scanning. */
  function carryOn(oldOnly) {
    if (!N() || !has("palletLog") || !rows.length || window.LPN_APK_NATIVESCAN || (typeof scanning !== "undefined" && scanning) || document.querySelector(".apkask") || ($("panel") && !$("panel").hidden)) return;
    // A delivery dated before today was probably left open: carry on with it, or save it and start a new one.
    const d = ($("date") || {}).value || "", today = typeof localToday === "function" ? localToday() : "";
    if (d && today && d < today) {
      const y = new Date(today + "T12:00:00"); y.setDate(y.getDate() - 1);
      const yd = y.getFullYear() + "-" + String(y.getMonth() + 1).padStart(2, "0") + "-" + String(y.getDate()).padStart(2, "0");
      const tr = (($("trailer") || {}).value || "").trim(), when = d === yd ? "yesterday" : (typeof ukDate === "function" ? ukDate(d) : d);
      const go = [];
      if (has("liveScan")) go.push(["Carry on scanning", () => opened({ action: "scan" })]); else go.push(["Carry on", null]);
      go.push(["Save it and start new", oldNew]);
      ask("Still working on " + (tr ? tr + " " : "the delivery ") + "from " + when + "? " + countText() + ".", go);
      return;
    }
    if (oldOnly || !has("liveScan")) return;
    ask("Delivery in progress: " + countText() + ".", [["Carry on scanning", () => opened({ action: "scan" })]]);
  }
  // Save it and start new: if it hasn't been exported, offer Export first (Start new delivery would otherwise only say so).
  function oldNew() {
    const done = typeof exported !== "undefined" && exported && typeof logSig === "function" && exported.sig === logSig();
    const start = () => { if (typeof newAck !== "undefined" && typeof logSig === "function") newAck = logSig(); const b = $("newDel"); if (b) b.click(); };
    if (done) { start(); return; }
    ask("This delivery hasn’t been exported yet.", [["Export it first", () => { if (typeof LPN_APK_EXPORTSHEET === "function") { LPN_APK_MODE && LPN_APK_MODE("log"); LPN_APK_EXPORTSHEET(); } }], ["Save without exporting", start]]);
  }
  window.LPN_APK_CARRYON = carryOn;
  // On opening: with no start menu, Carry on scanning (or the earlier-day question); with the start menu, only the
  // earlier-day question, as the menu already shows the delivery in progress.
  function openCheck() { if (!mode) carryOn(); else if (mode === "menu") carryOn(true); }
  window.LPN_APK_OPENCHECK = openCheck;
  if (N()) window.addEventListener("load", () => setTimeout(() => { try { openCheck(); } catch (e) {} }, 1200));

  /* "26 pallets: 20 BB, 4 FMCG, 2 FPP. 1 damaged." (types with none are left out). */
  function exportSummary() {
    const got = rows.filter(r => !r.ref && !r.fsdu), n = got.length, c = {}, names = { BB: "BB", FMCG: "FMCG", FPP: "FPP", MIXED: "mixed", Mixed: "mixed" };
    got.forEach(r => { c[r.type] = (c[r.type] || 0) + 1; }); // the total: FSDU and refused pallets are said on their own
    const fs = rows.filter(r => !r.ref && r.fsdu).length;
    const parts = Object.keys(c).map(k => c[k] + " " + (names[k] || k));
    const dm = rows.filter(r => r.dmg).length, rf = rows.filter(r => r.ref).length;
    return n + (n === 1 ? " pallet" : " pallets") + (parts.length > 1 ? ": " + parts.join(", ") : parts.length ? ", all " + parts[0].replace(/^\d+ /, "") : "") + "."
      + (fs ? " " + fs + " FSDU." : "") + (dm ? " " + dm + " damaged." : "") + (rf ? " " + rf + " refused." : "");
  }
  window.LPN_APK_EXPSUM = exportSummary;
  /* The count out loud after each pallet, and a word for a warning (Settings › Android app). */
  function sayIt(t) { if (N() && pref("lpnapkspeak", false) && !hushed()) N().speak({ text: t }).catch(() => {}); }
  if (N()) window.addEventListener("load", () => {
    if (typeof window.addValue === "function") { const orig = window.addValue; window.addValue = function () { const was = rows.length, r = orig.apply(this, arguments); const n = rows.length, ex = parseInt(($("expect") || {}).value, 10); sayIt(ex > 0 ? n + " of " + ex : String(n));
      // A longer buzz on every tenth pallet (after the usual short one), to keep count without looking (Settings › Android app).
      if (n > was && Math.floor(n / 10) > Math.floor(was / 10) && pref("lpnapkten", true) && typeof cfg !== "undefined" && cfg.vibrate) setTimeout(() => navigator.vibrate([0, 450]), 220);
      return r; }; }
    // On Export (Excel, Email PDF, Print), with the spoken count on: the totals out loud, to check with hands full.
    // Only when the export goes ahead: not when export.js stops to ask about the expected count (expectCheck).
    document.addEventListener("click", e => { if (!(e.target && e.target.closest && e.target.closest("#dl,#dlMail,#prn")) || !rows.length) return;
      const ex = parseInt(($("expect") || {}).value, 10); let ack = ""; try { ack = expAck; } catch (x) {}
      if (isNaN(ex) || ex === rows.length || ack === ex + ":" + rows.length) sayIt(exportSummary()); }, true);
    const bar = $("chkBar");
    if (bar) new MutationObserver(() => { if (!bar.hidden) { const t = ($("chkTxt") || {}).textContent || ""; sayIt(/already logged/.test(t) ? "Already logged" : /Check /.test(t) ? "Check" : "Add it?"); } }).observe(bar, { attributes: true, attributeFilter: ["hidden"] });
  });

  /* Low battery: at 15% or less, not charging, with pallets not yet exported, offer to export or back up (once per drop). */
  let battWarned = false;
  async function checkBattery() {
    if (!N() || document.visibilityState !== "visible") return;
    let b; try { b = await N().battery(); } catch (e) { return; }
    if (b.charging || b.level > 20) { battWarned = false; return; }
    if (b.level > 15 || battWarned || !has("palletLog") || !rows.length || (exported && exported.sig === logSig())) return;
    battWarned = true;
    ask("Battery at " + b.level + "%. Export or back up the log now, so nothing is lost if the phone runs out.",
      [["Download (Excel)", () => $("dl").click()], ["Back up", () => { if (typeof closeHelp === "function") closeHelp(); openHelp("settings", "Settings"); $("bkDl").click(); }]]);
  }
  window.LPN_APK_BATTERY = checkBattery;
  if (N()) { window.addEventListener("load", () => setTimeout(checkBattery, 3000)); setInterval(checkBattery, 120000); document.addEventListener("visibilitychange", checkBattery); }

  /* A scanner that types into the app (Bluetooth or USB) connecting or dropping off. */
  if (N()) try { N().addListener("scanner", e => {
    if (!has("palletLog")) return;
    toast(e.connected ? "Scanner connected: " + e.name + "." : "Scanner disconnected: " + e.name + ". Scans won’t reach the app until it reconnects.");
    if (!e.connected) sayIt("Scanner disconnected");
  }); } catch (e) {}
  const mb = n => n >= 1048576 ? (n / 1048576).toFixed(1) + " MB" : Math.max(1, Math.round(n / 1024)) + " KB";

  /* The "Continue" shortcut (long-press the app icon) follows the delivery in progress: "Continue: 14 pallets". */
  let contT = 0, contLast = null;
  function syncContinue() {
    if (!N() || typeof rows === "undefined") return;
    const n = has("palletLog") ? rows.length : 0, label = n ? "Continue: " + n + (n === 1 ? " pallet" : " pallets") : "";
    if (label === contLast) return; contLast = label;
    N().setDelivery({ label }).catch(() => {});
  }
  window.LPN_APK_CONTINUE = syncContinue;
  if (N()) window.addEventListener("load", () => {
    syncContinue();
    if (typeof window.save === "function") { const orig = window.save; window.save = function () { const r = orig.apply(this, arguments); clearTimeout(contT); contT = setTimeout(syncContinue, 1000); return r; }; }
  });

  /* Smart glasses: a notification kept up to date with the delivery's count, for glasses that show the phone's
     notifications (RayNeo iO). Off unless switched on in Settings › Android app. */
  let glT = 0, glLast = "start"; // "start": the first sync clears a notification left from before the app was closed
  function glassesMsg() {
    const n = rows.length, t = typeCounts(), ex = parseInt(($("expect") || {}).value, 10);
    const title = ex > 0 ? n + " of " + ex + " pallets" + (n < ex ? " · " + (ex - n) + " to go" : n === ex ? " · all here" : " · " + (n - ex) + " over") : n + (n === 1 ? " pallet" : " pallets");
    const parts = TYPES.filter(k => t.c[k]).map(k => k + " " + t.c[k]);
    if (t.fsdu) parts.push("FSDU " + t.fsdu); if (t.refused) parts.push(t.refused + " refused");
    const last = rows[n - 1]; if (last) parts.push("Last " + last.lpn);
    return { title, text: parts.join(" · "), max: ex > 0 ? ex : 0, now: n };
  }
  function syncGlasses() {
    if (!N() || typeof N().glasses !== "function") return;
    const on = pref("lpnapkglasses", false) && has("palletLog") && rows.length > 0;
    if (!on) { if (glLast) { glLast = ""; N().glasses({ off: true }).catch(() => {}); } return; }
    const m = glassesMsg(), key = m.title + "|" + m.text;
    if (key === glLast) return; glLast = key;
    N().glasses(m).catch(() => {});
  }
  window.LPN_APK_GLASSES = syncGlasses;
  if (N()) window.addEventListener("load", () => {
    syncGlasses();
    if (typeof window.save === "function") { const orig = window.save; window.save = function () { const r = orig.apply(this, arguments); clearTimeout(glT); glT = setTimeout(syncGlasses, 300); return r; }; }
    const ex = $("expect"); if (ex) ex.addEventListener("input", () => { clearTimeout(glT); glT = setTimeout(syncGlasses, 300); });
  });

  /* Send counts to glasses (the owner asked for this to stay in every version): off unless switched on in
     Settings › Android app. After any pallet is added, changed or removed, and when a delivery is finished with
     Start new delivery, it sends the companion app a broadcast with only the total and the count for each type
     (the same counts as the app's totals: FSDU and refused pallets aren't in them). Nothing else changes. */
  const gcSig = list => JSON.stringify(list.map(r => [r.lpn, r.type, r.fsdu ? 1 : 0, r.ref ? 1 : 0, r.dmg ? 1 : 0, r.desc || ""]));
  function gcSend(list, finished) {
    if (!N() || typeof N().glassesCounts !== "function") return;
    const t = typeCounts(list), counts = {};
    TYPES.forEach(k => { if (t.c[k]) counts[k] = t.c[k]; });
    N().glassesCounts({ total: t.total, counts: JSON.stringify(counts), finished: !!finished }).catch(() => {});
  }
  if (N()) window.addEventListener("load", () => {
    if (typeof window.save !== "function") return;
    let prev = rows.slice(), prevSig = gcSig(prev);
    const orig = window.save;
    window.save = function () {
      const r = orig.apply(this, arguments);
      try {
        const sig = gcSig(rows);
        if (sig !== prevSig && pref("lpnapkglasscounts", false) && has("palletLog")) {
          const h = typeof hist !== "undefined" && hist[0], done = !rows.length && prev.length && h && Array.isArray(h.rows) && gcSig(h.rows) === prevSig;
          gcSend(done ? prev : rows, done);
        }
        prev = rows.slice(); prevSig = sig;
      } catch (e) {}
      return r;
    };
  });

  /* Volume-down: starts Live scan, or stops it. On unless switched off in Settings, and only with Live scan on. */
  const volOn = () => { try { return localStorage.getItem("lpnapkvol") !== "off"; } catch (e) { return true; } };
  function syncVol() { if (N()) N().setVolumeScan({ on: volOn() && has("liveScan") && has("palletLog") }).catch(() => {}); }
  if (N()) {
    window.addEventListener("load", syncVol);
    window.addEventListener("load", followFont);
    try { N().addListener("volumeDown", () => {
      const main = document.querySelector("main"); if (main && main.inert) return; // a panel or box is open
      if (typeof scanning !== "undefined" && scanning && typeof stopScan === "function") { stopScan(); return; }
      opened({ action: "scan" });
    }); } catch (e) {}
  }

  /* Text size: follows the phone's when that changes (Large or Extra large for big text), and can still be changed in Settings. */
  async function followFont() {
    if (!N() || typeof cfg === "undefined") return;
    let scale = 1; try { scale = Number((await N().fontScale()).scale) || 1; } catch (e) { return; }
    const key = String(Math.round(scale * 100)); let last = null; try { last = localStorage.getItem("lpnapkfont"); } catch (e) {}
    if (last === key) return; // the phone's setting hasn't changed: leave whatever was chosen in Settings
    try { localStorage.setItem("lpnapkfont", key); } catch (e) {}
    const size = scale >= 1.3 ? "1.25" : scale >= 1.12 ? "1.12" : "1";
    if (last === null && size === "1") return; // first open at normal size: nothing to change
    if (cfg.size !== size) { cfg.size = size; saveCfg(); applyCfg(); }
  }
  window.LPN_APK_FONT = followFont;

  /* Exported files: what the app saved in Documents › LPN Pallet Log, newest first, to open, share or print again. */
  async function showFiles() {
    if (typeof HELP === "undefined") return;
    HELP.apkfiles = '<p class="note">Files this app saved in <b>Documents › LPN Pallet Log</b>, newest first. They stay on this phone until deleted: files more than 60 days old can be cleared out here.</p><div id="apkFiles"><p class="note">Looking…</p></div><div class="msg" id="apkFilesMsg" role="status" aria-live="polite"></div>';
    if (typeof closeHelp === "function") closeHelp();
    openHelp("apkfiles", "Exported files");
    const box = $("apkFiles"), msg = t => { $("apkFilesMsg").textContent = t; };
    let files = [];
    try { files = ((await P().Filesystem.readdir({ path: "LPN Pallet Log", directory: "DOCUMENTS" })).files || []).filter(f => f.type !== "directory"); } catch (e) {}
    files.sort((a, b) => (b.mtime || 0) - (a.mtime || 0));
    box.innerHTML = "";
    if (!files.length) { box.innerHTML = '<p class="note">No exported files yet. Files appear here after Download (Excel), Email PDF or saving a backup.</p>'; return; }
    const when = t => { if (!t) return ""; const d = new Date(Number(t)); return (typeof ukDate === "function" ? ukDate(d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0")) : d.toDateString()) + " " + String(d.getHours()).padStart(2, "0") + ":" + String(d.getMinutes()).padStart(2, "0"); };
    const kb = n => n > 1048576 ? (n / 1048576).toFixed(1) + " MB" : Math.max(1, Math.round(n / 1024)) + " KB";
    // Files more than 60 days old can be cleared out together (the newest backup is always kept).
    const old = oldFiles(files);
    if (old.length) {
      const bar = document.createElement("div"); bar.className = "apkoldbar"; bar.id = "apkOldBar";
      const p = document.createElement("p"); p.textContent = old.length + (old.length === 1 ? " file is" : " files are") + " more than 60 days old (" + kb(old.reduce((a, f) => a + (f.size || 0), 0)) + ")."; bar.appendChild(p);
      const b = document.createElement("button"); b.type = "button"; b.id = "apkOldDel"; b.textContent = "Delete old files"; bar.appendChild(b);
      b.onclick = () => ask("Delete " + old.length + " exported " + (old.length === 1 ? "file" : "files") + " more than 60 days old? They can’t be got back. Your newest backup is kept.", [["Delete", async () => {
        let n = 0; for (const f of old) { try { await P().Filesystem.deleteFile({ path: "LPN Pallet Log/" + f.name, directory: "DOCUMENTS" }); n++; } catch (e) {} }
        await showFiles(); $("apkFilesMsg").textContent = "Deleted " + n + " old " + (n === 1 ? "file" : "files") + (n < old.length ? "; " + (old.length - n) + " couldn’t be deleted" : "") + ".";
      }]]);
      box.appendChild(bar);
    }
    const ul = document.createElement("ul"); ul.className = "apkfiles";
    files.slice(0, 100).forEach(f => {
      const li = document.createElement("li");
      const t = document.createElement("p"); t.className = "apkfname"; t.textContent = f.name; li.appendChild(t);
      const d = document.createElement("p"); d.className = "note"; d.textContent = [when(f.mtime), f.size ? kb(f.size) : ""].filter(Boolean).join(" · "); li.appendChild(d);
      const row = document.createElement("div"); row.className = "row";
      const btn = (label, fn) => { const b = document.createElement("button"); b.type = "button"; b.textContent = label; b.setAttribute("aria-label", label + " " + f.name); b.onclick = () => fn().catch(e => msg(((e && e.message) || "That didn’t work") + ".")); row.appendChild(b); };
      btn("Open", async () => { msg(""); await N().openFile({ name: f.name }); });
      btn("Share", async () => { msg(""); try { await P().Share.share({ title: f.name, files: [f.uri], dialogTitle: "Send " + f.name }); } catch (e) { if (!cancelled(e)) throw e; } });
      btn("Save to…", async () => { msg(""); const r = await P().Filesystem.readFile({ path: "LPN Pallet Log/" + f.name, directory: "DOCUMENTS" }); await saveTo(r.data, f.name); });
      if (/\.pdf$/i.test(f.name)) btn("Print", async () => { msg(""); const r = await P().Filesystem.readFile({ path: "LPN Pallet Log/" + f.name, directory: "DOCUMENTS" }); await N().printPdf({ data: r.data, name: f.name.replace(/\.pdf$/i, "") }); });
      li.appendChild(row); ul.appendChild(li);
    });
    box.appendChild(ul);
  }
  window.LPN_APK_FILES = showFiles;
  const OLD_DAYS = 60;
  function oldFiles(files) {
    const cut = Date.now() - OLD_DAYS * 864e5;
    const backups = files.filter(f => /^lpn-backup-.*\.json$/i.test(f.name)).sort((a, b) => (b.mtime || 0) - (a.mtime || 0));
    const keep = backups[0] && backups[0].name;
    return files.filter(f => f.mtime && Number(f.mtime) < cut && f.name !== keep);
  }
  /* Once a month at most, when 5 or more exported files are over 60 days old, the app offers to show them (nothing is
     deleted without the Delete button and its question in Exported files). */
  async function offerOld() {
    try {
      if (!P() || !P().Filesystem || document.hidden || document.querySelector(".apkask")) return;
      const last = +(localStorage.getItem("lpnapkoldask") || 0); if (Date.now() - last < 30 * 864e5) return;
      const files = ((await P().Filesystem.readdir({ path: "LPN Pallet Log", directory: "DOCUMENTS" })).files || []).filter(f => f.type !== "directory");
      const old = oldFiles(files); if (old.length < 5 || document.querySelector(".apkask")) return;
      localStorage.setItem("lpnapkoldask", String(Date.now()));
      ask(old.length + " exported files are more than 60 days old. Look at them and clear them out to free space?", [["Show them", () => showFiles()]]);
    } catch (e) {}
  }
  window.LPN_APK_OFFEROLD = offerOld;
  if (P()) window.addEventListener("load", () => setTimeout(offerOld, 15000));
  if (P()) {
    const h = $("histBtn");
    if (h && !$("apkFilesBtn")) { const b = document.createElement("button"); b.type = "button"; b.id = "apkFilesBtn"; b.textContent = "Exported files"; b.onclick = () => showFiles(); h.after(b); }
  }

  /* The camera: before Android first asks, a line saying what it's for. */
  const explained = () => { try { return localStorage.getItem("lpnapkcam") === "1"; } catch (e) { return false; } };
  async function cameraOk() {
    if (!N() || explained()) return true;
    try { if ((await N().cameraAllowed()).allowed) { localStorage.setItem("lpnapkcam", "1"); return true; } } catch (e) { return true; }
    await new Promise(res => ask("LPN Pallet Log uses the camera to scan pallet barcodes and to take photos of labels and manifests. Android will ask you to allow it next.", [["Continue", res]], true));
    try { localStorage.setItem("lpnapkcam", "1"); } catch (e) {}
    return true;
  }
  if (N() && navigator.mediaDevices && navigator.mediaDevices.getUserMedia) {
    const gum = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    navigator.mediaDevices.getUserMedia = async c => { if (c && c.video) await cameraOk(); return gum(c); };
  }
  if (N()) document.addEventListener("click", e => {
    const b = e.target && e.target.closest && e.target.closest("#photo");
    if (!b || explained()) return;
    e.preventDefault(); e.stopImmediatePropagation();
    cameraOk().then(() => b.click());
  }, true);
})();
