/* Android app only (build-www.js puts it in the page's head, after boot.js). The page is drawn in two goes: first the
   website's layout in the default navy, then (at the end of the page) the app's own colours and the Android layout
   (redesign.js). Without this, opening the app could show the website's layout, or navy on a phone in light mode, for
   a moment. So the page stays hidden (still laid out, so sizes are right) on the colour it will open with, until
   redesign.js has finished and calls LPN_APK_SHOW. A failsafe shows it after 3 seconds whatever happens. */
(function () {
  try {
    var h = document.documentElement, S = window.LpnStore;
    var get = function (k) { try { var v = S && typeof S.get === "function" ? S.get(k) : window.localStorage.getItem(k); return v == null ? null : v; } catch (e) { return null; } };
    var t = null; try { t = JSON.parse(get("lpntheme") || "null"); } catch (e) {}
    // As panels.js's themeNow(): Follow phone gives navy in dark mode and light in light mode. The first open after the
    // update that turned Follow phone on (android.js followOnce) follows too, while the colours are the standard ones.
    var first = !get("lpnapkfollow1"), hex = /^#[0-9a-f]{6}$/i;
    // The new look (config.js newLook) uses graphite and paper; the old look navy and a light grey.
    var nl = !(window.LPN_CONFIG && window.LPN_CONFIG.features && window.LPN_CONFIG.features.newLook === false);
    var D = nl ? "#111315" : "#0c1830", LT = nl ? "#f6f5f2" : "#eef1f6";
    var tb = t ? String(t.bg).toLowerCase() : "", ta = t ? String(t.ac).toLowerCase() : "";
    var std = !t || (tb === "#0c1830" && ta === "#ff8a2a") || (tb === "#111315" && ta === "#ff8a1f");
    var follow = (t && t.follow === true) || (first && std);
    var light = window.matchMedia && window.matchMedia("(prefers-color-scheme: light)").matches;
    var bg = follow ? (light ? LT : D) : (t && hex.test(t.bg) ? t.bg : D);
    var st = document.createElement("style"); st.id = "apkBoot";
    st.textContent = "html.apkboot{background:" + bg + "}html.apkboot body{visibility:hidden}";
    document.head.appendChild(st);
    h.classList.add("apkboot");
    var shown = false;
    window.LPN_APK_SHOW = function () { if (shown) return; shown = true; h.classList.remove("apkboot"); };
    setTimeout(window.LPN_APK_SHOW, 3000);
  } catch (e) { document.documentElement.classList.remove("apkboot"); }
})();
