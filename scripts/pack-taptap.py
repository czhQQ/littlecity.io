"""Package the native TapTap build with the official converter's ZIP stage."""

import argparse
import hashlib
import io
import json
import os
from pathlib import Path
import runpy
import shutil
import tempfile
from urllib.request import urlopen
import zipfile


ROOT = Path(__file__).resolve().parents[1]
# The 1.2.2 download from https://developer.taptap.cn/minigameapidoc/dev/engine/Cocos-Laya-Egret/
PLUGIN_URL = "https://app-res.tapimg.com/file/2026-04-14/67e7d94f5e586596dab061816d1c509d.zip"
PLUGIN_HASH = "6b8a9a3cc62b6c54cefab397097babb771d9d99f90442cddff06310a4c9ed73f"
PACKER_PATH = "taptap-minigame-tools/converter/wx_converter.py"
PACKER_HASH = "5ef0f79c5b12c701916be839ebde454806dba2d510384790864917be4a1c9aa1"


def official_packer(cache):
    module = cache / f"wx_converter-{PACKER_HASH[:12]}.py"
    if not module.is_file() or hashlib.sha256(module.read_bytes()).hexdigest() != PACKER_HASH:
        cache.mkdir(parents=True, exist_ok=True)
        with urlopen(PLUGIN_URL, timeout=60) as response:
            data = response.read()
        if hashlib.sha256(data).hexdigest() != PLUGIN_HASH:
            raise ValueError("Unexpected TapTap plugin checksum")
        with zipfile.ZipFile(io.BytesIO(data)) as plugin:
            source = plugin.read(PACKER_PATH)
        if hashlib.sha256(source).hexdigest() != PACKER_HASH:
            raise ValueError("Unexpected TapTap packer checksum")
        with tempfile.TemporaryDirectory(dir=cache) as temp:
            verified = Path(temp) / module.name
            verified.write_bytes(source)
            verified.replace(module)
    return runpy.run_path(str(module))["pack_game"]


def build_archive(game):
    for name in ("game.js", "game.json", "project.config.json"):
        if not (game / name).is_file():
            raise FileNotFoundError(f"Missing {game / name}. Build the TapTap game first.")

    config = json.loads((game / "game.json").read_text(encoding="utf-8"))
    if config.get("subPackages") or config.get("subpackages"):
        raise ValueError("This build expects a single TapTap game package")
    cache = Path(os.environ.get("TAPTAP_PACK_CACHE", ROOT / "node_modules/.cache/taptap-pack"))
    pack_game = official_packer(cache)
    output = game.parent / "game.zip"
    # The official function writes to its input's parent. Stage it so a failed
    # pack or verification leaves the previous complete archive available.
    with tempfile.TemporaryDirectory(dir=game.parent) as temp:
        snapshot = Path(temp) / "game"
        shutil.copytree(game, snapshot)
        pack_game(snapshot, config, False)
        packed = snapshot.parent / "game.zip"
        if packed.stat().st_size > 4 * 1024 * 1024:
            raise ValueError("The TapTap startup package exceeds 4 MiB")
        expected = {p.relative_to(snapshot).as_posix(): p for p in snapshot.rglob("*") if p.is_file()}
        with zipfile.ZipFile(packed) as archive:
            names = archive.namelist()
            if len(names) != len(expected) or set(names) != expected.keys():
                raise ValueError("ZIP contents differ from the game directory")
            for name, path in expected.items():
                if archive.read(name) != path.read_bytes():
                    raise ValueError(f"ZIP data mismatch: {name}")
        packed.replace(output)
    print(f"Verified {output} ({len(expected)} files, {output.stat().st_size:,} bytes)")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("game", nargs="?", type=Path, default=ROOT / "taptap-dist/game")
    build_archive(parser.parse_args().game.resolve())
