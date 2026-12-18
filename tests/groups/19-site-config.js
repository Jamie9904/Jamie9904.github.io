/* Checks: site config (config.js): features switched off, "in testing" notes, and a broken file. */
const { fs, path, ROOT, check, page } = require("../lib");
const vm = require("vm");
module.exports = async ({ browser, URL0 }) => {
  let p, s;
  console.log("Site config (config.js)");
  // The file as it is in the repo: it must run, and use only the known feature names with true or false.
  const src = fs.readFileSync(path.join(ROOT, "config.js"), "utf8");
  const known = JSON.parse(fs.readFileSync(path.join(ROOT, "core.js"), "utf8").match(/const FEATURES=(\[[^\]]*\])/)[1]);
  let cfg = null, err = "";
  let OP = Object.prototype;
  try { const ctx = vm.createContext({ window: {} }); vm.runInContext(src, ctx); cfg = ctx.window.LPN_CONFIG; OP = vm.runInContext("Object.prototype", ctx); } catch (e) { err = e.message; }
  const bad = [];
  if (cfg) {
    for (const part of ["features", "testing"]) { const o = cfg[part]; if (o !== undefined && (typeof o !== "object" || o === null || Array.isArray(o) || Object.getPrototypeOf(o) !== OP)) bad.push(part + " must be a plain { … } list"); }
    if (/__proto__|constructor|prototype/.test(src.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, ""))) bad.push("config.js may only contain the feature names");
  }
  if (cfg && !bad.length) {
    for (const part of ["features", "testing"]) for (const [k, v] of Object.entries(cfg[part] || {})) { if (!known.includes(k)) bad.push(part + "." + k + " isn't a known feature"); if (typeof v !== "boolean") bad.push(part + "." + k + " must be true or false"); }
    for (const k of known) if (!Object.prototype.hasOwnProperty.call(cfg.features || {}, k)) bad.push("features." + k + " is missing");
  }
  check("config.js runs and only uses known feature names with true or false", cfg && !bad.length, err || bad);

  const withConfig = async (width, body) => {
    const q = await page(browser, width);
    await q.route("**/config.js", r => r.fulfill({ status: 200, contentType: "text/javascript", body }));
    await q.goto(URL0); await q.waitForTimeout(400);
    return q;
  };
  const all = v => Object.fromEntries(known.map(k => [k, v]));

  // No flash of switched-off parts: config.js and boot.js run in the head, so styles.css hides them before the app's
  // scripts run. Shown here by blocking the app's scripts entirely: what's switched off still never shows.
  {
    const q = await page(browser, 375);
    await q.route("**/config.js", r => r.fulfill({ status: 200, contentType: "text/javascript", body: "window.LPN_CONFIG=" + JSON.stringify({ features: { palletLog: false, report: false, manifestCheck: true }, testing: {} }) + ";" }));
    await q.route(/\/(core|qr|scan|export|compare|panels)\.js$/, r => r.fulfill({ status: 200, contentType: "text/javascript", body: "" }));
    await q.goto(URL0); await q.waitForTimeout(200);
    s = await q.evaluate(() => { const shown = id => { const e = document.getElementById(id); return !!e && e.getClientRects().length > 0; };
      return { cls: [...document.documentElement.classList].filter(c => /^nf-|^cmponly$/.test(c)).sort().join(), log: shown("logCard"), entry: shown("entryCard"), del: shown("delCard"), report: shown("btnReport"), cmpBody: shown("cmpBody") }; });
    check("switched-off parts are hidden before the app's scripts run (no flash of the full page): boot.js marks them in the head", s.cls === "cmponly,nf-palletLog,nf-report" && !s.log && !s.entry && !s.del && !s.report && s.cmpBody, s);
    await q.close();
  }

  // The new look (newLook): on gives graphite and paper that follow the phone and IBM Plex Sans, marked on <html> from the
  // first frame; off keeps the navy look and Atkinson Hyperlegible; in testing adds a note above the colours in Settings.
  for (const [on, test] of [[true, true], [false, false]]) {
    p = await withConfig(375, "window.LPN_CONFIG=" + JSON.stringify({ features: { newLook: on }, testing: { newLook: test } }) + ";");
    await p.emulateMedia({ colorScheme: "dark" }); await p.waitForTimeout(150);
    s = await p.evaluate(async () => {
      const css = k => getComputedStyle(document.documentElement).getPropertyValue(k).trim();
      await document.fonts.ready;
      const out = { nl: document.documentElement.classList.contains("nl"), bg: css("--bg"), font: getComputedStyle(document.body).fontFamily };
      openHelp("settings", "Settings"); const b = document.getElementById("panelBody");
      out.note = !!b.querySelector('.testnote[data-test="newLook"]'); out.follow = document.getElementById("setFollow").checked; out.followText = document.getElementById("setFollow").closest("label").textContent;
      out.quick = [...b.querySelectorAll("#setThemes button")].map(x => x.textContent || x.getAttribute("aria-label")).join("|"); closeHelp();
      // Grouped LPNs (display only) and the bar of pallet types under the totals.
      rows = [{ lpn: "VLT004040281", type: "BB", fsdu: false }, { lpn: "QUB001899182", type: "FMCG", fsdu: false }, { lpn: "RUN001831102", type: "BB", fsdu: false }]; save();
      document.getElementById("expect").value = "5"; render();
      const e = document.querySelector("#body .lpnedit"); out.lpnText = e.textContent; out.groups = e.querySelectorAll(".lg").length;
      const bar = document.getElementById("tbar"); out.bar = bar && !bar.hidden && bar.getClientRects().length ? [...bar.children].filter(i => !i.hidden).map(i => i.className + i.style.flexGrow).join(",") : "";
      rows = []; save(); document.getElementById("expect").value = ""; render();
      return out; });
    if (on) {
      check("new look on: marked on <html>, graphite in dark mode, IBM Plex Sans, Follow phone on from the start, Graphite and Paper quick themes, and the in-testing note in Settings", s.nl && s.bg === "#111315" && /^"?IBM Plex Sans/.test(s.font) && s.follow && /graphite and orange/.test(s.followText) && /Graphite and orange/.test(s.quick) && s.note, s);
      check("new look on: LPNs show grouped in threes but their text stays the plain number, and a bar of pallet types (with what is still to come) sits under the totals", s.lpnText === "VLT004040281" && s.groups === 3 && s.bar === "bb2,fm1,left2", s);
    } else {
      check("new look off: the navy look and Atkinson Hyperlegible as before, Follow phone off, no note", !s.nl && s.bg === "#0c1830" && /^"?Atkinson Hyperlegible/.test(s.font) && !s.follow && /navy and orange/.test(s.followText) && !/Graphite/.test(s.quick) && !s.note, s);
      check("new look off: LPNs and totals as before (no grouping, no bar of pallet types)", s.lpnText === "VLT004040281" && s.groups === 0 && s.bar === "", s);
    }
    await p.ctx.close();
  }

  // New look: a grouped LPN never splits across lines (people read the last digits), and never pushes the page sideways.
  for (const [w, size] of [[480, "1"], [360, "1.25"]]) {
    p = await withConfig(w, "window.LPN_CONFIG=" + JSON.stringify({ features: { newLook: true }, testing: {} }) + ";");
    s = await p.evaluate(size => { cfg.size = size; applyCfg(); rows = [{ lpn: "VLT004040280", type: "Mixed", fsdu: false }, { lpn: "QUB001899182", type: "FMCG", fsdu: true }]; save(); render();
      const b = document.querySelector("#body .lpnedit"), r = document.createRange(); r.selectNodeContents(b);
      const tops = new Set([...r.getClientRects()].map(x => Math.round(x.top))); const out = { lines: tops.size, gap: getComputedStyle(b.querySelector(".lg")).marginLeft, page: document.documentElement.scrollWidth - innerWidth };
      rows = []; save(); render(); return out; }, size);
    if (w >= 420) check("new look at " + w + " px: the grouped LPN stays on one line and the page doesn't scroll sideways", s.lines === 1 && s.page <= 0, s);
    else check("new look at " + w + " px with Extra large text: no gaps in the LPN (it wraps as before when it must) and the page doesn't scroll sideways", s.gap === "0px" && s.page <= 0, s);
    await p.ctx.close();
  }

  // Download the Android app (apkDownload): a link to the public release's APK in Settings, gone when switched off.
  // Build 67's joke ("six seven") shows only for build 67, so build 68 drops it by itself.
  for (const on of [true, false]) {
    p = await withConfig(375, "window.LPN_CONFIG=" + JSON.stringify({ features: { apkDownload: on }, testing: {} }) + ";");
    s = await p.evaluate(() => { openHelp("settings", "Settings"); const a = document.getElementById("apkDl");
      const out = { href: a ? a.getAttribute("href") : "", text: a ? a.textContent : "", j67: sixSeven(67), j68: sixSeven(68), j66: sixSeven("66") }; closeHelp(); return out; });
    if (on) check("Settings › Android app links to the APK on the public Android app release", s.href === "https://github.com/Jamie9904/Jamie9904.github.io/releases/download/android-app/LPN-Pallet-Log.apk" && s.text === "Download the Android app", s);
    else check("with apkDownload off there is no Android app download in Settings", !s.href, s);
    if (on) check("build 67 says six seven; builds 66 and 68 don't", /six seven/.test(s.j67) && s.j68 === "" && s.j66 === "", s);
    await p.ctx.close();
  }

  // Everything off.
  p = await withConfig(375, "window.LPN_CONFIG=" + JSON.stringify({ features: all(false), testing: {} }) + ";");
  s = await p.evaluate(async () => {
    const vis = id => { const e = document.getElementById(id); return !!e && !e.hidden && e.getClientRects().length > 0; };
    const out = { report: vis("btnReport"), cmp: vis("cmpCard"), scanBtn: vis("scanBtn"), welcome: !document.getElementById("hello").hidden };
    openFeedback(); out.fb = !document.getElementById("fbBox").hidden;
    rows = [{ lpn: "VLT004040265", type: "BB", fsdu: false }]; save(); render();
    document.querySelector("#body .lpnedit").click(); await new Promise(r => setTimeout(r, 100));
    out.dmg = !!document.querySelector(".dmgrow"); out.anyDesc = !!document.querySelector(".descline"); document.activeElement.blur(); await new Promise(r => setTimeout(r, 50));
    // An FPP pallet gets no description box, by itself or when tapped (one already typed still shows).
    rows = []; addValue("VLT004040273", { type: "FPP", fsdu: false }); await new Promise(r => setTimeout(r, 150));
    out.fppAuto = !!document.querySelector(".descline"); if (document.activeElement) document.activeElement.blur(); await new Promise(r => setTimeout(r, 50));
    document.querySelector("#body .lpnedit").click(); await new Promise(r => setTimeout(r, 100));
    out.fppTap = !!document.querySelector(".descline"); document.activeElement.blur(); await new Promise(r => setTimeout(r, 50));
    // Old manifest numbers and queued reports do nothing while those features are off.
    document.getElementById("cmpNums").value = "VLT004040265\nRBY006292169"; manLive(); out.track = !document.getElementById("manLive").hidden;
    fbSave([{ id: "q", kind: "idea", text: "x" }]); let sent = 0; const rf = window.fetch; window.fetch = async () => { sent++; return new Response("{}"); };
    out.flushed = await fbFlush(); window.fetch = rf; out.sent = sent; fbSave([]);
    out.pfx = (document.getElementById("cmpPfx").value = "VLT", getPfx().length);
    openHelp("guide", "How to use this app"); const g = document.getElementById("panelBody");
    out.heads = [...g.querySelectorAll("h3")].map(h => h.textContent); out.toc = g.querySelectorAll(".guidetoc a").length;
    out.guideText = g.textContent; closeHelp();
    openHelp("settings", "Settings"); out.setText = document.getElementById("panelBody").textContent; closeHelp();
    openHelp("history", "Saved deliveries"); out.find = !!document.getElementById("histFind"); closeHelp();
    return out; });
  check("with every feature off: no Report button or box, Manifest check (or its tracking), Scan button, damage choices, FPP description box, welcome card, prefix filter or queued reports sent", !s.report && !s.fb && !s.cmp && !s.scanBtn && !s.dmg && !s.anyDesc && !s.fppAuto && !s.fppTap && !s.welcome && !s.track && s.flushed === 0 && s.sent === 0 && s.pfx === 0, s);
  check("with every feature off (the pallet log too) the Guide leaves out those parts and is numbered 1 to 3 with no gaps", s.heads.length === 3 && s.heads.every((h, i) => h.startsWith((i + 1) + ". ")) && s.toc === 3 && !/Check against the manifest|Damaged pallet|FPP pallet:|Torch|Live scan|Scan by photo|Upload photo|Find an LPN|Share this app|Report a problem|tap Scan|Manifest photos and PDFs|Photos( and PDFs)? you scan|the Manifest check once/.test(s.guideText) && /no button for sending reports in this copy/.test(s.guideText), { heads: s.heads, toc: s.toc });
  check("with every feature off Settings has no Share this app or Report sections, and Saved deliveries no Find box", !/Share this app|Report a problem or idea/.test(s.setText) && !s.find, s.setText.slice(0, 80));
  check("no script errors", p.errors.length === 0, p.errors);
  await p.ctx.close();

  // Only photos off: PDFs and typing stay.
  p = await withConfig(375, "window.LPN_CONFIG=" + JSON.stringify({ features: Object.assign(all(true), { manifestPhotos: false, liveScan: false }), testing: {} }) + ";");
  s = await p.evaluate(() => { const vis = id => !document.getElementById(id).hidden; return { cam: vis("cmpCamBtn"), photo: vis("cmpPhotoBtn"), logPhoto: vis("cmpLogPhotoBtn"), pdf: vis("cmpPdfBtn"), presets: vis("pfxBox"), label: document.getElementById("cmpPdfBtn").closest(".grow").querySelector("label").textContent, live: vis("scan"), byPhoto: vis("photo"), upload: vis("upload"), tip: vis("scanTip"), scanBtn: vis("scanBtn") }; });
  check("with manifest photos off, PDFs stay and the step says Manifest PDFs; with Live scan off, Scan by photo and Upload photo stay and the Live scan tip goes", !s.cam && !s.photo && !s.logPhoto && s.pdf && !s.presets && s.label === "2. Manifest PDFs" && !s.live && s.byPhoto && s.upload && !s.tip && s.scanBtn, s);
  await p.ctx.close();

  // Every feature marked as in testing.
  p = await withConfig(375, "window.LPN_CONFIG=" + JSON.stringify({ features: all(true), testing: all(true) }) + ";");
  s = await p.evaluate(async () => {
    const notes = () => [...document.querySelectorAll(".testnote")].map(n => n.dataset.test);
    const out = { start: notes() };
    rows = [{ lpn: "VLT004040265", type: "BB", fsdu: false }]; save(); render();
    document.querySelector("#body .lpnedit").click(); await new Promise(r => setTimeout(r, 100));
    out.dmg = !!document.querySelector(".dmgrow .testnote"); out.anyDesc = (() => { const n = document.querySelector('.dmgrow .testnote[data-test="palletDesc"]'), d = document.querySelector(".descline input"); return !!n && !!d && (d.getAttribute("aria-describedby") || "").split(" ").includes(n.id); })(); document.activeElement.blur(); await new Promise(r => setTimeout(r, 50));
    rows = [{ lpn: "VLT004040273", type: "FPP", fsdu: false }]; save(); render();
    document.querySelector("#body .lpnedit").click(); await new Promise(r => setTimeout(r, 100));
    out.fpp = (() => { const n = document.querySelector('.dmgrow .testnote[data-test="fppDesc"]'), d = document.querySelector(".descline input"); return !!n && !!d && (d.getAttribute("aria-describedby") || "").split(" ").includes(n.id); })(); document.activeElement.blur(); await new Promise(r => setTimeout(r, 50));
    document.getElementById("cmpLogNums").value = "VLT004040265"; document.getElementById("cmpNums").value = "VLT004040265\nRBY006292169";
    document.getElementById("cmpCheck").click(); await new Promise(r => setTimeout(r, 100));
    out.share = !!document.querySelector('#cmpRes .testnote[data-test="shareMissing"]');
    openHelp("history", "Saved deliveries"); out.find = !!document.querySelector('#panelBody .testnote[data-test="findLpn"]'); closeHelp();
    openHelp("settings", "Settings"); out.shareApp = !!document.querySelector('#panelBody .testnote[data-test="shareApp"]'); closeHelp();
    out.text = document.querySelector('.testnote[data-test="report"]').textContent; out.photoText = document.querySelector('.testnote[data-test="manifestPhotos"]').textContent;
    out.scanNotes = [...document.querySelectorAll('#scanbox .testnote')].map(n => n.dataset.test + ":" + n.hidden).join(",");
    await startScan().catch(() => {}); await new Promise(r => setTimeout(r, 200));
    out.liveShown = [...document.querySelectorAll('#scanbox .testnote')].filter(n => !n.hidden).map(n => n.dataset.test).join(","); stopScan();
    out.torchHidden = document.querySelector('#scanbox .testnote[data-test="torch"]').hidden;
    return out; });
  check("marking features as in testing adds the note to each one", ["report", "manifestCheck", "manifestPhotos", "liveScan", "scanByPhoto", "photoUpload", "torch"].every(k => s.start.includes(k)) && s.dmg && s.anyDesc && s.fpp && s.share && s.find && s.shareApp, s);
  check("each testing note names its feature; the report one points to the problem report; scan and torch notes wait in the camera box", /^In testing: reports may not always arrive yet/.test(s.text) && /^In testing: Reading photos may not always work yet, so check what it gives you, and use Report a problem if something goes wrong\.$/.test(s.photoText) && s.torchHidden && s.scanNotes === "photoUpload:true,scanByPhoto:true,liveScan:true,torch:true" && s.liveShown === "liveScan", s);
  check("no script errors", p.errors.length === 0, p.errors);
  await p.ctx.close();

  // A config.js with a mistake: everything stays on, no notes.
  p = await withConfig(375, "window.LPN_CONFIG = { features: { report: false,, } };");
  s = await p.evaluate(() => ({ report: !document.getElementById("btnReport").hidden, cmp: !document.getElementById("cmpCard").hidden, notes: document.querySelectorAll(".testnote").length, ok: typeof render === "function" }));
  check("a config.js with a mistake leaves every feature on and the app working", s.report && s.cmp && s.notes === 0 && s.ok && p.errors.every(e => /Unexpected token|SyntaxError/.test(e)), { s, errors: p.errors });
  await p.ctx.close();
};
