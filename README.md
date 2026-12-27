# BitDance Pocket CI — Public Build, Native Client Packager & Acceptance Dashboard

**Live 6-Platform Acceptance Dashboard (GitHub Pages)**: [https://codeeagle.github.io/bitdance-pocket-ci/](https://codeeagle.github.io/bitdance-pocket-ci/) | **Workflow**: [`.github/workflows/acceptance-dashboard.yml`](.github/workflows/acceptance-dashboard.yml)

Public GitHub Actions build, typecheck, strict Pocket AST lint, dual-oracle conformance verification, full-platform `pocket_probe` acceptance matrix, and cross-platform native client release pipeline for the private source repository `CodeEagle/bitdance-pocket`.

## Full-Platform Acceptance & Visual Dashboard (`acceptance-dashboard.yml`)

1. **`probe-windows-x64` (`windows-latest`)**: Native Windows `pocket_probe` across all 5 Studio routes and 5 viewports (`1440x900`, `1280x800`, `820x1180`, `390x844`, `844x390`), capturing PNG screenshots and performance telemetry.
2. **`probe-macos-ios-arm64` (`macos-15` Apple Silicon)**: Native macOS arm64 `pocket_probe`, native macOS `.app` C-ABI verification, and iOS `arm64` `Runner.app` build + Swift 6 ABI retainer verification with `390x844` / `844x390` mobile probes.
3. **`probe-linux-conformance` (`ubuntu-24.04`)**: Pocket AST compliance, manifest sync gate, unit tests, and 163-project (`113` Classic + `50` New v1.22) Pixel-Composer Dual-Oracle Conformance & Visual Regression triptychs.
4. **`probe-web-wasm` (`ubuntu-24.04` + Playwright Headless Chromium)**: Real WebGL/SwiftShader browser verification across desktop & mobile viewports, 5 Studio routes, rAF FPS telemetry, and `0 console/page error` gate.
5. **`probe-android-arm64` (`ubuntu-24.04`)**: Stripped `arm64-v8a` Release APK build (Kotlin JVM 17 aligned), `libpocket_engine.so` JNI symbol check, embedded `app.qjbc`/`app.pak` SHA-256 verification, and mobile touch-safe-area baseline.
6. **`aggregate-and-deploy-gh-pages`**: Aggregates all 6 sanitized platform bundles via `scripts/build_acceptance_dashboard.mjs`, enforces the strict public extension whitelist (`.html`, `.css`, `.js`, `.json`, `.png`, `.webp`, `.svg`, `.md`), preserves `/history/<run_id_or_tag>/` snapshots, and publishes to GitHub Pages.

## Pipeline Jobs (`ci.yml`)

1. **`conformance-ubuntu` (`ubuntu-24.04`, Node 24)**:
   - Verifies Pocket Guest compliance (`<= 1,000` lines/file, zero DOM/Node globals, strict relative `.ts`/`.tsx` extensions).
   - Runs full conformance & Wave 1–9 suites plus 113-project Showcase Oracle A baseline (`oracle-a` branch).
2. **`pocket-build-macos` (`macos-15` `arm64`, Node 24 + Flutter Stable)**:
   - Aligns [PocketFlutter/pocket-releases](https://github.com/PocketFlutter/pocket-releases) and [PocketFlutter/pocket-open-sdk](https://github.com/PocketFlutter/pocket-open-sdk) QuickJS `BYTECODE_ABI`.
   - Executes `check`, `lint --strict`, `test`, `build:mobile`, `build:web`, `flutter pub get`, and `flutter analyze --no-fatal-infos`.
   - Builds, C-ABI verifies, and ad-hoc signs **`Pixel Composer Pocket.app`** (`PixelComposerPocket-macos-arm64.dmg` & `.zip`), builds iOS `arm64` **`Runner.app`** (`PixelComposerPocket-ios-arm64-unsigned.app.zip`), and wipes private source before uploading artifacts.
3. **`native-android-ubuntu` (`ubuntu-24.04`, Java 17 + Flutter Stable)**:
   - Builds stripped `arm64-v8a` **`PixelComposerPocket-android-arm64.apk`** with R8 shrinking and wipes private source before artifact upload.
4. **`publish-native-release` (`ubuntu-24.04`, zero private source checkout)**:
   - Publishes verified binary installers + `.sha256` digests to GitHub Release `v1.21.9-latest` (`releases/latest`).
