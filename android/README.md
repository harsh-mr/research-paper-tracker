# Quanta Feed Android (`com.quantafeed.app`)

Ultra-lightweight Kotlin Android app wrapping [`https://papers.quantafeed.com/`](https://papers.quantafeed.com/) with zero third-party UI framework bloat (pure Android Platform SDK + Kotlin stdlib).

## Highlights

- **Tiny footprint:** Release APK with R8 minification & resource shrinking is under ~200 KB.
- **Native feel:**
  - Branded Archival Stone & Signal Vermilion adaptive launcher icon + Android 12+ Splash Screen.
  - Edge-to-edge layout with status & navigation bar colors live-synced to Quanta Feed's Light (`#ffffff`) and Dark (`#15171a`) themes.
  - External links (arXiv PDFs, GitHub repos, Hugging Face) open in theme-tinted **Chrome Custom Tabs** so one back tap returns to your exact paper card.
  - Smart **Android Back** gesture closes active modals, Go Deeper drawers, figure lightboxes, and detail panes before navigating back or confirming exit.
  - Native **Share sheet**, reliable **ClipboardManager** fallback, `<input type="file">` picker for `.bib`/`.json` import, and scoped-storage Downloads export for `.json` backups & `.bib` files.
  - Branded **offline fallback screen** with automatic reconnect when connectivity returns.
  - Deep links for `https://papers.quantafeed.com/#feed/<arxivId>`.

## Building

Requires JDK 17+ and Android SDK 35 (`ANDROID_HOME` set).

```bash
cd android

# Debug APK (applicationId: com.quantafeed.app.debug)
./gradlew assembleDebug

# Minified Release APK (applicationId: com.quantafeed.app)
./gradlew assembleRelease

# Play Store App Bundle (.aab)
./gradlew bundleRelease
```

### Signing a Play Store Release

Set these environment variables before running `./gradlew bundleRelease` or `./gradlew assembleRelease`:

```bash
export QUANTA_STORE_FILE=/path/to/quantafeed-upload.jks
export QUANTA_STORE_PASSWORD=...
export QUANTA_KEY_ALIAS=...
export QUANTA_KEY_PASSWORD=...
```

Without those variables, `assembleRelease` signs with the local debug keystore so you can sideload and test the minified release APK immediately.
