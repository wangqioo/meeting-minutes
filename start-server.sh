#!/bin/bash

export PORT=5174
export JWT_SECRET=meeting-minutes-jwt-secret-2024
cd /home/wq/meeting-minutes
exec node server.js
