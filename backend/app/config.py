import os

DATABASE_URL = os.getenv("DATABASE_URL", "sqlite:///./vaultgrid.db")
UPLOAD_DIR = os.getenv("UPLOAD_DIR", os.path.join(os.getcwd(), "data", "uploads"))
THUMB_MAX_SIZE = int(os.getenv("THUMB_MAX_SIZE", "400"))
# Originale werden vor dem Speichern verkleinert (lange Kante) und als JPEG
# abgelegt (bei echter Transparenz, z. B. KI-Freistellungen, als PNG), damit
# die Bilder auf dem Pi nicht zu viel Platz beanspruchen — in der App visuell
# kaum unterscheidbar.
ORIG_MAX_SIZE = int(os.getenv("ORIG_MAX_SIZE", "2048"))
ORIG_QUALITY = int(os.getenv("ORIG_QUALITY", "85"))
