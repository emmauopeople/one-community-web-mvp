#!/bin/bash
set -euo pipefail
[[ $# == 3 && $1 =~ ^(deploy|rollback)$ && $2 =~ ^[0-9a-f]{40}$ && $3 =~ ^[0-9]+-[0-9]+$ ]] || exit 64
exec systemd-run --quiet --wait --collect --unit="oc-release-$3" \
  --property=RuntimeMaxSec=35min --property=TimeoutStopSec=90s \
  /usr/bin/python3 -I /usr/local/lib/onecommunity/release.py "$@"
