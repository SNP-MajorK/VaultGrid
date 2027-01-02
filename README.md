# VaultGrid 🗄️

Selbst gehostetes, lokales Hausinventar-System: erfasse und finde Gegenstände bis auf Schrank-, Regal- oder Schubladen-Ebene — z. B. `1.OG > Kinderzimmer > Wandschrank > Schublade 3 > Lego Set 75192`.

**Features im Überblick:**

- 📍 **Lagerorte als Baum** — Objekte/Räume → Möbel → Fächer/Kartons; Items können auch direkt am Möbel liegen
- 🎯 **Hybrid-Orts-Picker** — Drei Zonen: Zuletzt verwendet (Chips), Suche, ausklappbarer Baum; auf beiden Seiten (Neu erfassen + Bearbeiten)
- 📸 **Fotos** — per Kamera oder Galerie erfassen, nachträglich hinzufügen, um 90° drehen, Hintergrund per KI im Browser freistellen (kein Cloud-Upload)
- 🏷️ **Tags, Attribute & QR-Labels** — Tag-Eingabe mit Autovervollständigung, freie Schlüssel-Wert-Paare (z. B. Spannung), QR-Codes zum Drucken (Dymo) und Scannen
- ⏳ **Verleih-Verwaltung** — Items als verliehen/in Benutzung markieren; auf einen Blick, was wo unterwegs ist und wohin es zurück gehört
- 📋 **Duplizieren** — Mengen in Einzelstücke aufteilen; Fotos und Infos werden mitkopiert
- 🕘 **Item-Historie** — Timeline pro Item: erfasst, bearbeitet, umgezogen, verliehen/zurück, dupliziert — mit Relativzeit
- 🧾 **Kaufdatum & Garantie** — Kauf-Infos pro Item, berechnetes Garantie-Ablaufdatum mit statusfarbiger Anzeige
- 🔍 **Suche, Backup & Dark Mode** — Volltextsuche über alles (inkl. Attribute), JSON-Export & -Restore, NAS-Auto-Backup, helles/dunkles Design
- 🏠 **Übersicht** — vier Karten: abgelaufende & bald ablaufende Garantie, verliehene Items, zuletzt erfasste, Items ohne Foto

## Tech-Stack

| Service   | Technologie |
|-----------|-------------|
| `db`      | PostgreSQL 16 (Alpine) |
| `backend` | Python 3.12 · FastAPI · SQLAlchemy 2.0 · Alembic · Pillow |
| `frontend`| React + Vite + TypeScript + Tailwind (via Nginx, `/api`-Proxy auf Backend) |

## Schnellstart

```bash
cp .env.example .env      # POSTGRES_PASSWORD setzen!
docker compose up -d --build
```

- App: `http://<server>:9080` (Port über `HTTP_PORT` in `.env` änderbar)
- API-Doku (Swagger): `http://<server>:9080/api/docs`

Beim ersten Start wandert die Alembic-Migration automatisch, und bei `SEED_ON_START=1`
werden Beispiel-Daten angelegt (Keller > Großer Schrank > Karton 04 > Weihnachtsdeko,
Keller > Unter der Treppe > Zelt, 1.OG > Kinderzimmer > Wandschrank > Schublade 3 > Lego Set 75192).
Der Seed ist idempotent — er greift nur, wenn noch keine Items existieren.

## Projektstruktur

```
VaultGrid/
├── docker-compose.yml      # db + backend + frontend, Volumes pgdata & uploads
├── .env.example            # POSTGRES_USER/_PASSWORD, SEED_ON_START, HTTP_PORT, NAS_BACKUP_DIR
├── backend/
│   ├── app/                # FastAPI-App (Router: locations, furniture, slots,
│   │   │                   #   items, tags, images, search, export, vault_import, dashboard, backup)
│   │   ├── models.py       # Datenmodell (Orte-Baum, Möbel, Slots, Items, Tags, Attribute, Bilder)
│   │   └── thumbnails.py   # Bild-Upload -> Original + WebP-Daumen (max 400 px)
│   ├── alembic/            # Migrationen (0001–0008)
│   ├── seed.py             # Beispiel-Daten (CLI: python seed.py [--force])
│   └── entrypoint.sh       # migrate -> seed -> uvicorn
└── frontend/               # React/Vite/Tailwind, Nginx-Config mit SPA-Fallback
```

## API-Kernpunkte

- `GET /api/v1/search?q=` — sucht in Item-Name/-Code/-Notizen, Tags, **Attributen**
  (Schlüssel und Wert, Leerzeichen egal) **und** dem
  vollständigen Ortspfad (Treffer wie „Schublade 3“ oder „Keller“ finden alle Items darin).
  Liefert Breadcrumb-Pfad + erstes Thumbnail. Optional `&tag=` zum Filtern.
- `GET /api/v1/search/all?q=` — dieselbe Suche kombiniert: Items **und** Lagerorte in
  einem Request (ein Roundtrip, ein gemeinsamer Backend-Index). Die Frontend-Suche
  nutzt diesen Endpoint; `/search` und `/search/places` bleiben für Skripte bestehen.
- `GET /api/health` — Healthcheck für Docker/Überwachung (`{"status":"ok"}`);
  backend und frontend haben eigene Container-Healthchecks, der Stack startet in
  der Reihenfolge db → backend → frontend.
- `POST /api/v1/images/upload/{item_id}` — Multi-Upload (multipart, max 15 MB/Datei,
  max 10 Dateien), legt WebP-Thumbnails (max 400 px) unter `UPLOAD_DIR` ab.
  Originale werden auf max. 2048 px (lange Kante, per `ORIG_MAX_SIZE` einstellbar)
  verkleinert und als JPEG (Qualität 85) gespeichert; animierte GIFs bleiben unverändert.
- `GET /api/v1/export/json` — Vollexport (Orte, Möbel, Slots, Items inkl. Pfade, Tags, Attribute, Bilder-Metadaten, Item-Verlauf).
- `POST /api/v1/import/json` — Restore aus einer Export-Datei: Voll-Ersatz in einer Transaktion (bei Fehlern Rollback), mit Pre-Restore-Backup; fehlende Bilddateien werden übersprungen.
- `GET /api/v1/dashboard` — Übersichts-Daten für die vier Karten: Garantie (abgelaufen/≤60 Tage), Verliehen, zuletzt erfasst (14 Tage), ohne Foto (Anzahl + erste 10).
- `GET /api/v1/items/{id}/events` — Item-Historie (Audit-Log), neuestes zuerst.
- `GET`/`PATCH /api/v1/backup/config` + `POST /api/v1/backup/run` — NAS-Auto-Backup: Konfiguration (Intervall, Aufbewahrung, Unterordner) lesen/ändern und manuellen Lauf starten.
- Löschschutz: Orte/Möbel/Fächer mit Items darin lassen sich nicht löschen (HTTP 409).
  Bei Orten zählt der ganze Teilbaum (Unterorte, deren Möbel und Fächer).
- Beim Erfassen (📸 + Neu) lässt sich der Lagerort im „Ort wählen“-Picker **direkt neu
  anlegen** — neuer Ort, neues Möbel, neues Fach bzw. Unterfach — ohne den Erfassungs-
  vorgang abzubrechen; sämtliche Ebenen stehen danach sofort zur Auswahl bereit.
- Fächer sind nachträglich bearbeitbar (Einstellungen → Ort → Möbel → Fach antippen →
  ✏️ Bearbeiten): Name, Typ (Boden/Schublade/Karton/Fach) und Code lassen sich jederzeit
  ändern — z. B. ein angelegtes „Fach“ später zu einem „Boden“ machen.
- Invariante: `Item.location_id` ist immer der Ort des Fachs (bzw. des direkten Ortes);
  Migration `0003_backfill_loc` ergänzt fehlende Werte aus dem Bestand.

## 🏷️ QR-Labels & Scannen

In **Einstellungen** (⚙️) zeigt bei jedem Ort, Möbel und Fach ein 🏷️-Button ein druckbares
QR-Label (auch in Möbel-/Fach-Ansicht und auf jeder Item-Seite). „🖨️ Drucken" druckt nur das
Label — ausschneiden, auf Schrank/Karton/Schublade kleben.

Der QR enthält einen Deep-Link (`http://<server>:9080/#/f3`): Handy-Kamera draufhalten →
die App öffnet sich direkt an dieser Stelle. Alternativ der **📷-Button auf der Suchseite**:
Foto vom QR machen → die App springt zum Ziel (anderer Text im QR wird als Suchbegriff genutzt).

*Hinweis:* Labels immer vom Server ausdrucken, über den sie später auch geöffnet werden
(gleiche Adresse, z. B. `http://raspberrypi:9080`), sonst verweist der QR ins Leere.

## ⏳ Verliehen / in Benutzung

Jedes Item kann als **verliehen** oder **in Benutzung** markiert werden — mit Person und optionalem Ort:

- Item öffnen → Bearbeiten → **⏳ Verliehen / gerade in Benutzung** ankreuzen, „An wen?“ und optional „Wo?“ eintragen. Das Startdatum setzt die App automatisch.
- Auf der Item-Seite erscheint ein auffälliges Banner mit **„↩️ Zurück — wieder im Haus“**, sobald der Gegenstand zurück ist (ein Klick genügt).
- Die **Suche** zeigt den Status direkt am Treffer (⏳ verliehen an Max · 📍 bei Opa).
- In **Einstellungen (⚙️)** listet der Abschnitt **„⏳ Außer Haus“** alles, was gerade unterwegs ist — inklusive „gehört nach“-Heimweg. Tippen öffnet das Item.

Der Status ist Teil des JSON-Backups (`/api/v1/export/json`).

## 📋 Duplizieren & Mengen aufteilen

Bei manchen Dingen lohnt sich die Menge-Feld nicht — etwa drei gleiche
Bohrmaschinen, von denen einzelne verliehen werden, weil der Verleih-Status
pro Item gilt und nicht alle drei gleichzeitig unterwegs sein müssen.
Dafür gibt es **Duplizieren**:

- Item öffnen → **Duplizieren** → Anzahl der Kopien wählen (1–50) → fertig.
  Jede Kopie wird ein **eigenes Item mit Menge 1** am gleichen Ort.
- Fotos, Tags, Attribute und Kauf-/Garantie-Infos werden **mitkopiert** — die
  Bilder als echte Dateikopien unter neuen Namen, damit das Löschen eines
  Items nie die Dateien eines anderen betrifft.
- Der **Verleih-Status wird nicht übernommen** — Kopien gelten als im Haus.
- Checkbox **„Original danach löschen (Menge aufteilen)"**: ein Item mit
  Menge N wird so in N Einzelstücke aufgeteilt und das Original verschwindet.
  Der Dialog schlägt als Anzahl automatisch die aktuelle Menge vor.
- API: `POST /api/v1/items/{id}/duplicate` mit `{"count": N, "delete_source": bool}`.

## 🕘 Item-Historie (Audit-Log)

Jedes Item speichert, **was wann passiert ist**. Unter den Aktions-Buttons
der Item-Seite gibt es die zugeklappte Sektion **„🕘 Verlauf"** — die
Timeline des Items, neuestes zuerst:

- 🆕 **Erfasst** — mit dem Lagerort zum Zeitpunkt der Erfassung
- ✏️ **Bearbeitet** — nennt die geänderten Felder beim Namen
  (z. B. „Bearbeitet: Name, Tags")
- 📦 **Versetzt** — alter und neuer Pfad (z. B. von „1.OG > Kinderzimmer"
  nach „Keller")
- ⏳ **Verliehen / 🏠 Zurück im Haus** — an wen und wo, und wann es
  zurückkam
- 📋 **Dupliziert** — von welchem Item die Kopie stammt

Bestandsitems werden beim Update **nachträglich versorgt** (Backfill): Jedes
Item bekommt einen Anlege-Eintrag aus seinem Anlegedatum, die Timeline ist
also nie leer. Die Einträge liegen in der lokalen Datenbank
(Tabelle `item_events`) und verschwinden mit dem Item.

- API: `GET /api/v1/items/{id}/events` — alle Ereignisse, neuestes zuerst.

## 🏠 Übersicht (Dashboard)

Der Tab **„🏠 Übersicht"** zeigt das ganze Inventar auf einen Blick — vier
Karten:

- **🛡️ Garantie** — Items, deren Garantie schon abgelaufen ist, plus die,
  die in den nächsten 60 Tagen ablaufen (jeweils mit Ablaufdatum).
- **⏳ Verliehen** — alles, was gerade außer Haus ist (an wen / wohin).
- **🆕 Zuletzt erfasst** — Items der letzten 14 Tage.
- **📷 Ohne Foto** — wie viele Items noch kein Foto haben (Liste der ersten
  10, der Rest ist per Suche zu finden).

Jeder Eintrag zeigt Thumbnail, Name und Lagerort-Pfad — ein Klick öffnet
das Item. Leere Karten melden „Alles im Haus. 🎉".
API: `GET /api/v1/dashboard`.

## 💾 Backup & Restore (JSON)

In den **Einstellungen (⚙️)** gibt es die Sektion **„💾 Sicherung\"**:

- **⬇️ Backup herunterladen** — lädt das komplette Inventar (Orte, Möbel,
  Fächer, Items, Tags, Attribute, Verlauf) als JSON-Datei herunter.
- **⤴️ Aus Backup wiederherstellen** — spielt eine solche Datei wieder ein.
  **Achtung:** Das ist ein *Voll-Ersatz* — das gesamte aktuelle Inventar wird
  dabei gelöscht und durch den Inhalt der Datei ersetzt. Der Server legt
  vorher automatisch ein Pre-Restore-Backup unter `uploads/backups/` ab
  (`pre-restore-<Zeitstempel>.json`).

Hinweise:

- Bilddateien sind **nicht** in der JSON-Datei enthalten (sie liegen in
  `UPLOAD_DIR`). Beim Restore werden Bilder nur neu verknüpft, wenn die
  Dateien auf dem Server noch existieren — fehlende Dateien werden
  übersprungen und in der Antwort gemeldet.
- Der Import prüft die Datei (`app: "vaultgrid"` + Version), **bevor** er
  etwas ändert — fremde oder kaputte Dateien werden abgelehnt, ohne dass
  etwas passiert.
- Der Restore läuft in einer einzigen Transaktion: Bei Fehlern wird alles
  zurückgerollt (alles oder nichts); die Original-IDs bleiben erhalten.
- API: `POST /api/v1/import/json` mit dem Export-JSON als Body.

## 🗄️ NAS-Auto-Backup

Zusätzlich zum manuellen JSON-Backup kann VaultGrid **automatisch** in ein NAS
sichern. Das NAS wird dafür **auf dem Host per NFS eingehängt** — Benutzer und
Passwort gibt es dabei nicht, die App schreibt schlicht in ein Verzeichnis.

**Einrichtung (einmalig, auf dem Host):**

1. NAS-Share per NFS mounten, z. B. nach `/mnt/vaultgrid-nas` (persistent über
   `/etc/fstab`).
2. In der `.env` den Host-Pfad angeben:
   `NAS_BACKUP_DIR=/mnt/vaultgrid-nas`
3. `docker compose up -d` — der Pfad wird als `/backup-target` in den
   Backend-Container gemountet.

> **Wichtig:** Der NFS-Mount muss **vor** `docker compose up` hängen. Sonst
> sieht der Container ein leeres Verzeichnis und die Backups würden „scheinbar"
> auf die lokale Platte geschrieben. Die Sektion **„🗄️ NAS-Backup"** zeigt
> daher oben an, ob das **Ziel beschreibbar** ist.

**In der App (Einstellungen → „🗄️ NAS-Backup"):**

- **Automatische Sicherung aktiv** — ein-/ausschaltbar.
- **Intervall** — standardmäßig alle 24 Stunden, frei einstellbar.
- **Letzte N Sicherungs-Sets behalten** — ältere werden automatisch gelöscht
  (Standard: 10).
- **Unterordner (optional)** — z. B. `vaultgrid`, um die Backups neben anderen
  Daten im Share abzulegen (Standard: leer = Mount-Wurzel).
- **▶️ Jetzt sichern** — sofortiger manueller Lauf.
- Oben der Status: **Ziel beschreibbar?**, letzte Sicherung + Erfolg/Fehler.

**Ein Sicherungs-Set besteht aus:**

- `vaultgrid-<zeitstempel>.json` — das komplette Inventar **inkl.
  Item-Historie** (dasselbe Format wie der manuelle Export).
- `vaultgrid-<zeitstempel>.uploads.tar.gz` — ein Archiv **aller
  Fotos/Dateien** (`UPLOAD_DIR`), damit auch die Bilder mitgesichert werden.

**Wiederherstellung:** Das Archiv so entspannen, dass `originals/` und `thumbs/`
wieder in `UPLOAD_DIR` liegen, dann das JSON über „⤴️ Aus Backup
wiederherstellen" importieren (das verknüpft die Bilder und stellt das Inventar
wieder her).

API: `GET`/`PATCH /api/v1/backup/config`, `POST /api/v1/backup/run`.

## 🧾 Kaufdatum & Garantie

Zum Prüfen, **wann die Garantie abläuft**, kann jedes Item optionale Kauf-Infos
bekommen — direkt bei der Erfassung (**📸 + Neu** → **🧾 Kauf & Garantie**) oder
später am Item (Item öffnen → Bearbeiten → **🧾 Kauf & Garantie**):

- **Kaufdatum** + **Garantiedauer in Monaten** (z. B. 24) — die App rechnet
  das Ablaufdatum live aus (im Formular als Vorschau sichtbar) und zeigt auf
  der Item-Seite eine statusfarbige Box:
  - 🟢 grün: Garantie läuft noch
  - 🟡 gelb: läuft in ≤ 60 Tagen ab (mit Rest Tagen)
  - 🔴 rot: abgelaufen (mit Datum)
- **Bestellnummer** und **Kaufort** — rein informativ, z. B. für die
  Rechnungsfindung beim Garantieantrag.
- Alle vier Felder sind **optional** und lassen sich gefahrlos wieder
  leeren (das Löschen der Felder wird übernommen, alte Werte verschwinden).
- Duplizieren erbt die Kauf-Infos — gleiches Produkt, gleicher Kaufbeleg.
- Im JSON-Backup (`/api/v1/export/json`) sind die Felder plus
  `warranty_expires` enthalten.

## 🔧 Attribute (technische Daten)

Jedes Item kann beliebige **Schlüssel-Wert-Paare** bekommen — z. B. für eine Netzteile-Kiste:
`Spannung: 12 V`, `Stromstärke: 2 A`, `Stecker: 5,5×2,1 mm`, `Polarität: Mitte positiv`.

- Bei der Erfassung (📸 + Neu → **🔧 Technische Daten**) und beim Bearbeiten als
  Attributzeilen pflegbar; das Schlüsselfeld schlägt bereits benutzte Schlüssel vor
  (Autovervollständigung), damit die Begriffe einheitlich bleiben.
- Erscheinen auf der Item-Seite und im JSON-Backup.
- **Die Suche durchsucht Attribute**: „12V“ findet ein Item mit `Spannung: 12 V`
  (Leerzeichen egal); der Abschnitt „📍 Lagerorte mit passenden Objekten“ findet
  ebenso die Orte, in denen dazu passende Gegenstände liegen.
- API: `GET /api/v1/items/attributes/keys` (bisher genutzte Schlüssel).

## 🖨️ Etiketten drucken (Dymo LabelWriter)

Im QR-Dialog unter 🏷️ kann zwischen **A4** und **DYMO-Formaten** gewählt werden (89×41, 57×32, 89×28, 89×36 mm). Der DYMO-Modus druckt maßstabsgetreu: QR links, Name + Ort rechts, ohne URL-Zeile.

1. **Treiber:** DYMO Connect for Desktop von support.dymo.com installieren (der LabelWriter 450 wird per USB erkannt).
2. Passende Rolle einlegen — die 41×89-mm-Rollen (41 mm quer zum Druckkopf, 89 mm in Vorschubrichtung) entsprechen dem Format „DYMO 89×41"; alternativ 30334 Mehrzweck (57×32 mm) oder das schmale Adressformat 30252 (89×28 mm). Falls dein Treiber 89×41 nicht listet, leg das Format einmalig als eigene Etikettengröße an (3,5 × 1,61 Zoll).
3. In VaultGrid 🏷️ → Format-Chip „DYMO 89×41" wählen → 🖨️ Drucken.
4. Im Druckdialog: Drucker = LabelWriter, Etikettenformat = dieselbe Größe, Skalierung **100 %**. Kommt das Label gedreht raus, im Dialog Querformat ↔ Hochformat wechseln.

Der LabelWriter 450 druckt max. 56 mm quer zum Druckkopf; alle angebotenen Formate bleiben darunter.

## 🌙 Dark Mode & frisches UI

- **Dark Mode** mit Umschalter ☀️/🌙 oben rechts in der Kopfzeile. Beim ersten Öffnen gilt die **Systemeinstellung** des Geräts; die manuelle Wahl wird pro Gerät gespeichert und beim Laden flackerfrei angewendet.
- Beide Modi durchgängig getestet: Suchergebnisse, Ort-Bäume, Gegenstandsseite (inkl. Verleih-Banner), Formulare, QR-Labels.
- UI-Schliff: Farbverlauf-Header, Bottom-Navigation als Pillen mit sicherem Abstand für Notch-Geräte, Fokus-Ringe in allen Eingabefeldern, abgerundete Karten. QR-Labels werden beim **Drucken** immer auf hellem Grund gedruckt (unabhängig vom Modus).

## 📍 Lagerorte nach Objekten durchsuchen

Die Suche hat zusätzlich den Abschnitt **„📍 Lagerorte mit passenden Objekten“**: Er findet die Fächer, Möbel und Orte, in denen Gegenstände liegen, deren Name/Code/Notizen/Tag zum Suchwort passen — inklusive Anzahl und Beispiel-Namen. Ein Tipp auf ein Ergebnis öffnet direkt den betreffenden Knoten im Einstellungs-Baum. API: `GET /api/v1/search/places?q=…&tag=…`.

## 🏷️ Tag-Eingabe mit Autovervollständigung

Beim Erfassen und Bearbeiten von Gegenständen zeigt die Tag-Eingabe passende vorhandene Tags als Dropdown (wie die Suche): Wer „Wei“ tippt, bekommt „#weihnachten“ angeboten und kann es per Klick oder Enter übernehmen — so entstehen keine Doppel-Tags durch Schreibvarianten. Schon vergebene Tags werden im Dropdown nicht mehr vorgeschlagen; Pfeiltasten navigation, Escape schließt.

## 📦 Gegenstand umlagern

Im Gegenstand unter **Bearbeiten → 📍 Lagerort** lässt sich der Aufbewahrungsort jederzeit ändern: erst Ort/Raum, dann Möbel und Fach wählen. Wer ein Gegenstand nur am Raum (nicht im Fach) lagern will, lässt Möbel/Fach auf „— direkt am Ort —“ bzw. „— kein Fach —“. Der übergeordnete Ort wird automatisch zum gewählten Fach synchronisiert.

## 🗄️ Items direkt am Möbel (z. B. Karton auf dem Schrank)

Nicht alles gehört in ein Fach: Kartons, Kisten oder Geräte stehen oft einfach **auf** einem Möbel. Dafür können Gegenstände jetzt direkt am Möbel hingelegt werden — ohne Fach-Pflicht:

- **Am Möbel:** In der Möbel-Ansicht gibt es den Abschnitt **„Direkt am Möbel“** mit einem „+ Item“-Button. Die Erfassung ist fertig auf „Ort > Möbel“ voreingestellt.
- **Beim Bearbeiten/Umlagern:** Im Ort-Picker steht beim Fach die Option „**— ohne Fach: direkt am Möbel —**“ zur Auswahl.
- **Pflicht nur eins:** Ein Gegenstand braucht genau einen Aufbewahrungsort — Fach (`slot_id`), direkt am Möbel (`furniture_id`) oder direkt am Ort (`location_id`). Der Raum wird in allen Fällen automatisch gesetzt.
- **Suche & Zählung:** Die Suche zeigt solche Gegenstände mit Pfad „Ort > Möbel“ und gruppiert sie unter ihrem Möbel; die Item-Zählung eines Möbels und sein Löschschutz berücksichtigen sie mit.

## 📸 Foto: Kamera oder Galerie

Beim Erfassen und beim Hinzufügen zu einem Gegenstand gibt es getrennte Auslöser: **„📷 Foto aufnehmen"** öffnet direkt die Kamera (`capture="environment"`), **„🖼️ Aus Galerie"** öffnet die Dateien-/Galerie-Auswahl des Betriebssystems. Ein einziger Button hat beides vermischt — auf dem Handy (Chrome) erzwang `capture` aber stets die reine Kamera, sodass die Galerie nicht erreichbar war. Jetzt wählt der Nutzer bewusst.

## 🔄 Bilder drehen

Handyfotos landen oft quer oder verkehrt herum in der Inventar-Übersicht. Jedes Bild hat einen **„↻"** -Button (in der Galerie wie im Großbild-Modal): Ein Klick dreht das Bild um 90 Grad im Uhrzeigersinn — **nachhaltig**, nicht nur zur Anzeigezeit. Das Backend dreht Original *und* Thumbnail auf der Platte (Pillow, atomar über Temp-Datei + `os.replace`), damit auch Export, Backup und QR-Ansichten die korrekte Ausrichtung haben. Die Bild-URLs tragen einen `?v=`-Parameter (Datei-Zeitstempel), wodurch der 7-Tage-Browser-Cache automatisch gebrochen wird — ohne manuelles Neuladen. Animierte GIFs werden mit einer klaren Meldung abgelehnt, da das Neu-Encodieren die Animation zerstören würde.

## ✨ Hintergrund freistellen (On-Device-KI)

Jedes Foto in der Erfassung hat einen **„✨ Freistellen"** Button: Die KI (`@imgly/background-removal`, Modell IS-Net) entfernt den Hintergrund **komplett im Browser** — keine Cloud, kein Upload, keine API-Key; bis zum Speichern verlässt nichts das Gerät. Das Ergebnis wird als PNG mit echtem Transparenzkanal hochgeladen; die Vorschau zeigt es auf einem Schachbrett-Hintergrund, und ein Toggle wechselt jederzeit zwischen Freistellung und Original.

- **Self-gehostet statt CDN:** Die Modell-/WASM-Dateien (~76 MB: quantisiertes Modell + WASM-Runtime) werden per `frontend/scripts/fetch-bg-removal-models.mjs` vom IMG.LY-CDN geladen und im Frontend-Image mitgebaut (`public/bg-removal/`). Der erste Klick lädt sie damit vom eigenen Pi (LAN/WLAN) statt von extern; danach cached der Browser sie über die Cache API.
- **Schlank integriert:** Die ML-Bibliothek wird per dynamischem Import geladen — das Grund-Bundle wächst nur um ~4 kB.
- **Modellwahl:** `isnet_quint8` (~40 MB) — für Inventar-Fotos ausreichend genau und auf dem Pi/Phone schnell. Eingaben werden vor der Inferenz auf max. 1600 px begrenzt.
- **Fehlerfall:** Schlägt das Laden fehl (z. B. Dateien fehlen im Image), zeigt die App eine klare Meldung statt einem rohen Stack-Trace.

## ⚡ Performance

Die App ist auf schlanke Ladezeiten auf dem Pi ausgelegt:

- **Kleines Grund-Bundle (~200 kB):** Die schweren Bibliotheken `jsqr` (QR-Scannen) und `qrcode` (Label-Dialog) werden per dynamischem Import nur geladen, wenn sie wirklich gebraucht werden.
- **API-Cache (4 s):** wiederholte `GET`s innerhalb weniger Sekunden (Tab-Wechsel, Zurück-Navigieren) kommen aus dem In-Memory-Cache statt neue Runden zum Backend zu drehen; jeder Schreibvorgang invalidiert den Cache.
- **Abbrechbare Suche:** alte, noch laufende Suchanfragen werden beim nächsten Tastendruck abgebrochen (`AbortController`), damit verspätete Antworten alte Ergebnisse nicht mehr überschreiben.
- **Browser-Caching:** Vite-Assets (`/assets/*`, dateinamen-gehasht) werden 1 Jahr lang als `immutable` gecacht, `index.html` nicht; hochgeladene Bilder/Thumbnails bekommen einen 7-Tage-`Cache-Control`-Header.
- **nginx komprimiert jetzt auch JS:** das Bundle war bisher unkomprimiert, weil nginx `.js` auf `text/javascript` mappt (ab 1.21) — der gzip-Eintrag fehlte.

## Backup

Alles persistente liegt in zwei Docker-Volumes:

```bash
# Postgres-Daten
docker compose exec -T db pg_dump -U vaultgrid vaultgrid > backup_$(date +%F).sql

# Bilder (Originale + Thumbnails)
docker run --rm -v vaultgrid_uploads:/data -v "$PWD":/backup alpine \
  tar czf /backup/uploads_$(date +%F).tar.gz -C /data .
```

Restore: `psql` aus dem SQL-Dump einspielen, Uploads-Tar in das Volume entpacken.
(Namen der Volumes prüfen: `docker volume ls`.)

## Entwicklung ohne Docker

```bash
# Backend (SQLite-Fallback + eigener venv)
cd backend && uv venv --python 3.12 .venv && uv pip install -r requirements.txt httpx
DATABASE_URL="sqlite:///./dev.db" UPLOAD_DIR=./uploads alembic upgrade head
python seed.py
uvicorn app.main:app --reload --port 9011

# Frontend (Dev-Server auf :9050, Proxy auf :9011)
cd frontend && npm install && npm run dev
```

Smoke-Test gegen eine laufende Backend-Instanz:

```bash
cd backend && python tests/api_smoke_test.py            # gegen http://127.0.0.1:9011
VAULTGRID_BASE=http://<server>:9080 python tests/api_smoke_test.py   # gegen den Deploy-Stack
```

## 🤖 KI-Unterstützung

Die Entwicklung dieses Projekts erfolgte mit Unterstützung lokaler KI-Modelle
(Qwen 3.8 und Qwen 4.0, lokal betrieben).

## Versionierung

Einzige Quelle der Wahrheit ist `backend/app/__init__.py` (`__version__`). Die
Version erscheint an drei Stellen: Swagger unter `/api/docs`, dem
`/api/health`-Endpoint (Feld `version`) und unten im Tab „Einstellungen".

Bei Änderungen: `__version__` hochzählen, committen und mit einem Tag
markieren (`git tag -a vX.Y.Z -m "..." && git push origin vX.Y.Z`).

## Lizenz

MIT-Lizenz — siehe [LICENSE](LICENSE). Die App ist frei nutzbar, veränderbar und
weitergebbar; einzige Bedingung: der Copyright-Verweis (und der Lizenztext)
bleibt bei Weiterverwendung erhalten.
