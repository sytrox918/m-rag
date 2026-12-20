import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from storage.postgres import initialize

if __name__ == "__main__":
    initialize()
    print("Library initialized.")
