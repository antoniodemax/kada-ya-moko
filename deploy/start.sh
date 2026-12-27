#!/bin/sh
# Volumes are mounted owned by root, so claim the data folder and then drop root.
set -eu
mkdir -p "$HOME" "$COWORKER_STATE_DIR"
chown syntra:syntra /data "$HOME" "$COWORKER_STATE_DIR"
chmod 700 "$COWORKER_STATE_DIR"
cd "$HOME"
exec setpriv --reuid=syntra --regid=syntra --init-groups \
  python -m coworker.server.hosted
