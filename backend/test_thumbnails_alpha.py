"""Unit-Test für die Alpha-Erhaltung in app/thumbnails.py (Freistellen-Feature).

Prüft:
1. RGBA-PNG mit echter Transparenz  -> PNG-Original mit Alpha, Thumbnail mit Alpha
2. Opakes JPEG                      -> JPEG (Regression)
3. Vollständig deckendes RGBA-PNG   -> JPEG (kein unnötiges PNG-Upgrade)
4. P-PNG mit Transparenzinfo        -> PNG mit Alpha
5. Animiertes GIF                   -> unverändertes GIF (Regression)

Aufruf: .venv-test/Scripts/python.exe test_thumbnails_alpha.py
"""
import io
import os
import shutil
import sys

TMP = os.path.join(os.path.dirname(os.path.abspath(__file__)), "test_uploads_alpha")
os.environ["UPLOAD_DIR"] = TMP
shutil.rmtree(TMP, ignore_errors=True)

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from PIL import Image  # noqa: E402

from app.thumbnails import store_image  # noqa: E402

FAILURES = []


def check(name: str, cond: bool, detail: str = "") -> None:
    status = "OK " if cond else "FAIL"
    print(f"[{status}] {name}" + (f" — {detail}" if detail and not cond else ""))
    if not cond:
        FAILURES.append(name)


def png_bytes(img: Image.Image, **kw) -> bytes:
    buf = io.BytesIO()
    img.save(buf, "PNG", **kw)
    return buf.getvalue()


def jpeg_bytes(img: Image.Image) -> bytes:
    buf = io.BytesIO()
    img.convert("RGB").save(buf, "JPEG", quality=90)
    return buf.getvalue()


def load(path: str) -> Image.Image:
    im = Image.open(os.path.join(TMP, path))
    im.load()
    return im


# --- 1) RGBA-PNG mit echter Transparenz (2400x1600, auch Downscale-Test) ---
from PIL import ImageDraw  # noqa: E402

rgba = Image.new("RGBA", (2400, 1600), (0, 0, 0, 0))
ImageDraw.Draw(rgba).ellipse([600, 400, 1800, 1200], fill=(220, 40, 40, 255))
orig_rel, thumb_rel = store_image(png_bytes(rgba))
o = load(orig_rel)
t = load(thumb_rel)
check("1a Transparenz-PNG -> .png-Endung", orig_rel.endswith(".png"), orig_rel)
check("1b Original behält Alpha-Modus", o.mode == "RGBA", o.mode)
check("1c Original hat echte Transparenz", o.getchannel("A").getextrema()[0] == 0)
check("1d Downscale auf <= 2048", max(o.size) <= 2048, str(o.size))
check("1e Thumbnail hat Alpha", t.mode in ("RGBA", "LA") and t.getchannel("A").getextrema()[0] == 0, t.mode)

# --- 2) Opakes JPEG (Regression: bleibt JPEG/RGB) ---
photo = Image.new("RGB", (1200, 900), (30, 120, 200))
ImageDraw.Draw(photo).rectangle([100, 100, 1100, 800], fill=(240, 200, 30))
orig_rel, thumb_rel = store_image(jpeg_bytes(photo))
o = load(orig_rel)
t = load(thumb_rel)
check("2a JPEG -> .jpg-Endung", orig_rel.endswith(".jpg"), orig_rel)
check("2b Original RGB", o.mode == "RGB", o.mode)
check("2c Thumbnail RGB/WebP", t.format == "WEBP" and t.mode in ("RGB", "RGBA"), f"{t.format}/{t.mode}")

# --- 3) Vollständig deckendes RGBA-PNG -> bleibt JPEG ---
opaque = Image.new("RGBA", (800, 600), (10, 200, 10, 255))
orig_rel, thumb_rel = store_image(png_bytes(opaque))
o = load(orig_rel)
check("3a deckendes RGBA-PNG -> .jpg", orig_rel.endswith(".jpg"), orig_rel)
check("3b Original RGB (geflattet)", o.mode == "RGB", o.mode)

# --- 4) P-PNG mit Transparenzinfo -> PNG mit Alpha ---
p_img = Image.new("P", (500, 500))
p_img.putpalette([0, 0, 0, 255, 0, 0] + [0] * 762)
p_img.putpixel((100, 100), 1)
p_img.info["transparency"] = 0
buf = io.BytesIO()
p_img.save(buf, "PNG", transparency=0)
orig_rel, thumb_rel = store_image(buf.getvalue())
o = load(orig_rel)
t = load(thumb_rel)
check("4a P+Transparenz -> .png", orig_rel.endswith(".png"), orig_rel)
check("4b Original RGBA mit Alpha", o.mode == "RGBA" and o.getchannel("A").getextrema()[0] == 0, o.mode)
check("4c Thumbnail mit Alpha", t.mode in ("RGBA", "LA"), t.mode)

# --- 5) Animiertes GIF -> unverändert (Regression) ---
frames = [
    Image.new("RGB", (64, 64), (255, 0, 0)),
    Image.new("RGB", (64, 64), (0, 0, 255)),
]
gif_buf = io.BytesIO()
frames[0].save(gif_buf, "GIF", save_all=True, append_images=frames[1:], duration=100, loop=0)
orig_rel, thumb_rel = store_image(gif_buf.getvalue())
o = load(orig_rel)
check("5a GIF -> .gif-Endung", orig_rel.endswith(".gif"), orig_rel)
check("5b GIF bleibt animiert", getattr(o, "is_animated", False), "nicht animiert")

shutil.rmtree(TMP, ignore_errors=True)
print()
if FAILURES:
    print(f"FEHLGESCHLAGEN: {len(FAILURES)} Prüfpunkt(e): {FAILURES}")
    sys.exit(1)
print("ALLE PRÜFPUNKTE BESTANDEN ✓")