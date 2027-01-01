"""Bild-Upload: verkleinerte Originale + WebP-Thumbnails unterhalb von UPLOAD_DIR."""

import io
import os
import uuid

from PIL import Image, ImageOps

from .config import ORIG_MAX_SIZE, ORIG_QUALITY, THUMB_MAX_SIZE, UPLOAD_DIR

ALLOWED_EXTS = {".jpg", ".jpeg", ".png", ".webp", ".gif", ".bmp"}
SAFE_EXT = ".jpg"


def _dirs() -> tuple[str, str]:
    orig = os.path.join(UPLOAD_DIR, "originals")
    thumb = os.path.join(UPLOAD_DIR, "thumbs")
    os.makedirs(orig, exist_ok=True)
    os.makedirs(thumb, exist_ok=True)
    return orig, thumb


def store_image(data: bytes) -> tuple[str, str]:
    """Speichert Original + WebP-Thumbnail. Gibt relative Pfade (rel. zu UPLOAD_DIR) zurück.

    Nicht animierte Bilder werden auf ORIG_MAX_SIZE (lange Kante) verkleinert und
    als JPEG (ORIG_QUALITY) gespeichert; Animationen (GIFs) bleiben unverändert.
    """
    try:
        img = Image.open(io.BytesIO(data))
        img.load()
    except Exception as exc:  # noqa: BLE001
        raise ValueError("Ungültiges Bilddatei-Format") from exc

    fmt = (img.format or "").lower()
    if fmt not in {"jpeg", "png", "webp", "gif", "bmp"}:
        raise ValueError(f"Nicht unterstütztes Bildformat: {fmt or 'unbekannt'}")

    orig_dir, thumb_dir = _dirs()
    base = uuid.uuid4().hex

    if getattr(img, "is_animated", False):
        # Animationen nicht neu encodieren (würde sie zerstören) — Original unverändert speichern
        ext = SAFE_EXT if fmt == "jpeg" else "." + fmt
        orig_rel = os.path.join("originals", base + ext)
        with open(os.path.join(UPLOAD_DIR, orig_rel), "wb") as fh:
            fh.write(data)
    else:
        # Original verkleinern (inkl. EXIF-Orientierung) und als JPEG speichern
        img = ImageOps.exif_transpose(img)
        img.thumbnail((ORIG_MAX_SIZE, ORIG_MAX_SIZE), Image.LANCZOS)
        if img.mode in {"P", "RGBA", "LA", "CMYK"}:
            rgba = img.convert("RGBA")
            flat = Image.new("RGB", rgba.size, (255, 255, 255))
            flat.paste(rgba, mask=rgba.split()[-1])
            img = flat
        else:
            img = img.convert("RGB")
        orig_rel = os.path.join("originals", base + SAFE_EXT)
        img.save(os.path.join(UPLOAD_DIR, orig_rel), "JPEG", quality=ORIG_QUALITY, optimize=True, progressive=True)

    # Thumbnail: max. THUMB_MAX_SIZE Kantenlänge, WebP
    thumb_img = img.convert("RGB") if img.mode in {"P", "RGBA", "LA", "CMYK"} else img
    thumb_img.thumbnail((THUMB_MAX_SIZE, THUMB_MAX_SIZE), Image.LANCZOS)
    thumb_rel = os.path.join("thumbs", base + ".webp")
    thumb_img.save(os.path.join(UPLOAD_DIR, thumb_rel), "WEBP", quality=82)

    return orig_rel, thumb_rel


def delete_files(orig_rel: str, thumb_rel: str) -> None:
    for rel in (orig_rel, thumb_rel):
        try:
            full = os.path.realpath(os.path.join(UPLOAD_DIR, rel))
            if full.startswith(os.path.realpath(UPLOAD_DIR)) and os.path.isfile(full):
                os.remove(full)
        except OSError:
            pass
