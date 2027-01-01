"""Bild-Upload: verkleinerte Originale + WebP-Thumbnails unterhalb von UPLOAD_DIR."""

import io
import mimetypes
import os
import uuid

from PIL import Image, ImageOps

from .config import ORIG_MAX_SIZE, ORIG_QUALITY, THUMB_MAX_SIZE, UPLOAD_DIR

# Windows-Regress kann .webp fehlen -> guess_type gaebe None und FileResponse
# wuerde Thumbnails als text/plain ausliefern (der Browser verweigert das
# Rendern). Explizit registrieren, damit die Erkennung ueberallzuverlaessig ist.
mimetypes.add_type("image/webp", ".webp")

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

    Nicht animierte Bilder werden auf ORIG_MAX_SIZE (lange Kante) verkleinert
    und als JPEG (ORIG_QUALITY) gespeichert; Animationen (GIFs) bleiben
    unverändert. Bilder MIT echter Transparenz (z. B. KI-Freistellungen) werden
    dagegen als PNG mit Alphakanal gespeichert — der Thumbnail behält das Alpha.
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
        # Original verkleinern (inkl. EXIF-Orientierung)
        img = ImageOps.exif_transpose(img)
        img.thumbnail((ORIG_MAX_SIZE, ORIG_MAX_SIZE), Image.LANCZOS)
        # Echte Transparenz erkennen (Alpha-Werte < 255); P mit Transparenzinfo
        # zuerst nach RGBA konvertieren. Vollständig deckende Alphakanäle
        # (z. B. Screenshots) bleiben wie gewohnt JPEG auf Weiß.
        if img.mode == "P" and img.info.get("transparency") is not None:
            img = img.convert("RGBA")
        has_alpha = img.mode in {"RGBA", "LA", "PA"} and img.getchannel("A").getextrema()[0] < 255
        if has_alpha:
            orig_rel = os.path.join("originals", base + ".png")
            img.save(os.path.join(UPLOAD_DIR, orig_rel), "PNG", optimize=True)
        else:
            if img.mode in {"P", "RGBA", "LA", "CMYK"}:
                rgba = img.convert("RGBA")
                flat = Image.new("RGB", rgba.size, (255, 255, 255))
                flat.paste(rgba, mask=rgba.split()[-1])
                img = flat
            else:
                img = img.convert("RGB")
            orig_rel = os.path.join("originals", base + SAFE_EXT)
            img.save(os.path.join(UPLOAD_DIR, orig_rel), "JPEG", quality=ORIG_QUALITY, optimize=True, progressive=True)

    # Thumbnail: max. THUMB_MAX_SIZE Kantenlänge, WebP; Alpha bleibt erhalten,
    # wenn das Original eines hatte
    thumb_img = _thumb_ready(img)
    thumb_img.thumbnail((THUMB_MAX_SIZE, THUMB_MAX_SIZE), Image.LANCZOS)
    thumb_rel = os.path.join("thumbs", base + ".webp")
    thumb_img.save(os.path.join(UPLOAD_DIR, thumb_rel), "WEBP", quality=82)

    return orig_rel, thumb_rel


def _thumb_ready(img: Image.Image) -> Image.Image:
    """Mode-Konvertierung fuer den Thumbnail (Alpha-Logik wie beim Upload)."""
    if img.mode == "CMYK":
        return img.convert("RGB")
    if img.mode == "LA":
        return img.convert("RGBA")
    if img.mode == "P":
        return (
            img.convert("RGBA")
            if img.info.get("transparency") is not None
            else img.convert("RGB")
        )
    return img


def rotate_files(orig_rel: str, thumb_rel: str) -> None:
    """ Dreht das Original um 90 Grad im Uhrzeigersinn und erzeugt den Thumbnail neu.

    Die Datei wird an gleicher Stelle atomar (ueber Temp-Datei + os.replace)
    ueberschrieben; der ?v=-Parameter (Datei-Zeitstempel) in den Bild-URLs
    bust so den 7-Tage-Browser-Cache. Animierungen (GIFs) wuerden durch das
    Neu-Encodieren zerstört -> Ablehnung mit ValueError.
    """
    root = os.path.realpath(UPLOAD_DIR)
    orig_full = os.path.realpath(os.path.join(UPLOAD_DIR, orig_rel))
    if not orig_full.startswith(root) or not os.path.isfile(orig_full):
        raise FileNotFoundError(f"Bilddatei fehlt auf der Platte: {orig_rel}")

    with Image.open(orig_full) as im:
        im.load()
        if getattr(im, "is_animated", False):
            raise ValueError("Animierte Bilder können nicht gedreht werden")
        fmt = (im.format or "").lower()
        # EXIF-Orientierung wurde beim Upload auf die Pixel angewendet;
        # sicherheitshalber nochmal anwenden und Rest-EXIF verwerfen
        im = ImageOps.exif_transpose(im)
        rot = im.transpose(Image.Transpose.ROTATE_270)  # 90 Grad im Uhrzeigersinn
        rot.load()
        rot.info.pop("exif", None)

        if fmt == "png":
            tmp = orig_full + ".tmp"
            rot.save(tmp, "PNG", optimize=True)
            os.replace(tmp, orig_full)
        else:
            # JPEG (Originale ohne echte Transparenz sind als JPEG gespeichert)
            if rot.mode in {"P", "RGBA", "LA", "CMYK"}:
                rgba = rot.convert("RGBA")
                flat = Image.new("RGB", rgba.size, (255, 255, 255))
                flat.paste(rgba, mask=rgba.split()[-1])
                rot = flat
            else:
                rot = rot.convert("RGB")
            tmp = orig_full + ".tmp"
            rot.save(tmp, "JPEG", quality=ORIG_QUALITY, optimize=True, progressive=True)
            os.replace(tmp, orig_full)

    # Thumbnail aus dem gedrehten Original neu erzeugen
    thumb_full = os.path.realpath(os.path.join(UPLOAD_DIR, thumb_rel))
    with Image.open(orig_full) as im:
        im.load()
        t = _thumb_ready(im)
        t.thumbnail((THUMB_MAX_SIZE, THUMB_MAX_SIZE), Image.LANCZOS)
        tmp = thumb_full + ".tmp"
        t.save(tmp, "WEBP", quality=82)
        os.replace(tmp, thumb_full)


def delete_files(orig_rel: str, thumb_rel: str) -> None:
    for rel in (orig_rel, thumb_rel):
        try:
            full = os.path.realpath(os.path.join(UPLOAD_DIR, rel))
            if full.startswith(os.path.realpath(UPLOAD_DIR)) and os.path.isfile(full):
                os.remove(full)
        except OSError:
            pass
