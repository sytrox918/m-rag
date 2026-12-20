"""Small reproducible retrieval/grounding benchmark. All inputs are synthetic."""
import io
import os
from pathlib import Path
import statistics
import sys
import tempfile
import time

import pymupdf

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

PAGES = [
    "In trial K the water reached 73 degrees Celsius. The container was copper.",
    "In trial M the water reached 41 degrees Celsius. The container was glass.",
    "Group Finch completed 28 exercises. Group Robin completed 19 exercises.",
    "The optical sensor samples light at 500 hertz. A violet filter covers the sensor.",
    "The west greenhouse houses 34 orchids and uses a timed irrigation system.",
    "The east greenhouse houses 12 ferns. Watering is manual.",
    "The lidar prototype uses a pulsed laser with a range of 65 meters.",
    "The control rover has six wheels. Its wheelbase measures 120 centimeters."
]
# question, relevant pages, expected substrings, coverage
CASES = [
    ("What temperature did trial K reach?", {1}, ["73"], "FULL"),
    ("Which material was the trial M container made of?", {2}, ["glass"], "FULL"),
    ("How many exercises did Group Finch complete?", {3}, ["28"], "FULL"),
    ("What is the sampling frequency of the optical sensor?", {4}, ["500"], "FULL"),
    ("Which filter covers the sensor on page 4?", {4}, ["violet"], "FULL"),
    ("How many orchids grow in the west greenhouse?", {5}, ["34"], "FULL"),
    ("What is the range of the lidar prototype?", {7}, ["65"], "FULL"),
    ("What is the wheelbase on page 8?", {8}, ["120"], "FULL"),
    ("Compare the temperatures on pages 1 and 2.", {1, 2}, ["73", "41"], "FULL"),
    ("On page 1, give trial K's temperature and the name of its operator.", {1}, ["73"], "PARTIAL"),
    ("In which year was the lidar prototype invented?", set(), [], "INSUFFICIENT"),
    ("Who founded the city of New York?", set(), [], "INSUFFICIENT")
]


def evaluate(root):
    os.environ.update(DATA_DIR=str(root), ASSETS_DIR=str(root / "assets"), DATABASE_BACKEND="sqlite")
    from services.jobs import jobs
    from services.answer_service import answer_service
    from storage.postgres import initialize
    initialize()
    with pymupdf.open() as doc:
        for text in PAGES:
            doc.new_page().insert_text((30, 60), text, fontsize=10)
        key = jobs.submit("pdf", "experiments.pdf", io.BytesIO(doc.tobytes()), detailed=False)["id"]
    jobs.run_one()
    assert jobs.get(key)["status"] == "ready", jobs.get(key)
    recalls, rr, times = [], [], []
    outcomes = []
    for question, pages, terms, expected in CASES:
        start = time.perf_counter()
        response = answer_service.answer_question(question, document_id=key)
        times.append(time.perf_counter() - start)
        ranks = [item["page"] for item in response["evidence"]]
        cited = {eid for claim in response["claims"] for eid in claim["evidence_ids"]}
        sources = {item["page"] for item in response["evidence"] if item["evidence_id"] in cited}
        if pages:
            recalls.append(len(pages.intersection(ranks)) / len(pages))
            rr.append(next((1 / i for i, p in enumerate(ranks, 1) if p in pages), 0))
        correct = (response["grounding"] == expected and pages.issubset(sources)
                   and all(term in response["answer"].casefold() for term in terms))
        outcomes.append(correct)
        print("PASS" if correct else "MISS", question, ranks, response["grounding"],
              round(times[-1], 2), "s", flush=True)
        if not correct:
            print(response["answer"], "sources", sources, flush=True)
    print(f"Recall@4 {statistics.mean(recalls):.2f}  MRR {statistics.mean(rr):.2f}  "
          f"median {statistics.median(times):.2f}s  max {max(times):.2f}s  "
          f"matched {sum(outcomes)}/{len(outcomes)}", flush=True)
    return all(outcomes)


if __name__ == "__main__":
    with tempfile.TemporaryDirectory() as directory:
        try:
            raise SystemExit(0 if evaluate(Path(directory)) else 1)
        finally:
            if "storage.postgres" in sys.modules:
                sys.modules["storage.postgres"].engine.dispose()
