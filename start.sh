#!/bin/bash

echo "[start] Checking diarize server on port 9876..."
# If port 9876 is already occupied (host process), skip starting a new one
if python3 -c "import socket; s=socket.socket(); s.settimeout(1); r=s.connect_ex(('127.0.0.1', 9876)); s.close(); exit(0 if r==0 else 1)" 2>/dev/null; then
    echo "[start] Port 9876 already in use - using existing diarize server"
else
    echo "[start] Starting diarize server (background)..."
    HF_TOKEN="${HF_TOKEN}" DIARIZE_PORT=9876 /app/pyenv/bin/python3 /app/diarize_server.py &
fi

echo "[start] Starting meeting-minutes server..."
exec node /app/server.js
