# The online, password-protected copy of SYNTRA for one owner (coworker/server/hosted.py).
# Needs SYNTRA_PASSWORD and a persistent volume mounted at /data.
FROM node:22-slim AS gui
WORKDIR /gui
COPY surfaces/gui/package.json surfaces/gui/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY surfaces/gui ./
RUN npm run build

FROM python:3.12-slim
RUN apt-get update \
 && apt-get install -y --no-install-recommends git ripgrep \
 && rm -rf /var/lib/apt/lists/* \
 && useradd --uid 10001 --home-dir /data/home --shell /bin/bash syntra
WORKDIR /app
COPY pyproject.toml README.md LICENSE ./
COPY coworker ./coworker
RUN pip install --no-cache-dir ".[messaging]"
COPY --from=gui /gui/dist /app/gui
COPY deploy/start.sh /app/start.sh
ENV PYTHONUNBUFFERED=1 HOME=/data/home COWORKER_STATE_DIR=/data/state \
    SYNTRA_GUI_DIR=/app/gui PORT=8080
EXPOSE 8080
CMD ["sh", "/app/start.sh"]
