# VaultGrid API-Integrationstest (CRUD, Suche, Upload, Export)
#
#   python tests/api_smoke_test.py  (Standard: http://127.0.0.1:9011)
# Gegen den Deploy-Stack:
#   VAULTGRID_BASE=http://homeserver:9080 python tests/api_smoke_test.py
#
# Benötigt geseedete Datenbank (Seed-Daten werden für die Suchtests erwartet).
import io
import os
import sys

import httpx
from PIL import Image

BASE = os.environ.get("VAULTGRID_BASE", "http://127.0.0.1:9011") + "/api"
HOST = BASE[: -len("/api")]
V1 = f"{BASE}/v1"
ok = 0
fail = 0


def check(name, cond, extra=""):
    global ok, fail
    if cond:
        ok += 1
        print(f"  PASS  {name}")
    else:
        fail += 1
        print(f"  FAIL  {name}  {extra}")


c = httpx.Client(timeout=20)

# 1) Health
r = c.get(f"{BASE}/health")
check("health (inkl. Version)", r.status_code == 200 and r.json()["status"] == "ok" and r.json().get("version"), r.text)

# 2) Suche nach Lego (direkter Namestreffer)
r = c.get(f"{V1}/search", params={"q": "lego"})
res = r.json()["results"]
check("suche 'lego' -> 1 Treffer", len(res) == 1, str(res))
if res:
    check(
        "lego Pfad 1.OG > Kinderzimmer > Wandschrank > Schublade 3",
        res[0]["path_str"] == "1.OG > Kinderzimmer > Wandschrank > Schublade 3",
        res[0]["path_str"],
    )
    check("lego Tag", res[0]["tags"] == ["lego"], str(res[0]["tags"]))

# 3) Suche nach Ort "Schublade 3" (Ortstreffer -> Item)
r = c.get(f"{V1}/search", params={"q": "Schublade 3"})
names = [x["name"] for x in r.json()["results"]]
check("suche 'Schublade 3' -> Lego-Treffer ueber Ort", "Lego Set 75192" in names, str(names))

# 4) Suche nach Oberort "Keller"
r = c.get(f"{V1}/search", params={"q": "keller"})
names = sorted(x["name"] for x in r.json()["results"])
check("suche 'keller' -> Zelt + Weihnachtsdeko", names == ["Weihnachtsdeko", "Zelt"], str(names))

# 5) Suche ueber Slot-Code
r = c.get(f"{V1}/search", params={"q": "BOX-K-04"})
names = [x["name"] for x in r.json()["results"]]
check("suche 'BOX-K-04' -> Weihnachtsdeko", "Weihnachtsdeko" in names, str(names))

# 6) Code-Suche
r = c.get(f"{V1}/search", params={"q": "75192"})
check("suche '75192' ueber Code", any(x["name"] == "Lego Set 75192" for x in r.json()["results"]), r.text)

# 7) CRUD: neue Location + Schrank + Schublade + Item mit Tags
r = c.post(f"{V1}/locations", json={"name": "Testraum-Smoke"})
check("create location", r.status_code == 201, r.text)
test_loc = r.json()["id"]

r = c.post(f"{V1}/furniture", json={"location_id": test_loc, "name": "Testtruhe", "grid_rows": 1, "grid_cols": 2})
check("create furniture", r.status_code == 201, r.text)
truhe = r.json()["id"]

r = c.post(f"{V1}/slots", json={"furniture_id": truhe, "name": "Fach 1", "slot_type": "compartment", "row_index": 0, "col_index": 0})
check("create slot", r.status_code == 201, r.text)
fach = r.json()["id"]

r = c.post(
    f"{V1}/items",
    json={"name": "Smoke-Kostüm", "quantity": 2, "tags": ["SmokeTest", "Kostüme"], "slot_id": fach, "notes": "Testdaten"},
)
check("create item mit Tags", r.status_code == 201 and sorted(t.lower() for t in r.json()["tags"]) == ["kostüme", "smoketest"], r.text)
kostuem = r.json()["id"]
check(
    "item Pfad Testraum-Smoke > Testtruhe > Fach 1",
    r.json()["path_str"] == "Testraum-Smoke > Testtruhe > Fach 1",
    r.json()["path_str"],
)

# 8) Bild-Upload (PNG generiert) + WebP-Daemon
buf = io.BytesIO()
Image.new("RGB", (900, 700), (200, 30, 30)).save(buf, "PNG")
r = c.post(f"{V1}/images/upload/{kostuem}", files={"files": ("test.png", buf.getvalue(), "image/png")})
check("upload image", r.status_code == 201, r.text)
if r.status_code == 201:
    img = r.json()[0]
    t = c.get(HOST + img["thumb_url"])
    is_webp = t.status_code == 200 and t.content[:4] == b"RIFF" and t.content[8:12] == b"WEBP"
    check("thumbnail ist WebP", is_webp, f"status={t.status_code}")
    if is_webp:
        im = Image.open(io.BytesIO(t.content))
        check("thumbnail max 400px", max(im.size) <= 400, str(im.size))
    f = c.get(HOST + img["url"])
    check("original abrufbar", f.status_code == 200 and len(f.content) > 100, str(f.status_code))

# 8b) Original wird verkleinert: 3000x2000 -> lange Kante max. 2048 (ORIG_MAX_SIZE)
big = io.BytesIO()
Image.new("RGB", (3000, 2000), (40, 120, 200)).save(big, "JPEG")
r = c.post(f"{V1}/images/upload/{kostuem}", files={"files": ("gross.jpg", big.getvalue(), "image/jpeg")})
shrink_ok = r.status_code == 201
detail = r.text[:200]
if shrink_ok:
    gf = c.get(HOST + r.json()[0]["url"])
    gw, gh = Image.open(io.BytesIO(gf.content)).size
    shrink_ok = gf.status_code == 200 and max(gw, gh) <= 2048
    detail = f"gespeichert: {gw}x{gh}"
check("upload: Original wird auf max. 2048px verkleinert", shrink_ok, detail)

# 9) Suche liefert Thumbnail
r = c.get(f"{V1}/search", params={"q": "Smoke-Kostüm"})
res = r.json()["results"]
check("suche liefert thumb_url", len(res) == 1 and res[0]["thumb_url"], str(res))

# 10) Tag-Filter
r = c.get(f"{V1}/search", params={"q": "", "tag": "smoketest"})
check("tag-filter", len(r.json()["results"]) == 1, r.text)

# 11) Update Item (Menge + Umzug in andere Location)
r = c.patch(f"{V1}/items/{kostuem}", json={"quantity": 3, "slot_id": None, "location_id": test_loc})
check("patch item -> location", r.status_code == 200 and r.json()["path_str"] == "Testraum-Smoke" and r.json()["quantity"] == 3, r.text)

# 12) Items-Liste nach Slot
r = c.get(f"{V1}/items", params={"slot_id": fach})
check("items nach slot (umgezogen -> leer)", r.status_code == 200 and len(r.json()) == 0, r.text)

# 13) Export
r = c.get(f"{V1}/export/json")
exp = r.json()
check("export json", r.status_code == 200 and exp["app"] == "vaultgrid" and len(exp["items"]) >= 4, str(r.status_code))
check("export hat Pfade", any(i["name"] == "Lego Set 75192" and i["path"][-1] == "Schublade 3" for i in exp["items"]))

# 14) Location-Tree
r = c.get(f"{V1}/locations/tree")
names = {n["name"] for n in r.json()}
check("tree Wurzeln", {"Keller", "EG", "1.OG"} <= names and "Testraum-Smoke" in names, str(names))

def _flat_ids(nodes):
    for n in nodes:
        yield n["id"]
        yield from _flat_ids(n.get("children", []))

ids = list(_flat_ids(r.json()))
n_all = len(c.get(f"{V1}/locations").json())
check("tree ohne Duplikate (IDs == alle Orte)", len(ids) == len(set(ids)) == n_all, f"tree={len(ids)} uniq={len(set(ids))} db={n_all}")

# 15) Geschuetztes Loeschen + Cascade nach Leeren
r = c.delete(f"{V1}/locations/{test_loc}")
check("delete location mit Item -> 409", r.status_code == 409, r.text)
r = c.delete(f"{V1}/items/{kostuem}")
check("delete item", r.status_code == 204, r.text)
r = c.delete(f"{V1}/locations/{test_loc}")
check("delete location danach leer -> 204", r.status_code == 204, r.text)
r = c.get(f"{V1}/items/{kostuem}")
check("item endgueltig weg", r.status_code == 404, str(r.status_code))
r = c.get(f"{V1}/furniture/{truhe}")
check("furniture nach cascade weg", r.status_code == 404, str(r.status_code))

# 16) Validierung: Item ohne Ort
r = c.post(f"{V1}/items", json={"name": "OhneOrt"})
check("item ohne Ort -> 400", r.status_code == 400, r.text)

# 17) Slots-Baum eines Moebels
r = c.get(f"{V1}/slots/tree", params={"furniture_id": 1})
check("slots tree", r.status_code == 200 and any(s["name"] == "Karton 04" for s in r.json()), r.text)

# 18) Tags CRUD: anlegen, duplikat, umbenennen, loeschen
r = c.get(f"{V1}/search", params={"q": "Lego"})
lego = r.json()["results"][0]["id"]
r = c.get(f"{V1}/items/{lego}")
cur = r.json()["tags"]
r = c.patch(f"{V1}/items/{lego}", json={"tags": cur + ["smoke-tag"]})
check("item tag angelegt", r.status_code == 200 and "smoke-tag" in r.json()["tags"], r.text)
r = c.get(f"{V1}/tags")
tag = next((t for t in r.json() if t["name"] == "smoke-tag"), None)
check("tag in liste mit count", tag is not None and tag["item_count"] >= 1, str(r.json()))
if tag:
    r = c.post(f"{V1}/tags", json={"name": "SMOKE-TAG"})
    check("tag duplikat -> 409", r.status_code == 409, str(r.status_code))
    r = c.patch(f"{V1}/tags/{tag['id']}", json={"name": "Smoke-Tag-2"})
    check("tag umbenennen (lowercase)", r.status_code == 200 and r.json()["name"] == "smoke-tag-2", r.text)
    r = c.get(f"{V1}/items/{lego}")
    it_tags = r.json()["tags"]
    check("rename wirkt auf item", "smoke-tag-2" in it_tags and "smoke-tag" not in it_tags, str(it_tags))
    r = c.delete(f"{V1}/tags/{tag['id']}")
    check("tag loeschen -> 204", r.status_code == 204, str(r.status_code))
    r = c.get(f"{V1}/items/{lego}")
    check("tag von item entfernt", "smoke-tag-2" not in r.json()["tags"], r.text)

# 19) Verleih-Status: setzen, Liste, zuruecksetzen
stabile_schublade = c.get(f"{V1}/items/{lego}").json()["slot_id"]
r = c.post(f"{V1}/items", json={"name": "Bohrmaschine Smoke", "quantity": 1, "slot_id": stabile_schublade})
lend_id = r.json()["id"]
r = c.patch(f"{V1}/items/{lend_id}", json={"lent_to": "Max", "lent_where": "Bei Opa"})
check("item verliehen (lent_at gesetzt)", r.status_code == 200 and r.json()["lent_to"] == "Max" and r.json()["lent_at"], r.text)
r = c.get(f"{V1}/items/lent")
check("verliehen-liste mit item", r.status_code == 200 and any(x["id"] == lend_id for x in r.json()), r.text)
r = c.get(f"{V1}/search", params={"q": "Bohrmaschine Smoke"})
hit = next((x for x in r.json()["results"] if x["id"] == lend_id), None)
check("suche zeigt verliehen-status", hit is not None and hit["lent_to"] == "Max", str(hit))
r = c.patch(f"{V1}/items/{lend_id}", json={"clear_lent": True})
check("verleih zurueckgesetzt", r.json()["lent_to"] is None and r.json()["lent_at"] is None, r.text)
r = c.get(f"{V1}/items/lent")
check("verliehen-liste nach zurueck leer", not any(x["id"] == lend_id for x in r.json()), r.text)
c.delete(f"{V1}/items/{lend_id}")

# --- 20. Lagerorte nach Objekten durchsuchen ---
r = c.post(f"{V1}/locations", json={"name": "OrtSuche-Boden"})
os_loc = r.json()["id"]
r = c.post(f"{V1}/furniture", json={"location_id": os_loc, "name": "Truhe OrtSuche"})
os_fur = r.json()["id"]
r = c.post(f"{V1}/slots", json={"furniture_id": os_fur, "name": "Boden OrtSuche"})
os_slot = r.json()["id"]
os_items = [
    c.post(f"{V1}/items", json={"name": "Kuscheltier A", "location_id": os_loc, "slot_id": os_slot}).json()["id"],
    c.post(f"{V1}/items", json={"name": "Kuscheltier B", "location_id": os_loc, "slot_id": os_slot}).json()["id"],
    c.post(f"{V1}/items", json={"name": "Kuscheltier C", "location_id": os_loc}).json()["id"],
]
r = c.get(f"{V1}/search/places", params={"q": "Kuscheltier"})
res = r.json()["results"]
slot_hit = next((x for x in res if x["kind"] == "s" and x["id"] == os_slot), None)
check("orte-suche findet fach mit inhalt", slot_hit is not None and slot_hit["item_count"] == 2 and slot_hit["name"] == "Boden OrtSuche", str(res))
check("orte-suche pfad vollständig", slot_hit is not None and "OrtSuche-Boden" in slot_hit["path_str"] and "Truhe OrtSuche" in slot_hit["path_str"], str(slot_hit))
loc_hit = next((x for x in res if x["kind"] == "l" and x["id"] == os_loc), None)
check("orte-suche gruppe ort (direkt gelagert)", loc_hit is not None and loc_hit["item_count"] == 1, str(res))
check("orte-suche Beispielnamen", slot_hit is not None and any("Kuscheltier" in n for n in slot_hit["names"]), str(slot_hit))
check("orte-suche sortiert nach menge", [x["item_count"] for x in res] == sorted([x["item_count"] for x in res], reverse=True), str(res))
r = c.get(f"{V1}/search/places", params={"q": ""})
check("orte-suche leer liefert leer", r.status_code == 200 and r.json()["results"] == [], r.text)
# Items VOR dem Ort löschen: der Ort-Endpoint verweigert das Löschen,
# solange noch Items im Teilbaum liegen (409) — sonst sammelt jeder Lauf
# einen verwaisten OrtSuche-Boden an.
for _iid in os_items:
    c.delete(f"{V1}/items/{_iid}")
c.delete(f"{V1}/locations/{os_loc}")

# --- 21. Gegenstand nachtraeglich umlagern ---
mv_old = c.post(f"{V1}/locations", json={"name": "Umlagern-Alt"}).json()["id"]
mv_loc = c.post(f"{V1}/locations", json={"name": "Umlagern-Neu"}).json()["id"]
mv_fur = c.post(f"{V1}/furniture", json={"location_id": mv_loc, "name": "Regal Neu"}).json()["id"]
mv_slot = c.post(f"{V1}/slots", json={"furniture_id": mv_fur, "name": "Boden Neu"}).json()["id"]
mv_item = c.post(f"{V1}/items", json={"name": "Umzugskarton", "location_id": mv_old}).json()["id"]
it = c.patch(f"{V1}/items/{mv_item}", json={"slot_id": mv_slot}).json()
check("umlagern: neuer Pfad", "Umlagern-Neu" in it["path_str"] and "Regal Neu" in it["path_str"] and "Boden Neu" in it["path_str"], str(it))
check("umlagern: Ort automatisch synchron", it["location_id"] == mv_loc, str(it))
bad = c.patch(f"{V1}/items/{mv_item}", json={"location_id": mv_old})
check("umlagern: Ort-Kollision am Fach wird abgelehnt", bad.status_code == 400, str(bad.status_code))
it = c.patch(f"{V1}/items/{mv_item}", json={"slot_id": None, "location_id": mv_old}).json()
check("umlagern: zurueck direkt an Ort", it["slot_id"] is None and it["location_id"] == mv_old and it["path_str"].endswith("Umlagern-Alt"), str(it))
c.delete(f"{V1}/items/{mv_item}")
c.delete(f"{V1}/locations/{mv_loc}")
c.delete(f"{V1}/locations/{mv_old}")

# --- 22. Health + kombinierte Suche ---
h = c.get(f"{BASE}/health")
check("health endpoint", h.status_code == 200 and h.json().get("status") == "ok", h.text)

r = c.get(f"{V1}/search/all", params={"q": "Kuschel"})
check("suche/all liefert beide Bereiche", r.status_code == 200 and "items" in r.json() and "places" in r.json(), r.text)
single = c.get(f"{V1}/search", params={"q": "Kuschel"}).json()
places_single = c.get(f"{V1}/search/places", params={"q": "Kuschel"}).json()
allr = r.json()
check("suche/all Items identisch zu /search", allr["items"]["results"] == single["results"], f'{allr["items"]["count"]} vs {single["count"]}')
check("suche/all Orte identisch zu /search/places", allr["places"]["results"] == places_single["results"], f'{allr["places"]["count"]} vs {places_single["count"]}')
empty = c.get(f"{V1}/search/all", params={"q": ""})
check("suche/all leerer Query: neueste Items, keine Orte", empty.status_code == 200 and len(empty.json()["items"]["results"]) > 0 and empty.json()["places"]["results"] == [], empty.text)
tagged = c.get(f"{V1}/search/all", params={"q": "Kuschel", "tag": "gibt-es-nicht"}).json()
check("suche/all Tag-Filter greift", tagged["items"]["results"] == [] and tagged["places"]["results"] == [], str(tagged))

# --- 23. Ort-Sync beim Anlegen + Teilbaum-Loeschschutz ---
sg_loc = c.post(f"{V1}/locations", json={"name": "SyncOrt"}).json()["id"]
sg_fur = c.post(f"{V1}/furniture", json={"location_id": sg_loc, "name": "SyncRegal"}).json()["id"]
sg_slot = c.post(f"{V1}/slots", json={"furniture_id": sg_fur, "name": "SyncFach"}).json()["id"]
it_sync = c.post(f"{V1}/items", json={"name": "SyncItem", "slot_id": sg_slot, "quantity": 1, "tags": []}).json()
check("create: location_id wird zum Fach synchron gesetzt", it_sync.get("location_id") == sg_loc, str(it_sync))
other_loc = c.post(f"{V1}/locations", json={"name": "SyncOrt2"}).json()["id"]
bad = c.post(f"{V1}/items", json={"name": "Mismatch", "slot_id": sg_slot, "location_id": other_loc, "quantity": 1, "tags": []})
check("create: widerspruechlicher Ort wird abgelehnt", bad.status_code == 400, str(bad.status_code))
# Teilbaum: SyncOrt > SyncOrt-Kind > Mebel > Fach > Item (aus 23 oben)
sg_child = c.post(f"{V1}/locations", json={"name": "SyncOrt-Kind", "parent_id": sg_loc}).json()["id"]
sg_fur2 = c.post(f"{V1}/furniture", json={"location_id": sg_child, "name": "KindRegal"}).json()["id"]
sg_slot2 = c.post(f"{V1}/slots", json={"furniture_id": sg_fur2, "name": "KindFach"}).json()["id"]
kind_item = c.post(f"{V1}/items", json={"name": "KindItem", "slot_id": sg_slot2, "quantity": 1, "tags": []}).json()
del_parent = c.delete(f"{V1}/locations/{sg_loc}")
check("loeschschutz: Oberort mit Items im Teilbaum wird abgelehnt", del_parent.status_code == 409, str(del_parent.status_code))
# Erst Items raus, dann leeren Unterort und leeren Oberort loeschen muss gehen
c.delete(f"{V1}/items/{it_sync['id']}")
c.delete(f"{V1}/items/{kind_item['id']}")
c.delete(f"{V1}/locations/{sg_child}")
empty_parent = c.delete(f"{V1}/locations/{sg_loc}")
check("loeschschutz: leerer Oberort laesst sich loeschen", empty_parent.status_code == 204, str(empty_parent.status_code))
c.delete(f"{V1}/furniture/{sg_fur}")
c.delete(f"{V1}/locations/{other_loc}")

# --- 24. Item-Attribute (Schluessel-Wert-Paare, z. B. Netzteile) ---
nt_loc = c.post(f"{V1}/locations", json={"name": "AttrOrt"}).json()["id"]
nt_fur = c.post(f"{V1}/furniture", json={"location_id": nt_loc, "name": "AttrRegal"}).json()["id"]
nt_slot = c.post(f"{V1}/slots", json={"furniture_id": nt_fur, "name": "AttrFach"}).json()["id"]
r = c.post(
    f"{V1}/items",
    json={
        "name": "Graues Netzteil",
        "quantity": 1,
        "slot_id": nt_slot,
        "tags": [],
        "attributes": [
            {"key": "Spannung", "value": "12 V"},
            {"key": "Stromstaerke", "value": "2 A"},
            {"key": "Polaritaet", "value": "Mitte positiv"},
            {"key": "   ", "value": "Leerzeile wird ignoriert"},
        ],
    },
)
check("create item mit Attributen (Leerzeile ignoriert)", r.status_code == 201 and len(r.json()["attributes"]) == 3, r.text)
nt_id = r.json()["id"]
check(
    "Attribute in Formularreihenfolge zurueckgegeben",
    [a["key"] for a in r.json()["attributes"]] == ["Spannung", "Stromstaerke", "Polaritaet"],
    str(r.json()["attributes"]),
)
r = c.get(f"{V1}/items/attributes/keys")
check("attribut-keys liefert genutzte Schluessel", r.status_code == 200 and "Spannung" in r.json(), r.text)
r = c.get(f"{V1}/search", params={"q": "12V"})
names = [i["name"] for i in r.json()["results"]]
check("suche findet Attributwert '12 V' bei Query '12V'", "Graues Netzteil" in names, str(names))
r = c.get(f"{V1}/search", params={"q": "polaritaet"})
names = [i["name"] for i in r.json()["results"]]
check("suche findet Attribut-Schluessel", "Graues Netzteil" in names, str(names))
r = c.get(f"{V1}/search/places", params={"q": "12V"})
check(
    "orte-suche findet Attributwert",
    r.status_code == 200 and any("AttrRegal" in p["path_str"] for p in r.json()["results"]),
    r.text,
)
r = c.get(f"{V1}/export/json")
exp = [i for i in r.json()["items"] if i["id"] == nt_id]
check(
    "export enthaelt Attribute",
    exp and [a["key"] for a in exp[0]["attributes"]] == ["Spannung", "Stromstaerke", "Polaritaet"],
    str(exp[0]["attributes"]) if exp else "item fehlt",
)
r = c.patch(f"{V1}/items/{nt_id}", json={"attributes": [{"key": "Ausgangsspannung", "value": "24 V"}]})
check(
    "update ersetzt Attribute komplett",
    r.status_code == 200
    and len(r.json()["attributes"]) == 1
    and r.json()["attributes"][0]["key"] == "Ausgangsspannung",
    r.text,
)
c.delete(f"{V1}/items/{nt_id}")
c.delete(f"{V1}/furniture/{nt_fur}")
c.delete(f"{V1}/locations/{nt_loc}")

# --- 25. Item-Verlauf (Audit-Log) ---
h_loc = c.post(f"{V1}/locations", json={"name": "HistOrt"}).json()["id"]
h_loc2 = c.post(f"{V1}/locations", json={"name": "HistOrt2"}).json()["id"]
h_item = c.post(
    f"{V1}/items", json={"name": "HistItem", "location_id": h_loc, "quantity": 1, "tags": []}
).json()["id"]
ev = c.get(f"{V1}/items/{h_item}/events").json()
check(
    "verlauf: neues Item hat created-Ereignis mit Pfad",
    len(ev) == 1 and ev[0]["event_type"] == "created" and ev[0]["payload"]["path"] == "HistOrt",
    str(ev),
)
c.patch(f"{V1}/items/{h_item}", json={"name": "HistItem2", "notes": "Test"})
ev = c.get(f"{V1}/items/{h_item}/events").json()
upd = next((e for e in ev if e["event_type"] == "updated"), None)
check(
    "verlauf: updated nennt die geaenderten Felder",
    upd is not None and set(upd["payload"]["fields"]) == {"name", "notes"},
    str(upd),
)
c.patch(f"{V1}/items/{h_item}", json={"location_id": h_loc2})
ev = c.get(f"{V1}/items/{h_item}/events").json()
mv = next((e for e in ev if e["event_type"] == "moved"), None)
check(
    "verlauf: moved nennt alten und neuen Pfad",
    mv is not None and mv["payload"]["from"] == "HistOrt" and mv["payload"]["to"] == "HistOrt2",
    str(mv),
)
c.patch(f"{V1}/items/{h_item}", json={"lent_to": "Max", "lent_where": "Baustelle"})
ev = c.get(f"{V1}/items/{h_item}/events").json()
le = next((e for e in ev if e["event_type"] == "lent"), None)
check(
    "verlauf: lent nennt Person und Ort",
    le is not None and le["payload"]["to"] == "Max" and le["payload"]["where"] == "Baustelle",
    str(le),
)
c.patch(f"{V1}/items/{h_item}", json={"clear_lent": True})
ev = c.get(f"{V1}/items/{h_item}/events").json()
check(
    "verlauf: returned nach Zuruecknehmen",
    any(e["event_type"] == "returned" for e in ev),
    str(ev),
)
copies = c.post(f"{V1}/items/{h_item}/duplicate", json={"count": 2}).json()
cev = c.get(f"{V1}/items/{copies[0]['id']}/events").json()
check(
    "verlauf: Duplikat traegt duplicated-Ereignis",
    len(cev) == 1 and cev[0]["event_type"] == "duplicated" and cev[0]["payload"]["from_name"] == "HistItem2",
    str(cev),
)
seed = c.get(f"{V1}/search", params={"q": "Lego Set 75192"}).json()["results"][0]["id"]
sev = c.get(f"{V1}/items/{seed}/events").json()
check(
    "verlauf: Bestandsitem hat Backfill-created-Ereignis",
    any(e["event_type"] == "created" for e in sev),
    str(sev),
)
for cid in (copies[0]["id"], copies[1]["id"], h_item):
    c.delete(f"{V1}/items/{cid}")
c.delete(f"{V1}/locations/{h_loc2}")
c.delete(f"{V1}/locations/{h_loc}")

# ---- 26. JSON-Import / Restore -------------------------------------------
# Der Import ist ein Voll-Ersatz: Snapshot laden, Daten aendern, Snapshot
# zurueckspielen — alles muss auf den Snapshot-Zustand zurueckkommen.
print("\n26. JSON-Import (Restore)")
import copy
import glob

r = c.get(f"{V1}/export/json")
check("import: Export liefert JSON", r.status_code == 200)
snapshot = r.json()
snap_item_count = len(snapshot["items"])
snap_loc_count = len(snapshot["locations"])
snap_first = next((x for x in snapshot["items"] if x["id"] == 1), None)

# Aenderungen, die der Import wieder wegmachen muss
r = c.post(f"{V1}/locations", json={"name": "Import-Pruefort"})
check("import: Pruefort angelegt", r.status_code == 201, r.text[:80])
tmp_loc = r.json()["id"]
r = c.post(f"{V1}/items", json={"name": "Import-Pruefitem", "location_id": tmp_loc, "quantity": 1, "tags": []})
check("import: Pruefitem angelegt", r.status_code == 201)
tmp_item = r.json()["id"]

r = c.post(f"{V1}/import/json", json=snapshot)
check("import: Restore 200", r.status_code == 200, r.text[:120])
if r.status_code == 200:
    res = r.json()
    check(
        "import: Counts passen zum Snapshot",
        res["items"] == snap_item_count and res["locations"] == snap_loc_count,
        str(res),
    )
check("import: Pruefort nach Restore weg", c.get(f"{V1}/locations/{tmp_loc}").status_code == 404)
check("import: Pruefitem nach Restore weg", c.get(f"{V1}/items/{tmp_item}").status_code == 404)
r = c.get(f"{V1}/items/1")
check(
    "import: Seed-Item mit Original-ID zurueck",
    r.status_code == 200 and snap_first is not None and r.json()["name"] == snap_first["name"],
)
check("import: Item-Anzahl zurueck auf Snapshot", len(c.get(f"{V1}/items").json()) == snap_item_count)

_root = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
backups = glob.glob(os.path.join(_root, "data", "uploads", "backups", "pre-restore-*.json"))
check("import: Pre-Restore-Backup geschrieben", len(backups) >= 1, str(backups))

# Fehlende Bilder werden uebersprungen (nicht erfunden)
fake = copy.deepcopy(snapshot)
fake["items"][0]["images"].append(
    {"id": 999999, "file_path": "originals/gibt-es-nicht.jpg",
     "thumb_path": "thumbs/gibt-es-nicht.webp", "sort_order": 99}
)
r = c.post(f"{V1}/import/json", json=fake)
check(
    "import: fehlendes Bild uebersprungen",
    r.status_code == 200 and r.json()["skipped_images"] >= 1,
    r.text[:120],
)

# Fremde/ungueltige Dateien werden abgelehnt — ohne dass etwas passiert
r = c.post(f"{V1}/import/json", json={
    "app": "fremd", "version": 1,
    "locations": [], "furniture": [], "slots": [], "tags": [], "items": [],
})
check("import: fremdes Format abgelehnt", r.status_code == 400)
check("import: Ablehnung laesst Daten unangetastet", c.get(f"{V1}/items/1").status_code == 200)

# ---- 27. Dashboard (Uebersicht) --------------------------------------------
print("\n27. Dashboard (Uebersicht)")
from datetime import date as _date, timedelta as _td

r = c.get(f"{V1}/dashboard")
check("dashboard: liefert JSON", r.status_code == 200, r.text[:120])
dash = r.json()
check(
    "dashboard: alle Schluessel vorhanden",
    all(k in dash for k in ("warranty_expired", "warranty_soon", "lent", "recent", "no_photo_count", "no_photo_items")),
)

# Items fuer die vier Karten anlegen
dash_loc = c.post(f"{V1}/locations", json={"name": "Dash-Ort"}).json()["id"]
today = _date.today()
dash_ids = {}
dash_ids["abgelaufen"] = c.post(f"{V1}/items", json={
    "name": "Dash-Abgelaufen", "location_id": dash_loc, "quantity": 1, "tags": [],
    "purchase_date": (today - _td(days=800)).isoformat(), "warranty_months": 12,
}).json()["id"]
dash_ids["bald"] = c.post(f"{V1}/items", json={
    "name": "Dash-Bald", "location_id": dash_loc, "quantity": 1, "tags": [],
    "purchase_date": (today - _td(days=330)).isoformat(), "warranty_months": 12,
}).json()["id"]
dash_ids["verliehen"] = c.post(f"{V1}/items", json={
    "name": "Dash-Verliehen", "location_id": dash_loc, "quantity": 1, "tags": [],
}).json()["id"]
dash_ids["frisch"] = c.post(f"{V1}/items", json={
    "name": "Dash-Frisch", "location_id": dash_loc, "quantity": 1, "tags": [],
}).json()["id"]
c.patch(f"{V1}/items/{dash_ids['verliehen']}", json={"lent_to": "Max", "lent_where": "Testweg"})

r = c.get(f"{V1}/dashboard")
dash = r.json()
check("dashboard: abgelaufene Garantie gelistet",
      any(e["id"] == dash_ids["abgelaufen"] for e in dash["warranty_expired"]), str(dash["warranty_expired"])[:120])
check("dashboard: bald ablaufende Garantie gelistet",
      any(e["id"] == dash_ids["bald"] for e in dash["warranty_soon"]), str(dash["warranty_soon"])[:120])
check("dashboard: Verliehen gelistet",
      any(e["id"] == dash_ids["verliehen"] for e in dash["lent"]), str(dash["lent"])[:120])
check("dashboard: frisch erfasst in 'recent'",
      any(e["id"] == dash_ids["frisch"] for e in dash["recent"]))
check("dashboard: Items ohne Foto gezaehlt",
      dash["no_photo_count"] >= 4 and any(e["id"] == dash_ids["frisch"] for e in dash["no_photo_items"]),
      str(dash["no_photo_count"]))
check("dashboard: Eintraege haben id/name/path/thumb_url",
      all(set(("id", "name", "path", "thumb_url")) <= set(e) for e in dash["no_photo_items"][:5]))

# Cleanup
for _iid in dash_ids.values():
    c.delete(f"{V1}/items/{_iid}")
c.delete(f"{V1}/locations/{dash_loc}")

# ---- 28. NAS-Backup (Konfiguration + manueller Lauf) -----------------------
print("\n28. NAS-Backup (Auto-Backup)")
import json as _json

# Konfiguration lesen
r = c.get(f"{V1}/backup/config")
check("backup: config liefert JSON", r.status_code == 200, r.text[:120])
bcfg = r.json()
check(
    "backup: alle config-Schluessel vorhanden",
    all(k in bcfg for k in ("enabled", "interval_hours", "keep", "subfolder",
                            "last_run_at", "last_status", "target_dir", "target_ok")),
    str(sorted(bcfg.keys())),
)
check("backup: Defaults (24h-Intervall, 10 Sets)",
      bcfg["interval_hours"] == 24 and bcfg["keep"] == 10, str(bcfg))

# Konfiguration aendern (Intervall + Aufbewahrung)
r = c.patch(f"{V1}/backup/config", json={"interval_hours": 12, "keep": 5})
check("backup: config patchen", r.status_code == 200, r.text[:120])
bcfg = r.json()
check("backup: geaenderte Werte zurueckgegeben",
      bcfg["interval_hours"] == 12 and bcfg["keep"] == 5, str(bcfg))

# Pfad-Traversierung im Unterordner wird abgelehnt
r = c.patch(f"{V1}/backup/config", json={"subfolder": "../etc"})
check("backup: Unterordner-Traversierung abgelehnt", r.status_code == 400, r.text[:120])

# Manueller Lauf schreibt ein komplettes Set ins Zielverzeichnis
r = c.post(f"{V1}/backup/run")
check("backup: manueller Lauf antwortet", r.status_code == 200, r.text[:120])
run = r.json()
check("backup: Lauf-Status 'ok'", run.get("status") == "ok", str(run))
dest = os.path.join(bcfg["target_dir"], bcfg["subfolder"]) if bcfg["subfolder"] else bcfg["target_dir"]
if run.get("status") == "ok":
    jpath = os.path.join(dest, run["json"])
    check("backup: JSON-Datei geschrieben", os.path.isfile(jpath), jpath)
    if os.path.isfile(jpath):
        try:
            data = _json.load(open(jpath, encoding="utf-8"))
            check("backup: JSON ist VaultGrid-Export (app/version/items)",
                  data.get("app") == "vaultgrid" and "version" in data and "items" in data)
        except Exception as exc:
            check("backup: JSON lesbar", False, str(exc))
    upath = os.path.join(dest, run["uploads"])
    check("backup: Foto-Archiv (tar.gz) geschrieben", os.path.isfile(upath), upath)

# Erfolg in der Konfiguration gespiegelt
bcfg = c.get(f"{V1}/backup/config").json()
check("backup: last_status 'ok' nach Lauf", bcfg["last_status"] == "ok", str(bcfg))
check("backup: last_run_at gesetzt", bool(bcfg["last_run_at"]), str(bcfg))

# Aktivieren/Deaktivieren — am Ende zuruecksetzen, damit der Scheduler nicht eingreift
r = c.patch(f"{V1}/backup/config", json={"enabled": True})
check("backup: aktivieren", r.status_code == 200 and r.json()["enabled"] is True, r.text[:120])
r = c.patch(f"{V1}/backup/config",
            json={"enabled": False, "interval_hours": 24, "keep": 10, "subfolder": ""})
check("backup: deaktivieren + Defaults zuruecksetzen",
      r.status_code == 200 and r.json()["enabled"] is False and r.json()["subfolder"] == "", r.text[:120])

print(f"\n{ok} PASS / {fail} FAIL")
sys.exit(1 if fail else 0)
