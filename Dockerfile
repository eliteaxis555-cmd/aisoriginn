# Vaani Telugu voice agent — production image
#
# Build:
#   docker build -t vaani-agent .
# Run:
#   docker run --env-file .env vaani-agent
#
# The agent is a long-running LiveKit worker. Do not deploy it as a
# request/response serverless function.

FROM python:3.11-slim

ENV PYTHONUNBUFFERED=1 \
    PYTHONDONTWRITEBYTECODE=1 \
    PIP_NO_CACHE_DIR=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1

WORKDIR /app

# PortAudio/SndFile/FFmpeg are needed by livekit-agents, sounddevice and av.
RUN apt-get update && apt-get install -y --no-install-recommends \
        ca-certificates \
        ffmpeg \
        libportaudio2 \
        libsndfile1 \
        libglib2.0-0 \
        libgl1 \
        libsm6 \
        libxext6 \
        libxrender1 \
    && rm -rf /var/lib/apt/lists/*

# Exact working set (includes livekit-plugins-silero, which the old
# requirements.txt was missing).
COPY requirements.lock.txt ./
RUN python -m pip install --upgrade pip \
    && python -m pip install -r requirements.lock.txt

COPY . .

# Pre-download model files (Silero VAD etc.) so the first call is fast.
RUN python -m livekit.agents download-files

# LiveKit production command ("dev" is only for local hot reload).
CMD ["python", "agent.py", "start"]
