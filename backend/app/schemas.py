from datetime import date, datetime

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator


def _norm_text(v):
    """Leere Eingaben als 'nicht angegeben' (None) speichern statt ''."""
    if isinstance(v, str):
        v = v.strip()
        return v or None
    return v


def _tag_names(v):
    """Akzeptiert ORM-Tag-Objekte (from_attributes) und fertige Strings."""
    if isinstance(v, (list, tuple, set)):
        return sorted(x if isinstance(x, str) else x.name for x in v)
    return v

# ---------- Locations ----------


class LocationBase(BaseModel):
    name: str = Field(min_length=1, max_length=200)
    parent_id: int | None = None


class LocationCreate(LocationBase):
    pass


class LocationUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=200)
    parent_id: int | None = None


class LocationOut(LocationBase):
    model_config = ConfigDict(from_attributes=True)
    id: int


class LocationTreeOut(LocationOut):
    children: list["LocationTreeOut"] = []


# ---------- Furniture ----------


class FurnitureBase(BaseModel):
    location_id: int
    name: str = Field(min_length=1, max_length=200)
    grid_rows: int | None = Field(default=None, ge=1, le=50)
    grid_cols: int | None = Field(default=None, ge=1, le=50)
    notes: str | None = Field(default=None, max_length=1000)


class FurnitureCreate(FurnitureBase):
    pass


class FurnitureUpdate(BaseModel):
    location_id: int | None = None
    name: str | None = Field(default=None, min_length=1, max_length=200)
    grid_rows: int | None = Field(default=None, ge=1, le=50)
    grid_cols: int | None = Field(default=None, ge=1, le=50)
    notes: str | None = Field(default=None, max_length=1000)


class FurnitureOut(FurnitureBase):
    model_config = ConfigDict(from_attributes=True)
    id: int
    slot_count: int = 0
    item_count: int = 0


# ---------- Slots ----------

SLOT_TYPES = {"shelf", "drawer", "box", "compartment"}


class SlotBase(BaseModel):
    furniture_id: int
    parent_slot_id: int | None = None
    name: str = Field(min_length=1, max_length=200)
    slot_type: str = "compartment"
    code: str | None = Field(default=None, max_length=100)
    row_index: int | None = Field(default=None, ge=0, le=100)
    col_index: int | None = Field(default=None, ge=0, le=100)

    @field_validator("slot_type")
    @classmethod
    def _check_type(cls, v: str) -> str:
        if v not in SLOT_TYPES:
            raise ValueError(f"slot_type muss eine von {sorted(SLOT_TYPES)} sein")
        return v


class SlotCreate(SlotBase):
    pass


class SlotUpdate(BaseModel):
    parent_slot_id: int | None = None
    name: str | None = Field(default=None, min_length=1, max_length=200)
    slot_type: str | None = None
    code: str | None = Field(default=None, max_length=100)
    row_index: int | None = Field(default=None, ge=0, le=100)
    col_index: int | None = Field(default=None, ge=0, le=100)

    @field_validator("slot_type")
    @classmethod
    def _check_type(cls, v: str | None) -> str | None:
        if v is not None and v not in SLOT_TYPES:
            raise ValueError(f"slot_type muss eine von {sorted(SLOT_TYPES)} sein")
        return v


class SlotOut(SlotBase):
    model_config = ConfigDict(from_attributes=True)
    id: int
    item_count: int = 0
    child_count: int = 0


class SlotTreeOut(SlotOut):
    children: list["SlotTreeOut"] = []


# ---------- Tags ----------


class TagBase(BaseModel):
    name: str = Field(min_length=1, max_length=100)

    @field_validator("name")
    @classmethod
    def _lower(cls, v: str) -> str:
        return v.strip().lower()


class TagCreate(TagBase):
    pass


class TagOut(TagBase):
    model_config = ConfigDict(from_attributes=True)
    id: int
    item_count: int = 0


# ---------- Images ----------


class ImageOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    item_id: int
    sort_order: int
    created_at: datetime
    url: str = ""
    thumb_url: str = ""


# ---------- Items ----------


class ItemAttributeIn(BaseModel):
    key: str = Field(min_length=1, max_length=100)
    value: str = Field(min_length=1, max_length=300)


class ItemAttributeOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    key: str
    value: str


class ItemEventOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    item_id: int
    event_type: str
    payload: dict | None = None
    created_at: datetime


class ItemBase(BaseModel):
    name: str = Field(min_length=1, max_length=300)
    code: str | None = Field(default=None, max_length=100)
    quantity: int = Field(default=1, ge=0)
    notes: str | None = Field(default=None, max_length=2000)
    location_id: int | None = None
    slot_id: int | None = None
    furniture_id: int | None = None
    # Kauf-/Garantie-Infos (optional)
    purchase_date: date | None = None
    order_number: str | None = Field(default=None, max_length=200)
    purchase_location: str | None = Field(default=None, max_length=300)
    warranty_months: int | None = Field(default=None, ge=0, le=600)
    tags: list[str] = []
    attributes: list[ItemAttributeIn] = []

    _norm_purchase_text = field_validator("order_number", "purchase_location", mode="after")(_norm_text)


class ItemCreate(ItemBase):
    pass


class ItemDuplicateIn(BaseModel):
    """Kopien eines Items anlegen (z. B. um eine Menge in Einzelstuecke
    aufzuteilen, die einzeln verliehen/genutzt werden)."""

    count: int = Field(default=1, ge=1, le=50)
    delete_source: bool = False


class ItemUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=300)
    code: str | None = Field(default=None, max_length=100)
    quantity: int | None = Field(default=None, ge=0)
    notes: str | None = Field(default=None, max_length=2000)
    location_id: int | None = None
    slot_id: int | None = None
    furniture_id: int | None = None
    # Kauf-/Garantie-Infos — explizites null laescht den Wert
    purchase_date: date | None = None
    order_number: str | None = Field(default=None, max_length=200)
    purchase_location: str | None = Field(default=None, max_length=300)
    warranty_months: int | None = Field(default=None, ge=0, le=600)
    tags: list[str] | None = None
    attributes: list[ItemAttributeIn] | None = None
    lent_to: str | None = Field(default=None, max_length=200)
    lent_where: str | None = Field(default=None, max_length=300)
    clear_lent: bool = False

    _norm_purchase_text = field_validator("order_number", "purchase_location", mode="after")(_norm_text)


class PathTarget(BaseModel):
    """Ein Segment des Item-Pfads, das in der Ortsansicht verlinkt werden kann."""

    kind: str  # "l" (Ort), "f" (Möbel), "s" (Fach)
    id: int
    name: str


class ItemOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    name: str
    code: str | None
    quantity: int
    notes: str | None
    location_id: int | None
    slot_id: int | None
    furniture_id: int | None = None
    created_at: datetime
    updated_at: datetime
    lent_to: str | None = None
    lent_where: str | None = None
    lent_at: datetime | None = None
    purchase_date: date | None = None
    order_number: str | None = None
    purchase_location: str | None = None
    warranty_months: int | None = None
    warranty_expires: date | None = None  # computed: Kaufdatum + Garantiezeit
    tags: list[str] = []
    path: list[str] = []
    path_str: str = ""
    path_targets: list[PathTarget] = []
    images: list[ImageOut] = []
    attributes: list[ItemAttributeOut] = []

    @field_validator("tags", mode="before")
    @classmethod
    def _tags(cls, v):
        return _tag_names(v)


class ItemBrief(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    name: str
    code: str | None
    quantity: int
    tags: list[str] = []
    path_str: str = ""
    thumb_url: str | None = None
    lent_to: str | None = None
    lent_where: str | None = None
    lent_at: datetime | None = None

    @field_validator("tags", mode="before")
    @classmethod
    def _tags(cls, v):
        return _tag_names(v)


class SearchResult(BaseModel):
    query: str
    count: int
    results: list[ItemBrief]


class PlaceHit(BaseModel):
    kind: str  # "s" (Fach), "f" (Möbel), "l" (Ort)
    id: int
    name: str
    path_str: str
    item_count: int
    names: list[str] = []


class SearchPlacesResult(BaseModel):
    query: str
    count: int
    results: list[PlaceHit]


class SearchAllResult(BaseModel):
    """Kombinierte Suche: Items und Lagerorte in einem Request —
    teilt sich den Ortshierarchie-Index beider Teilsuchen."""

    query: str
    items: SearchResult
    places: SearchPlacesResult
