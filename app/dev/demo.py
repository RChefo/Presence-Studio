"""Frames from target/pictures/demo to docs/images/demo.gif. Names end with how long to hold."""
import pathlib
from PIL import Image

root = pathlib.Path(__file__).resolve().parents[2]
files = sorted((root / "target/pictures/demo").glob("*.png"))
frames = [Image.open(f).convert("RGB") for f in files]
# One palette for all frames, so nothing flickers.
strip = Image.new("RGB", (frames[0].width, frames[0].height * 3))
for i, k in enumerate((0, len(frames) // 2, -1)):
    strip.paste(frames[k], (0, i * frames[0].height))
palette = strip.quantize(200, dither=Image.Dither.NONE)
flat = [f.quantize(palette=palette, dither=Image.Dither.NONE) for f in frames]
hold = [int(f.stem.split("-")[1]) * 80 for f in files]
out = root / "docs/images/demo.gif"
flat[0].save(out, save_all=True, append_images=flat[1:], duration=hold, loop=0, optimize=True)
print(len(frames), "frames,", round(out.stat().st_size / 1024), "KB,", sum(hold) / 1000, "s")
