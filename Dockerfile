# Stage 1: Build Python virtualenv from local wheels
FROM python:3.11-slim AS python-builder
WORKDIR /app
COPY wheels/ /tmp/wheels/
RUN python3 -m venv /app/pyenv &&     /app/pyenv/bin/pip install --no-cache-dir --no-index         --find-links /tmp/wheels/ torch torchaudio &&     /app/pyenv/bin/pip install --no-cache-dir --no-index         --find-links /tmp/wheels/         pyannote.audio speechbrain lightning

# Stage 2: Final image (no wheel files)
FROM node:22-slim AS runner
RUN apt-get update && apt-get install -y     python3 python3-venv ffmpeg     && rm -rf /var/lib/apt/lists/*
WORKDIR /app

# Copy Python venv from builder (no wheels copied)
COPY --from=python-builder /app/pyenv /app/pyenv

# Install Node dependencies
COPY package*.json ./
RUN npm ci

# Copy source files (explicit - avoids wheels/ being included)
COPY src ./src
COPY public ./public
COPY cert ./cert
COPY index.html vite.config.js eslint.config.js ./
COPY server.js diarize_server.py tcp-proxy.js tcp-proxy.cjs start.sh ./
RUN chmod +x /app/start.sh

# Build frontend
RUN npm run build

EXPOSE 5173
CMD ["/app/start.sh"]
