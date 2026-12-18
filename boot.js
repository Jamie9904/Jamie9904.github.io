/* Runs in the page's head, straight after config.js and before anything is drawn. It marks each feature switched off in
   config.js on <html> (class "nf-<name>", for example nf-palletLog), so styles.css hides those parts from the first
   frame. Without it, the whole page showed for a moment until panels.js (at the end of the page) hid them.
   panels.js's applySite() still does the real switching off as before; this only stops the flash.
   A config.js with a mistake leaves LPN_CONFIG unset, so nothing is marked and everything shows, as the app does then.
   (The page's security policy allows no inline scripts, so this is its own file.) */
(function () {
  try {
    var f = (window.LPN_CONFIG && window.LPN_CONFIG.features) || {}, h = document.documentElement;
    for (var k in f) {
      if (Object.prototype.hasOwnProperty.call(f, k) && f[k] === false && /^[A-Za-z]+$/.test(k)) h.classList.add("nf-" + k);
    }
    // Only the Manifest check left: it is the whole page, open from the start (as applySite sets it).
    if (f.palletLog === false && f.manifestCheck !== false) h.classList.add("cmponly");
    // The new look (graphite and paper, IBM Plex Sans): on unless config.js switches it off, like every feature.
    if (f.newLook !== false) h.classList.add("nl");
  } catch (e) {}
})();
