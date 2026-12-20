"""Submit large local files and follow the durable queue until completion."""
import argparse
from pathlib import Path
import sys
import time

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from services.jobs import jobs


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("paths", nargs="+", type=Path)
    parser.add_argument("--detailed", action="store_true", help="Generate topics and prerequisites")
    args = parser.parse_args()
    pending = set()
    jobs.start()
    for path in args.paths:
        ext = path.suffix[1:].lower()
        if ext not in ("pdf", "pptx", "mp4", "mkv", "webm", "mov", "wav", "mp3"):
            parser.error(f"Unsupported format: {path}")
        kind = ext if ext in ("pdf", "pptx") else "video"
        with path.open("rb") as stream:
            job = jobs.submit(kind, path.name, stream, detailed=args.detailed)
        if job["status"] in ("failed", "paused"):
            jobs.control(job["id"], "resume")
        elif args.detailed and job["status"] == "ready" and not job["detailed"]:
            jobs.control(job["id"], "enhance")
        pending.add(job["id"])
    failed = False
    while pending:
        for key in pending.copy():
            job = jobs.get(key)
            print(job["name"], job["status"], job["stage"], f'{job["completed"]}/{job["total"]}',
                  job.get("error", ""), job.get("last_warning", ""), flush=True)
            if job["status"] in ("failed", "ready", "paused"):
                pending.remove(key)
                failed |= job["status"] != "ready"
        if pending:
            time.sleep(3)
    return int(failed)


if __name__ == "__main__":
    raise SystemExit(main())
