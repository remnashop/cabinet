#!/bin/sh
# the backend learns the build only from a proxied request: report it on start, not on the first visit
[ -n "${CABINET_BUILD_TAG:-}" ] || exit 0

(
  for _ in $(seq 1 60); do
    sleep 5
    wget -q -O /dev/null http://127.0.0.1/api/appearance/cabinet/link-preview && exit 0
  done
) >/dev/null 2>&1 &
