import mimetypes
import os

from fastapi import APIRouter, Depends, File, HTTPException, UploadFile
from fastapi.responses import FileResponse
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from .. import models, schemas
from ..config import UPLOAD_DIR
from ..database import get_db
from ..thumbnails import delete_files, rotate_files, store_image

router = APIRouter()

MAX_FILE_SIZE = 15 * 1024 * 1024  # 15 MB pro Bild
MAX_FILES = 10


def file_ver(rel: str) -> str:
    """Datei-Zeitstempel als Cache-Buster: gedrehte/ersetzte Dateien aendern so
    ihre URL und brechen den 7-Tage-Cache, unveraenderte Dateien bleiben gecacht."""
    try:
        return f"{os.path.getmtime(os.path.join(UPLOAD_DIR, rel)):.6f}"
    except OSError:
        return "0"


def image_out(img: models.ItemImage) -> schemas.ImageOut:
    v = file_ver(img.file_path)
    return schemas.ImageOut.model_validate(img).model_copy(
        update={
            "url": f"/api/v1/images/{img.id}/file?v={v}",
            "thumb_url": f"/api/v1/images/{img.id}/thumb?v={v}",
        }
    )


@router.post("/upload/{item_id}", response_model=list[schemas.ImageOut], status_code=201)
async def upload(item_id: int, files: list[UploadFile] = File(...), db: Session = Depends(get_db)):
    item = db.get(models.Item, item_id)
    if not item:
        raise HTTPException(404, "Item nicht gefunden")
    if len(files) > MAX_FILES:
        raise HTTPException(400, f"Maximal {MAX_FILES} Bilder pro Upload")

    next_order = db.scalar(
        select(func.coalesce(func.max(models.ItemImage.sort_order), -1)).where(models.ItemImage.item_id == item_id)
    ) + 1

    created: list[models.ItemImage] = []
    errors: list[str] = []
    for f in files:
        data = await f.read()
        if not data:
            continue
        if len(data) > MAX_FILE_SIZE:
            errors.append(f"{f.filename}: zu groß (max. 15 MB)")
            continue
        try:
            orig_rel, thumb_rel = store_image(data)
        except ValueError as exc:
            errors.append(f"{f.filename}: {exc}")
            continue
        img = models.ItemImage(item_id=item_id, file_path=orig_rel, thumb_path=thumb_rel, sort_order=next_order)
        next_order += 1
        db.add(img)
        created.append(img)

    if not created:
        raise HTTPException(400, "; ".join(errors) if errors else "Keine gültigen Bilddateien übermittelt")
    db.commit()
    for img in created:
        db.refresh(img)
    if errors:
        # teilweise erfolgreich: Fehler mit Infos im Response-Header
        raise HTTPException(201, "; ".join(errors))
    return [image_out(img) for img in created]


def _get_image(db: Session, image_id: int) -> models.ItemImage:
    img = db.get(models.ItemImage, image_id)
    if not img:
        raise HTTPException(404, "Bild nicht gefunden")
    return img


def _serve(img: models.ItemImage, rel: str, media_fallback: str) -> FileResponse:
    full = os.path.realpath(os.path.join(UPLOAD_DIR, rel))
    if not full.startswith(os.path.realpath(UPLOAD_DIR)) or not os.path.isfile(full):
        raise HTTPException(404, "Bilddatei fehlt auf der Platte")
    # MIME-Typ aus der Endung (webp ist auf Windows registriert, s. thumbnails.py),
    # sonst der explizite Fallback des Routers
    media = mimetypes.guess_type(full)[0] or media_fallback or "application/octet-stream"
    # Bild-IDs sind stabil; geaenderte Dateien (Drehen) brechen den Cache ueber
    # den ?v=-Parameter in den URLs -> 7 Tage browserseitig cachen
    return FileResponse(full, media_type=media, headers={"Cache-Control": "private, max-age=604800"})


@router.get("/{image_id}/file")
def get_file(image_id: int, db: Session = Depends(get_db)):
    img = _get_image(db, image_id)
    return _serve(img, img.file_path, "image/jpeg")


@router.get("/{image_id}/thumb")
def get_thumb(image_id: int, db: Session = Depends(get_db)):
    img = _get_image(db, image_id)
    return _serve(img, img.thumb_path, "image/webp")


@router.post("/{image_id}/rotate", response_model=schemas.ImageOut)
def rotate(image_id: int, db: Session = Depends(get_db)):
    """ Dreht das Bild um 90 Grad im Uhrzeigersinn. Original UND Thumbnail
    werden auf der Platte neu erzeugt; die ?v=-URLs busten den Browser-Cache. """
    img = _get_image(db, image_id)
    try:
        rotate_files(img.file_path, img.thumb_path)
    except ValueError as exc:
        raise HTTPException(400, str(exc)) from exc
    except FileNotFoundError as exc:
        raise HTTPException(404, str(exc)) from exc
    return image_out(img)


@router.delete("/{image_id}", status_code=204)
def delete(image_id: int, db: Session = Depends(get_db)):
    img = _get_image(db, image_id)
    delete_files(img.file_path, img.thumb_path)
    db.delete(img)
    db.commit()
