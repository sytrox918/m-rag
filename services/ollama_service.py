"""Shared local inference boundary for interactive and background work."""
import base64
import io
import json
import threading
import time
from pathlib import Path
from urllib import request, error

from filelock import FileLock, Timeout
from PIL import Image
from pydantic import BaseModel
from config.settings import settings


from contextvars import ContextVar
narration_listener = ContextVar("narration_listener", default=None)
token_listener = ContextVar("owlery_tokens", default=None)


class InferenceError(RuntimeError):
    pass


class InvalidOutput(InferenceError):
    """A generation failed validation even after the retry."""


def encode_image(path):
    with Image.open(path) as image:
        image.thumbnail((1024, 1024))
        buf = io.BytesIO()
        image.convert("RGB").save(buf, "JPEG", quality=88)
        return base64.b64encode(buf.getvalue()).decode("ascii")


class OllamaService:
    def __init__(self):
        self.gate = threading.Condition()
        self.waiting = 0
        self.active = False
        self.client = request.build_opener(request.ProxyHandler({}))

    def _send(self, payload):
        endpoint = "/api/generate" if payload.get("raw") else "/api/chat"
        listener = token_listener.get()
        fields = payload.get("format",{}).get("properties",{})
        # Never stream an exercise's answer or explanation before grading.
        display = "answer" if "supported" in fields else next(
            (key for key in ("question", "text", "explanation") if key in fields), None)
        streamed = listener and display
        if streamed:
            payload = dict(payload,stream=True)
        req = request.Request(settings.OLLAMA_URL.rstrip("/") + endpoint,
                              json.dumps(payload).encode(), {"Content-Type": "application/json"})
        with self.client.open(req, timeout=settings.OLLAMA_TIMEOUT) as response:
            if not streamed:
                return json.load(response)
            import re
            content = ""
            visible = ""
            result = {}
            for line in response:
                result = json.loads(line)
                content += result.get("response",result.get("message",{}).get("content",""))
                match = re.search(r'"' + display + r'"\s*:\s*"((?:[^"\\]|\\.)*)',content)
                if match:
                    current = match[1]
                    listener(current[len(visible):])
                    if set(fields) == {"explanation"} and narration_listener.get():
                        try:
                            decoded = json.loads('"' + current + '"')
                        except ValueError:
                            pass
                        else:
                            if current != visible:
                                narration_listener.get()(decoded)
                    visible = current
            result.update(response=content,message={"content":content})
            return result

    def _scheduled(self, payload, background):
        # Prefer waiting tutor requests between enrichment calls.
        with self.gate:
            self.waiting += int(not background)
            try:
                self.gate.wait_for(lambda: not self.active and not (background and self.waiting))
                self.active = True
            finally:
                self.waiting -= int(not background)
        try:
            root = Path(settings.DATA_DIR)
            root.mkdir(exist_ok=True, parents=True)
            with FileLock(root / "inference.lock", timeout=settings.OLLAMA_TIMEOUT):
                return self._send(payload)
        finally:
            with self.gate:
                self.active = False
                self.gate.notify_all()

    def generate(self, prompt: str, schema: type[BaseModel], *, image=None, background=False,
                 seed: int | None = 42, temperature: float | None = None, num_predict: int | None = None):
        spec = schema.model_json_schema()
        message = {"role": "user", "content": prompt + "\nReturn concise JSON immediately. Schema: "
                   + json.dumps(spec, separators=(",", ":"))}
        if image:
            message["images"] = [encode_image(image)]
        options = {"num_ctx": settings.OLLAMA_CONTEXT,
                   "temperature": 0.6 if temperature is None else temperature,
                   "num_predict": 768 if num_predict is None else num_predict}
        if seed is not None:
            options["seed"] = seed
        payload = {"model": settings.OLLAMA_MODEL, "format": spec, "messages": [message],
                   "stream": False, "think": False, "keep_alive": "10m",
                   "options": options}
        # The installed Qwen3-VL thinking renderer can consume the entire budget
        # despite think=False. Prefill an empty thinking block for both modalities.
        if settings.OLLAMA_MODEL.startswith("qwen3-vl:"):
            content = message["content"].replace("<|", "< |").replace("[img-", "[img -")
            if image:
                payload["images"] = message["images"]
                content = "[img-0]\n" + content
            payload.pop("messages")
            payload.pop("think")
            payload.update(raw=True, prompt="<|im_start|>user\n" + content +
                           "<|im_end|>\n<|im_start|>assistant\n<think>\n\n</think>\n\n")
            payload["options"]["temperature"] = 0.2 if temperature is None else temperature
        for attempt in range(2):
            result = {}
            try:
                result = self._scheduled(payload, background)
                if not isinstance(result, dict):
                    raise ValueError("Unexpected Ollama response")
                if result.get("done_reason") == "length":
                    raise ValueError("Output token limit reached")
                content = result["response"] if payload.get("raw") else result["message"]["content"]
                return schema.model_validate_json(content, strict=True)
            except (error.HTTPError, Timeout, OSError) as exc:
                raise InferenceError(f"Ollama unavailable: {exc}") from exc
            except (ValueError, KeyError, TypeError) as exc:
                if attempt:
                    reason = "token limit" if isinstance(result, dict) and result.get("done_reason") == "length" else "invalid JSON"
                    raise InvalidOutput(f"Ollama returned no usable answer after retry ({reason})") from exc
                payload["options"]["num_predict"] = max(1200, (num_predict or 768) + 400)
                if seed is not None:
                    payload["options"]["seed"] = 17
                if image and payload.get("raw"):
                    payload["prompt"] = payload["prompt"].replace(
                        "[img-0]\n", "[img-0]\nLimit the description to 60 words. Summarize dense text.\n")
                time.sleep(0.1)


ollama = OllamaService()
