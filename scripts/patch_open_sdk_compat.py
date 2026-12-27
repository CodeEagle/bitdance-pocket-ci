#!/usr/bin/env python3
"""Idempotent compatibility patcher for PocketFlutter/pocket-open-sdk in CI.

Fixes two upstream host SDK build incompatibilities on modern Xcode (Swift 6)
and Flutter/AGP (Java 17):
  1. iOS/macOS `PocketNativeAbiRetainer.swift`: removes duplicate `@_silgen_name`
     declarations (and matching `abiTable` entries) for C ABI symbols already
     declared with typed signatures in sibling `.swift` files (such as
     `PocketExternalTexturePlugin.swift`'s `pocket_threert_gpu_*` functions),
     preventing Xcode Swift 6 `Function type mismatch` errors in Release WMO.
  2. Android `sdk/packages/pocket_flutter/android/build.gradle(.kts)`: aligns
     both Java `compileOptions` and Kotlin `kotlinOptions.jvmTarget` /
     `compilerOptions.jvmTarget` to JVM 17 so `:pocket_flutter:compileReleaseKotlin`
     never mismatches `compileReleaseJavaWithJavac (17)`.
"""

from __future__ import annotations

import argparse
import os
import re
import sys
from pathlib import Path


SILGEN_DECL_RE = re.compile(r'@_silgen_name\("([^"]+)"\)')


def collect_sibling_silgen_symbols(retainer_path: Path) -> set[str]:
    """Return C symbol names declared via @_silgen_name in sibling .swift files."""
    symbols: set[str] = set()
    parent = retainer_path.parent
    if not parent.is_dir():
        return symbols
    for sibling in sorted(parent.glob("*.swift")):
        if sibling.name == retainer_path.name:
            continue
        text = sibling.read_text(encoding="utf-8")
        for match in SILGEN_DECL_RE.finditer(text):
            symbols.add(match.group(1))
    return symbols


def patch_swift_retainer(retainer_path: Path) -> bool:
    """Prune conflicting @_silgen_name declarations & abiTable entries."""
    sibling_syms = collect_sibling_silgen_symbols(retainer_path)
    if not sibling_syms:
        return False

    orig = retainer_path.read_text(encoding="utf-8")
    out_lines: list[str] = []
    removed: list[str] = []

    for line in orig.splitlines(keepends=True):
        drop_sym = None
        for sym in sibling_syms:
            if (
                f'@_silgen_name("{sym}")' in line
                or f'_sym_{sym}' in line
                or f'"{sym}"' in line
            ):
                if (
                    "@_silgen_name(" in line
                    or "_sym_" in line
                    or "unsafeBitCast(" in line
                ):
                    drop_sym = sym
                    break
        if drop_sym is not None:
            removed.append(drop_sym)
            continue
        out_lines.append(line)

    updated = "".join(out_lines)
    if updated != orig:
        retainer_path.write_text(updated, encoding="utf-8")
        unique_removed = sorted(set(removed))
        print(
            f"[patch_open_sdk_compat] Patched {retainer_path}: "
            f"removed {len(unique_removed)} conflicting Swift 6 @_silgen_name symbol(s): "
            f"{', '.join(unique_removed)}"
        )
        return True
    return False


def patch_android_gradle(gradle_path: Path) -> bool:
    """Align Java compileOptions and Kotlin jvmTarget to JVM 17."""
    orig = gradle_path.read_text(encoding="utf-8")
    txt = orig

    # Align JavaVersion.VERSION_11 (or 1_8 / 8) -> JavaVersion.VERSION_17
    txt = re.sub(
        r"JavaVersion\.VERSION_(?:1_8|8|11)\b",
        "JavaVersion.VERSION_17",
        txt,
    )

    # Align Groovy `jvmTarget = '11'` or `"11"` or `jvmTarget '11'` -> `'17'`
    txt = re.sub(
        r"""(jvmTarget\s*=?\s*['"])(?:1\.8|8|11)(['"])""",
        r"\g<1>17\g<2>",
        txt,
    )

    # Align Kotlin DSL `JvmTarget.JVM_11` / `JVM_1_8` / `JVM_8` -> `JvmTarget.JVM_17`
    txt = re.sub(
        r"\bJvmTarget\.JVM_(?:1_8|8|11)\b",
        "JvmTarget.JVM_17",
        txt,
    )

    # Align `JavaVersion.VERSION_17.toString()` if jvmTarget block was missing
    if "kotlinOptions" not in txt and "compilerOptions" not in txt and "android {" in txt:
        if gradle_path.suffix == ".kts":
            block = (
                "\n    kotlin {\n"
                "        compilerOptions {\n"
                "            jvmTarget.set(org.jetbrains.kotlin.gradle.dsl.JvmTarget.JVM_17)\n"
                "        }\n"
                "    }\n"
            )
        else:
            block = (
                "\n    kotlinOptions {\n"
                "        jvmTarget = '17'\n"
                "    }\n"
            )
        txt = txt.replace("android {", "android {" + block, 1)

    if txt != orig:
        gradle_path.write_text(txt, encoding="utf-8")
        print(f"[patch_open_sdk_compat] Aligned JVM 17 Java/Kotlin target in {gradle_path}")
        return True
    return False


def patch_open_sdk(sdk_dir: Path) -> int:
    pf_dir = sdk_dir / "sdk" / "packages" / "pocket_flutter"
    if not pf_dir.is_dir():
        print(f"[patch_open_sdk_compat] ERROR: pocket_flutter not found under {sdk_dir}", file=sys.stderr)
        return 1

    patched_count = 0
    for platform in ("ios", "macos"):
        plat_dir = pf_dir / platform
        if not plat_dir.is_dir():
            continue
        for retainer in sorted(plat_dir.rglob("PocketNativeAbiRetainer.swift")):
            if patch_swift_retainer(retainer):
                patched_count += 1

    for gradle_name in ("build.gradle", "build.gradle.kts"):
        gradle_path = pf_dir / "android" / gradle_name
        if gradle_path.is_file():
            if patch_android_gradle(gradle_path):
                patched_count += 1

    print(f"[patch_open_sdk_compat] Completed (files updated: {patched_count})")
    return 0


def main() -> int:
    parser = argparse.ArgumentParser(description="Patch PocketFlutter/pocket-open-sdk CI compatibility.")
    parser.add_argument(
        "--sdk-dir",
        default=os.environ.get("POCKET_OPEN_SDK_DIR", "pocket-open-sdk"),
        help="Path to checked-out PocketFlutter/pocket-open-sdk directory",
    )
    args = parser.parse_args()
    return patch_open_sdk(Path(args.sdk_dir).resolve())


if __name__ == "__main__":
    raise SystemExit(main())
