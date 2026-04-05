FROM node:22-slim

# Install Python 3, pip, ffmpeg
RUN apt-get update && apt-get install -y \
    python3 python3-venv python3-pip ffmpeg \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

# Create Python virtualenv using the apt-installed python3
# Using --copies so the python binary is self-contained inside the venv
COPY wheels/ /tmp/wheels/
RUN python3 -m venv --copies /app/pyenv && \
    /app/pyenv/bin/pip install --no-cache-dir --no-index \
        --find-links /tmp/wheels/ \
        pyannote.audio speechbrain lightning && \
    rm -rf /tmp/wheels

# Install Node dependencies
COPY package*.json ./
RUN npm ci

# Copy source files
COPY src ./src
COPY public ./public
COPY cert ./cert
COPY index.html vite.config.js eslint.config.js ./
COPY server.js diarize_server.py start.sh ./
RUN chmod +x /app/start.sh

# Build frontend
RUN npm run build

EXPOSE 5173
CMD ["/app/start.sh"]
