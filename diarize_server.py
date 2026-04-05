#!/usr/bin/env python3
"""
说话人分离服务 - 基于 pyannote.audio
监听 HTTP POST /diarize  接受 multipart audio 文件，返回 JSON 分段结果
"""
import os
import json
import tempfile
import subprocess
import threading
from http.server import HTTPServer, BaseHTTPRequestHandler
import re
import email.parser
import email.policy

HF_TOKEN = os.environ.get("HF_TOKEN", "")
PORT = int(os.environ.get("DIARIZE_PORT", "9876"))

_pipeline = None
_pipeline_lock = threading.Lock()
_pipeline_ready = threading.Event()
_pipeline_error = None


def _load_pipeline():
    global _pipeline, _pipeline_error
    try:
        from pyannote.audio import Pipeline
        print("[diarize] Loading pyannote pipeline (background)...", flush=True)
        kwargs = {"token": HF_TOKEN} if HF_TOKEN else {}
        _pipeline = Pipeline.from_pretrained(
            "pyannote/speaker-diarization-3.1",
            **kwargs,
        )
        print("[diarize] Pipeline ready.", flush=True)
    except Exception as e:
        _pipeline_error = e
        print(f"[diarize] Pipeline load FAILED: {e}", flush=True)
    finally:
        _pipeline_ready.set()


def get_pipeline():
    _pipeline_ready.wait()          # 等待后台加载完成
    if _pipeline_error:
        raise RuntimeError(f"Pipeline load failed: {_pipeline_error}")
    return _pipeline


def parse_multipart_audio(body, content_type):
    """Extract the first file field from a multipart/form-data body."""
    m = re.search(r"boundary=([^\s;]+)", content_type)
    if not m:
        return body, "audio.webm"
    boundary = m.group(1).encode()
    delimiter = b"--" + boundary
    parts = body.split(delimiter)
    for part in parts[1:]:
        if part in (b"--", b"--\r\n", b""):
            continue
        if part.startswith(b"\r\n"):
            part = part[2:]
        sep = part.find(b"\r\n\r\n")
        if sep == -1:
            continue
        headers_raw = part[:sep].decode("utf-8", errors="replace")
        data = part[sep+4:]
        if data.endswith(b"\r\n"):
            data = data[:-2]
        fn_m = re.search(r'filename="([^"]+)"', headers_raw)
        filename = fn_m.group(1) if fn_m else "audio.webm"
        return data, filename
    return body, "audio.webm"


def convert_to_wav(src_path, dst_path):
    """Convert any audio format to 16kHz mono WAV.
    Tries multiple strategies to handle Chrome/Safari MediaRecorder quirks."""

    strategies = [
        # 1. Auto-detect + discard corrupt frames (handles most Chrome webm)
        ["ffmpeg", "-y",
         "-fflags", "+discardcorrupt+genpts",
         "-analyzeduration", "100M", "-probesize", "100M",
         "-i", src_path,
         "-ar", "16000", "-ac", "1", "-f", "wav", dst_path],

        # 2. Force webm with error tolerance (Chrome MediaRecorder incomplete EBML)
        ["ffmpeg", "-y",
         "-f", "webm",
         "-fflags", "+discardcorrupt+genpts",
         "-i", src_path,
         "-ar", "16000", "-ac", "1", "-f", "wav", dst_path],

        # 3. Force mp4 (Safari/iOS)
        ["ffmpeg", "-y", "-f", "mp4",
         "-i", src_path,
         "-ar", "16000", "-ac", "1", "-f", "wav", dst_path],

        # 4. Force ogg (some Android browsers)
        ["ffmpeg", "-y", "-f", "ogg",
         "-i", src_path,
         "-ar", "16000", "-ac", "1", "-f", "wav", dst_path],

        # 5. Raw PCM s16le 16kHz mono (AudioWorklet WAV fallback)
        ["ffmpeg", "-y", "-f", "s16le", "-ar", "16000", "-ac", "1",
         "-i", src_path,
         "-ar", "16000", "-ac", "1", "-f", "wav", dst_path],
    ]

    first_error = None
    for cmd in strategies:
        result = subprocess.run(cmd, capture_output=True, timeout=120)
        if result.returncode == 0:
            return
        if first_error is None:
            first_error = result.stderr.decode()

    raise RuntimeError(f"ffmpeg failed: {first_error}")


def diarize(audio_path):
    pipeline = get_pipeline()
    result = pipeline(audio_path)
    # pyannote.audio 4.x returns DiarizeOutput; .speaker_diarization is the Annotation
    annotation = getattr(result, "speaker_diarization", result)
    segments = []
    for turn, _, speaker in annotation.itertracks(yield_label=True):
        segments.append({
            "start": round(turn.start, 3),
            "end": round(turn.end, 3),
            "speaker": speaker,
        })
    return segments


class Handler(BaseHTTPRequestHandler):
    def log_message(self, fmt, *args):
        print(f"[diarize] {self.address_string()} - {fmt % args}", flush=True)

    def do_GET(self):
        if self.path == "/health":
            ready = _pipeline_ready.is_set()
            status = "ready" if (ready and not _pipeline_error) else ("error" if _pipeline_error else "loading")
            self._json(200, {"status": status, "model": "pyannote/speaker-diarization-3.1"})
        else:
            self._json(404, {"error": "not found"})

    def do_POST(self):
        if self.path != "/diarize":
            self._json(404, {"error": "not found"})
            return

        content_type = self.headers.get("Content-Type", "")
        length = int(self.headers.get("Content-Length", 0))

        raw_body = self.rfile.read(length)
        if "multipart" in content_type:
            audio_bytes, filename = parse_multipart_audio(raw_body, content_type)
        else:
            audio_bytes = raw_body
            filename = "audio.webm"

        if not audio_bytes:
            self._json(400, {"error": "no audio data"})
            return

        ext = os.path.splitext(filename)[-1] or ".webm"

        try:
            with tempfile.NamedTemporaryFile(suffix=ext, delete=False) as f:
                f.write(audio_bytes)
                src = f.name

            wav = src + ".wav"
            convert_to_wav(src, wav)
            segments = diarize(wav)
            os.unlink(src)
            os.unlink(wav)
            self._json(200, {"segments": segments})
        except Exception as e:
            print(f"[diarize] ERROR: {e}", flush=True)
            self._json(500, {"error": str(e)})

    def _json(self, status, data):
        body = json.dumps(data).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", len(body))
        self.send_header("Access-Control-Allow-Origin", "*")
        self.end_headers()
        self.wfile.write(body)


if __name__ == "__main__":
    if not HF_TOKEN:
        print("WARNING: HF_TOKEN not set.", flush=True)
    # 后台线程预加载模型，服务器立即就绪
    threading.Thread(target=_load_pipeline, daemon=True).start()
    print(f"[diarize] Starting on port {PORT} (model loading in background...)", flush=True)
    server = HTTPServer(("0.0.0.0", PORT), Handler)
    server.serve_forever()
