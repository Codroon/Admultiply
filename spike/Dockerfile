# The AdMultiply render pipeline, as it runs on Railway.
#
# FFmpeg comes from Debian, which builds it with libass: the captions and the
# burned in watermark need that. Their font is not taken from the system. It
# ships with the code in fonts/, so a render looks the same here as it does on
# a laptop.
FROM python:3.13-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1 \
    DATA_DIR=/data

# Sized for a paid Railway plan, measured rather than guessed. FFmpeg is capped
# at 2 threads because left to itself it takes one per host CPU, and one render
# then peaked at 913 MB. Capped, a cut peaks at about 400 MB and a job renders
# two cuts at once, so a job is about 800 MB at its worst.
#
# Three jobs at once, plus two re-cuts, plus the API comes to about 3.5 GB.
# Most of a job is spent waiting on the analysis, not rendering, so the three
# rarely peak together. On a service with 1 GB, set MAX_CONCURRENT_JOBS=1 and
# REFINE_CONCURRENCY=1 in Railway's variables, or renders will be killed for
# memory.
ENV FFMPEG_THREADS=2 \
    RENDER_WORKERS=2 \
    MAX_CONCURRENT_JOBS=3 \
    REFINE_CONCURRENCY=2

RUN apt-get update \
 && apt-get install -y --no-install-recommends ffmpeg fonts-dejavu-core \
 && rm -rf /var/lib/apt/lists/*

WORKDIR /app

# Dependencies before code, so a code change does not reinstall them.
COPY requirements.txt .
RUN pip install -r requirements.txt

COPY . .

# Runs as root on purpose: Railway mounts volumes owned by root, and a
# non-root user could not write the jobs it is there to store.
#
# Railway provides PORT. `exec` makes uvicorn the main process so a redeploy's
# stop signal reaches it.
#
# On that signal uvicorn gives open requests 10 seconds, then the API hands
# every job it was working on back to the waiting line, where the new deploy
# picks it up. Without the limit, one slow upload would hold the shutdown open
# until Railway killed the process, and the hand back would never run.
# The Railway service allows 30 seconds for all of it (its draining setting).
EXPOSE 8000
CMD ["sh", "-c", "exec uvicorn api:app --host 0.0.0.0 --port ${PORT:-8000} --proxy-headers --forwarded-allow-ips='*' --timeout-graceful-shutdown 10"]
