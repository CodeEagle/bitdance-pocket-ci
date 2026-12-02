# BitDance Pocket CI — Public Build, Native Client Packager & Conformance Runner

Public GitHub Actions build, typecheck, strict Pocket AST lint, dual-oracle conformance verification, and cross-platform native client release pipeline for the private source repository `CodeEagle/bitdance-pocket`.

## Pipeline Jobs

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
