#!/bin/bash
# HF_TOKEN should be set as environment variable, not hardcoded here
# e.g. via systemd service or export before running this script
export PORT=5174
export JWT_SECRET=meeting-minutes-jwt-secret-2024
cd /home/wq/meeting-minutes
exec node server.js
