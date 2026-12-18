/*
  LPN Pallet Log: site settings for everyone who uses this copy of the app.

  features: true shows a feature, false hides it.
  testing:  true adds a note to that feature saying it is still being tested,
            so people check its results and report problems.

  Edit only the true/false values. Keep the commas and quotes as they are.
  Phones pick up a change the next time they open the app online.
  If this file is missing or has a mistake, every feature is shown and no notes appear.
*/
window.LPN_CONFIG = {
  features: {
    palletLog: false,      // the pallet log: Delivery, the LPN box and scanning, the log, Export, Start new delivery and Saved deliveries. Off leaves only the Manifest check
    report: false,         // Report a problem button, and the report links in Settings, the Guide and the Manifest check
    manifestCheck: true,   // the whole Manifest check section
    manifestPhotos: true,  // reading manifests, printed logs and printed LPNs on labels from photos (PDFs and typing still work)
    liveScan: true,        // Live scan with the camera
    scanByPhoto: true,     // Scan by photo (opens the camera and reads the barcode; offers Read the printed LPN when photoUpload and manifestPhotos are on)
    photoUpload: true,     // Upload photo (choose one or more photos already taken; reads the printed LPN when there is no barcode, if manifestPhotos is on; also needed for Read the printed LPN)
    torch: true,           // Torch button in Live scan (only on phones that allow it)
    damage: true,          // marking a pallet as damaged
    refused: true,         // marking a pallet as refused (sent back with the driver)
    noLpn: true,           // No LPN button, for pallets that arrive without an LPN
    fppDesc: true,         // description box for FPP pallets, to say what is on them (e.g. kitchen roll)
    palletDesc: true,      // tap any pallet (BB, FMCG, FPP or Mixed) to add a description; it only opens by itself for FPP pallets and No LPN
    shareMissing: true,    // Share missing list in the Manifest check results
    findLpn: true,         // Find an LPN in Saved deliveries
    shareApp: true,        // Share this app (QR code) in Settings
    welcome: true,         // the welcome card on someone's first visit
    whatsNew: true,        // the card after an update saying what's new
    exportReminder: true,  // reminder when a delivery from an earlier day was never exported
    twoPhones: true,       // Share log: send this log's pallets to another person's phone with QR codes, e.g. when two people unload one trailer
    tallySheet: true,      // Blank tally sheet, a paper sheet to fill in by hand: in the Export menu (in the Manifest check's step 1 when palletLog is off)
    apkDownload: true,     // Download the Android app (the APK on the public "Android app" release) in Settings
    newLook: true          // the redesigned look: graphite and paper colours that follow the phone, and the IBM Plex Sans font. Off keeps the navy look
  },
  testing: {
    palletLog: false,
    report: false,
    manifestCheck: true,
    manifestPhotos: false,
    liveScan: false,
    scanByPhoto: false,
    photoUpload: false,
    torch: false,
    damage: false,
    refused: false,
    noLpn: false,
    fppDesc: false,
    palletDesc: false,
    shareMissing: false,
    findLpn: false,
    shareApp: false,
    exportReminder: false,
    twoPhones: false,
    tallySheet: false,
    apkDownload: false,
    newLook: true
  }
};
