"""Seed-Skript für VaultGrid.

Legt Beispiel-Daten an — nur wenn die Items-Tabelle noch leer ist
(oder --force übergeben wird).

Beispielpfade:
  Keller > Großer Schrank > Karton 04 > Weihnachtsdeko
  Keller > Unter der Treppe > Zelt
  1.OG > Kinderzimmer > Wandschrank > Schublade 3 > Lego Set 75192
"""

import argparse
import sys

from sqlalchemy import func, select

from app.database import SessionLocal
from app.models import Furniture, Item, ItemEvent, Location, Slot, Tag
from app.path_utils import item_path_str


def seed(force: bool = False) -> None:
    db = SessionLocal()
    try:
        count = db.scalar(select(func.count(Item.id)))
        if count and not force:
            print(f"Datenbank enthält bereits {count} Items — Seed übersprungen (--force zum Erzwingen).")
            return

        # Orte (Etagen als Wurzeln, ohne übergreifendes „Haus“ — Pfade heißen
        # dann z. B. „1.OG > Kinderzimmer > Wandschrank > Schublade 3“)
        keller = Location(name="Keller")
        eg = Location(name="EG")
        og = Location(name="1.OG")
        unter_treppe = Location(name="Unter der Treppe", parent=keller)
        kinderzimmer = Location(name="Kinderzimmer", parent=og)
        wohnzimmer = Location(name="Wohnzimmer", parent=eg)
        db.add_all([keller, eg, og, unter_treppe, kinderzimmer, wohnzimmer])
        db.flush()

        # Möbel
        grosser_schrank = Furniture(location=keller, name="Großer Schrank")
        wandschrank = Furniture(location=kinderzimmer, name="Wandschrank", grid_rows=2, grid_cols=3)
        regal = Furniture(location=wohnzimmer, name="Schwerlastregal", grid_rows=4, grid_cols=2)
        db.add_all([grosser_schrank, wandschrank, regal])
        db.flush()

        # Slots
        karton04 = Slot(furniture=grosser_schrank, name="Karton 04", slot_type="box", code="BOX-K-04")
        deko = Slot(
            furniture=grosser_schrank,
            parent_slot=karton04,
            name="Weihnachtsdeko",
            slot_type="compartment",
        )
        schubladen = [
            Slot(
                furniture=wandschrank,
                name=f"Schublade {i}",
                slot_type="drawer",
                row_index=(i - 1) // 3,
                col_index=(i - 1) % 3,
            )
            for i in range(1, 7)
        ]
        db.add_all([karton04, deko, *schubladen])
        db.flush()
        schublade3 = next(s for s in schubladen if s.name == "Schublade 3")

        # Tags
        tag_weihnachten = Tag(name="weihnachten")
        tag_lego = Tag(name="lego")
        tag_camping = Tag(name="camping")
        db.add_all([tag_weihnachten, tag_lego, tag_camping])
        db.flush()

        # Items
        items = [
            Item(
                name="Lego Set 75192",
                code="75192",
                quantity=1,
                notes=" Millennium Falcon — Anleitung in der hinteren Lasche",
                slot=schublade3,
                location=kinderzimmer,  # location_id immer synchron zum Fach
                tags=[tag_lego],
            ),
            Item(
                name="Weihnachtsdeko",
                quantity=1,
                notes="Kerzenhalter, Kugeln, Lichterkette",
                slot=deko,
                location=keller,  # location_id immer synchron zum Fach
                tags=[tag_weihnachten],
            ),
            Item(
                name="Zelt",
                quantity=1,
                notes="2-Personen, in TRANSPORTTASCHE",
                location=unter_treppe,
                tags=[tag_camping],
            ),
        ]
        db.add_all(items)
        db.commit()
        # Verlauf: Jedes Beispiel-Item bekommt einen Anlege-Eintrag — wie der
        # Backfill der Migration 0007 fuer Bestandsdaten.
        for it in items:
            db.add(
                ItemEvent(
                    item_id=it.id,
                    event_type="created",
                    payload={"path": item_path_str(db, it) or None},
                )
            )
        db.commit()
        print(
            "Seed-Daten angelegt:\n"
            "  Keller > Großer Schrank > Karton 04 > Weihnachtsdeko\n"
            "  Keller > Unter der Treppe > Zelt\n"
            "  1.OG > Kinderzimmer > Wandschrank > Schublade 3 > Lego Set 75192"
        )
    finally:
        db.close()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="VaultGrid Beispieldaten anlegen")
    parser.add_argument("--force", action="store_true", help="auch bei gefüllter DB anlegen")
    args = parser.parse_args()
    seed(force=args.force)
    sys.exit(0)
