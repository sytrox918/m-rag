"""Adapters for uploaded course files, synchronized source PDFs and local audio."""
from functools import lru_cache
from html import escape
import math
import os
from pathlib import Path
import shutil
import subprocess
from tempfile import TemporaryDirectory
from threading import Lock

from fastapi import HTTPException
from filelock import FileLock

from config.settings import settings
from services.jobs import jobs
from services.previews import original

AUDIO_LOCK = Lock()
OFFICE_LOCK = Lock()


def office_export(source, target):
    """Use a private LibreOffice profile or a read-only PowerPoint window."""
    binary = os.getenv("LIBREOFFICE_PATH") or shutil.which("soffice")
    standard = Path("C:/Program Files/LibreOffice/program/soffice.exe")
    if not binary and standard.is_file():
        binary = str(standard)
    with OFFICE_LOCK:
        if binary:
            profile = target.parent.resolve().joinpath("office-profile").as_uri()
            subprocess.run([binary, "-env:UserInstallation=" + profile, "--headless", "--convert-to",
                            target.suffix[1:], "--outdir", str(target.parent), str(source)],
                           timeout=240, check=True, capture_output=True)
        elif os.name == "nt":
            import pythoncom
            from win32com.client import DispatchEx
            pythoncom.CoInitialize()
            try:
                app = DispatchEx("PowerPoint.Application")
                security = app.AutomationSecurity
                try:
                    app.AutomationSecurity = 3  # never run document macros
                    deck = app.Presentations.Open(str(source.resolve()), True, False, False)
                    try:
                        deck.SaveAs(str(target.resolve()), 32 if target.suffix == ".pdf" else 24)
                    finally:
                        deck.Close()
                finally:
                    app.AutomationSecurity = security
            except pythoncom.com_error as exc:
                raise OSError("PowerPoint could not export this presentation") from exc
            finally:
                pythoncom.CoUninitialize()
        if not target.exists():
            raise OSError("Presentation export requires LibreOffice or PowerPoint")


def enqueue(files, detailed=False):
    allowed = {"pdf": "pdf", "ppt": "pptx", "pptx": "pptx",
               **dict.fromkeys(["mp4", "mov", "webm", "mkv", "wav", "mp3", "m4a", "avi"], "video")}
    if not 1 <= len(files) <= 32:
        raise HTTPException(422, "Select 1–32 files.")
    inputs = []
    for file in files:
        name = file.filename or ""
        suffix = Path(name).suffix.lower()[1:]
        if suffix not in allowed:
            raise HTTPException(415, "Expected a PDF, presentation or recording.")
        inputs.append((file, name, suffix))
    results = []
    for file, name, suffix in inputs:
        if suffix == "ppt":
            with TemporaryDirectory() as tmp:
                src = Path(tmp) / "slides.ppt"
                with src.open("wb") as out:
                    shutil.copyfileobj(file.file, out, 1024 * 1024)
                target = src.with_suffix(".pptx")
                try:
                    office_export(src, target)
                except (OSError, subprocess.SubprocessError) as exc:
                    raise HTTPException(422, "Export the legacy deck to PPTX or install LibreOffice.") from exc
                with target.open("rb") as data:
                    results.append(jobs.submit("pptx", name, data, detailed=detailed))
        else:
            results.append(jobs.submit(allowed[suffix], name, file.file, detailed=detailed))
    return results


def fallback_deck(source, target):
    """Index-preserving text preview when no presentation renderer exists."""
    import pymupdf
    from pptx import Presentation
    deck = Presentation(str(source))
    with pymupdf.open() as pdf:
        for slide in deck.slides:
            page = pdf.new_page(width=960, height=540)
            text = "\n".join(shape.text for shape in slide.shapes if shape.has_text_frame)
            page.insert_htmlbox(page.rect + (30, 30, -30, -30),
                                "<pre>" + escape(text) + "</pre>")
        pdf.save(target)


def visual_path(state, index):
    if not 0 <= index < len(state["document_ids"]):
        raise HTTPException(404, "Unknown lesson source")
    key = state["document_ids"][index]
    source = original(key)
    ref = next((s for s in state["sources"] if s["source_index"] == index), None)
    if not source or not ref or ref["source_type"] == "video":
        raise HTTPException(404, "No document preview for this source")
    if ref["source_type"] == "pdf":
        return source
    path = source.parent / "viewer.pdf"
    with FileLock(str(path) + ".lock"):
        if not path.exists():
            with TemporaryDirectory(dir=source.parent) as tmp:
                deck = Path(tmp) / "slides.pptx"
                shutil.copyfile(source, deck)
                target = deck.with_suffix(".pdf")
                try:
                    office_export(deck, target)
                except (OSError, subprocess.SubprocessError):
                    fallback_deck(deck, target)
                target.replace(path)
    return path


def synthesize(text, rate):
    if os.name != "nt":
        binary = shutil.which("espeak-ng") or shutil.which("espeak")
        if not binary:
            raise HTTPException(503, "Install eSpeak NG for local speech output.")
        return subprocess.run([binary, "--stdout", "-s", str(int(rate * 165)), "--stdin"],
                              input=text.encode(), check=True, capture_output=True, timeout=60).stdout
    import pythoncom
    from win32com.client import Dispatch
    with TemporaryDirectory() as tmp:
        path = Path(tmp) / "speech.wav"
        pythoncom.CoInitialize()
        try:
            voice = Dispatch("SAPI.SpVoice")
            stream = Dispatch("SAPI.SpFileStream")
            stream.Open(str(path), 3)
            try:
                voice.AudioOutputStream = stream
                voice.Rate = round(math.log2(rate) * 6)
                voice.Speak(text, 16)  # SVSFIsNotXML, input is always plain text
            finally:
                stream.Close()
                del voice, stream
        except pythoncom.com_error as exc:
            raise HTTPException(503, "Windows speech synthesis unavailable.") from exc
        finally:
            pythoncom.CoUninitialize()
        return path.read_bytes()


@lru_cache(maxsize=1)
def voice_model():
    from faster_whisper import WhisperModel
    return WhisperModel(settings.WHISPER_MODEL, device="cpu", compute_type="int8", cpu_threads=4,
                        local_files_only=settings.LOCAL_FILES_ONLY)


def transcribe(audio):
    import numpy as np
    from ingestion.video.parser import decode
    with TemporaryDirectory() as tmp:
        path = Path(tmp) / "question"
        with path.open("wb") as output:
            while block := audio.file.read(65536):
                if output.tell() + len(block) > 12 * 1024 * 1024:
                    raise HTTPException(413, "Voice input exceeds 12 MiB")
                output.write(block)
        try:
            data = decode(path, 0, "-t", "121", "-vn", "-ar", "16000", "-ac", "1", "-f", "f32le")
        except subprocess.SubprocessError as exc:
            raise HTTPException(422, "Invalid voice recording") from exc
    pcm = np.frombuffer(data, dtype=np.float32)
    if len(pcm) > 120 * 16000:
        raise HTTPException(413, "Keep voice input under two minutes.")
    if not len(pcm) or np.max(np.abs(pcm)) < .0001:
        raise HTTPException(422, "No speech detected.")
    with AUDIO_LOCK:
        segments, _ = voice_model().transcribe(pcm, beam_size=2, vad_filter=True)
        text = " ".join(s.text.strip() for s in segments).strip()
    if not text:
        raise HTTPException(422, "No speech detected.")
    return {"text": text}
