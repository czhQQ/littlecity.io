"""Refresh the checked-in offline TapTap media from the original guide and piano assets."""
import argparse
import subprocess
from pathlib import Path

from PIL import Image


ROOT = Path(__file__).resolve().parents[1]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--ffmpeg", default="ffmpeg", help="path to an FFmpeg executable")
    args = parser.parse_args()
    output = ROOT / "taptap/media"
    (output / "guide").mkdir(parents=True, exist_ok=True)
    (output / "music").mkdir(parents=True, exist_ok=True)
    for source in sorted((ROOT / "public/guide").glob("*.webp")):
        with Image.open(source) as image:
            # The guide displays these at up to 240 logical pixels wide.
            image.thumbnail((240, 180), Image.Resampling.LANCZOS)
            image.save(output / "guide" / source.name, "WEBP", quality=57, alpha_quality=65, method=6)
    for source in sorted((ROOT / "public/music").glob("*.mp3")):
        subprocess.run([
            args.ffmpeg, "-nostdin", "-hide_banner", "-loglevel", "error", "-y",
            "-i", str(source), "-map_metadata", "-1", "-af", "volume=-2.3dB", "-ac", "1", "-ar", "22050",
            "-c:a", "libmp3lame", "-b:a", "32k", str(output / "music" / source.name),
        ], check=True)


if __name__ == "__main__":
    main()
