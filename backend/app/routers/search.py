from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from .. import schemas
from ..database import get_db
from ._search_core import search_items

router = APIRouter()


@router.get("/search", response_model=schemas.SearchResult)
def search(
    q: str = Query(default="", max_length=200),
    tag: str | None = Query(default=None, max_length=100),
    limit: int = Query(default=50, ge=1, le=200),
    db: Session = Depends(get_db),
):
    results = search_items(db, q, tag=tag, limit=limit)
    return schemas.SearchResult(query=q, count=len(results), results=results)
