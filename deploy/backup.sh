#!/usr/bin/env bash
# Бэкап состояния: запускать по cron раз в сутки.
# 0 4 * * * /opt/bubs-drop/deploy/backup.sh >> /var/log/bubs-backup.log 2>&1
set -euo pipefail

SOURCE="${STATE_PATH:-/opt/bubs-drop/var/state.json}"
TARGET_DIR="${BACKUP_DIR:-/var/backups/bubs-drop}"
KEEP_DAYS="${KEEP_DAYS:-14}"
STAMP="$(date +%Y%m%d-%H%M%S)"

if [[ ! -f "$SOURCE" ]]; then
  echo "нет файла состояния: $SOURCE"
  exit 0
fi

mkdir -p "$TARGET_DIR"
tar -czf "$TARGET_DIR/state-$STAMP.tar.gz" -C "$(dirname "$SOURCE")" "$(basename "$SOURCE")"
find "$TARGET_DIR" -name 'state-*.tar.gz' -mtime +"$KEEP_DAYS" -delete
echo "готово: $TARGET_DIR/state-$STAMP.tar.gz"
