"""Regenerate Sulyap launcher/splash/touch icons from the shared SVG mark.

Run from any directory with Python 3, Pillow and Inkscape installed.
This is a design-time utility; none is required by the app at runtime.
"""
from pathlib import Path
from tempfile import TemporaryDirectory
import copy
import subprocess
import shutil
import xml.etree.ElementTree as ET
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parents[1]
ANDROID = ROOT / "android/app/src/main/res"
IOS = ROOT / "ios/App/App/Assets.xcassets"
MARK = ROOT / "public/images/sulyap-mark.svg"
BG = "#315C87"
SPLASH_BG = "#F3F7FB"
NS = "{http://www.w3.org/2000/svg}"
ET.register_namespace("", NS[1:-1])
RESAMPLE = Image.Resampling.LANCZOS


def raster(svg, size, directory, name):
    source = directory / f"{name}.svg"
    dest = directory / f"{name}.png"
    ET.ElementTree(svg).write(source, encoding="unicode")
    subprocess.run(
        ["inkscape", str(source), f"--export-filename={dest}",
         f"--export-width={size}", f"--export-height={size}"],
        check=True, stdout=subprocess.DEVNULL,
    )
    return Image.open(dest).convert("RGBA")


def save(image, dest):
    image.save(dest, optimize=True)


def main():
    shutil.copyfile(MARK, ROOT / "public/favicon.svg")
    tile = ET.parse(MARK).getroot()
    square = copy.deepcopy(tile)
    square.find(f"{NS}rect").set("rx", "0")
    adaptive = ET.Element(f"{NS}svg", {"viewBox": "0 0 108 108"})
    glyph = copy.deepcopy(tile.find(f"{NS}g"))
    glyph.set("transform", "translate(6 6) scale(1.5)")
    adaptive.append(glyph)

    with TemporaryDirectory() as temp:
        directory = Path(temp)
        rounded = raster(tile, 1024, directory, "rounded")
        full = raster(square, 1024, directory, "square").convert("RGB")
        foreground = raster(adaptive, 1024, directory, "adaptive")
        circle = Image.new("L", (1024, 1024))
        ImageDraw.Draw(circle).ellipse((0, 0, 1023, 1023), fill=255)
        round_icon = full.convert("RGBA")
        round_icon.putalpha(circle)
        save(full.resize((180, 180), RESAMPLE), ROOT / "public/images/sulyap-touch-icon.png")
        save(full, IOS / "AppIcon.appiconset/AppIcon-512@2x.png")

        for folder in ANDROID.glob("mipmap-*"):
            for path in folder.glob("*.png"):
                with Image.open(path) as existing:
                    size = existing.size
                asset = {
                    "ic_launcher.png": full,
                    "ic_launcher_round.png": round_icon,
                    "ic_launcher_foreground.png": foreground,
                }[path.name]
                save(asset.resize(size, RESAMPLE), path)

        splash_paths = list(ANDROID.glob("drawable*/splash.png"))
        splash_paths += list((IOS / "Splash.imageset").glob("*.png"))
        for path in splash_paths:
            with Image.open(path) as existing:
                width, height = existing.size
            # Stay within the central safe area on both aspect-fill and native launch assets.
            icon_size = round(min(width, height) * (0.15 if path.is_relative_to(IOS) else 0.23))
            icon = rounded.resize((icon_size, icon_size), RESAMPLE)
            canvas = Image.new("RGB", (width, height), SPLASH_BG)
            canvas.paste(icon, ((width-icon_size)//2, (height-icon_size)//2), icon)
            save(canvas, path)


if __name__ == "__main__":
    main()
