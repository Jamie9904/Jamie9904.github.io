# Technical decisions

## No backend; data on the device

Everything runs in the browser and is stored in `localStorage`.

- **Why:** the app needs to be free to host (GitHub Pages), work with no signal on a loading bay, and need no accounts or IT involvement.
- **Trade-off:** data is per device and per browser. There is no sharing between devices and clearing site data loses it. This is mitigated by backup/restore (all `lpn*` keys to a JSON file), a "last backed up" note in Saved deliveries, and by exports being the real record.
- **Consequence:** because a backup file can be edited or damaged before it is restored, saved data can't be trusted just because the app wrote it (see [Saved data is tidied when read](#saved-data-is-tidied-when-read)).
- **Trade-off:** history is deliberately short (this week and last week, max 50 entries) to stay well inside `localStorage` limits. Since build 60 "this week and last week" is judged by the later of the delivery date and the day it was saved (see [Saved deliveries kept by the later of date and save day](#saved-deliveries-kept-by-the-later-of-date-and-save-day-build-60)).

## Plain scripts, no framework or build step

Five classic scripts share globals instead of modules or a bundler.

- **Why:** files can be edited and uploaded straight to GitHub without tooling, and each file has one job, so an update usually touches one or two files.
- **Trade-off:** load order matters and names can collide. Cross-file calls that run before the later file loads are guarded with `typeof fn === "function"`.

## Heavy libraries from CDNs, loaded on demand

ExcelJS, jsPDF, pdf-lib, ZXing and Tesseract are loaded by `loadScript()` only when a feature first needs them, from cdnjs with jsDelivr as fallback, with pinned versions. pdf.js is also loaded only when first needed, with a pinned version, but by `import()` from jsDelivr with unpkg as fallback (see [pdf.js 6](#pdfjs-6-the-legacy-build-loaded-as-a-module)).

- **Why:** first load stays small and fast on a phone; pinned versioned URLs never change, so the service worker can cache them forever (cache-first in `lpn-libs-v2`).
- **Trade-off:** each feature needs one online use before it works offline. If the Excel library cannot load at all, `fallbackXls()` saves a basic HTML-based `.xls` instead of failing.
- **Trade-off:** the app depends on the CDNs serving the same file. The fingerprints below make sure a changed file is refused rather than run.

## Network-first service worker

App files are fetched network-first with `cache:"no-cache"`, and the install step pre-caches with `cache:"reload"`.

- **Why:** an earlier cache-friendly setup let GitHub Pages' 10-minute HTTP cache serve stale files after an update. Revalidating every request makes updates appear immediately when online while still falling back to the cache offline.
- **Discarded:** cache-first for app files (fast, but updates lag until the cache is bumped and the user reloads twice).

## pdf.js 6, the legacy build, loaded as a module

The app reads PDFs with pdf.js 6.4.299, the "legacy" build. Every PDF is opened through one function, `openPdf()` in `compare.js`, which is plain `getDocument({data:bytes})`.

- **Why upgrade:** the app opens PDFs it did not make: supplier manifests in the Manifest check, and exported logs that may have been passed around before being loaded back. The previous version, 3.11.174, had a flaw (CVE-2024-4367, advisory GHSA-wgrm-67xf-hhpq) where a specially made font in a PDF could make pdf.js run code in the page. Build 28 worked round it with `isEvalSupported:false`; build 29 replaces that with the real fix by moving to a version past the known flaws: CVE-2024-4367 (fixed in 4.2.67) and CVE-2026-16633 / GHSA-hq66-cqwq-w95j (affected 5.6.83 up to 6.2.108).
- **No options needed:** pdf.js 6 no longer has `isEvalSupported` or `enableScripting`. It no longer compiles anything from a file, and a PDF's own scripts only run in the pdf.js viewer, which the app doesn't use. So the protection is the version, and a check in `tests/groups/04-version-note.js` reads the pdf.js version from the URLs in `compare.js` and fails if it is in either known bad range.
- **Legacy build:** it is made for older browsers and phones. Even so it needs roughly iOS/Safari 16.4+, Chrome 94+ or Firefox 93+. On older phones PDF reading fails with a plain message (`PDF_LOAD_MSG`) that says to type the numbers in the box instead; the rest of the app is unaffected.
- **Loaded with `import()`:** pdf.js 4 and later are published only as ES modules, so `loadScript()` (a script tag) can't load them. `loadPdfJs()` uses a dynamic `import()` with a 15-second limit per host and sets `window.pdfjsLib` itself, so the rest of the code is unchanged.
- **jsDelivr then unpkg:** cdnjs only hosts the modern build, so the hosts differ from the other libraries. The worker (`pdf.worker.min.mjs`) comes from the same host as the library; pdf.js wraps a worker from another site itself, so no copy on the app's own site is needed. `unpkg.com` was already in the service worker's `CDN` list, so both files are cached in the library store (now `lpn-libs-v2`) on first use.
- **One function for every reader:** `readPdf()`, `readLogPdf()` and `parseExported()` all call `openPdf()`, and a scan in `tests/groups/04-version-note.js` fails if `getDocument(` appears anywhere else, so a new PDF reader can't bypass it.
- **pdf-lib not affected:** pdf-lib (merging the uploaded log PDF into the manifest check PDF) only copies objects from one PDF into another and never runs anything from the file.
- **Trade-off:** the version check only knows the bad ranges written into it. A new pdf.js advisory means adding its range to the check and, if the pinned version is affected, moving it (in `compare.js` and `package.json` together).

## Saved data is tidied when read

Everything read from `localStorage` goes through `cleanRows()`, `cleanDel()`, `cleanHist()`, `cleanNames()`, `cleanCfg()` and `okLogo()` in `core.js` (and `normList()` for presets), at start-up and when a backup is checked.

- **Why:** saved data can come back from a backup file that someone has edited or that got damaged. Before, a `null` in the saved deliveries or an object where text was expected could stop the app opening, and an object in a delivery field could reach ExcelJS, which writes `{formula}` or `{hyperlink}` objects as formulas and links.
- **Tidy, don't refuse:** at start-up a value that doesn't fit is dropped or replaced with a safe default (an unknown pallet type becomes `Mixed`, a bad date becomes empty), so the app always opens with whatever can be used. Only the restore step refuses a file outright, and only when part of it isn't readable JSON.
- **Settings only from known values:** `cleanCfg()` keeps only keys the app has, with the right type, and the text size, date format and default type only from their allowed lists, so a backup can't set something the Settings panel couldn't.
- **Limits:** text fields 2000 characters (the notes box has the same `maxlength`), LPNs 100, names 60 and at most 6. These are far above normal use and stop a crafted file filling storage or an export.
- **Logo only as an image in the file:** `okLogo()` accepts only a PNG or JPEG data URL. Otherwise a saved logo could be a web address, and showing it would contact another site every time the app opened.

## Restore asks first, keeps a copy and never reloads by itself

Restoring a backup checks the whole file, says what it holds, and only changes anything after **Replace my data with this backup**. It downloads a backup of the current data first, rolls back if writing fails, and then shows a **Reload the app** button.

- **Why ask first:** restore replaces everything in the browser. Before, choosing the wrong file wiped the current log and saved deliveries straight away with no way back.
- **Why a copy first, and stop if it fails:** the copy is the only way back from a wrong restore, so if `backupNow()` can't save it, nothing is replaced.
- **Why roll back:** `localStorage` can run out of space part-way through writing. The old values are kept in memory and put back, so the browser never ends up with half of each.
- **Why no automatic reload:** on phones the download of the copy may still be waiting (iPhone asks before saving a file). Reloading straight away, as the app used to after 0.7 seconds, could lose that copy. The user reloads once it has saved.
- **Trade-off:** one more tap, and the restored data isn't visible until the reload.

## Files from outside only give plain text

The `LPNLOG2:` data in a log PDF is read as plain values only (`isTxt()`), the Manifest check log copy tab writes each cell as a number or a string, and the basic `.xls` marks typed text cells as text (`mso-number-format:"\@"`).

- **Why:** a PDF's keywords or a spreadsheet can be edited by anyone before it is loaded back. ExcelJS turns an object value into a formula or link, and Excel treats a text cell starting with `=` as a formula in an HTML-based `.xls`. Exports are printed and emailed on, so they must only carry what was typed or scanned.
- **Counts stay numbers:** in the `.xls`, only the typed values are marked as text; the side-table counts are left as numbers so they still add up in Excel.

## Merged log PDFs lose links and page-open actions

When the Manifest check adds an uploaded log PDF to its own PDF, `buildCmpPdf()` deletes `/AA` and `/Annots` from each copied page.

- **Why:** a log PDF from outside could carry a page-open action (which can be a script) or a link, and the merged file is the one that gets emailed and printed. Only what is printed on the page is needed.
- **Trade-off:** any genuine links or comments in the uploaded PDF are lost in the merged copy.

## Library fingerprints (SRI)

Every library loaded by a script tag has a `sha384` integrity hash in the `SRI` map in `core.js`, and is loaded with `crossorigin="anonymous"`.

- **Why:** the app runs code from cdnjs and jsDelivr. If a file there were changed or tampered with, the browser now refuses it instead of running it with access to the user's data.
- **Checked both ways:** a check in `tests/groups/05-outside-data.js` fails if a library address in the code has no hash or a hash has no address, and `tests/sri.js` downloads every file and compares the hash each week, so a CDN change shows up as an email before users notice a feature failing.
- **Not covered:** pdf.js is loaded with `import()`, which has no integrity option in this code, and Tesseract fetches its worker, engine and language data itself. Those files are not fingerprinted.
- **Trade-off:** upgrading a library now also means updating its hashes in `SRI` (both CDN addresses), or the browser will refuse the new file. The `lpn-library-upgrade` skill is the procedure for upgrades.

## Offline library store keeps only complete downloads (`lpn-libs-v2`)

The service worker saves a library only if the download succeeded (`res.ok`), never answers a checked request with an unchecked (opaque) copy, and the store was renamed from `lpn-libs-v1` to `lpn-libs-v2`.

- **Why:** a failed or unchecked download kept in the old store would have been served for ever, since library addresses never change. An opaque copy also can't satisfy an integrity check, so it would make the library fail to load even when online.
- **Exception for the photo reader:** Tesseract's own files can only be fetched unchecked, so those opaque copies are still saved. If the reader fails to start (including a 90-second limit on starting), `dropOcrCache()` deletes them so the next try downloads them again.
- **Why rename:** the `activate` step deletes any cache that isn't `CACHE` or `LIBS`, so the new name clears the old store once without extra code.
- **Trade-off:** after this update every feature needs internet once more to download its library again.
- **Old font hosts removed:** `fonts.googleapis.com` and `fonts.gstatic.com` were dropped from the `CDN` list, as the fonts are part of the app.

## Content Security Policy in the page (build 31)

`index.html` has a Content Security Policy (a rule list saying where the page may load scripts and other files from, and which sites it may talk to) as a `<meta http-equiv="Content-Security-Policy">` tag, placed before any script. GitHub Pages can't send custom headers, so a meta tag is the only way to set one.

- **Why:** a second line of defence. If a file from outside or a changed library tried to load a script from another site, send data somewhere else or run text as code, the browser blocks it. Fingerprints (SRI) only cover the libraries loaded by a script tag; the policy also limits what pdf.js and the photo reader (which aren't fingerprinted) can load and contact.
- **What it allows, and why:**
  - `script-src 'self'` plus `https://cdnjs.cloudflare.com`, `https://cdn.jsdelivr.net`, `https://unpkg.com`: the app's own files and the three library CDNs. No `'unsafe-eval'` and no `'unsafe-inline'` for scripts, so text can't be run as code and the page has no inline scripts.
  - `'wasm-unsafe-eval'`: lets the photo reader (Tesseract) start its WebAssembly engine. It allows WebAssembly only, not general eval.
  - `worker-src 'self' blob:` and `child-src 'self' blob:`: the background workers of pdf.js and the photo reader, which can be started from `blob:` addresses. `child-src` is there as the fallback older Safari uses for workers.
  - `connect-src 'self'`, jsDelivr, unpkg and `https://tessdata.projectnaptha.com`: the hosts the app and its libraries fetch from (including the photo reader's language data).
  - `img-src 'self' data: blob:` and `font-src 'self' data:`: the logo and pictures made in the app; the fonts are self-hosted.
  - `style-src 'self' 'unsafe-inline'`: the app sets `style` attributes and `style.cssText` from code (for example the hidden print frame in `printBuf()`).
  - `frame-src blob:` and `object-src blob:`: printing loads the PDF into a hidden `<iframe>` from a `blob:` address.
  - `base-uri 'none'` and `form-action 'none'`: nothing can change where relative addresses point or send a form anywhere.
- **Trade-off:** reading photos now needs iOS 16 or newer on an iPhone, because older Safari doesn't understand `'wasm-unsafe-eval'` and blocks the photo reader's engine. The app's message and the Guide say so. Barcode scanning, typing numbers and reading PDFs (iOS 16.4+ since build 29) are unaffected.
- **Other trade-offs:** adding a new library host, or a library that fetches from a new place, means updating the policy too, or the feature fails as if the library couldn't load. `'unsafe-inline'` for styles stays, because the app relies on inline style attributes.
- **How it is kept working:** The checks (`tests/groups/07-security-policy.js`, and on GitHub `18-real-photo.js`) check the policy is in place before any script with no general eval, that everyday screens run with nothing blocked, and (on GitHub, with the real libraries and the real photo reader) that Excel, PDF export, PDF reading, pdf-lib, photo reading, printing and ZXing all work with nothing blocked in the page or its workers. This automated coverage of photo reading was what held the policy back before.

## Exports designed to be read back

The Excel log keeps an `LPN` header cell and labelled delivery cells (Date, Received by, Trailer number…), and PDFs carry the whole log as JSON in the PDF keywords (`LPNLOG2:`).

- **Why:** exported files are the long-term record. Saved deliveries can be rebuilt by importing them, and the manifest check can use them as the log, without OCR errors.
- **Constraint:** layout changes must keep those labels and that keyword format. The checks (`tests/groups/06-real-export.js`) check the import path.

## Print-first spreadsheet styling

A4 portrait, fit to one page wide, repeated header row, page-number footer, medium inner borders with a thick outline, grey zebra rows, gridlines hidden on screen.

- **Why:** the sheets are mainly printed and viewed on desktop. Thin borders disappeared in Excel's scaled print preview, so heavier lines were chosen deliberately.
- **Trade-off:** on phones the sheet opens zoomed in. A saved zoom level was rejected because it would also shrink the desktop view.

## Spreadsheet sizes worked out in the app

The LPN column width and every table row height in the spreadsheets are calculated in `export.js` (`xlLpnWidth()`, `xlLines()`, `xlLpnLines()`) from the text they hold.

- **Why:** the rows need a set height for the print layout, and Excel and Google Sheets don't grow a row whose height is set, so long notes and longer LPNs were cut off. Only the Notes row used to get a rough height (characters ÷ 16); now every Delivery Details row and every LPN row is sized by estimating word wrap.
- **Cap on the LPN column (40 units):** a bad scan, such as a web address read from a QR code, could otherwise make the column so wide that the sheet shrinks to an unreadable size when it is fitted to one A4 page wide. Over-long values wrap onto a taller row instead.
- **Trade-off:** the line counts are estimates based on average character widths (about 0.72 characters per unit for 14pt Arial and 0.6 for Courier New), not measured text, so a row can come out slightly taller than needed.

## Exports say which version made them

Every export carries "LPN Pallet Log vX.Y (build N)": a line under the tables, the spreadsheet and PDF page footers, the `.xls` fallback and the PDF keyword data.

- **Why:** exports are the long-term record and get passed around, so when a file looks wrong it helps to know which code made it. The changelog version alone doesn't change with each release, so the build number (the `CACHE` number in `sw.js`, which goes up with every app change) is added.
- **Build read once at page load:** reading `sw.js` when the page loads, rather than at export time, means the number matches the code actually running, even if a newer version has been published since. `sw.js` is cached by the service worker so this also works offline, and the cache names are a second fallback.
- **Never holds up an export:** exports wait at most 1.5 seconds for the build number; without it the file just says "LPN Pallet Log vX.Y".
- **Constraint:** the line under the tables starts with "Made with ", and the import code stops at a cell starting with that, so the wording must keep that start.

## One spreadsheet reader for both importers

Importing an exported log (Saved deliveries) and loading a log in the Manifest check both turn an `.xlsx` sheet into a grid with the same `sheetGrid()` in `compare.js`.

- **Why:** before, the Manifest check blanked the repeated cells of merged blocks but the import did not, so the two could read the same file differently. With one reader, a fix to how sheets are read applies to both.
- **Merged blocks read once:** ExcelJS gives every cell of a merged block the block's value. `sheetGrid()` keeps it only in the top-left cell, so a line that spans the table (the "Made with …" line, the title band) appears once rather than in every column.
- **Trade-off:** `sheetGrid()` lives in `compare.js` but `panels.js` uses it too, so `compare.js` must load before an import runs (both are loaded by `index.html` at start-up).

## Logo converted for exports

The logo is redrawn on a white canvas as a JPEG (max 600px) and fitted inside the space without stretching (`exportLogo()`, `fitLogo()`).

- **Why:** embedding the original PNG made each PDF about 1.5 MB, and the old code stretched non-wide logos. The JPEG version is about 100 KB with no visible difference in print.

## OCR with LPN-specific repair

Tesseract reads photos, then `extractLpns()` only accepts `prefix + 8–12 characters` with at least six digits, repairs look-alike characters in the number part and re-reads each match from a cropped, enlarged region.

- **Why:** manifests and printed logs are photographed in poor light; generic OCR output is too noisy. Restricting to known prefixes (presets) further cuts false matches.
- **Trade-off:** OCR can still misread, so users are always asked to check the numbers before comparing. Since build 35 a prefix letter read as a look-alike digit is mended only when other numbers on the same photo show the pattern (see below).

## Photo clean-up against the local paper, sparse text mode and a per-page tidy-up (build 35)

`prep()` compares each pixel with the paper around it instead of stretching the contrast of the whole page; Tesseract's main pass uses page segmentation mode 11 (sparse text); readings are taken with any prefix, tidied per photo by `tidyReads()`, and only then filtered by the prefix list in `photoLpns()`.

- **Cause (from a user problem report):** the old `prep()` stretched contrast using the whole page's 1% and 99% grey levels. On pale, shaded manifest photos with no dark edge in shot, that stretch turned shade and paper grain into black specks: 3 of the user's 4 photos came out as junk (about 250 junk words).
- **Why local background:** shade across a sheet changes the paper's grey from one side to the other, so one threshold for the whole page can't work. Comparing each pixel with the average of its area (cells about 1/20 of the page, blended between cell centres) and calling it ink below 0.85 × that keeps the text black and the paper white.
- **Why worked out in JS:** shrinking and re-enlarging a canvas would get the blur from the browser, which scales differently in each browser and needs a second full-size image (memory on phones). The cell averages are computed directly, so the result is the same everywhere.
- **Why mode 11:** the default page layout mode skipped whole parts of a manifest page broken up by ruled lines; sparse text finds every number. The close-up re-read of each word still uses mode 7 (single line).
- **Why read with any prefix, then tidy, then filter:** a reading with a look-alike prefix (`VL1…`) would be thrown out by a prefix list of `VLT` before it could be mended. Tidying first means it is mended and kept, and only real other prefixes are reported as left out.
- **Why vote per page:** numbers on one manifest page share a prefix and digit count. The most common shape per prefix (seen at least twice) is the evidence for mending a reading that doesn't fit. A number with nothing to compare against is kept as read.
- **Why the first read is kept when both fit:** the close-up is cut from the black-and-white image, so it is not a better source when the first reading already fits.
- **Why the extra-0 rule is narrow:** a real LPN can have a 0 after its prefix (`RUN0001830763`) and a prefix can contain an O (`LOT`). So a 0 is dropped only when the raw text had O, D or Q straight after the prefix, and never when the result would equal another number read on the same page.
- **Checked:** offline, the app's `prep()` on the user's four photos with Tesseract 5 gave all 18 LPNs right (7 before), also with the photos at full camera size. The automatic checks use readings taken from those photos.
- **Trade-off / not checked:** not tested on a real iPhone. Mending relies on at least two numbers of the same shape on a photo; a photo with one LPN, or a page mixing digit counts under one prefix, gets less help. Users still need to check the numbers.

## Leaving out made-up codes from paper specks (build 36)

When a photo has a clear page pattern, `tidyReads()` leaves out a reading whose prefix matches no pattern on the page and whose digit count isn't an LPN's (9 or 10; since build 39, 10 or 11 for `IM`, see `lpnDigitsOk()` below), and `photoLpns()` notes it in the problem log ("Ignored as not looking like this page's LPNs").

- **Cause (from a second user problem report):** on the phone, photo reading found all 18 real LPNs but also a made-up `DFA51400180`, read from specks on the paper.
- **Why these two conditions together:** a code with a prefix seen nowhere else on the page and a length no LPN has is very unlikely to be real. A lone other prefix with 9 or 10 digits could be a real LPN, so it is kept (and named by the prefix list note if its prefix isn't listed). A short reading of a page prefix (`QUB00189918`) is kept, because it is probably a real number misread and the user should see it to fix it.
- **Why only with a pattern:** with nothing on the page to compare against, the app can't tell what the page's LPNs look like, so nothing is left out.
- **Why logged:** the left-out readings are not added to the numbers box; the problem log keeps a record in case a real number is ever left out. Since build 37, left-out readings with 9 or 10 digits are also named in the per-photo note (see below).
- **Trade-off:** a real LPN with an unusual prefix and a length other than 9 or 10 digits, alone on a page of other numbers, is left out with only the problem log showing it. Users still need to check the numbers against the paper.

## Weighted page votes, prefix length and IM numbers (build 37)

`tidyReads()` weights a clean first reading double when voting for the page's pattern, needs a shape to appear in at least two numbers, also leaves out readings whose prefix length differs from every prefix on the page, and always keeps `IM` numbers (`KNOWN_PFX`). `photoLpns()` returns left-out readings with 9 or 10 digits as `.odd` and `readNote()` names them.

- **Cause:** the GitHub check that reads the user's four photos with the real tesseract.js (see below) found two problems the offline Tesseract command didn't show: on `run.jpg` two of three numbers read with an O between `RUN` and the 0s, so 9 and 10 digits tied and the wrong shape could win; on `vlt.jpg` specks gave `CO1080002090`, `RR1004040021` and `L1121100001`, which have 9 or 10 digits and so passed the build 36 rule.
- **Why a clean first read counts double:** a first reading that is exactly the raw text had no look-alike letters turned into digits, so it is the best evidence of what was printed. A tie between shapes goes to it. Whole-page text readings (`whole: true`) only count once, because the same number can also come from a word, and counting it twice would let it outvote the others.
- **Why a shape must appear in two numbers:** with weights, one clean reading alone would reach a weight of 2; counting numbers instead keeps the build 35 rule that a pattern needs at least two numbers behind it.
- **Why prefix length:** on a page of 3-letter prefixes, a 1- or 2-letter "prefix" is far more likely a speck or a fragment of the text before it than a real LPN.
- **Why `IM` is always kept:** `IM` is a real two-letter prefix used for full pallet picks and can turn up on a page of 3-letter numbers. `KNOWN_PFX` lists prefixes that are real even though they differ from the rest of the page.
- **Why name the 9–10 digit ones in the note:** a reviewer pointed out that a real 2-letter LPN (for example `JD1234567890`) among 3-letter ones would otherwise be dropped silently. It is still not added, because specks often give 9–10 digit junk, but the note names it and says to type it in if it is real.
- **Trade-off:** a real LPN with a prefix length unlike the rest of the page has to be typed in by hand; only `IM` is known. Other real prefixes like that would need adding to `KNOWN_PFX`.

## A photo reading check on the user's real photos (`tools/ocr-check`)

`tools/ocr-check/check.js` runs the app's own photo code on the user's four manifest photos (`photos/`, sent on 31 Oct 2026, address boxes cut off) and scores the result against `expected.json` (18 LPNs at first; since build 57, nine photos plus two turned copies with 54 LPNs). `tests/groups/18-real-photo.js` uses it on GitHub with the real tesseract.js and fails on any missing or extra LPN.

- **Why real photos:** the drawn test pictures are clean; the problems users meet (shade, grain, specks, ruled lines, O read for 0) only show on real photos. The repair rules are tuned on these photos, so every change is scored against them.
- **Why two engines:** where the Claude cloud sandbox can't download tesseract.js, the `cli` engine uses the Tesseract 5 command for the reading and the app's code (`prep`, `cropScaled`, `extractLpns`, `photoLpns`) for everything else, offline. It doesn't read exactly like tesseract.js (build 37's two fixes only showed on GitHub), so GitHub reads the photos with the `js` engine, the app's real `ocrLpns()`, as on a phone.
- **Why the address boxes were cut off:** the repository is public. Since commit `f510058` (after build 55) the git guard also refuses to commit a new or changed photo there until it has been looked at and confirmed with `tools/release/photo-ok.sh` (see "Claude automations kept in the repository").
- **Why it prints what the reader saw on failure:** run logs can't be read from a Claude cloud session, so a "Photo reading detail" notice gives each reading (raw text, first read, close-up) for working out a fix.
- **Trade-off:** four photos from one site; other suppliers' layouts are not covered until their photos are added. The photos make the repository bigger (about 1.3 MB) and, like the rest of `tools/`, are published by GitHub Pages but kept out of the site zip.

## One digit-count rule, with IM numbers at 10 or 11 digits (build 39)

`lpnDigitsOk(x)` in `core.js` is the only place that says how many digits an LPN has: 10 or 11 after `IM`, 9 or 10 after any other prefix. The log warning (`lpnIssues()`), the manifest's unusual-digits note (`oddNote()`, for lines that are letters followed by digits; see build 40 below), `photoLpns()` (`.odd`) and the left-out rule in `tidyReads()` use it directly; the "left out" scans of PDF and photo text (`extractLpns()`, `lpnsFromText()`) and `photoLpns()`'s `.skipped` use it through `maybeLpn()` since build 40.

- **Cause:** the user confirmed that `IM` numbers (full pallet picks) have 2 letters and 10 or 11 digits, while other LPNs usually have 3 letters and 9 or 10 digits. Every place had its own "9 or 10" check, so a real 11-digit `IM` number was warned about when logged and called unusual on the manifest, and a 9-digit `IM` reading was not.
- **Why one function:** the rule was copied into five places in two files. One function keeps the log, the manifest note and photo reading in agreement, and a new prefix with a different length needs one change.
- **Why the warning names the IM rule:** "has 9 digits (IM numbers have 10 or 11)" tells the user which rule the number broke; other prefixes keep "(usually 9 or 10)", because the user said "usually".
- **Trade-off:** only `IM` has its own length. A different prefix with its own length would be warned about until it is added to `lpnDigitsOk()`. The scans still only take 1–3 letters followed by 9 to 11 digits, so a 12-digit number is never named as left out.

## Two side effects of build 39 put back (build 40)

Build 39 made every digit check go through `lpnDigitsOk()`. That had two side effects, which build 40 undoes:

1. **9-digit `IM` readings were no longer named as left out.** The left-out scans (`extractLpns()`, `lpnsFromText()`) and `photoLpns()`'s `.skipped` list filtered by `lpnDigitsOk()`, which rejects `IM` with 9 digits. Before build 39 such a number (9 digits, inside the old 9-or-10 rule) was named. Build 40 filters them with `maybeLpn(x)` in `compare.js`: `lpnDigitsOk(x)`, or `IM` followed by exactly 9 digits. A 9-digit `IM` number is one digit short, probably a misread, so the user is told about it instead of it vanishing.
2. **Typed manifest lines with a dash or no letters were called unusual.** `lpnDigitsOk()` returns `false` for anything that isn't letters followed by digits, so `oddNote()` listed lines such as `VLT-004040265` or `004040265`. Build 40 uses `lpnDigitsOk()` only for lines that are letters followed by digits (spaces removed); any other line is judged by the old rule: the digits at the end of the line must number 9 or 10.

- **Why not loosen `lpnDigitsOk()`:** the log warning (`lpnIssues()`) should still call a 9-digit `IM` number unusual; only the left-out list needs to be wider, so the extra case lives in `maybeLpn()`.
- **Trade-off:** phone numbers stay out: the scans need 1–3 letters straight before (or one space or tab before) 9 to 11 digits, and `TEL 01234567890` or `MOB 07123456789` (11 digits after non-`IM` letters) fail `maybeLpn()`. A line like `IM-123456789` in the typed box is judged by its trailing 9 digits under the old rule, so it is not listed as unusual even though an `IM` number needs 10 or 11.

## Per-file notes and naming numbers the prefix list left out

Each manifest photo, manifest PDF and log photo gets its own note (found, new, already listed), and numbers that look like LPNs but have a prefix outside the list are named, with the fix.

- **Why:** a user reported that manifest photos "stopped adding LPNs" with no hint why. The causes look the same from outside: the numbers were already in the box, the prefix list filtered them out, or the photo couldn't be read. One line per file tells them apart.
- **Why only real 9–10 digit numbers:** naming every letters-and-digits match flagged PO numbers, phone numbers and references. LPNs have 9 or 10 digits (10 or 11 for `IM` since build 39), so the "left out" scan only takes real digits of those counts (no look-alike repair; `lpnDigitsOk()`, or an `IM` number one digit short since build 40, `maybeLpn()`), and the wording says "if they are LPNs" because the app can't be sure.
- **Why not add them anyway:** the prefix list is there to cut noise; the user decides whether to add the prefix or clear the list.
- **One bad photo doesn't stop the rest:** before, the first failure ended the batch and lost the notes for the photos after it. Now each failure is a note and reading carries on, as it already did for PDFs (except when the PDF reader itself can't load, where every later file would fail the same way).
- **Trade-off:** with many files the message gets long; `.msg` wraps long words so it never widens the page.

## Problem log kept on the device, sent by hand

The app keeps its last 300 notable events in `lpndiag` and offers them as a downloadable text file, rather than sending error reports anywhere.

- **Why:** problems are reported after the fact from phones on the loading bay, where nobody can open developer tools. A report with the version, device, current Manifest check state and recent reads and errors shows what happened without asking staff to describe it in detail.
- **Why not automatic reporting:** the app has no backend. Sending data out would need a service and would send LPNs and text from supplier documents off the device without the user choosing to.
- **Why capped:** 300 entries of at most 300 characters keeps it small in `localStorage` (the check keeps it under 120,000 characters) so it can't crowd out the log and saved deliveries.
- **Why not in backups:** the log describes this device. Restoring another device's log would mix up two devices' events, so backups leave it out, ignore it when restoring, and a restore keeps the current one.
- **Trade-off:** the report contains LPNs, file names and the start of text read from photos. It is only made when the user taps the button, and **Clear** empties it. Since build 42 it can also be attached to a report sent from **Report a problem or idea** (see below); it is still never sent by itself.

## Email via the share sheet, PDF only

"Email PDF" shares a PDF through `navigator.share`, not the Excel file.

- **Why:** mobile browsers only allow some file types to be shared from a web page, and `.xlsx` is often refused. When sharing fails the file is saved and a `mailto:` opened so the user can attach it.

## Soft reminders instead of blocking dialogs

The expected-count check and the "not exported yet" check on Start new delivery show a message and let a second press go ahead, rather than using `confirm()` or disabling the button.

- **Why:** a native dialog can use up the tap that the share sheet needs (Email PDF), and on the loading bay there are legitimate reasons to continue (a short delivery, a log sent another way). Remembering the acknowledgement per log state (`expAck`, `newAck`) means a changed log asks again.

## Live manifest tracking from the same data

Live tracking reads the manifest box in the Manifest check section rather than a separate list.

- **Why:** one place to load the manifest (photo, PDF or typing) serves both the live count and the full comparison, and the text is persisted so it survives reloads. Start new delivery clears it.

## Phone pallet table scrolls with the page

On phones the pallet table has no inner scroll box (`.wrap` is `overflow:visible`, no max height); the sticky column headings pin to the top of the screen instead.

- **Why:** a 60vh scroll box inside a scrolling page means two scroll areas on a small screen, and which one moves depends on where the swipe starts. With one page scroll the whole log is reachable with normal swipes, and the pinned headings keep the columns readable.
- **Trade-off:** a long log makes the page long, so the Manifest check and later cards are further down. Wider screens keep the inner scroll box, where there is room for both.
- **Related:** LPN cells wrap (`word-break:break-all`) on phones, because without the scroll box a long LPN would otherwise widen the whole page.

## Entry bar steps aside, but never while in use

On phones the fixed entry bar slides off screen (`body.cmpfocus`) while the open Manifest check is in the upper part of the screen, and is made `inert` while hidden.

- **Why:** the bar covers the bottom of the screen, which hid the Manifest check's buttons and text boxes. Hiding it only when the Manifest check is open and scrolled up means it is out of the way exactly when that section is being used, and it returns as soon as you scroll back up to the log.
- **Never while focus is inside the bar:** if someone is typing or a hardware scanner is typing into the LPN box, hiding the bar would move or block the field mid-entry and could lose a scan. So `upd()` checks `entry.contains(document.activeElement)` and keeps the bar while it has focus.
- **Why `inert`:** a bar moved off screen with `transform` is still in the page and can still take focus; `inert` stops Tab, a screen reader or a scanner's typing from landing in a field nobody can see.
- **Trade-off:** while the bar is hidden, adding a pallet needs a scroll up first.

## Expected-count line only red when over

The expected-count line is neutral while counting, green when it matches and red only when there are more pallets than expected. It is hidden when Expected pallets equals the manifest count.

- **Why:** being under the expected count is the normal state during a delivery, so showing it in red from the first pallet read as an error. Over the count is the case that needs action. When the manifest sets the expected number, the manifest progress line already shows the same count, so a second line was just repetition.

## Logo in Settings, old controls kept hidden

The logo buttons moved from the Delivery card to Settings. The original `#logoBtn`, `#logoRm` and `#logoFile` stay in `index.html` (hidden), and the Settings buttons click them.

- **Why:** the logo is set once per device, not per delivery, so it was clutter in the card used for every delivery. Keeping the original elements means `export.js` (`showLogo()`, the file input handler) did not need to change apart from mirroring labels onto the Settings buttons.
- **Trade-off:** two sets of ids for one feature; the hidden ones must not be removed while `export.js` still uses them.

## Self-hosted fonts

Atkinson Hyperlegible (chosen for legibility) and IBM Plex Mono (LPNs and numbers) are served from `fonts/`. Since commit `537996a` (live since `main` `ae749e4`) IBM Plex Sans is there too, for the new look (see [the new look](#redesign-stage-1-the-new-look-switch-graphite-and-paper-and-ibm-plex-sans-commits-537996a-and-96c9a58-18-dec-2026-on-updates-not-on-main)).

- **Why:** consistent look offline and no third-party requests.

## Automatic checks with stand-ins

The checks (`page()` in `tests/lib.js`) block all external requests and replaces ExcelJS with a recording stand-in.

- **Why:** runs offline, quickly and deterministically in CI, and can assert on cell values, borders and print settings.
- **Trade-off:** a stand-in only shows what the app asked for, not what the real library makes of it. The real ExcelJS, jsPDF, pdf.js and pdf-lib are now also checked (next section); the camera, the photo reader and phone file viewers are still checked manually.

## Real export libraries in the checks, run on GitHub

`tests/groups/06-real-export.js` also makes a real log `.xlsx`, log PDF and manifest check `.xlsx` with the real ExcelJS, jsPDF, jspdf-autotable and pdf.js, and reads each back through the app's own readers (`parseExported()`, `readLog()`, `readLogPdf()`). The libraries come from `node_modules` and are served in place of the CDN URLs; all other outside requests stay blocked.

- **Why:** the stand-ins can't catch problems that only show with the real library, such as a merged cell read in every column, a long LPN wrapped onto two lines in the PDF, or a file that the app writes but can't import again. Reading the files back with the same functions users rely on checks the whole round trip.
- **Why only where npm works:** the Claude cloud sandbox can't download npm packages or reach the CDNs, so there the group is skipped with a note and the rest of the checks still run. GitHub's runners can always install them, so on GitHub a missing library is an error rather than a skip, and the run ends with a **Checks** notice saying whether the real checks were included. To get the real result from a cloud session, push the branch (branch pushes are fine) and read that notice through the GitHub annotations API.
- **Trade-off:** the checks read the files back; they don't judge how a printed page looks.

## Library versions pinned to the CDN copies

`package.json` lists `exceljs` 4.4.0, `jspdf` 2.5.1, `jspdf-autotable` 3.8.2, `pdfjs-dist` 6.4.299, `pdf-lib` 1.17.1, `tesseract.js` 5.1.1 and `@zxing/library` 0.21.3 as exact versions (no `^`), the same versions the app loads from cdnjs, jsDelivr and unpkg in `export.js`, `compare.js` and `scan.js`.

- **Why:** a check against a different version than users get proves nothing about the live app. A check that runs everywhere compares the two and fails if they differ, so the CDN URLs and `package.json` have to be changed together.
- **Why tesseract.js and ZXing too:** the checks don't run them, but they read outside files (photos and barcodes), so they are pinned for the version check and the security advisory check.
- **Workflows install with `--ignore-scripts`:** the packages are only files the checks serve to the browser, so none of their install scripts needs to run. The workflows also get read-only repository access and a 10-minute limit, as they only need to read the code and should not run on if something hangs.

## Claude automations kept in the repository

The hooks, agents and working notes for Claude Code are committed in `.claude/` on `main` rather than kept in one person's local settings.

- **Why:** the rules they enforce belong to the project, not to a machine: bump `CACHE` in `sw.js` with every app change, keep `docs/` off `main`, and only push when the checks pass. Kept in the repository, they apply in every fresh checkout and cloud session, change through normal commits, and can be read by anyone.
- **Cost:** none for the site. Jekyll leaves dot-folders out of the published site, so `.claude/` is not served and is not in the service worker cache.
- **Limit:** they only run inside Claude Code. Manual commits and edits on the GitHub website are still covered only by the `test.yml` checks after the push.
- **Only real git commands:** the git guard matches `git` followed by `commit`, `push` or `merge … docs`, with only git's own options allowed in between: `-C <dir>`, `-c <key=value>`, `--git-dir`, `--work-tree` or `--namespace` (with `=` or a space before the value), and other `--options` such as `--no-pager`. Earlier it matched any command containing "git" and "commit" or "push", so `git stash push`, an `echo`, or a script that only mentioned those words set off the checks.
- **Other ways of writing git are caught too:** `git` counts at the start of the command, after `;`, `&`, `|`, `(`, a backtick or a space, after a `/` (so `/usr/bin/git push` counts), and after `-c` followed by a quote (so `sh -c "git push"` and `bash -c 'git commit …'` count). A quote counts only straight after `-c`, so searching for the text, as in `grep "git push" .`, does not set off the checks.
- **Session-start status line:** `session_start.py` tracks every GitHub branch and fetches at the start of each session, because the git guard compares `CACHE` with `origin/main` and a clone that only tracks some branches reports branches already on GitHub as "unpushed". It never asks for a password and never blocks the session, since it has no terminal and a session that can't start is worse than a stale status line.
- **Download copy reminder:** `outputs_reminder.py` reminds once per `main` commit when the user's download copy (`/mnt/user-data/outputs/lpn-site` and `lpn-site.zip`) no longer matches `main`, because that copy is what gets uploaded by hand and it was easy to forget after a release.
- **Accessibility reviewer agent:** a read-only `a11y-reviewer` agent, used after UI changes, measures accessibility in a real browser (Playwright at 360, 390 and 1300 px wide, light and dark) instead of reading the code alone, because contrast with a user-picked theme colour, tap target sizes, focus hidden under the fixed entry bar and overlaps at 200% zoom or Extra large text only show on the rendered page. Its 44 px tap target rule is for the controls used while scanning, since the app is used on phones with gloves and in poor light.
- **Security reviewer agent:** a read-only `security-reviewer` agent with a checklist for files and text from outside and for the libraries, used when import code, library loading, `package.json` versions or `index.html` change.
- **Cache bump compared with the live site:** the commit check accepts a `CACHE` number higher than the one in `origin/main:sw.js`, as well as a `CACHE` line changed in the commit itself. A branch that has already bumped the cache once therefore doesn't need a new bump for each later commit before it is published.
- **Media compared by what it shows:** the outputs storage rewrites the metadata of pictures and video after they are saved, so comparing raw bytes reported the download copy as out of date every time. `outputs_reminder.py` compares their decoded frames with `ffmpeg` instead. It decodes main's own copy from git rather than the file in the working tree: after a new video is recorded on `updates`, the working tree holds a file that isn't live yet, and comparing that would hide that the download copy still matches (or doesn't match) what is published. If `ffmpeg` is missing or fails, the file counts as different, so the reminder errs towards syncing.
- **Download zip compared by content (after build 53):** `outputs_reminder.py` used to call `lpn-site.zip` out of date when it was older than the newest file in the download folder. Because the outputs storage rewrites pictures' and video's metadata (and so their dates) after they are saved, a good zip looked older. It now opens the zip and compares each site file's bytes with the folder's copy (`lpn-site/<file>`), naming up to five that differ or are missing; a missing zip is reported as missing. Docs, `.claude/` or `.mcp.json` in the zip are still reported first.
- **Pictures, video and SVGs only need to be in the zip (after build 54, commit `481425b`):** the storage adds metadata to those files after saving too, so their bytes in the zip could differ from the folder's copy while showing the same thing, and the zip was reported as out of date. A `.mp4`, `.webm`, `.jpg`, `.jpeg`, `.png` or `.svg` now only has to be present in the zip; the folder copies are still compared with `main` by what they show (above). Every other file is still compared byte for byte.
- **A cache bump in the same command counts (after build 53):** the guard runs before the command, so `sh tools/release/bump.sh && git commit …` (or a `sed` on `sw.js`'s `lpn-log-vN` placed before `git commit`) used to be blocked because `sw.js` hadn't changed yet. The guard now accepts the commit when the text before `git commit` runs `tools/release/bump.sh` or such a `sed`, and its message names `bump.sh`. `.claude/CLAUDE.md` still says to run `bump.sh` on its own before the commit.
- **`tools/release/bump.sh` for the cache bump:** it reads `lpn-log-vN` from `sw.js` and from `origin/main:sw.js` and only bumps (to the live number plus one) when the working copy isn't already higher, so running it twice before a release is harmless and never skips a number. It changes only the `CACHE` line.
- **`config.js` checked as soon as it is edited (`config_check.js`):** a `PostToolUse` hook (30-second limit, registered next to the syntax check) runs the same rules as `tests/groups/19-site-config.js` the moment Claude edits or writes a file named `config.js` beside a `core.js`, so a mistake shows straight away instead of only on GitHub, where a broken file would already have reached phones with every feature on.
- **`config.js` counts for the docs lag:** `docs_reminder.py` and `session_start.py` now include `config.js` in the app files they count, so a settings change (which the docs describe in installation.md) also reminds to update the docs.
- **`guide-checker` agent:** a read-only agent that checks the Guide, Settings, Saved deliveries help, the privacy section, the newest changelog lines and on-screen messages against the code, including how `data-f`/`data-nf` lines read with a feature on and off. `release-reviewer` looks at the diff; this one reads the whole text, because a wrong sentence can sit in a part of the Guide the diff didn't touch. A mismatch in the privacy section is treated as a blocker.
- **One `docs-updater` at a time:** two docs updates running together would share one worktree (`/home/claude/lpn-docs-wt`) and could overwrite each other's commits. The agent writes the time to `/home/claude/lpn-docs-wt.lock` at the start and removes it at the end; a lock under 30 minutes old stops a second run, and an older one is taken to be left over from a run that stopped.
- **Photo privacy guard (after build 55, commit `f510058`):** manifest photos carry delivery addresses, names and phone numbers, and the repository is public, so cutting the address box off is not left to memory. The guard blocks a commit with a new or changed photo in `tools/ocr-check/photos/` until `photo-ok.sh` has recorded that photo's exact git hash, after someone (or Claude, with the Read tool) has opened it and checked it. Using the hash means a photo edited after it was confirmed has to be checked again. The list lives in `.git/lpn-photos-ok`, so it is per clone: a fresh checkout has to confirm photos again before committing them, which errs towards checking. Commits made outside Claude Code are not guarded.
- **UK spelling hook (after build 55, commit `f510058`):** the app's wording is UK English, and US spellings (color, center, canceled…) are easy to slip into new messages. `uk_spelling.js` runs after each edit of `index.html` or an app script and only looks at text people see, skipping code names, CSS and comments, so a CSS `color` or a `theme-color` name isn't flagged. **Trade-off:** it works on a word list, so a US spelling that isn't listed is missed, and a code name written with spaces inside a string would be flagged (the message says to give it no spaces).
- **`old-data-checker` agent (after build 55, commit `f510058`):** a read-only reviewer for changes to how saved data, backups and exports are read or written, because a stricter check or a renamed key can quietly refuse data phones already hold or logs printed weeks ago. It runs `21-old-data.js` and treats anything that would lose, change or refuse older data as a blocker.
- **Never-build list in `release-reviewer` (after build 55, commit `f510058`):** the user has decided against some features for good: timing deliveries (it would be used to rush people and get them in trouble; see "No delivery start and finish times (build 49)"), damage reasons for short pallets (shortages can't be known without a full breakdown from the DC) or torn wrap, anything for shared work phones (the company doesn't use them), the compact Delivery/Manifest layout (reverted), a saved zoom level or phone-first exports (exports are mainly printed on desktop), and asking people to type or paste tokens (they only go into GitHub secrets). Writing them into the reviewer's checklist as blockers means they are caught even when they come back partly or under another name.
- **Push blocked while app or check files are uncommitted (after build 58, on `updates`):** the pre-push checks run `node tests/run.js` on the working tree, so they test whatever is on disk, not what the push sends. Build 58's `core.js` change was left out of its commit: the checks passed here and only GitHub caught it. The guard now refuses the push while an app file, `config.js`, `sw.js` or a file under `tests/` is changed but not committed. **Trade-off:** it can't tell a deliberate local experiment from a forgotten file, so either has to be committed or put back before pushing. At first new files git didn't track yet weren't counted, so a brand-new file that was never added still got through; since build 59 the guard reads `git status --porcelain --untracked-files=all` and also counts new files, and any `.js` file at the top of the repository (not only the listed app files), so a new app script or a new check under `tests/` left out of the commit stops the push too. The message says to commit them, or put changed ones back and delete new ones that aren't wanted. **Trade-off:** a scratch `.js` file or test output left at the top level or under `tests/` now blocks a push until it is deleted or committed. Docs-branch pushes skip it, as they don't run the checks either.
- **Commenting on and closing reports without a prompt (after build 58):** `.claude/settings.json` allows `gh api -X POST` and `-X PATCH` on `repos/Jamie9904/lpn-feedback/issues/*`, so Claude can reply to and close Report a problem issues. The permission only covers that private repository's issues, and `.claude/CLAUDE.md` and the `lpn-feedback-triage` skill keep the decision with the user: Claude asks first, and gives the issue link instead when closing is refused.
- **SVGs compared without their metadata (build 51):** the outputs storage also adds a `<metadata>` block (content credentials, with an `xmlns:c2pa` attribute) to SVGs such as `media/share-qr.svg`, so they are compared as text with that block and attribute removed. SVG is text, so no decoding is needed; anything else that differs, or a read failure, still counts as different.

## One working branch, updates

Every change is committed and pushed on one branch, `updates`, and `main` only moves by fast-forwarding to `updates` when the user says to publish. The git guard blocks commits on `main` and creating new branches whenever `origin/updates` exists.

- **Why:** one branch per change left a trail of merged branches that this session can't delete on GitHub, and they had to be listed for the user to remove by hand. With one branch there is nothing to clean up, and pushing `updates` still runs every check on GitHub without touching the live site.
- **Why fast-forward only:** `git merge --ff-only` keeps `main` exactly equal to what was checked on `updates`, with no merge commits, and fails loudly if the two have diverged.
- **Why only when `origin/updates` exists:** in a clone or fork without that branch the guard behaves as before, so it doesn't block normal work there.
- **Trade-off:** changes can't be kept apart on separate branches; unfinished work on `updates` has to be finished or reverted before the next release. The session-start line says when `updates` is behind `main`, for example after a fix made on GitHub.

## No branch protection on `main`

`main` has no GitHub branch protection rule. This is deliberate: releases push to `main` directly (`tools/release/ship.sh` fast-forwards and pushes it), and the same safeguards are already in place without one: the git guard blocks commits on `main` in Claude Code, `ship.sh` only moves `main` to a commit whose **Checks** run on `updates` has passed, and `test.yml` runs again on `main`.

- **Why not a rule requiring pull requests or passing checks:** releases are fast-forward pushes, not pull requests, and a rule would block them or need exceptions.
- **Site settings:** the user's decision is that changes to `config.js` are made by asking Claude (who uses the `lpn-site-settings` skill, saved to the user's account, and whose edit is checked at once by `config_check.js`) rather than by editing the file on GitHub. Editing on GitHub still works (see [installation](installation.md#site-settings-configjs)); it is just not the preferred way.
- **Trade-off:** an edit made on the GitHub website, or a push from a terminal, reaches `main` unchecked until `test.yml` reports on it.

## Release script instead of release steps typed each time

Publishing is `sh tools/release/ship.sh`, not a list of git commands followed by checking things by hand. The `release-lpn` skill and `.claude/CLAUDE.md` point to it.

- **Why:** the steps after the push (wait for Checks and Pages, check the live site, update the download copy and zip) were easy to skip or do in a different order. The script does them the same way every time and stops at the first problem, so a release is only reported as done when the live site has been checked.
- **Why it waits for Checks on `updates` first:** `main` is only fast-forwarded to a commit that has already passed every check on GitHub, including the real-library and photo reading checks that are skipped locally.
- **Why it starts the health check:** the weekly `health.yml` already checks the live build number, the CDN libraries, the live demo video (until build 67) and the live photo reading, so running it straight after a release checks the published site rather than the repository, without a second set of checks to keep up to date.
- **Limits:** it needs `gh` signed in and network access to GitHub; it never touches the `docs` branch. In the download folder it overwrites the site files and removes any file that is no longer one, so a file deleted from the app doesn't linger in `lpn-site` or the zip. The built-in browser check of the live site is still done separately when the browser is connected.

## Live photo reading in the weekly health check

`health.yml` reads the user's four manifest photos with the live site (`tools/ocr-check/check.js --url=https://jamie9904.github.io/`), not only with the files on `main`.

- **Why:** the checks on a push read the photos with the repository's code. Reading them with the published site also catches a site that serves something different from `main`, such as an old copy, and runs every week even when nothing is pushed.
- **Cost:** the extra reading of four photos with tesseract.js made the run longer, so the health check's limit went from 10 to 15 minutes.

## Demo video recorder kept in the repository

*Superseded in build 67 (commit `ac69429`, live since `main` `ae749e4`): the videos, their tools and checks were removed; see "Build 67" at the end.*

The tool that makes `media/demo.mp4` lives in `tools/demo-video/` on `main`, and records the real app from the repository rather than a separate mock-up.

- **Why in the repository:** the video has to be remade whenever the screens it shows change. With the recorder next to the app, one command (`sh tools/demo-video/make.sh`) re-records it from the current files and saves a fingerprint of the key screens (`screens.json`) that `npm test` compares the app with.
- **Why an offline voice:** the Kokoro "Heart" voice (Apache 2.0) runs locally through sherpa-onnx, so re-recording needs no account or paid speech service and gives the same voice every time. The engine and model (about 350 MB) are downloaded from GitHub once into `~/.cache/lpn-voice` rather than committed.
- **Why music is optional:** the music and sound effects are not in the repository. `render.py` adds them only when `SFX_DIR` points at them, and otherwise renders the voice only.
- **Why a stand-in camera for Live scan:** the recording has no camera, but the scanning scene should show the real Live scan screen. `record.mjs` gives the page a drawn barcode label as its camera stream and a stand-in `BarcodeDetector` that reports the code shown on it, so only the camera and the reading are faked; adding the pallet with the selected type and the "Added" message come from the app's own `onCode`.
- **Why UK locale:** the recording context is set to `en-GB` and `Europe/London`, so dates on screen show UK style, as warehouse users see them.
- **Trade-off:** `tools/` is on `main`, so GitHub Pages publishes it, though the app never loads it. It is kept out of the site zip and the download copy.

## Demo video staleness: screen fingerprint that warns, not fails

*Superseded in build 67 (commit `ac69429`, live since `main` `ae749e4`): the videos, their tools and checks were removed; see "Build 67" at the end.*

Whether the demo video is out of date is judged by comparing the app's key screens with `tools/demo-video/screens.json`, not by counting commits. The session-start line only counts commits to `index.html` and `styles.css`.

- **Why a fingerprint:** counting every change to the page, styles and five scripts flagged the video after changes that don't show on screen. Comparing position, size, text and colours of the parts the video shows points at real visible changes, with a 6px tolerance for small shifts.
- **Why only a warning:** re-recording needs the voice engine, `ffmpeg` and a person to look at the result, and a visible change may be in a part the video doesn't dwell on. A failing check would block unrelated releases; a "Demo video may be out of date" annotation leaves the decision to re-record to a person.
- **Why the session start keeps a hint:** it costs nothing and needs no browser, so it only counts page and style commits and points at `npm test` for the real answer.
- **Weekly playback check:** `health.yml` downloads the live `demo.mp4` and poster and decodes the video with `ffmpeg`, because `npm test` only checks the player and file size, not that the published file plays.
- **Fixed date:** the made-up delivery is dated 30 October 2026, so `fingerprint()` sets the page clock to that day (`page.clock.setFixedTime`). Without it the "log is dated before today" reminder appears on any later day, moves everything below it and gives false "may be out of date" warnings.
- **Trade-off:** only nine parts at one phone width are compared, so changes in other screens or in the scenes the recorder plays are not caught. `screens.json` has to be committed with each new video.

## Weekly health check as a GitHub workflow

The weekly check of the live site, the CDN libraries and the tests is `.github/workflows/health.yml`, not a Claude scheduled task.

- **Why:** GitHub's runners can reach the live site and cdnjs, jsDelivr and unpkg, which the Claude cloud sandbox cannot, so only a runner can actually test that the libraries still download and that the live site serves the current `sw.js`. GitHub also emails on a failed run without any extra setup, and a passing run stays quiet.
- **Trade-off:** it only reports. A broken CDN URL or an unpublished update still needs someone to act on the email.

## Security advisories checked automatically, with written exceptions

`tests/advisories.js` asks osv.dev (which includes GitHub's advisories) about the seven pinned library versions. A new high or critical advisory fails the weekly health check; others are warnings. Advisories that were looked at and don't affect the app are listed in `tests/advisories-accepted.json`, each with the reason.

- **Why:** the app runs these libraries on files from outside (manifests, log PDFs, spreadsheets, photos, barcodes), and versions are pinned, so a new advisory for a pinned version would otherwise only be found by someone looking.
- **Why written exceptions:** jsPDF 2.5.1 has 12 known advisories, all in features the app doesn't use (GIF and BMP images, annotations, form fields, `addJS`, XMP metadata, the Node.js build, `html()`, opening output in a new window). Writing down why each one doesn't apply means the check can stay strict for anything new, and the reasons can be rechecked when the code changes. The check also says when an accepted entry is no longer reported, so the list doesn't go stale after an upgrade.
- **Blocking weekly, not on every push:** `advisories.js` and `sri.js` need osv.dev and the CDNs. In `test.yml` they run with `continue-on-error`, so a new advisory or a network problem doesn't stop an unrelated fix from being checked; in `health.yml` they fail the run and send the email.
- **Trade-off:** if an accepted advisory's reason stops being true (for example the app starts using `addJS`), the check won't notice; the `security-reviewer` agent and the note at the top of the file are the reminder.

## Demo video in the Guide, loaded on demand and not cached

*Superseded in build 67 (commit `ac69429`, live since `main` `ae749e4`): the videos, their tools and checks were removed; see "Build 67" at the end.*

The Guide starts with a button that shows a narrated demo video of about 47 seconds (`media/demo.mp4`, about 1.8 MB, with subtitles; 39.7 seconds from build 39, when the button changed from 38 to 40 seconds, and 46.6 seconds since build 49, when it was re-recorded with the damage scene and the button says 47 seconds) instead of loading the player straight away. The service worker leaves `.mp4` and `.webm` requests to the browser.

- **Why a button and `preload="none"`:** most opens of the Guide are to look something up, often on mobile data. Nothing is downloaded until someone asks for the video, so opening the Guide costs nothing extra.
- **Why it isn't cached:** browsers fetch video with range requests, and the partial (`206`) responses can't be stored with the Cache API. Saving the whole file for offline use would need extra service worker code, and would add 1.5 MB to every install for something most people watch once.
- **Why a file on the site:** it comes from the app's own address, so the security policy (`default-src 'self'`) needs no change and no outside video host is involved.
- **Trade-off:** the video needs a signal every time. Offline it shows a plain "couldn’t play" message; the written Guide below it still works offline. A check keeps the file under 3 MB.

## One photo reader per batch, with reads taking turns (build 41)

`ocrLpns()` keeps one tesseract.js reader for a batch of photos or scanned PDF pages (`ocrWorker()`), closes it 15 seconds after the last photo (`ocrDone()`), and queues reads on `ocrQ` so only one runs at a time. Each `recognize()` has a 120-second limit (`ocrRead()`).

- **Why reuse:** starting a reader takes a second or more per photo on a phone; a batch of manifest photos paid that for every photo.
- **Why close after 15 seconds:** the reader holds the engine and language data in memory. Build 41's first version (`1bbbce7`) waited 45 seconds; the review fixes in `bd24f4f` shortened it to 15 seconds, enough to cover the gap between photos in one batch.
- **Why close at once on failure:** a reader that threw or hung may be broken, so the next photo starts a fresh one rather than reusing it.
- **Why a queue:** manifest photos and a log photo can be read at the same moment. They would share one reader, and `setParameters()` (mode 11 for the page, mode 7 for close-ups) from one read would change the mode of the other in the middle of its read.
- **Why a time limit on each read:** a phone can stop the reader while the app is in the background, and `recognize()` then never finishes, which would also block every read queued behind it. After 120 seconds the photo fails with "The photo reader stopped. Try the photo again." A failed close-up re-read is normally ignored, but a stuck one is passed up (`e.stuck`), so a hung reader doesn't cost 2 minutes per close-up.
- **Why close a reader that starts late:** the 90-second start limit only stops waiting; without the extra `terminate()` a reader that finished starting afterwards would stay running unused.
- **Trade-off:** a second batch waits for the first to finish, and the reader's memory stays in use for 15 seconds after the last photo.

## A scan made while a warning waits is kept, not added (build 41)

When the Skip / Add anyway warning is showing, `add()` leaves the new LPN in the box, selected, with "Answer the check first (Skip or Add anyway), then add <LPN>." Escape skips the warning.

- **Why:** an accessibility review found that a hardware scanner types and presses Enter without anyone looking at the screen; before, the second LPN was cleared from the box and lost.
- **Why not add it anyway:** the warning is about the previous pallet and needs an answer first; adding the next one would leave the warning open under a different pallet.
- **Why selected:** if the person scans again instead, the new scan replaces the kept one instead of being appended to it.
- **Why Escape is limited:** it doesn't act while a panel or the install box is open (Escape closes those), while the warning is hidden, or while another box, such as an LPN being edited in the table, has the keyboard (Escape cancels that edit).

## Contrast tokens worked out from the theme (build 41)

`applyTheme()` sets `--bd` (borders of boxes and buttons, at least 3:1) and `--act` (accent used as text and focus outline, at least 4.5:1, mixed towards the text colour until it is). `--line` and `--ac` are unchanged.

- **Why worked out, not fixed:** the theme comes from any two colours the user picks, so a fixed value can't be right for all of them. The checks try the quick themes and pale, dark and orange accents.
- **Why keep `--ac` and `--line`:** filled buttons, the LPN box border and pallet colours keep the exact chosen accent, and dividers stay light; only edges and accent text that need to be read change.
- **Trade-off:** with a pale accent, headings and links are shown darker than the chosen colour.

## Panels and the install box as modal dialogs (build 41)

Opening the side panel or the install box moves focus in, makes `main` and the header `inert`, and gives focus back to the opener on close (`dlgOpen()`, `dlgClose()`).

- **Why `inert`:** without it, Tab and screen readers could reach the page hidden under the shade. `aria-modal="true"` tells screen readers the same.
- **Why un-inert only when neither is open:** both dialogs use the same `inert` switch, so closing one must not make the page reachable while the other is still open. (The Settings link to the install box closes the panel first, then opens the box, which inerts the page again and remembers the focused element at that moment as the one to return to.)

## Accessibility review items not done yet (build 41)

The audit by the `a11y-reviewer` agent that led to build 41 also suggested changes that were not made in build 41: showing the Undo bar in the phone entry bar, LPN cells that can be edited from the keyboard, Escape closing the export menus, and smaller labelling points. Build 42 made them (see below).

## Rest of the accessibility audit (build 42)

- **LPN cells are buttons (`button.lpnedit`), styled as text:** a plain `td` with a click handler couldn't be reached with Tab or announced as something to press. Focus goes back to the edited LPN after Enter or Escape, found by its row index (`data-i`), not its text, because the text may just have changed. Ending an edit by tapping elsewhere doesn't move focus.
- **Undo bar fixed just above the entry bar on phones, 20 seconds, kept while focused:** before, it showed in the page itself, which on a phone could be off screen while scanning, and it went after 9 seconds. It uses `--dockh` (the entry bar's measured height), so it follows the bar's real size. The "Added" note moves above it rather than being hidden behind it.
- **Trade-off (known minor issue):** with the Manifest check open the entry bar steps aside and the Undo bar drops to the bottom of the screen, where it can cover one results row for up to 20 seconds. This was accepted rather than adding more placement rules.
- **Entry-bar counter not announced:** `#dockCnt` changed on every add and was read out on top of the "Added" note, so screen reader users heard the count twice.
- **Smaller points:** a hidden "Remove" heading for the ✕ column, date-specific names for Saved deliveries buttons (several "Open" buttons were indistinguishable), results headings as `h3` so the heading levels don't skip, `--ink` text in `#cmpSum` for contrast, a 44px Matched summary, Escape for the Export menus, and no smooth scrolling for Guide links with reduced motion.

## Report a problem or idea through a Worker into a private repo (build 42)

Staff can send a problem or idea from the **Report a problem** button (labelled **Report** from build 44 to 57) at the top of the page (since build 44), Settings or the Guide; a Cloudflare Worker (`tools/feedback-worker`) turns it into an issue in the private repo `Jamie9904/lpn-feedback`.

- **Why a Worker:** the site is public, so it can't hold a GitHub key. The Worker holds a fine-grained token for that one repo only (Issues and Contents), stored as a Worker secret, and checks every report before using it.
- **Why a private repo:** reports can include LPNs, manifest numbers and text read from supplier documents. Attaching the problem report can be unticked. (Until build 44 the form also said where reports go and what the problem report contains; see below.) This changes the earlier stance in "Problem log kept on the device, sent by hand": the log still never leaves the device by itself, only when attached to a report the user sends.
- **Why limits in a Durable Object:** the Origin check only stops other websites, not scripts calling the Worker directly. One Durable Object keeps the counts for all of Cloudflare's servers (10 an hour per address, 50 reports and 20 photos a day), which is what actually limits spam.
- **Why text in `~~~~` blocks and only the version line as `app`:** anything typed or read from a photo could otherwise add links, `@` mentions or formatting to the issue.
- **Why JPEG only, shrunk in the app:** a 1600px JPEG is small enough to send on a weak signal and to store; checking the data starts like a JPEG stops other files being saved in the repo.
- **Why the issue first, then the photo:** a failed issue never leaves a stray photo in the repo; a failed photo only adds a note.
- **Why some GitHub errors are retried and others not:** 401, 403, 429 and 5xx mean an expired or changed token or GitHub busy, which can work later, so the Worker answers 503 and the app keeps the report. Any other refusal (422) would fail every time, so the app drops it instead of retrying for ever.
- **Why a small offline queue without photos:** `localStorage` is shared with the log and saved deliveries; capping `lpnfeedq` at 5 reports and 300 KB (report cut to 60,000 characters, no photos) means it can't crowd them out. The list is read again before each change, so a report saved while others are being sent isn't lost.
- **Why not in backups:** like the problem log, unsent reports belong to the phone they were written on.
- **Why the deploy skips before set-up:** pushes to `main` that touch the Worker would otherwise fail until the user has created the Cloudflare account and secrets. Running it by hand still fails and names the missing secrets. The GitHub token is only given to the one step that stores it, on stdin, so it can't appear in other steps or the command line.
- **Live in build 43:** `FEEDBACK_URL` is `https://lpn-feedback.jamie9904.workers.dev/report`. Until then it was empty and the form said "Reporting isn’t set up yet" (pointing to Download problem report); that path is still there and still checked.
- **Why the exact origin in `connect-src`, not `*.workers.dev`:** a wildcard would let the page send data to any Cloudflare Worker, including someone else's. Naming one origin keeps the policy as tight as before; the cost is that a new Worker address needs the policy changed too, and a check in `tests/groups/12-report.js` fails if `FEEDBACK_URL`'s origin is missing from it.
- **Why the deploy waits and the test report is optional:** a new workers.dev address can take a few minutes to answer, so the check retries for about 2 minutes instead of failing after 5 seconds. A failed deploy shows Cloudflare's own reason in the notice so it can be fixed without reading the log. The test report makes a real issue, so it only runs when ticked by hand, never on a push.

## Demo video not re-recorded for build 41

Build 41's header buttons size to their text, so the demo fingerprint check (see "Demo video staleness" above) now warns that `#btnGuide` moved and changed size slightly. The change is small and the video still shows the same flow, so it was not re-recorded; the warning stays until the next recording updates `tools/demo-video/screens.json`.

## Report button and report box (build 44)

The report form moved out of Settings into a box in the middle of the screen, opened by a **Report** button at the top of the page, by **Settings → Report a problem or idea**, or by the Guide's link.

- **Why a button at the top:** inside Settings the form was several taps away and easy to miss. A labelled button (icon and the word "Report" until build 58, now "Report a problem"; at least 44px) in the header is always one tap away, on phones at the right of the title row and on desktop before **Guide**.
- **Why a box over the panel, not a jump to Settings:** opened from the Guide or Settings, the box sits on top and the panel stays where it was. The panel is made `inert` while the box is open, and Escape is caught first so it closes only the box; focus goes back to the button that opened it.
- **Why it closes by itself:** after "Sent. Thank you!" there is nothing more to do, so the box closes 1.5 seconds later (only if that message is still showing).
- **Wording (the user's decision):** the note about where reports go was removed from the box, and the tick box says just "Attach the problem report", without the explanation in brackets. The docs still describe what the problem report contains.
- **Trade-off:** the box no longer tells staff before sending that the problem report includes LPNs, manifest numbers and text read from photos, or that it goes to a private GitHub repository through Cloudflare. The tick box can still be unticked.

## Report system in the weekly health check, and reruns of cancelled runs

Tooling only, no app change; on `main` since build 45's release.

- **Why check the report system every week:** the Worker and its GitHub token fail silently: when the token stops working, the Worker answers 503 and phones keep the reports in their queue, so nobody sees an error. `health.yml` now tests the Worker answers, that `FEEDBACK_GITHUB_TOKEN` can read `lpn-feedback`, and that it doesn't run out within 30 days, so the failure email arrives before reports start waiting.
- **Why the token is checked from GitHub, not through the Worker:** the Worker's own copy of the token can't be read back. The health check uses the repository secret the deploy job copies to the Worker, so it only proves the Worker's token works if the last deploy succeeded; sending a real test report would prove it but makes an issue every week, which is why that stays a tick box on the deploy workflow.
- **Why 30 days:** fine-grained tokens usually expire, and GitHub sends the expiry date with every answer (`github-authentication-token-expiration`). An error 30 days ahead gives four weekly emails to replace it. The current token sends no expiry date, so the check only confirms it works.
- **Why a warning, not a failure, for changed Worker code:** a push to `main` that touches `tools/feedback-worker` already redeploys it; the warning only catches a deploy that was skipped or failed. It needs the full history (`fetch-depth: 0`) to compare with the deployed commit.
- **Why Checks has 20 minutes:** a slow Playwright browser install on GitHub made build 44's Checks run hit the 10-minute limit and be cancelled, though no check had failed.
- **Why `ship.sh` reruns a cancelled run once:** a run GitHub cancelled (for example at the time limit) isn't a failed check, so stopping the release for it would be wrong; rerunning more than once could hide a run that always runs too long, so a second cancel stops the release.
- **Feedback triage:** reading the reports is a Claude Code skill (`lpn-feedback-triage`, saved to the user's account), not a workflow. Claude now has read access to `lpn-feedback`, and a weekly Claude scheduled task summarises new reports (Mondays at 10:13 UK time, with a push notification). The task lives in the user's Claude account, not in the repository.

## Corrected numbers named in the photo note (build 45)

When `tidyReads()` changes a reading to match the rest of the page, the photo's note names it and asks for it to be checked against the paper, and the problem log records it.

- **Why:** the tidy-up is a guess from the other numbers on the page. It is usually right, but a wrong guess gives a real-looking LPN that would quietly match or miss the manifest. Naming it costs one sentence and points the check at the numbers most likely to be wrong.
- **Why only those still on the list:** a mended number the prefix list then drops isn't added, so asking to check it would be noise. A number read twice is named once.

## Report a problem with these photos (build 45)

After a batch of manifest photos, a link opens the report box with the worst photo already attached.

- **Why the worst photo, not all:** the report box takes one photo, and each is shrunk and sent in the report body. The one that couldn't be read, or found fewest numbers, or had most skipped, left-out or corrected numbers, is the one most likely to show the problem.
- **Why kept in memory only:** manifest photos can show addresses and other delivery details. Holding the `File` objects in a variable until **Clear**, a PDF read or the next batch means nothing new is stored on the phone, and nothing is sent unless the person sends the report. The trade-off is that the link is gone after a reload.
- **Why a hint, not text:** a ready-made question in the box would let a report be sent with no description at all. As a placeholder it suggests what to say but the box stays empty until the person types.
- **Why Send waits:** sending before the photo is shrunk would send the report without it. A box closed meanwhile drops the photo, so it doesn't turn up in an unrelated later report.

## Seal boxes three across only when the card is wide enough (build 45)

The trailer and seal boxes use a container query on `.dc-trl` (three across at 520px of card width) instead of a 560px screen-width media query. On desktop the Delivery card is a column of a wider layout, so a screen-width rule put three boxes side by side in a card too narrow for an 11-character seal number. The trade-off is that on some wider screens the seals now sit two across under a full-width trailer box.

## Undo at the top with the Manifest check open on phones (build 45)

On phones with the Manifest check open, the Undo bar shows at the top of the screen (below the safe area) instead of near the bottom, where it could cover a results row for up to 20 seconds while **Fix** or ✕ was being used. This replaces the known issue listed in usage.md before build 45.

## Demo video recorded with a UK browser language (build 45)

The demo video was re-recorded to show the **Report** button (as it was labelled then; **Report a problem** since build 58). It was re-recorded again for build 59 (46.6 seconds, about 1.7 MB), so it shows the **Report a problem** button; the screen fingerprint (`tools/demo-video/screens.json`) was updated with it. The context's `en-GB` locale wasn't enough for the date box, which follows the browser's own language, so `record.mjs` now also starts Chromium with `--lang=en-GB` and `LANG=en_GB.UTF-8`, `LANGUAGE=en_GB`, and date boxes show day/month/year.

## Find an LPN in Saved deliveries (build 46)

A search box in Saved deliveries hides the deliveries that don't hold the LPN typed, rather than listing matching pallets separately.

- **Why any part, normalised:** staff often have only part of a label, or type it with spaces. The search uses the same `norm()` as the Manifest check (upper case, letters and digits only), so `4040 265` finds `VLT004040265`.
- **Why 3 characters:** one or two characters match almost every delivery, so below 3 the list is left as it is and the message asks for more.
- **Why the current log is mentioned:** the current log isn't in Saved deliveries until a new delivery is started, so without that sentence a pallet logged today would look missing.
- **Limit:** only what Saved deliveries holds (this week and last week) can be found; the "Not in any saved delivery from the last two weeks." wording says so.

## Sideways and upside-down manifest photos are turned and read again (builds 46 and 47)

A photo is turned only when the first reading finds nothing that looks like an LPN (no LPNs, nothing left out for the prefix, no odd readings), 90° first, then 270°, then (since build 47) 180°.

- **Why only then:** an upright photo costs nothing extra. A photo whose numbers were only left out by the prefix list has been read correctly, so it isn't turned.
- **Why sideways before upside down:** phones are more often held sideways than upside down, so the two sideways turns are tried first and an upright-but-sideways photo is found sooner.
- **Trade-off:** a photo with nothing readable (blank or blurry) now takes four page reads before it reports "No LPNs could be read" (three in build 46), so the message says "turning the photo to try again" meanwhile.
- **Why canvases are emptied straight away:** each full-size canvas and turned copy is set to 0×0 when it is replaced and when the read ends, because phones (Safari above all) give canvas memory back late, and a turned copy doubles the memory held.
- **Checked on real photos:** `run-sideways.jpg` in `tools/ocr-check` is `run.jpg` turned on its side and `rby-upside-down.jpg` (build 47) is `rby.jpg` turned 180°; the `cli` engine follows the same turn loop (90°, 270°, 180°), so the photo check covers both.

## Trailer number in export file names (build 46)

File names are `LPN-log-<date>-<trailer>` and `Manifest-check-<date>-<trailer>`, so several deliveries on one day get different names.

- **Why sanitised:** a trailer number is typed freely; anything but letters, numbers and dashes becomes a dash and it is cut to 20 characters, so the name works on every phone and computer.
- **Why the Manifest check uses the checked delivery's trailer:** the check may be of a saved delivery while another delivery is in the trailer box. `cmpTrailer` comes from **Use current log** or the saved delivery chosen; an uploaded log or a log photo has no trailer the app can trust, so its file has none.

## Follow phone colours (build 46)

**Follow phone** switches between two fixed themes, navy and orange in dark mode and light and blue in light mode (light with a darker orange since commit `c6805c7`, see [No flash on opening and an orange light theme](#no-flash-on-opening-and-an-orange-light-theme-commits-939c730-to-9a6ded1-live-since-main-2cecc8e-2-dec-2026-still-build-66)), not between colours the user picked.

- **Why fixed themes:** both are existing quick themes that pass the contrast checks, and one setting needs no second set of colour boxes.
- **Why choosing colours turns it off:** the colour boxes show the colours in use; changing one means the person wants their own colours. The colours showing are kept, so the screen doesn't jump.
- **Saved with the colours:** `follow: true` is stored in `lpntheme` and kept by backups, so a restored phone follows the mode too.

## One-tap prefix add (build 46)

When photos or PDFs give numbers with a prefix that isn't in the prefix list, **Add <prefix> to the prefix list** adds the prefix and the numbers already read.

- **Why not read again:** reading photos takes time on a phone, and the numbers were already read and only left out by the list. They are added from what was kept in memory (`cmpSkipped`), with the usual "Check them against the paper copy".
- **Why the earlier notes are kept:** the other per-photo notes (found, new, corrected) still matter after the tap, so only the "tap Add" sentence is taken out.
- **Why focus moves to the manifest box:** the button pressed disappears, so keyboard and screen reader users would otherwise lose their place.
- **Not for log photos:** the button only adds to the manifest list.

## Torch button only where the camera offers it (build 48)

The **Torch** button is shown only when the running camera track reports `torch` in `getCapabilities()`, and is switched with `applyConstraints({advanced:[{torch}]})`.

- **Why not always shown:** a button that does nothing on most iPhones would look broken in a dark trailer. Hiding it there leaves **Scan by photo** (with the camera app's own flash) as the way round it.
- **Why checked after the camera starts:** the capability belongs to the track, so it can only be read once the camera is running; the button appears a moment after Live scan opens.
- **Why off on every stop:** `stopScan()` stops the camera tracks, which turns the light off, so the button state is reset to match instead of remembering the last choice. A torch left on drains the battery.
- **Trade-off: shorter camera view.** On phones the view drops to `clamp(84px,17vh,200px)` only while the button shows, so the "Added" line and both buttons fit on 360×640 and 375×667 screens with Extra large text. Phones without a torch keep the build 41 height.
- **Not checked on a real phone by the automatic checks:** they use a stand-in camera track that reports a torch and records the calls.

## Seal check is a note, not a block (build 48)

Seal in and seal out that are the same number, or of different lengths, get a note under the boxes rather than a warning that has to be answered.

- **Why these two rules:** the seal put on should be a new one, so the same number in both boxes is usually a copy or typing slip; seals on one trailer are normally the same kind, so different lengths suggest a missing or extra character. Neither is certain, so nothing is blocked and the exports are unchanged.
- **Why spaces and case are ignored:** seal numbers are typed freely, and `sl 123456` is the same seal as `SL123456`.
- **Why a new note waits until you leave the box:** while a number is being typed it is almost always "a different length" from the other one, so showing that on each key would be noise. Typing only clears a note that no longer fits, and an unchanged note isn't rewritten, so a screen reader doesn't repeat it on every key.

## Damage notes on pallets (build 49)

A damaged pallet gets one short note (`r.dmg`): **Crushed**, **Wet**, or up to 60 characters of the person's own words through **Other…**.

- **Why only Crushed and Wet as buttons:** **Short** and **Wrap torn** were also choices while the feature was being made, and were removed at the user's request. Whether a pallet is short can't be known at the dock without the DC breakdown, so a "Short" button would invite guesses. Anything else goes in **Other…**.
- **Why from tapping the LPN:** tapping the LPN already opens that pallet for changes, so no new control is added to every row. The choices are only on the page while the pallet is open, in a row under it.
- **Why the buttons don't take focus on tap:** they cancel `pointerdown`/`mousedown`. Otherwise the LPN box loses focus first, the edit finishes on blur and the row is removed before the tap lands.
- **Why one note per pallet, as plain text up to 60 characters:** it is a short label for the printed log, not a report. Plain text keeps it safe in backups and imports (`cleanRows()` drops anything that isn't text) and keeps the Delivery Details rows short.
- **Why in Delivery Details, not a new column:** the exports are mainly printed on A4 and read on desktop; a column for the few damaged pallets would narrow the LPN column on every page. A "Damaged pallet | LPN: reason" row per pallet keeps the table as it was and is read back by `parseExported()`. App-made PDFs also carry the note as a fourth item in each `LPNLOG2:` row, so they import exactly.
- **Why it counts towards "changed since exported":** `logSig()` includes the note, so a pallet marked damaged after the export doesn't go unrecorded on the paper copy.
- **Not done:** the log copy in a Manifest check export (`logGridFrom()`) has no damage notes, and the Manifest check doesn't use them.

## Share missing list as text (build 49)

**Share missing list** in the Manifest check results sends the missing and log-only LPNs as plain text through `navigator.share()`.

- **Why text, not a file:** a short message can be read straight away in WhatsApp, Teams, email or a text, and needs no attachment; the Excel and PDF exports are still there for a record.
- **Why it copies when there is no share menu:** most desktop browsers have no `navigator.share()`, so the text is copied and the message says so. Closing the share menu (`AbortError`) is taken as the person's choice, so nothing is copied then; any other share error falls back to copying.

## No delivery start and finish times (build 49)

Recording when unloading started and finished was considered and deliberately not added. The user decided against it because the times could be used to time staff and put pressure on them. Nothing new is stored: the log still has only the delivery date, the time of the last export ("Exported at hh:mm", `exp.at`) and, for saved deliveries, when they were saved.


## Share this app with a fixed QR code file (build 50)

**Settings → Share this app** shows `media/share-qr.svg`, a QR code made once outside the app (reportlab's QR encoder, version 3, error correction M), rather than one drawn by the app.

- **Why a static file:** making a QR code in the page would need a new library from a CDN (another fingerprint, another host for the security policy) or a QR encoder written into the app. The address doesn't change, so a 180px SVG that is in the offline shell does the job with no new code to load.
- **The address is written in the app:** `shareApp()`, `#shareUrl` and the QR code all use `https://jamie9904.github.io/` rather than `location`, so a copy opened from `localhost` or a test server still shares the live site. The cost is that a move to another address means regenerating the QR code (and decode-checking it) and changing the text in `panels.js`.
- **Why share, then copy, then show:** the same fallbacks as **Share missing list**: the share menu on phones, a copied link on computers, and the address on screen when neither is allowed. Closing the share menu is the person's choice, so nothing else happens.

## Privacy section in the Guide (build 50)

The Guide's section 10 says what stays on the phone and what a report sends, in plain words, instead of a separate privacy page.

- **Why in the Guide:** staff already open it, it works offline, and the Settings report section points to it. The report box itself still doesn't say where reports go (the user's choice in build 44).
- **Why it lists the problem report's contents:** a report can hold LPNs, file names and text read from photos, so people should know before ticking **Attach the problem report**. The list was checked against `reportText()`; a change to either needs the other changed too.
- **The Cloudflare address:** the Worker's `Limits` storage keeps `ip:<address>` until its daily alarm clears it, so an address can stay stored for up to about a day (see [architecture](architecture.md#feedback-worker-toolsfeedback-worker)). Build 50's Guide said "kept for an hour", the window it counts towards the hourly limit; since build 51 it says "kept for up to a day", so the Guide matches how long it is actually stored rather than how long it counts.

## Optional name on reports (build 50)

The report box has **Your name (optional)** so Jamie knows who to ask about a report.

- **Why optional and remembered:** filling it in again from `lpnfbname` saves typing it for every report, and leaving it empty (which also forgets it) keeps reports without a name possible.
- **Why its own plain-text block in the issue:** the name is typed freely, so the Worker puts it under "From:" in a `~~~~text` block like the message, tidied and cut to 60 characters, so it can't add mentions, links or formatting to the issue. With no name there is no "From:" line.

## Report box buttons pinned to the bottom (build 50)

**Send**, **Close** and the status line are in a sticky footer (`.fbfoot`) at the bottom of the report box.

- **Why:** the box scrolls when it is taller than the screen, and big text, the new name box, a short phone or the open keyboard can make it so; **Send** and the "Sent" or "saved on this phone" message would then need scrolling inside the box to see. The footer keeps them on screen while the form above scrolls. The check at 360×640 with Extra large text guards it.

## Welcome and what's new card (build 50)

A card at the top of the page offers the demo video on the first visit, and shows the newest Changelog line after an update.

- **Why a card, not a pop-up:** it doesn't block logging, it can be ignored, and on the first visit the install pop-up is already a dialog. It is set `inert` while a dialog is open, like the page.
- **Why "first visit" means no `lpn*` keys at all, checked first thing in `core.js`:** any earlier use of the app leaves a key, and the check has to run before the app saves anything on that load. Build 50 offered it on that one load only, so a reload counted as "not now". Since build 51 that first load marks `lpnwelcome` as `"ask"` and the card stays until it is answered: a first load is often interrupted (the install pop-up opens over it, or the page is reloaded), and the card shouldn't be lost then. It is still never shown to anyone who used the app before the first visit was marked, because `FIRST_OPEN` is false for them.
- **Why one Changelog line, cut to 170 characters:** the card should fit a phone screen; **See what’s new** opens the full Changelog.
- **Why the build is stored on every load:** so the card shows once per update and never on a fresh install. Phones that update from build 49 had no stored build, so they see no card for build 50; the first what's-new card comes with the next update.
- **Why focus goes to the Guide button:** the card's buttons disappear when pressed; moving focus first to a button that stays in the header means keyboard and screen reader users aren't left on nothing.

## Version 4.0 with a short summary first (build 52)

The Changelog's newest heading became **v4.0** with six bullets that sum up the recent work, instead of adding more bullets to the long v3.30 list. The four newest v3.30 bullets moved into it; the rest of v3.30 stayed as it was.

- **Why:** the app is now shared with colleagues (Share this app, the welcome card), and a newcomer opening the Changelog should see what the app does now in a few lines, not 20 bullets of fixes.
- **Why no code change for the number:** `appVersion()` and the footer already read the version from the first `<h3>vX.Y` in `HELP.log`, so exports, reports, the problem report and the footer show v4.0 from that one edit. The build number in `sw.js` is still what tells two releases apart.
- **Trade-off:** the what's-new card shows the first bullet, which is now a summary ("Version 4.0, ready to share with colleagues: …") rather than the latest change; later releases add their bullet first again.

## Shorter, plainer Guide (build 52)

The Guide was cut from about 1,630 to about 1,180 words and then edited into plain language: short whole sentences, clear references ("Tap it" only after naming the thing) and instructions in the active voice. The ten sections and their titles stayed.

- **Why:** staff read it on a phone on the loading bay; the user asks for UK English and plain wording in the app.
- **Why keep the titles:** `guideToc()` builds the contents bar from them and its `short()` map is keyed by title, so changing a title would lose its short name.
- **What was put back after the first cut:** Undo, working offline, **Tap to share**, the handheld scanner note and clearing the manifest numbers on Start new delivery (`2710acf`), because these answer common questions.
- **Trade-off:** less detail in the app; the full reference is these docs, which are not on the site.

## Checks split into one file per area (build 52)

`tests/run.js` was one file of about 1,400 lines. It is now a short runner; shared helpers are in `tests/lib.js` and the checks in `tests/groups/01-layout.js` … `19-offline.js` (now `22-offline.js`: build 53 added `19-site-config.js`, build 55 `20-no-lpn.js` and commit `f510058` `21-old-data.js`), run in name order (see [testing](testing.md#how-the-checks-are-laid-out)).

- **Why:** a change to one area means reading and editing one file of 13 to 190 lines instead of finding the right place in a long one, and reviewers and the `lpn-write-check` skill can point at a single file.
- **Why each file self-contained:** a group takes only what it needs from `../lib` and keeps its own variables, so a group can be moved, renumbered or run on its own without breaking another.
- **Why numbered names and no list of groups:** the runner picks up every `NN-name.js` file, so adding a group can't be forgotten in a second place, and the number keeps the old order (the offline check still runs last).
- **Kept the same:** every check, its name and the output, so the counts (248 locally, 273 on GitHub) and the GitHub "Checks" notice are unchanged; `npm test` and the git guard still run `node tests/run.js`.

## Clear trailer, seals and notes keeps the rest (build 53)

A button under Delivery notes empties the trailer number, both seals and the notes, and nothing else.

- **Why these four:** they belong to one trailer, while the date, who received it and the expected pallets can stay the same for the next trailer on the same day (the code comment: "for the next trailer on the same day, keeping the date, name and expected count").
- **Why separate from Start new delivery:** that saves the delivery and clears the pallets; this button touches neither the pallets nor Saved deliveries.
- **Why Undo instead of a question:** like removing a pallet or Clear all, it acts straight away and offers **Undo** (20 seconds), so a slip costs one tap and the common case costs none.
- **Why greyed out when empty:** pressing it would do nothing, and a disabled button says so. `syncClear()` also runs from `setDel()`, so the state is right after loading a saved delivery or undoing a new delivery.
- **Why focus goes to the trailer box:** the next thing to do is type the new trailer number.

## Site settings in a script file, `config.js` (build 53)

Features can be switched off for everyone, or marked as in testing, by editing `config.js` in the repository.

- **Why a script that sets `window.LPN_CONFIG`, loaded before `core.js`:** the settings are there before any other script runs, with no extra request to wait for, so `feat()` gives the same answer everywhere from the first line. The file is in `SHELL`, so it works offline like the rest of the app.
- **Why no cache bump:** app files are fetched network-first, so the next online load gets the new file. The site owner can change a switch on GitHub without touching `sw.js`; a phone that is offline keeps the last copy until it is next online.
- **Why a mistake leaves everything on (fails open):** a broken settings file should never take features away from staff mid-shift. Only a value of exactly `false` hides a feature, and only exactly `true` adds a testing note. The check in `tests/groups/19-site-config.js` makes a mistake visible on GitHub instead (unknown names, values that aren't `true` or `false`, missing names, anything that isn't a plain `{ … }` list).
- **Why only the file's own keys are read, and `__proto__`, `constructor` and `prototype` are refused by the check:** names inherited from `Object.prototype` must not count as settings, so a file can't switch anything through them.
- **Why switching off hides rather than deletes:** data already on phones is kept. Damage notes stay on pallets and on exports; manifest numbers stay in `lpncmpman` but `manState()` ignores them, so nobody gets warnings from a hidden section; queued reports stay in `lpnfeedq` but aren't sent. Switching the feature back on brings them back.
- **Why photos off also ignores the prefix list:** the prefix presets are hidden with the photo buttons, so a list saved earlier would otherwise leave out PDF numbers with no visible reason. `getPfx()` returns an empty list instead.
- **Why the Guide and Settings text is filtered, and the Guide renumbered:** staff shouldn't read about a button they can't find. `data-f`/`data-nf` marks the lines in the help HTML, `siteHtml()` removes them before the panel is shown, and the numbers are redone so the contents bar has no gaps. `data-nf` gives a different sentence where a plain removal would read wrong (the privacy line with no Report button).
- **Why the testing note mentions Report a problem, except for reporting itself:** the point of marking a feature as in testing is to hear when it goes wrong. When reporting is the feature being tested, the note points to **Download problem report**, which doesn't depend on it; when reporting is switched off, the other notes don't mention it.
- **Why the scan and torch notes wait in the camera box:** the camera box is shared by Live scan, Scan by photo and (since build 64) Upload photo, so `scanNote()` shows only the note for the one in use, and the torch note only shows with the Torch button (which many iPhones never show).
- **Trade-off:** the settings apply to everyone using this copy of the site; there is no per-phone switch. Adding a new switch means touching `FEATURES`, `config.js`, the code that shows the feature, its help lines and `testNote()` (the steps are in `.claude/CLAUDE.md`).
- **Why the offline checks were renumbered:** `19-site-config.js` took number 19 and `19-offline.js` became `20-offline.js`, because the offline group takes the page offline and must stay last.

## Live scan from further away: sharper picture, continuous focus and zoom buttons (build 54)

Live scan asks the camera for up to 1920×1080 with continuous focus, and offers − and + zoom buttons on phones whose camera allows zoom.

- **Why a sharper picture:** before build 54 the request gave only `facingMode`, so the browser chose the size. A sharper picture gives a small or distant barcode more pixels, "so small barcodes can be read from further away" (the code comment). Everything is asked for as `ideal`, so a camera that can't give it still starts, with the nearest it has.
- **Why 1280×720 for ZXing:** the fallback reader on iPhones and Firefox decodes every pixel itself in JavaScript (the code comment calls it slower), so it asks for less: every extra pixel is work for it on each read.
- **Why one read at a time:** `detect()` on a larger picture can take longer than the 250 ms tick on a slow phone (the code comment). Skipping a tick while a read is running stops reads piling up and the phone falling further behind.
- **Why buttons, not a slider:** the first version (commit `71b49bf`) had a Zoom slider; the release changed it to big **−**/**+** buttons in the picture's corner, each at least 44×44px like the other controls used while scanning. Placed over the picture, they "add no height and cover only a corner" (the CSS comment), which matters because the camera box already has to fit the "Added" line, Torch and Stop scanning on short phones. The steps (1×, 1.5×, 2×, 3×, 4×, 5×) give a few fixed jumps per tap.
- **Why zoom rather than walking closer:** zoom uses the camera's own zoom, so the picture stays sharp and in focus (the code comment: "for reading barcodes from further away without losing focus").
- **Capped at 5×:** `zoomMax` is the smaller of the camera's maximum and 5, matching the last step; the code gives no further reason.
- **Why remembered on the phone:** someone who scans from the same distance every time shouldn't have to zoom again each time. The saved value (`lpnzoom`) is only used when it lies within the camera's range, so a different phone or camera doesn't get an impossible zoom. This is a camera setting, not a saved zoom for exports, which the user decided against.
- **Why each setting is sent again on every change (`camApply()`):** the torch and zoom are changed with `applyConstraints()`. The resolution, focus and the other setting (torch or zoom) are sent with each change, each in its own `advanced` set, so changing one doesn't drop the others and a camera that refuses one still takes the rest. The setting being changed goes first.
- **Why only where the camera offers it:** as with the Torch, a zoom button that does nothing would look broken. The buttons appear once the camera's `getCapabilities()` shows a zoom range; most iPhones don't, so they see nothing new.
- **No site switch:** zoom is part of Live scan, so switching off `liveScan` removes it; it has no `FEATURES` key of its own.
- **Not checked on a real phone by the automatic checks:** they use a stand-in camera track that reports a zoom range of 1 to 5 and records the calls. How far away a real phone can now read was not measured in the code or checks.

## Pallets with no LPN as numbered rows (build 55)

A pallet that arrives without an LPN is logged with the **No LPN** button as an ordinary row named "No LPN 1", "No LPN 2" and so on, with an optional description.

- **Why a numbered name, not an empty LPN or a flag:** every part of the app (the table, saved deliveries, backups, every export and both importers) already carries `lpn` as text. A name like "No LPN 2" goes through all of them unchanged and reads plainly on a printed sheet, and `isNoLpn()` (`/^No LPN \d+$/i`) is enough to recognise one anywhere, including in a log read back from an export. The cost is that a text matching that pattern always counts as a pallet with no LPN.
- **Why highest + 1, and renumbering on save:** numbering from the highest in the log means a removed pallet's number isn't handed to the next one while higher ones exist. Undo or an import can still bring back a number that has been used again since (the code comment on `fixNoLpn()`), so `save()` gives any repeat the next free number. The first holder keeps its number, so the earlier pallet's name doesn't change under the person.
- **Why no checks when adding:** the duplicate, format and prefix warnings are for scanned or typed LPNs; the name is made by the app and always unique, so `addNoLpn()` calls `addValue()` directly. It still refuses while a warning is waiting, as typing does.
- **Why the description opens by itself, and the scanner rule:** the person usually wants to note what identifies the pallet straight away, so the editor opens with the cursor in the Description box. Because that box takes the keyboard, a handheld scanner's next scan would land in it ("the box opens by itself after No LPN", the code comment); so when a pallet with no description gets a single LPN-shaped value there, it is logged as the next pallet instead. A description with other words, or a pallet that already had one, is left alone. (Build 56 replaced the LPN-shape test with a typing-speed test; see [Descriptions for FPP pallets](#descriptions-for-fpp-pallets-build-56).)
- **Why the LPN box is empty with "LPN if found":** typing over "No LPN 1" would mean deleting it first; an empty box with a hint invites the real LPN and leaving it empty changes nothing. The description is kept when the real LPN is entered, so the note made on the bay isn't lost.
- **Why one Undo per edit:** an edit can now change the description, the damage and the LPN at once. Before, each change saved and showed its own Undo bar, so the last bar replaced the others and only one change could be undone. "Everything changed in this edit goes back with one Undo" (the code comment).
- **Why counted on their own in the Manifest check:** a pallet with no LPN can't be matched to a manifest number (the code comment in `cmpData()`), and calling it "on the log only, to book in" would be wrong. So it is left out of the matching and counted as "No LPN (check by hand)" in the summary, the exports and the shared list, only when there are any. Live tracking and the "Added" note don't call it "NOT on manifest" for the same reason.
- **Descriptions in Delivery Details:** they follow the damage notes' pattern, "Pallet description | <LPN>: <text>" rows after the "Damaged pallet" rows, so the pallet list itself is unchanged and the importers put them back by LPN the same way. (The code gives no further reason for this layout.) App-made PDFs carry them as a fifth item in the `LPNLOG2` row.
- **Why a site switch (`noLpn`):** it is a new way of logging that a site may not want yet, so it can be switched off or marked as in testing like the other features. Switching it off only hides the button and its Guide and changelog lines; pallets already logged that way stay.
- **Why the what's-new card now goes through `siteHtml()`:** the new changelog bullet is marked `data-f="noLpn"`, and the card read the raw changelog, so with the feature off it would have announced a button nobody can see.
- **Why the scan buttons wrap at 300px:** with a third button in the row, the row ran off very narrow screens (about 200% browser zoom on a phone), so under 300px it wraps.

## Old-build data files made by the old builds' own code (after build 55, commit `f510058`)

`tests/groups/21-old-data.js` checks the current app against data saved by builds 19, 30, 46, 49, 54 and (since build 65) 64: browser storage, a backup file, an Excel export and the Email PDF's hidden data, kept in `tests/fixtures/old/build-N`. `tools/old-data/make.js` makes them by running each old build, taken from git history, and letting its own code save, export and back up the same delivery.

- **Why:** phones keep whatever the build they had saved, and printed or emailed logs are imported again weeks later. Writing the old formats by hand in a check would only test what the check's author remembers about them; the old build's own code gives exactly what it really wrote.
- **Why these builds:** each is where saved data or exports changed shape (trailer and seals, the storage and backup tidy-up, the last build before damage notes, damage notes added, the last build before No LPN pallets).
- **Why the `.xlsx` and `.pdf` are rebuilt with Python:** ExcelJS and jsPDF can't be installed everywhere the files are made (for example the Claude cloud sandbox), so `make.js` records what the old build passed to stand-ins (the cells and merged cells, and the PDF keywords), and `files.py` writes real files from that with openpyxl and reportlab, with fixed dates so a rebuild gives the same bytes. The recorded content is checked everywhere; the real files are opened with the real ExcelJS and pdf.js only on GitHub.
- **Why a fixed clock:** saved deliveries older than last week are removed, so both the old builds and the check run with the clock at 2 March 2026, the day the files were made.
- **Trade-off:** the rebuilt files don't have the old build's styling or real jsPDF layout, only its content. A new folder has to be added by hand (`ALL_BUILDS` in `make.js`, `BUILDS` before build 65) when the data shape changes. Build 64's folder (added with build 65) covers descriptions (`desc`, from build 55), refused pallets (`ref` and the PDF's sixth item, from build 62) and the site name; there are no separate build-55 or build-62 folders. Since build 65 `make.js` can make only the builds named (`node tools/old-data/make.js 64`), so adding a build doesn't remake the others.

## Descriptions for FPP pallets (build 56)

When an FPP pallet is logged, its Description box opens by itself ("What’s on it, e.g. kitchen roll"), using the same box as No LPN pallets.

- **Why FPP:** an FPP pallet is usually a full pallet of one product, so saying what is on it (the code comment: "a full pallet of kitchen roll") is useful on the sheet. The other types don't open it; any pallet that already has a description still shows the box when tapped.
- **Why not during Live scan:** "the phone's keyboard would cover the camera" (the code comment), so those pallets are tapped afterwards.
- **Why back to the LPN box after Enter or Escape:** the box opened by itself in the middle of logging, so the next action is almost always the next pallet. Leaving the box by tapping elsewhere doesn't move the cursor, as before.
- **Why the scanner rule now goes by speed:** the box opening after every FPP pallet makes it much more likely that a description is typed in it, and a PO number such as `PO12345678` has the same shape as an LPN, so the old shape rule would have logged it as a pallet. A handheld scanner types each character in well under 35 ms ("people take 100 ms or more", the code comment), so text that arrives that fast, as one word with 4 digits in a row and at least 6 characters, is treated as a scan and goes to the LPN box, where the usual checks and warnings apply. The shape test was dropped, so a scanned code that isn't LPN-shaped also goes there and gets a warning instead of being saved as the description. Text pasted into an empty box doesn't count, because the timer only starts when the box holds one character. Trade-off: a scanner that types slower than that would have its scan kept as a description (the "Description saved" Undo bar shows when that happens).
- **Why a hidden hint for screen readers:** moving the focus into the box can cut off the "Added" message, so the box describes itself with that message and how to skip ("press Enter to skip and scan the next one"). A box the person opened by tapping doesn't need it.
- **Why "Description not saved for …" on Escape:** Escape drops typed text, and with the box opening by itself people may not realise they were in it, so the message says so rather than losing it silently.
- **Why the "Added" note is moved out of the way:** on short screens (200% zoom, Extra large text) or a long log on a desktop, the newly opened row could sit under the note. The page scrolls the row clear, and only if it can't is the note hidden early; a warning note is never hidden.
- **Why a site switch (`fppDesc`):** like `noLpn`, it changes how logging feels, so a site can switch it off or mark it as in testing. Switched off, an FPP pallet only shows the box if it already has a description.

## Readable text on mid-grey backgrounds, and a count that fits (build 56)

- **Light or dark by contrast, not a fixed luminance cut-off:** `applyTheme()` used to call a background dark below luminance 0.3, which gave light text on mid greys such as `#8c8c8c`, where it is hard to read. It now picks whichever of white or black text has more contrast. On a mid-tone background neither text nor grey text may be readable at the usual mix, so `--ink` and `--mu` are moved towards black or white until they reach 7:1 and 4.5:1 against both the background and the boxes, and the boxes are first moved away from the text colour if even pure black or white text wouldn't reach 4.6:1. The quick themes already passed, so they don't change (a check holds navy and orange at their old values).
- **Entry-bar count:** fixed shortening below 400px still cut the count off with Extra large text or manifest numbers, and shortened it on phones that had room. `fitDock()` tries the wordings longest first and keeps the first one that fits, so the bar never shows a cut-off count; the full wording stays in the label for screen readers.
- **Smaller fixes:** the LPN edit box is 44px tall to match the other tap targets; long descriptions are kept to two lines under 360px so one pallet doesn't take up the screen (all of it shows when tapped and on the exports); at 320px the edit box and entry bar can shrink so the page doesn't slide sideways, and testing notes in the editor row wrap.

## Manifest photo fixes from problem report #2 (build 57)

The user's photos of 6 Nov 2026 showed three problems on GitHub's real reader: `V0013323651` among `VLT` numbers was left out, `QUB001911625` was read with a gap (`QUB00191 1625`) and lost, and `RUN001840861`, alone on its page, came out as `RUN0001840861` with print showing through from the back of the page read as `FI8111010009`.

- **Why `V`, `R` and `Q` need a label as well as the digit count:** the build 37 rule leaves out a prefix of a different length from the rest of the page, which is right for specks but dropped a real `V` number. A first try kept any number printed after an "LPN" label whatever its prefix, but that let specks through on `vlt.jpg`. `KNOWN_ONE` lists only the single letters real LPNs use (the app's first prefix list had them), and on a page with a pattern they also need an LPN's digit count and the label, so a speck read as `R014908200` without a label is still left out.
- **Why a gap is joined only straight after a label, on the same line and close together:** GitHub's reader joined specks on `vlt.jpg` into `L0441010054` when any two words could be joined. Requiring the label, a vertical overlap of most of the word height and a gap under one word height means a short code in the next column or on the next line is never joined on.
- **Why "LPN" is never a prefix:** it is the label printed before each number, so `LPN 0013323651` (the `V` not read) would otherwise become a made-up LPN.
- **Why a number read without its letters is named, not added or guessed:** the app can't know which letters were lost. Naming the digits and saying to type the LPN with its letters means it isn't lost silently.
- **Why the plain reading beats a close-up that only adds a 0 on a page with no pattern:** with nothing to compare, the close-up normally wins, but here it added a 0 to a number read cleanly from the raw text. Because a real LPN can have that 0 (`RUN0001830763`), the kept reading is named as corrected so it gets checked against the paper. A real 10-digit number read the same both times, and a close-up that differs in other ways, still follow the old rule.
- **Why show-through is judged by the label:** print from the back of the page has no "LPN:" label in front, so on a one-LPN page an unlabelled reading with a different prefix from the labelled ones is left out (and named if it has an LPN's digit count). A `V`, `R` or `Q` number with an LPN's digit count is never treated as show-through, in case its label wasn't read.
- **Tried and removed: correcting a reading across photos.** The first build-57 change mended a reading with an extra 0 by comparing it with the other photos in the batch. It was taken out because it could change a real 10-digit number when other photos happen to have 9-digit ones; the tidy-up stays per photo.
- **Why the word handling is shared (`ocrWordCands()`):** `tools/ocr-check` had its own copy of the word loop, so a fix in the app wasn't tested by the check. One function keeps them the same.
- **Why the photo check counts "named without its letters" as not a failure:** the local `cli` engine misses the `V` on `vlt-2.jpg`; the app names it in the note, so the tool reports "named in the note without its letters" instead of a missing LPN. GitHub's real reader, which decides, still has to read it in full (54 of 54).
- **Trade-off:** a real LPN with a one-letter prefix other than `V`, `R` or `Q`, or one whose label wasn't read, among longer prefixes is still left out (named if it has an LPN's digit count). A number split by a gap is only found when it is printed after an "LPN:" label.

## Top button says "Report a problem" (build 58)

The button at the top of the page said just **Report** from build 44. It now says **Report a problem**, and the Guide, Settings, privacy text and the "In testing" notes use the same words.

- **Why the longer label:** "Report" on its own didn't say what is being reported. The changelog line puts it as "so it’s clear it’s for problems with the app or ideas for it". The `aria-label` stays "Report a problem or idea", which starts with the visible words; `12-report.js` checks that it does.
- **Why two lines and no icon on small phones:** the longer label sits next to the "LPN Pallet Log" name in the title row. Under 480px the label wraps to two lines (`max-width: 5.6em`), and under 360px the icon is hidden as well, so the app name keeps its room (the CSS comment: "so the app name keeps its room"). The button stays at least 44×44px.
- **Why the switched-off privacy line changed:** with reporting off it said "There’s no Report button", naming a button by its old label. It now says "There’s no button for sending reports in this copy of the app", which doesn't depend on the label.
- **Trade-off:** on phones under 480px the button is two lines tall and takes more of the title row; under 360px it is text only. The demo video still shows the old **Report** label, because it wasn't re-recorded for this build.

## Test a handheld scanner in Settings (build 59)

The Guide used to say the handheld or Bluetooth scanner "hasn’t been tested yet, so it may not work". Build 59 adds a way for each person to test their own scanner: **Settings → Test a handheld scanner** (`scanTestSetup()` in `panels.js`), and the Guide line now points to it.

- **Why a separate box, not the LPN box:** a test scan into the LPN box would log a pallet (or open a warning) that then has to be removed. The test box is never connected to `add()` or `rows`, so "Nothing is added to the log" is true by construction, and it can be used mid-delivery.
- **What it reports, and why those things:** the three things that decide whether a scanner works with the app. Whether it sends **Enter** (the LPN box logs on Enter; many scanners send Tab or nothing out of the box, and the fix is the scanner's own setup barcodes, so the message says where to look: "often called a suffix or CR … in its manual"); whether it **arrives at scanner speed** (the Description box only treats text as a scan when it comes in under 35 ms per character plus 100 ms, so the test uses the same sum); and whether the code **looks like an LPN** (using the log's own `lpnIssues()`, so the test and the real log can't disagree).
- **Tab is caught in the box:** with text in the box, Tab is stopped from moving focus, so the result is shown and the next test scan lands in the same box.
- **1.5 seconds before judging a scan with nothing after it:** a scanner that sends no suffix gives no signal that it has finished, so the test waits for a pause. The timer restarts on every character, and 1.5 seconds after the last one is long enough that slow typing (trying the test by hand) isn't judged part-way through (as the comment on `scanTestSetup()` says); this was set in the review fixes (`f7dcdb6`).
- **Typing-speed note only for 6 or more characters:** the Description box's scanner rule only counts text of 6 or more characters as a scan, so the speed only matters for codes that long; a short code scanned at once is no longer called typing speed (`f7dcdb6`).
- **"Already logged" is left out,** because testing with an LPN label from today's delivery is the natural thing to do, and that is not a scanner problem.
- **A prefix not in the list is still called an LPN:** the prefix list (**Prefix presets**) is a Manifest check setting, and a code that only fails on its prefix has an LPN's shape and digit count. So the message says it looks like an LPN and where to add the prefix, rather than "try an LPN label", which would have suggested the scanner misread it. Other problems (digit count, shape) still say "try an LPN label to check", since the barcode was probably something else (a product barcode, for example).
- **No site switch:** it changes nothing and sends nothing, so there is nothing a site would need to switch off.
- **Not covered:** a real scanner. The checks use Playwright's typing (at once, and with 150 ms between keys); a Bluetooth scanner's keyboard behaviour on a real phone (for example the on-screen keyboard hiding) is not tested.

## Corrected-number photo note wording (build 59)

The photo note for a number the tidy-up changed said "corrected to match the others on the page". Since build 57 the same list (`.mended`) also holds the plain reading kept on a page with one LPN, where the close-up added an extra 0; there is nothing else on that page to match. The sentence now says "1 number looked misread, so it was corrected (…): check it against the paper.", which is true for both cases and still asks for the paper check. The problem log line ("corrected to match the page") was not changed.

## Saved deliveries kept by the later of date and save day (build 60)

`pruneHist()` used to keep a saved delivery only by its delivery date. **Start new delivery** on a log dated before last week saved it, `pushHist()` pruned it in the same call, and `newDelivery()` then stopped with "Cannot read properties of undefined (reading 'id')" reading `hist[0].id`: the delivery was neither in Saved deliveries nor started afresh. It was found when GitHub's checks ran on Sunday 8 November 2026, the start of a new week, when a check's delivery dated 26 October fell out of the window.

- **Fix:** an entry is kept by the later of its delivery date and the day it was saved, and `newDelivery()` uses the id `pushHist()` returns instead of `hist[0]`.
- **Why the later of the two, not the save day alone:** a delivery saved before last week but dated within it (dated ahead) still counts by its date, as before; and every delivery that was kept before is still kept, so nothing already saved disappears with the update.
- **Same for imports:** an imported old log is saved with today's save time, so it is now kept in Saved deliveries instead of being removed at once and offered for loading into the log. Build 60 left the "older than last week, so it can’t be kept" branch in the import code; build 61 removed it (see below).
- **Trade-off:** a log left open for weeks and then saved stays in Saved deliveries until the end of the following week, so Saved deliveries can hold deliveries dated well before last week. For those, **Find an LPN**'s "Not in any saved delivery from the last two weeks." means saved in the last two weeks, not dated in them. In build 60 the Guide still said Saved deliveries "keeps this week and last week"; build 61 changed it to "keeps what you saved this week and last week".
- **Check with a fixed clock:** the new check in `02-phone.js` fixes the clock to Sunday 8 November 2026, so it no longer depends on which day the checks run.

## Imports always kept; unreachable message removed (build 61)

After build 60 an imported log is saved with today's `saved` time, so `pruneHist()` never removes it straight away, and the import code's "…but that is older than last week, so it can’t be kept in Saved deliveries." message with its **Load it into the log** button could not be reached.

- **Removed rather than kept:** the import handler in `initHistory()` no longer checks whether the new entry survived `pushHist()`; it always says "Imported n pallet(s). Tap Open to use it.", with "pallet" for one. Code that can no longer run was taken out rather than left unchecked.
- **Wording follows the rule:** the Guide (section 7) and the Saved deliveries help now say deliveries are kept by when they were saved or imported (the code still uses the later of that day and the delivery date), so a delivery dated weeks ago showing in the list is expected.
- **Trade-off:** an imported delivery from long ago now uses one of the 50 places in Saved deliveries until the end of next week.

## Keep the screen on while the app is open (build 62)

A handheld or Bluetooth scanner types into the LPN box like a keyboard. When the phone's screen goes off, the scan has nowhere to go and is lost. Build 62 asks the browser to keep the screen on while the app is open and on screen (`syncAwake()` in `scan.js`, **Settings → Keep the screen on while the app is open**).

- **On by default:** the people it helps are the ones using a scanner, who wouldn't know to look for a setting until scans had already been lost. Turning it off is one tick box.
- **Trade-off, written in Settings:** the phone won't lock by itself while the app is open, so the note says to lock it before putting it in a pocket, and that it uses a little more battery. The browser lets go of the lock whenever the app is hidden, so it never keeps the screen on behind another app.
- **Asked again when needed:** it is asked again when the app comes back on screen, and on the first tap, in case asking at start was refused (as the comment on `syncAwake()` says).
- **One request at a time:** a second request made while the first was still pending could leave a lock nothing would release; the review fixes (`1b02ebe`) made a call that finds one pending wait for it and then check again what is wanted.
- **Live scan unchanged:** it still keeps the screen on while scanning, whatever the setting.
- **No site switch:** it is a per-phone choice and changes nothing anyone else sees.

## Undo for the last 10 changes (build 62)

Before build 62 the Undo bar held one change: a second change replaced it, and after 20 seconds it was gone. Build 62 keeps the last 10 (`undoStack` in `core.js`), with an **Undo** button next to Export and Ctrl+Z (Cmd+Z).

- **Only in memory:** the list isn't saved, so after a reload it can never act on a log it no longer matches. Past 10 the oldest drops off.
- **Whole-log changes can go stale:** Clear all, Start new delivery and Clear trailer put back a copy of what was there. Undoing one after a pallet has been logged or a delivery box changed would throw that work away without warning, so the app compares the log and the delivery details with how they were straight after the change and refuses if they differ. Everything older is forgotten too, because it belonged to the log as it was before. The message names what can't be undone and how many earlier changes go with it. Single-pallet changes (a removal, an edit) don't put back the whole log, so they are always run.
- **Forgotten on purpose:** opening a saved delivery or restoring a backup replaces the whole log without an undo of its own; older undos would then act on the wrong delivery, or (after a restore) write the old log over the restored data before the reload.
- **Where the button sits:** next to Export, not next to Clear all, so on phones Clear all stays at the bottom, away from Undo and Export (the first version put it by Clear all; `1b02ebe` moved it).
- **Ctrl+Z exclusions:** in a text box the browser's own undo of typing is left alone; while a panel or dialog is open the change wouldn't be seen, so nothing happens; and nothing is undone while a saved delivery is being exported, because its pallets stand in for the log for a moment.
- **Saying what happened:** the status line says "Undone: …" and how many more can be undone, so an undo from the button or keyboard (with no bar showing) is never silent. When the last undo hides the buttons that had focus, focus goes to Export rather than being lost.
- **Not covered:** Saved deliveries' own "Deleted. Undo" stays separate.

## Refused pallets stay on the log (build 62)

A pallet that comes off the trailer and is sent back with the driver used to be either left on the log (and counted as received) or removed (and then missing against the manifest and the expected count). Build 62 marks it instead (`ref: true` on the row, **Refused (sent back)** in the row editor).

- **Kept, marked, not counted:** it stays in the table and on every export, so there is a record of what was sent back, but the totals of pallets received leave it out and count it on its own ("Refused (not in total)", like FSDUs). One function, `typeCounts()`, does this for the screen, every export, the Manifest check's log copy and Saved deliveries, so the counts can't disagree.
- **Still counts as arrived:** the expected-pallets progress, the entry-bar count and the Manifest check count every pallet, refused or not, because it did come off the trailer; a refused pallet on the manifest is Matched, not Missing. The Guide says so.
- **In Delivery Details, not a new column:** the same reasoning as damage notes: the exports are mainly printed on A4, and a column for a rare mark would narrow the LPN column on every page. "Refused pallet | <LPN>: sent back with the driver" rows come before the damage rows.
- **Read back exactly:** imports read the Delivery Details rows, and the PDF's hidden data gets a sixth item (`1`) on refused rows only, so PDFs without refused pallets are unchanged.
- **How it looks:** the review fixes (`03ac99c`) replaced a line through the LPN with a bar at the side (a struck-through LPN is hard to read and check), stopped the tag breaking mid-word, and gave the button plain wording ("Refused (sent back)" / "Not refused") instead of a pressed state.
- **Switch:** `refused` in `config.js`; switching it off only removes the button, and pallets already marked keep their mark and stay out of the totals, so a switched-off feature never changes counts already recorded.
- **Data shape:** rows can now carry `ref`, and the PDF hidden data a sixth item. No build-62 set was made; the build-64 set added with build 65 has a refused pallet, so later builds are checked against logs with refused pallets.

## Reminder about a delivery not exported (build 62)

The "Exported at" note and the reminder on Start new delivery only show while someone is working on that log. Build 62 also shows a card when the app opens with a log from an earlier day that has pallets and hasn't been exported since its last change (`unexpCheck()`; its code comment: "so it isn't forgotten at the end of a shift").

- **Only an earlier day:** a delivery dated today is probably still being logged, so a card would be noise.
- **Not now is remembered by the log's contents:** it stores the log's signature, so the card stays away for that log until a pallet changes, and comes back if it does. Only one log is remembered.
- **Checked again when things change:** after an export, Use today, Start new delivery and opening a saved delivery, so it never stays up after the delivery is exported, and appears for an old delivery that has just been opened.
- **Export now opens the Export menu**, so the person picks Excel, Email PDF or Print as usual.
- **Switch:** `exportReminder`.

## Site or store name on exports (build 62)

Logs from different sites look the same once printed or emailed. **Settings → Site or store name** (up to 40 characters) is added after the title of every Excel and PDF export.

- **Title, not file name:** file names already carry the date and trailer and are cut to fit; the title is what is read on paper.
- **Shrinks to fit:** a long name would run off the page, so the Excel title font gets smaller past 34 characters (not below 13pt), and the PDF title steps down until it fits between the margins (not below 11pt).
- **Per phone:** it is a setting on each phone (and in its backups), not in `config.js`.

## Warning colour readable on any background (build 62)

Refused tags, the Refused count, the reminder card and testing notes use the warning colour. On some custom backgrounds it fell below 4.5:1, so `applyTheme()` now moves it towards the text colour until it reaches 4.5:1 against both the background and the cards, the same way as the accent text colour since build 41. A warning colour that already reaches 4.5:1 is left as it is. `22-refused-reminder-site.js` checks five backgrounds, including three mid greys.

## Workflows pinned to ubuntu-24.04 (after build 62, commit `8b1f694`)

`test.yml`, `health.yml` and `feedback-worker.yml` used `runs-on: ubuntu-latest`. On 11 November 2026 installing the test browser with `playwright install --with-deps` failed on GitHub's machines. The workflows now name `ubuntu-24.04`. The first comment said ubuntu-latest had moved to Ubuntu 26.04, where the install fails; build 63 (`ad26239`) corrected it to the real reason: "pinned to a known version; on 11 Nov 2026 the test machines briefly could not reach Ubuntu's package servers".

- **Trade-off:** the pin doesn't follow GitHub's newer images by itself. When GitHub retires 24.04 the pin should be changed; nothing else in the workflows depends on 24.04.

## Scan by photo reads the printed LPN when there is no barcode (build 63; moved to Upload photo in build 64)

Since build 64 this reading belongs to **Upload photo**, not **Scan by photo** (see the next section). The points below still hold for Upload photo, except the last three as noted.

A creased, wet or badly printed barcode left **Scan by photo** with nothing but "No barcode found". The LPN is usually printed in large text on the same label, so since build 63 `readLabelText()` in `scan.js` reads it with the photo reader the Manifest check already uses (`ocrLpns()`), instead of a second reader.

- **Always checked by a person:** text can be misread where a barcode can't, so the reading is never logged straight away. It goes through the existing check bar with **Add** and **Skip** (`tryAdd(v, true, ask)`), whatever the confirm-scans setting, and asks the person to check it matches the label. A corrected character is mentioned, so they look harder at it.
- **One pallet at a time:** a photo of one label should give one pallet. The first LPN is offered; others on the photo are only named, so they can be scanned separately if they really are other pallets. A repeat (the LPN printed large and again under the barcode) is offered once.
- **The prefix list is only a note here:** in the Manifest check the prefix list keeps a page's other numbers out. A label is one pallet's own, so an LPN with a prefix outside the list is still offered, with "Its prefix isn’t in your prefix list."; a listed prefix only decides which LPN comes first.
- **Other numbers never offered:** order and PO numbers on the label are only counted, so one can't be logged as a pallet by mistake. Digits read after "LPN:" without their letters are named, so they can be typed in with the letters rather than guessed.
- **Slow, and said so:** the photo reader can take up to a minute (more the first time, while it downloads), so the message says so up front, the reader's own progress is shown, and its errors (such as being offline) are shown instead of a "try a better photo" message that wouldn't help.
- **Two switches:** it needed both `scanByPhoto` and `manifestPhotos`. A site that has switched off reading photos gets the old "No barcode found" behaviour, and no new switch was added. (Since build 64: `photoUpload` and `manifestPhotos`.)
- **Gallery as well as camera (undone in build 64):** `capture="environment"` was removed from the file box, so a photo taken earlier (for example with the camera app's flash or zoom) can be used. The trade-off: phones may now ask whether to take a photo or choose one, instead of opening the camera straight away.
- **Live scan stops first:** starting **Scan by photo** while Live scan is running stops the camera first.

## Scan by photo and Upload photo as two buttons (build 64)

Build 63 made **Scan by photo** open the phone's picker (take or choose) and read the printed LPN when there was no barcode. Build 64 splits that into two buttons in the scan row: **Scan by photo** (`#photo`, `#file` with `capture="environment"`) and **Upload photo** (`#upload`, `#upFile` with no `capture`).

- **Scan by photo is quick again:** it opens the camera straight away, without the take-or-choose question build 63 brought in, and reads only the barcode, which is fast. With no barcode it says so and, when Upload photo and Reading photos are on, points to **Upload photo**, rather than starting a read that can take up to a minute.
- **Upload photo takes the slow path on purpose:** a photo already taken (for example with the camera app's flash or zoom) or a new one from the picker is read for its barcode, then for the printed LPN. The picker usually offers the camera too, so a damaged barcode can still be handled on the spot.
- **Its own switch:** `photoUpload` was added to `FEATURES` and `config.js` (on, not in testing), with its own testing note ("Upload photo"), so a site can hide the slower, less certain reading without losing Scan by photo. Reading the printed LPN now needs `photoUpload` and `manifestPhotos`; `scanByPhoto` no longer affects it.
- **Messages name only buttons that exist:** the tip under the buttons, the blocked-camera message and the torch message use `photoAlt()` (or, for the tip, `applySite()`), so nobody is sent to a switched-off button. The tip is hidden when Live scan is off, since it is about Live scan not working.
- **Four buttons on one row:** on phones Live scan, Scan by photo, Upload photo and No LPN stay in one row at least 48px tall (for gloves), with labels allowed to wrap onto two lines (`line-height: 1.15`, less side padding) and smaller text and gaps under 360px, rather than a second row of buttons. The row still wraps under 300px.
- **Superseded in build 65:** Scan by photo now offers **Read the printed LPN** on the same photo instead of pointing to Upload photo (see "Read the printed LPN" below).
- **Privacy wording widened:** photos from Scan by photo and Upload photo are read on the phone too, so the privacy line now says "Photos and PDFs you scan or add…" and shows when the Manifest check, Scan by photo or Upload photo is on.

## Smaller fixes in build 64

- **"Reading barcode…" set a frame late:** `decodePhoto()` empties the message line and writes "Reading barcode…" in the next animation frame, after the camera box is shown. The code comment gives the reason: so screen readers announce it (text put in at the moment the box appears may be missed).
- **Tab past the last damage choice:** on a slow browser, focus can move to another control in the pallet's row before the table is redrawn, and the old rule only brought it back to the LPN when focus was lost entirely. `finish()` now also returns focus to the LPN when it was on another control in that row. The check in `15-damaged.js` now presses Tab one key at a time and waits for focus to move after each, because on busy machines the keys could run together and the check failed now and then.

## Read the printed LPN on a Scan by photo photo (build 65)

In build 64 a Scan by photo with no barcode said to use **Upload photo**, which meant taking or choosing the photo again. Build 65 keeps the photo and shows **Read the printed LPN** in the camera box.

- **Only when asked:** the read can take up to a minute, so Scan by photo still only reads the barcode by itself; the slow read starts when the button is tapped. The result still goes through the check bar with Add and Skip.
- **Same switches:** it needs `photoUpload` and `manifestPhotos`, like reading the printed LPN from Upload photo (`canReadLabel()`), so a site that switched that off doesn't get it back through Scan by photo. No new switch was added.
- **The photo isn't lost to a waiting check:** if a check is open, the button stays and the photo is kept, with a message to answer the check first.
- **Focus:** the button hides once pressed, so focus is moved to **Stop scanning** first (not lost to the page) and then to **Skip** on the check, the safe choice for a reading that may be wrong.
- **Prefix said once:** with the usual LPN checks on, the check bar already lists a prefix outside the list, so the label's own prefix note is only added when those checks are off (in build 64 it was said twice).

## Several photos at once with Upload photo (build 65)

`#upFile` takes several photos. `readPhotos()` reads them in turn rather than all at once.

- **One question at a time:** there is one check bar (`pendingAdd`), so each photo that needs an answer waits for Add or Skip before the next is read. `hideCheck()` got a one-off `onCheckDone` callback for this, instead of polling. Each message and question starts "Photo n of m:", so it's clear which photo is being asked about.
- **Other checks come first:** a handheld scan can open a check while a photo is being read. The photo then isn't offered (it would replace that check) and is read again once that check is answered, rather than being counted as found nothing.
- **A summary that counts only the photos:** `onAdded()` counts only LPNs that came from the batch's photos (`b.expect`), so pallets scanned or typed meanwhile don't inflate "N pallets added". Notes that the next photo's messages would replace (a number without letters, a photo that couldn't be read) are kept and listed after the summary.
- **Never into the wrong delivery:** anything that replaces or empties the log (Clear all, Start new delivery once it really starts, opening a saved delivery, exporting a saved delivery, which swaps the log in for a moment) or the user stopping (Stop scanning, switching the LPN checks off, which takes away the check bar) ends the batch with `stopPhotos()`. Only the batch's own question is taken away, so a handheld scan's question still gets its answer; the buttons are freed and the summary given at once instead of waiting for a slow read; and a read that finishes later adds and asks nothing. The first reason is kept, so the summary says why it stopped.
- **Nothing else starts meanwhile:** Live scan, Scan by photo and Upload photo say "Still reading your photos…" while a batch runs, as they share the camera box and its message line.
- **One photo as before:** choosing one photo uses the old path, with no "Photo 1 of 1" or summary.
- **Trade-off:** photos are read one after another, so a batch of photos without barcodes can take about a minute each.

## Camera box buttons wrap (build 65)

With **Read the printed LPN** next to **Torch** and **Stop scanning**, the buttons didn't fit beside the message on small phones or with big text. `.scanbtns` now wraps (lined up on the right) and the message keeps at least 200px, instead of the buttons pushing it to nothing or the page sliding sideways.

## Build history video in the Changelog (build 65)

*Superseded in build 67 (commit `ac69429`, live since `main` `ae749e4`): the videos, their tools and checks were removed; see "Build 67" at the end.*

The Changelog starts with a one-minute narrated video of the app at ten builds, from 13 to 65.

- **Made from the real old builds:** `tools/history-video/capture.js` runs each milestone build from git history with the same sample delivery, so the screens are what each build really looked like, not mock-ups. It reuses the demo video's offline voice (`voice.py` now takes a folder).
- **Same loading rules as the demo:** a button first and `preload="none"`, so nothing downloads until tapped; not cached by the service worker; half volume; stops when the panel closes. It is landscape (16:9, full panel width) because it shows a wide stage with the build row, unlike the portrait demo.
- **Placed after the photo news:** its changelog bullet comes second, so the what's-new card after the update still leads with the Upload photo change (commit `b737735`).
- **Its own switch:** `historyVideo`, so a site can leave it out; its Guide line and changelog bullet go with it.
- **Checked weekly:** `health.yml` downloads the live file and checks it decodes as H.264 and AAC and is longer than 30 seconds.
- **Trade-off:** it names "build 13 to build 65" in the Guide line, changelog bullet and `aria-label`, and shows a fixed set of builds, so it doesn't update itself; re-recording means editing `capture.js`, `lines.json` and `render.js`. Its music and sound effects come from a folder outside the repository.

## Smaller changes in build 65

- **Demo video re-recorded** so the scan row shows the four buttons from build 64 (length unchanged, 46.6 seconds).
- **Problem log wording:** the `scan` entry now starts "Printed LPN read:", as it comes from either Upload photo or Read the printed LPN.
- **A barcode with a check open:** a single photo whose barcode is read while the check bar is showing now says "Answer the check above first (Add or Skip), then try the photo again." Before, the code went to `onCode()`, which ignores codes while a check is waiting, so the photo was dropped without a word.

## Share log: pallets sent between phones as QR codes (build 66)

When two people unload one trailer, each logs on their own phone, and the pallets need to end up on one phone to export. **Share log** (switch `twoPhones`; called "Two phones" while it was built) does this with QR codes: one phone shows them, the other reads them with its camera.

- **No server and no connection between the phones:** the pallets go from screen to camera, so nothing is sent over the internet and it works offline. The codes are made in the app by `qr.js` (byte mode, level M, versions 1 to 20, following the QR Code standard), not by a CDN library, so there is no new library to load, fingerprint or allow in the security policy, and `qr.js` is in the offline shell.
- **Several small codes in turn, not one big one:** the data is cut into 280-character parts, so each code stays small enough to read off a phone screen (the checks keep each under 330 bytes), and they change by themselves every 2 seconds. **Previous** and **Next** stop the change and hold one code for a slow camera. The receiving phone reads them in any order and only beeps for a part it didn't have.
- **Plain ASCII only:** characters outside plain ASCII are written as `\u` escapes before the text is cut, so a part is never bigger than its character count, an accented character is never split between two codes, and a reader can't guess the wrong character set.
- **Only when asked:** a code is acted on only after **Scan the other phone's codes**, so pointing Live scan at the other phone by accident adds nothing. A code starting `LPNM` is never logged as a pallet. The `1` in `LPNM1` is a version: a code from a later format says to update both phones instead of guessing.
- **Added once, like a backup:** the pallets go through `cleanRows()`, the same tidying as a backup, as they come from outside. A set's random id is remembered (until a reload) so the same codes can't be added twice; pallets already in the log are skipped; No LPN pallets take this log's next numbers, as their numbers only mean something within one log. At most 500 pallets.
- **One Undo for the whole merge**, which takes away only the merged pallets, so anything logged after them stays.
- **Waits for a check:** if a check bar is waiting, the codes wait too, as there is one check bar and its answer comes first.
- **Trailer pointed out, not blocked:** a different trailer number on the other phone is mentioned in the message; the pallets are still added, as only the person can tell whether it is a typo.
- **Screen readers:** the counter "Code k of n" isn't a live region while the codes change by themselves (it would talk every 2 seconds), only after Previous or Next.
- **Trade-off:** the sending phone keeps its pallets, so both phones still hold them and either could be exported; the panel's hint says the other phone's log isn't changed. Codes are made from the log when **Show** is tapped, so pallets logged afterwards need Show again. The receiving phone needs a working camera.

## Blank tally sheet (build 66)

**Blank tally sheet** (switch `tallySheet`) in the Export menu prints an empty A4 page for writing pallets down by hand, for example when a phone isn't available.

- **One page, always** (until the two-page change, below, live since `main` `38c031c`): the number of rows is worked out from the space left under the details; if a font or a tall logo still pushes it onto a second page, `buildTallyPdf()` makes it again with fewer rows. The logo is limited to 18 mm (`pdfBanner()` got a height argument) so it leaves room for rows.
- **Same print path as the log:** it uses `printBuf()`, so where printing isn't available the PDF is saved instead.
- **Not an export of the log:** it carries no pallets, works with an empty log, and doesn't change the "Exported at" note or ask about the expected count.
- **Columns match the app:** a box per pallet type, FSDU and a notes column for damage and refused pallets, the same things the app records for each pallet.

## Back button, pull-to-refresh, totals and ↓ Latest (build 66)

- **Back closes, rather than leaves:** the phone's Back button used to leave the app even with a panel open. One history entry is added while any panel, the install box or the report box is open (not one per dialog), and taken off again when the last one is closed another way, so the history doesn't fill up with steps. Its own `history.back()` is counted and ignored, which keeps it right when dialogs are opened and closed quickly.
- **No pull-to-refresh:** `overscroll-behavior-y: contain`, because pulling down at the top of the page reloaded it and stopped the camera mid-scan.
- **Totals as filters:** the type and FSDU totals were already there, so they became buttons that set the existing filters rather than adding new controls. A tap sets one filter and clears the other, and a second tap shows all (search is left as it is). Total and Refused aren't filters. The pressed state is an inner border, not an outline, so the focus ring still shows; the rows of totals got more space so taps don't land on the row below. The FSDU filter on its own now gets the "Showing x of y" line too, which build 65 only gave to search and the type filter.
- **↓ Latest:** on a long log the newest pallet scrolls out of view while checking older ones. The button shows only from 8 pallets and only when the newest is out of view, and steps aside while the Undo bar or the "Added" note shows in the same place. While it shows, focused controls scroll clear of it.
- **Export menu:** with a fourth item, the menu's last button could open under the entry bar on a phone, so opening the menu scrolls it into view.

## Smaller changes in build 66

- **Demo video re-recorded** to show Share log, the four-item Export menu, the totals spacing and ↓ Latest.
- **Check file names:** the two new check files are `225-two-phones-tally.js` and `226-small-touches.js`. The runner sorts names as text, so they run after `22-…` and before `23-offline.js`, which must stay last, without renaming it.
- **"In testing" notes:** when build 66 was first released, `testNote()` had wordings for `twoPhones` and `tallySheet` but nothing called them, so marking either as in testing showed no note. A later tweak (commit `eb6d023`) puts the Share log note at the top of its panel, where the feature is used, and the tally sheet note in the Export menu under its button, since the sheet itself is a printed PDF with nowhere in the app to show a note.
- **`qr.js` in the tooling lists:** the git guard's cache-bump list, the docs reminder, the session-start docs lag and the UK spelling hook named only the five older scripts, so a change to `qr.js` alone wasn't held back for a cache bump, didn't count towards the docs lag and wasn't checked for US spellings (the guard's uncommitted-files check before a push already counted it, as it counts any `.js` file at the top of the repository). Commit `eb6d023` added it to all four hooks.

## Blank tally sheet footer: no printed date (build 66 tweak)

The PDF footer normally ends with "Printed dd/mm/yyyy". A tally sheet is usually printed ahead of time and filled in on a later day, so that date would be misleading next to the Date box. `pdfFooter()` got a third argument, `noDate`, which only the tally sheet sets; the version and page number stay (commit `eaff3c8`).

## Small tweaks can keep the latest build's number

The tweaks above (testing notes for Share log and the tally sheet, the tally sheet footer and the `qr.js` tooling lists) went live on `main` at `aedaf29` as build 66, not build 67. They were first committed as build 67, and then, by the user's choice, `CACHE` in `sw.js` was put back to `lpn-log-v66`.

- **Why it still reaches phones:** the service worker loads the app's own files network-first and saves the fresh copy, so a phone that opens the app online gets the changed `export.js` and `panels.js` without a new cache name, the same reasoning as for `config.js` edits.
- **What is given up:** without a new `CACHE` name no new service worker installs, so there is no "A new version is available" banner and no What's new card, and exports made before and after the tweaks both say build 66. A phone that stays offline keeps its older saved copy until it is next online.
- **When it fits:** small changes to features that came in with the latest build, with no change to saved data or to how exports are read back. Anything people need to be told about, or a change to what is stored, still gets a new build number.

## Paste, mute, copy, keyboard shortcuts and quicker delivery boxes (build 66 additions)

These went live on `main` at `3afe457`, still as build 66 (see the section above). Each feature commit used `lpn-log-v67` for the git guard, and a following commit put `CACHE` back to `lpn-log-v66`, by the user's choice. Unlike the tweaks above, they are new things people use, so they have Changelog bullets under v4.0 and Guide lines; but with no new cache name there is no update banner or What's new card for them, and exports made with or without them both say build 66.

- **Pasted lists are added in one go, but nothing doubtful is.** A pasted list usually comes from an email or message, so every LPN in it gets the same type and FSDU from the entry bar. The usual warnings can't ask about each LPN one at a time in the middle of a paste, so any LPN they would ask about (`lpnIssues()`) is left out and named instead, at most 3 in plain words with "Type or scan them to add them.", so the normal check then asks about each one. The Undo bar already says how many were added, so the status line only names what wasn't. One Undo removes exactly the pasted rows (by object, not by position), so pallets added after the paste stay. A paste waits while a check is open, like a scan does, so the answer to that check isn't lost. At most 300 values are taken from one paste.
- **One LPN pasted on its own is left to the box.** It then goes through Enter and the usual check, as before. A single line with spaces is only treated as a list when every word is LPN-shaped, so "VLT 004040265" pasted alone stays one LPN.
- **Typed LPNs tidied only when the result is LPN-shaped.** Manifests and exports use capitals with no spaces, so "vlt 0040-40265" typed by hand wouldn't match. Tidying anything else (a PO number, another kind of barcode) could change what someone meant, so that is kept exactly as entered and the usual check asks about it. Camera scans don't go through this tidying.
- **Mute next to the LPN box.** The sound switch was only in Settings. The speaker by **LPN number** is the same `cfg.sound`, so the two can't disagree. It keeps one name ("Mute beeps") with its state in `aria-pressed` (an accessibility fix: a toggle button's name shouldn't change with its state). After a tap, focus goes back to the LPN box, because a handheld scanner types into whatever has focus and ends with Enter, which would press mute again; after a keyboard press focus stays, so keyboard users aren't moved. Type buttons do the same on touch screens only, so on a computer Tab order isn't disturbed.
- **Adding a pallet clears the search.** An old search would hide the pallet just added, which looks like it wasn't logged. Only the search is cleared; the type and FSDU filters say what they show in the "Showing x of y" line.
- **Copy by press and hold, with a button as well.** Press and hold is quick on a phone but can't be found by looking and doesn't work for keyboards or screen readers, so the editor row also has **Copy LPN**, and Ctrl+C works on a focused LPN. Press and hold reacts only to a finger or the left mouse button, and stops if the finger moves, so scrolling the table or right-clicking doesn't copy. Pallets with no LPN have no copy button, since their name isn't a real LPN.
- **Keyboard shortcuts that a scanner can't trigger.** Handheld scanners type like a keyboard, and LPNs contain digits (and can start with F), so with the page focused a scan could change the type or FSDU. Scanners send keys a few milliseconds apart, so any key under 50 ms after the previous one cancels a waiting shortcut, and each shortcut waits 70 ms for that. They are off while typing in a box, with a panel open, or with the Export menu or an LPN's editor row open (keys there belong to that menu). A Settings switch turns them off, for anyone who presses digits by accident, and the type change is said in the status line so it isn't silent.
- **− and + on Expected pallets.** A number box on a phone opens the keyboard over the page; the buttons change it by one with gloves. − on an empty box does nothing rather than guessing 0, and says so.
- **Seal boxes open the number keypad.** The user's seals are digits only, so the number keypad is quicker; an accessibility review asked about it and the keypad was kept for that reason. On phones whose number keypad has no letters, a seal with letters would have to be pasted.
- **Trailer numbers in capitals as typed, but not mid-word.** Changing the box while a phone keyboard is still building a word can make some keyboards repeat letters, so it waits for `compositionend`.
- **Type badge in the "Added" note.** The note is the main check that the right type was picked, so the type shows in its colour. The badge text is black, which (per the code comment) passes 4.5:1 on every type colour, light theme too.
- **Demo video re-recorded** for the mute button and the − and + buttons (the type buttons moved up 6px). Its length is unchanged (46.6 seconds).

## Help buttons, Simple view, empty log, double scans and the delivery fold (build 66 additions)

These went live on `main` at `7aee2cc`, still as build 66 (see [Small tweaks can keep the latest build's number](#small-tweaks-can-keep-the-latest-builds-number)): as with the previous additions, each feature commit was followed by one putting `CACHE` back to `lpn-log-v66`. They have a Changelog bullet under v4.0 and Guide lines, but no update banner or What's new card.

- **? opens the Guide at the part, found by its title.** Guide sections are renumbered when site settings switch parts off, so the button looks up the `h3` by its text with the number removed, not by position. Focus moves to that heading so keyboard and screen reader users land where they asked. The headings name themselves through `aria-labelledby`, so a screen reader hears "Delivery", not "Delivery Help with Delivery". The circle is small (28px) to sit on the heading line, with an invisible 44px tap area round it.
- **Simple view hides, it doesn't delete.** It is for people who only scan and export (the code comment: "Nothing is lost: switching it off brings them back as they were"). It is a per-phone Setting, not a site switch in `config.js`, because one site can have both kinds of user. Live scan and No LPN stay, since they are part of scanning; the photo buttons, Share log, the Manifest check and search go. Turning it on clears any search and filter so nothing is left hidden by a filter you can't see; the totals still filter, with the "Showing x of y" line, so a filtered view always says so.
- **Manifest numbers are ignored in Simple view.** With the Manifest check card hidden, a leftover manifest would still give "NOT on manifest" warnings and counts that couldn't be explained or cleared from the screen, so `manState()` treats it as empty, as when `manifestCheck` is switched off. The numbers stay in the box for when Simple view is turned off.
- **/ is left alone in Simple view**, since the search it would jump to is hidden. Messages that would point to a hidden button (the photo buttons, Share log) don't name it, or tell you to turn off Simple view first.
- **The empty log says what to do.** "No pallets logged yet" didn't say how to start; the new text names the steps and the button puts the cursor in the LPN box, so a handheld scan goes straight in.
- **A double scan is ignored only in a narrow case.** A handheld trigger pressed twice sends the same LPN twice within moments, and the "already logged" warning then stops the next scan until it is answered. The second one is ignored only when it is the same LPN, within 2 seconds of being added, and still the newest pallet; a genuine repeat later, or after other pallets, still gets the usual warning. The status line says it was ignored, so it isn't silent. Only the LPN box (Enter or Add) has this rule; Live scan and photos have their own flows.
- **The fold of the delivery details is remembered.** The details fold after the first pallet to give the log room, but some people want them open (or folded) all the time. A tap on the summary line stores the choice on the phone (`lpndelfold`), used after a reload and at the first pallet of the next delivery. Until it is tapped, the old behaviour stays. Like other `lpn*` keys it goes into backups.

## Pallet log switch, today's Manifest date and the Android app (still build 66, live since `main` `38c031c`)

These changes were made on the `updates` branch and kept build number 66; they went live when `main` was moved to `38c031c` (20 Nov 2026).

- **`palletLog` switches off the log, not just its buttons.** A copy of the app that is only for checking manifests shouldn't show an empty Delivery card, a scan bar and an Export menu that lead nowhere. So with it off, everything that only makes sense with a log is hidden, the Manifest check starts open, and the Manifest check's own ways of getting a log from this phone (Use current log, saved deliveries) are hidden, leaving files, photos and typing.
- **Switches that depend on the log are forced off in `SITE`, in one place.** Rather than every feature checking `palletLog` too, `SITE` turns the dependent switches off when it is worked out, so `feat("liveScan")` and the rest are simply false and their existing hiding code does the work. Switches that still make sense without a log (Manifest check, photos, Share missing list, report, Share this app, what's new, history video) keep their own setting. Since commit `bb37eff` (below) the blank tally sheet is one of them.
- **Nothing is deleted.** The log, saved deliveries and settings stay on the phone, so switching the log back on brings everything back. Simple view is ignored rather than cleared, so it can't hide the only card left.
- **The website is only the Manifest check; the Android app keeps the log** (commit `4d1212d`, live since `main` `23b4714`, 21 Nov 2026). The site owner set `palletLog: false` in the website's `config.js` and left it `true` in `tools/android/config.js`, so pallet logging happens in the APK and the website is used for checking manifests against exported or printed logs.
- **Report a problem is off on the website too** (commit `8474339`, live in the same release). The site owner set `report: false` in the website's `config.js`; the Android app already had it off. So no copy of the app sends reports: people download the problem report from **Settings → Problem report** and send it by hand. The Worker in `tools/feedback-worker/` stays deployed and the weekly health check still tests it (it answered at this release), so switching `report` back on in `config.js` works again without a redeploy.
- **The checks force the pallet log back on instead of following the website's setting.** Most check groups test the log (scanning, exports, descriptions, Share log…), and with the website's file off they would all fail or test nothing. Rather than rewriting each group, `serve()` in `tests/lib.js` changes `palletLog: false,` and `report: false,` to `true,` in the `config.js` it serves (`report` since `8474339`, because `12-report.js` and the other report checks need the button); the off states are covered by `230-pallet-log-switch.js` (which routes its own copy with the pallet log off and Report on, so it can check Report stays on) and `19-site-config.js` (every feature off), and `19-site-config.js` still checks the real file on disk. Checks that route their own copy of `config.js` (`20-no-lpn.js`'s `palletDesc` switch check) make the same two changes themselves. The cost: the checks no longer see the website exactly as it is set.
- **The Manifest date isn't remembered.** A remembered date (`lpncmpdate`) carried the last date picked into the next comparison, on another day too, and onto its export. Now the box starts as today on every load and can still be changed for one check; the old key is removed so it can't come back.
- **The Android app is the website, not a second app.** `build-www.js` copies the site's own files and makes a small number of checked text edits, and `android.js` fills the gaps (saving, sharing, printing, barcodes, screen on, opened files, Back) by standing in for the browser features the page already uses (`a.download`, `navigator.share`, `BarcodeDetector`, `navigator.wakeLock`). Every site feature therefore reaches the app with no copy to keep in step, and an edit that no longer matches the site stops the build instead of quietly making a broken APK.
- **Fully offline.** The libraries and the photo reader's files are inside the APK, checked against the same fingerprints, and the APK's security policy allows only its own files. Report a problem and Share this app need the internet or the website, so they are always off there (the build refuses a settings file that turns them on). The offline check fails if the page tries to reach any outside address.
- **Its own settings file.** The website's `config.js` changes the live site at once, but an APK only changes when reinstalled, and the two may be used by different people. A separate `tools/android/config.js` keeps the choices apart; the build stops when a website feature has no line in it, so each new feature's setting for the app is decided on purpose.
- **ML Kit for barcodes.** Google's ML Kit barcode reader runs natively on the phone with its model inside the app (no internet), so barcode reading doesn't depend on what the Android WebView offers; putting it behind `BarcodeDetector`, which `scan.js` already prefers over ZXing, means `scan.js` didn't change.
- **Saved to Documents, then the share menu.** A WebView can't download files. Keeping a copy in Documents › LPN Pallet Log means an export is never lost if the share menu is closed, and the share menu covers email, Drive and printer apps.
- **No default logo.** `build-www.js` leaves the website's `logo.png` out, so the APK starts with no logo and each phone adds its own in Settings, as on the website.
- **Exports say "Android app".** A printed log should show where it came from when a problem is reported, so the version line names the APK.
- **One signing key, kept as a draft release.** Android installs an update only over an app signed with the same key. Generating it on GitHub and keeping it as a draft release asset (only visible to people who can change the repository), locked with a secret only the owner knows, means no key has to live on anyone's computer; the run stops rather than making a second key when it can't find or open the first, and the owner is asked to keep an offline copy.
- **Pushes check, the owner decides when to build.** Since commit `5670eb0` every push only builds and checks the offline copy, so a website change that would break the app is caught at once, but an APK is built and signed only when the workflow is run by hand after the owner approves an Android update. Several changes then go into one APK, instead of a new APK (and a reinstall on every phone) after every push.
- **Downloaded from the run's Artifacts, not a store.** No Play Store listing or public release is made; the APK is for the owner's own phones and colleagues, and artifacts are kept 90 days.

## The second Android update (Build 66 (Android 26))

- **Nothing about installing in the app.** An installed APK can't be "added to the home screen", so the Guide section, the Settings button and the pop-up would only confuse; they are cut out by `build-www.js` rather than hidden by a switch, and the privacy line says the tools are inside the app, because the website's line about code servers isn't true there.
- **No Google backup.** Logs are work data; keeping them out of Google's phone backups means they stay on that phone. The cost is that a reinstall or new phone starts empty, so the app relies on **Download backup**, as on the website.
- **Its own storage instead of the browser's.** Android's WebView caps `localStorage` at about 10 MB, which a long run of saved deliveries could reach. `LpnStore` stands in for `localStorage` with the same calls, so none of the app's code changed; each key is its own file written to a temporary name and then renamed, so a failed write can't leave half a value. The old data is copied once; the browser's copy is left as it was.
- **The phone's own camera scanner, with a way back.** CameraX hands ML Kit the live picture (faster than the stills the page sends, as the code comment puts it) and adds tap-to-focus and automatic zoom. Every read still goes through the page's `onCode`, so the checks, beeps and Share log codes are the same; a warning closes the scanner because the question has to be answered in the app. The Settings switch keeps the page scanner available in case a phone's camera behaves badly.
- **LPN first among several barcodes.** Labels often carry a shipping barcode too; ranking the reads (Share log code, then LPN, then anything LPN-shaped) means the pallet isn't logged under whichever barcode ML Kit happened to return first.
- **Saved bar instead of opening the share menu every time.** Most saves only need to be kept or opened; the share menu after every save was an extra step. Open, Share and Save to… cover the same ground on request, and Exported files makes earlier files easy to find again.
- **Volume-down on by default, with a switch.** A hardware button starts and stops Live scan without reaching for the screen; it is easy to switch off for people who want their volume key back, and volume-up is never taken.
- **Spoken count off by default.** Speaking out loud isn't wanted everywhere, so it is opt-in.
- **Text size follows the phone only when the phone's setting changes.** That way a size picked in Settings isn't overwritten on every start, and Android's own text zoom is fixed at 100% so text isn't enlarged twice.
- **Predictive Back done by the app.** The page knows what is open, so the app takes Back itself (the App plugin's handler is off) and only hands Back to Android, for the system's leaving animation, during the 2 seconds after "Press Back again to close the app.".
- **What's new written by hand for each APK.** Android updates collect several changes, so the list in `whats-new.json` is replaced before each approved build; it isn't shown on a first install, where there is nothing to compare with.
- **Compile-only runs.** Native code can't be checked by `check-offline.js`, so a hand-started run with the APK unticked compiles it without making an APK that phones would be asked to install.

## Take manifest photo (commit `20083f2`, live since `main` `b650471`, still build 66; Android from APK build 4)

- **A camera button as well as the upload button.** **Upload manifest photos** opens the phone's picker, which takes an extra step when the paper is in front of you. A second hidden input with `capture="environment"` opens the back camera straight away. The upload button stays for photos already taken and for reading several at once.
- **Renamed to say what each does.** With two photo buttons side by side, "Add manifest photo" no longer said which one picks existing photos, so it became **Upload manifest photos** (the same `#cmpPhotoBtn` and `#cmpPhotoFile`, so the Android app's handling of photos opened or shared into it, which passes them to `#cmpPhotoFile`, didn't change).
- **One photo per tap, the same reader.** The camera input has no `multiple`; its `change` just calls the upload handler, so a camera photo gets the same note, prefix list, one-tap prefix add, problem log lines and report link as an uploaded one, and there is no second reading path to keep in step. The trade-off: each camera photo is its own batch, so its note says "Photo 1" and **Report a problem with these photos** only covers the latest photo.
- **Only on touch screens.** `applySite()` hides the button unless `(pointer:coarse)` matches. On a computer `capture` has no camera to open straight away, so a second button would only open the same file picker as **Upload manifest photos**. In the Android app the button is always shown (commit `222e0f3`; since `9a6ded1` the website's matching CSS rule from `939c730` is left out of the APK's styles too): the phone always has a camera, and Android's web view doesn't always say it is a touch screen, so the test could hide it there.
- **No new switch.** It is part of reading manifest photos, so it goes with `manifestPhotos` (hidden with it, its Guide and changelog parts inside `data-f="manifestPhotos"`) instead of getting its own key in `FEATURES` and both `config.js` files.
- **The Android app needed no new code to open the camera** (only the line that always shows the button, above). The `<queries>` entry for `IMAGE_CAPTURE` that `patch-android.js` already adds for **Scan by photo** also lets this input open the camera app; the change reaches phones with the next APK (build 4), whose `whats-new.json` lists it.

## Blank tally sheet with the pallet log off (commit `bb37eff`, still build 66, live since `main` `13d2a77`)

- **Not forced off with the log any more.** The sheet doesn't use the log: it is an empty paper sheet for writing pallets down at the trailer, which is just what people need when the website has no pallet log. So `tallySheet` was taken out of the list `SITE` turns off with `palletLog`, and keeps its own setting.
- **In the Manifest check's step 1, not a new menu.** With the log off there is no Export menu, and the Manifest check is the whole page. The written sheet ends up as the log for a comparison (the Guide says to type the LPNs into the log box afterwards), so the button sits with the other ways of getting a log in **1. LPN log**. It only shows with the pallet log off, so a copy with the log on doesn't have the sheet in two places.
- **One print function, two message lines.** The Export menu's handler became `printTally(m)`, so both buttons make and print the same sheet; each passes the message line next to it (`#dlmsg` or `#cmpMsg`), so the "Preparing" and error messages show where the person tapped.
- **Guide and changelog lines only for that copy.** The step-1 Guide line and the changelog bullet are `data-f="tallySheet" data-nf="palletLog"`, so a copy with the log on (the Android app) doesn't mention a button it doesn't show.

## Blank tally sheet: no app name, and a back page (still build 66, live since `main` `38c031c`)

Two commits made on `updates` (`b050e1c`, `6cd079d`), kept as build 66 like the other additions, with a Changelog bullet under v4.0 and a changed Guide paragraph.

- **No mention of the app.** The sheet is for writing pallets down by hand, away from the app, so it should read as a plain goods-in sheet (the Changelog's words). The subtitle no longer tells people to type or scan the LPNs "into the app" ("Write down each pallet as it comes off the trailer."), the footer leaves out the version (`pdfFooter()`'s new `noApp` argument, only set by the tally sheet) and the PDF's subject says "Goods-in tally sheet". The file name `LPN-tally-sheet.pdf` and the Export menu's wording didn't change; those are seen only in the app. The Guide still says to type or scan the LPNs into the app afterwards.
- **Two pages, for double-sided printing, instead of one.** A back page roughly doubles the rows on one sheet of paper (the checks expect at least 20 on the front and 25 on the back). The back carries on the numbers so the two sides read as one list, and the totals are only on the back and cover both sides, so there is one total to copy and no adding up of two.
- **"Continued on the back."** under the front's last row, so someone printing single-sided or reading the front alone knows there is more.
- **Each side is fitted on its own.** The front has the details and the back a shorter title, so they hold different numbers of rows. If either side runs over (a font or a tall logo), only that side is made again with fewer rows, keeping the other; the tries went up from 8 to 12 because two sides may need them.
- **The checks look for any mention of the app** (the words "LPN Pallet Log", "app" or "build n" in any text and in the file details) on the stand-in jsPDF, and in the real PDF read back by pdf.js on GitHub.

## The third Android update (Build 66 (Android 43))

Approved and built as GitHub run 44525475542 (37 MB, signed with the same certificate, 63 offline checks passed). Its What's new list was replaced with these changes.

- **Declaring the camera app.** Android 11 hides other apps from an app unless it says which kinds it looks for. Without the `<queries>` entry for `IMAGE_CAPTURE`, the WebView's `capture="environment"` input found no camera app and fell back to the picker, so Scan by photo did the same as Upload photo. Declaring just that one intent fixes it without asking to see every app.
- **Buzzes through Android's vibrator.** The browser's `navigator.vibrate` is faint or does nothing on many phones, and a buzz you can't feel is no use with a phone in a pocket or gloves on. Replacing `navigator.vibrate` itself means `core.js` didn't change and the patterns stay the same (one short for added, a double for a warning), just at full strength. Errors are swallowed, as a missing buzz must never stop a scan.
- **Type, FSDU and Remove last inside the camera scanner.** With only Done, changing the pallet type or ticking FSDU meant closing the camera, which is most of the time spent on a mixed trailer. The scanner's buttons don't keep their own copy of the delivery: they click the page's own controls (`#tyb`, `#fsdu`, `#undoLast`), so the usual rules apply (FSDU clears after the next pallet, Undo works in the app afterwards), and the page sends the state back after each change. Remove last says that Undo is in the app, because the scanner has no Undo of its own.
- **The last three pallets in the scanner**, so a missed or wrong read is seen without closing the camera.
- **Carry on scanning on opening.** When the app is reopened with a delivery in progress, offering the scanner straight away saves finding the Scan button. It is only offered when the scanner could be used (pallet log and Live scan on) and never on top of a panel, a scan or another question, and Cancel or a tap outside dismisses it.
- **Bigger buttons as a switch, off by default.** Gloves need bigger targets, but making everything bigger would push the log off small screens. A per-phone switch in Settings › Android app makes only the buttons used while scanning bigger, in the app and in the camera scanner; the check makes sure the page doesn't get wider.
- **A tall, narrow aiming frame.** The scanner had no frame before. LPN barcodes run upright on the label (the code comment), so the frame is tall and narrow to match. Dimming the rest of the picture shows where to aim; the frame is only a guide, and ML Kit still reads the whole picture (the frames aren't cropped). Its green and orange flashes, together with the buzz, say added or check without reading the text. Moving the message to a slim top strip and the buttons to the bottom leaves the middle of the picture clear.
- **Bars follow the theme.** The bars were always navy with light icons, whatever colours the app used. The page knows its colours, so it works out whether the background is light (relative luminance over 0.4) and tells Android to use dark icons there.
- **Messages above the docked entry bar.** The Saved bar and toasts at the bottom covered Add and Scan on a phone, the buttons most likely to be pressed next. They are lifted by the entry bar's height only while it is docked and shown.
- **Bottom sheets with a dimmed page.** A box floating near the bottom looked like part of the page; an Android-style sheet over a dimmed page is clearly a question, and tapping outside to close is what Android users expect. The camera note still can't be dismissed that way, as it must be answered before Android's prompt.
- **A light tap only on the main buttons**, and only with Vibrate on, so the feedback means "pressed" for the buttons used all day without buzzing on every control.
- **Continue without the keyboard.** The Continue shortcut is mostly used with a handheld scanner, which types into the focused box; the on-screen keyboard would only cover the page. `inputmode="none"` keeps the focus (so scans land) without the keyboard, and the box's own `inputmode` comes back on the first tap or when focus leaves.

## After the third Android update (in Android 57)

Commits `dd3023e` to `d4f92a2`, added after the Android 48 APK and built into **Android 57** (GitHub run 44557179403, from `d4f92a2`), whose What's new listed them.

- **"All in" in the camera scanner.** Inside the scanner the count was only part of a line of text. Saying "all in" at exactly the expected count, and turning **Done** solid green, shows the trailer is finished at a glance and points to the button to press next. Going over says "more than expected" instead, so an extra pallet isn't taken as finished; Done stays green then, as `allIn` is "at least the expected count". The page works it out (from `#expect` and the rows) and sends it with the rest of the scanner's state, so the scanner keeps no count of its own and Remove last puts Done back.
- **Type buttons in the main screen's colours.** The scanner used orange for the chosen type, unlike the main screen, where each type has its own colour. The page sends its own `--bb`, `--fm`, `--fp`, `--mx` values, so the two stay the same; the scanner has the same values built in for before the first message.
- **Labels that always fit.** Android's buttons have wide padding and a minimum width, which cut off **Remove last** on some phones. Less padding, two lines and text that shrinks (down to 11sp) keep every label whole without making the row taller.
- **The app's dark outlined buttons and navy bars in the scanner.** Android's grey default buttons looked out of place over the scanner's navy strip and panel. Remove last, Torch and Done now use the app's dark style; the scanner's status and navigation bars are always navy with light icons, matching its strip and panel. The extra top and bottom padding is a starting value used until Android reports the real bar sizes.
- **`inset` spelled out.** The app's WebView ignored the CSS shorthand `inset:0`, so the bottom sheet's cover wasn't the full screen and the sheet wasn't full width at the bottom. `top`, `right`, `bottom` and `left` are written out instead, in the ripple too.
- **A solid sheet.** The sheet relied on `.card` for its background, and the page showed through it. It now has its own background, text colour and accent top line from the theme, and the offline check makes sure the background has no transparency.
- **Screenshots on a virtual phone, by hand only.** The offline check runs in desktop Chromium, so it can't show how the native screens (the camera scanner, the bars, the edge-to-edge layout) look on a phone. A hand-started run now takes screenshots on GitHub's Android emulator at a normal and a small width, with and without Bigger buttons, to look over before an APK goes to the owner. It adds about 10 minutes, so it is a tick box (on by default) and never runs on pushes. It is `continue-on-error`: a slow emulator mustn't stop an APK the owner asked for. The pictures are also kept on a draft release because run artifacts can't be downloaded from cloud sessions, while release files can.

## The Android app's own build number (Android APK build 1)

Commit `a26741f`, made on `updates` and on `main` since `38c031c`. APK names used to be "Build 66 (Android 57)": the website build the copy was made from, then the GitHub run number.

- **One number for the app, shown everywhere.** The run number goes up with every hand-started run, including compile-only and screenshot runs, so it jumped (43, 48, 57) and said nothing about how many APKs people had installed. `tools/android/build.json` holds a build number of the app's own, started again at 1 and raised by 1 before each approved APK build (with `whats-new.json`). Settings, the footer, the APK's version name and its file name (`LPN-Pallet-Log-Android-APK-build-<n>.apk`) all use it.
- **Exports name the Android build, not the website's.** The website's version and build ("v4.0 (build 66, …)") describe the website, which moves on separately; on a printed sheet made on a phone, "LPN Pallet Log (Android APK build 1)" tells you which APK made it. The number is written in by `build-www.js`, so the app no longer reads `sw.js` for it.
- **The hidden version code stays the run number.** Android only installs an update over an app with a higher version code; the previous APK had 57, so starting the code again at 1 would have stopped the new APK from installing. Keeping the run number there (it always goes up) means each APK still installs over the last one and keeps its data, and What's new, which compares version codes, still shows once after each update.

## Descriptions on any pallet (`palletDesc`, still build 66, live since `main` `38c031c`)

Commits `073db40` to `17a595e`, made on `updates` and live since `main` `38c031c`. In the Android app it comes with Android APK build 2, built from run 65 (44743751786; `38c031c` raised `tools/android/build.json` to 2 and made descriptions on any pallet the only What's new line).

- **Offered on tap, not opened by itself.** Any pallet can now carry a description, but the box still only opens by itself after an FPP pallet (`fppDesc`) or a No LPN pallet, where a description is usually wanted. For BB, FMCG and Mixed pallets it appears only when the LPN is tapped, and the cursor stays in the LPN box, so logging those pallets works exactly as before.
- **Its own switch.** `palletDesc` is separate from `fppDesc` and `noLpn`, so a site can switch descriptions on other pallets off (or mark them as in testing) without losing the FPP and No LPN boxes. With it off, a pallet that already has a description still shows it, like the other switches that keep data already on the phone.
- **A shorter, general placeholder.** "Optional: contents, labels, PO" fits any pallet type and a narrow box; FPP pallets keep their more specific "What’s on it, e.g. kitchen roll" and No LPN pallets "Optional: wrap, labels, PO number".
- **Description first in the row.** The box comes before the damage choices, as it already did for FPP and No LPN pallets, so the Tab order is the same for every pallet: LPN box, Description, damage choices, Refused, Copy LPN. The keyboard check in `15-damaged.js` was changed to expect this.
- **Keeping the tapped LPN in view.** Every tapped pallet now has a taller editor row, which on a small phone with Extra large text pushed the pallet's own LPN box up under the table's column header. The page scrolls back so it stays below the header, and only then scrolls the row clear of the "Added" note and the Undo bar, by no more than that room allows: seeing the LPN being edited comes first. A non-warning "Added" note that still covers the row goes early, as it already did for the box that opens by itself.
- **Taps on the row's words don't close the edit.** With a testing note in every editor row, a tap on the note (or on "Damage:") moved focus off the LPN box and closed the edit. A `pointerdown` on anything that isn't a box, button, label or link is now ignored, so only the row's controls act.
- **No change to the data.** `desc` was already optional on any row and written to and read from the exports whatever the type, so no new data shape, export column or old-data fixture was needed.

## Android APK build 3

Commits `1c7fb46` to `6929d5e` (21 and 22 Nov 2026), Android-only (`tools/android/` and `.github/workflows/android.yml`), made on `updates` and on `main` since `13d2a77` (22 Nov 2026). They are in Android APK build 3 (built and signed from run 103, GitHub run 45040214307; file `LPN-Pallet-Log-Android-APK-build-3.apk`, 78 MB, up from 37 MB, mainly ML Kit's text recognition model; same signing certificate; 90 offline checks passed; photo test on the virtual phone 54/54); `a3e7b5e` raised `tools/android/build.json` to 3 and replaced the `whats-new.json` list with these changes. The larger file is the price of the optional phone text reader: ML Kit's text recognition model is inside the app, so it works offline.

- **Unzipped language data, and a photo test on a real Android.** Android's app build treats asset files ending in `.gz` specially, so `eng.traineddata.gz` couldn't be found inside the APK and the photo reader waited 90 seconds and gave up in every APK up to Android APK build 2. The offline check didn't catch it, because desktop Chromium serves the folder as it is. Shipping the file unzipped (a larger file, but it is inside the app anyway) and telling Tesseract.js `gzip: false` avoids the special handling altogether; the build stops if the file isn't where it should be. Because only a real Android build shows this kind of fault, hand-started runs now read the owner's manifest photos inside the app on the emulator and make no APK unless every LPN is right. The photos go only into the debug test copy, not the signed APK. A failed emulator only warns, as for the screenshots, so an emulator problem doesn't block an APK the owner asked for; a wrong read does.
- **A start menu and separate pages instead of one long page.** On a phone the log and the Manifest check are different jobs; one long page meant scrolling past one to reach the other and, on the website, the Manifest check sliding the entry bar away. Each part on its own page, with a sticky bar that names it and always offers ‹ Menu, is how Android apps are laid out, and Back going to the menu matches what Android users expect. The page's own cards are only shown or hidden by classes, so none of the website's code changed. The menu is drawn straight away by `android.js` (it runs before the app's scripts) so the long page never flashes up first.
- **Only when both parts are there.** With Simple view (which hides the Manifest check), or with the pallet log or the Manifest check switched off, a menu with one choice would just be an extra tap, so the app opens on that part as before.
- **Keyboard shortcuts only on the log's page,** where you can see what 1 to 4, F, / and Ctrl+Z change (the code comment).
- **Each page keeps its place, the menu starts at the top,** and focus and TalkBack follow the move (the page's name is read, and back on the menu focus is on the button you came from), so switching between them doesn't lose you.
- **Carry on scanning on the menu instead of a question.** With the menu there, the delivery in progress and Carry on scanning are part of the first screen, so the question on opening would only repeat it; it is still asked when there is no menu.
- **Recent deliveries on the menu,** with Saved deliveries and Exported files, so the way to earlier work is on the first screen instead of at the bottom of the log.
- **A ⋮ menu instead of a row of three buttons,** like other Android apps, with room for Exported files and About without crowding the header.
- **About with the licences.** The app carries open-source libraries, fonts and Google's ML Kit inside it; About names each with its licence, and says plainly that the data stays on the phone.
- **Its own introduction, and the welcome card off.** The website's welcome card offers a demo video recorded from the website's one-page layout, which no longer matches the app (the comment in `tools/android/config.js`). Since build 67 the card offers the Guide instead (which the app leaves out), and the comment reads "off in the Android app, which has its own introduction". Three short cards cover the menu and the camera prompt instead, and only on a fresh install, so people updating with data already in the app don't see it.
- **Handheld scans as intents, on by default, with a switch.** A Zebra or Honeywell handheld normally types its scan into whatever box has focus, so a scan could land in the search box, a description or a seal number. Taking each scan from Android as one whole code lets the app decide where it goes: into a box being filled in on purpose, into the manifest numbers on the Manifest check, otherwise logged as the next pallet (closing a pallet edit first). On other phones the broadcasts do nothing, so it is safe to have on; the switch is there for scanners that should keep typing. The edge flash, with the usual buzz and sound, says added or check without reading the screen.
- **The phone's text reader as an option, off by default.** ML Kit's text reader can be faster than the app's own, but on the owner's manifest photos on the virtual phone it got 53 of 54 LPNs (it missed `V0013323651`), where the app's own reader gets them all. It stands in for the app's reader at the worker level, so the app's close-ups, tidy-up and prefix list still apply, and the app's reader takes over if it fails. (Removed in commit `c6805c7`, see below.)
- **A copy in a chosen folder, as well as Documents.** Exports should reach a desktop to be printed; a OneDrive or Google Drive folder synced on the phone does that without sharing each file. The Documents copy stays, so Exported files and the Saved bar work the same; a file of the same name is replaced so exporting twice doesn't make "(1)" copies.
- **Progress, Cancel and a notification for photo reading.** Reading several photos takes a while; a bar with "photo n of m" shows it is working, and Cancel lets the photo being read finish and skips the rest (the reader is stopped between photos, by wrapping `ocrLpns`, rather than inside it). The notification is only for when the app is in the background, and Android 13's permission is asked only the first time photos are read, when the reason is obvious.
- **Scan sounds follow the phone's silent mode, on by default, with a switch.** Someone who has put the phone on silent, vibrate or Do Not Disturb doesn't expect it to beep or talk; the buzz still confirms each scan. The app asks Android when it opens and when it comes back into view, and Android tells it when the mode changes, so it never has to guess. The page's `sfx()` is wrapped rather than changed: while hushed it runs with `cfg.sound` set to false for that one call, so the vibration and everything else in it stay the same and the user's own sound setting isn't touched. The switch is there for people who want the beeps whatever the phone's mode.
- **Small things that save a look or a tap:** the ✓ Saved tick says the log is stored; status messages from a page you can't see show at the bottom; Next moves through the Delivery boxes; the Manifest date uses the app's date format like the delivery date; the error sheet says the log is safe and offers a problem report, at most once every 30 seconds and never for a cancelled action.

## Android APK build 4 (built 25 Nov 2026)

Commits `3ff3456` to `130b75b` (with `20083f2`, Take manifest photo, above), Android-only (`tools/android/` and `.github/workflows/android.yml`), made on `updates` and on `main` since `b650471` (25 Nov 2026), the commit that raised `tools/android/build.json` to 4. Android APK build 4 was built and signed from GitHub run 45618664200 (file `LPN-Pallet-Log-Android-APK-build-4.apk`, 41 MB; 111 offline checks, photo test 54/54, Live read rule 52 of 54); `whats-new.json` lists its changes (`03839df`, with more lines since `10a5be6` and `e6f6832`).

- **A rerun, not a change, for Maven Central's 429.** The first two attempts at the build 4 run failed only because Maven Central answered 429 Too Many Requests while Gradle downloaded the build's dependencies; nothing in the code was wrong, and a rerun ten minutes later worked. The workflow has no retry of its own for this, so the fix is to wait and rerun the failed run.

- **Live read with the phone's text reader, not the app's.** Reading the page as the phone moves needs several readings a second of the camera's live picture; ML Kit, inside the app, works on that picture directly in the camera screen (as `ScanActivity` does for barcodes). ML Kit is less accurate than the app's reader on whole photos (53 of 54 against 54 of 54), so the live read leans on rules around it rather than on single readings.
- **Only numbers after an "LPN" label on a manifest.** Manifests carry order numbers, phone numbers and other codes; the label is the surest sign of an LPN. A printed log has no labels (the LPNs stand on their own), so **Live read log** takes any word shaped like an LPN instead, with at least 6 real digits so dates and short codes are left out.
- **Read twice within 5 seconds before adding.** One picture can misread a letter; the same number read the same way in two pictures is very unlikely to be a misread. Each number is then sent to the page once, so holding the phone still doesn't repeat it.
- **Tidied by the page, with the photo rules and prefix list.** The camera screen only finds candidates; the page runs them through `photoLpns()` against the numbers already listed, so the O-for-0 fixes, the prefix list and the LPN digit check are the same as for photos, with no second set of rules to keep in step. A read with a digit more or fewer than two or more listed numbers of the same prefix (all one length) is held back to check, because that was the misread seen on the owner's photos; it is shown in orange rather than added. On a log, live reads count as labelled, so a second supplier's prefix isn't held back as "not like the others" (commit `7c997e9`).
- **Remove last, and the number can be read again.** A wrong number can be taken back at once without leaving the camera; the camera screen forgets it, so pointing at the right line reads it again.
- **52 of 54 on the test photos, so the closing message says to check.** The photo test on the virtual phone applies the same label rule and tidy-up to each test photo read once by ML Kit; it finds 52 of the 54 LPNs, and the two it gets wrong are misreads of the same length, which no length rule can catch. That is reported as a notice, not a pass/fail test, and the message when the camera closes asks to check the numbers against the paper copy.
- **About four readings a second.** Skipping frames less than 250 ms after the last one read still picks numbers up as quickly, and the phone stays cooler on long pages (the code comment).
- **No switch of its own.** Live read is part of reading manifests, so it shows only with `manifestPhotos` and `manifestCheck` on, like the photo buttons, instead of a new key in `FEATURES` and both `config.js` files.
- **Only ARM code in the signed APK.** ML Kit's text reader carries native code for each processor type; phones use ARM, and the Intel copies only served emulators, so leaving them out of the release build roughly halved the download. The test build for the virtual phone keeps an Intel copy only (below).
- **Android code shrunk with R8, with keep rules.** R8 removes code and resources nothing refers to, but Capacitor finds plugins by name and the page calls `@JavascriptInterface` methods from JavaScript, which R8 can't see, so the app's own code, Capacitor and those methods are kept whole. The first try (`2d7e50a`) saved about 3 MB, and the photo test on the virtual phone didn't finish with it, so it was undone (`b90d9bc`); the test failure turned out to be the virtual phone (Google Play services crashing, below), so once that was fixed it was put back (`369e12f`) to test it fairly. With ARM only and R8, the APK went from 78 MB to 42 MB.
- **Test what ships: a "qa" build.** The screenshots and photo test ran on a debug build, which isn't shrunk, so they couldn't show an R8 problem. `qa` is the release build (shrunk, same rules), signed with the debug key and for the emulator's x86_64 processor, so GitHub tests the same code that goes into the APK.
- **Plain Android on the virtual phone, with 3 GB.** On the `google_apis` image, Google Play services crashed soon after start-up and Android closed the app with it, stopping the photo test. The app doesn't need Play services (ML Kit is built into it), so the emulator now runs plain Android (`target: default`). Its memory was raised to 3 GB, about what a typical phone has free, as with less the page was stopped part-way through the photos.
- **A photo test that doesn't finish fails the run.** Before, no result only warned, so an APK could be made without the photo test having run. Now no `"done"` line is an error and no APK is made. The request is sent again after 90 seconds without any result (it sometimes didn't reach the page), and the crash buffer, memory messages and the page's console go into `ocr-log.txt` with the screenshots, which are kept on the draft release even when the test fails, so the cause can be read from a cloud session.
- **Photo reader started early.** Starting the app's reader takes a while on a phone, and it used to start only when the first photo was chosen. Starting it as the Manifest check opens, or as a photo button is pressed (while the camera or picker is open), hides that wait. It isn't started when the phone's text reader is chosen, and a reader started early is closed if the phone's reader is chosen afterwards, so the choice in Settings always applies to the next photo.
- **Reader restarted every four photos.** The app's reader uses more memory with each photo, and on phones with little memory Android stopped the page part-way through a long batch. Closing it after every four photos (between photos, on the page's own queue) costs a restart but keeps memory down.
- **The camera note for Live read too** (commit `d5657c0`). Live read first opened its camera screen straight away, so Android's camera prompt could come without the app's explanation; it now goes through `cameraOk()` like the other camera buttons. The same commit fixed its problem-log line, which named an undefined variable and so was never written.

## Share log sends the delivery details (commit `e6f6832`, live since `main` `b650471`, still build 66; Android from APK build 4)

When two people unload one trailer, the phone that exports should also have the trailer, seals, expected pallets and notes, and before this only the trailer number went with the pallets (to be compared, never copied). Fixes and more checks followed in `477182a`.

- **An extra part, not a new format.** The details go as `d` in the same JSON, inside the same `LPNM1` codes, and `t` and `r` are unchanged. Older copies read `t` and `r` and ignore anything else, so they still add the pallets; raising the version to `LPNM2` would have made them refuse the codes ("a different version of the app"). The code comment says to keep the label, `t` and `r` as they are.
- **Only filled boxes, with length limits.** Empty boxes aren't sent, so the codes stay as short as before for a log with no details. Notes are cut at 500 characters (`SHARE_LIM`), so long notes can't add many codes; the others match the boxes' sizes (expected 4, seals and trailer 40). The receiving side cuts to the same limits and drops an expected count that isn't 1 to 4 digits, as the data comes from outside.
- **Fill empty boxes, ask about different ones.** An empty box can only gain, so it is filled straight away (and can be undone). A box with something else in it may be right on either phone, so only the person can choose: **Use theirs** or **Keep mine**, with Use theirs undoable too. The values go in through each box's own input event, so they are tidied and saved exactly as if typed (trailer numbers in capitals, the seal hint, the delivery summary), with no second save path.
- **The trailer isn't asked twice.** A different trailer already had its own "Check the trailer" line (in every version), so it is left out of the question and kept as it is on this phone.
- **Notes cut short count as the same.** Long notes arrive cut at 500 characters; without the "one starts with the other" rule, the receiving phone's longer original would always be called different. Capitals are ignored for the same reason.
- **The question closes with its delivery.** `setDel()` (new delivery, loading a saved one) and Clear trailer, seals and notes close it (`shareDelOff()`), so Use theirs can't put one trailer's seals on another delivery.
- **Trade-off:** the details sent are a snapshot from when **Show my pallets as QR codes** was tapped, like the pallets; a closed question can only come back by showing a new set of codes, since the same set can't be added twice. The receiving phone's date and Received by name are never changed.

## The redesigned Android screens (commits `10a5be6` to `97cdabb`, on `main` since `b650471`; Android APK build 4)

A new look for the Android app only, from a design mock-up (a claude.ai canvas, "LPN Pallet Log Android redesign"). It is one file, `tools/android/redesign.js`, loaded after the app's scripts.

- **Restyle, don't rebuild.** Every element keeps its id and its own handler; the new buttons click the original ones (`#dl`, `#newDel`, `#phonesBtn`, `#noLpn`…). So the website's code, the checks and `android.js` keep working, and nothing about logging, exporting or Share log has two versions to keep in step. The trade-off is a file that depends on the app's ids and wording (for example the big results numbers are read from the results' own text, and a number not found shows 0 or "–"); `check-offline.js` checks each redesigned screen.
- **Website unchanged.** The file's comment: "The website is unchanged: this file is only in the Android app."
- **Fewer buttons on the Log pallets page.** The delivery details and the row of delivery buttons moved behind the lorry button, and Export to the top bar; Live scan became one big button, with the other ways in behind a camera button.
- **A delivery icon, not a second ⋮** (commit `709953b`): the first version had a second ⋮ for This delivery, next to the app bar's ⋮ for Guide, Changelog and Settings; it became a lorry icon, which the Guide calls "the lorry button".
- **Export as an icon on small phones** (`c3d4bbe`, `343a6a1`): with the word, the page title was cut off on narrow screens, so at 480px or less only the download arrow shows (the word stays for screen readers).
- **Simple view keeps the old log** (`477182a`): Simple view has no Home and no page bar, so the redesign's Export and lorry buttons would have had nowhere to be; its rules apply only to the Log pallets page, and in Simple view the old Export menu and buttons stay, so exporting still works.
- **Hidden buttons get no row** (`477182a`): a switched-off or hidden feature (Share log, Undo, the photo buttons, the tally sheet) is left out of the sheets instead of showing a row that does nothing.
- **Accessibility kept** (`709953b`): sheets and the delivery details make what's behind them inert, Escape and Back close them, and focus goes back to the button that opened them, as the app's panels already did. Colours on the accent use `--onac` and accent text `--act`, the app's own readable colours, rather than new fixed ones. Steps show "✓ done" in words, not only colour, and tile names start with what they show ("Take photo: the manifest, …").
- **The bottom bar only on Home.** On Log pallets the bottom of the screen is the entry panel. (Changed for Android APK build 9, commit `4574b40`: see the review fixes at the end.)
- **Closer to the mock-up** (commits `9504a45` to `943df6e`): after the first version, the pages were brought nearer the drawing:
  - **One bar per page.** On Log pallets and the Manifest check the app name bar and the page bar stacked two bars at the top; the name bar now shows only on Home, and ⋮ moves into the page bar (`placeMore()` moves the same button, so the menu itself has one version).
  - **The Saved tick under the bar** (`943df6e`): in the bar it took room from the page title, which was then cut off; it now floats just below the bar.
  - **Which log as choices.** Four buttons and a drop-down for the log were the busiest part of the Manifest check; one row of choices (Current, Saved, File, Paper) shows one source at a time, and the two paper ways go behind Paper. The original buttons stay (hidden) and are clicked, so `compare.js` is unchanged.
  - **The Manifest check's buttons in reach, Export as a sheet.** Clear, Check results and Export were at the end of a long page; they stay at the bottom of the screen. Export opens a sheet like the log's, and the sheet's **Include the full log** switch writes the same `lpnmergelog` setting as Settings, so there are not two settings to keep in step. Simple view keeps the old Export menu, since its page has no fixed bottom.
  - **Results numbers read from the text again.** The Export sheet's counts are read from the results' wording, like the big numbers, so a wording change in `compare.js` would show 0 there. Since commit `dfd6fe6` a check in `check-offline.js` covers both (four log numbers against five manifest numbers must show 2, 1 and 3 as the big numbers and "2 missing · 1 extra · 3 matched" in the Export sheet), so such a change fails the Android checks instead of reaching the phone.
  - **The Saved sheet covers the entry panel.** As a bottom sheet it now sits over the docked entry panel instead of above it; it goes by itself after 12 seconds unless it is being used, and `check-offline.js` checks that nothing covers it.
  - **The camera scanner matches the pages.** Done in the app's orange (the main button, as on the pages) and green when all are in; the other buttons with thin outlines so the types and Done stand out.
  - **Settings › Android app as a card too** (`97cdabb`): the other Settings groups became cards, but the Android app's own section is added by `android.js` and isn't one of the groups `groupPanel()` wraps, so it had no card; it now gets the same card, heading and switch rules.

## Android APK build 5 (built 25 Nov 2026)

Commits `cbd7fc2` to `b13297d`, Android-only (`tools/android/`), made on `updates` and on `main` since `b4d5508`; `b13297d` raised `tools/android/build.json` to 5 and replaced `whats-new.json`. Android APK build 5 was built and signed on 25 Nov 2026 from GitHub run 45658141921 (file `LPN-Pallet-Log-Android-APK-build-5.apk`, 41 MB; the same signing certificate as build 4, SHA-256 `b028a58a…1a36`; 112 offline checks, photo test on the virtual phone 54/54).

- **Seamless pages, in `redesign.js`.** The frame round `<main>`, the line along the top of the entry panel and the line down the side of the panels are taken off with CSS in `redesign.js`, like the rest of the redesign, so the website keeps its own look.
- **No Guide or Changelog in the app.** The Guide and Changelog are hidden (the ⋮ entries, the ? buttons and the footer link) rather than removed from the page, so the website's files and the checks that use them don't change; the footer's last "·", which only separated the Changelog link, is trimmed so the line doesn't end in a dot. The commit doesn't record why they were taken out; What's new tells people they have gone and that ⋮ has Settings, Exported files and About.
- **The logo in its own shape.** The code comment: "The logo as it is, a little bigger: the box takes the logo's own shape (no white frame round a square logo)". With no padding or background the logo shows as it is, at 64px.
- **The empty log message across the page.** The list-style log gives each cell a column's look; the one empty-log cell is made a plain block so the message reads as a sentence. A check in `check-offline.js` guards it, and the page-place check now makes a 25-pallet log first (`b6e1d9e`), because the empty log is shorter now and its page could no longer scroll.


## Android APK build 6 (built 25 Nov 2026)

Commit `b4d5508` raised `tools/android/build.json` to 6 and replaced `whats-new.json` with one line about Notes for this check; it changes no app or Android code. The build carries the website's Notes for this check (`9f144a4`) into the app (build 5 was built before it). `630e1fe` set `CACHE` in `sw.js` back to `lpn-log-v66` (it had been bumped to `v67` with the notes), so the website release stays build 66 like the other additions since build 66. Built and signed from GitHub run 45699493415 (file `LPN-Pallet-Log-Android-APK-build-6.apk`, 41 MB, the same signing certificate as builds 4 and 5, SHA-256 `b028a58a…1a36`; 112 offline checks, photo test on the virtual phone 54/54, Live read rule 51 of 54).

## Notes for this check (commit `9f144a4`, live since `main` `b4d5508`, still build 66; Android from APK build 6)

- **Why:** some comparisons need a remark that the numbers can't show, for example that one DC didn't send a manifest (the check's own example: "so they show as log only").
- **Kept until Clear.** The code comment: "kept on this phone until Clear". They are saved as typed (`lpncmpnotes`), so a reload or a closed app doesn't lose them. Start new delivery empties the manifest numbers but not the notes (it only clears `#cmpNums`), so notes from the last check stay until **Clear**. Since commit `1837c74` (live since `main` `99a15d3`) Start new delivery saves the notes with the delivery's Manifest check and empties the box (see [Saved deliveries keep their Manifest check](#saved-deliveries-keep-their-manifest-check-commits-1837c74-and-b30695c-4-dec-2026-on-main-since-99a15d3)).
- **Plain text, one line, 500 characters.** The box's own `maxlength` and the save both stop at 500, the same cut as Share log uses for delivery notes. On the exports and in the shared message the notes are made one line, so they fit one merged cell and one message line; the box keeps the line breaks.
- **In Delivery Details, below the date.** The comparison's details box already holds the date; the notes go under it with their own heading, merged across the box's two columns (the widest place on the sheet's right side) and with the row height worked out from that width, so long notes aren't cut off when printed. The PDF gets the same as a row of its Delivery Details table.
- **No switch of its own.** It is part of the Manifest check (the Changelog line is marked `data-f="manifestCheck"`), and an empty box changes nothing on any export.
- **Only on the page.** The notes are written as a table row; nothing about them was added to the PDF's hidden data.

## No manifest received (commit `3e57eba`, live since `main` `14ac5a4`, 26 Nov 2026, still build 66; Android from APK build 7)

- **Why:** when a DC doesn't send its manifest, all its pallets used to show as **On the log only** ("book these in"), mixed in with genuine extras. Notes for this check (above) let people write that down by hand; this shows it on its own. The code comment: "A DC with pallets on the log but none at all on the manifest didn't send its manifest: those pallets are "No manifest", not "log only"".
- **The DC is worked out from the LPN's letters, not chosen.** Each DC has a fixed pair of prefixes in `DCS` (Vault `VLT`/`V`, Runcorn `RUN`/`R`, Qube `QUB`/`Q`, Rugby `RBY`/`IM`; the code comment says the second one is for the DC's FPP pallets), so nothing has to be set up. A new DC or prefix needs a code change; until then an unknown prefix counts as a DC of its own, named by its letters, so it is still grouped rather than mixed in with log only.
- **"None at all on the manifest" is the rule.** One matched or missing pallet from a DC means its manifest was received, so its other extras stay log only. The trade-off: if a DC's manifest arrives but only one of its pages was read, the rest still show as log only, not No manifest.
- **One row per DC, not per pallet.** The question is whether the DC's manifest was sent, so the section shows the DC and its count with one **Count as log only** button, and its LPNs as one line of text; the pallets have no Fix or ✕ there (the log box can still be edited by hand).
- **Count as log only is not saved.** It is a choice about this comparison, kept in memory until **Clear** (or a reload). Nothing new is stored, backed up or written to the PDF's hidden data.
- **On every output.** The summary, Share missing list, Excel and PDF all show it, with "No manifest from" in Delivery Details so a printed check says which DC to chase. On the Excel the rows' grey (`E4E4E4`, PDF `[228,228,228]`) is lighter than Log only (`D0D0D0`) and Missing (`A6A6A6`); the commit doesn't say why that shade was picked.
- **The Share missing list check changed its data, not its expectation of the old wording.** Its extra pallet was a Qube pallet with no Qube pallet on the manifest, which is now No manifest; `556e385` uses a Runcorn extra so the check still tests a plain log only line.
- **Android:** the redesign reads the counts from the results' text (see above), so the fourth big number and the Export sheet's "no manifest" part read "No manifest received (n)" the same way; `check-offline.js` has a check for both.

## Pallets per DC and the unknown DC warning (Android only; commits `9c05d9b` and `4805cb6`, on `main` since `14ac5a4`, for Android APK build 7)

- **Same DC list as No manifest received.** `LPN_APK_DCS` and `LPN_APK_DCWARN` in `android-shim.js` use `compare.js`'s `DCS`, `dcOf()` and `lpnPfx()` rather than a list of their own, so a DC or prefix added there is picked up by both. Unlike No manifest received, which names an unknown prefix by its letters, the per-DC count puts every unknown prefix under one **Other**.
- **Nothing shown without a known DC.** The code comment: empty "when none of the pallets is from a known DC, so test numbers or another site's labels show nothing".
- **Refused and No LPN pallets left out** of the count, as they weren't received or have no prefix to go by. (Changed in commit `789d032`: refused pallets now count, see By DC on the exports below.)
- **Warn, don't block.** A pallet with an unknown prefix is still added (the code comment: "a misread, or a label from somewhere else. The pallet is still added (Undo takes it off)"), so a genuine pallet from a new DC isn't held up at the dock. The warning is on by default and can be switched off in Settings › Android app › Scanning (`lpnapkdcwarn`). An LPN with no letters isn't warned about (`lpnPfx()` empty), nor is a No LPN pallet.
- **Added to the existing Added note, not a new message.** `flashAdded` is wrapped to append the warning, so the pallet number and type stay visible; the note is kept for 4 seconds and the warning sound is played only if the note wasn't already a warning, so one add doesn't play it twice.
- **Android only.** These are in the Android app's own code (`tools/android/`), not on the website.

## Photo reader warm-up and Manifest check steps (Android only; commit `9c05d9b`, on `main` since `14ac5a4`, for Android APK build 7)

- **Kept open 60 seconds, not 15.** The code comment: "once ready it stays open for a minute (not the usual 15 seconds), long enough to line up the camera". The earlier warm-up handed the worker to `ocrDone()`, whose 15-second idle timer could close it before the first photo was taken.
- **In the photo queue (`ocrQ`).** The warm-up now takes its turn there, so "a photo started meanwhile simply waits for it" instead of starting a second reader alongside it.
- **Not on phones under 2 GB.** With `navigator.deviceMemory` below 2 the reader is only started when needed (code comment: "very little memory: start it only when needed"), so an idle reader doesn't hold memory for a minute on those phones.
- **No 700 ms timer for the steps.** The code comment: "No timer, so nothing runs in the background while the page sits open." A value set by code fires no `input` event, which the timer was there to catch; wrapping each box's `value` setter catches those instead, and `requestAnimationFrame` runs `syncSteps()` at most once per frame.

## Expected per DC, results per DC, clearing out old exports and a 64-bit-only APK (Android only; commit `9b1339b`, on `main` since `14ac5a4`, for Android APK build 7)

- **Expected per DC is optional and fills the total.** The boxes are labelled "(optional)", and typing in them sets **Expected pallets** to their sum only when that box was empty or still held the previous sum, so a total typed by hand (for example when only some DCs' numbers are known) isn't overwritten.
- **Kept with the delivery, not as a setting.** `dcExp` sits beside the delivery details by wrapping `getDel`, `setDel` and `cleanDel`, so it goes wherever the details go (log, saved deliveries, backups, Start new delivery and Undo) without changing the website's code. Because `core.js` and `panels.js` load the log and saved deliveries before `android.js` can wrap them, the shim reads `dcExp` back from storage once after wrapping. The website's `cleanDel()` doesn't know the field, so a log or backup opened on the website drops it.
- **Not on the exports** (as first made). The per-DC expected numbers and the By DC results were on screen only; the Excel, PDF and shared texts were unchanged. Commit `c72e505` reversed this, see below.
- **A DC that is expected but not started still shows** ("Rugby 0 of 4"), so a DC whose pallets haven't come off yet is visible on Home and in the camera scanner; a ✓ marks each DC that is complete.
- **By DC only with more than one DC.** With one DC the list would repeat the big numbers. Problems are listed first so the DC to chase is at the top; Other goes last.
- **Old exports: offer, never delete by itself.** The code comment: "nothing is deleted without the Delete button and its question in Exported files". The automatic part only offers to show the files, at most once a month (`lpnapkoldask`) and only with 5 or more old files, 15 seconds after opening so it doesn't land on the start-up screens. 60 days is the cut-off (`OLD_DAYS`); the commit doesn't say why 60.
- **The newest backup is always kept,** so clearing out can't leave the phone without any backup file.
- **64-bit only (the owner's choice, 26 Nov 2026).** ML Kit's text reader is in the APK once per processor type, so dropping 32-bit ARM (`armeabi-v7a`) took the unsigned APK from 42 MB to 33 MB. The trade-off: a phone running 32-bit Android can't install build 7 or later. The virtual phone's `qa` build stays `x86_64`, so GitHub's photo test is unaffected.

## By DC on the exports and the short-DC reminder (commits `c72e505`, `789d032` and `8ce46b7`, live since `main` `14ac5a4`, 26 Nov 2026, still build 66; Android from APK build 7)

- **On the exports, not just the Android screens.** The pallet log's Excel, `.xls`, PDF and print copy get a "By DC" row in Delivery Details, and the Manifest check's Excel, PDF and shared missing list get the results per DC. A printed or emailed copy then says which DC was short or sent no manifest without anyone working it out from the LPNs.
- **One set of code for the website and the APK.** `dcLogText()`, `cmpByDc()` and `dcResText()` live in `compare.js` and the Android shim and redesign now call them, so the phone's screens and the exports can't drift apart. The Android app's earlier copies were removed.
- **Only with two or more DC groups on the website** (`min: 2`). With one DC the row would only repeat the total. In the Android app, once Expected per DC is set, the row shows even for one DC, because "of n" then says something the total doesn't.
- **Refused pallets count, No LPN pallets don't.** The code comment: refused pallets "count towards the expected pallets" (the "n of x expected" line counts them too); a No LPN pallet has no prefix to go by. This also changed the Android Home and scanner line, which had left refused pallets out.
- **"(all in)" on exports, ✓ on the phone.** The code comment: exports' "PDF font has no tick". The ✓ is now given only at exactly the expected number; above it the DC reads "(n over)", so too many pallets from one DC isn't shown as complete.
- **Problems first, Other last** in the Manifest check's list, as on the Android screen, so the DC to chase is at the top. On the pallet log the most pallets come first.
- **Import ignores it.** `parseExported()` only reads the labels it knows, so the new row needs no import change and can't be taken for a pallet. The numbers are worked out again from the pallets whenever they are needed.
- **The website's results screen is unchanged.** The per-DC results are added to its outputs only; the on-screen By DC list is the Android redesign's.
- **Short-DC reminder: ask, don't block (Android only).** With Expected per DC set, Done in the camera scanner and Start new delivery ask when a DC is under its number. The scanner question has no Cancel (Carry on scanning or Finish for now; the commit doesn't say why); the Start new delivery question has Cancel. It is asked once for the same pallet count and shortages (`shortOk`), so after answering Start new delivery the app's own steps (the "Export it first" warning, then saving) aren't interrupted again. It is caught with a capturing click listener on `#newDel` and `#nextNew` rather than by changing `newDelivery()`, so the website's code is untouched.
- **The offline check accepts either export message** (`8ce46b7`): after the reminder, the app's own Start new delivery says "Export it first" or "Saved to history" depending on whether the test log counts as exported, so the check takes either.

## Search by the last digits; Android: FPP from the prefix, tap the Added note, jump to a single match (commit `654e5e6`, live since `main` `14ac5a4`, 26 Nov 2026, still build 66; Android from APK build 7)

- **Digits only means the end of the LPN.** The code comment: "the end of the LPN first, as people read the last digits off a label". A search like "1210" could otherwise also show LPNs with 1210 in the middle. Searches with letters, and searches of 1 or 2 digits, keep matching any part, so nothing that worked before stops working.
- **Fall back to anywhere when nothing ends with them.** If no LPN ends with the digits, the search behaves as before (contains), so a search for digits in the middle still finds something instead of an empty list. The choice is made once for the whole log, so the list never mixes "ends with" and "contains" matches.
- **The placeholder says so.** "Search LPNs or last digits" tells people the shortcut exists; the screen reader name spells it out ("Search LPNs, or the last digits of one").
- **FPP from the prefix, Android only, on by default with a switch.** The code comment: "V, R, Q and IM are the DCs' FPP prefixes, so those pallets are FPP whatever type is chosen". Only the exact short prefixes count, so `VLT`, `RUN`, `QUB` and `RBY` pallets keep the chosen type. It is a per-phone Settings switch (not a `config.js` feature), so someone whose site uses those prefixes differently can turn it off.
- **The chosen type is left alone.** Only that pallet becomes FPP; the type buttons aren't changed, so the next `VLT` pallet still gets BB (or whatever was picked) and nobody has to pick it again. The Added note says "FPP from the prefix" so the change isn't silent.
- **Only on the way in.** The wrapper is around `addValue()`, so it applies to typed and scanned pallets and Add anyway, and existing pallets are never changed. As first made, pasted lists and Share log didn't go through it (they don't use `addValue()`); pasted lists were brought in line in commit `3b03e47` (below).
- **Pasted and shared-in lists follow the rule too, Share log doesn't (commit `3b03e47`, on `main` since `14ac5a4`, for Android APK build 7).** A pasted list, or LPNs shared into the app as pallets, would otherwise give FPP-prefix pallets the chosen type, so `addPasted()` is wrapped and changes them to FPP afterwards. The status line says how many were set to FPP, as the paste shows no Added note per pallet, and the change is made to the same row objects so one Undo still takes the whole paste away. Pallets from Share log (another phone) keep that phone's types on purpose: they were already logged and checked there, and someone may have changed a type by hand.
- **Tap the Added note to fix the type.** The note is where a wrong type is seen first, so tapping it offers the other types for that pallet, with Undo. It stays 4 seconds instead of 2.2 "so there's time to" (the code comment).
- **Jump to a single match (Android redesign).** On a long log the one matching row could be off screen, so when a search of 3 or more characters leaves exactly one pallet, the page scrolls to it and lights it up briefly. It doesn't jump again while further typing leaves the same row; Enter does it on purpose. The smooth scroll is skipped with reduced motion.

## Email PDF's Send to, the large DC line and the old-delivery reminder (Android only; commit `3dcc72f`, on `main` since `14ac5a4`, for Android APK build 7)

- **Ask for the address in the app, then hand over to the email app.** Android's share menu doesn't fill in **To**. The app asks first (the code comment: "ask who it's for (the last addresses are offered), then open the email app with To filled in") and sends the file with `ACTION_SEND` and `EXTRA_EMAIL`. An empty box is allowed, so the email app can still be used to pick a contact.
- **Only email apps, with a way out.** The intent carries a `mailto:` selector so only email apps take it, not every share target. If no app answers that, Android's chooser opens instead of an error, and **Other apps** keeps the old share menu for WhatsApp, Drive or a printer app.
- **Three addresses, on the phone only.** The last three good addresses are kept in `lpnapkmailto` and offered as buttons; nothing is sent anywhere else. Repeats (in any case) aren't kept twice, and a stored value that isn't address-shaped is ignored when read back.
- **A loose address check.** The pattern only catches clear typos (spaces, commas, a missing @ or dot). It doesn't try to be exact; an unusual but real address isn't refused, and an empty box is always allowed.
- **Closing the sheet any way is Cancel.** Email PDF waits for the answer, so a sheet closed by Back or replaced by another question would leave `emailMode` on and the export waiting. A `MutationObserver` treats the sheet leaving the page as Cancel (the code comment: "so Email PDF doesn't wait for ever").
- **The file must be the app's own cached copy.** `emailFile` refuses any file outside the app's cache folder (where the share code puts the PDF), so it only sends the copy made for this email.
- **The DC in large letters in the camera scanner.** The scanner's status line is small and changes with every read; the code comment says the large line is "readable at arm's length", so whoever is scanning can see which DC a pallet is from (and how far that DC has got against Expected per DC) without coming closer. Orange "UNKNOWN DC" goes with the existing orange flash and warning, so a misread or a wrong label stands out. A scan that adds nothing doesn't change it.
- **A delivery from an earlier day is probably left open.** The code comment: "A delivery dated before today was probably left open: carry on with it, or save it and start a new one". It gives the trailer and the count so the person knows which delivery it is, and is asked even with Live scan off. Save it and start new offers **Export it first** when the log wasn't exported, rather than relying on Start new delivery's own message (the code comment: "Start new delivery would otherwise only say so"). Nothing is saved, exported or cleared without a tap.
- **On the start menu too, but only this question (commit `33a20a9`).** In `3dcc72f` it used the same opening check as "Delivery in progress", which only runs when there is no start menu, so in the app's usual layout it wasn't shown on opening. `33a20a9` asks the earlier-day question on the start menu as well, but not the plain "Delivery in progress" one; the code comment: "with the start menu, only the earlier-day question, as the menu already shows the delivery in progress". A delivery from today on the menu still asks nothing.

## Android APK build 7 (built and handed out, 26 Nov 2026)

Commit `14ac5a4` raised `tools/android/build.json` to 7 and replaced `whats-new.json` with eight lines covering the changes since build 6 (the website's No manifest received, By DC and search by the last digits, and the Android-only changes from `9c05d9b` to `3dcc72f`). It changes no app or Android code. The same commit is the website release: `main` is at `14ac5a4`, live, with `CACHE` still `lpn-log-v66`, so No manifest received, By DC on the exports and the Manifest check, and search by the last digits went live as build 66. It is the first APK with 64-bit ARM code only.

- **The first run failed to compile.** GitHub run 45810672255 stopped at the Java build: `3dcc72f` chained `new Intent(i).setSelector(...)` in `LpnNativePlugin.emailFile`, but `setSelector` returns `void`. Commit `453d44d` sets the selector on the copied Intent in its own statement. The offline checks don't compile the Java, so this only showed in the APK build.
- **One more change before building.** Commit `33a20a9` (see above) asks about a delivery from an earlier day on the start menu too.
- **Built, checked and handed out.** Run 45812788640 built and signed `LPN-Pallet-Log-Android-APK-build-7.apk` (32 MB, certificate SHA-256 `b028a58a734ad86af8da8621b65672d07674e6cfe4838d37def371325e091a36`): 132 offline checks passed, the photo test read 54 of 54, and the screenshots were looked over with no cut-off text or overlaps. It was handed to the owner on 26 Nov 2026. `453d44d` and `33a20a9` reached `main` with `83cce8e`; neither changes the website.

## DC tags, a DC filter and the automatic torch (Android only; commit `075f602`, on `main` since `83cce8e`; Android from APK build 8)

- **The website reads the filter but doesn't show it.** The filtering is in `core.js`'s `render()`, so the DC filter uses the same "Showing n of N" line and empty-result message as the type and FSDU filters, but `#fltDc` is only created by `android-shim.js`. The website has no such control, so `render()` sees no filter and behaves as before; `dcGroup()` sits in `compare.js` beside `dcOf()` and `DCS`. Commit `3ebbac7` put `CACHE` back to `lpn-log-v66`, so this website update keeps build 66.
- **Only with two or more DCs.** With one DC a tag on every row and a filter with one choice would add nothing, so both appear only when the log has pallets from at least two groups (Other counts as one). LPNs without letters have no group, so they get no tag and don't count towards the two.
- **The filter resets itself.** When the chosen DC's pallets are gone (removed, or a new delivery) the filter goes back to All DCs, so a log doesn't look empty because of a filter on a DC that has no pallets any more.
- **Tags are hidden from screen readers.** The tag repeats what the LPN's letters already say, so it is `aria-hidden`.
- **Torch on, never off, by brightness.** The code comment: "It isn't turned off by brightness, as the torch itself makes the picture bright." It needs 1.5 seconds below 45 of 255 (sampled twice a second, every 16th pixel) so a passing shadow doesn't switch it on, and the message says how to turn it off.
- **The user's choice wins.** The code comment: "once the torch button has been used, it's left to the user", until the scanner is closed. The Settings switch is on by default and the page only sends it as on when the Torch feature is switched on in the app's settings.
- **Totals and Simple view clear it too** (commit `fc46a18`). Tapping a total already cleared the other one of the type and FSDU filters, and Simple view hides the filter row; leaving a DC chosen in either case would hide pallets behind a filter that isn't the one just tapped or can't be seen. The commit's comment: "Tapping a total above the table, and Simple view (which hides the filters), clear the DC filter as they do the others." It is done in `android-shim.js`, like the rest of the DC filter, so the website's code is unchanged.

## Checks on an edited LPN (commit `6dfbcf0`, live since `main` `83cce8e`, 26 Nov 2026, still build 66; Android from APK build 8)

- **The same checks as adding, as a note, not a question.** An LPN typed in when editing went in without the format, prefix-list and digit checks a new pallet gets, so a slip while correcting one (for example a single letter) wasn't flagged. The code comment: "The same checks as adding a pallet (format, prefix list, digits), as a note: the change stays, with Undo." Editing doesn't stop for Skip or Add anyway: the change is saved at once and Undo is already offered, which is how the duplicate note already worked.
- **Only the first issue, and only with the checks on.** The note gives only the first issue `lpnIssues()` finds (`odd[0]`). It follows **Warn me about duplicate or unusual LPNs before adding them** (`cfg.check`) like the add checks, and No LPN pallets are left out, as their names aren't LPNs. The duplicate note is unchanged and still shows with the setting off.
- **`dd53342` put `CACHE` back to `lpn-log-v66`**, so this website update keeps build 66 (the changelog line was still added).

## Live read looks like the camera scanner; Android polish (Android only; commits `6dfbcf0` and `0d0de4f`, on `main` since `83cce8e`; Android from APK build 8)

- **Live read matches the camera scanner.** The two camera screens sit side by side in the app, so Live read's panel is now the same rounded sheet with outlined buttons and an orange **Done** (`TextScanActivity.java`'s comment: "As in the camera scanner: rounded, a light outline on the dark panel (Done is the orange main button)").
- **One orange button per screen.** After a design ("unslop") review, orange fill is kept for each screen's main action (Carry on scanning, Live scan, Check results, Excel in its sheet), so it stands out; the Take photo tile, the Manifest check's Export and the log's download button became dark with an orange icon or outline, and chosen tabs show an orange underline instead of a fill.
- **Sentence case and regular weight.** From the same review, Settings headings are in sentence case instead of capitals with letter spacing, with sub-labels regular and muted. Secondary text (the home card's DC line, No manifest rows) is regular; titles and the big numbers stay bold because Atkinson Hyperlegible is only shipped in 400 and 700, so there is no in-between weight to use.
- **Line icons on screen, characters in exports.** On screen the ✓ ✗ ⚠ ⊘ characters are swapped for the app's own line icons by `glyphIcons()`, while the exported files keep the characters. The icons are `aria-hidden`, so screen readers no longer hear the character where it was swapped; the words after it stay.
- **The progress bar is scaled, not resized.** Animating `transform: scaleX()` instead of `width` avoids re-laying out the page on each step (the code comment: "scale, not width: smoother on slower phones").
- **Follow phone in the bug hunt.** Step 7 of `qa.sh` used to check only the app's own colours in dark and light; it now also switches Follow phone on and checks light, dark and light again, then switches it off. In run 45843315074 Follow phone followed the phone (the system bars too), and with it off the app kept its own colours.

## The Manifest check Excel's Result column fits its longest result (commit `a45095a`, live since `main` `83cce8e`, 26 Nov 2026, still build 66 after `9a6d6d6`; Android from APK build 8)

- **Widen the column, not the rows.** The owner reported that "⚠ LOG ONLY" and "⊘ NO MANIFEST" in the Result column (column E) only read once the column was stretched: at the fixed width of 19, the bold 14 pt label wrapped and its second line was hidden in a one-line row. Making the column fit keeps each result on one line and the rows the same height, as before.
- **Worked out from the labels on that sheet, with 19 as the floor.** `resW` is worked out only from the result labels that appear on the sheet (about 13.5 px a capital plus 24 px for the indent, 7 px a width unit, as the code comment says), so a sheet with No manifest results gets 29, one with Log only 23, and one with only Matched and Missing 21. So the column only grows as much as that sheet needs. The numbers are an estimate of the font's width, not a measurement; the check only compares the widths it sets (29 and 23).
- **Build 66 kept.** `9a6d6d6` put `CACHE` back to `lpn-log-v66`, so this website update keeps build 66 (the changelog line was still added).

## Android APK build 8 and the website release (built and handed out, 26 Nov 2026)

Commit `83cce8e` raised `tools/android/build.json` to 8 and replaced `whats-new.json` with five lines covering the changes since build 7: the DC tags and DC filter (`075f602`, `fc46a18`), the torch on by itself in the dark (`075f602`), the checks on an edited LPN (`6dfbcf0`), the Manifest check Excel's Result column (`a45095a`) and the calmer look with Live read's buttons (`6dfbcf0`, `0d0de4f`). It changes no app or Android code. The same commit is the website release: `main` is at `83cce8e`, live, with `CACHE` still `lpn-log-v66` (put back in `9a6d6d6`), so the checks on an edited LPN and the Result column width went live as build 66. The live-site check passed 644 and the live photo reading read 54 of 54. `453d44d` and `33a20a9`, used for build 7, reached `main` in the same release.

- **Built, checked and handed out.** Run 45854600687 built and signed `LPN-Pallet-Log-Android-APK-build-8.apk` (32 MB, certificate SHA-256 `b028a58a734ad86af8da8621b65672d07674e6cfe4838d37def371325e091a36`, the same as earlier builds): 136 offline checks passed, the photo test read 54 of 54, and the screenshots were looked over with no cut-off text or overlaps. It was handed to the owner on 26 Nov 2026.

## Review fixes after the 30 Nov design reviews (commits `4574b40` and `6d22777`, live since `main` `cfcd3ea`, 2 Dec 2026, still build 66; Android APK build 9)

Fixes from two "unslop" design reviews on 30 Nov 2026 (the website scored 20 of 24, the Android app 21 of 24, as reported by the session that made the change).

- **A Manifest check that is the whole page can't be folded.** With the pallet log off, folding the only section left an almost empty page, and the divider and gap above it were there to separate it from the log, which isn't shown. So `cmponly` removes the fold arrow, the divider and the gap, and the toggle does nothing. With the log on nothing changes.
- **One filled button on the website's Manifest check too.** Export lost its filled orange look, as the Android app's Export already had, so **Check results** is the one main action.
- **The summary in the order you act on it.** Missing (report) and Log only (book in) come first, then No manifest, then Matched and the manifest total. Only the order changed, not the wording. The demo video shows the old order; its check only warns, and the video wasn't re-recorded.
- **Plain panel headings.** The Guide, Settings and Changelog headings use the text colour instead of the accent (a finding of the website review; the code doesn't give a reason). The Changelog's "Current" tag keeps the accent.
- **The footer's Changelog link kept.** It stays on the website because the Android app's footer text builds on it (the Android app hides the link and trims the separator before it).
- **The bottom bar on Log and Check (Android).** It lets you move between the pages from each of them, not only Home, and shows which page you're on (`aria-current`). The entry panel and the Manifest check's action bar sit on top of it instead of covering it. On screens under 700px tall the log page drops the bar, because the entry panel needs the room more.
- **Follow phone on by default, once, and only over the standard colours (Android).** A phone in light mode then gets the light theme without visiting Settings. It is set once (the `lpnapkfollow1` flag) so turning it off sticks, and skipped when someone chose their own colours, so no one's choice is overwritten. The offline checks now run with the page in dark mode (the code comment: "a phone in dark mode (Follow phone is on by default)"), so with Follow phone on the page still has the navy theme the other checks were written for.
- **↓ Latest centred and a line cross for remove (Android).** At the bottom right, ↓ Latest sat over the rows' remove buttons; in the middle it is clear of them. The remove button is drawn as the same kind of line icon as the rest of the app instead of the ✕ character, and has more room from the FSDU tick so the two aren't tapped by mistake (the review's reason, as given by the session that made the change; the code comment only says "the app's line cross instead of the ✕ character").
- **Build 66 kept.** `e580620` put `CACHE` back to `lpn-log-v66`, and no changelog line was added for these fixes.
- **Follow-up review (1 Dec 2026).** A second "unslop" review after these fixes scored the website 22 of 24 (was 20) and the Android app 23 of 24 (was 21), as reported by the session that ran it. It left one question open for the owner, not decided in the code: with Follow phone on by default in the Android app, phones in light mode get the light theme, whose accent is blue (see [Follow phone](usage.md#settings)), instead of B&M orange. Commit `c6805c7` (2 Dec 2026, live since `main` `2cecc8e`) answers it: the light theme's accent is now a darker orange (see the next sections).

## Android APK build 9 and the website release (built and handed out, 2 Dec 2026)

`8f7c604` raised `tools/android/build.json` to 9 and replaced `whats-new.json` with four lines (the bottom bar on Log pallets and Manifest check, following the phone's light or dark mode, ↓ Latest and the one-line count, the Manifest check's summary order and lighter Export). The website release is `main` at `cfcd3ea`, live, with `CACHE` still `lpn-log-v66`, so the website's review fixes went live as build 66. The live-site check passed 645, the live photo reading read 54 of 54 and both videos played.

- **The bar reads the page from the `<html>` class (`ad9ed9c`).** A first build 9 (run 46764472221) was not handed out: its screenshots showed the bottom bar still marking Home on Log and Check when they were opened by a shortcut or intent. Every way of switching page sets the `apkm-*` class on `<html>` (the code comment: "which every way of switching sets (buttons, Back, shortcuts, intents)"), so `syncNav()` now reads the page from that class instead of from `LPN_APK_MODE()`, and a `MutationObserver` on the class runs it on each change, so no way of opening a page has to remember to call it.
- **Video tools installed in their own step (`cfcd3ea`).** The releases of `8f7c604` and `ad9ed9c` published fine, but their live-site check hit the health check's 15-minute limit while `apt-get` installed `ffmpeg` inside the demo video step. Installing it in a separate step with retries, `timeout` on each try and an 8-minute limit makes a hung install fail quickly and by name ("Video tools") instead of stopping the whole run; each video step has 5 minutes and the job 25.
- **Built, checked and handed out.** Run 46767250264 built and signed `LPN-Pallet-Log-Android-APK-build-9.apk` (32 MB, certificate SHA-256 `b028a58a734ad86af8da8621b65672d07674e6cfe4838d37def371325e091a36`, the same as earlier builds): 139 offline checks passed, the photo test read 54 of 54, and the screenshots were reviewed. It was handed to the owner on 2 Dec 2026.

## No flash on opening and an orange light theme (commits `939c730` to `9a6ded1`, live since `main` `2cecc8e`, 2 Dec 2026, still build 66)

Website changes on 2 Dec 2026 (`49694c9` and `418aaef` put `CACHE` back to `lpn-log-v66`, so they stay build 66), plus Android changes that went into Android APK build 10 (built and signed on 2 Dec 2026 from `2cecc8e`).

- **Settings read in the head, hidden by CSS from the first frame (`939c730`).** `applySite()` runs at the end of the page, after every script, so until then the whole page was drawn, including the parts the website switches off (the pallet log and Report a problem). Moving `config.js` into the head and adding `boot.js` after it lets the switched-off parts be marked on `<html>` before anything is drawn, and plain CSS hides them. `applySite()` still does the real switching off, so nothing else had to change; the cost is a second list of the elements to hide, in `styles.css`, which the comment there says to keep in step with `applySite()`. `boot.js` is a separate file, not an inline script, because the page's security policy allows no inline scripts (the file's comment). It only looks at `features`, not at `SITE`'s rule that the log's own features go with `palletLog`, as those parts sit inside the cards `nf-palletLog` already hides. A broken `config.js` leaves `LPN_CONFIG` unset, so `boot.js` marks nothing and everything shows, the same as the app does then.
- **The light theme keeps the orange (`c6805c7`).** With Follow phone on by default in the Android app (build 9), phones in light mode got the blue accent instead of B&M orange, the question the follow-up review left open. The light theme's accent is now `#c2410c`, a darker orange: the code comment says it is 4.5:1 on the light background with white text on it, and the accessibility check's colour list now includes `#eef1f6` / `#c2410c`. The Light and blue quick theme is unchanged.
- **The Android page hidden until its layout is ready (`c6805c7`).** In the Android app the page is drawn twice over: the website's layout first, then `redesign.js`'s. Hiding the body with `visibility` (not `display`) keeps it laid out, so sizes are right when it shows (the file's comment), and painting the page in the colour it will open with means only that colour shows meanwhile. A 3-second failsafe shows the page whatever happens, so a failure in `redesign.js` can't leave a blank app.
- **The start-up screen and the window follow the phone's mode (`c6805c7`).** A navy start-up screen before a light app was itself a flash. Android picks `-night` resources by the phone's mode, so a light and a navy splash and colour need no code. Behind the page `MainActivity` uses the colour the page last set (saved by `setBars`), but only if the phone is in the same mode as when it was saved, because with Follow phone the page's colour changes with the mode.
- **No `media/` in the APK (`c6805c7`).** The folder holds only the Guide's and Changelog's videos and posters and the Share this app QR code; the Android app has neither the Guide and Changelog nor Share this app, so about 4.7 MB were carried for nothing.
- **The phone's text reader for photos removed (`c6805c7`).** It was off by default and less accurate on the test photos (53 of 54 against the app's 54); the code comment records only those facts and the removal date, 2 Dec 2026. ML Kit's text reader stays in the app for Live read, so taking the setting away doesn't make the APK smaller; it removes a second reading path to keep working.
- **Take manifest photo on every Android device (`9a6ded1`).** `boot.js`'s CSS repeats `applySite()`'s rule hiding the button without a touch screen. `android.js` already overrode `applySite()` for the APK (Android's WebView doesn't always report a touch screen), but a CSS rule with `!important` can't be undone by unhiding the element, so `build-www.js` takes the rule out of the APK's copy of `styles.css`.


## Found by hand, manifest duplicates and Saved deliveries by date; Android export and scanner additions (commits `de1069c` to `805084b`, live since `main` `2cecc8e`, 2 Dec 2026, still build 66)

Website changes on 2 Dec 2026 (`7533495` and `805084b` put `CACHE` back to `lpn-log-v66`, so they stay build 66), plus Android changes that went into Android APK build 10.

- **Found counts as matched, but doesn't touch the log.** A pallet that turns up after the check is matched as far as the report goes, so it leaves the Missing list and the Missing count. It isn't added to the log, because the log is what was scanned: the note under "✓ Found by hand" says to add it there too if it is being booked in, and every output (screen, shared list, Excel, PDF) says "by hand" so a reader can tell it from a scanned match. Like **Count as log only**, it is a choice about this comparison only, kept in memory until **Clear** or a reload, so nothing new is stored, backed up or written into the PDF's hidden data. Trade-off (until commit `62619ef`): **Start new delivery** emptied the manifest numbers but not this list, so an LPN marked found stayed marked until **Clear** or a reload; since that commit Start new delivery clears it too, so a found mark can't carry over to the next trailer's manifest.
- **Duplicates pointed out, still counted once.** The manifest numbers were already de-duplicated; a duplicate is usually the supplier's typing mistake, so counting it twice would invent a missing pallet. Now it is also listed, so it can be raised with the supplier. On the Excel it sits under its own label across both columns, like Notes, and only the first 30 are listed ("and n more") so the row stays a sensible height; the PDF lists them all, as jsPDF-AutoTable breaks a long cell over lines and pages itself.
- **Rows capped at 409 pt (`025f656`).** Excel can't show a row taller than 409 points, so a very long wrapped value (a long duplicate or notes row) is capped there rather than given a height Excel won't honour.
- **Show goes by delivery date.** Keeping deliveries goes by the later of the delivery date and the saved day, but people look for a delivery by the day it arrived, so **Show** filters on the delivery date, with the same Sunday-to-Saturday weeks. A delivery with no date can't be placed in a range, so it is hidden while one is chosen. **Find an LPN** works inside the chosen range, so its "not found" message names the range.
- **Android: Export asks, but doesn't block, when pallets are short.** The warning hides the export tiles until **Export anyway**, so a forgotten pallet is noticed before the file goes out (the code comment), while a delivery that really is short can still be exported. It uses the same per-DC check as Done and Start new delivery.
- **Android: pinch to zoom overrides automatic zoom.** Once someone has pinched, ML Kit's zoom suggestions would fight their choice, so they are ignored until the scanner closes; the next opening starts with automatic zoom again.
- **Android: Night mode is opt-in.** A darker surround and a quarter-brightness screen help in a dark trailer where the screen's glare reflects off shrink-wrap (the setting's wording), but make the picture harder to see in daylight, so it is off by default.
- **Android: counting without looking.** The tenth-pallet buzz (on by default) and the spoken totals on Export (only with the spoken count, off by default) are for hands-full checking. The tenth buzz is sent straight to the vibrator, not through `sfx()`, so at first it didn't follow the website's vibrate switch in Settings; commit `62619ef` makes it check that switch, so someone who turned buzzes off doesn't get this one either. The same commit only says the totals when the export goes ahead, so the phone doesn't read out totals for an export that then stops to ask about the expected count, and makes **Export anyway** answer that question, so a short delivery isn't asked about twice.

## Refused pallets confirmed by scanning, Quick notes and a choice of sound (commits `62619ef` and `d598de0`, live since `main` `2cecc8e`, 2 Dec 2026, still build 66)

Website changes on 2 Dec 2026 (`02dd130` and `5279f47` put `CACHE` back to `lpn-log-v66`, so they stay build 66), also in Android APK build 10.

- **A refusal needs the label, not just a tap.** The code comment: refused pallets are confirmed by scanning (or typing) the same LPN again, "so a stray tap can't mark one". Refused sits next to Copy LPN and the damage choices in the row under a tapped LPN, and a refused pallet drops out of the received totals, so a slip matters. It is on by default, and Settings can turn it off (the Guide says so).
- **Anything else cancels, and quietly.** The next scan after tapping Refused is either the confirmation or the next pallet. Treating a different LPN as "carry on" (cancel and add it as usual) means a handheld scanner's scan is never lost or blocked, and nothing has to be answered first. The wait also lapses after 2 minutes, so an old tap can't turn a later duplicate scan into a refusal.
- **No LPN pallets and Not refused stay one tap.** A No LPN pallet has no label to scan, and taking a mark off can't take anything out of the totals by mistake (and the change has Undo), so neither waits.
- **The confirmation replaces the add.** Scanning a pallet that is already logged would normally give a duplicate warning; while a refusal is waiting it marks the pallet instead, and `tryAdd()` returns `"ref"` so Live scan's line says what happened rather than "Added".
- **Quick notes add sentences, once.** The four defaults are things noted at the dock (seal problems, no manifest, a shifted load). A tap adds the note as its own sentence with a full stop, so several read as one note on the exports, and a note already there isn't added again, so a double tap doesn't repeat it. The list is per phone and in backups, capped at 8 notes of 60 characters, the same tidying whether it comes from Settings or a backup. They are only for the pallet log, so they are hidden where it is switched off.
- **A choice of beep, not of warning.** The code comment: the added sound can be chosen "so phones side by side at the dock can be told apart"; the warning "stays the same low double buzz everywhere, so it's always recognised". The default is the old beep, so nothing changes for anyone who doesn't choose. Choosing one plays it, even with sounds muted, so it can be heard before it is kept.
- **A confirmation is never a double scan** (commit `af37441`). Both double-scan guards (2 seconds in `add()`, 2.5 seconds for the same code in Live scan) would otherwise swallow the confirming scan when a pallet is added and refused straight away. The guards skip only for the LPN that is waiting to be confirmed, so an accidental second trigger press on any other pallet is still ignored.
- **Quick notes respect the notes' limit** (commit `af37441`). `maxlength="2000"` on Delivery notes only limits typing, so a quick note could have pushed the notes past it. Rather than cut the note short, it isn't added and the message says why.
- **One id per element, checked** (commits `86dee84` and `007d6ae`, live since `main` `ae749e4`). The Settings swatches and the Quick notes box both had the id `setQuick`, so `$("setQuick")` found the swatches (they come first) and the box was never filled or saved. The swatches were renamed (`setThemes`) rather than the box, so the box keeps the id the docs and checks use. The check now also requires the box to be the textarea and that no id appears twice with Settings open, so a clash anywhere on that page is caught. The textarea is wired only when it exists, as it is removed with the pallet log off.

## Booked in on the Manifest check (commits `8567756` and `a33fa0e`, live since `main` `2cecc8e`, 2 Dec 2026, still build 66)

Website changes on 2 Dec 2026 (`9df5b06` and `014ab40` put `CACHE` back to `lpn-log-v66`, so they stay build 66), also in Android APK build 10.

- **On every LPN, whatever the result.** Missing and log-only pallets are the ones acted on, but matched pallets are booked in too, so the box is on every row, including Found by hand, No manifest received and Matched. To make that possible, the No manifest received and Matched lists became one row per LPN instead of comma lists.
- **Ticking doesn't redraw.** The code comment: ticking "doesn't redraw the results (so the Matched list stays open), it only updates the count". Redrawing would fold the Matched `<details>` after every tick on a long list.
- **Blank, not "No", on paper.** The Excel and PDF are mainly printed, so an unticked pallet gets an empty (boxed) cell to tick by hand at the dock rather than a "No" that would have to be crossed out. The note above the results says so.
- **Kept on the phone, unlike Found.** The code comment: ticks are "kept on this phone until Clear or Start new delivery" (`lpncmpbooked`), so a reload or a closed app doesn't lose them; they are cleared with Clear and Start new delivery, the same points that start a new check. Found by hand marks stay in memory only. Since commit `1837c74` (live since `main` `99a15d3`) both are also copied into the saved delivery by Start new delivery, so opening it brings them back (see [Saved deliveries keep their Manifest check](#saved-deliveries-keep-their-manifest-check-commits-1837c74-and-b30695c-4-dec-2026-on-main-since-99a15d3)).
- **Room for the column.** The PDF's results table was widened to 119 mm and its side padding reduced to 1.5 mm, keeping the font size, so that 13-character LPNs, "NO MANIFEST", 3-digit row numbers and the headings keep whole words (a heading may still wrap at a space); the right-hand tables give up the width (65 mm). On the Excel the gap column (2) and the side label column (21) were narrowed so the wider sheet prints less small when fitted to the page width. A real-jsPDF check on GitHub guards the no-broken-words rule.

## Booked in as a labelled button in the row's button group (commits `cd4719c`, `e51696a` and `1752670`, live since `main` `2cecc8e` and `f2e5fdf`, 2 Dec 2026, still build 66)

Website changes on 2 Dec 2026, released twice that evening: `2cecc8e` (with `cd4719c`, `e51696a` and the Guide fixes in `a0acd52`) and `f2e5fdf` (with `1752670`). `449393a`, `2cecc8e` and `f2e5fdf` put `CACHE` back to `lpn-log-v66`, so all of it is still build 66. As reported by the session that released it, the health check on the live site passed 658 with 0 failures and the live photo reading read 54 of 54.

- **A 44 px tap area (`cd4719c`).** The code comment: the tick box "sits in a 44 px tap area (a label round it), so it's easy to hit with a thumb or a glove". The box itself stays small; the `label` round it is what takes the tap.
- **The words "Booked in" on every box (`e51696a`).** The commit message gives the change as "each tick box reads Booked in … instead of a bare box". Once ticked the whole label is highlighted (`:has(:checked)`), so the ticked rows can be picked out down a long list.
- **The buttons as one group, under the LPN on a narrow phone (`cd4719c`, then `1752670`).** With the LPN, the tick box and up to three buttons on one line, a narrow phone split the LPN over two lines. The buttons now wrap together (`span.ribtns`) and the LPN keeps a minimum width, so the LPN stays whole on its own line and the controls go under it. `1752670` moved Booked in into the same group, first, so the controls sit together under the LPN instead of Booked in being left on the LPN's line (the code comment: "on a narrow phone the LPN has its own line and Booked in, Found, Fix and ✕ go under it").
- **A drawn tick box (`1752670`).** The phone's own unticked box was hard to see on the navy theme; the commit message: "the Booked in box is drawn (appearance:none, --bd edge, accent fill and tick), visible on navy". Drawing it also makes it look the same on every phone.
- **Undo brings back the ticks (`cd4719c`).** **Start new delivery** clears the Found marks and Booked in ticks, so its Undo, which puts the log and manifest numbers back, now puts those back too; otherwise undoing a mistaken Start new delivery would lose the booking-in work.
- **Count-card colour squares never squeezed (`1752670`).** In a narrow type button the square before each total could shrink to nothing; `flex: none` keeps it. In the Android app's one-line count card on short screens the buttons are also a little tighter, so every type and its square fit at 360 px.
- **Guide and changelog matched to the code (`a0acd52`).** The Guide's refused-pallet paragraph now gives the 2-minute limit and that a No LPN pallet is marked straight away; the Found sentence names the shared list only when Share missing list is on; Show says it goes by delivery date; and the newest changelog lines carry their feature tags so a copy without that feature doesn't list them.

**Follow-up "unslop" review (2 Dec 2026).** A follow-up design review of the website and the Android app after these changes scored the website 22 of 24 and the Android app 23 of 24, as reported by the session that ran it. Its findings, as fixed in `1752670` (the commit is titled "Review fixes"): Booked in should lead the button group under the LPN rather than sit apart from Found, Fix and ✕; the unticked Booked in box needed a clear edge in dark mode; and the count card's type colour squares were being squeezed out on narrow screens. The review's own scoring notes aren't in the repository.

**Demo video not re-recorded.** The Guide's demo video (`media/demo.mp4`, last re-recorded in `07759c4`, 19 Nov 2026) still shows the Manifest check summary in its old order (No manifest, On manifest, Matched, Missing, Log only, before `4574b40`) and has no Booked in boxes. It wasn't re-recorded with these releases because the session had no internet access for the narration voice download that `tools/demo-video/make.sh` needs; the demo video check only warns about the difference.

## Android APK builds 10, 11 and 12 (2 Dec 2026)

- **Build 10, built and signed.** `89c15a8` raised `tools/android/build.json` to 10 and replaced `whats-new.json` with six lines. GitHub run 46971168932 built it from `2cecc8e` (so it also has `cd4719c` and `e51696a`, which its what's new doesn't mention): 27 MB, signing certificate SHA-256 `b028a58a…1a36` (the same as earlier builds), photo reading 54 of 54 on the virtual phone, the Live read rule 52 of 54, 142 offline checks with 0 failures, as reported by the session that built it.
- **Build 11, built and signed.** `1752670` raised `tools/android/build.json` to 11 and replaced `whats-new.json` with two lines (the Manifest check row layout and the count card's colours on shorter phones). Its run, 46975509514 (from `f2e5fdf`), failed on the first attempt because Maven Central answered 429 Too Many Requests while Gradle downloaded dependencies, not because of the app, and passed when re-run: 27 MB, the same signing certificate, photo reading 54 of 54 on the virtual phone, 142 offline checks with 0 failures, as reported by the session that built it.
- **Build 12, built and signed.** `32afe4f` raised `tools/android/build.json` to 12 and replaced `whats-new.json` with three lines (titled settings, the back arrow on panels, the shorter Manifest check explanations). GitHub run 46996727554 built it from `32afe4f`: 27 MB, signing certificate SHA-256 `b028a58a…1a36` (the same as earlier builds), photo reading 54 of 54 on the virtual phone, the Live read rule 51 of 54 (52 for build 10; ML Kit varies from run to run), 142 offline checks with 0 failures, as reported by the session that built it.

## Layout review fixes: Manifest check width, shorter results text, titled Android settings and a back arrow (commit `a2f272a`, live since `main` `32afe4f`, 2 Dec 2026, still build 66)

Website changes on 2 Dec 2026 (`d51fc0d` put `CACHE` back to `lpn-log-v66`, so they stay build 66), plus Android changes in Android APK build 12. As reported by the session that released it, the health check on the live site passed 658 with 0 failures and the live photo reading read 54 of 54.

**The "unslop" layout and design review (2 Dec 2026).** A layout and design review of the website and the Android app scored the website 22 of 24 and the Android app 23 of 24, as reported by the session that ran it. Its findings were fixed in `a2f272a` (the commit is titled "Layout review fixes"), except two left on purpose: the empty space on the Android app's Home screen (left as it is) and the Guide's demo video (not re-recorded, so it still shows the old Manifest check summary order, no Booked in boxes and the longer results notes). The review's own scoring notes aren't in the repository.

- **A comfortable width on a computer, only when the Manifest check is the whole page.** With the pallet log off (the website's setting) the page used the wide two-column layout meant for the log and the Manifest check side by side, so on a computer each LPN sat far from its Booked in, Found and Fix buttons. From 1100 px wide the header and page are now capped at 760 px and the page is one column (`html.cmponly`). With the pallet log on nothing changes, since the wide layout is still used there for two cards.
- **Step buttons in two equal columns on a phone.** At 620 px or less the step buttons (Use current log, Upload log file, Photo of printed log, Blank tally sheet; Take manifest photo, Upload manifest photos, Add manifest PDFs) wrapped into rows of uneven width; each now takes half the row (`flex: 1 1 calc(50% - 10px)`, `min-width: 0` so long labels wrap inside the button rather than push it wider). A trade-off: an odd number of visible buttons leaves the last one alone on its row at full width.
- **Shorter results notes.** Each note under a results heading was cut to what to do, since the heading already says what the list is (for example "Not in your log: report these." under "✗ Missing from the log"); the example "(for example at the back of the trailer)" was dropped from the Missing note. The Booked in note now reads in the order of the work ("Tick Booked in as each pallet is booked in."), and the summary says "Booked in: n of m LPNs" (the reason for adding "LPNs" isn't given in the code). The shared missing list and the exports keep their wording.
- **Android: a title on each setting.** The Android app's switches were single long sentences, hard to scan down. Each now has a short bold title and a smaller grey detail line. Only the wording and its styling changed: no switch was added, removed, renamed in storage or given a new default.
- **Android: the back arrow on panels.** Settings, Saved deliveries, About and Exported files had the website's "✕ Close" at the top right, while the app's other pages (the Log pallets and Manifest check bars, Delivery details) use a ← back arrow at the top left. The panel's close button now shows the same arrow in the same place; it still just closes the panel (and the phone's Back button still does too).

## Android APK build 13: the edit row's full width and room under the log (commits `3ec6207`, `023a8ff` and `4b0e2c8`, 4 Dec 2026, on `main` since `99a15d3`)

Android-only fixes; the website is unchanged (still build 66). The owner reported both with a screenshot from build 12.

- **Keep the list's column styles off the edit row, rather than undo them on it.** `redesign.js` shows the log as a list by giving the first cell the number's look and the last cell's button the ✕'s look. The edit row has one cell, which is both first and last, so it got both, and the website's own `td:first-child{width:1%}` squeezed it to a few pixels once the row was a block. Excluding the edit row with `tr:not(.dmgrow)` keeps the fix to the two selectors that caused it. The trade-off is specificity: the stronger selectors outranked the empty-log rule, which had to be given the same `:not(.dmgrow)` (`023a8ff`); any later rule for a cell in the list may need it too.
- **Room for the entry panel under the log.** The page's bottom padding allowed only for the bottom bar, but the entry panel is docked over the page as well, so the last rows could not be scrolled above it. It now adds the panel's measured height (`--dockh`, 220px until measured), the same value the scroll padding, ↓ Latest and the Undo bar already use. The cost is up to a panel's height of empty space at the end of the log.
- **A check that fails on the old code.** `check-offline.js` has a check for both, which (as the session that made the change reports) fails on build 12's code.
- **Build 13, built and signed.** `4b0e2c8` raised `tools/android/build.json` to 13 and replaced `whats-new.json` with two lines. GitHub run 47344999744 built it: 27 MB, signing certificate SHA-256 `b028a58a…1a36` (the same as earlier builds), photo reading 54 of 54 on the virtual phone, the Live read rule 52 of 54, 143 offline checks with 0 failures, as reported by the session that built it.

## Saved deliveries keep their Manifest check (commits `1837c74` and `b30695c`, 4 Dec 2026, on `main` since `99a15d3`)

Website change, still build 66 (`b30695c` put `CACHE` back to `lpn-log-v66`); live since `main` `99a15d3` (5 Dec 2026). Not in Android APK build 13 (built from `4b0e2c8`); it is in Android APK build 14 (built from `99a15d3`). On the website as set up now (`palletLog: false`) Start new delivery, Saved deliveries and the saved-delivery picker are hidden, so it only shows where the pallet log is on.

- **Kept inside the saved delivery, not as its own storage key.** The check goes in an optional `cmp` field on the `lpnhist` entry, so it follows the delivery wherever saved deliveries go (pruning, the 50-entry cap, deleting, backups and restore) with no new key. The code comment gives the reason for keeping it at all: opening the delivery later brings the check back, "for example when the rest of a delivery comes on a second trailer".
- **Tidied like any other saved data.** `cleanCmpSave()` runs inside `cleanHist()`, so a damaged or edited backup can't put anything but text and short lists of strings there: manifest text up to 100000 characters, notes up to 500 (the same limit as `lpncmpnotes`), a `yyyy-mm-dd` date, and up to 5000 LPN-length strings (40 characters) per list. An entry with nonsense in `cmp` keeps the delivery and loses only the check. A trade-off: with up to 50 saved deliveries, the manifest text can make `lpnhist` much larger than before; the code sets these caps but doesn't check the total size.
- **Nothing saved for an empty check.** `cleanCmpSave()` returns `null` unless there are manifest numbers, notes, Found marks or Booked in ticks; a date or a DC counted as log only on its own isn't worth a saved check, so most deliveries logged without a manifest stay the same shape as before.
- **Older builds are unaffected.** An older `cleanHist()` rebuilds each entry from the fields it knows, so it drops `cmp` and opens the delivery as before; no version number or migration was needed. `old-data-checker` found the build 19 to 64 fixtures still pass.
- **Never overwrite a check that isn't saved anywhere.** With an empty log, opening a saved delivery doesn't push anything to history, so a Manifest check already started there would be lost if it were replaced. It is kept, and the message tells the person how to get the saved one (Clear, then pick the delivery under Saved in the Manifest check). The same rule in the Manifest check's own picker: it only brings a check back when the manifest numbers box is empty ("they're never overwritten", the code comment).
- **The delivery's own pallets as the check's log.** `cmpRestore()` uses `setLogFrom()` with the saved delivery's rows, the same as picking it in the Manifest check, so the restored Found marks and Booked in ticks line up with the pallets they were made against, even if the current log changes later.
- **Undo puts all of it back.** Start new delivery now clears the check notes and the DCs counted as log only along with the manifest numbers, Found marks and Booked in ticks, so its Undo restores them too. The notes are kept as `prev.cnotes` because `prev` also holds `getDel()`, whose `notes` is the delivery notes.

## Check-only scanning and swipe to remove (commits `78de659`, `4bb0927` and `94c4b9b`, 4 Dec 2026, on `main` since `99a15d3`)

Website change still build 66 (`4bb0927` put `CACHE` back to `lpn-log-v66`), live since `main` `99a15d3` (5 Dec 2026); the Android parts are in Android APK build 14 (built from `99a15d3` by run 47520253051).

- **A mode on the scanner, not a new screen.** "Is this logged?" reuses Live scan and `onCode()`: one `checkScan` flag diverts each read to `checkCode()` before anything is added, so the repeat filter and the Share log codes work as before, and the same flag serves the website's tick box and the Android menu item. Nothing is saved, so a reload can't leave it on.
- **It always ends with the scan.** The code comment: "It ends when scanning stops." `stopScan()` turns it off and so does closing the phone's scanner, with "Finished checking. Scanning adds pallets again.", so a later Live scan can't silently fail to add pallets because a check was left on.
- **Checked before the warning test.** A check-only read returns before `pendingAdd` is looked at, so checking works even while a warning about an earlier scan is open; it adds nothing, so it can't clash with that warning.
- **Matched loosely, shown plainly.** The read is tidied like a typed LPN and compared without spaces and case, so a label read with a space still finds its pallet; the answer gives the pallet's number in the list and its type (and FSDU or refused), which is what is needed to find it on the trailer. The usual sounds (and in the phone's scanner green and orange flashes) mean the screen needn't be read for each pallet.
- **No Remove last while checking.** In the phone's scanner `canUndo` is false while checking, because Remove last would take off the newest pallet in the log, which the check never added.
- **Only offered with pallets in the log.** The Android menu item needs rows: with an empty log every answer would be "Not in this log".
- **Swipe left goes through the ✕.** `redesign.js` clicks the row's own ✕ rather than removing the row itself, so the removal message, the Undo bar and the undo step are the website's (the code comment: "so Undo works as usual"). The 40% point, the red that grows stronger past it and the spring back on a short swipe keep a scroll or a brushed row from removing a pallet; a move that is mostly up or down is left to scrolling (`touch-action:pan-y`), and the tap the phone sends at the end of a swipe is swallowed so it doesn't open the pallet. Mouse pointers don't swipe, so the ✕ stays the way on a computer.
- **Description unchanged.** No new description feature was needed: any pallet can already take one by tapping its LPN (`palletDesc`, live since `main` `38c031c`).

## Smart glasses: delivery progress as a phone notification (commit `9b16305`, with `2f74848` and `75f1998`, 14 Dec 2026, on `main` since `ae749e4`)

Android-only (`tools/android/android-shim.js`, `tools/android/native/LpnNativePlugin.java`, `tools/android/check-offline.js`); the website is unchanged. For Android APK build 15: commit `a89d8da` (14 Dec 2026, on `main` since `ae749e4`) set `tools/android/build.json` to 15 and `whats-new.json` to this one line. Android APK build 15 was built and signed on 14 Dec 2026 in GitHub run 49371284479 (from `a89d8da` on `updates`; the first attempt hit a Maven Central 429 error and was re-run) and given to the owner. A compile-only Android run on `9b16305` (GitHub run 49324263516, no APK) passed. The owner asked for it for his own use with RayNeo iO glasses, which show the phone's notifications.

- **A notification rather than a glasses app.** The app doesn't talk to the glasses at all: it keeps one notification up to date, and the glasses (or any app that forwards notifications) pick it up like any other. The code comment names RayNeo iO. RayNeo's official iO SDK (public from December 2026) could later allow a proper card on the glasses; the unofficial, reverse-engineered kits for these glasses only allow non-commercial use, so they aren't used.
- **Off by default.** Most people using the app have no glasses, and a notification on every phone that changes with every pallet would be clutter. The switch is only shown with the pallet log on, as there is nothing to count without it.
- **Silent and alerting once.** The channel has no sound or vibration, and the notification is silent and set to alert only once, so the phone doesn't buzz or ring on every pallet on top of the app's own scan sounds. **Trade-off:** glasses or forwarders that only react to alerting notifications may show the first one and not the updates; whether the RayNeo iO shows each update hasn't been tried.
- **Not ongoing.** The code comment: notification forwarders often skip ongoing (fixed) notifications. So it is an ordinary notification: it can be swiped away, and it comes back at the next change to the log.
- **Few calls.** Updates are grouped 300 ms after a save (or typing in Expected pallets), and a message the same as the last one sent isn't sent again.
- **Removed when there is nothing to show.** An empty log (Clear all, Start new delivery) or the switch turned off cancels it. The last message sent is only remembered in memory. In `9b16305` that meant a notification left from before the app was closed wasn't cleared when it next opened with an empty log; since commit `2f74848` the remembered value starts as "start", so the first sync after opening always sends a cancel when there is nothing to show. **Trade-off:** one extra (harmless) cancel call on every opening with the switch off or the log empty, instead of storing whether a notification is up.
- **Permission asked when switched on.** On Android 13 and newer showing notifications needs permission, so ticking the switch calls the same `askNotify()` as background photo reading. If it is refused, nothing is shown and the page isn't told in a way it shows (the result is ignored).
- **No "of 0" title.** Since `2f74848` the title compares with Expected pallets only when it is more than 0, so an Expected pallets of 0 gives "n pallets" rather than "n of 0 pallets · n over".
- **Not called a smart glasses feature (commit `75f1998`).** The owner asked that nothing the user sees calls it that: the Settings heading is **Notifications**, the switch **Delivery progress notification** with a detail line that doesn't mention glasses, and Android's category **Delivery progress**. The notification is useful on the phone alone, and naming one make of glasses in Settings would confuse people without them. The internal names (`apkGlasses`, `lpnapkglasses`, `syncGlasses`, `glassesMsg`, the native `glasses()`, channel id `glasses`) were kept, so nothing stored changes and it still works with notification-mirroring glasses such as RayNeo iO.
- **Its own channel and id.** Channel `glasses` ("Delivery progress"; "Delivery progress (smart glasses)" in `9b16305`) and notification id 2, separate from the "Finished in the background" notification (id 1), so either can be turned off in Android's settings without the other, and one never replaces the other.

## Redesign stage 1: the new look switch, graphite and paper, and IBM Plex Sans (commits `537996a` and `96c9a58`, 18 Dec 2026, on `main` since `ae749e4`)

The first stage of a redesign of the website and the Android app, from a mock-up (https://claude.ai/artifact/GZNG6T7BysXoxPB8TTF713), a write-up of how it would be done (https://claude.ai/artifact/44j6aWsYNxEkBw1h1rnrXW) and a design system (https://claude.ai/artifact/9bVm9hfnsCARwjXbHu65nW). This stage changes only the font and the colours; the layout and buttons are unchanged. The website stays build 66 (`96c9a58` put `CACHE` back to `lpn-log-v66`).

- **The owner's decisions (18 Dec 2026).** Asked by the session that made the change, the owner chose: IBM Plex Sans as the interface font (it pairs with the IBM Plex Mono already used for LPNs) over keeping Atkinson Hyperlegible; the graphite and paper look from the mock-up on the website, replacing dark navy; following the phone's light or dark mode for a new phone or browser (custom colours in Settings keep working); and the website first, behind a switch marked as in testing.
- **Behind a site switch.** `newLook` is a normal `FEATURES` key, so it can be switched off in `config.js` without a release if the new look causes trouble, and the "in testing" note asks people to check it. `boot.js` marks `nl` on `<html>` so the font is right from the first frame, like the `nf-` classes. **Trade-off:** two looks to keep working until the old one is removed; the checks test both (`19-site-config.js`).
- **Website first; off in the Android app.** `tools/android/config.js` has `newLook: false`, so APKs keep the navy look. Some Android-only code still has the navy values written in: `android-head.js` picks `#eef1f6` or `#0c1830` for the hidden start and treats only `#0c1830`/`#ff8a2a` as the standard colours, so it will need the graphite and paper values when the Android app gets the new look (done in stage 3, below).
- **Follow the phone by default, without saving.** Under the new look the starting theme already has `follow: true`, so nothing is written to `lpntheme` until someone changes a colour, and **Reset to default colours** goes back to following. Colours already saved on a phone are kept, so nobody loses their own colours. **Trade-off:** a phone that had saved Follow phone with the navy pair now follows graphite and paper, because Follow phone always uses the current defaults.
- **The same orange on paper, without the warning.** The light theme keeps `#ff8a1f` instead of the darker `#c2410c` the navy look uses: buttons on it carry dark text, and `applyTheme()` already darkens the accent when it is used as text until it reads at 4.5:1. Orange on paper is about 2.2:1, which would show the low-contrast warning under the colours, so the warning is left out for this built-in pair while Follow phone is on (any other colours are still checked).
- **One font variable.** A `--ui` variable replaced every hard-coded Atkinson Hyperlegible in `styles.css`, so the switch changes the font in one place. Only regular, medium and semibold IBM Plex Sans are shipped (Latin subsets from IBM's repository, licence in `fonts/OFL-IBMPlexSans.txt`), about 66 KB in all; bold text falls back to the nearest weight. **Trade-off:** the files aren't in the service worker's install list, so a phone that installs the app and goes offline before the font has been loaded once shows the system font until it is next online (fixed in stage 2: since `d3ca87c` they are in `SHELL`).
- **A wider font and small screens.** IBM Plex Sans is wider than Atkinson Hyperlegible, so the description box (`.descline input`) got `width: 0`: with Extra large text at 320px its default width widened the page. The entry-bar counter already picks the longest wording that fits; its check now accepts "1 of 3 logged" as well as "1/3 logged" and "1/3", as long as it fits.
- **Next:** stage 2, the website's components and layout.

## Redesign stages 2 and 3: cards, grouped LPNs, the type bar, the wide Manifest check, and the Android app (commits `d3ca87c` to `a44d3b8`, 18 Dec 2026, on `main` since `ae749e4`)

Stage 2 is the website's components (`d3ca87c`), stage 3 the Android app (`ed46cb3`), then two rounds of review fixes (`ea7668e`, `bf362bc`). Each "Keep build 66" commit put `CACHE` back to `lpn-log-v66`, so the website stays build 66; the Android app gets it with the next approved APK (build 16).

- **Cards on the website only.** The stage 2 rules are under `html.nl`, and the card rules under `html.nl:not(.rd)`, because the Android app has its own redesigned layout (`redesign.js`, class `rd`); stage 3's commit message says "cards kept to the website". **Trade-off:** the two looks share colours, font and LPN grouping but not layout.
- **Grouped LPNs as spacing, not characters.** People read the last digits off the label, so `lpnShow()` shows VLT 004 040 281 with margins on spans. Nothing is added to the text, so copying, search, the edit box, screen readers' labels and every export keep the plain number, and no code that reads `textContent` had to change. Only the common shape (3 letters, 9 digits) is grouped; anything else is shown as typed. **Trade-off:** a grouped LPN is wider; at 420px and wider it is kept on one line (a check makes sure it never splits and the page never scrolls sideways), and on the website below 420px the gaps are dropped so it can wrap as before with Extra large text. The Android app keeps the gaps, on one line, at all widths.
- **The type bar is decoration.** `#tbar` is `aria-hidden` because the same numbers are in the totals beside it. Its segments are kept between renders and only their `flex-grow` changes, so it grows smoothly instead of being redrawn.
- **The two-column Manifest check only where it fits the use.** On the website the pallet log is off, so on a computer the Manifest check is the whole page and the results can sit beside the inputs (1024px and wider). `#cmpSide` is `display: contents` everywhere else, so on phones and with the pallet log on it adds no box and the sticky action row (which the Android redesign relies on) behaves as before; the Android selectors moved from `#cmpBody>.act` to `#cmpSide>.act`. The Check results message dropped "below" for the same reason.
- **Accent contrast in three strengths.** Under the new look the light theme keeps the full orange, which is about 2.2:1 on paper. Text already used `--act` (4.5:1); the review added `--acb`, the accent darkened to 3:1, for borders, tick boxes and outlines (the 3:1 level for non-text parts), so the LPN box and FSDU tick show in daylight on a light theme, while filled orange buttons keep the brand orange. The danger colour got the same 4.5:1 treatment, and grey text now aims for 4.8:1 instead of 4.5:1. These apply to any colours, not only the new look.
- **Android: graphite in the native parts whatever the switch says.** The start-up screen (`patch-android.js`) and the camera scanner (`ScanActivity.java`) have their colours written in at build time, so they follow the new look's graphite and orange and can't follow a later `newLook: false` in the app's settings file; only the pages (and `android-head.js`'s hidden start) do. `TextScanActivity.java` (Live read) wasn't changed and keeps its navy colours.
- **Motion kept short and functional** (the bar growing, messages fading in) and switched off under reduced motion.
- **The testing note says what to do.** The new look's note has its own wording, pointing at own colours or a Quick theme if anything is hard to read, instead of the general "may not always work yet".
- **Known issue after release:** in the Android APK build 16 screenshots, on the small phone size the Manifest check's **Check results** button wraps onto two lines; left for a later fix.
- **Left out, decided with the owner:** a redrawn pallet-label icon (it would replace the B&M logo), a separate tablet layout, and re-recording the Guide's demo video until the owner is happy with the look (so the demo video still shows the navy look). The IBM Plex Sans 700 weight isn't shipped; 600 is used for headings and buttons.

## Build 67: the build number moves on, the videos go, the APK on a public release, and a joke with an end date (commits `7f2da56` and `ac69429`, 18 Dec 2026, on `main` since `ae749e4`)

The redesign stages were kept at build 66 by "Keep build 66" commits. Build 67 (`ac69429`) lets `CACHE` in `sw.js` move on to `lpn-log-v67`, at the owner's request, so phones see an update and the what's-new card. It went live with `main` `ae749e4` on 18 Dec 2026.

- **Videos removed rather than re-recorded.** The owner said the Guide's demo video and the Changelog's build history video weren't used. Both showed the navy look and older screens, and keeping them meant re-recording after every visible change, a screen-fingerprint warning in the checks, and `ffmpeg` installs in the weekly health check, which had hung and timed the check out (see "Review fixes after the 30 Nov design reviews" above). Build 67 deletes `media/demo.mp4`, `demo-poster.jpg`, `history.mp4`, `history-poster.jpg`, `tools/demo-video/`, `tools/history-video/`, `tests/groups/08-demo-video.js`, the health check's video steps (its limit drops to 20 minutes) and the `historyVideo` switch, and the welcome card now offers the Guide. **Kept as history:** older changelog lines that mention the demo video stay as they were; only the build 65 history video bullet, which belonged to the removed switch, was taken out. The `lpn-demo-video` skill no longer applies. **Trade-off:** new users get a text Guide only, with no walk-through video.
- **The APK on a public release, linked from Settings.** Until now the APK only came as a run artifact, which needs a GitHub sign-in and expires after 90 days. A fixed public address (`releases/download/android-app/LPN-Pallet-Log.apk`) lets anyone on the website download the newest approved APK. The upload is a step in `android.yml` after signing, only on an approved hand-started build with `publish` ticked (default), so test builds can be kept off it with `publish=false`. The release is created with `--latest=false` so it never shows as the repository's latest release, and the file is replaced (`--clobber`) each time, so the link never changes. The signing key stays on its own draft release, which is never published. **Trade-off:** the link points at a file that doesn't exist until the first approved APK build after this change has run, so that build has to come before build 67 goes live. It did: Android APK build 16 (GitHub run 50309393377) was published on the release "Android app (build 16)" before `ship.sh` put build 67 live. The section is off in the Android app's own settings file (`apkDownload: false`), as the app needn't offer to download itself. It says the app keeps its own log and points at Backup, because the website's and the app's data are separate.
- **A joke that removes itself.** The owner asked for a "six seven" reference for build 67 that goes in build 68. Rather than a change to undo later, `sixSeven(b)` only returns text when the build read from `sw.js` is 67, so bumping `CACHE` to 68 removes it with no code change. It is on screen only (the footer and the update card); `appVersion()`, which exports, the problem report and reports use, doesn't call it, so no printed or saved record carries it. A check makes sure it is empty for 66 and 68. **Trade-off:** `sixSeven()` and its two call sites stay in the code after build 68 as dead code until someone removes them.
- **The joke on the website only** (commit `5121aca`). The owner asked that the joke stay on the website. The Android app has its own build number (`tools/android/build.json`), separate from the website's. `sixSeven()` checks `window.Capacitor`, which only the Android app has, so no settings file is involved and the APK's footer and update card never show it. An offline check in `tools/android/check-offline.js` keeps it out of the app.
- **A testing note for the APK download** (commit `d0e59fb`). `ac69429` gave `apkDownload` a wording in `testNote()` but never called it, so marking the download as in testing did nothing, as happened with `twoPhones` and `tallySheet` in build 66. The note now goes straight after the download button, where people tap.
- **The update card takes the first visible bullet whatever its attributes.** The card matched only a plain `<li>`, so with the new look bullet (`data-f="newLook"`) first it would have announced an older, plain bullet. Since build 67 it matches `<li[^>]*>` on the text after `siteHtml()` has removed switched-off bullets, so it announces the newest bullet that is shown.
- **Live read in graphite.** Stage 3 left `TextScanActivity.java` navy; `7f2da56` gives it the camera scanner's graphite and the new orange, so the two camera screens match. Like the camera scanner, its colours are written in and don't follow `newLook`.

## New paperwork, kept at build 67 (commit `ce79dc9`, 26 Dec 2026, live in build 67)

- **Kept as build 67.** Every app change normally bumps `CACHE` in `sw.js`, and build 68 is where the six seven joke ends. The owner was asked and chose "Keep it as build 67", so `CACHE` stays `lpn-log-v67` and the joke stays. Trade-off: phones that already opened build 67 still pick the new files up (the app's own files are fetched network-first by `sw.js`), but the "Updated" card only shows when the build number rises, so they get no card and the new changelog bullet isn't announced to them. Footers and the problem report can't tell the old build 67 paperwork from the new.
- **Black and white, answer first.** The commit's code comments say the paperwork is for printing: no colour fills, greys only at levels a photocopy keeps (70 text, 150 rules, 228 shading), and the total, the missing count and anything to check at the top, before the full list. This follows the owner's earlier decision that exports are mainly printed.
- **Ruled tables with a darker fifth line instead of boxes and zebra rows.** Counting down a printed list by finger is easier in fives; the same rule went into the log spreadsheet (a black line every fifth row) and the zebra stripes were dropped from both spreadsheets to match.
- **LPNs drawn twice rather than split.** The bold DC letters and last three digits are drawn on top of the whole LPN instead of writing the LPN as three pieces, so searching or copying the PDF text still gives the whole number. The cost is that a plain text reader sees the bold pieces as extra items: `readLogPdf()`'s fallback column reader in `compare.js` now ignores a text item that is part of a longer item on the same line. Imports from app-made PDFs use the `LPNLOG2:` hidden data first, which didn't change.
- **The import layout left alone.** The hidden data and the spreadsheet cells that `parseExported()` and `readLog()` read (the `LPN` heading, the columns under it, the labelled Delivery Details cells) are the same, so exports from before and after the change import alike. The FSDU column now leaves "No" blank, which imports already read as not FSDU (only a cell starting with "y" counts).
- **Delivery Details rows left out of the log PDF.** The PDF shows damaged, refused and no-LPN pallets in **Check before signing** and the log's Notes column instead of repeating them as "Damaged pallet", "Refused pallet" and "Pallet description" rows; the Excel log and the basic `.xls` keep those rows.
- **No times on the paperwork.** The commit message says no times go on any of the three; the printed footer keeps "Printed dd/mm/yyyy" only. The spreadsheet's "Made with … at hh:mm." line is unchanged. Commit `5af20dd` then dropped the time from it too ("Made with … on dd/mm/yyyy."), and commit `3bdbd79` (still build 67) did the same for the basic `.xls` fallback's line, so no export carries a time in its "Made with" note.

## FSDU out of the total, no Driver line, plain tally sheet (commits `5af20dd` and `c4b25b0`, 29 Dec 2026, live in build 67)

- **Still build 67.** Like `ce79dc9`, both commits keep `CACHE` at `lpn-log-v67` at the owner's request (the commit message says so), with the same trade-off: no "Updated" card for phones that already opened build 67, and footers can't tell this paperwork from the earlier build 67 paperwork.
- **Each pallet counted once.** An FSDU pallet used to be counted in its type, in Total and again under FSDU, while the Excel row already said "FSDU (not in total)". The code comment on `typeCounts()` says FSDU and refused pallets are now left out "so the total never counts a pallet twice". Doing it in `typeCounts()` keeps the screen, every export, the Manifest check's log copy and Saved deliveries in agreement, as for refused pallets.
- **Arrived is not the same as counted.** The expected-pallets line, the entry-bar counter, the Export reminder (`expectCheck()`) and the Manifest check still use every row, because an FSDU pallet did come off the trailer. The trade-off: a delivery with FSDU pallets shows a Total lower than the "n of x expected" count on screen. Two places compare Expected pallets with `typeCounts().total` and so now leave FSDU out (the log PDF's "t of e expected." line and the new look's "still to come" bar segment); they did the same with refused pallets before.
- **No Driver line.** The log PDF's sign-off is Checked by (print) and Signature only, matching the Manifest check PDF and the tally sheet. The commit doesn't give a reason beyond that.
- **Open space instead of small boxes on the tally sheet.** The tick boxes, the short LPN lines and the number boxes inside the totals boxes are removed, leaving the ruled rows and the totals boxes open to write in; the code comment says "the LPN and type columns are left open to write in, on the ruled lines". The note on the back tells people to leave FSDU pallets out of the total, matching the app.
- **Android follows the app's totals** (`c4b25b0`): the spoken totals on Export and the Delivery progress notification leave FSDU out of the types (and the spoken total) and say FSDU separately, so the phone never says a different total from the screen and the paperwork.
- **The expected count left as it is** (29 Dec 2026). The owner was asked about the two different counts and chose to keep them. The screen's "n of x expected" line, the entry bar's "n of x logged" counter and the Export warning (`expectCheck()`) compare Expected pallets with `rows.length`, every pallet that arrived, FSDU and refused included. The log PDF's "t of e expected." line and the new look's "still to come" bar segment (`drawTypeBar()`, `ex - total`) use `typeCounts().total`, which leaves FSDU and refused pallets out. Trade-off: with FSDU or refused pallets on a delivery, the PDF can say fewer than expected (and the bar can show some still to come) while the screen says all accounted for; the PDF's "FSDU pallets not counted." / "Refused pallets not counted." line beside it explains the gap.

## Basic `.xls` note without the time (commit `3bdbd79`, 29 Dec 2026, live in build 67)

- **Same as the Excel files.** `fallbackXls()` now ends its "Made with …" note with the date only ("Made with … on dd/mm/yyyy."), like `xlMadeWith()` since `5af20dd`, so none of the paperwork carries a time. Still build 67 (`CACHE` unchanged), with the same trade-off as `ce79dc9` and `5af20dd`. Nothing reads the time back: imports only look for the "Made with " start.

## Clearer FSDU wording, at build 68 (commit `9e6d112`, 1 Jan 2027, on `updates`, not live yet)

- **Wording, not behaviour.** The counting stays as `5af20dd` left it. The Guide's totals sentence now says FSDU and refused pallets aren't counted under their pallet type either, because "aren't in the total" alone left it open whether an FSDU BB pallet still showed under BB. The Export sentence says the reminder compares "the number of pallets logged" with Expected pallets, because `expectCheck()` uses every row (see "The expected count left as it is" above), not Total.
- **Tally sheet told how to mark FSDU.** The old note ("Leave FSDU and refused pallets out of it.") didn't say where an FSDU pallet goes on paper. The new note, "Mark FSDU pallets under FSDU only, and leave refused pallets out.", makes the written totals add up the same way as the app's. A check in `225-two-phones-tally.js` holds that text.
- **A new build number this time.** Unlike the build 67 paperwork changes, this commit moves `CACHE` to `lpn-log-v68`, so phones get the "Updated" card with the new changelog bullet. The build 67 six seven joke (`sixSeven()`) shows nothing from build 68, as designed.

## Send counts to glasses: a broadcast to one companion app (Android only; commit `c216130`, 1 Jan 2027, on `updates`, for the next APK)

Android-only (`tools/android/android-shim.js`, `tools/android/native/LpnNativePlugin.java`, `tools/android/check-offline.js`); the website is unchanged. Not in any APK yet: it reaches phones with the next approved Android APK build. The owner asked for it to be kept in all future versions, and it is recorded in `.claude/CLAUDE.md` under "Things the user decided", with the instruction not to remove or change it unless the owner asks.

- **A broadcast, not a notification.** The Delivery progress notification (above) gives glasses that mirror notifications something to show. This one hands the counts to a specific companion app (`com.smartglasses.companion`) as data (an int total, a JSON string of counts, a finished flag and a `version` of 1), so that app can show them however it likes and can tell when the format changes.
- **Sent to one package only.** `setPackage("com.smartglasses.companion")` means Android only delivers the broadcast to that app, not to every app listening for the action.
- **The companion app named in `<queries>` (commit `eb5e48d`, on `updates`).** Since Android 11 an app only sees the other apps it declares (as with the camera app's `IMAGE_CAPTURE` entry for Scan by photo), and `c216130` declared nothing for the companion. `patch-android.js` now adds `<package android:name="com.smartglasses.companion" />` to the existing `<queries>` block, so Android 11+ doesn't hide that app from this one and the broadcast can reach it. Naming the one package keeps the app from asking to see every installed app. Checked only by a compile-only Android run (53180047813), not yet on a phone with the companion app.
- **The sender's identity shared on Android 14+ (commit `6382658`, on `updates`, the owner's request).** On Android 14 and later the broadcast is sent with `BroadcastOptions.setShareIdentityEnabled(true)`, so the glasses app can check that the counts came from this app before showing them. Older Android has no such option and uses a plain `sendBroadcast`. **Trade-off:** on Android 13 and earlier the companion app can't check the sender this way. Checked only by a compile-only Android run (53182356796), not yet on a phone with the companion app.
- **Counts only.** The owner asked for only the counts: no LPNs, delivery details or names. `gcSend()` builds the extras from `typeCounts()` alone, and the offline check fails if an LPN prefix (VLT, QUB, RBY, RUN) appears in anything sent. **Trade-off:** the companion app can't show which pallet was last scanned, as the notification does.
- **The app's own totals.** `total` and `counts` come from `typeCounts()`, so FSDU and refused pallets are left out, matching the screen, the exports and the spoken totals; types with no pallets are left out of `counts`. **Trade-off:** the glasses' total can be lower than the number of pallets that came off the trailer (the "n of x expected" line counts every pallet).
- **Only when the pallets change.** The wrapped `save()` compares a signature of the pallet list (LPN, type, FSDU, refused, damage, description) with the last one, so typing in the delivery boxes, which also saves, sends nothing. An edit that doesn't change any count (a damage mark or a description) still sends, because it is a change to a pallet; the counts are the same as before.
- **Finished recognised from Saved deliveries.** The shim has no hook into `newDelivery()`, so it treats a save that empties the log as "finished" when the newest saved delivery holds exactly the pallets that were just cleared, which is what Start new delivery does. This keeps the site's code unchanged. **Trade-off:** emptying the log any other way sends an empty count (total 0) with `finished` false.
- **Silent when there are no glasses.** If the companion app isn't installed the broadcast simply reaches no one; any exception is caught, and the call always resolves, so nothing is shown and nothing is logged as an error. The page ignores the result. **Trade-off:** the app never knows whether the glasses received anything, so there is nothing to show when it doesn't work.
- **Off by default, beside the notification.** Most people have no glasses. It sits under **Notifications** with the Delivery progress notification, only with the pallet log on, and is independent of it. Its detail line says "smart-glasses companion app", unlike the notification (whose text was kept free of any mention of glasses in `75f1998`), because this switch only does anything with that app.
