#!/usr/bin/env python3
"""Package the Firefox add-on into AMO-ready .zip and .xpi archives."""

from __future__ import annotations

import argparse
from html.parser import HTMLParser
import json
import os
from pathlib import Path, PurePosixPath
import re
import shutil
import subprocess
import sys
import zipfile

ROOT = Path(os.path.abspath(__file__)).parent.parent
DIST_DIR = ROOT / "dist"
RUNTIME_DIRS = ("icons", "lib", "popup")
RUNTIME_FILES = ("manifest.json", "background.js")
IGNORED_NAMES = {".DS_Store", "Thumbs.db", "__pycache__"}
VERSION_RE = re.compile(r"^\d+(\.\d+){0,3}$")


class HtmlAssetParser(HTMLParser):
    def __init__(self) -> None:
        super().__init__()
        self.refs: list[str] = []

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        attr_map = dict(attrs)
        if tag == "script" and attr_map.get("src"):
            self.refs.append(attr_map["src"])
        elif tag == "link" and attr_map.get("href"):
            self.refs.append(attr_map["href"])
        elif tag == "img" and attr_map.get("src"):
            self.refs.append(attr_map["src"])


def slugify(name: str) -> str:
    slug = re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")
    return slug or "firefox-addon"


def validate_manifest() -> dict:
    manifest_path = ROOT / "manifest.json"
    if not manifest_path.is_file():
        raise SystemExit("ERROR: manifest.json not found at repository root.")

    try:
        manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    except json.JSONDecodeError as exc:
        raise SystemExit(f"ERROR: manifest.json is not valid JSON: {exc}") from exc

    if manifest.get("manifest_version") != 3:
        raise SystemExit("ERROR: manifest_version must be 3.")

    for key in ("name", "version", "description"):
        val = manifest.get(key)
        if not isinstance(val, str) or not val.strip():
            raise SystemExit(f"ERROR: manifest.json is missing required '{key}'.")

    version = manifest["version"]
    if not VERSION_RE.match(version):
        raise SystemExit(f"ERROR: invalid Firefox version '{version}'.")

    gecko = manifest.get("browser_specific_settings", {}).get("gecko", {})
    if not gecko.get("id"):
        raise SystemExit("ERROR: browser_specific_settings.gecko.id is required.")

    dcp = gecko.get("data_collection_permissions", {})
    if not isinstance(dcp.get("required"), list) or not dcp["required"]:
        raise SystemExit(
            "ERROR: browser_specific_settings.gecko.data_collection_permissions.required "
            "is required for addons.mozilla.org submission."
        )

    referenced: list[str] = []
    icons = manifest.get("icons", {})
    if isinstance(icons, dict):
        referenced.extend(icons.values())

    action = manifest.get("action", {})
    if isinstance(action, dict):
        if isinstance(action.get("default_popup"), str):
            referenced.append(action["default_popup"])
        default_icon = action.get("default_icon")
        if isinstance(default_icon, str):
            referenced.append(default_icon)
        elif isinstance(default_icon, dict):
            referenced.extend(default_icon.values())

    bg = manifest.get("background", {})
    if isinstance(bg, dict) and isinstance(bg.get("scripts"), list):
        referenced.extend(bg["scripts"])

    for rel in referenced:
        target = Path(os.path.abspath(ROOT / rel))
        if not target.is_file():
            raise SystemExit(f"ERROR: manifest references missing file '{rel}'.")

    popup_rel = action.get("default_popup") if isinstance(action, dict) else None
    if popup_rel:
        popup_path = ROOT / popup_rel
        parser = HtmlAssetParser()
        parser.feed(popup_path.read_text(encoding="utf-8"))
        for ref in parser.refs:
            if "://" in ref or ref.startswith("data:"):
                continue
            resolved = Path(os.path.abspath(popup_path.parent / ref))
            if not resolved.is_file():
                raise SystemExit(
                    f"ERROR: {popup_rel} references missing local asset '{ref}'."
                )

    return manifest


def collect_runtime_files() -> list[tuple[Path, PurePosixPath]]:
    files: list[tuple[Path, PurePosixPath]] = []

    for rel_name in RUNTIME_FILES:
        src = ROOT / rel_name
        if not src.is_file():
            raise SystemExit(f"ERROR: required runtime file '{rel_name}' is missing.")
        files.append((src, PurePosixPath(rel_name)))

    for dir_name in RUNTIME_DIRS:
        dir_path = ROOT / dir_name
        if not dir_path.is_dir():
            raise SystemExit(f"ERROR: required directory '{dir_name}' is missing.")
        for path in sorted(dir_path.rglob("*")):
            if path.is_dir():
                continue
            if any(part in IGNORED_NAMES or part.startswith(".") for part in path.parts):
                continue
            rel = path.relative_to(ROOT)
            files.append((path, PurePosixPath(*rel.parts)))

    return files


def run_tests() -> None:
    node = shutil.which("node")
    if not node:
        print("WARNING: Node.js not found; skipping unit tests.")
        return
    test_file = ROOT / "tests" / "tab_store.test.js"
    if not test_file.is_file():
        return

    print("Running unit tests...")
    proc = subprocess.run(
        [
            node,
            "--preserve-symlinks",
            "--preserve-symlinks-main",
            "--test",
            str(test_file.relative_to(ROOT)),
        ],
        cwd=ROOT,
        check=False,
    )
    if proc.returncode != 0:
        raise SystemExit(proc.returncode)


def build_archives(manifest: dict, files: list[tuple[Path, PurePosixPath]]) -> tuple[Path, Path]:
    DIST_DIR.mkdir(parents=True, exist_ok=True)
    base_name = f"{slugify(manifest['name'])}-{manifest['version']}"
    zip_path = DIST_DIR / f"{base_name}.zip"
    xpi_path = DIST_DIR / f"{base_name}.xpi"

    if zip_path.exists():
        zip_path.unlink()
    with zipfile.ZipFile(zip_path, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=9) as zf:
        for src, arcname in files:
            zf.write(src, arcname.as_posix())

    # Verify archive integrity and structure
    with zipfile.ZipFile(zip_path, "r") as zf:
        bad = zf.testzip()
        if bad is not None:
            raise SystemExit(f"ERROR: corrupted archive entry '{bad}'.")
        names = zf.namelist()
        if "manifest.json" not in names:
            raise SystemExit("ERROR: manifest.json is missing from archive root.")
        if any("\\" in n for n in names):
            raise SystemExit("ERROR: archive contains Windows backslash separators.")

    if xpi_path.exists():
        xpi_path.unlink()
    xpi_path.write_bytes(zip_path.read_bytes())
    return zip_path, xpi_path


def main() -> int:
    parser = argparse.ArgumentParser(description="Build Firefox add-on package for AMO.")
    parser.add_argument(
        "--skip-tests",
        action="store_true",
        help="Skip running Node.js unit tests before packaging.",
    )
    args = parser.parse_args()

    manifest = validate_manifest()
    if not args.skip_tests:
        run_tests()

    files = collect_runtime_files()
    zip_path, xpi_path = build_archives(manifest, files)

    print("\nPackaged files:")
    for _, arc in files:
        print(f"  - {arc.as_posix()}")

    print("\nBuild complete:")
    print(f"  AMO upload (.zip): {zip_path.relative_to(ROOT)} ({zip_path.stat().st_size:,} bytes)")
    print(f"  Extension  (.xpi): {xpi_path.relative_to(ROOT)} ({xpi_path.stat().st_size:,} bytes)")
    print(
        f"\nNote: Add-on ID is '{manifest['browser_specific_settings']['gecko']['id']}'. "
        "Before publishing publicly on addons.mozilla.org, make sure this ID is unique to you."
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
