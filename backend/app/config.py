import os

DATABASE_URL = os.getenv("DATABASE_URL", "sqlite:///./vaultgrid.db")
UPLOAD_DIR = os.getenv("UPLOAD_DIR", os.path.join(os.getcwd(), "data", "uploads"))
THUMB_MAX_SIZE = int(os.getenv("THUMB_MAX_SIZE", "400"))
