#!/usr/bin/env python3
"""
说话人分离服务 - 基于 pyannote.audio
监听 HTTP POST /diarize  接受 multipart audio 文件，返回 JSON 分段结果
"""
import os
import sys
import json
import tempfile
import subprocess
from http.server import HTTPServer, BaseHTTPRequestHandler
from urllib.parse import parse_qs
import cgi

HF_TOKEN = os.environ.get("HF_TOKEN", "")
PORT = int(os.environ.get("DIARIZE_PORT", "9876"))

# 懒加载 pipeline，首次请求时初始化（避免启动慢）
_pipeline = None

def get_pipeline():
    global _pipeline
    if _pipeline is None:
        from pyannote.audio import Pipeline
        print("[diarize] Loading pyannote pipeline...", flush=True)
        _pipeline = Pipeline.from_pretrained(
            "pyannote/speaker-diarization-3.1",
            use_auth_token=HF_TOKEN,
        )
        print("[diarize] Pipeline loaded.", flush=True)
    return _pipeline


def convert_to_wav(src_path, dst_path):
    """用 ffmpeg 把任意格式转成 16kHz mono wav"""
    cmd = [
        "ffmpeg", "-y", "-i", src_path,
        "-ar", "16000", "-ac", "1", "-f", "wav", dst_path,
    ]
    result = subprocess.run(cmd, capture_output=True, timeout=120)
    if result.returncode != 0:
        raise RuntimeError(f"ffmpeg failed: {result.stderr.decode()}")


def diarize(audio_path):
    pipeline = get_pipeline()
    diarization = pipeline(audio_path)
    segments = []
    for turn, _, speaker in diarization.itertracks(yield_label=True):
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
            self._json(200, {"status": "ok", "model": "pyannote/speaker-diarization-3.1"})
        else:
            self._json(404, {"error": "not found"})

    def do_POST(self):
        if self.path != "/diarize":
            self._json(404, {"error": "not found"})
            return

        content_type = self.headers.get("Content-Type", "")
        length = int(self.headers.get("Content-Length", 0))

        # 读取音频字节
        if "multipart" in content_type:
            form = cgi.FieldStorage(
                fp=self.rfile,
                headers=self.headers,
                environ={"REQUEST_METHOD": "POST", "CONTENT_TYPE": content_type},
            )
            field = form["audio"] if "audio" in form else list(form.values())[0]
            audio_bytes = field.file.read()
            filename = field.filename or "audio.webm"
        else:
            audio_bytes = self.rfile.read(length)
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
        print("WARNING: HF_TOKEN not set. Model download will require manual login.", flush=True)
    print(f"[diarize] Starting on port {PORT}", flush=True)
    server = HTTPServer(("0.0.0.0", PORT), Handler)
    server.serve_forever()
