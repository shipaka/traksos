# Catalog and remaining system UI pass — 2026-12-04
- All ten TruckSystem types now have individually drawn symbols; unknown block uses a question mark rather than a known system icon.
- Equal height history/settings tiles; safe drawing and IME padding in full-screen module picker.
- Module photos use existing exact-model resource mapping, not substitute component photos. Missing photos use a labelled symbol and no claim that a photo is present.
- Part lookup results use cards and readable part-number hierarchy; empty lookup uses explicit state. Downloaded repair lookup uses shared progress line and empty state.
- Debug CI prepares reference photographs separately; APK contents/quality not verified by this patch. No new photographic assets claimed. Device tests remain mandatory, especially keyboard/insets, font scale, photo visibility and scrolling.
