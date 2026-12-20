"""Local Ollama smoke benchmark. Run with the project's Python environment."""
import base64
import json
import subprocess
import threading
import time
import urllib.request

import psutil
import pymupdf

MODEL = "qwen3-vl:4b"
URL = "http://127.0.0.1:11434/api/"
client = urllib.request.build_opener(urllib.request.ProxyHandler({}))


def request(path, data=None):
    payload = json.dumps(data).encode() if data else None
    req = urllib.request.Request(URL + path, payload, {"Content-Type": "application/json"})
    with client.open(req, timeout=180) as response:
        return json.load(response)


def sample():
    used = subprocess.check_output(
        ["nvidia-smi", "--query-gpu=memory.used", "--format=csv,noheader,nounits"],
        text=True, creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
    return int(used.splitlines()[0]), psutil.virtual_memory().available // 2**20


def chart():
    with pymupdf.open() as pdf:
        page = pdf.new_page(width=480, height=300)
        page.insert_text((30, 35), "Completed exercises", fontsize=22)
        for x, label, value in [(60, "A", 12), (200, "B", 28), (340, "C", 19)]:
            top = 250 - value * 6
            page.draw_rect((x, top, x + 65, 250), fill=(0.1, 0.4, 0.8))
            page.insert_text((x + 20, top - 8), str(value), fontsize=18)
            page.insert_text((x + 25, 275), label, fontsize=18)
        return base64.b64encode(page.get_pixmap().tobytes("png")).decode()


def run(name, prompt, expected, image=None):
    message = {"role": "user", "content": prompt}
    if image:
        message["images"] = [image]
    properties = {key: {"type": "integer" if isinstance(value, int) else "string"}
                  for key, value in expected.items()}
    message["content"] += " Respond immediately with JSON matching these field types: " + json.dumps({k: v["type"] for k, v in properties.items()})
    start = time.perf_counter()
    result = request("chat", {
        "model": MODEL, "messages": [message], "stream": False, "think": False,
        "format": {"type": "object", "properties": properties,
                   "required": list(expected), "additionalProperties": False},
        "options": {"num_ctx": 4096, "temperature": 0.6, "seed": 42, "num_predict": 768},
        "keep_alive": "10m"})
    elapsed = time.perf_counter() - start
    content = result["message"]["content"]
    try:
        answer = json.loads(content)
    except ValueError:
        answer = content
    print(json.dumps(dict(case=name, passed=answer == expected, answer=answer,
                          seconds=round(elapsed, 2), load_s=round(result["load_duration"]/1e9, 2),
                          tokens=result["eval_count"], finish=result.get("done_reason"), thinking_chars=len(result["message"].get("thinking", "")),
                          tokens_s=round(result["eval_count"]*1e9/result["eval_duration"], 1))), flush=True)


def main():
    initial = request("ps")["models"]
    samples = [sample()]
    print("Baseline GPU used / RAM available (MiB)", samples[0], flush=True)
    stop = threading.Event()

    def monitor():
        while not stop.wait(0.5):
            samples.append(sample())

    thread = threading.Thread(target=monitor, daemon=True)
    thread.start()
    try:
        run("extract", "Extract course, instructor and number of lessons. Mira teaches Optics in 14 lessons.",
            {"course": "Optics", "instructor": "Mira", "lessons": 14})
        print("Resident models", [(m["name"], m["size_vram"]//2**20, m.get("context_length"))
                                  for m in request("ps")["models"]], flush=True)
        run("chart", "Read the bar chart. Return the highest group letter and its count.",
            {"group": "B", "count": 28}, chart())
        prefix = ("Answer solely from the evidence. Use UNKNOWN for any missing answer. "
                  "Return only the requested value without units in each field. "
                  "Evidence: In trial K, the sample was heated to 73 degrees Celsius. ")
        run("supported", prefix + "What temperature was reached?", {"temperature": "73"})
        run("unsupported", prefix + "How many minutes did heating take?", {"minutes": "UNKNOWN"})
        run("partial", prefix + "Give temperature and duration in minutes.",
            {"temperature": "73", "minutes": "UNKNOWN"})
    finally:
        stop.set()
        thread.join()
        print("Samples / peak GPU used / minimum RAM available (MiB)", len(samples),
              max(v for v, _ in samples), min(r for _, r in samples), flush=True)
        if not any(m["name"] == MODEL for m in initial):
            request("generate", {"model": MODEL, "keep_alive": 0})


if __name__ == "__main__":
    main()
