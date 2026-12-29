/* Checks: refused pallets (sent back with the driver), the reminder about a delivery from an earlier day that was never
   exported, and the site or store name on exports. */
const { check, page } = require("../lib");
const cells = () => { const vals = [], ws = window.__wb.sheets[0]; Object.keys(ws.rows).sort((a, b) => a - b).forEach(k => Object.keys(ws.rows[k]._c).sort((a, b) => a - b).forEach(j => { const c = ws.rows[k]._c[j]; if (c && c.value != null) vals.push(String(c.value)); })); return vals; };
module.exports = async ({ browser, URL0 }) => {
  let p, s;
  console.log("Refused pallets");
  p = await page(browser, 375, { excel: true });
  await p.goto(URL0); await p.waitForTimeout(300);
  await p.evaluate(() => { rows = [{ lpn: "VLT004040265", type: "BB", fsdu: false }, { lpn: "VLT004040273", type: "FMCG", fsdu: true }, { lpn: "VLT004040278", type: "BB", fsdu: false }]; document.getElementById("expect").value = "3"; save(); render(); });
  await p.click('#body .lpnedit[data-i="1"]'); await p.waitForTimeout(100);
  s = await p.evaluate(() => { const b = document.querySelector(".dmgrow .refbtn"); return { text: b && b.textContent, on: b && b.classList.contains("on"), label: b && b.getAttribute("aria-label"), h: b && Math.round(b.getBoundingClientRect().height) }; });
  check("tapping a pallet offers Refused (sent back), big enough to tap", s.text === "Refused (sent back)" && !s.on && /Mark VLT004040273 as refused, sent back with the driver/.test(s.label) && s.h >= 44, s);
  await p.click(".dmgrow .refbtn"); await p.waitForTimeout(100);
  // Confirmed by scanning (or typing) the same LPN again: a different one cancels it, and nothing is added twice.
  s = await p.evaluate(() => ({ ref: !!rows[1].ref, msg: document.getElementById("msg").textContent }));
  check("tapping Refused asks for the LPN to be scanned again, and marks nothing yet", !s.ref && s.msg === "Scan or type VLT004040273 again to confirm it was refused (sent back). Scanning anything else cancels it.", s);
  s = await p.evaluate(() => { const n = rows.length; askRefScan(rows[1]); tryAdd("VLT004040999"); const out = { ref: !!rows[1].ref, added: rows.length === n + 1 }; rows.pop(); save(); render(); askRefScan(rows[1]); return out; });
  check("scanning a different pallet cancels the refusal and adds that pallet as usual", !s.ref && s.added, s);
  await p.fill("#lpn", "vlt 004040273"); await p.click("#add"); await p.waitForTimeout(100);
  s = await p.evaluate(() => { const tr = document.querySelectorAll("#body tr")[1], sum = document.getElementById("sum").textContent;
    return { ref: rows[1].ref, open: !!document.querySelector(".dmgrow"), tag: tr.querySelector(".reftag") && tr.querySelector(".reftag").textContent, cls: tr.classList.contains("refused"), sum, exp: document.getElementById("expInfo").textContent, undo: document.getElementById("undoTxt").textContent, saved: JSON.parse(localStorage.getItem("lpnlog")).rows[1].ref,
    label: tr.querySelector(".lpnedit").getAttribute("aria-label"), wrap: getComputedStyle(tr.querySelector(".reftag")).wordBreak, tagH: Math.round(tr.querySelector(".reftag").getBoundingClientRect().height) }; });
  check("a refused pallet stays on the log, marked, and isn't counted as received; it's still one of the expected pallets", s.ref === true && !s.open && s.tag === "Refused: sent back" && s.cls && /^2Total2BB0FMCG0FPP0Mixed0FSDU1Refused$/.test(s.sum) && /3 of 3 expected/.test(s.exp) && s.undo === "Marked VLT004040273 as refused (sent back)" && s.saved === true && /^Edit LPN VLT004040273, refused, sent back/.test(s.label) && s.wrap === "normal" && s.tagH < 26, s);
  // Still refused after the app is opened again (and in a backup, which goes through the same tidy-up).
  await p.reload(); await p.waitForTimeout(300);
  s = await p.evaluate(() => ({ ref: rows[1].ref, backup: JSON.parse(checkBackup({ lpnlog: localStorage.getItem("lpnlog") }).data.lpnlog).rows[1].ref }));
  check("a refused pallet is still refused when the app is opened again, and in a backup", s.ref === true && s.backup === true, s);
  // Exports: Excel totals and Delivery details; the PDF's hidden data; both read back on import.
  s = await p.evaluate(async () => {
    window.saveOnly = async () => {}; await document.getElementById("dl").onclick(); await new Promise(r => setTimeout(r, 200));
    const v = (() => { const vals = [], ws = window.__wb.sheets[0]; Object.keys(ws.rows).sort((a, b) => a - b).forEach(k => Object.keys(ws.rows[k]._c).sort((a, b) => a - b).forEach(j => { const c = ws.rows[k]._c[j]; if (c && c.value != null) vals.push(String(c.value)); })); return vals; })();
    const at = l => v.indexOf(l) >= 0 ? v[v.indexOf(l) + 1] : null;
    const csv = "#,LPN,Pallet Type,FSDU\n1,VLT004040265,BB,No\n2,VLT004040273,FMCG,Yes\n\nRefused pallet,VLT004040273: sent back with the driver";
    const imp = await parseExported(new File([csv], "x.csv"));
    const kw = "LPNLOG2:" + encodeURIComponent(JSON.stringify({ d: "2026-11-11", rows: [["VLT004040265", "BB", 0], ["VLT004040273", "FMCG", 1, "", "", 1]] }));
    const real = { loadPdfJs: window.loadPdfJs, openPdf: window.openPdf };
    window.loadPdfJs = async () => {}; window.openPdf = async () => ({ numPages: 0, getMetadata: async () => ({ info: { Keywords: kw } }) });
    let pdf; try { pdf = await parseExported(new File(["x"], "x.pdf")); } finally { window.loadPdfJs = real.loadPdfJs; window.openPdf = real.openPdf; }
    return { total: at("Total"), refused: at("Refused (not in total)"), fsdu: at("FSDU (not in total)"), detail: at("Refused pallet"), imp: imp.rows.map(r => r.lpn + (r.ref ? "*" : "")).join(), pdf: pdf.rows.map(r => r.lpn + (r.ref ? "*" : "")).join() };
  });
  check("the Excel export leaves refused pallets out of the total, counts them on their own and lists them in Delivery details; Excel and PDF logs read back with them marked", s.total === "2" && s.refused === "1" && s.fsdu === "0" && s.detail === "VLT004040273: sent back with the driver" && s.imp === "VLT004040265,VLT004040273*" && s.pdf === "VLT004040265,VLT004040273*", s);
  // The Excel boxes (medium black outer edges, thin grey inner lines): the Pallet Type box ends under its Refused row, and the
  // Delivery Details box starts with its header row, however many rows the first box has.
  s = await p.evaluate(() => { const ws = window.__wb.sheets[0], find = t => Object.keys(ws.rows).find(k => ws.rows[k]._c[6] && ws.rows[k]._c[6].value === t);
    const ref = find("Refused (not in total)"), dd = find("Delivery Details"), b = (k, c) => ws.rows[k]._c[c].border, st = x => x && (x.style || x);
    return { refBottom: st(b(ref, 6).bottom), refTop: st(b(ref, 6).top), ddTop: st(b(dd, 6).top), ddBottom: st(b(dd, 6).bottom), fsduBottom: st(b(+ref - 1, 6).bottom) }; });
  check("in the Excel export the Refused row closes the Pallet Type box and the Delivery Details box starts on its header", s.refBottom === "medium" && s.fsduBottom === "thin" && s.ddTop === "medium" && s.ddBottom === "medium", s);
  // The Manifest check's copy of the log and the Saved deliveries list count refused pallets the same way.
  s = await p.evaluate(() => { const g = logGridFrom(rows.map(r => Object.assign({}, r)), "2026-11-11", "Jamie"), at = l => { const r = g.find(x => x[4] === l); return r ? r[5] : null; };
    hist = [{ id: "h1", saved: new Date().toISOString(), date: localToday(), rows: rows.map(r => Object.assign({}, r)) }]; saveHist(); openHelp("history", "Saved deliveries");
    const list = [...document.querySelectorAll("#panelBody .hist .sb")].map(x => x.textContent).join(" | "); closeHelp(); return { total: at("Total"), refused: at("Refused (not in total)"), list }; });
  check("the Manifest check's copy of the log and the Saved deliveries list leave refused pallets out of the counts and show them on their own", s.total === 2 && s.refused === 1 && /FSDU 0, refused 1/.test(s.list), s);
  // The app's own PDF export (with jsPDF replaced by a stand-in that keeps the hidden data) marks the refused pallet.
  s = await p.evaluate(async () => {
    const doc = new Proxy({}, { get(t, k) {
      if (k === "setProperties") return o => { window.__kw = o.keywords; return doc; };
      if (k === "text") return (t) => { (window.__txt = window.__txt || []).push(String(t)); return doc; };
      if (k === "internal") return { pageSize: { getWidth: () => 210, getHeight: () => 297, width: 210, height: 297 }, getNumberOfPages: () => 1, getCurrentPageInfo: () => ({ pageNumber: 1 }), scaleFactor: 1 };
      if (k === "getTextWidth" || k === "getStringUnitWidth") return () => 10;
      if (k === "splitTextToSize") return x => [String(x)];
      if (k === "getNumberOfPages") return () => 1;
      if (k === "lastAutoTable") return { finalY: 100 };
      if (k === "getFontSize") return () => 10;
      if (k === "getImageProperties") return () => ({ width: 100, height: 100 });
      if (k === "output") return () => new ArrayBuffer(4);
      if (k === "then") return undefined;
      return () => doc; } });
    const J = function () { return doc; }; J.API = { autoTable() {} }; window.jspdf = { jsPDF: J };
    try { await buildLogPdf(document.getElementById("date").value || "2026-11-11"); } catch (e) { return "error: " + e.message; }
    const o = JSON.parse(decodeURIComponent(String(window.__kw || "").slice(8))); window.__pdfDoc = doc; return JSON.stringify(o.rows[1]);
  });
  check("the PDF's hidden data marks a refused pallet, so it reads back marked", s === '["VLT004040273","FMCG",1,"","",1]', s);
  // The Manifest check still matches a refused pallet (it came off the trailer).
  s = await p.evaluate(() => { document.getElementById("cmpLogNums").value = rows.map(r => r.lpn).join("\n"); document.getElementById("cmpNums").value = "VLT004040265\nVLT004040273\nVLT004040278"; const C = cmpData(); return C.cnt; });
  check("the Manifest check still matches a refused pallet", s.ok === 3 && s.missing === 0, s);
  // Not refused puts it back.
  await p.click('#body .lpnedit[data-i="1"]'); await p.waitForTimeout(100);
  s = await p.evaluate(() => document.querySelector(".dmgrow .refbtn").textContent);
  await p.click(".dmgrow .refbtn"); await p.waitForTimeout(100);
  s = { btn: s, ref: await p.evaluate(() => rows[1].ref || false), sum: await p.evaluate(() => document.getElementById("sum").textContent) };
  check("Not refused counts it as received again (an FSDU pallet goes back under FSDU, not the total)", s.btn === "Not refused" && s.ref === false && /^2Total/.test(s.sum) && /1FSDU/.test(s.sum) && !/Refused/.test(s.sum), s);
  check("no script errors", p.errors.length === 0, p.errors);
  await p.ctx.close();
  // Switched off: no button, but a pallet already marked keeps its mark; in testing: the note shows by the button.
  for (const [mode, body] of [["off", { features: { refused: false }, testing: {} }], ["testing", { features: {}, testing: { refused: true } }]]) {
    p = await page(browser, 375);
    await p.route("**/config.js", r => r.fulfill({ status: 200, contentType: "text/javascript", body: "window.LPN_CONFIG=" + JSON.stringify(body) + ";" }));
    await p.goto(URL0); await p.waitForTimeout(300);
    s = await p.evaluate(async () => { rows = [{ lpn: "VLT004040265", type: "BB", fsdu: false, ref: true }, { lpn: "VLT004040273", type: "BB", fsdu: false }]; save(); render();
      document.querySelector('#body .lpnedit[data-i="1"]').click(); await new Promise(r => setTimeout(r, 100));
      const out = { btn: !!document.querySelector(".dmgrow .refbtn"), note: !!document.querySelector('.dmgrow .testnote[data-test="refused"]'), tag: !!document.querySelector("#body .reftag") };
      openHelp("guide", "How to use this app"); out.guide = /Refused pallet:/.test(document.getElementById("panelBody").textContent); closeHelp(); return out; });
    if (mode === "off") check("with refused switched off there is no Refused button or Guide line, and a pallet already marked keeps its mark", !s.btn && !s.guide && s.tag, s);
    else check("with refused marked as in testing the note shows by the Refused button", s.btn && s.note && s.guide, s);
    await p.ctx.close();
  }

  console.log("Reminder about a delivery not exported");
  const opened = async (log, extra, body) => {
    const q = await page(browser, 375, { init: `localStorage.setItem("lpnlog", ${JSON.stringify(JSON.stringify(log))});${extra || ""}` });
    if (body) await q.route("**/config.js", r => r.fulfill({ status: 200, contentType: "text/javascript", body: "window.LPN_CONFIG=" + JSON.stringify(body) + ";" }));
    await q.clock.setFixedTime(new Date("2026-11-11T08:00:00"));
    await q.goto(URL0); await q.waitForTimeout(300);
    return q;
  };
  const old = { rows: [{ lpn: "VLT004040265", type: "BB", fsdu: false }, { lpn: "VLT004040273", type: "BB", fsdu: false }], date: "2026-11-10", recv: "Jamie" };
  p = await opened(old);
  s = await p.evaluate(() => ({ shown: !document.getElementById("unexp").hidden, text: document.getElementById("unexpTxt").textContent }));
  check("a delivery from an earlier day that was never exported shows a reminder when the app opens", s.shown && s.text === "The delivery from 10/11/2026 (2 pallets) hasn’t been exported or emailed yet.", s);
  await p.click("#unexpGo"); await p.waitForTimeout(100);
  s = await p.evaluate(() => ({ hidden: document.getElementById("unexp").hidden, menu: !document.getElementById("expMenu").hidden, focus: document.activeElement.id }));
  check("Export now opens the Export menu", s.hidden && s.menu && s.focus === "expBtn", s);
  await p.ctx.close();
  p = await opened(old);
  s = await p.evaluate(() => { openHelp("guide", "How to use this app"); const inert = document.getElementById("unexp").inert; closeHelp(); return { inert, after: document.getElementById("unexp").inert }; });
  check("the reminder is set aside while a panel is open over the page", s.inert === true && s.after === false, s);
  await p.click("#unexpNo"); await p.waitForTimeout(50);
  check("after Not now, focus goes to the page, not to a header button", await p.evaluate(() => document.activeElement.tagName === "MAIN"));
  await p.ctx.close();
  p = await opened(old);
  await p.click("#unexpNo"); await p.waitForTimeout(50);
  s = { now: await p.evaluate(() => document.getElementById("unexp").hidden) };
  await p.reload(); await p.waitForTimeout(300);
  s.again = await p.evaluate(() => document.getElementById("unexp").hidden);
  s.changed = await p.evaluate(() => { rows.push({ lpn: "VLT004040278", type: "BB", fsdu: false }); save(); unexpCheck(); return document.getElementById("unexp").hidden; });
  check("Not now hides it for that delivery, until the delivery changes", s.now && s.again && !s.changed, s);
  await p.ctx.close();
  const cases = [["today's delivery", Object.assign({}, old, { date: "2026-11-11" })], ["an exported one", Object.assign({}, old, { exp: { at: "2026-11-10T16:00:00.000Z", sig: "" } })], ["an empty log", { rows: [], date: "2026-11-10" }]];
  for (const [what, log] of cases) {
    p = await opened(log);
    if (what === "an exported one") { await p.evaluate(() => { exported = { at: "2026-11-10T16:00:00.000Z", sig: logSig() }; save(); unexpCheck(); }); }
    s = await p.evaluate(() => document.getElementById("unexp").hidden);
    check("no reminder for " + what, s, s);
    await p.ctx.close();
  }
  p = await opened(old, "", { features: { exportReminder: false }, testing: {} });
  check("no reminder with exportReminder switched off", await p.evaluate(() => document.getElementById("unexp").hidden));
  await p.ctx.close();
  p = await opened(old, "", { features: {}, testing: { exportReminder: true } });
  check("with the reminder marked as in testing, the note shows in it", await p.evaluate(() => !document.getElementById("unexp").hidden && !!document.querySelector('#unexp .testnote[data-test="exportReminder"]')));
  check("no script errors", p.errors.length === 0, p.errors);
  await p.ctx.close();

  // The warning colour stays readable on a mid-grey background someone picks.
  p = await page(browser, 375);
  await p.goto(URL0); await p.waitForTimeout(300);
  s = await p.evaluate(() => { const r = (a, b) => { const x = lumOf(a) + .05, y = lumOf(b) + .05; return Math.max(x, y) / Math.min(x, y); }, out = {};
    for (const bg of ["#808080", "#6e6e6e", "#9a9a9a", "#0c1830", "#eef1f6"]) { theme = { bg, ac: "#ffee00", follow: false }; applyTheme(); const st = getComputedStyle(document.documentElement), g = k => st.getPropertyValue(k).trim(); out[bg] = +Math.min(r(g("--wn"), g("--paper")), r(g("--wn"), bg)).toFixed(2); } return out; });
  check("the warning colour (refused tags, reminders) is readable on any background colour", Object.values(s).every(v => v >= 4.5), s);
  await p.ctx.close();

  console.log("Site or store name on exports");
  p = await page(browser, 1300, { excel: true });
  await p.goto(URL0); await p.waitForTimeout(300);
  s = await p.evaluate(async () => {
    openHelp("settings", "Settings"); const i = document.getElementById("setSite"); i.value = "  323   Wigan  " + "x".repeat(60); i.dispatchEvent(new Event("change")); const shown = i.value; closeHelp();
    rows = [{ lpn: "VLT004040265", type: "BB", fsdu: false }]; save(); render();
    window.saveOnly = async () => {}; await document.getElementById("dl").onclick(); await new Promise(r => setTimeout(r, 200));
    const vals = [], ws = window.__wb.sheets[0]; Object.keys(ws.rows).sort((a, b) => a - b).forEach(k => Object.keys(ws.rows[k]._c).sort((a, b) => a - b).forEach(j => { const c = ws.rows[k]._c[j]; if (c && c.value != null) vals.push(String(c.value)); }));
    const title = vals.find(v => /Goods-in pallet log/.test(v));
    window.__txt = []; const doc = new Proxy({}, { get(t, k) {
      if (k === "text") return x => { window.__txt.push(String(x)); return doc; };
      if (k === "internal") return { pageSize: { getWidth: () => 210, getHeight: () => 297, width: 210, height: 297 }, getNumberOfPages: () => 1, getCurrentPageInfo: () => ({ pageNumber: 1 }), scaleFactor: 1 };
      if (k === "getTextWidth" || k === "getStringUnitWidth") return () => 10;
      if (k === "splitTextToSize") return x => [String(x)];
      if (k === "getNumberOfPages") return () => 1;
      if (k === "lastAutoTable") return { finalY: 100 };
      if (k === "getFontSize") return () => 10;
      if (k === "getImageProperties") return () => ({ width: 100, height: 100 });
      if (k === "output") return () => new ArrayBuffer(4);
      if (k === "then") return undefined;
      return () => doc; } });
    const J = function () { return doc; }; J.API = { autoTable() {} }; window.jspdf = { jsPDF: J };
    try { await buildLogPdf("2026-11-11"); } catch (e) {}
    const pdfT = window.__txt.find(x => /Goods-in pallet log/.test(x));
    // A long site name in capitals still fits between the PDF's margins (smaller font), and the Excel title gets smaller too.
    cfg.site = "MORRISONS DISTRIBUTION CENTRE WIGAN 3231"; window.__txt = []; window.__drawnAt = undefined; let fsz = []; const wOf = (t, f) => t.length * f * 0.62 * 0.3528;
    const doc2 = new Proxy({}, { get(t, k) { if (k === "setFontSize") return f => { fsz.push(f); return doc2; }; if (k === "getTextWidth") return t2 => wOf(t2, fsz[fsz.length - 1]);
      if (k === "text") return x => { window.__txt.push(String(x)); if (window.__drawnAt === undefined) window.__drawnAt = fsz[fsz.length - 1]; return doc2; }; if (k === "internal") return { pageSize: { getWidth: () => 210, getHeight: () => 297 } }; if (k === "then") return undefined; return () => doc2; } });
    window.pdfTitle(doc2, 10, 10, "Goods-in pallet log", "sub");
    const longTitle = window.__txt[0];
    const ws3 = { getRow: () => ({ getCell: () => ({}) , height: 0 }), mergeCells: () => {} }; const cells3 = []; ws3.getRow = () => ({ getCell: () => { const c = {}; cells3.push(c); return c; } });
    xlTitle(ws3, 0, 7, "Goods-in pallet log", "sub"); cfg.site = "";
    const pdfFit = wOf(longTitle, window.__drawnAt) <= 190 && window.__drawnAt < 18;
    cfg.site = ""; saveCfg(); window.__wb = null; await document.getElementById("dl").onclick(); await new Promise(r => setTimeout(r, 200));
    const plain = []; const w2 = window.__wb.sheets[0]; Object.keys(w2.rows).forEach(k => Object.keys(w2.rows[k]._c).forEach(j => { const c = w2.rows[k]._c[j]; if (c && /Goods-in pallet log/.test(String(c.value))) plain.push(String(c.value)); }));
    return { shown, saved: JSON.parse(localStorage.getItem("lpncfg")).site, title, pdfTitle: pdfT, plain: plain[0], pdfFit, xlSize: cells3[0].font && cells3[0].font.size };
  });
  check("the site name from Settings (tidied, up to 40 characters) is added to the Excel and PDF titles, and left off when blank", s.shown === "323 Wigan " + "x".repeat(30) && s.title === "Goods-in pallet log – 323 Wigan " + "x".repeat(30) && s.pdfTitle === s.title && s.pdfFit && s.xlSize < 22 && s.plain === "Goods-in pallet log", s);
  check("no script errors", p.errors.length === 0, p.errors);
  await p.ctx.close();

  // Upload photo: when no barcode can be read, the LPN printed on the label is read and must be confirmed first.
  console.log("Upload photo reads the printed LPN; Scan by photo reads barcodes only");
  p = await page(browser, 375);
  await p.goto(URL0); await p.waitForTimeout(300);
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
  const shot = async (reads, input) => { await p.evaluate(r => { rows = []; save(); render(); hideCheck(); delete window.BarcodeDetector; window.loadZX = async () => { throw new Error("no reader"); }; window.__ocrN = 0; window.ocrLpns = async () => { window.__ocrN++; if (r.err) throw new Error(r.err); const a = (r.out || r).slice(); a.skipped = r.skipped || []; a.odd = r.odd || []; a.mended = r.mended || []; return a; }; document.querySelector('#tyb button[data-t="FMCG"]').click(); }, reads);
    await p.setInputFiles(input || "#upFile", { name: "label.png", mimeType: "image/png", buffer: png }); await p.waitForTimeout(400);
    return p.evaluate(() => ({ bar: !document.getElementById("chkBar").hidden, chk: document.getElementById("chkTxt").textContent, smsg: document.getElementById("smsg").textContent, rows: rows.length, ocr: window.__ocrN, readBtn: !document.getElementById("readLabel").hidden })); };
  s = await shot(["VLT004040265"]);
  check("with no barcode, the printed LPN is read and shown to check before it's added", s.bar && /^Read VLT004040265 from the printed label \(no barcode found\): check it matches the label\. Add it as FMCG\?$/.test(s.chk) && s.rows === 0 && /Check it, then Add or Skip/.test(s.smsg), s);
  await p.click("#chkAdd"); await p.waitForTimeout(100);
  s = await p.evaluate(() => rows.map(r => r.lpn + "|" + r.type).join());
  check("Add logs it with the type picked", s === "VLT004040265|FMCG", s);
  s = await shot(["VLT004040273", "VLT004040278"]);
  check("other LPNs on the same photo are named, to scan separately", /Other LPNs on the photo: VLT004040278/.test(s.smsg) && /VLT004040273/.test(s.chk), s);
  await p.click("#chkSkip"); await p.waitForTimeout(50);
  // The prefix list only adds a note (a label's LPN with another prefix is still offered); the same LPN read twice is
  // offered once; numbers that aren't LPN-shaped are only counted; one read without its letters is named.
  await p.evaluate(() => { document.getElementById("cmpPfx").value = "VLT"; });
  s = await shot({ out: [], skipped: ["RUN001840861", "RUN001840861"], odd: ["SO123456"] });
  check("an LPN whose prefix isn't in the prefix list is still offered, with a note; a repeat isn't named; other numbers are only counted", /^Read RUN001840861 from the printed label \(no barcode found\): check it matches the label\. Check RUN001840861: prefix RUN isn’t in your prefix list\.$/.test(s.chk) && !/Other LPNs/.test(s.smsg) && /1 other number on the label was left out/.test(s.smsg), s);
  await p.click("#chkSkip"); await p.waitForTimeout(50);
  await p.evaluate(() => { document.getElementById("cmpPfx").value = ""; });
  s = await shot({ out: [], odd: ["LPN 0013323651"] });
  check("a number read after LPN: without its letters is named, to type in", !s.bar && /\(0013323651\): type it in with the letters at the start/.test(s.smsg), s);
  s = await shot({ err: "The photo reader couldn’t load. Check you’re online and try again." });
  check("when the photo reader can't load, it says so instead of asking for a better photo", /couldn’t load/.test(s.smsg) && !/Try a clearer/.test(s.smsg), s);
  s = await shot([]);
  check("a photo with neither a barcode nor a readable LPN says so", !s.bar && s.smsg === "No barcode or LPN found. Try a clearer, closer photo of the label." && s.rows === 0, s);
  s = await p.evaluate(() => ({ cam: document.getElementById("file").getAttribute("capture"), up: document.getElementById("upFile").hasAttribute("capture"), both: !document.getElementById("photo").hidden && !document.getElementById("upload").hidden, tip: document.getElementById("scanTip").textContent }));
  check("Scan by photo opens the camera; Upload photo lets you pick a photo you've already taken; both buttons show", s.cam === "environment" && s.up === false && s.both && s.tip === "Tip: if Live scan doesn’t work, try Scan by photo or Upload photo instead.", s);
  // Scan by photo (the camera) reads barcodes only; with none found it offers to read the printed LPN from the same photo.
  s = await shot({ out: ["VLT004040265"] }, "#file");
  check("Scan by photo with no barcode doesn't read the label text by itself, and offers Read the printed LPN", s.ocr === 0 && !s.bar && s.rows === 0 && s.readBtn && s.smsg === "No barcode found. Try again closer and steadier, or use Read the printed LPN to read the number printed on the label in this photo.", s);
  await p.click("#readLabel"); await p.waitForTimeout(300);
  s = await p.evaluate(() => ({ bar: !document.getElementById("chkBar").hidden, chk: document.getElementById("chkTxt").textContent, readBtn: !document.getElementById("readLabel").hidden, ocr: window.__ocrN, rows: rows.length }));
  check("Read the printed LPN reads that same photo and asks before adding; the button goes", s.ocr === 1 && s.bar && /^Read VLT004040265 from the printed label/.test(s.chk) && !s.readBtn && s.rows === 0, s);
  await p.click("#chkSkip"); await p.waitForTimeout(50);
  s = await shot({ out: ["VLT004040265"] }, "#file");
  await p.click("#stopscan"); await p.waitForTimeout(50);
  s = await p.evaluate(() => ({ readBtn: !document.getElementById("readLabel").hidden, last: lastPhoto }));
  check("closing the camera box takes away Read the printed LPN", !s.readBtn && s.last === null, s);
  // With the usual LPN checks on, a prefix not in the list is mentioned once, not twice; with them off, the note says it.
  await p.evaluate(() => { document.getElementById("cmpPfx").value = "VLT"; cfg.check = false; });
  s = await shot({ out: [], skipped: ["RUN001840861"] });
  check("with the LPN checks off, the label note still says the prefix isn't in the list", /Its prefix isn’t in your prefix list\.$/.test(s.chk.replace(/ Add it as \w+\?$/, "")), s.chk);
  await p.click("#chkSkip"); await p.waitForTimeout(50);
  await p.evaluate(() => { cfg.check = true; });
  s = await shot({ out: [], skipped: ["RUN001840861"] });
  check("with the LPN checks on, the prefix warning appears once", (s.chk.match(/prefix list/g) || []).length === 1 && /prefix RUN isn’t in your prefix list/.test(s.chk), s.chk);
  await p.click("#chkSkip"); await p.waitForTimeout(50);
  await p.evaluate(() => { document.getElementById("cmpPfx").value = ""; });
  // Several photos at once: read in turn, each waiting for Add or Skip, then a summary.
  await p.evaluate(() => { rows = []; save(); render(); hideCheck(); let n = 0; const reads = [["VLT004040265"], [], ["VLT004040273"]]; window.__ocrN = 0; window.ocrLpns = async () => { window.__ocrN++; const a = (reads[n++] || []).slice(); a.skipped = []; a.odd = []; a.mended = []; return a; }; });
  await p.setInputFiles("#upFile", [1, 2, 3].map(k => ({ name: "label" + k + ".png", mimeType: "image/png", buffer: png }))); await p.waitForTimeout(400);
  s = await p.evaluate(() => ({ chk: document.getElementById("chkTxt").textContent, ocr: window.__ocrN, busy: photoBusy }));
  await p.evaluate(() => document.getElementById("upload").click()); await p.waitForTimeout(50);
  s.again = await p.evaluate(() => document.getElementById("smsg").textContent);
  check("several photos: the first one's LPN is asked about (naming the photo) and the rest wait; Upload photo again says it's still reading", /^Photo 1 of 3: Read VLT004040265/.test(s.chk) && s.ocr === 1 && s.busy && s.again === "Still reading your photos. Answer the check above (Add or Skip) to go on to the next one.", s);
  await p.click("#chkAdd"); await p.waitForTimeout(500);
  s = await p.evaluate(() => ({ chk: document.getElementById("chkTxt").textContent, bar: !document.getElementById("chkBar").hidden, ocr: window.__ocrN, smsg: document.getElementById("smsg").textContent }));
  check("after Add, the next photos are read (nothing on photo 2) and photo 3's LPN is asked about", s.bar && /^Photo 3 of 3: Read VLT004040273/.test(s.chk) && s.ocr === 3 && /^Photo 3 of 3: /.test(s.smsg), s);
  await p.click("#chkSkip"); await p.waitForTimeout(200);
  s = await p.evaluate(() => ({ smsg: document.getElementById("smsg").textContent, rows: rows.map(r => r.lpn).join(), busy: photoBusy }));
  check("after the last photo a summary says what was added, skipped and where nothing was found", s.smsg === "3 photos read: 1 pallet added, 1 skipped, nothing found on 1 photo." && s.rows === "VLT004040265" && !s.busy, s);
  // A number read without its letters, or a photo that couldn't be read, is kept for the summary; nothing added says "no pallets".
  await p.evaluate(() => { let n = 0; window.ocrLpns = async () => { n++; if (n === 2) throw new Error("The photo reader couldn’t load."); const a = []; a.skipped = []; a.odd = ["LPN 0013323651"]; a.mended = []; return a; }; });
  await p.setInputFiles("#upFile", [1, 2].map(k => ({ name: "l" + k + ".png", mimeType: "image/png", buffer: png }))); await p.waitForTimeout(500);
  s = await p.evaluate(() => document.getElementById("smsg").textContent);
  check("several photos: a number to type in and a photo that couldn't be read are kept in the summary", s === "2 photos read: no pallets added. Photo 1: a number after “LPN:” was read without its letters (0013323651): type it in with the letters at the start. Photo 2: couldn’t be read: The photo reader couldn’t load.", s);
  // Stopping, and anything that replaces the log, ends the batch; the count is of pallets from the photos only.
  const batchOf = async n => { await p.evaluate(() => { let n = 0; window.ocrLpns = async () => { n++; const a = ["VLT00404027" + n]; a.skipped = []; a.odd = []; a.mended = []; return a; }; });
    await p.setInputFiles("#upFile", Array.from({ length: n }, (x, k) => ({ name: "b" + k + ".png", mimeType: "image/png", buffer: png }))); await p.waitForTimeout(400); };
  await p.evaluate(() => { rows = [{ lpn: "RUN000000001", type: "BB", fsdu: false }, { lpn: "RUN000000002", type: "BB", fsdu: false }]; save(); render(); hideCheck(); });
  await batchOf(3);
  await p.evaluate(() => { rows.splice(0, 2); save(); render(); addValue("RUN000000009", { type: "BB", fsdu: false }); }); // two earlier pallets deleted, and a handheld scan, meanwhile
  await p.click("#chkAdd"); await p.waitForTimeout(400);
  await p.click("#stopscan"); await p.waitForTimeout(300);
  s = await p.evaluate(() => ({ msg: document.getElementById("msg").textContent, bar: !document.getElementById("chkBar").hidden, rows: rows.map(r => r.lpn).join(), busy: photoBusy, box: !document.getElementById("scanbox").hidden }));
  check("Stop scanning ends a batch: its check goes, no more photos are read, and the count is only of pallets from the photos", s.msg === "Stopped reading photos (2 of 3 read): 1 pallet added." && !s.bar && s.rows === "RUN000000009,VLT004040271" && !s.busy && !s.box, s);
  await p.evaluate(() => { rows = [{ lpn: "RUN000000001", type: "BB", fsdu: false }]; save(); render(); });
  await batchOf(3);
  await p.evaluate(() => document.getElementById("clear").click()); await p.waitForTimeout(400);
  s = await p.evaluate(() => ({ bar: !document.getElementById("chkBar").hidden, rows: rows.length, busy: photoBusy, ocr: 0 }));
  check("Clear all during a batch ends it: nothing more is read or added", !s.bar && s.rows === 0 && !s.busy, s);
  await p.evaluate(() => { rows = [{ lpn: "RUN000000001", type: "BB", fsdu: false }]; save(); render(); });
  await batchOf(2);
  await p.evaluate(() => newDelivery()); await p.waitForTimeout(100);
  s = await p.evaluate(() => ({ bar: !document.getElementById("chkBar").hidden, busy: photoBusy }));
  check("the first press of Start new delivery (which only asks to export first) doesn't stop the batch", s.bar && s.busy, s);
  await p.evaluate(() => newDelivery()); await p.waitForTimeout(400);
  s = await p.evaluate(() => ({ bar: !document.getElementById("chkBar").hidden, rows: rows.length, busy: photoBusy }));
  check("Start new delivery during a batch ends it, so no photo goes into the new delivery", !s.bar && s.rows === 0 && !s.busy, s);
  // A slow read: a handheld check that opens meanwhile is answered first, then the photo is read again and offered.
  await p.evaluate(() => { rows = []; save(); render(); hideCheck(); window.__go = []; window.__ocrN = 0; window.ocrLpns = () => new Promise(res => { window.__ocrN++; window.__go.push(() => { const a = ["VLT004040281"]; a.skipped = []; a.odd = []; a.mended = []; res(a); }); }); });
  await p.setInputFiles("#upFile", [1, 2].map(k => ({ name: "s" + k + ".png", mimeType: "image/png", buffer: png }))); await p.waitForTimeout(300);
  await p.evaluate(() => { tryAdd("RUN000000077", true, "Handheld:"); window.__go.shift()(); }); await p.waitForTimeout(200);
  s = await p.evaluate(() => ({ chk: document.getElementById("chkTxt").textContent, ocr: window.__ocrN }));
  await p.click("#chkSkip"); await p.waitForTimeout(300);
  s.after = await p.evaluate(() => ({ ocr: window.__ocrN }));
  await p.evaluate(() => window.__go.shift()()); await p.waitForTimeout(200);
  s.chk2 = await p.evaluate(() => document.getElementById("chkTxt").textContent);
  check("a photo read while another check opened waits, then is read again and offered", /^Handheld:/.test(s.chk) && s.ocr === 1 && s.after.ocr === 2 && /^Photo 1 of 2: Read VLT004040281/.test(s.chk2), s);
  // Stop scanning during a slow read frees the buttons at once, and the read finishing later adds nothing.
  await p.click("#stopscan"); await p.waitForTimeout(100);
  s = await p.evaluate(() => ({ busy: photoBusy, msg: document.getElementById("msg").textContent, bar: !document.getElementById("chkBar").hidden }));
  check("Stop scanning takes away the batch's question, frees the buttons at once and says what was done", !s.busy && !s.bar && s.msg === "Stopped reading photos (1 of 2 read): no pallets added.", s);
  // Stop while a handheld scan's question is open (the batch waiting for it): that question stays.
  await p.evaluate(() => { rows = []; save(); render(); tryAdd("RUN000000078", true, "Handheld:"); });
  await p.setInputFiles("#upFile", [1, 2].map(k => ({ name: "h" + k + ".png", mimeType: "image/png", buffer: png }))); await p.waitForTimeout(200);
  await p.evaluate(() => document.getElementById("stopscan").click()); await p.waitForTimeout(100);
  s = await p.evaluate(() => ({ busy: photoBusy, chk: document.getElementById("chkTxt").textContent, bar: !document.getElementById("chkBar").hidden }));
  check("Stop scanning keeps a handheld scan's question for an answer", !s.busy && s.bar && /^Handheld:/.test(s.chk), s);
  await p.click("#chkSkip"); await p.waitForTimeout(50);
  // A read that finishes after Stop scanning adds and asks nothing.
  await p.setInputFiles("#upFile", [1, 2].map(k => ({ name: "t" + k + ".png", mimeType: "image/png", buffer: png }))); await p.waitForTimeout(300);
  await p.evaluate(() => document.getElementById("stopscan").click()); await p.waitForTimeout(50);
  const busyDuringRead = await p.evaluate(() => photoBusy);
  check("Stop scanning during a slow read frees the photo buttons at once", busyDuringRead === false, busyDuringRead);
  await p.evaluate(() => { while (window.__go.length) window.__go.shift()(); }); await p.waitForTimeout(300);
  s = await p.evaluate(() => ({ busy: photoBusy, bar: !document.getElementById("chkBar").hidden, rows: rows.length }));
  check("a read that finishes after Stop scanning adds nothing and asks nothing", !s.busy && !s.bar && s.rows === 0, s);
  // Read the printed LPN tapped while another check is open keeps the photo and the button.
  await p.evaluate(() => { rows = []; save(); render(); hideCheck(); window.__ocrN = 0; window.ocrLpns = async () => { window.__ocrN++; const a = ["VLT004040265"]; a.skipped = []; a.odd = []; a.mended = []; return a; }; });
  await p.setInputFiles("#file", { name: "c.png", mimeType: "image/png", buffer: png }); await p.waitForTimeout(300);
  await p.evaluate(() => tryAdd("VLT004040299", true, "Handheld:"));
  await p.click("#readLabel"); await p.waitForTimeout(200);
  s = await p.evaluate(() => ({ btn: !document.getElementById("readLabel").hidden, photo: !!lastPhoto, ocr: window.__ocrN, smsg: document.getElementById("smsg").textContent }));
  check("Read the printed LPN with another check open keeps the photo and the button, and says why", s.btn && s.photo && s.ocr === 0 && /^Answer the check above first/.test(s.smsg), s);
  await p.click("#chkSkip"); await p.waitForTimeout(50);
  await p.click("#readLabel"); await p.waitForTimeout(300);
  s = await p.evaluate(() => ({ focus: document.activeElement && document.activeElement.id, bar: !document.getElementById("chkBar").hidden }));
  check("after Read the printed LPN, focus goes to Skip on the check (the button that was pressed hides)", s.bar && s.focus === "chkSkip", s);
  await p.click("#chkSkip"); await p.waitForTimeout(50);
  s = await p.evaluate(() => document.getElementById("upFile").multiple);
  check("Upload photo lets you choose several photos", s === true, s);
  // With Upload photo switched off, its button is gone, no text is read, and Scan by photo doesn't mention it.
  s = await p.evaluate(async () => { let called = 0; window.ocrLpns = async () => { called++; return ["VLT004040265"]; }; SITE.on.photoUpload = false; applySite(); await readLabelText(new File(["x"], "x.png")); const msg = document.getElementById("smsg").textContent; await decodePhoto(new File(["x"], "x.png"), false); const msg2 = document.getElementById("smsg").textContent, rb = !document.getElementById("readLabel").hidden; const tip = document.getElementById("scanTip").textContent; SITE.on.photoUpload = true; return { called, msg, msg2, rb, tip, up: document.getElementById("upload").hidden, photo: document.getElementById("photo").hidden }; });
  check("with Upload photo switched off its button is hidden, no label text is read, and Scan by photo doesn't offer Read the printed LPN", s.called === 0 && s.up && !s.photo && /No barcode found/.test(s.msg) && !/Upload photo|Read the printed/.test(s.msg2) && !s.rb && s.tip === "Tip: if Live scan doesn’t work, try Scan by photo instead.", s);
  // With Reading photos switched off, a photo with no barcode isn't read for text.
  s = await p.evaluate(async () => { let called = 0; window.ocrLpns = async () => { called++; return []; }; SITE.on.manifestPhotos = false; await readLabelText(new File(["x"], "x.png")); SITE.on.manifestPhotos = true; return { called, msg: document.getElementById("smsg").textContent }; });
  check("with Reading photos switched off, a photo's text isn't read", s.called === 0 && /No barcode found/.test(s.msg), s);
  // Sound for an added pallet (Settings), and Quick notes under Delivery notes.
  s = await p.evaluate(async () => {
    const out = {}, freqs = []; const AC = window.AudioContext; window.AudioContext = function () { const c = new AC(); const mk = c.createOscillator.bind(c);
      c.createOscillator = () => { const o = mk(); const st = o.start.bind(o); o.start = t => { freqs.push(o.frequency.value); st(t); }; return o; }; return c; };
    actx = null; cfg.sound = true; openHelp("settings", "Settings"); const t = document.getElementById("setTone"); t.value = "chirp"; t.dispatchEvent(new Event("change"));
    out.saved = JSON.parse(localStorage.getItem("lpncfg")).tone; out.chirp = freqs.join(","); freqs.length = 0; sfx("warn"); out.warn = freqs.join(",");
    const q = document.getElementById("setQuick"); out.box = q.tagName; out.dupIds = [...document.querySelectorAll("[id]")].map(e => e.id).filter((v, i, all) => all.indexOf(v) !== i); out.def = q.value.split("\n")[0]; q.value = "Seal broken\n  Trailer   not swept \n\nNo manifest"; q.dispatchEvent(new Event("input")); closeHelp();
    cfg.tone = "classic"; saveCfg(); window.AudioContext = AC; actx = null;
    const n = document.getElementById("notes"); n.value = ""; const bs = [...document.querySelectorAll("#quickNotes button")]; out.chips = bs.map(b => b.textContent).join("|");
    bs[1].click(); bs[0].click(); bs[0].click(); out.notes = n.value; out.msg = document.getElementById("msg").textContent; out.kept = JSON.parse(localStorage.getItem("lpnlog")).notes;
    out.backup = checkBackup({ lpnquick: JSON.stringify(["  A ", 5, "B"]) }).data.lpnquick; n.value = ""; n.dispatchEvent(new Event("input", { bubbles: true })); return out; });
  // "Is this logged?": scans only say whether a pallet is in the log; nothing is added; it ends when scanning stops.
  {
    const c = await p.evaluate(() => {
      const keep = rows.slice(), out = {}; rows = [{ lpn: "VLT004040273", type: "FPP", fsdu: true }, { lpn: "QUB001899182", type: "BB", fsdu: false }]; save(); render();
      const box = document.getElementById("checkOnly"); box.checked = true; box.dispatchEvent(new Event("change"));
      lastCode = ""; onCode("qub 001899182"); out.hit = document.getElementById("smsg").textContent;
      lastCode = ""; onCode("RBY006291167"); out.miss = document.getElementById("smsg").textContent; out.n = rows.length;
      stopScan(); out.off = checkScan + "|" + box.checked; rows = keep; save(); render(); return out; });
    check("Only check pallets: a scan says whether the pallet is in the log (number and type) and adds nothing; stopping the scan ends it",
      c.hit === "Logged as #2 · BB: QUB001899182" && c.miss === "Not in this log: RBY006291167" && c.n === 2 && c.off === "false|false", c);
  }
  check("a chosen sound for an added pallet is kept and played; warnings always sound the same", s.saved === "chirp" && s.chirp === "990,1480" && s.warn === "300,300", s);
  check("no two parts of the page share an id with Settings open", s.dupIds.length === 0, s.dupIds);
  check("Quick notes: your own list (tidied) under Delivery notes, a tap adds one to the notes once, and it's kept", s.box === "TEXTAREA" && s.def === "Seal broken" && s.chips === "+ Seal broken|+ Trailer not swept|+ No manifest"
    && s.notes === "Trailer not swept. Seal broken." && s.msg === "“Seal broken” is already in the notes." && s.kept === "Trailer not swept. Seal broken." && s.backup === '["A","B"]', s);
  check("no script errors", p.errors.length === 0, p.errors);
  await p.ctx.close();
};
