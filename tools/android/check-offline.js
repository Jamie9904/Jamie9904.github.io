/*
  Offline Android app, step 3: checks tools/android/www in a browser with the internet blocked, before it goes into the APK.
  Run after build-www.js: node tools/android/check-offline.js
  Android's file saving and share menu are stood in for, so the checks see what the app hands to them.
*/
const fs = require("fs");
const path = require("path");
const http = require("http");
const WWW = path.join(__dirname, "www");
const OCR = path.join(__dirname, "..", "ocr-check");
const GH = !!process.env.GITHUB_ACTIONS;
const { readJs, load, score } = require(path.join(OCR, "check.js"));
let passed = 0, failed = 0;
const check = (name, ok, info) => { if (ok) { passed++; console.log("  ok    " + name); } else { failed++; console.log((GH ? "::error title=Offline app check::" : "  FAIL  ") + name + (info === undefined ? "" : "  (" + JSON.stringify(info).slice(0, 400) + ")")); } };
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".json": "application/json", ".png": "image/png", ".jpg": "image/jpeg", ".svg": "image/svg+xml", ".woff2": "font/woff2", ".mp4": "video/mp4", ".wasm": "application/wasm", ".webmanifest": "application/manifest+json" };

(async () => {
  const srv = http.createServer((q, r) => {
    const p = decodeURIComponent(q.url.split("?")[0]), f = path.join(WWW, p === "/" ? "index.html" : p);
    if (!f.startsWith(WWW) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); return r.end(); }
    r.writeHead(200, { "Content-Type": TYPES[path.extname(f)] || "application/octet-stream" }); fs.createReadStream(f).pipe(r);
  }).listen(0, "127.0.0.1");
  await new Promise(r => srv.on("listening", r));
  const { chromium } = require("playwright");
  const b = await chromium.launch({ args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"] }), ctx = await b.newContext({ serviceWorkers: "block", viewport: { width: 390, height: 844 }, colorScheme: "dark" }); // a phone in dark mode (Follow phone is on by default)
  const outside = [];
  await ctx.route("**/*", r => { const u = new URL(r.request().url()); if (u.hostname === "127.0.0.1" || /^(data|blob):/.test(u.protocol)) return r.continue(); outside.push(u.href); return r.abort(); });
  const page = await ctx.newPage(), errors = [];
  page.on("pageerror", e => errors.push(e.message));
  page.on("console", m => { if (m.type() === "error" && !/Failed to load resource/.test(m.text())) errors.push(m.text()); });
  // Stand-ins for the Android app's file saving and share menu.
  await page.addInitScript(() => {
    try { localStorage.setItem("lpninstallshown", "1"); localStorage.setItem("lpnmigtest", "from before"); localStorage.setItem("lpnapkintro", "seen"); } catch (e) {}
    // The app's own storage (native/LpnStore.java), standing in for the phone's.
    window.__realLS = window.localStorage; const m = new Map(); let mig = false;
    window.LpnStore = { get: k => m.has(k) ? m.get(k) : null, set: (k, v) => { m.set(k, v); return true; }, remove: k => { m.delete(k); }, clear: () => m.clear(),
      keys: () => JSON.stringify([...m.keys()]), size: () => [...m].reduce((n, [k, v]) => n + k.length + v.length, 0), migrated: () => mig, markMigrated: () => { mig = true; }, _map: m };
    window.__fs = []; window.__share = [];
    window.Capacitor = { isNativePlatform: () => true, Plugins: {
      Filesystem: { writeFile: async o => { window.__fs.push({ path: o.path, directory: o.directory, size: o.data.length, head: o.data.slice(0, 8) }); return { uri: "file:///data/" + o.directory + "/" + o.path }; } },
      Share: { share: async o => { window.__share.push(o); } },
      // The app's own Android helpers (tools/android/native) and Capacitor's App plugin.
      LpnNative: { calls: [], pending: null, listeners: {},
        decodeBarcodes: async o => { window.Capacitor.Plugins.LpnNative.calls.push(["decode", o.data.slice(0, 4), o.data.length]); return { barcodes: window.__codes || [] }; },
        keepAwake: async o => { window.Capacitor.Plugins.LpnNative.calls.push(["awake", o.on]); },
        printPdf: async o => { window.Capacitor.Plugins.LpnNative.calls.push(["print", o.name, o.data.slice(0, 5)]); },
        setVolumeScan: async o => { window.Capacitor.Plugins.LpnNative.calls.push(["vol", o.on]); },
        cameraAllowed: async () => ({ allowed: window.__camAllowed !== false }),
        openFile: async o => { window.Capacitor.Plugins.LpnNative.calls.push(["open", o.name]); },
        allowExit: async o => { window.Capacitor.Plugins.LpnNative.calls.push(["exit", o.ms]); },
        saveAs: async o => { window.Capacitor.Plugins.LpnNative.calls.push(["saveAs", o.name, o.mime, o.data.slice(0, 5)]); return { saved: true }; },
        setDelivery: async o => { window.Capacitor.Plugins.LpnNative.calls.push(["delivery", o.label]); },
        startScanner: async () => { window.Capacitor.Plugins.LpnNative.calls.push(["scanner"]); },
        scanStatus: async o => { window.Capacitor.Plugins.LpnNative.calls.push(["status", o.text, !!o.close, o.flash]); },
        setBars: async o => { window.Capacitor.Plugins.LpnNative.calls.push(["bars", o.colour, o.light]); },
        tap: async () => { window.Capacitor.Plugins.LpnNative.calls.push(["tap"]); },
        speak: async o => { window.Capacitor.Plugins.LpnNative.calls.push(["speak", o.text]); },
        battery: async () => window.__batt || { level: 80, charging: false },
        phoneColours: async () => ({ available: true, bg: "#1a1c1e", ac: "#9ecaff" }),
        scanners: async () => ({ names: [] }),
        notify: async o => { window.Capacitor.Plugins.LpnNative.calls.push(["notify", o.title, o.text]); return { shown: true }; },
        glassesCounts: async o => { window.Capacitor.Plugins.LpnNative.calls.push(["glassCounts", JSON.stringify(o)]); },
        glasses: async o => { window.Capacitor.Plugins.LpnNative.calls.push(o.off ? ["glasses", "off"] : ["glasses", o.title, o.text, o.max, o.now]); return { shown: !o.off }; },
        askNotify: async () => { window.Capacitor.Plugins.LpnNative.calls.push(["askNotify"]); return { asked: true }; },
        startTextScan: async o => { window.Capacitor.Plugins.LpnNative.calls.push(["textScan", (o || {}).target]); },
        textScanStatus: async o => { window.Capacitor.Plugins.LpnNative.calls.push(["textStatus", o.text, o.flash, o.recent, o.canUndo, o.forget]); },
        ringer: async () => ({ silent: !!window.__silent }),
        setHandheld: async o => { window.Capacitor.Plugins.LpnNative.calls.push(["hand", o.on]); },
        readText: async o => { window.Capacitor.Plugins.LpnNative.calls.push(["readText", o.data.length > 100]); if (!window.__ocrStub) throw new Error("no reader here"); return window.__ocrStub(o); },
        pickFolder: async () => ({ picked: true, uri: "content://tree/drive", name: "Drive" }),
        saveToFolder: async o => { window.Capacitor.Plugins.LpnNative.calls.push(["folder", o.uri, o.name, o.mime]); return { saved: true, folder: "Drive" }; },
        vibrate: async o => { window.Capacitor.Plugins.LpnNative.calls.push(["vib", o.pattern.join(",")]); },
        takePending: async () => { const N = window.Capacitor.Plugins.LpnNative, r = N.pending || {}; N.pending = null; return r; },
        addListener: (ev, fn) => { window.Capacitor.Plugins.LpnNative.listeners[ev] = fn; return { remove() {} }; } },
      App: { exited: 0, back: null, addListener: (ev, fn) => { if (ev === "backButton") window.Capacitor.Plugins.App.back = fn; return { remove() {} }; },
        getInfo: async () => ({ version: "Android APK build 9", build: "60" }), exitApp: () => { window.Capacitor.Plugins.App.exited++; } } } };
    window.__fsData = {};
    window.Capacitor.Plugins.Filesystem.readdir = async o => ({ files: window.__dir || [] });
    window.Capacitor.Plugins.Filesystem.readFile = async o => ({ data: "JVBERi0xLjM=" });
    const w = window.Capacitor.Plugins.Filesystem.writeFile; window.Capacitor.Plugins.Filesystem.writeFile = async o => { window.__fsData[o.path] = o.data; return w(o); };
  });
  await page.goto("http://127.0.0.1:" + srv.address().port + "/index.html"); await page.waitForTimeout(800);
  console.log("Offline Android app");

  let s = await page.evaluate(() => ({ apk: window.LPN_APK === true, report: (() => { const e = document.getElementById("btnReport"); return !!e && !e.hidden && e.getClientRects().length > 0; })(),
    sw: !!(navigator.serviceWorker && navigator.serviceWorker.controller), feats: { report: feat("report"), shareApp: feat("shareApp") } }));
  check("opens with no internet, as the Android copy", s.apk && !s.sw, s);
  check("Report a problem and Share this app are switched off", !s.report && s.feats.report === false && s.feats.shareApp === false, s);
  s = await page.evaluate(src => { const w = {}; new Function("window", src)(w); const want = w.LPN_CONFIG.features; return Object.keys(want).filter(k => feat(k) !== want[k]); }, fs.readFileSync(path.join(__dirname, "config.js"), "utf8"));
  check("uses the Android app's own settings (tools/android/config.js), not the website's", s.length === 0, s);
  // The start menu: Log pallets and Manifest check are separate pages; ‹ Menu and Back go back to the menu.
  s = await page.evaluate(async () => { const wait = ms => new Promise(r => setTimeout(r, ms)), shown = () => ["apkMenu", "apkBar", "delCard", "entryCard", "logCard", "cmpCard"].filter(i => { const e = document.getElementById(i); return e && e.getClientRects().length > 0; }).join(",");
    const N = window.Capacitor.Plugins.LpnNative, out = { start: LPN_APK_MODE() + ":" + shown() };
    rows = [{ lpn: "VLT004040265", type: "BB", fsdu: false }]; save(); render(); LPN_APK_MODE("menu"); out.menuText = document.getElementById("apkGoLogT").textContent; out.carry = !document.getElementById("apkCarry").hidden;
    document.getElementById("apkGoLog").click(); await wait(50); out.log = LPN_APK_MODE() + ":" + shown(); out.entryUsable = !document.querySelector(".card.entry").inert;
    document.getElementById("apkBack").click(); await wait(50); document.getElementById("apkGoCmp").click(); await wait(50);
    out.cmp = LPN_APK_MODE() + ":" + shown() + ":" + !document.getElementById("cmpBody").hidden;
    document.getElementById("cmpToggle").click(); await wait(50); out.stays = !document.getElementById("cmpBody").hidden;
    N.listeners.back(); await wait(50); out.back = LPN_APK_MODE();
    document.getElementById("apkGoLog").click(); await wait(50); out.logAfterCmp = !document.body.classList.contains("cmpfocus") && document.getElementById("cmpBody").hidden;
    rows = []; save(); render(); return out; });
  check("the app opens on a menu (Log pallets or Manifest check) with nothing else on the page", s.start === "menu:apkMenu", s);
  check("the menu shows a delivery in progress, with Carry on scanning", s.menuText === "Delivery in progress: 1 pallet." && s.carry, s);
  check("Log pallets opens the log on its own page (no Manifest check, the delivery details behind ⋮), with a back arrow at the top", s.log === "log:apkBar,entryCard,logCard" && s.entryUsable && s.logAfterCmp, s);
  check("Manifest check opens on its own page, open, and its heading doesn't fold it away; Back goes to the menu", s.cmp === "cmp:apkBar,cmpCard:true" && s.stays && s.back === "menu", s);
  // A professional app's frame: the ⋮ menu, About with the licences, the first-install introduction.
  s = await page.evaluate(async () => { const wait = ms => new Promise(r => setTimeout(r, ms)), N = window.Capacitor.Plugins.LpnNative, out = {};
    out.side = getComputedStyle(document.getElementById("side")).display; const mb = document.getElementById("apkMoreBtn"); out.btn = !!mb && mb.getClientRects().length > 0;
    mb.click(); await wait(50); out.items = [...document.querySelectorAll("#apkMore button")].map(b => b.textContent).join(",");
    N.listeners.back(); await wait(30); out.backCloses = !document.getElementById("apkMore");
    mb.click(); await wait(30); [...document.querySelectorAll("#apkMore button")].find(b => b.textContent === "About").click(); await wait(100);
    out.about = document.getElementById("panelTitle").textContent + ":" + /Everything stays on this phone/.test(document.getElementById("panelBody").textContent) + ":" + document.querySelectorAll("#panelBody li").length; closeHelp();
    mb.click(); await wait(30); [...document.querySelectorAll("#apkMore button")].find(b => b.textContent === "Settings").click(); await wait(100); out.settings = document.getElementById("panelTitle").textContent; closeHelp();
    LPN_APK_INTRO(); await wait(50); const d = document.getElementById("apkIntro"); out.cards = d ? d.querySelectorAll(".cd").length : 0;
    const sc = d.querySelector(".cards"); sc.scrollLeft = sc.clientWidth * 2; sc.dispatchEvent(new Event("scroll")); await wait(80); out.last = document.getElementById("apkIntroNext").textContent;
    N.listeners.back(); await wait(30); out.introGone = !document.getElementById("apkIntro") && localStorage.getItem("lpnapkintro") === "seen";
    return out; });
  check("an app bar with a ⋮ menu (Settings, Exported files, About; no Guide or Changelog) instead of the three buttons; Back closes it", s.side === "none" && s.btn && s.items === "Settings,Exported files,About" && s.backCloses && s.settings === "Settings", s);
  check("About shows the version, that data stays on the phone, and the open-source parts with their licences", /^About:true:(9|1\d)$/.test(s.about), s);
  check("a first install gets a three-card introduction ending in Get started; Back (or Skip) closes it for good", s.cards === 3 && s.last === "Get started" && s.introGone, s);
  // Progress with Cancel while photos are read, and a notification when it finishes in the background.
  s = await page.evaluate(async () => { const wait = ms => new Promise(r => setTimeout(r, ms)), N = window.Capacitor.Plugins.LpnNative, out = {}; N.calls = []; LPN_APK_MODE("cmp");
    try { localStorage.removeItem("lpnapknotify"); } catch (e) {}
    const msg = document.getElementById("cmpMsg"); msg.textContent = "Reading photo 2 of 4…"; await wait(50);
    const p = document.getElementById("apkProg"); out.shown = p ? p.querySelector("span").textContent + ":" + p.querySelector(".bar i").style.transform : "";
    out.asked = N.calls.filter(c => c[0] === "askNotify").length;
    document.getElementById("apkProgStop").click(); out.stopped = await readPhoto(new File([new Uint8Array(4)], "x.jpg", { type: "image/jpeg" })).then(() => "read", e => String(e.message));
    Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "hidden" });
    msg.textContent = "Read 1 of 4 photos and found 3 LPNs."; await wait(50); delete document.visibilityState;
    out.gone = !document.getElementById("apkProg"); out.note = N.calls.filter(c => c[0] === "notify").map(c => c[1]).join();
    out.after = await Promise.race([readPhoto(new File([new Uint8Array(4)], "x.jpg", { type: "image/jpeg" })).then(() => "read", e => String(e.message)), wait(400).then(() => "running")]);
    msg.textContent = ""; LPN_APK_MODE("log"); return out; });
  check("reading photos shows a progress bar (photo 2 of 4) with Cancel, which skips the photos not started yet", s.shown === "Reading photo 2 of 4:scaleX(0.375)" && /Cancel/.test(s.stopped) && s.gone && !/Cancel/.test(s.after), s);
  check("a notification says when photo reading finishes in the background (Android asks once, when photos are first read)", s.note === "Photo reading stopped" && s.asked === 1, s);
  // Finishing touches: the Saved tick, the friendly error screen, messages at the bottom, Next in Delivery.
  s = await page.evaluate(async () => { const wait = ms => new Promise(r => setTimeout(r, ms)), out = {};
    LPN_APK_MODE("log"); document.querySelectorAll(".apkask").forEach(a => a.remove()); save(); out.tick = !!document.querySelector("#apkSavedTick.on");
    LPN_APK_OOPS("check"); await wait(30); const a = document.querySelector(".apkask"); out.oops = a ? a.querySelector(".apkasktitle").textContent + "|" + [...a.querySelectorAll("button")].map(b => b.textContent).join(",") : ""; if (a) a.remove();
    LPN_APK_MODE("menu"); document.getElementById("msg").textContent = "Copied VLT004040265."; await wait(50); out.toast = (document.getElementById("apkToast") || {}).textContent;
    LPN_APK_MODE("log"); LPN_APK_DELDETAILS(true); document.getElementById("msg").textContent = ""; const r = document.getElementById("recv"); r.focus(); r.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
    out.next = document.activeElement.id + ":" + r.getAttribute("enterkeyhint") + ":" + document.getElementById("notes").getAttribute("enterkeyhint") + ":" + r.getAttribute("autocapitalize");
    document.activeElement.blur(); LPN_APK_DELDETAILS(false); LPN_APK_MODE("menu"); return out; });
  check("a ✓ Saved tick shows in the page's bar after each change", s.tick, s);
  check("if something goes wrong, a plain message says the log is safe, with Try again and Save problem report", s.oops === "Something went wrong. Your log is safe on this phone.|Try again,Save problem report,Cancel", s);
  check("a status message that can't be seen where it normally shows (here on the menu) also shows at the bottom", s.toast === "Copied VLT004040265.", s);
  check("in Delivery, Next on the keyboard goes to the next box, and names start with a capital", s.next === "expect:next:done:words", s);
  // Silent mode: scan sounds and the spoken count stay quiet, the buzz stays.
  s = await page.evaluate(async () => { const N = window.Capacitor.Plugins.LpnNative, out = {}; let osc = 0;
    const AC = window.AudioContext; window.AudioContext = function () { return { state: "running", currentTime: 0, resume() {}, destination: {}, createOscillator() { osc++; return { type: "", frequency: {}, connect() {}, start() {}, stop() {} }; }, createGain() { return { gain: {}, connect() {} }; } }; };
    const was = { sound: cfg.sound, vib: cfg.vibrate }; cfg.sound = true; cfg.vibrate = true; actx = null; localStorage.setItem("lpnapkspeak", "on");
    N.listeners.ringer({ silent: true }); N.calls = []; sfx("ok"); out.silent = osc + ":" + N.calls.filter(c => c[0] === "vib").length;
    N.listeners.ringer({ silent: false }); osc = 0; actx = null; sfx("ok"); out.loud = osc;
    N.listeners.ringer({ silent: true }); localStorage.setItem("lpnapkquiet", "off"); osc = 0; actx = null; sfx("ok"); out.optOut = osc;
    localStorage.removeItem("lpnapkquiet"); localStorage.removeItem("lpnapkspeak"); N.listeners.ringer({ silent: false });
    window.AudioContext = AC; actx = null; cfg.sound = was.sound; cfg.vibrate = was.vib; return out; });
  check("with the phone on silent, vibrate or Do Not Disturb a scan only buzzes (sound back when it isn't; Settings can turn this off)", s.silent === "0:1" && s.loud === 1 && s.optOut === 1, s);
  // Live read manifest: numbers after "LPN:" read by the camera go into the manifest numbers, tidied and checked.
  s = await page.evaluate(async () => { const N = window.Capacitor.Plugins.LpnNative, L = LPN_APK_LIVEREAD, box = document.getElementById("cmpNums"), pf = document.getElementById("cmpPfx"), out = {};
    const st = () => { const c = N.calls.filter(x => x[0] === "textStatus").pop(); return c ? c[1] + "|" + c[2] + "|" + c[4] + (c[5] ? "|forget " + c[5] : "") : ""; };
    localStorage.setItem("lpnapkcam", "1"); LPN_APK_MODE("menu"); box.value = "QUB001899182"; pf.value = ""; const b = document.getElementById("apkLiveRead"); N.calls = [];
    out.btn = !!b && (b.getAttribute("aria-label") || b.textContent); b.click(); await new Promise(r => setTimeout(r, 30)); out.started = N.calls.some(c => c[0] === "textScan" && c[1] === "manifest") && LPN_APK_MODE() === "cmp";
    out.vis = b.getClientRects().length > 0;
    N.listeners.textScan({ value: "VLT004040265" }); out.add = st();
    N.listeners.textScan({ value: "VLTOO4040273" }); out.fix = box.value.split("\n").pop();
    N.listeners.textScan({ value: "QUB001899182" }); out.dup = st();
    pf.value = "QUB, VLT"; N.listeners.textScan({ value: "RUN001832813" }); out.skip = st(); pf.value = "";
    N.listeners.textScan({ value: "PO12345678" }); out.notLpn = box.value.split("\n").length;
    N.listeners.textScanUndo(); out.undo = st() + "|" + box.value.replace(/\n/g, ",");
    N.listeners.textScanClosed(); out.closed = document.getElementById("cmpMsg").textContent;
    out.rule = JSON.stringify(LPN_APK_AFTERLABELS(["Item", "LPN:", "VLT004040265", "Qty", "LPN", "QUB00191", "1625", "LPN:", "PO", "1", "Ref", "VLT004040999", "LPN:RUN001832813"]));
    box.value = ""; LPN_APK_MODE("log"); return out; });
  check("Live read manifest (in the Manifest check) opens the camera's text reader on the Manifest check's page", /^Live read: the manifest, move down the page$/.test(s.btn) && s.started && s.vis, s);
  check("a number read after “LPN:” is added to the manifest numbers with a green flash, tidied like photos (O read for 0)", s.add === "Added VLT004040265. 2 in the manifest list.|ok|true" && s.fix === "VLT004040273", s);
  check("one already listed isn't added twice; one with a prefix not in the list is skipped (orange); a non-LPN is left out", /^QUB001899182 is already in the list\./.test(s.dup) && /^RUN001832813 skipped: its prefix isn't in your prefix list\..*\|warn\|true$/.test(s.skip) && s.notLpn === 3, s);
  check("Remove last takes the last one added back out (and lets it be read again); closing says how many were added", s.undo === "Removed VLT004040273. 2 in the manifest list.||true|forget VLT004040273|QUB001899182,VLT004040265" && /Live read added 1 LPN/.test(s.closed), s);
  check("only numbers straight after an “LPN” label are taken, with a number read with a gap joined", s.rule === '["VLT004040265","QUB001911625","RUN001832813"]', s.rule);
  s = await page.evaluate(() => { LPN_APK_MODE("cmp"); const b = document.getElementById("cmpCamBtn"), out = !b.hidden && b.getClientRects().length > 0; LPN_APK_MODE("log"); return out; });
  check("Take manifest photo is always there in the Android app (the phone has a camera)", s === true, s);
  // A live read that doesn't match the page's pattern (a digit too many, seen on the user's photos) isn't added.
  s = await page.evaluate(() => { const T = LPN_APK_LIVETIDY, h = ["VLT004040265", "VLT004040273"]; document.getElementById("cmpPfx").value = "";
    return JSON.stringify({ extra: T("VLT0040440278", h, true), ok: T("VLT004040278", h, true), first: T("VLT004040265", [], true), po: T("PO12345678", h, true) }); });
  check("a live read with a digit more than the other numbers with its prefix is held back to check, not added", s === '{"extra":{"odd":"VLT0040440278"},"ok":{"lpn":"VLT004040278"},"first":{"lpn":"VLT004040265"},"po":{}}', s);
  // Live read log: a printed log's LPNs (no "LPN:" label) go into the log numbers.
  s = await page.evaluate(async () => { const N = window.Capacitor.Plugins.LpnNative, box = document.getElementById("cmpLogNums"), out = {};
    const st = () => { const c = N.calls.filter(x => x[0] === "textStatus").pop(); return c ? c[1] + "|" + c[2] : ""; };
    LPN_APK_MODE("menu"); box.value = ""; document.getElementById("cmpNums").value = ""; document.getElementById("cmpPfx").value = ""; N.calls = [];
    const k = document.getElementById("apkLiveLog"); out.btn = !!k && k.textContent + ":" + (k.previousElementSibling || {}).id; k.click(); await new Promise(r => setTimeout(r, 30));
    out.started = N.calls.some(c => c[0] === "textScan" && c[1] === "log") && LPN_APK_MODE() === "cmp";
    N.listeners.textScan({ value: "VLT004040265" }); out.add = st(); N.listeners.textScan({ value: "PO12345678" }); N.listeners.textScan({ value: "QUB001899182" });
    out.box = box.value.replace(/\n/g, ","); out.manifest = document.getElementById("cmpNums").value;
    N.listeners.textScanClosed(); out.closed = document.getElementById("cmpMsg").textContent;
    out.rule = JSON.stringify(LPN_APK_LPNWORDS(["1", "VLT004040265", "BB", "QUB00191", "1625", "PO", "12345678", "Tel", "01234567890", "No", "LPN", "1", "12/11/2026"]));
    box.value = ""; LPN_APK_MODE("log"); return out; });
  check("Live read log (in step 1, after Photo of printed log) reads a printed log's LPNs into the log numbers, not the manifest", s.btn === "Live read log:cmpLogPhotoBtn" && s.started && s.add === "Added VLT004040265. 1 in the log numbers.|ok" && s.box === "VLT004040265,QUB001899182" && s.manifest === "" && /2 LPNs to the log numbers/.test(s.closed), s);
  check("on a printed log any LPN-shaped number is taken (a number read with a gap joined), but not order, phone or date numbers", s.rule === '["VLT004040265","QUB001911625"]', s.rule);
  // Live read shows the camera note first, like the other camera buttons, until Android has been asked once.
  s = await page.evaluate(async () => { const N = window.Capacitor.Plugins.LpnNative, wait = ms => new Promise(r => setTimeout(r, ms)); localStorage.removeItem("lpnapkcam"); window.__camAllowed = false; N.calls = [];
    document.getElementById("apkLiveRead").click(); await wait(100); const q = { sheet: !!document.querySelector(".apkask"), before: N.calls.filter(c => c[0] === "textScan").length };
    const btn = document.querySelector(".apkask button"); if (btn) btn.click(); await wait(100); q.after = N.calls.filter(c => c[0] === "textScan").length;
    window.__camAllowed = true; localStorage.setItem("lpnapkcam", "1"); LPN_APK_MODE("log"); return q; });
  check("Live read says what the camera is for before Android first asks, then opens the text reader", s.sheet && s.before === 0 && s.after === 1, s);
  // Moving between the menu and the pages: a slide, each page keeps its place, TalkBack hears the page's name, and
  // focus goes back to the button you came from; the menu buttons give the light tap.
  s = await page.evaluate(async () => { const wait = ms => new Promise(r => setTimeout(r, ms)), N = window.Capacitor.Plugins.LpnNative, main = document.querySelector("main");
    rows = Array.from({ length: 25 }, (x, i) => ({ lpn: "VLT00404" + (3000 + i), type: "BB", fsdu: false })); save(); render(); // (a log long enough to scroll)
    LPN_APK_MODE("menu"); document.getElementById("apkGoLog").click(); await wait(50);
    const out = { focus: document.activeElement.id, slideIn: main.classList.contains("apkin") };
    window.scrollTo(0, 300); await wait(30); const y = window.scrollY; document.getElementById("apkBack").click(); await wait(50);
    out.menuFocus = document.activeElement.id; out.slideOut = main.classList.contains("apkout"); out.menuTop = window.scrollY === 0;
    document.getElementById("apkGoLog").click(); await wait(50); out.kept = y > 0 && Math.abs(window.scrollY - y) < 2;
    LPN_APK_MODE("menu"); N.calls = []; cfg.vibrate = true; document.getElementById("apkGoCmp").dispatchEvent(new PointerEvent("pointerdown", { bubbles: true })); out.tap = N.calls.filter(c => c[0] === "tap").length;
    out.first = main.firstElementChild && main.firstElementChild.id; rows = []; save(); render(); return out; });
  check("pages slide in and back out, TalkBack hears the page's name, focus goes back to the menu button, and each page keeps its place",
    s.focus === "apkBarT" && s.slideIn && s.menuFocus === "apkGoLog" && s.slideOut && s.menuTop && s.kept, s);
  check("the menu is the first thing on the page, and its buttons give the light tap", s.first === "apkMenu" && s.tap === 1, s);
  // The redesigned screens (redesign.js).
  s = await page.evaluate(async () => { const wait = ms => new Promise(r => setTimeout(r, ms)), vis = e => !!e && e.getClientRects().length > 0, out = {};
    rows = ["BB", "BB", "FMCG", "FPP", "Mixed"].map((t, i) => ({ lpn: "VLT00404" + (1210 + i), type: t, fsdu: false })); document.getElementById("expect").value = "8"; save(); render();
    LPN_APK_MODE("log"); LPN_APK_MODE("menu"); await wait(50);
    out.num = document.getElementById("rdNum").textContent; out.numL = document.getElementById("rdNumL").textContent; out.bar = document.querySelectorAll("#rdBar i").length;
    out.leg = document.getElementById("rdLeg").textContent; out.date = /\w+day \d+ \w+/.test(document.getElementById("rdDate").textContent);
    out.nav = [...document.querySelectorAll("#rdNav button")].map(b => b.textContent).join(","); out.navOnMenu = vis(document.getElementById("rdNav"));
    document.querySelectorAll("#rdNav button")[1].click(); await wait(50); out.navLog = LPN_APK_MODE(); out.navOnLog = vis(document.getElementById("rdNav"));
    document.getElementById("expect").value = ""; save(); return out; });
  check("Home shows the delivery in progress as a big count with the type split, and a bar at the bottom for Home, Log, Check and Saved (also on Log and Check)",
    s.num === "5" && s.numL === "pallets of 8 expected" && s.bar === 4 && /BB 2.*FMCG 1.*FPP 1.*Mixed 1/.test(s.leg) && s.date && s.nav === "Home,Log,Check,Saved" && s.navOnMenu && s.navLog === "log" && s.navOnLog, s);
  s = await page.evaluate(async () => { const wait = ms => new Promise(r => setTimeout(r, ms)), vis = e => !!e && e.getClientRects().length > 0, N = window.Capacitor.Plugins.LpnNative, out = {};
    LPN_APK_MODE("log"); await wait(30);
    out.bar = ["rdSearch", "rdExport", "rdMenuBtn"].map(i => vis(document.getElementById(i))); out.flt = vis(document.querySelector("#logCard .flt"));
    document.getElementById("rdSearch").click(); await wait(30); out.fltOn = vis(document.querySelector("#logCard .flt")) && document.activeElement.id === "flt";
    document.getElementById("rdSearch").click(); await wait(30);
    out.oldRows = vis(document.getElementById("newDel")) || vis(document.getElementById("expBtn"));
    document.getElementById("rdMenuBtn").click(); await wait(30); const sh = document.querySelector(".apkask");
    out.rows = sh ? [...sh.querySelectorAll(".rdrow b")].map(b => b.textContent).join(",") : "";
    [...sh.querySelectorAll(".rdrow")].find(b => /Delivery details/.test(b.textContent)).click(); await wait(30);
    out.det = vis(document.getElementById("delCard")) && vis(document.getElementById("trailer")) && document.getElementById("delCard").getAttribute("role") === "dialog";
    N.listeners.back(); await wait(30); out.detBack = !vis(document.getElementById("delCard")) && LPN_APK_MODE() === "log";
    let fired = ""; ["phonesBtn", "newDel", "histBtn", "clear"].forEach(id => document.getElementById(id).addEventListener("click", function f() { fired += id + ","; this.removeEventListener("click", f); }, { capture: true }));
    document.getElementById("rdMenuBtn").click(); await wait(30); [...document.querySelectorAll(".apkask .rdrow")].find(b => /Share log/.test(b.textContent)).click(); await wait(30);
    out.share = fired; closeHelp(); await wait(30);
    LPN_APK_MODE("cmp"); out.cmpBar = ["rdSearch", "rdExport", "rdMenuBtn"].some(i => vis(document.getElementById(i))); LPN_APK_MODE("log");
    return out; });
  check("Log pallets has Search, Export and ⋮ in its bar (not on the Manifest check); Search shows the search box", s.bar.every(Boolean) && !s.flt && s.fltOn && !s.oldRows && !s.cmpBar, s);
  check("⋮ opens This delivery: details, Share log, Is this logged?, new delivery, saved deliveries, clear; Delivery details fills the screen and Back closes it", s.rows.replace("Undo,", "") === "Delivery details,Share log,Is this logged?,Start new delivery,Saved deliveries,Clear all" && s.det && s.detBack && s.share === "phonesBtn,", s);
  s = await page.evaluate(async () => { const wait = ms => new Promise(r => setTimeout(r, ms)), out = {}; let fired = "";
    const spies = {}, spy = id => { spies[id] = e => { fired += id + ","; e.stopImmediatePropagation(); }; document.getElementById(id).addEventListener("click", spies[id], true); };
    ["dl", "dlMail", "prn", "tallyBtn", "noLpn"].forEach(spy);
    document.getElementById("rdExport").click(); await wait(30); const sh = document.querySelector(".apkask");
    out.title = sh.querySelector("h2").textContent; out.tiles = [...sh.querySelectorAll(".rdtiles button")].map(b => b.textContent).join(","); out.tally = !![...sh.querySelectorAll(".rdrow")].find(b => /Blank tally sheet/.test(b.textContent));
    [...sh.querySelectorAll(".rdtiles button")].find(b => b.textContent === "Print").click(); await wait(30); out.closed = !document.querySelector(".apkask");
    document.getElementById("rdExport").click(); await wait(30); [...document.querySelectorAll(".apkask .rdtiles button")].find(b => b.textContent === "Excel").click(); await wait(30);
    out.live = !!document.getElementById("rdLive") && document.getElementById("rdLive").getClientRects().length > 0 && getComputedStyle(document.getElementById("btnrow")).display === "none";
    document.getElementById("rdWays").click(); await wait(30); out.ways = [...document.querySelectorAll(".apkask .rdrow b")].map(b => b.textContent).join(",");
    [...document.querySelectorAll(".apkask .rdrow")].find(b => /No LPN/.test(b.textContent)).click(); await wait(30);
    out.fired = fired; const q = document.querySelector(".apkask"); if (q) q.remove(); Object.keys(spies).forEach(id => document.getElementById(id).removeEventListener("click", spies[id], true)); return out; });
  s.focus = await page.evaluate(async () => { const wait = ms => new Promise(r => setTimeout(r, ms)), b = document.getElementById("rdExport"); b.focus(); b.click(); await wait(30);
    const out = { behind: document.querySelector("main>#logCard").inert && document.querySelector(".top").inert, inSheet: !!document.activeElement.closest(".apkask") };
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })); await wait(30);
    out.closed = !document.querySelector(".apkask"); out.back = document.activeElement === b; out.free = !document.querySelector("main>#logCard").inert;
    LPN_APK_DELDETAILS(true); await wait(20); out.delBehind = document.querySelector("main>#logCard").inert && !document.getElementById("delCard").inert;
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })); await wait(20); out.delClosed = !LPN_APK_DELDETAILS() && !document.querySelector("main>#logCard").inert; return out; });
  check("while a sheet or the delivery details are open nothing behind them can be reached; Escape closes them and focus goes back", s.focus.behind && s.focus.inSheet && s.focus.closed && s.focus.back && s.focus.free && s.focus.delBehind && s.focus.delClosed, s.focus);
  check("Export opens one sheet: Excel, Email PDF and Print, and the blank tally sheet; each does what the old menu did", s.title === "Export 5 pallets" && s.tiles === "Excel,Email PDF,Print" && s.tally && s.closed && s.fired.startsWith("prn,dl,"), s);
  check("the entry panel has one big Live scan, and a camera button for Scan by photo, Upload photo and No LPN", s.live && s.ways === "Scan by photo,Upload photo,No LPN" && /noLpn,$/.test(s.fired), s);
  s = await page.evaluate(async () => { const wait = ms => new Promise(r => setTimeout(r, ms)), out = {}, st = () => ["rdS1", "rdS2", "rdS3"].map(i => document.getElementById(i).className).join(",");
    LPN_APK_MODE("cmp"); const l = document.getElementById("cmpLogNums"), m = document.getElementById("cmpNums"); l.value = ""; m.value = ""; l.dispatchEvent(new Event("input")); m.dispatchEvent(new Event("input")); await wait(20);
    out.s0 = st(); l.value = "VLT004041210"; l.dispatchEvent(new Event("input")); await wait(20); out.s1 = st(); m.value = "VLT004041210"; m.dispatchEvent(new Event("input")); await wait(20); out.s2 = st();
    out.tiles = ["cmpCamBtn", "apkLiveRead", "cmpPhotoBtn", "cmpPdfBtn"].map(i => { const b = document.getElementById(i); return b ? b.getAttribute("aria-label") + ":" + b.querySelector("b").textContent : "-"; });
    l.value = ""; m.value = ""; l.dispatchEvent(new Event("input")); m.dispatchEvent(new Event("input"));
    openHelp("settings", "Settings"); await wait(80); out.groups = document.querySelectorAll("#panelBody .rdgrp").length;
    const c = document.querySelector("#panelBody label.chk"); out.right = getComputedStyle(c).flexDirection; closeHelp(); await wait(30);
    LPN_APK_MODE("log"); document.getElementById("phonesBtn").click(); await wait(80);
    const t = [...document.querySelectorAll("#rdTabs [role=tab]")]; out.tabs = t.map(b => b.textContent + ":" + b.getAttribute("aria-selected")).join(",");
    t[1].click(); await wait(20); out.pane = document.getElementById("rdPane0").hidden && !document.getElementById("rdPane1").hidden && document.getElementById("qrShow").getClientRects().length === 0;
    closeHelp(); rows = []; save(); render(); LPN_APK_MODE("menu"); return out; });
  check("the Manifest check shows its steps (log, manifest, results) as they're done, and the ways to add a manifest as tiles",
    s.s0 === "now,," && s.s1 === "done,now," && s.s2 === "done,done,now" && s.tiles.join("|") === "Take photo: the manifest, one page at a time:Take photo|Live read: the manifest, move down the page:Live read|Photos: manifest photos, already taken:Photos|PDF: manifest PDFs, from email:PDF", s);
  check("Settings is in grouped cards with the switches on the right; Share log has Send my pallets and Add theirs as tabs",
    s.groups > 4 && s.right === "row-reverse" && s.tabs === "Send my pallets:true,Add theirs:false" && s.pane, s);
  // Simple view (no Home, no page bar): the log keeps its own Export menu and buttons, so exporting still works.
  s = await page.evaluate(async () => { const wait = ms => new Promise(r => setTimeout(r, ms)), vis = e => !!e && e.getClientRects().length > 0, out = {};
    rows = [{ lpn: "VLT004040780", type: "BB", fsdu: false }]; save(); render(); cfg.simple = true; applySimple(); await wait(50);
    out.mode = LPN_APK_MODE(); out.exp = vis(document.getElementById("expBtn")); document.getElementById("expBtn").click(); await wait(30);
    out.menu = vis(document.getElementById("dl")); out.newDel = vis(document.getElementById("newDel"));
    document.getElementById("expBtn").click(); cfg.simple = false; applySimple(); await wait(50); out.after = LPN_APK_MODE(); rows = []; save(); render(); return out; });
  // The Manifest check's big numbers and its Export sheet read the results' own wording: a change there must show here.
  s.big = await page.evaluate(async () => { const wait = ms => new Promise(r => setTimeout(r, ms)), out = {};
    LPN_APK_MODE("cmp"); const l = document.getElementById("cmpLogNums"), m = document.getElementById("cmpNums");
    l.value = ["VLT004041210", "VLT004041211", "VLT004041212", "VLT004041299"].join("\n"); m.value = ["VLT004041210", "VLT004041211", "VLT004041212", "VLT004041298", "VLT004041297"].join("\n");
    l.dispatchEvent(new Event("input")); m.dispatchEvent(new Event("input")); document.getElementById("cmpCheck").click(); await wait(150);
    out.big = [...document.querySelectorAll("#cmpRes .rdbig b")].map(b => b.textContent).join(",");
    document.getElementById("cmpExpBtn").click(); await wait(50); const sh = document.querySelector(".apkask"); out.sub = sh ? sh.querySelector(".rdsub").textContent : ""; if (sh) sh.remove();
    document.getElementById("cmpClear").click(); LPN_APK_MODE("menu"); return out; });
  check("the Manifest check's results show Missing, Extra and Matched as big numbers, and its Export sheet says them too", s.big.big === "2,1,3" && s.big.sub === "2 missing · 1 extra · 3 matched", s.big);
  s.nm = await page.evaluate(async () => { const wait = ms => new Promise(r => setTimeout(r, ms)), out = {};
    LPN_APK_MODE("cmp"); const l = document.getElementById("cmpLogNums"), m = document.getElementById("cmpNums");
    l.value = ["VLT004041210", "RBY006291167", "RBY006291168"].join("\n"); m.value = "VLT004041210"; l.dispatchEvent(new Event("input")); m.dispatchEvent(new Event("input"));
    document.getElementById("cmpCheck").click(); await wait(150);
    out.big = [...document.querySelectorAll("#cmpRes .rdbig div")].map(d => d.textContent).join(",");
    document.getElementById("cmpExpBtn").click(); await wait(50); const sh = document.querySelector(".apkask"); out.sub = sh ? sh.querySelector(".rdsub").textContent : ""; if (sh) sh.remove();
    document.getElementById("cmpClear").click(); LPN_APK_MODE("menu"); return out; });
  check("a DC that didn't send its manifest adds a fourth big number, No manifest, and the Export sheet says it", s.nm.big === "0Missing,0Extra,1Matched,2No manifest" && s.nm.sub === "0 missing · 0 extra · 1 matched · 2 no manifest", s.nm);
  s.empty = await page.evaluate(async () => { rows = []; save(); render(); LPN_APK_MODE("log"); await new Promise(r => setTimeout(r, 50));
    const td = document.querySelector("#body td.empty"), w = td ? td.getBoundingClientRect().width : 0, out = { w, page: document.documentElement.clientWidth, h: td ? td.getBoundingClientRect().height : 0 }; LPN_APK_MODE("menu"); return out; });
  check("an empty log's \"No pallets yet\" message runs across the page, not squeezed into a narrow column", s.empty.w > s.empty.page * 0.8 && s.empty.h < 140, s.empty);
  check("in Simple view the log keeps its Export menu (Excel and the rest) and its buttons, so exporting still works", s.mode === "" && s.exp && s.menu && s.newDel && s.after === "menu", s);
  // The menu's recent deliveries and shortcuts, the page title bar, and the Manifest date shown the app's way.
  s = await page.evaluate(async () => { const wait = ms => new Promise(r => setTimeout(r, ms)), out = {};
    const keep = hist; hist = [{ id: "a", date: "2026-11-20", recv: "Sam", rows: [{ lpn: "VLT004040265", type: "BB", fsdu: false }, { lpn: "VLT004040273", type: "BB", fsdu: false }] }, { id: "b", date: "2026-11-19", recv: "", rows: [] }];
    LPN_APK_MODE("log"); LPN_APK_MODE("menu"); out.recent = [...document.querySelectorAll("#apkRecL .apkrec")].map(b => b.textContent).join("|");
    document.querySelector("#apkRecL .apkrec").click(); await wait(100); out.hist = !document.getElementById("panel").hidden && document.getElementById("panelTitle").textContent; closeHelp();
    out.files = !!document.getElementById("apkGoFiles"); hist = keep;
    document.getElementById("apkGoCmp").click(); await wait(80); const bar = document.getElementById("apkBar");
    out.title = document.getElementById("apkBarT").textContent + ":" + getComputedStyle(bar).position;
    // No Guide or Changelog in the Android app: no ? buttons, no Changelog link at the bottom.
    out.noHelp = [...document.querySelectorAll(".helpq,#apkBarHelp,#footLog")].every(e => e.getClientRects().length === 0);
    const d = document.getElementById("cmpDate"); d.value = "2026-11-05"; out.date = document.getElementById("cmpDateShow").textContent + ":" + (d.closest(".dwrap") ? "wrapped" : "");
    LPN_APK_MODE("log"); out.logTitle = document.getElementById("apkBarT").textContent; await wait(50); out.thTop = getComputedStyle(document.querySelector("#logCard th")).top !== "0px";
    LPN_APK_MODE("menu"); return out; });
  check("the menu lists recent saved deliveries (tap for Saved deliveries) with Saved deliveries and Exported files buttons", s.recent === "20/11/2026 · Sam · 2 pallets|19/11/2026 · No name · 0 pallets" && s.hist === "Saved deliveries" && s.files, s);
  check("each page has a title bar (back arrow and the page name) that stays at the top; no Guide ? buttons or Changelog link in the Android app", s.title === "Manifest check:sticky" && s.noHelp && s.logTitle === "Log pallets", s);
  check("the Manifest date shows day/month/year like the delivery date, whatever the phone's date format", s.date === "05/11/2026:wrapped", s);
  s = await page.evaluate(() => { cfg.simple = true; applySimple(); const on = { mode: LPN_APK_MODE(), cls: document.documentElement.className.includes("apkm-") };
    cfg.simple = false; applySimple(); on.back = LPN_APK_MODE(); return on; });
  check("Simple view (which hides the Manifest check) opens straight on the log with no menu; switching it off brings the menu back", s.mode === "" && !s.cls && s.back === "menu", s);
  await page.evaluate(() => LPN_APK_MODE("log")); // the checks below use the log's page
  s = await page.evaluate(() => { openHelp("settings", "Settings"); const t = document.getElementById("panelBody").textContent; closeHelp(); openHelp("guide", "How to use this app"); const g = document.getElementById("panelBody").textContent; closeHelp(); return { share: /Share this app/.test(t) || !!document.getElementById("shareUrl"), report: /Report a problem/.test(t + g) }; });
  check("Settings and the Guide don't offer Share this app or Report a problem", !s.share && !s.report, s);
  s = await page.evaluate(() => { openHelp("settings", "Settings"); const t = document.getElementById("panelBody").textContent; closeHelp(); openHelp("guide", "How to use this app"); const g = document.getElementById("panelBody").textContent, heads = [...document.querySelectorAll("#panelBody h3")].map(h => h.textContent); closeHelp();
    return { set: /Show the install pop-up|home screen/.test(t), guide: heads.some(h => /Install/.test(h)) || /Install app|Add to Home Screen|public code servers/.test(g), nums: heads.filter(h => /^\d+\. /.test(h)).map(h => parseInt(h)), tools: /inside this app, so nothing is downloaded/.test(g), pop: !document.getElementById("instBox").hidden }; });
  check("nothing about installing (Guide, Settings or the first-visit pop-up), and the Guide says the tools are inside the app", !s.set && !s.guide && !s.pop && s.tools && s.nums.every((n, i) => n === i + 1), s);

  s = await page.evaluate(async () => { const before = { logo: logo, shown: !document.getElementById("logoImg").hidden, btn: document.getElementById("logoBtn").textContent };
    const c = document.createElement("canvas"); c.width = 40; c.height = 20; const x = c.getContext("2d"); x.fillStyle = "#c00"; x.fillRect(0, 0, 40, 20);
    const blob = await new Promise(r => c.toBlob(r, "image/png")); const inp = document.getElementById("logoFile"); const dt = new DataTransfer(); dt.items.add(new File([blob], "mine.png", { type: "image/png" })); inp.files = dt.files; inp.dispatchEvent(new Event("change"));
    for (let i = 0; i < 50 && !logo; i++) await new Promise(r => setTimeout(r, 100));
    const after = { logo: !!logo, shown: !document.getElementById("logoImg").hidden, rm: document.getElementById("logoRm").textContent, kept: !!localStorage.getItem("lpnlogo") };
    document.getElementById("logoRm").click(); return { before, after, gone: !logo }; });
  check("no default logo, and a logo of your own can still be added and removed", s.before.logo === "" && !s.before.shown && s.before.btn === "Add logo" && s.after.logo && s.after.shown && s.after.rm === "Remove logo" && s.after.kept && s.gone, s);
  s = await page.evaluate(async () => { const out = {};
    for (const [k, f] of Object.entries({ excel: () => loadExcel(), pdf: () => loadJsPdf(), pdflib: () => loadPdfLib(), pdfread: () => loadPdfJs(),
      barcode: () => loadScript("./lib/cdn.jsdelivr.net/npm/@zxing/library@0.21.3/umd/index.min.js", () => window.ZXing) }))
      try { await f(); out[k] = true; } catch (e) { out[k] = String(e.message || e); }
    return out; });
  check("the Excel, PDF, PDF reading and barcode libraries load from inside the app", Object.values(s).every(v => v === true), s);
  s = await page.evaluate(async () => { if (!window.jspdf || !window.pdfjsLib) return { pages: 0, text: "libraries not loaded" }; const d = new window.jspdf.jsPDF(); d.text("LPN VLT004040265", 20, 20); const buf = d.output("arraybuffer");
    const doc = await window.pdfjsLib.getDocument({ data: new Uint8Array(buf) }).promise; const pg = await doc.getPage(1); const tc = await pg.getTextContent(); return { pages: doc.numPages, text: tc.items.map(i => i.str).join(" ") }; });
  check("a PDF is read with the reader inside the app", s.pages === 1 && /VLT004040265/.test(s.text), s);

  s = await page.evaluate(async () => { return await appVersion(); });
  const apkBuild = JSON.parse(fs.readFileSync(path.join(__dirname, "build.json"), "utf8")).build;
  check("exports say \"LPN Pallet Log (Android APK build N)\" with the Android app's own build number, not the website's", s === "LPN Pallet Log (Android APK build " + apkBuild + ")", s);
  // Excel export: kept in Documents, then a bar with Open and Share (the share menu only when asked).
  s = await page.evaluate(async () => {
    rows = [{ lpn: "VLT004040265", type: "BB", fsdu: false }, { lpn: "RUN001830763", type: "FMCG", fsdu: false }]; save(); render();
    document.getElementById("recv").value = "Jamie"; document.getElementById("expect").value = "2"; save();
    window.__fs = []; window.__share = []; const N = window.Capacitor.Plugins.LpnNative; N.calls = [];
    document.getElementById("dl").click();
    for (let i = 0; i < 100 && !document.getElementById("apkSaved"); i++) await new Promise(r => setTimeout(r, 100));
    const bar = document.getElementById("apkSaved"), en = document.querySelector(".card.entry"), clear = bar && en ? (() => { const r = bar.getBoundingClientRect(), t = document.elementFromPoint(r.left + r.width / 2, r.top + 12); return r.bottom <= innerHeight + 1 && !!t && bar.contains(t); })() : false, out = { clear, dock: LPN_APK_DOCKH(), fs: window.__fs, msg: document.getElementById("msg").textContent, bar: bar && bar.querySelector("p").textContent, btns: bar ? [...bar.querySelectorAll("button")].map(b => b.textContent).join() : "", sharedBefore: window.__share.length };
    bar.querySelector("button:nth-child(2)").click(); for (let i = 0; i < 30 && !window.__share.length; i++) await new Promise(r => setTimeout(r, 100));
    out.share = window.__share.map(x => x.files); out.gone = !document.getElementById("apkSaved");
    document.getElementById("dl").click(); for (let i = 0; i < 100 && !document.getElementById("apkSaved"); i++) await new Promise(r => setTimeout(r, 100));
    document.querySelector("#apkSaved button").click(); await new Promise(r => setTimeout(r, 100)); out.open = N.calls.filter(c => c[0] === "open");
    return out;
  });
  const xl = s.fs.find(f => f.directory === "DOCUMENTS");
  check("Export to Excel keeps the file in Documents › LPN Pallet Log and shows Saved with Open and Share",
    !!xl && /^LPN Pallet Log\/.+\.xlsx$/.test(xl.path) && xl.size > 4000 && xl.head.startsWith("UEsD") && /Saved .+\.xlsx in Documents/.test(s.msg) && /^Saved LPN-log-.+\.xlsx in Documents › LPN Pallet Log\.$/.test(s.bar || "") && s.btns === "Open,Share,Save to…,✕" && s.sharedBefore === 0 && s.clear && s.dock > 0, s);
  check("Share on that bar opens the share menu with the file, and Open opens it in another app", s.share.length === 1 && /\.xlsx$/.test(s.share[0][0]) && s.gone && s.open.length === 1 && /^LPN-log-.+\.xlsx$/.test(s.open[0][1]), s);
  // Sharing a file (Email PDF and others) goes to Android's share menu.
  s = await page.evaluate(async () => { window.__share = []; const f = new File(["hi"], "test.pdf", { type: "application/pdf" }); const ok = navigator.canShare({ files: [f] }); await navigator.share({ files: [f], title: "t", text: "x" }); return { ok, share: window.__share }; });
  check("sharing a file uses Android's share menu", s.ok && s.share.length === 1 && /share\/test\.pdf$/.test(s.share[0].files[0]) && s.share[0].text === "x", s);
  s = await page.evaluate(async () => { window.Capacitor.Plugins.Share.share = async () => { throw new Error("Share canceled"); }; try { await navigator.share({ text: "x" }); return "no error"; } catch (e) { return e.name; } });
  check("closing the share menu counts as cancelled, not as an error", s === "AbortError", s);

  await page.evaluate(() => { window.Capacitor.Plugins.Share.share = async o => { window.__share.push(o); }; });
  // Barcodes go to ML Kit (stood in for here) through the page's own BarcodeDetector path.
  s = await page.evaluate(async () => { const N = window.Capacitor.Plugins.LpnNative; N.calls = []; rows = []; save(); render();
    window.__codes = [{ rawValue: "VLT004040277", format: "256" }];
    const c = document.createElement("canvas"); c.width = 800; c.height = 600; c.getContext("2d").fillRect(0, 0, 10, 10);
    const blob = await new Promise(r => c.toBlob(r, "image/jpeg")); await decodePhoto(new File([blob], "label.jpg", { type: "image/jpeg" }), false);
    window.__codes = []; return { mlkit: window.LPN_APK_MLKIT === true, calls: N.calls.filter(c => c[0] === "decode"), rows: rows.map(r => r.lpn) }; });
  check("barcodes are read by ML Kit: a photo's barcode is decoded natively and the pallet added", s.mlkit && s.calls.length === 1 && s.calls[0][0] === "decode" && s.calls[0][1] === "/9j/" && s.rows.join() === "VLT004040277", s);
  // A label with several barcodes: the LPN is used, not the shipping code read first.
  s = await page.evaluate(async () => { rows = []; save(); render(); window.__codes = [{ rawValue: "00350123450000000017", format: "1" }, { rawValue: "VLT004040288", format: "1" }];
    const c = document.createElement("canvas"); c.width = 600; c.height = 400; const blob = await new Promise(r => c.toBlob(r, "image/jpeg"));
    await decodePhoto(new File([blob], "label.jpg", { type: "image/jpeg" }), false); window.__codes = []; return rows.map(r => r.lpn).join(); });
  check("on a label with several barcodes the LPN is the one used", s === "VLT004040288", s);
  // The phone's text size.
  s = await page.evaluate(async () => { const N = window.Capacitor.Plugins.LpnNative, out = {}; cfg.size = "1"; saveCfg(); applyCfg();
    localStorage.removeItem("lpnapkfont"); N.fontScale = async () => ({ scale: 1 }); await LPN_APK_FONT(); out.normal = cfg.size;
    N.fontScale = async () => ({ scale: 1.3 }); await LPN_APK_FONT(); out.big = cfg.size; out.css = getComputedStyle(document.documentElement).getPropertyValue("--ts").trim();
    cfg.size = "1.12"; saveCfg(); await LPN_APK_FONT(); out.kept = cfg.size;
    N.fontScale = async () => ({ scale: 1 }); await LPN_APK_FONT(); out.back = cfg.size; return out; });
  check("text size follows the phone's when that changes, and a choice made in Settings stays until it changes again", s.normal === "1" && s.big === "1.25" && s.css === "1.25" && s.kept === "1.12" && s.back === "1", s);
  // Buzzes through Android's own vibrator: one short for added, a double for a warning.
  s = await page.evaluate(async () => { const N = window.Capacitor.Plugins.LpnNative, wait = ms => new Promise(r => setTimeout(r, ms)); cfg.vibrate = true; rows = []; save(); render(); N.calls = [];
    addValue("VLT004040431"); await wait(50); lastAdded = null; document.getElementById("lpn").value = "VLT004040431"; add(); await wait(100); const v = N.calls.filter(c => c[0] === "vib").map(c => c[1]); hideCheck(); return v; });
  check("buzzes go to Android's own vibrator: one short when a pallet is added, a double for a warning", s.length === 2 && s[0] === "70" && s[1] === "140,80,140", s);
  // Keep the screen on, natively.
  s = await page.evaluate(async () => { const N = window.Capacitor.Plugins.LpnNative; await keepAwake(false); N.calls = []; await keepAwake(true); await keepAwake(false); return N.calls; });
  check("keeping the screen on uses the app's own switch (on, then off)", JSON.stringify(s) === '[["awake",true],["awake",false]]', s);
  // Print: Android's print screen, with the PDF.
  s = await page.evaluate(async () => { const N = window.Capacitor.Plugins.LpnNative; N.calls = []; window.__share = []; rows = [{ lpn: "VLT004040265", type: "BB", fsdu: false }]; document.getElementById("expect").value = ""; save(); render();
    document.getElementById("prn").click(); for (let i = 0; i < 100 && !N.calls.length; i++) await new Promise(r => setTimeout(r, 100)); return { calls: N.calls, shared: window.__share.length, msg: document.getElementById("dlmsg").textContent }; });
  check("Print opens Android's print screen with the PDF (not the share menu)", s.calls.length === 1 && s.calls[0][0] === "print" && /^LPN-log-/.test(s.calls[0][1]) && !/\.pdf$/.test(s.calls[0][1]) && s.calls[0][2] === "JVBER" && s.shared === 0, s);
  // Files opened or shared into the app.
  const open = r => page.evaluate(async r => { const N = window.Capacitor.Plugins.LpnNative; N.pending = r; await N.listeners.opened(); await new Promise(x => setTimeout(x, 300)); }, r);
  const pdfB64 = await page.evaluate(() => { const d = new window.jspdf.jsPDF(); d.text("VLT004040265", 20, 20); d.text("RUN001830763", 20, 30); return btoa(d.output()); });
  await open({ file: { name: "manifest.pdf", mime: "application/pdf", data: pdfB64 } });
  s = await page.evaluate(() => { const a = document.querySelector(".apkask"); return { q: a && a.textContent, btns: a ? [...a.querySelectorAll("button")].map(b => b.textContent) : [] }; });
  check("a PDF opened into the app asks whether it's the manifest or the log", /Open manifest\.pdf in the Manifest check as:/.test(s.q || "") && s.btns.join() === "The manifest,The log,Cancel", s);
  s = await page.evaluate(async () => { document.querySelector(".apkask button").click(); for (let i = 0; i < 100 && !/RUN001830763/.test(document.getElementById("cmpNums").value); i++) await new Promise(r => setTimeout(r, 100));
    return { nums: document.getElementById("cmpNums").value, open: !document.getElementById("cmpBody").hidden }; });
  check("choosing The manifest reads it into the Manifest check", s.open && /VLT004040265/.test(s.nums) && /RUN001830763/.test(s.nums), s);
  await open({ file: { name: "log.csv", mime: "text/csv", data: Buffer.from("LPN\nVLT004040299\nRUN001830700\n").toString("base64") } });
  s = await page.evaluate(async () => { for (let i = 0; i < 50 && !/VLT004040299/.test(document.getElementById("cmpLogNums").value); i++) await new Promise(r => setTimeout(r, 100)); return document.getElementById("cmpLogNums").value; });
  check("a spreadsheet or CSV opened into the app becomes the log in the Manifest check", /VLT004040299/.test(s) && /RUN001830700/.test(s), s);
  s = await page.evaluate(async () => { window.__fsData = {}; openHelp("settings", "Settings"); document.getElementById("bkDl").click(); for (let i = 0; i < 50 && !Object.keys(window.__fsData).some(k => /\.json$/.test(k)); i++) await new Promise(r => setTimeout(r, 100)); closeHelp();
    const k = Object.keys(window.__fsData).find(k => /^LPN Pallet Log\/.+\.json$/.test(k)); return { k, data: k && window.__fsData[k] }; });
  await open({ file: { name: s.k ? s.k.split("/").pop() : "backup.json", mime: "application/json", data: s.data || "" } });
  s = await page.evaluate(async () => { for (let i = 0; i < 50 && document.getElementById("bkAsk") && document.getElementById("bkAsk").hidden; i++) await new Promise(r => setTimeout(r, 100));
    const out = { title: document.getElementById("panelTitle").textContent, ask: !!document.getElementById("bkAsk") && !document.getElementById("bkAsk").hidden }; closeHelp(); return out; });
  check("a backup file opened into the app goes to Restore backup in Settings, which asks before replacing anything", s.title === "Settings" && s.ask, s);
  await open({ error: "The file is too large to open (over 40 MB)." });
  s = await page.evaluate(() => { const t = document.getElementById("apkToast"); return t && !t.hidden && t.textContent; });
  check("a file that can't be opened says why", s === "The file is too large to open (over 40 MB).", s);
  // Text shared into the app: the LPNs in it, as manifest numbers or pallets.
  await page.evaluate(() => { rows = []; save(); render(); document.getElementById("cmpNums").value = "VLT004040265"; });
  await open({ text: "Hi, the manifest for today: VLT004040265, run 001830763 and QUB-001899210. PO 4500123456." });
  s = await page.evaluate(() => { const a = document.querySelector(".apkask"); return { q: a && a.querySelector(".apkasktitle").textContent, btns: a ? [...a.querySelectorAll("button")].map(b => b.textContent).join() : "" }; });
  check("text shared into the app finds the LPNs in it and asks how to use them", s.q === "Found 3 LPNs in the shared text. Use them as:" && s.btns === "Manifest numbers,Pallets in the log,Cancel", s);
  s = await page.evaluate(async () => { document.querySelector(".apkask button").click(); await new Promise(r => setTimeout(r, 100)); return document.getElementById("cmpNums").value; });
  check("as manifest numbers they're added to the Manifest check, without repeats", s === "VLT004040265\nRUN001830763\nQUB001899210", s);
  await open({ text: "RUN001830763 and VLT004040266" });
  s = await page.evaluate(async () => { [...document.querySelectorAll(".apkask button")].find(b => b.textContent === "Pallets in the log").click(); await new Promise(r => setTimeout(r, 200)); return rows.map(r => r.lpn).join(); });
  check("as pallets they're added to the log, like pasting a list", s === "RUN001830763,VLT004040266", s);
  await open({ text: "Thanks, see you tomorrow" });
  s = await page.evaluate(() => document.getElementById("apkToast").textContent);
  check("text with no LPNs says so", s === "No LPNs found in the shared text.", s);
  // Home-screen shortcuts.
  await page.evaluate(() => { LPN_APK_MODE("log"); }); // the log's page (folds the Manifest check)
  await open({ action: "manifest" });
  s = await page.evaluate(() => ({ open: !document.getElementById("cmpBody").hidden, mode: LPN_APK_MODE() }));
  check("the Manifest check shortcut opens the Manifest check on its own page", s.open && s.mode === "cmp", s);
  await page.evaluate(() => { window.Capacitor.Plugins.LpnNative.calls = []; });
  await open({ action: "scan" });
  s = await page.evaluate(async () => { await new Promise(r => setTimeout(r, 300)); return { calls: window.Capacitor.Plugins.LpnNative.calls.filter(c => c[0] === "scanner").length, web: scanning }; });
  s.mode = await page.evaluate(() => LPN_APK_MODE());
  check("the Scan shortcut goes to the log's page and starts Live scan (the phone's own camera scanner)", s.calls === 1 && !s.web && s.mode === "log", s);
  // Back, with the predictive back gesture.
  s = await page.evaluate(async () => { const N = window.Capacitor.Plugins.LpnNative, wait = ms => new Promise(r => setTimeout(r, ms)); N.calls = [];
    const bar = document.getElementById("apkSaved"); if (bar) bar.remove(); // a Saved bar left by an earlier check (Back closes it first)
    openHelp("guide", "How to use this app"); await wait(100); const panel = document.getElementById("panel");
    N.listeners.backProgress({ progress: 0.5 }); const during = panel.style.transform;
    N.listeners.backCancelled(); const cancelled = panel.style.transform, stillOpen = !panel.hidden;
    N.listeners.backProgress({ progress: 0.8 }); N.listeners.back(); await wait(300); const closed = panel.hidden;
    const before = { scanning, scanbox: !document.getElementById("scanbox").hidden, menu: !document.getElementById("expMenu").hidden, saved: !!document.getElementById("apkSaved") };
    if (scanning || before.scanbox) stopScan(); LPN_APK_MODE("log"); N.listeners.back(); const toMenu = LPN_APK_MODE(); N.calls = [];
    N.listeners.back(); const t = document.getElementById("apkToast").textContent; LPN_APK_MODE("log"); return { during, cancelled, stillOpen, closed, toMenu, t, calls: N.calls, before }; });
  check("Back follows the swipe on an open panel, cancelling puts it back, letting go closes it; on a page Back goes to the menu, and on the menu the next Back closes the app",
    /translateX\(24px\) scale\(0\.97\)/.test(s.during) && s.cancelled === "" && s.stillOpen && s.closed && s.toMenu === "menu" && s.t === "Press Back again to close the app." && JSON.stringify(s.calls) === '[["exit",2000]]', s);
  // Which build this is.
  s = await page.evaluate(async () => { openHelp("settings", "Settings"); await new Promise(r => setTimeout(r, 100)); const v = document.getElementById("apkVer"); const out = { set: v && v.textContent, foot: (document.getElementById("apkFoot") || {}).textContent }; closeHelp(); return out; });
  check("Settings and the footer say which Android build this is", /^Android APK build 9( · Data on this phone: .+)?$/.test(s.set || "") && s.foot === " Android APK build 9", s);

  // What's new after an Android update: not on a first install, once after an update.
  s = await page.evaluate(() => { const card = () => document.getElementById("apkNew"); localStorage.removeItem("lpnapkseen");
    LPN_APK_WHATSNEW("9"); const first = { card: !!card(), seen: localStorage.getItem("lpnapkseen") };
    localStorage.setItem("lpnapkseen", "5"); LPN_APK_WHATSNEW("9"); const upd = { card: !!card(), items: card() ? card().querySelectorAll("li").length : 0, title: card() ? card().textContent.slice(0, 40) : "" };
    card().querySelector("button").click(); const after = { card: !!card(), seen: localStorage.getItem("lpnapkseen") }; LPN_APK_WHATSNEW("9"); after.again = !!card(); return { first, upd, after }; });
  check("What's new shows once after an Android update (not on a first install)", !s.first.card && s.first.seen === "9" && s.upd.card && s.upd.items > 0 && /What’s new in this Android update/.test(s.upd.title) && !s.after.card && s.after.seen === "9" && !s.after.again, s);
  // Settings › Android app, with the volume button switch.
  s = await page.evaluate(async () => { const N = window.Capacitor.Plugins.LpnNative; N.calls = []; openHelp("settings", "Settings"); await new Promise(r => setTimeout(r, 50));
    const first = document.getElementById("panelBody").firstElementChild, v = document.getElementById("apkVol"), on = v && v.checked; v.click(); await new Promise(r => setTimeout(r, 50));
    const off = { stored: localStorage.getItem("lpnapkvol"), calls: N.calls.filter(c => c[0] === "vol") }; v.click(); await new Promise(r => setTimeout(r, 50)); const back = localStorage.getItem("lpnapkvol"); closeHelp();
    return { first: first && first.id, head: first && first.querySelector("h3").textContent, on, off, back, files: !!document.getElementById("apkFilesBtn") }; });
  check("Settings starts with an Android app section, where the volume button can be switched off and on", s.first === "apkSet" && s.head === "Android app" && s.on === true && s.off.stored === "off" && JSON.stringify(s.off.calls) === '[["vol",false]]' && s.back === "on", s);
  // Volume-down starts and stops Live scan; not while a panel is open.
  s = await page.evaluate(async () => { const N = window.Capacitor.Plugins.LpnNative, wait = ms => new Promise(r => setTimeout(r, ms)); localStorage.setItem("lpnapkcam", "1"); localStorage.setItem("lpnapkcamscan", "off"); // the scanner inside the app
    N.listeners.volumeDown(); for (let i = 0; i < 30 && !scanning; i++) await wait(100); const started = scanning && !document.getElementById("scanbox").hidden;
    N.listeners.volumeDown(); await wait(200); const stopped = !scanning && document.getElementById("scanbox").hidden;
    openHelp("guide", "How to use this app"); N.listeners.volumeDown(); await wait(300); const inPanel = scanning; closeHelp(); if (scanning) stopScan(); localStorage.removeItem("lpnapkcamscan"); return { started, stopped, inPanel }; });
  check("volume-down starts Live scan and stops it again, but does nothing while a panel is open", s.started && s.stopped && !s.inPanel, s);
  // The phone's own camera scanner: what it reads goes through the app's checks, and it shows the result.
  s = await page.evaluate(async () => { const N = window.Capacitor.Plugins.LpnNative, wait = ms => new Promise(r => setTimeout(r, ms)); if (scanning) stopScan(); rows = []; document.getElementById("expect").value = "20"; save(); render(); N.calls = [];
    document.getElementById("scan").click(); await wait(200); const started = N.calls.filter(c => c[0] === "scanner").length, web = scanning;
    N.listeners.nativeScan({ values: ["00350123450000000017", "VLT004040401"] }); await wait(100); const first = { rows: rows.map(r => r.lpn).join(), status: N.calls.filter(c => c[0] === "status").pop() };
    N.calls = []; lastAt = 0; N.listeners.nativeScan({ values: ["VLT004040401"] }); await wait(100); const dup = { status: N.calls.filter(c => c[0] === "status").pop(), pending: !!pendingAdd, bar: !document.getElementById("chkBar").hidden };
    N.listeners.nativeScanClosed({ reason: "check" }); hideCheck(); return { started, web, first, dup, flag: window.LPN_APK_NATIVESCAN }; });
  check("Live scan opens the phone's own camera scanner, and a pallet it reads is added with the count shown in the scanner", s.started === 1 && !s.web && s.first.rows === "VLT004040401" && /^Added: VLT004040401 \(.+\) · 1 of 20$/.test(s.first.status[1]) && !s.first.status[2], s);
  check("a pallet that needs a check closes the scanner, so it can be answered in the app", s.dup.pending && s.dup.bar && !!s.dup.status && s.dup.status[2] === true && /already logged/.test(s.dup.status[1]), s);
  s = await page.evaluate(async () => { const N = window.Capacitor.Plugins.LpnNative; localStorage.setItem("lpnapkcamscan", "off"); N.calls = []; document.getElementById("scan").click(); await new Promise(r => setTimeout(r, 800));
    const out = { native: N.calls.filter(c => c[0] === "scanner").length, web: scanning }; if (scanning) stopScan(); localStorage.removeItem("lpnapkcamscan"); return out; });
  check("with the phone's scanner switched off in Settings, Live scan uses the one inside the app", s.native === 0 && s.web, s);
  // In the scanner: the pallet type, FSDU, Remove last and the last three pallets.
  s = await page.evaluate(async () => { const N = window.Capacitor.Plugins.LpnNative, wait = ms => new Promise(r => setTimeout(r, ms)), st = () => N.calls.filter(c => c[0] === "state").pop();
    const orig = N.scanStatus; N.scanStatus = async o => { if (o.state) N.calls.push(["state", o.state]); return orig(o); };
    rows = []; save(); render(); document.querySelector('#tyb button[data-t="BB"]').click(); N.calls = [];
    document.getElementById("scan").click(); await wait(200); const open = st() && st()[1];
    N.listeners.scanType({ type: "FPP" }); await wait(50); const typed = { page: document.getElementById("type").value, sent: st()[1].type };
    N.listeners.scanFsdu({ on: true }); await wait(50); const fsdu = { page: document.getElementById("fsdu").checked, sent: st()[1].fsdu };
    lastAt = 0; N.listeners.nativeScan({ values: ["VLT004040501"] }); await wait(50); lastAt = 0; N.listeners.nativeScan({ values: ["VLT004040502"] }); await wait(50);
    const after = st()[1], added = rows.map(r => r.lpn + ":" + r.type + ":" + r.fsdu).join();
    N.listeners.scanUndo(); await wait(50); const undo = { rows: rows.map(r => r.lpn).join(), status: N.calls.filter(c => c[0] === "status").pop(), state: st()[1] };
    N.listeners.nativeScanClosed({ reason: "done" }); N.scanStatus = orig; return { open, typed, fsdu, after, added, undo }; });
  check("the scanner gets the pallet type, FSDU, last pallets and the main screen's type colours when it opens", !!s.open && s.open.type === "BB" && s.open.fsdu === false && s.open.canUndo === false && s.open.colours === "#dba56c,#6fa8ff,#a9c95a,#c79bf0", s.open);
  check("the type and FSDU buttons in the scanner change the app's own (FSDU clears after the next pallet, as usual)", s.typed.page === "FPP" && s.typed.sent === "FPP" && s.fsdu.page && s.fsdu.sent && s.added === "VLT004040501:FPP:true,VLT004040502:FPP:false", s);
  check("the scanner shows the last pallets, newest first", s.after.recent === "VLT004040502 · FPP\nVLT004040501 · FPP + FSDU" && s.after.canUndo, s.after);
  check("Remove last in the scanner removes the last pallet (with Undo in the app)", s.undo.rows === "VLT004040501" && /^Removed VLT004040502 · 1 of 20\. Undo is in the app\.$/.test(s.undo.status[1]) && s.undo.state.recent === "VLT004040501 · FPP + FSDU", s.undo);
  // Pallets per DC (from the LPN prefixes) on the home card and in the scanner, and the unknown-prefix warning.
  s = await page.evaluate(async () => { const N = window.Capacitor.Plugins.LpnNative, wait = ms => new Promise(r => setTimeout(r, ms)), keep = rows.slice();
    const st = () => N.calls.filter(c => c[0] === "state").pop(), orig = N.scanStatus; N.scanStatus = async o => { if (o.state) N.calls.push(["state", o.state]); return orig(o); };
    const out = {};
    rows = ["VLT004040601", "V0013323651", "RBY006292169", "IM0012345678", "XQZ004040602", "RUN0001830763"].map(l => ({ lpn: l, type: "BB", fsdu: false }));
    rows.push({ lpn: "RBY006292170", type: "BB", fsdu: false, ref: true }, { lpn: "No LPN 1", type: "BB", fsdu: false }); save(); render();
    out.split = LPN_APK_DCS(rows); out.none = LPN_APK_DCS([{ lpn: "TEST1234", type: "BB" }]);
    LPN_APK_MODE("menu"); await wait(50); out.home = (document.getElementById("rdDcs") || {}).textContent;
    N.calls = []; document.getElementById("scan").click(); await wait(200); out.state = st() && st()[1].dcs;
    lastAt = 0; N.listeners.nativeScan({ values: ["ABC001234567"] }); await wait(80); out.odd = N.calls.filter(c => c[0] === "status").pop(); out.oddIn = rows.some(r => r.lpn === "ABC001234567");
    lastAt = 0; N.listeners.nativeScan({ values: ["VLT004040603"] }); await wait(80); out.ok = N.calls.filter(c => c[0] === "status").pop();
    N.listeners.nativeScanClosed({ reason: "done" }); N.scanStatus = orig; LPN_APK_MODE("log");
    document.getElementById("lpn").value = "ABD001234568"; add(); await wait(50); out.flash = document.getElementById("flash").textContent; out.flashIcon = !!document.querySelector("#flash .rdgi svg"); out.warnCls = document.getElementById("flash").classList.contains("warn");
    localStorage.setItem("lpnapkdcwarn", "off"); document.getElementById("lpn").value = "ABE001234569"; add(); await wait(50); out.offFlash = document.getElementById("flash").textContent; localStorage.removeItem("lpnapkdcwarn");
    openHelp("settings", "Settings"); await wait(100); out.setting = !!document.getElementById("apkDcWarn") && document.getElementById("apkDcWarn").checked; closeHelp();
    rows = keep; save(); render(); return out; });
  check("pallets per DC: known DCs most first, other prefixes last, refused pallets counted (they count towards the expected pallets), No LPN pallets left out; nothing when no pallet is from a known DC", s.split === "Rugby 3 · Vault 2 · Runcorn 1 · Other 1" && s.none === "", s);
  check("the home card and the camera scanner show the pallets per DC", s.home === s.split && s.state === s.split, s);
  check("a pallet with an unknown DC prefix is still added, with a warning and an orange flash in the scanner; a known one isn't warned about", s.oddIn && !!s.odd && /· ⚠ Not a known DC: check the label$/.test(s.odd[1]) && s.odd[3] === "warn" && !!s.ok && !/Not a known DC/.test(s.ok[1]) && s.ok[3] === "ok", s);
  check("typed in, an unknown prefix shows the warning on the Added note; Settings › Android app can turn it off (on by default)", /^Added #\d+: ABD001234568 · .*Not a known DC: check the label$/.test(s.flash) && s.flashIcon && s.warnCls && !/Not a known DC/.test(s.offFlash) && s.setting, s);
  // Expected pallets per DC (Delivery details): the total, the home card and scanner, kept with the delivery.
  s = await page.evaluate(async () => { const wait = ms => new Promise(r => setTimeout(r, ms)), keep = rows.slice(), keepDel = getDel(), out = {};
    rows = ["VLT004040701", "VLT004040702", "RBY006292301"].map(l => ({ lpn: l, type: "BB", fsdu: false })); document.getElementById("expect").value = ""; save(); render();
    const f = (k, v) => { const i = document.getElementById("apkDcExp-" + k); i.value = v; i.dispatchEvent(new Event("input", { bubbles: true })); };
    out.boxes = [...document.querySelectorAll("#apkDcExp input")].map(i => i.id.replace("apkDcExp-", "")).join();
    f("Vault", "2"); f("Rugby", "4"); out.total = document.getElementById("expect").value;
    out.split = LPN_APK_DCS(rows, LPN_APK_DCEXP()); LPN_APK_MODE("menu"); await wait(50); out.home = document.getElementById("rdDcs").textContent; out.scan = LPN_APK_SCANSTATE().dcs;
    out.stored = (JSON.parse(localStorage.getItem("lpnlog")) || {}).dcExp;
    document.getElementById("expect").value = "10"; f("Qube", "1"); out.typedKept = document.getElementById("expect").value;
    const prev = getDel(); setDel({ date: prev.date }); out.cleared = JSON.stringify(LPN_APK_DCEXP()) + "|" + document.getElementById("apkDcExp-Vault").value;
    setDel(prev); out.back = JSON.stringify(LPN_APK_DCEXP()) + "|" + document.getElementById("apkDcExp-Rugby").value;
    out.clean = JSON.stringify(cleanDel({ dcExp: { Vault: "5", Nowhere: 3, Rugby: -1, Qube: "x" } }).dcExp);
    rows = keep; setDel(keepDel); save(); render(); return out; });
  check("Delivery details has Expected per DC boxes for the four DCs, and filling them in sets Expected pallets to the total", s.boxes === "Vault,Runcorn,Qube,Rugby" && s.total === "6", s);
  check("the home card and the scanner show each DC's pallets against what's expected (a tick when all are in)", s.split === "Vault 2 of 2 ✓ · Rugby 1 of 4" && s.home === s.split && s.scan === s.split, s);
  check("the per-DC numbers are kept with the delivery (saved, cleared for a new delivery, back with Undo), a typed total isn't changed, and odd values are dropped", JSON.stringify(s.stored) === '{"Vault":2,"Rugby":4}' && s.typedKept === "10" && s.cleared === "{}|" && s.back === '{"Vault":2,"Qube":1,"Rugby":4}|4' && s.clean === '{"Vault":5}', s);
  // A DC short of its expected number: asked after Done in the scanner and before Start new delivery.
  s = await page.evaluate(async () => { const N = window.Capacitor.Plugins.LpnNative, wait = ms => new Promise(r => setTimeout(r, ms)), keep = rows.slice(), keepDel = getDel(), keepHist = hist.slice(), out = {};
    document.querySelectorAll(".apkask").forEach(a => a.remove());
    rows = ["VLT004041001", "VLT004041002", "RBY006292601"].map(l => ({ lpn: l, type: "BB", fsdu: false })); save(); render();
    const f = (k, v) => { const i = document.getElementById("apkDcExp-" + k); i.value = v; i.dispatchEvent(new Event("input", { bubbles: true })); };
    f("Vault", "2"); f("Rugby", "4"); out.short = LPN_APK_SHORT().join("|");
    N.listeners.nativeScanClosed({ reason: "done" }); await wait(50); let a = document.querySelector(".apkask");
    out.scanQ = a && a.querySelector(".apkasktitle").textContent; out.scanB = a ? [...a.querySelectorAll("button")].map(b => b.textContent).join() : ""; if (a) a.remove();
    document.getElementById("newDel").click(); await wait(50); a = document.querySelector(".apkask"); out.newQ = a && a.querySelector(".apkasktitle").textContent; out.kept = rows.length;
    a.querySelector("button").click(); await wait(50); out.msg = document.getElementById("dlmsg").textContent;
    document.getElementById("newDel").click(); await wait(50); out.again = !!document.querySelector(".apkask"); out.after = rows.length;
    f("Rugby", ""); out.none = LPN_APK_SHORT().length;
    hist = keepHist; saveHist(); rows = keep; setDel(keepDel); save(); render(); document.getElementById("dlmsg").textContent = ""; return out; });
  check("a DC short of its expected number is named after Done in the camera scanner, with Carry on scanning", s.short === "Rugby: 1 of 4" && s.scanQ === "Still short from one DC: Rugby: 1 of 4." && s.scanB === "Carry on scanning,Finish for now", s);
  check("Start new delivery asks first when a DC is short, then goes on as usual (asked once)", s.newQ === "Still short from one DC: Rugby: 1 of 4. Start a new delivery anyway?" && s.kept === 3 && /Export it first|Saved to history/.test(s.msg) && !s.again && s.after === 0 && s.none === 0, s);
  // FPP from the prefix (V, R, Q, IM), tap the Added note to change the type, and a search that finds one pallet.
  s = await page.evaluate(async () => { const N = window.Capacitor.Plugins.LpnNative, wait = ms => new Promise(r => setTimeout(r, ms)), keep = rows.slice(), out = {}, man = document.getElementById("cmpNums").value, t = l => (rows.find(r => r.lpn === l) || {}).type || "none";
    document.getElementById("cmpNums").value = ""; document.querySelectorAll(".apkask").forEach(a => a.remove()); rows = []; save(); render(); LPN_APK_MODE("log");
    document.querySelector('#tyb button[data-t="BB"]').click();
    document.getElementById("lpn").value = "IM0012345681"; add(); await wait(50); out.typed = rows[0].type + "|" + document.getElementById("type").value + "|" + document.getElementById("flash").textContent;
    document.getElementById("lpn").value = "VLT004041101"; add(); await wait(50); out.plain = t("VLT004041101");
    N.calls = []; document.getElementById("scan").click(); await wait(200); lastAt = 0; N.listeners.nativeScan({ values: ["R0012345682"] }); await wait(80); out.scanned = t("R0012345682"); if (pendingAdd) { out.scanned += ":" + (document.getElementById("chkTxt") || {}).textContent; hideCheck(); } N.listeners.nativeScanClosed({ reason: "back" });
    localStorage.setItem("lpnapkfpp", "off"); document.getElementById("lpn").value = "Q0012345683"; add(); await wait(50); out.off = t("Q0012345683"); if (pendingAdd) hideCheck(); localStorage.removeItem("lpnapkfpp");
    document.getElementById("lpn").value = "V0013329998"; add(); await wait(50); const fl = document.getElementById("flash"); out.tappable = getComputedStyle(fl).pointerEvents;
    fl.click(); await wait(50); const a = document.querySelector(".apkask"); out.q = a && a.querySelector(".apkasktitle").textContent; out.b = a ? [...a.querySelectorAll("button")].map(b => b.textContent).join() : "";
    [...a.querySelectorAll("button")].find(b => b.textContent === "Mixed").click(); await wait(50); out.changed = t("V0013329998"); out.undo = document.getElementById("undoBar").textContent;
    document.querySelector("#undoBar button").click(); await wait(50); out.undone = t("V0013329998");
    rows = ["VLT004041210", "VLT004121055", "VLT004041211"].map(l => ({ lpn: l, type: "BB", fsdu: false })); save(); render(); window.scrollTo(0, 0);
    const f = document.getElementById("flt"); f.value = "1211"; f.dispatchEvent(new Event("input", { bubbles: true })); await wait(100);
    out.hit = [...document.querySelectorAll("#body tr.rdhit .lpnedit")].map(b => b.textContent).join();
    f.value = ""; f.dispatchEvent(new Event("input", { bubbles: true })); rows = keep; document.getElementById("cmpNums").value = man; save(); render(); return out; });
  check("an LPN with an FPP prefix (V, R, Q, IM) is added as FPP whatever type is chosen, typed or scanned, and the note says so; Settings can turn it off", s.typed === "FPP|BB|Added #1: IM0012345681 · FPP · FPP from the prefix" && s.plain === "BB" && s.scanned === "FPP" && s.off === "BB", s);
  check("tapping the Added note offers the other types for that pallet, with Undo", s.tappable === "auto" && s.q === "Change the type of V0013329998 (now FPP)" && s.b === "BB,FMCG,Mixed,Cancel" && s.changed === "Mixed" && /^Changed V0013329998 to Mixed/.test(s.undo) && s.undone === "FPP", s);
  check("a search that finds just one pallet lights it up", s.hit === "VLT004041211", s);
  // A pasted list (or LPNs shared into the app) follows the FPP prefix rule too.
  s = await page.evaluate(async () => { const wait = ms => new Promise(r => setTimeout(r, ms)), keep = rows.slice(), man = document.getElementById("cmpNums").value, out = {};
    document.getElementById("cmpNums").value = ""; rows = []; save(); render(); document.querySelector('#tyb button[data-t="BB"]').click();
    addPasted("VLT004041301\nIM0012345690\nR0012345691"); await wait(50);
    out.types = rows.map(r => r.lpn + ":" + r.type).join(); out.msg = document.getElementById("msg").textContent;
    document.querySelector("#undoBar button").click(); await wait(50); out.undone = rows.length;
    rows = keep; document.getElementById("cmpNums").value = man; save(); render(); document.getElementById("msg").textContent = ""; return out; });
  check("a pasted list sets FPP-prefix pallets to FPP, says so, and Undo takes the whole paste away", s.types === "VLT004041301:BB,IM0012345690:FPP,R0012345691:FPP" && /2 pallets were set to FPP from the prefix\.$/.test(s.msg) && s.undone === 0, s);
  // The camera scanner's large DC line; Email PDF's Send to; and a delivery left open from an earlier day.
  s = await page.evaluate(async () => { const N = window.Capacitor.Plugins.LpnNative, wait = ms => new Promise(r => setTimeout(r, ms)), keep = rows.slice(), keepDel = getDel(), keepHist = hist.slice(), man = document.getElementById("cmpNums").value, out = {};
    document.getElementById("cmpNums").value = ""; document.querySelectorAll(".apkask").forEach(a => a.remove()); rows = []; setDel({ date: localToday() }); save(); render();
    const dcs = [], orig = N.scanStatus; N.scanStatus = async o => { if ("dc" in o) dcs.push(o.dc); return orig(o); };
    const f = (k, v) => { const i = document.getElementById("apkDcExp-" + k); i.value = v; i.dispatchEvent(new Event("input", { bubbles: true })); }; f("Rugby", "4");
    document.getElementById("scan").click(); await wait(200);
    for (const v of ["RBY006292701", "VLT004041401", "ABC004041402"]) { lastAt = 0; N.listeners.nativeScan({ values: [v] }); await wait(80); if (pendingAdd) hideCheck(); }
    N.listeners.nativeScanClosed({ reason: "back" }); N.scanStatus = orig; out.dc = dcs.filter(x => x !== undefined).join("|");
    // Email PDF: Send to, with the last addresses kept.
    const mails = []; N.emailFile = async o => { mails.push(o.to + "|" + o.subject + "|" + o.mime + "|" + /^file:/.test(o.uri)); };
    const shares = [], sh = window.Capacitor.Plugins.Share.share; window.Capacitor.Plugins.Share.share = async o => { shares.push(o.title); };
    localStorage.removeItem("lpnapkmailto"); const file = () => new File(["%PDF-1.4"], "LPN log 2026-11-26.pdf", { type: "application/pdf" });
    emailMode = true; let p = navigator.share({ files: [file()], title: "LPN log 2026-11-26", text: "Please find the attached file" }); await wait(100);
    let d = document.querySelector(".apkask"); out.title = d && d.querySelector(".apkasktitle").textContent; out.empty = document.getElementById("apkMailTo").value;
    document.getElementById("apkMailTo").value = "not an address"; document.getElementById("apkMailGo").click(); out.bad = document.getElementById("apkMailMsg").textContent;
    document.getElementById("apkMailTo").value = "goodsin@example.co.uk"; document.getElementById("apkMailGo").click(); await p;
    p = navigator.share({ files: [file()], title: "LPN log 2026-11-26", text: "x" }); await wait(100); out.filled = document.getElementById("apkMailTo").value; out.chips = [...document.querySelectorAll(".apkmailc")].map(b => b.textContent).join();
    document.getElementById("apkMailShare").click(); await p;
    p = navigator.share({ files: [file()], title: "LPN log 2026-11-26", text: "x" }); await wait(100); document.querySelector(".apkask").remove();
    out.back = await p.then(() => "sent", e => e.name); emailMode = false; window.Capacitor.Plugins.Share.share = sh;
    out.mails = mails.join(); out.shares = shares.join(); out.kept = localStorage.getItem("lpnapkmailto"); localStorage.removeItem("lpnapkmailto");
    // A delivery dated before today.
    const y = new Date(); y.setDate(y.getDate() - 1); const yd = y.getFullYear() + "-" + String(y.getMonth() + 1).padStart(2, "0") + "-" + String(y.getDate()).padStart(2, "0");
    rows = ["VLT004041501", "VLT004041502"].map(l => ({ lpn: l, type: "BB", fsdu: false })); setDel({ date: yd, trailer: "TR 4471", expect: "20" }); exported = null; save(); render();
    const was = LPN_APK_MODE(); LPN_APK_MODE("menu"); LPN_APK_OPENCHECK(); await wait(50); d = document.querySelector(".apkask"); out.menuOld = !!d && /^Still working on/.test(d.querySelector(".apkasktitle").textContent); if (d) d.remove();
    LPN_APK_CARRYON(); await wait(50); d = document.querySelector(".apkask"); out.old = d && d.querySelector(".apkasktitle").textContent; out.oldB = d ? [...d.querySelectorAll("button")].map(b => b.textContent).join() : "";
    [...d.querySelectorAll("button")].find(b => b.textContent === "Save it and start new").click(); await wait(50); d = document.querySelector(".apkask");
    out.exp = d && d.querySelector(".apkasktitle").textContent; out.expB = d ? [...d.querySelectorAll("button")].map(b => b.textContent).join() : "";
    [...d.querySelectorAll("button")].find(b => b.textContent === "Save without exporting").click(); await wait(80); out.after = rows.length + "|" + hist.some(h => h.trailer === "TR 4471");
    setDel({ date: localToday() }); rows = [{ lpn: "VLT004041503", type: "BB", fsdu: false }]; render(); LPN_APK_CARRYON(); await wait(50); d = document.querySelector(".apkask"); out.today = d && d.querySelector(".apkasktitle").textContent; if (d) d.remove(); LPN_APK_OPENCHECK(); await wait(50); out.menuToday = !!document.querySelector(".apkask"); document.querySelectorAll(".apkask").forEach(x => x.remove()); if (was) LPN_APK_MODE(was);
    hist = keepHist; saveHist(); rows = keep; setDel(keepDel); document.getElementById("cmpNums").value = man; save(); render(); return out; });
  check("after each pallet the camera scanner shows its DC in large letters, with that DC's count (and expected number); orange UNKNOWN DC for others", s.dc === "RUGBY · 1 of 4|VAULT · 1|UNKNOWN DC", s);
  check("Email PDF asks who it's for, checks the address, opens the email app with it filled in, and offers the last addresses next time (Other apps: the share menu; Back: cancelled)",
    s.title === "Email LPN log 2026-11-26.pdf" && s.empty === "" && /doesn’t look like an email address/.test(s.bad) && s.filled === "goodsin@example.co.uk" && s.chips === "goodsin@example.co.uk"
    && s.mails === "goodsin@example.co.uk|LPN log 2026-11-26|application/pdf|true" && s.shares === "LPN log 2026-11-26" && s.back === "AbortError" && s.kept === '["goodsin@example.co.uk"]', s);
  check("opening the app with a delivery from an earlier day asks to carry on or save it and start new, on the start menu too (offering Export first when not exported)",
    s.old === "Still working on TR 4471 from yesterday? 2 of 20." && s.oldB === "Carry on scanning,Save it and start new,Cancel" && s.exp === "This delivery hasn’t been exported yet." && s.expB === "Export it first,Save without exporting,Cancel"
    && s.after === "0|true" && /^Delivery in progress/.test(s.today || "") && s.menuOld && !s.menuToday, s);
  // DC tags and the DC filter on the log; the automatic torch setting reaches the scanner.
  s = await page.evaluate(async () => { const wait = ms => new Promise(r => setTimeout(r, ms)), keep = rows.slice(), out = {};
    rows = ["VLT004041601", "VLT004041602"].map(l => ({ lpn: l, type: "BB", fsdu: false })); save(); render(); LPN_APK_MODE("log"); await wait(30);
    const sel = document.getElementById("fltDc"); out.oneHidden = !!sel && sel.hidden; out.oneTags = document.querySelectorAll("#body .apkdctag").length;
    rows = ["VLT004041601", "RBY006292801", "IM0012345701", "RUN0001831601", "XQZ0012345"].map(l => ({ lpn: l, type: "BB", fsdu: false })); save(); render(); await wait(30);
    out.opts = [...sel.options].map(o => o.textContent).join(); out.tags = [...document.querySelectorAll("#body .apkdctag")].map(t => t.textContent).join();
    sel.value = "Rugby"; sel.dispatchEvent(new Event("change")); await wait(30);
    out.shown = [...document.querySelectorAll("#body .lpnedit")].map(b => b.textContent).join(); out.info = document.getElementById("fltInfo").textContent;
    const tot = document.querySelector("#sum .sumbtn"); if (tot) { tot.click(); await wait(30); out.sumClear = sel.value === ""; tot.click(); await wait(30); }
    sel.value = "Rugby"; render(); const simple0 = cfg.simple; cfg.simple = true; applySimple(); await wait(30); out.simpleClear = sel.value === "" && document.querySelectorAll("#body .lpnedit").length === 5; cfg.simple = simple0; applySimple(); await wait(30);
    sel.value = "Rugby"; render();
    rows = rows.filter(r => !/^(RBY|IM)/.test(r.lpn)); save(); render(); await wait(30); out.gone = sel.value + "|" + document.querySelectorAll("#body .lpnedit").length;
    out.torch = LPN_APK_SCANSTATE().autoTorch; localStorage.setItem("lpnapkautotorch", "off"); out.torchOff = LPN_APK_SCANSTATE().autoTorch; localStorage.removeItem("lpnapkautotorch");
    openHelp("settings", "Settings"); await wait(100); out.setting = !!document.getElementById("apkAutoTorch") && document.getElementById("apkAutoTorch").checked; closeHelp();
    sel.value = ""; rows = keep; save(); render(); return out; });
  check("with pallets from more than one DC, each row has a DC tag and the filters get a DC filter (none for one DC)", s.oneHidden && s.oneTags === 0 && s.opts === "All DCs,Rugby,Runcorn,Vault,Other" && s.tags === "Vault,Rugby,Rugby,Runcorn,Other", s);
  check("the DC filter shows only that DC's pallets, and goes back to All DCs when that DC's pallets are gone, a total is tapped or Simple view is turned on", s.shown === "RBY006292801,IM0012345701" && /^Showing 2 of 5 pallets/.test(s.info) && s.gone === "|3" && s.sumClear && s.simpleClear, s);
  check("the camera scanner's automatic torch is on unless switched off in Settings › Android app", s.torch === true && s.torchOff === false && s.setting, s);
  // Polish: one filled orange main action per screen, sentence-case Settings labels, line icons for status characters.
  s = await page.evaluate(async () => { const wait = ms => new Promise(r => setTimeout(r, ms)), bg = id => getComputedStyle(document.getElementById(id)).backgroundColor, ac = (() => { const d = document.createElement("i"); d.style.color = getComputedStyle(document.documentElement).getPropertyValue("--ac"); document.body.appendChild(d); const c = getComputedStyle(d).color; d.remove(); return c; })(), out = {};
    LPN_APK_MODE("cmp"); await wait(30); out.check = bg("cmpCheck") === ac; out.export = bg("cmpExpBtn") !== ac; out.photo = bg("cmpCamBtn") !== ac;
    LPN_APK_MODE("log"); await wait(30); const e = getComputedStyle(document.getElementById("rdExport")); out.dl = e.borderTopColor !== ac;
    openHelp("settings", "Settings"); await wait(100); out.labels = [...document.querySelectorAll("#panelBody h3, #panelBody .apksub")].filter(h => h.offsetParent).map(h => getComputedStyle(h).textTransform).every(t => t === "none");
    closeHelp(); const d = document.createElement("div"); d.textContent = "⚠ Not on the manifest"; document.body.appendChild(d); LPN_APK_GLYPHS(d); out.glyph = d.textContent + "|" + !!d.querySelector(".rdgi svg"); d.remove(); LPN_APK_MODE("menu"); return out; });
  check("only the main action is filled orange (Check results), not Export, Take photo or the log's download button; Settings labels aren't in capitals; status characters show as line icons",
    s.check && s.export && s.photo && s.dl && s.labels && s.glyph === "Not on the manifest|true", s);
  // The bottom bar on Home, Log and Check (marking the page), with the entry bar and the action bar just above it;
  // ↓ Latest in the middle; each row's remove button drawn as a line cross.
  s = await page.evaluate(async () => { const wait = ms => new Promise(r => setTimeout(r, ms)), keep = rows.slice(), out = {}, nav = document.getElementById("rdNav");
    const cur = () => [...nav.querySelectorAll("button[aria-current=page]")].map(b => b.textContent.trim()).join();
    rows = Array.from({ length: 30 }, (x, i) => ({ lpn: "VLT00404" + (1300 + i), type: "BB", fsdu: false })); save(); render();
    LPN_APK_MODE("log"); await wait(200); const nh = getComputedStyle(document.documentElement).getPropertyValue("--navh").trim();
    out.log = getComputedStyle(nav).display + "|" + cur() + "|" + (nh === Math.round(nav.getBoundingClientRect().height) + "px" && getComputedStyle(document.querySelector(".card.entry")).bottom === nh);
    LPN_APK_MODE("cmp"); await wait(80); const act = document.querySelector("#cmpSide>.act").getBoundingClientRect(); out.cmp = getComputedStyle(nav).display + "|" + cur() + "|" + (act.bottom <= nav.getBoundingClientRect().top + 2);
    LPN_APK_MODE("menu"); await wait(50); out.menu = cur();
    document.documentElement.classList.remove("apkm-menu"); document.documentElement.classList.add("apkm-cmp"); await wait(50); out.byClass = cur(); LPN_APK_MODE("menu"); await wait(50);
    LPN_APK_MODE("log"); await wait(50); const tb = document.getElementById("toLatest"), wasH = tb.hidden; tb.hidden = false; const tl = getComputedStyle(tb); out.latest = Math.abs(parseFloat(tl.left) - innerWidth / 2) < 2; tb.hidden = wasH;
    out.cross = !!document.querySelector("#body button.d svg") && document.querySelector("#body button.d").getAttribute("aria-label").startsWith("Delete ");
    rows = keep; save(); render(); LPN_APK_MODE("menu"); return out; });
  check("the bottom bar shows on Home, Log and Check, marking the page you're on, with the entry bar and Check's action bar just above it", s.log === "grid|Log|true" && /^grid\|Check\|true$/.test(s.cmp) && s.menu === "Home" && s.byClass === "Check", s);
  check("↓ Latest sits in the middle (clear of the remove buttons), and each row's remove button is a line cross labelled Delete <LPN>", s.latest && s.cross, s);
  // Follow phone on by default, once, only while the colours are the standard ones.
  s = await page.evaluate(async () => { const wait = ms => new Promise(r => setTimeout(r, ms)), out = { on: !!theme.follow, flag: localStorage.getItem("lpnapkfollow1") };
    const keepT = Object.assign({}, theme); theme = { bg: "#203040", ac: "#22aa88" }; localStorage.removeItem("lpnapkfollow1"); LPN_APK_FOLLOW1(); out.custom = !theme.follow && theme.bg === "#203040";
    theme = { bg: THEME_DEFAULT.bg, ac: THEME_DEFAULT.ac }; localStorage.setItem("lpnapkfollow1", "1"); LPN_APK_FOLLOW1(); out.once = !theme.follow;
    theme = keepT; saveTheme(); applyTheme(); return out; });
  await page.emulateMedia({ colorScheme: "light" }); await page.waitForTimeout(200); const lightBg = await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--bg").trim());
  await page.emulateMedia({ colorScheme: "dark" }); await page.waitForTimeout(200); const darkBg = await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--bg").trim());
  check("Follow phone is on by default in the Android app (paper when the phone is light, graphite when dark, with the new look), set once and only over the standard colours", s.on && s.flag === "1" && s.custom && s.once && /^#f6f5f2$/i.test(lightBg) && /^#111315$/i.test(darkBg), { s, lightBg, darkBg });
  // Results per DC in Manifest check.
  s = await page.evaluate(async () => { const wait = ms => new Promise(r => setTimeout(r, ms)); LPN_APK_MODE("cmp"); await wait(50);
    document.getElementById("cmpLogNums").value = "VLT004040801\nVLT004040802\nRBY006292401\nRUN0001830801"; document.getElementById("cmpNums").value = "VLT004040801\nVLT004040899\nRUN0001830801";
    document.getElementById("cmpCheck").click(); await wait(200);
    const one = [...document.querySelectorAll(".rddcres li")].map(li => li.className + ":" + li.textContent).join("|");
    document.getElementById("cmpLogNums").value = "VLT004040801"; document.getElementById("cmpNums").value = "VLT004040801"; document.getElementById("cmpCheck").click(); await wait(200);
    const single = !!document.querySelector(".rddcres"); document.getElementById("cmpClear") && document.getElementById("cmpClear").click(); await wait(50); return { one, single }; });
  check("Manifest check lists the results per DC, problems first, when the trailer had more than one DC", s.one === "mi:Vault1 missing · 1 extra · 1 matched|nm:Rugbyno manifest (1 on the log)|ok:Runcorn1 matched" && !s.single, s);
  // Clearing out old exported files.
  s = await page.evaluate(async () => { const wait = ms => new Promise(r => setTimeout(r, ms)), FS = window.Capacitor.Plugins.Filesystem, keepDir = window.__dir, del = [], day = 864e5, now = Date.now();
    const origDel = FS.deleteFile; FS.deleteFile = async o => { del.push(o.path); window.__dir = window.__dir.filter(f => "LPN Pallet Log/" + f.name !== o.path); };
    window.__dir = [{ name: "new.xlsx", mtime: now - day, size: 2048, type: "file", uri: "x" }, { name: "old.xlsx", mtime: now - 90 * day, size: 2048, type: "file", uri: "x" },
      { name: "old.pdf", mtime: now - 61 * day, size: 1048576 * 2, type: "file", uri: "x" }, { name: "lpn-backup-2026-01-01.json", mtime: now - 300 * day, size: 4096, type: "file", uri: "x" }];
    await LPN_APK_FILES(); await wait(100); const out = { bar: (document.getElementById("apkOldBar") || {}).textContent };
    document.getElementById("apkOldDel").click(); await wait(50); const a = document.querySelector(".apkask"); out.q = a && a.querySelector(".apkasktitle").textContent;
    a.querySelector("button").click(); await wait(200); out.del = del.sort().join(); out.msg = document.getElementById("apkFilesMsg").textContent; out.barAfter = !!document.getElementById("apkOldBar");
    window.__dir = Array.from({ length: 6 }, (x, i) => ({ name: "o" + i + ".pdf", mtime: now - 70 * day, size: 10, type: "file", uri: "x" })); localStorage.removeItem("lpnapkoldask"); closeHelp(); await wait(50);
    document.querySelectorAll(".apkask").forEach(x => x.remove()); await LPN_APK_OFFEROLD(); const o = document.querySelector(".apkask"); out.offer = o && o.querySelector(".apkasktitle").textContent; if (o) o.remove();
    await LPN_APK_OFFEROLD(); out.again = !!document.querySelector(".apkask");
    FS.deleteFile = origDel; window.__dir = keepDir; localStorage.removeItem("lpnapkoldask"); return out; });
  check("Exported files offers to delete files over 60 days old (keeping the newest backup), and deletes them only after its question", s.bar === "2 files are more than 60 days old (2.0 MB).Delete old files" && /^Delete 2 exported files more than 60 days old\? They can’t be got back\. Your newest backup is kept\.$/.test(s.q) && s.del === "LPN Pallet Log/old.pdf,LPN Pallet Log/old.xlsx" && s.msg === "Deleted 2 old files." && !s.barAfter, s);
  check("with 5 or more old files the app offers (at most once a month) to show them, without deleting anything", s.offer === "6 exported files are more than 60 days old. Look at them and clear them out to free space?" && !s.again, s);
  // Carry on scanning.
  s = await page.evaluate(async () => { const N = window.Capacitor.Plugins.LpnNative; document.querySelectorAll(".apkask").forEach(a => a.remove()); N.calls = []; LPN_APK_CARRYON(); const a = document.querySelector(".apkask");
    const out = { q: a && a.querySelector(".apkasktitle").textContent, b: a ? [...a.querySelectorAll("button")].map(x => x.textContent).join() : "" }; a.querySelector("button").click(); await new Promise(r => setTimeout(r, 300));
    out.started = N.calls.filter(c => c[0] === "scanner").length; N.listeners.nativeScanClosed({ reason: "done" }); rows = []; save(); render(); LPN_APK_CARRYON(); out.empty = !!document.querySelector(".apkask"); return out; });
  check("with a delivery in progress, opening the app offers Carry on scanning, which opens the scanner", s.q === "Delivery in progress: 1 of 20." && s.b === "Carry on scanning,Cancel" && s.started === 1 && !s.empty, s);
  // Bigger buttons.
  s = await page.evaluate(async () => { const wait = ms => new Promise(r => setTimeout(r, ms)); openHelp("settings", "Settings"); await wait(100); const c = document.getElementById("apkBig"); c.click(); await wait(50); closeHelp();
    const h = id => Math.round(document.getElementById(id).getBoundingClientRect().height), out = { on: document.documentElement.classList.contains("apkbig"), add: h("add"), wide: document.documentElement.scrollWidth <= innerWidth };
    openHelp("settings", "Settings"); await wait(100); document.getElementById("apkBig").click(); await wait(50); closeHelp(); out.off = !document.documentElement.classList.contains("apkbig"); return out; });
  check("Bigger buttons makes Add and the other main buttons at least 60 px tall, without the page getting wider", s.on && s.add >= 60 && s.wide && s.off, s);
  // The scanner's frame flashes green for an added pallet, orange for a check.
  s = await page.evaluate(async () => { const N = window.Capacitor.Plugins.LpnNative, wait = ms => new Promise(r => setTimeout(r, ms)); rows = []; save(); render(); N.calls = [];
    lastAt = 0; N.listeners.nativeScan({ values: ["VLT004040601"] }); await wait(50); lastAt = 0; N.listeners.nativeScan({ values: ["VLT004040601"] }); await wait(50);
    const st = N.calls.filter(c => c[0] === "status").map(c => c[3] + ":" + c[2]); hideCheck(); N.listeners.nativeScanClosed({ reason: "check" }); return st; });
  check("the scanner's frame flashes green when a pallet is added and orange for a check (which closes the scanner)", s.join() === "ok:false,warn:true", s);
  // Questions are Android-style bottom sheets; tapping the dimmed page closes them (unless they must be answered).
  s = await page.evaluate(async () => { rows = [{ lpn: "VLT004040611", type: "BB", fsdu: false }]; save(); render(); document.querySelectorAll(".apkask").forEach(a => a.remove()); LPN_APK_CARRYON(); await new Promise(r => setTimeout(r, 400)); // after it has slid up
    const a = document.querySelector(".apkask"), sh = a && a.querySelector(".apksheet"), r = sh && sh.getBoundingClientRect(), out = { sheet: !!sh, atBottom: r && Math.abs(r.bottom - innerHeight) < 2, full: r && Math.round(r.width) === innerWidth, dim: getComputedStyle(a).backgroundColor, solid: (() => { const c = getComputedStyle(sh).backgroundColor.match(/[\d.]+/g); return !!c && (c.length < 4 || +c[3] === 1); })() };
    sh.querySelector(".apkasktitle").click(); out.stillOpen = !!document.querySelector(".apkask"); a.click(); out.closed = !document.querySelector(".apkask"); return out; });
  check("questions slide up as a solid bottom sheet over a dimmed page, and tapping the dimmed part closes them", s.sheet && s.atBottom && s.full && s.solid && /rgba\(0, 0, 0, 0\.45\)/.test(s.dim) && s.stillOpen && s.closed, s);
  // A light tap on the main buttons, with Vibrate on.
  s = await page.evaluate(() => { const N = window.Capacitor.Plugins.LpnNative, fire = id => document.getElementById(id).dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
    N.calls = []; cfg.vibrate = true; fire("add"); fire("histBtn"); const on = N.calls.filter(c => c[0] === "tap").length; cfg.vibrate = false; fire("add"); const off = N.calls.filter(c => c[0] === "tap").length - on; cfg.vibrate = true; return { on, off }; });
  check("a light tap on the main buttons (Add, types, Scan…), not others, and none with Vibrate off", s.on === 1 && s.off === 0, s);
  // The status and navigation bars follow the app's colours.
  s = await page.evaluate(async () => { const N = window.Capacitor.Plugins.LpnNative, wait = ms => new Promise(r => setTimeout(r, ms)); N.calls = [];
    theme = { bg: "#f2f2f2", ac: "#0b3d91" }; applyTheme(); await wait(50); const light = N.calls.filter(c => c[0] === "bars").pop();
    theme = { bg: "#0c1830", ac: "#ff8a2a" }; applyTheme(); await wait(50); const dark = N.calls.filter(c => c[0] === "bars").pop(); return { light, dark }; });
  check("the status and navigation bars take the app's background colour, with dark icons on a light theme", s.light && s.light[1] === "#f2f2f2" && s.light[2] === true && s.dark && s.dark[1] === "#0c1830" && s.dark[2] === false, s);
  // All in: at the expected count the scanner says so and Done stands out.
  s = await page.evaluate(async () => { const N = window.Capacitor.Plugins.LpnNative, wait = ms => new Promise(r => setTimeout(r, ms)); rows = []; document.getElementById("expect").value = "2"; save(); render(); N.calls = [];
    const orig = N.scanStatus; N.scanStatus = async o => { N.calls.push(["st", o.text, o.state && o.state.allIn]); return orig(o); };
    lastAt = 0; N.listeners.nativeScan({ values: ["VLT004040701"] }); await wait(50); lastAt = 0; N.listeners.nativeScan({ values: ["VLT004040702"] }); await wait(50); lastAt = 0; N.listeners.nativeScan({ values: ["VLT004040703"] }); await wait(50);
    N.scanStatus = orig; const st = N.calls.filter(c => c[0] === "st"); N.listeners.nativeScanClosed({ reason: "done" }); document.getElementById("expect").value = "20"; save(); return st.map(c => c[1] + "|" + c[2]); });
  check("at the expected count the scanner says 'all in' and highlights Done; over it, 'more than expected'", /· 1 of 2\|false$/.test(s[0]) && /· 2 of 2, all in\|true$/.test(s[1]) && /· 3 of 2, more than expected\|true$/.test(s[2]), s);
  // Spoken count.
  s = await page.evaluate(async () => { const N = window.Capacitor.Plugins.LpnNative, wait = ms => new Promise(r => setTimeout(r, ms)); rows = []; save(); render(); N.calls = [];
    addValue("VLT004040411"); const off = N.calls.filter(c => c[0] === "speak").length;
    localStorage.setItem("lpnapkspeak", "on"); addValue("VLT004040412"); document.getElementById("lpn").value = "VLT004040412"; add(); lastAdded = null; await wait(50);
    document.getElementById("lpn").value = "VLT004040412"; add(); await wait(100); const said = N.calls.filter(c => c[0] === "speak").map(c => c[1]); hideCheck(); localStorage.removeItem("lpnapkspeak"); return { off, said }; });
  check("with Say the count on, the count is said after each pallet and a warning is named (off by default)", s.off === 0 && s.said[0] === "2 of 20" && s.said.includes("Already logged"), s);
  // Low battery.
  s = await page.evaluate(async () => { const wait = ms => new Promise(r => setTimeout(r, ms)); rows = [{ lpn: "VLT004040421", type: "BB", fsdu: false }]; exported = null; save(); render();
    window.__batt = { level: 40, charging: false }; await LPN_APK_BATTERY(); const high = !!document.querySelector(".apkask");
    window.__batt = { level: 14, charging: true }; await LPN_APK_BATTERY(); const charging = !!document.querySelector(".apkask");
    window.__batt = { level: 14, charging: false }; await LPN_APK_BATTERY(); const a = document.querySelector(".apkask"), low = a ? { q: a.querySelector(".apkasktitle").textContent, b: [...a.querySelectorAll("button")].map(x => x.textContent).join() } : null;
    if (a) a.remove(); await LPN_APK_BATTERY(); const again = !!document.querySelector(".apkask"); window.__batt = null; return { high, charging, low, again }; });
  check("at 15% battery or less (not charging) with pallets not exported, it offers to export or back up, once", !s.high && !s.charging && s.low && s.low.q === "Battery at 14%. Export or back up the log now, so nothing is lost if the phone runs out." && s.low.b === "Download (Excel),Back up,Cancel" && !s.again, s);
  // The phone's colours.
  s = await page.evaluate(async () => { const wait = ms => new Promise(r => setTimeout(r, ms)); openHelp("settings", "Settings"); await wait(200); const b = document.getElementById("apkColours"), shown = b && !b.hidden; b.click(); await wait(100);
    const out = { shown, bg: getComputedStyle(document.documentElement).getPropertyValue("--bg").trim(), saved: JSON.parse(localStorage.getItem("lpntheme") || "{}") }; document.getElementById("setReset").click(); closeHelp(); return out; });
  check("Use the phone's colours takes Android's wallpaper colours for the app (Reset goes back)", s.shown && s.bg === "#1a1c1e" && s.saved.bg === "#1a1c1e" && s.saved.ac === "#9ecaff", s);
  // A scanner connecting or dropping off.
  s = await page.evaluate(() => { const N = window.Capacitor.Plugins.LpnNative; N.listeners.scanner({ connected: true, name: "CS3070" }); const on = document.getElementById("apkToast").textContent;
    N.listeners.scanner({ connected: false, name: "CS3070" }); return { on, off: document.getElementById("apkToast").textContent }; });
  check("a Bluetooth or USB scanner connecting or dropping off is shown", s.on === "Scanner connected: CS3070." && s.off === "Scanner disconnected: CS3070. Scans won’t reach the app until it reconnects.", s);

  // Exported files.
  s = await page.evaluate(async () => { const N = window.Capacitor.Plugins.LpnNative, wait = ms => new Promise(r => setTimeout(r, ms)); if (scanning) stopScan(); N.calls = []; window.__share = [];
    window.__dir = [{ name: "LPN-log-2026-11-18.xlsx", type: "file", size: 9000, mtime: 1763460000000, uri: "file:///docs/a.xlsx" }, { name: "LPN-log-2026-11-19.pdf", type: "file", size: 52000, mtime: 1763550000000, uri: "file:///docs/b.pdf" }, { name: "sub", type: "directory" }];
    document.getElementById("apkFilesBtn").click(); await wait(200);
    const items = [...document.querySelectorAll(".apkfiles li")].map(li => ({ name: li.querySelector(".apkfname").textContent, btns: [...li.querySelectorAll("button")].map(b => b.textContent).join() }));
    const first = document.querySelectorAll(".apkfiles li")[0], btn = t => [...first.querySelectorAll("button")].find(b => b.textContent === t);
    btn("Print").click(); await wait(100); btn("Share").click(); await wait(100); btn("Open").click(); await wait(100);
    const out = { title: document.getElementById("panelTitle").textContent, items, calls: N.calls.filter(c => c[0] !== "decode"), share: window.__share.map(x => x.files) };
    window.__dir = []; closeHelp(); return out; });
  check("Exported files lists the saved files newest first, to open, share or print (PDFs) again", s.title === "Exported files" && s.items.length === 2 && s.items[0].name === "LPN-log-2026-11-19.pdf" && s.items[0].btns === "Open,Share,Save to…,Print" && s.items[1].btns === "Open,Share,Save to…"
    && JSON.stringify(s.calls) === '[["print","LPN-log-2026-11-19","JVBER"],["open","LPN-log-2026-11-19.pdf"]]' && JSON.stringify(s.share) === '[["file:///docs/b.pdf"]]', s);
  // The camera: explained once, before Android asks.
  s = await page.evaluate(async () => { const wait = ms => new Promise(r => setTimeout(r, ms)), App = window.Capacitor.Plugins.App; localStorage.removeItem("lpnapkcam"); window.__camAllowed = false;
    const inp = document.getElementById("file"), real = inp.click; let picked = 0; inp.click = () => { picked++; };
    document.getElementById("photo").click(); await wait(100);
    const a = document.querySelector(".apkask"), q = { text: a && a.textContent, btns: a ? [...a.querySelectorAll("button")].map(b => b.textContent).join() : "", picked };
    window.Capacitor.Plugins.LpnNative.listeners.back(); q.afterBack = !!document.querySelector(".apkask");
    document.querySelector(".apkask button").click(); await wait(100); q.pickedAfter = picked; q.kept = localStorage.getItem("lpnapkcam");
    document.getElementById("photo").click(); await wait(100); q.again = !!document.querySelector(".apkask"); q.pickedAgain = picked;
    inp.click = real; window.__camAllowed = true; return q; });
  check("before Android first asks for the camera, the app says what it's for (once, Continue only)", /uses the camera to scan pallet barcodes/.test(s.text || "") && s.btns === "Continue" && s.picked === 0 && s.afterBack && s.pickedAfter === 1 && s.kept === "1" && !s.again && s.pickedAgain === 2, s);
  s = await page.evaluate(async () => (await (await fetch("scan.js")).text()).includes("Allow the camera for LPN Pallet Log in your phone’s Settings › Apps"));
  check("if the camera is refused, the message says where Android keeps the setting", s === true, s);

  // Storage: the app's own, without the browser's limit; what was saved before is copied across once.
  s = await page.evaluate(async () => { const st = window.LpnStore._map; rows = [{ lpn: "VLT004040201", type: "BB", fsdu: false }]; save();
    openHelp("settings", "Settings"); await new Promise(r => setTimeout(r, 100)); const v = document.getElementById("apkVer").textContent; closeHelp();
    return { flag: window.LPN_APK_STORE === true, copied: st.get("lpnmigtest"), inStore: /VLT004040201/.test(st.get("lpnlog") || ""), inBrowser: /VLT004040201/.test(window.__realLS.getItem("lpnlog") || ""), viaApp: localStorage.getItem("lpnmigtest"), v }; });
  check("the app keeps its data in its own storage (no 10 MB limit), copied across from before, and Settings shows how much", s.flag && s.copied === "from before" && s.inStore && !s.inBrowser && s.viaApp === "from before" && /Data on this phone: \d/.test(s.v), s);
  // Save to…
  s = await page.evaluate(async () => { const N = window.Capacitor.Plugins.LpnNative, wait = ms => new Promise(r => setTimeout(r, ms)); N.calls = []; rows = [{ lpn: "VLT004040265", type: "BB", fsdu: false }]; document.getElementById("expect").value = ""; save(); render();
    document.getElementById("dl").click(); for (let i = 0; i < 100 && !document.getElementById("apkSaved"); i++) await wait(100);
    [...document.querySelectorAll("#apkSaved button")].find(b => b.textContent === "Save to…").click(); await wait(200);
    window.__dir = [{ name: "LPN-log-2026-11-19.pdf", type: "file", size: 52000, mtime: 1763550000000, uri: "file:///docs/b.pdf" }];
    document.getElementById("apkFilesBtn").click(); await wait(200); [...document.querySelectorAll(".apkfiles button")].find(b => b.textContent === "Save to…").click(); await wait(200);
    window.__dir = []; closeHelp(); return N.calls.filter(c => c[0] === "saveAs"); });
  check("Save to… hands the file to Android's own save screen, from the Saved bar and from Exported files", s.length === 2 && /^LPN-log-.+\.xlsx$/.test(s[0][1]) && s[0][2] === "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" && s[0][3] === "UEsDB"
    && s[1][1] === "LPN-log-2026-11-19.pdf" && s[1][2] === "application/pdf" && s[1][3] === "JVBER", s);
  // The Continue shortcut follows the delivery.
  s = await page.evaluate(async () => { const N = window.Capacitor.Plugins.LpnNative, wait = ms => new Promise(r => setTimeout(r, ms)); rows = []; save(); await wait(1300); N.calls = [];
    addValue("VLT004040301"); addValue("VLT004040302"); await wait(1300); const two = N.calls.filter(c => c[0] === "delivery").map(c => c[1]);
    rows = []; save(); await wait(1300); const none = N.calls.filter(c => c[0] === "delivery").map(c => c[1]); return { two, none }; });
  check("the Continue shortcut says how many pallets the delivery has, and goes when the log is cleared", s.two.join() === "Continue: 2 pallets" && s.none.join("|") === "Continue: 2 pallets|", s);
  // From the Manifest check scrolled to the top (where the entry bar slides away on a phone).
  await page.evaluate(async () => { const b = document.getElementById("cmpBody"); if (b.hidden) document.getElementById("cmpToggle").click(); document.getElementById("cmpCard").scrollIntoView({ block: "start" }); window.dispatchEvent(new Event("scroll")); await new Promise(r => setTimeout(r, 200)); });
  const slid = await page.evaluate(() => { LPN_APK_MODE("cmp"); return LPN_APK_MODE() === "cmp"; }); // the Manifest check's own page
  await open({ action: "continue" });
  s = await page.evaluate(() => { const a = document.activeElement, l = document.getElementById("lpn"); const out = { f: a ? (a.id || a.tagName + "." + a.className + ":" + (a.textContent || "").slice(0, 40)) : "", mode: l.getAttribute("inputmode"), page: LPN_APK_MODE() };
    l.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true })); out.after = l.getAttribute("inputmode"); return out; });
  check("the Continue shortcut goes back to the LPN box (without the keyboard until it's tapped), even from the Manifest check's page", s.f === "lpn" && s.mode === "none" && s.after !== "none" && slid && s.page === "log", { s, slid });
  // Android-style controls.
  s = await page.evaluate(async () => { openHelp("settings", "Settings"); await new Promise(r => setTimeout(r, 100)); const c = document.querySelector("#panelBody label.chk > input[type=checkbox]"), cs = getComputedStyle(c);
    const out = { appearance: cs.appearance, w: cs.width, role: c.type }; closeHelp();
    const b = document.getElementById("histBtn"), r = b.getBoundingClientRect(); b.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, clientX: r.left + 5, clientY: r.top + 5 }));
    out.ripple = !!b.querySelector(".apkripple"); out.text = b.textContent;
    const q = document.querySelector(".helpq"), before = getComputedStyle(q).position; q.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true })); out.helpq = [before, getComputedStyle(q).position];
    return out; });
  check("Android-style switches in Settings (still checkboxes) and a ripple where a button is pressed, without changing buttons' text or position", s.appearance === "none" && s.w === "52px" && s.role === "checkbox" && s.ripple && s.text === "Saved deliveries" && s.helpq[0] === s.helpq[1], s);

  // Warehouse handheld scanners: each scan goes where it belongs.
  s = await page.evaluate(async () => { const wait = ms => new Promise(r => setTimeout(r, ms)), N = window.Capacitor.Plugins.LpnNative, out = {};
    N.calls = []; LPN_APK_SYNCHAND(); await wait(50); out.on = N.calls.some(c => c[0] === "hand" && c[1] === true);
    document.querySelectorAll(".apkask").forEach(a => a.remove()); closeHelp(); if (document.activeElement) document.activeElement.blur();
    ["flt", "fltType", "fltFsdu"].forEach(id => { const e = document.getElementById(id); if (e) e.value = ""; }); // no search or filter left by an earlier check
    rows = []; save(); render(); LPN_APK_MODE("log"); document.querySelector('#tyb button[data-t="BB"]').click(); LPN_APK_MODE("menu"); // BB (an FPP pallet opens its description box)
    N.listeners.hwScan({ code: "VLT004040703" }); await wait(150); out.log = LPN_APK_MODE() + ":" + rows.map(r => r.lpn).join();
    if (!rows.length) return Object.assign(out, { act: document.activeElement && (document.activeElement.id || document.activeElement.tagName), panel: !document.getElementById("panel").hidden, chk: !document.getElementById("chkBar").hidden, toast: (document.getElementById("apkToast") || {}).textContent, msg: document.getElementById("msg").textContent });
    const eb = document.querySelector("#body .lpnedit"); if (!eb) return Object.assign(out, { noRow: document.getElementById("body").innerHTML.slice(0, 200) });
    eb.click(); await wait(100); const d = document.querySelector(".descline input"); if (d) d.focus();
    N.listeners.hwScan({ code: "VLT004040711" }); await wait(150); out.fromEdit = !document.querySelector(".dmgrow") && rows.map(r => r.lpn).join();
    document.getElementById("rdSearch").click(); const f = document.getElementById("flt"); f.focus(); N.listeners.hwScan({ code: "VLT004040703" }); await wait(100); out.search = f.value + ":" + rows.length; f.value = ""; f.dispatchEvent(new Event("input", { bubbles: true })); f.blur(); document.getElementById("rdSearch").click();
    LPN_APK_MODE("cmp"); document.getElementById("cmpNums").value = ""; N.listeners.hwScan({ code: "QUB001899182" }); await wait(100); out.cmp = document.getElementById("cmpNums").value.trim() + ":" + rows.length;
    document.getElementById("cmpNums").value = ""; LPN_APK_MODE("log"); rows = []; save(); render(); return out; });
  check("a handheld scanner is set up on opening, and a scan from the menu is logged as the next pallet on the log's page", s.on && s.log === "log:VLT004040703", s);
  s.glow = await page.evaluate(async () => { const N = window.Capacitor.Plugins.LpnNative; LPN_APK_MODE("log"); rows = []; save(); render(); const seen = [];
    const g = () => (document.getElementById("apkGlow") || {}).className || "";
    N.listeners.hwScan({ code: "VLT004040729" }); await new Promise(r => setTimeout(r, 90)); seen.push(g());
    await new Promise(r => setTimeout(r, 500)); N.listeners.hwScan({ code: "VLT004040729" }); await new Promise(r => setTimeout(r, 90)); seen.push(g());
    const sk = document.getElementById("chkSkip"); if (sk && !document.getElementById("chkBar").hidden) sk.click(); rows = []; save(); render(); return seen.join(","); });
  check("a handheld scan flashes the screen's edge green, or orange when the same pallet is scanned again", s.glow === "ok,warn", s.glow);
  check("a handheld scan closes an open pallet edit and is logged, goes into a box being filled in, and on the Manifest check's page into the manifest numbers", s.fromEdit === "VLT004040703,VLT004040711" && s.search === "VLT004040703:2" && s.cmp === "QUB001899182:2", s);
  // Opening: the page was hidden (android-head.js) only until the Android layout was ready; no second photo reader
  // (removed in build 10); no Guide or Changelog videos in the app.
  s = await page.evaluate(async () => ({ head: !!document.querySelector('head script[src="android-head.js"]'), boot: document.documentElement.classList.contains("apkboot"),
    vis: getComputedStyle(document.body).visibility, ocr: typeof window.LPN_OCR, media: await fetch("media/demo.mp4").then(r => r.ok, () => false) }));
  check("the page opens hidden on its own colour and shows once the Android layout is ready", s.head && !s.boot && s.vis === "visible", s);
  check("no phone text reader setting for photos, and no Guide or Changelog videos inside the app", s.ocr === "undefined" && !s.media, s);
  // An FPP pallet's edit row (Description, damage, Refused): full width, and the last pallets scroll clear of the docked
  // entry panel (build 12 squeezed Description to a few pixels and left the last rows under the panel).
  s = await page.evaluate(async () => {
    const wait = ms => new Promise(r => setTimeout(r, ms)), keep = rows.slice();
    rows = []; for (let i = 1; i <= 5; i++) rows.push({ lpn: "QUB00196750" + i, type: "BB", fsdu: false }); rows.push({ lpn: "Q0003500295", type: "FPP", fsdu: false });
    save(); render(); LPN_APK_MODE("log"); await wait(300);
    const e = [...document.querySelectorAll("#body .lpnedit")].find(i => (i.value || i.textContent).trim() === "Q0003500295"); e.focus(); e.click(); await wait(400);
    window.scrollTo(0, document.documentElement.scrollHeight); await wait(300);
    const d = document.querySelector("#body tr.dmgrow"), di = d && d.querySelector(".descline input"), en = document.querySelector(".card.entry");
    const b = d && [...d.querySelectorAll("button")].find(x => x.textContent.trim() === "Crushed");
    const out = { desc: di ? Math.round(di.getBoundingClientRect().width) : 0, row: d ? Math.round(d.getBoundingClientRect().width) : 0, gap: d ? Math.round(en.getBoundingClientRect().top - d.getBoundingClientRect().bottom) : null,
      btn: b ? getComputedStyle(b).borderTopWidth : null };
    if (document.activeElement) document.activeElement.blur(); await wait(200); rows = keep; save(); render(); return out; });
  check("an FPP pallet's Description box and damage buttons use the row's full width, and the last pallet's edit row scrolls clear of the entry panel", s.desc > s.row * 0.6 && s.gap >= 0 && s.btn !== "0px", s);
  // "Is this logged?" from This delivery: the phone's scanner only checks (green in the log, orange not), adds nothing,
  // offers no Remove last, and ends when it closes.
  s = await page.evaluate(async () => {
    const N = window.Capacitor.Plugins.LpnNative, wait = ms => new Promise(r => setTimeout(r, ms)), keep = rows.slice(), out = {};
    if (scanning) stopScan(); rows = [{ lpn: "VLT004040273", type: "FPP", fsdu: false }, { lpn: "QUB001899182", type: "BB", fsdu: true }]; save(); render(); LPN_APK_MODE("log"); await wait(200);
    document.getElementById("rdMenuBtn").click(); await wait(200);
    const item = [...document.querySelectorAll(".apkask button")].find(b => /Is this logged\?/.test(b.textContent)); out.item = !!item; N.calls = [];
    if (item) item.click(); await wait(300);
    const st = N.calls.filter(c => c[0] === "status"); out.started = N.calls.some(c => c[0] === "scanner") && checkScan === true;
    out.intro = st.length ? /Checking only/.test(st[0][1] || "") : false; out.undo = window.LPN_APK_SCANSTATE().canUndo;
    lastAt = 0; N.calls = []; N.listeners.nativeScan({ values: ["QUB001899182"] }); await wait(80); const a = N.calls.filter(c => c[0] === "status").pop();
    lastAt = 0; lastCode = ""; N.calls = []; N.listeners.nativeScan({ values: ["RBY006291167"] }); await wait(80); const b = N.calls.filter(c => c[0] === "status").pop();
    out.hit = a && a[1] + "|" + a[3]; out.miss = b && b[1] + "|" + b[3]; out.n = rows.length;
    N.listeners.nativeScanClosed({ reason: "done" }); await wait(50); out.off = checkScan === false;
    rows = keep; save(); render(); return out; });
  check("This delivery › Is this logged? opens the phone's scanner in check-only mode (green if logged, orange if not, nothing added, no Remove last) and ends when it closes",
    s.item && s.started && s.intro && s.undo === false && s.hit === "Logged as #2 · BB + FSDU: QUB001899182|ok" && s.miss === "Not in this log: RBY006291167|warn" && s.n === 2 && s.off, s);
  // Swipe a row left past 40% to remove it (with Undo); a short swipe springs back; up-and-down is left to scrolling.
  s = await page.evaluate(async () => {
    const wait = ms => new Promise(r => setTimeout(r, ms)), keep = rows.slice(), out = {};
    rows = ["VLT004040281", "VLT004040282", "VLT004040283"].map(l => ({ lpn: l, type: "BB", fsdu: false })); save(); render(); LPN_APK_MODE("log"); await wait(200);
    const tr = () => [...document.querySelectorAll("#body>tr")].find(t => t.textContent.includes("VLT004040282"));
    const swipe = async (t, dx) => { const r = t.getBoundingClientRect(), x = r.left + r.width * 0.6, y = r.top + r.height / 2, o = { pointerId: 7, pointerType: "touch", bubbles: true, clientY: y };
      const td = t.querySelector("td:nth-child(2)") || t; td.dispatchEvent(new PointerEvent("pointerdown", Object.assign({ clientX: x }, o)));
      for (let i = 1; i <= 6; i++) { td.dispatchEvent(new PointerEvent("pointermove", Object.assign({ clientX: x + dx * i / 6 }, o))); await wait(10); }
      td.dispatchEvent(new PointerEvent("pointerup", Object.assign({ clientX: x + dx }, o))); await wait(150); };
    await swipe(tr(), -60); out.short = rows.length + "|" + (tr() ? tr().style.transform : "gone");
    await swipe(tr(), -(tr().getBoundingClientRect().width * 0.6)); out.long = rows.map(r => r.lpn).join();
    const u = [...document.querySelectorAll("#undoBar button, .undo button")].find(b => /Undo/.test(b.textContent)); out.undo = !!u; if (u) u.click(); await wait(100); out.back = rows.length;
    rows = keep; save(); render(); return out; });
  check("swiping a row left past 40% removes it with Undo; a short swipe springs back", s.short === "3|" && s.long === "VLT004040281,VLT004040283" && s.undo && s.back === 3, s);
  // Smart glasses: off by default; switched on, a notification follows the count; empty log or off removes it.
  s = await page.evaluate(async () => {
    const N = window.Capacitor.Plugins.LpnNative, wait = ms => new Promise(r => setTimeout(r, ms)), g = () => N.calls.filter(c => c[0] === "glasses");
    try { localStorage.removeItem("lpnapkglasses"); } catch (e) {}
    N.calls.length = 0; rows = [{ lpn: "VLT004040281", type: "BB", fsdu: false }]; save(); render(); await wait(500);
    const offFirst = g().filter(c => c[1] !== "off").length;
    openHelp("settings", "Settings"); await wait(200); const box = document.getElementById("apkGlasses"), shown = !!box, def = box && box.checked;
    box.checked = true; box.dispatchEvent(new Event("change")); await wait(100); closeHelp();
    document.getElementById("expect").value = "5"; document.getElementById("expect").dispatchEvent(new Event("input"));
    rows.push({ lpn: "QUB001899182", type: "FMCG", fsdu: true }); save(); render(); await wait(500);
    const after = g()[g().length - 1];
    rows = []; save(); render(); await wait(500); const cleared = g()[g().length - 1];
    try { localStorage.removeItem("lpnapkglasses"); } catch (e) {} document.getElementById("expect").value = "";
    return { offFirst, shown, def, after: after && after.slice(1).join("|"), cleared: cleared && cleared.join("|") };
  });
  check("Settings › Delivery progress notification: off by default; switched on, a notification follows the pallet count (an FSDU pallet shows under FSDU, not under its type); an empty log removes it",
    s.offFirst === 0 && s.shown && s.def === false && s.after === "2 of 5 pallets · 3 to go|BB 1 · FSDU 1 · Last QUB001899182|5|2" && s.cleared === "glasses|off", JSON.stringify(s));
  // Send counts to glasses: off by default; switched on, a broadcast with only the total and type counts after each change, and finished:true on Start new delivery.
  s = await page.evaluate(async () => {
    const N = window.Capacitor.Plugins.LpnNative, wait = ms => new Promise(r => setTimeout(r, ms)), g = () => N.calls.filter(c => c[0] === "glassCounts").map(c => c[1]);
    const keep = rows.slice(); try { localStorage.removeItem("lpnapkglasscounts"); } catch (e) {}
    N.calls.length = 0; rows = [{ lpn: "VLT004040281", type: "BB", fsdu: false }]; save(); render(); await wait(100);
    const offSent = g().length;
    openHelp("settings", "Settings"); await wait(200); const box = document.getElementById("apkGlassCounts"), shown = !!box, def = box && box.checked;
    box.checked = true; box.dispatchEvent(new Event("change")); await wait(50); closeHelp();
    N.calls.length = 0;
    rows.push({ lpn: "VLT004040282", type: "FMCG", fsdu: false }); save(); render(); await wait(50);     // added
    rows.push({ lpn: "QUB001899182", type: "BB", fsdu: true }); save(); render(); await wait(50);       // added (FSDU: not in the counts)
    rows[1] = Object.assign({}, rows[1], { type: "BB" }); save(); render(); await wait(50);            // edited
    rows.splice(0, 1); save(); render(); await wait(50);                                              // removed
    const same = g().length; save(); await wait(50); const noChange = g().length === same;           // a save with no pallet change sends nothing
    exported = { sig: logSig() }; newDelivery(); await wait(100);                                      // finished
    const sent = g(), all = sent.join(" ");
    try { localStorage.removeItem("lpnapkglasscounts"); } catch (e) {}
    rows = keep; save(); render();
    return { offSent, shown, def, sent, noChange, leak: /VLT|QUB|RBY|RUN/.test(all) };
  });
  check("Settings › Send counts to glasses: off by default and sends nothing; switched on, each add, edit and remove sends only the total and type counts, and Start new delivery sends finished:true",
    s.offSent === 0 && s.shown && s.def === false && s.noChange && !s.leak && JSON.stringify(s.sent) === JSON.stringify([
      '{"total":2,"counts":"{\\"BB\\":1,\\"FMCG\\":1}","finished":false}',
      '{"total":2,"counts":"{\\"BB\\":1,\\"FMCG\\":1}","finished":false}',
      '{"total":2,"counts":"{\\"BB\\":2}","finished":false}',
      '{"total":1,"counts":"{\\"BB\\":1}","finished":false}',
      '{"total":1,"counts":"{\\"BB\\":1}","finished":true}']), JSON.stringify(s));

  // Build 67's "six seven" joke is for the website only.
  s = await page.evaluate(() => ({ j: sixSeven(67), foot: document.getElementById("verText") ? document.getElementById("verText").textContent : "" }));
  check("the website's build 67 joke (six seven) isn't in the Android app", s.j === "" && !/six seven/.test(s.foot), s);

  // Fewer pallets than expected: the Export sheet asks first. The tenth pallet gets a longer buzz, Export says the totals
  // out loud (with the spoken count on), and the scanner hears about Night mode.
  s = await page.evaluate(async () => {
    const N = window.Capacitor.Plugins.LpnNative, wait = ms => new Promise(r => setTimeout(r, ms)), out = {};
    const keep = rows.slice(), ex0 = document.getElementById("expect").value;
    rows = []; for (let i = 1; i <= 9; i++) rows.push({ lpn: "VLT00404090" + i, type: i < 7 ? "BB" : "FPP", fsdu: false }); rows[0].dmg = "Wrap torn"; save(); render();
    document.getElementById("expect").value = "12";
    window.LPN_APK_EXPORTSHEET(); await wait(100);
    const sh = document.querySelector(".rdshort"); out.short = sh ? sh.querySelector("b").textContent : null; out.tilesHidden = !!document.querySelector(".rdtiles[hidden]");
    if (sh) sh.querySelector("button.p").click(); await wait(50); out.after = !document.querySelector(".rdshort") && !document.querySelector(".rdtiles[hidden]") && expAck === "12:9";
    document.querySelectorAll(".apkask").forEach(x => x.remove()); await wait(50);
    out.sum = window.LPN_APK_EXPSUM();
    N.calls = []; addValue("VLT004040910"); await wait(400); out.vib = N.calls.filter(c => c[0] === "vib").map(c => c[1]).join(" ");
    localStorage.setItem("lpnapknight", "on"); out.night = window.LPN_APK_SCANSTATE().night; localStorage.removeItem("lpnapknight");
    rows = keep; save(); render(); document.getElementById("expect").value = ex0; return out; });
  check("with fewer pallets than expected, Export asks first (Export anyway shows the choices, and the export doesn't ask again)", s.short === "9 of 12 expected pallets logged. Export anyway?" && s.tilesHidden && s.after, s);
  check("Export's spoken totals by type, damaged included", s.sum === "9 pallets: 6 BB, 3 FPP. 1 damaged.", s.sum);
  check("the tenth pallet gets a longer buzz after the usual one, and Night mode reaches the camera scanner", /\b0,450\b/.test(s.vib) && s.night === true, s);
  // A folder chosen for exports gets a copy of every export.
  s = await page.evaluate(async () => { const N = window.Capacitor.Plugins.LpnNative, wait = ms => new Promise(r => setTimeout(r, ms)); N.calls = [];
    openHelp("settings", "Settings"); await wait(150); const before = document.getElementById("apkDirNote").textContent; document.getElementById("apkDirPick").click(); await wait(100);
    const after = document.getElementById("apkDirNote").textContent; closeHelp();
    await LPN_APK_SAVE(new Blob(["%PDF-1.3"], { type: "application/pdf" }), "LPN log 22-11-2026.pdf"); await wait(100);
    const bar = (document.getElementById("apkSaved") || {}).textContent || "", folder = N.calls.filter(c => c[0] === "folder");
    const sb = document.getElementById("apkSaved"); if (sb) sb.remove(); localStorage.removeItem("lpnapkdir"); return { before, after, bar, folder }; });
  check("Settings › Android app can choose a folder (such as a synced Drive folder), and every export is then saved there too", /Choose a folder/.test(s.before) && / and in Drive\.$/.test(s.after) && /in Documents › LPN Pallet Log and in Drive\./.test(s.bar)
    && JSON.stringify(s.folder) === '[["folder","content://tree/drive","LPN log 22-11-2026.pdf","application/pdf"]]', s);

  // The photo reader is got ready as the Manifest check's page opens.
  s = await page.evaluate(async () => { LPN_APK_MODE("log"); const before = !!ocrW; LPN_APK_MODE("cmp");
    for (let i = 0; i < 60 && !ocrW; i++) await new Promise(r => setTimeout(r, 250));
    let ready = false; try { ready = !!(ocrW && await ocrW); } catch (e) {} LPN_APK_MODE("log"); return { before, ready }; });
  check("the photo reader starts as the Manifest check's page opens, so the first photo doesn't wait for it", s.ready, s);

  // Photo reading with only the files inside the app.
  const photos = load(OCR).filter(p => p.want && p.want.length);
  let right = 0, total = 0, extra = 0, bad = [];
  for (const ph of photos) { const r = await readJs(page, ph.file, ""); if (r.err) { bad.push(ph.name + ": " + r.err); continue; } const sc = score(ph.want, r.found); right += sc.right.length; total += ph.want.length; extra += sc.extra.length; }
  check("photo reading works offline: " + right + " of " + total + " LPNs right on the manifest photos" + (extra ? ", " + extra + " extra" : ""), !bad.length && total > 0 && right === total && !extra, bad);

  check("nothing tried to reach the internet", outside.length === 0, outside.slice(0, 10));
  check("no script errors", errors.length === 0, errors.slice(0, 5));
  await b.close(); srv.close();
  console.log((GH ? (failed ? "::error title=Offline app checks::" : "::notice title=Offline app checks::") : "\n") + passed + " passed, " + failed + " failed");
  process.exit(failed ? 1 : 0);
})().catch(e => { console.log((GH ? "::error title=Offline app checks::" : "") + (e.stack || e.message)); process.exit(1); });
