"""Bound decoding and transcription to one minute even for long recordings."""
import io
import math
import shutil
import subprocess
from pathlib import Path

import av
import imageio_ffmpeg
import numpy as np
from PIL import Image
from config.settings import settings
from ingestion.common.batches import asset_path, batch
from ingestion.common.content_units import ParsedDocument


def download(url, folder):
    import yt_dlp
    # YouTube often exposes only separate audio/video streams. Let FFmpeg
    # merge them and use the final path after all postprocessing.
    options = {"format": "bv*[height<=720]+ba/b[height<=720]/bv*+ba/b",
               "noplaylist": True, "noprogress": True, "color": "never",
               "outtmpl": str(Path(folder).resolve() / "recording.%(ext)s"),
               "ffmpeg_location": imageio_ffmpeg.get_ffmpeg_exe()}
    if node := shutil.which("node"):
        options["js_runtimes"] = {"node": {"path": node}}
    with yt_dlp.YoutubeDL(options) as client:
        info = client.extract_info(url, download=True)
        path = info.get("filepath") or client.prepare_filename(info)
        with av.open(path) as media:
            if not media.streams.audio or not media.streams.video:
                raise ValueError("The download did not include both audio and video.")
        return path, info.get("title") or "Video"


def decode(path, seconds, *options):
    command = [imageio_ffmpeg.get_ffmpeg_exe(), "-nostdin", "-v", "error", "-threads", "2",
               "-ss", str(seconds), "-i", str(path), *options, "pipe:1"]
    return subprocess.run(command, capture_output=True, check=True, timeout=180).stdout


class VideoParser:
    def batches(self, path, doc_id, name, start=0):
        with av.open(str(path)) as container:
            audio = bool(container.streams.audio)
            video = bool(container.streams.video)
            if not container.duration:
                raise ValueError("Could not read the recording duration.")
            duration = container.duration / av.time_base
        total = math.ceil(duration / 60)
        model = None
        previous = None
        for index in range(start, total):
            begin = index * 60
            end = min(duration, begin + 60)
            snippets = [[] for _ in range(4)]
            if audio:
                data = decode(path, begin, "-t", "60", "-vn", "-ar", "16000", "-ac", "1", "-f", "f32le")
                samples = np.frombuffer(data, dtype=np.float32)
                if samples.size and np.max(np.abs(samples)) > .0001:
                    if model is None:
                        from faster_whisper import WhisperModel
                        model = WhisperModel(settings.WHISPER_MODEL, device="cpu", compute_type="int8",
                                             cpu_threads=4, local_files_only=settings.LOCAL_FILES_ONLY)
                    segments, _ = model.transcribe(samples, beam_size=2, vad_filter=True)
                    for segment in segments:
                        snippets[min(3, int(segment.start // 15))].append(segment.text.strip())
            minute = ParsedDocument(units=[])
            for offset, words in enumerate(snippets):
                timestamp = begin + offset * 15
                if timestamp >= end:
                    break
                paths = []
                if video:
                    frame = decode(path, timestamp, "-frames:v", "1", "-vf", "scale=960:-2",
                                   "-f", "image2pipe", "-vcodec", "mjpeg")
                    if frame:
                        with Image.open(io.BytesIO(frame)) as image:
                            thumb = np.asarray(image.convert("L").resize((32, 18)), dtype=float)
                            if previous is None or np.abs(previous - thumb).mean() > 6:
                                target = asset_path(doc_id, timestamp)
                                target.write_bytes(frame)
                                paths.append(target)
                                previous = thumb
                part = batch(doc_id, name, "video", " ".join(words), paths,
                             start_time=timestamp, end_time=min(timestamp + 15, end))
                minute.units.extend(part.units)
                minute.assets.extend(part.assets)
            yield index + 1, total, minute
