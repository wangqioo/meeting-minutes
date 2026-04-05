#!/bin/bash
set -e

echo "[start] Starting diarize server..."
HF_TOKEN="${HF_TOKEN}" DIARIZE_PORT=9876 /app/pyenv/bin/python3 /app/diarize_server.py &

echo "[start] Starting meeting-minutes server..."
exec node /app/server.js
