# BitDance Pocket CI — Public Build & Conformance Runner

Public GitHub Actions build, typecheck, strict Pocket AST lint, conformance test, and artifact packaging pipeline for the private source repository `CodeEagle/bitdance-pocket`.

## Architecture

- **Private Source Repository**: `CodeEagle/bitdance-pocket` (hosts 100% of the TypeScript/TSX Guest source, PXCX codec, GML WELL512 runtime, 662+ `Node_*` constructors across 41 categories, and `.pxc` conformance fixtures).
- **Public Build & Test Repository**: `CodeEagle/bitdance-pocket-ci` (executes remote CI/CD workflows with zero source code exposure on public runners).
- **SDK Toolchain**: [PocketFlutter/pocket-releases](https://github.com/PocketFlutter/pocket-releases) (`install_studio.mjs` standalone installer -> `check` -> `lint --strict` -> `build` (`app.qjbc` + `app.pak`) -> `build:web`).
- **Upstream Baseline**: [Ttanasart-pt/Pixel-Composer](https://github.com/Ttanasart-pt/Pixel-Composer) @ [`5d1c8539e995fc12d227e64b4cb8b7bc6d6f0971`](https://github.com/Ttanasart-pt/Pixel-Composer/commit/5d1c8539e995fc12d227e64b4cb8b7bc6d6f0971) (`1.21.9.210`, `SAVE_VERSION = 121092`).

## Pipeline Stages

1. **`bootstrap-private-sync` (`ubuntu-24.04`)**: Verifies SSH deploy-key connectivity (`PRIVATE_REPO_DEPLOY_KEY`) to `CodeEagle/bitdance-pocket` and synchronizes bootstrap bundles when present.
2. **`conformance-ubuntu` (`ubuntu-24.04`, Node 24)**: Runs Guest file compliance (`<= 1,000` lines/file, zero DOM/Node globals) and the full end-to-end Pixel Composer conformance suite (`PXCX` binary container, real `.pxc` sample projects, `WELL512a` PRNG, 662+ node catalog, 4-mode array broadcasting, POT nearest-neighbor `PocketRasterSurface` tiling, and `PNG-32`/`GIF89a`/`SpriteSheet`/`BMP-32`/`ASCII` encoders).
3. **`pocket-build-macos` (`macos-15` `darwin-arm64`, Node 24)**: Installs the official standalone Pocket SDK from [PocketFlutter/pocket-releases](https://github.com/PocketFlutter/pocket-releases), runs `npm run check` (`tsc --noEmit` + Pocket convention checks), `npm run lint` (`--strict`), `npm test`, `npm run build` (`build/pocket/app.qjbc` + `build/pocket/app.pak`), and `npm run build:web` (`build/web/`), then uploads `bitdance-pocket-release-bundle`.
