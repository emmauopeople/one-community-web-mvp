#!/bin/bash
# Forced command for the restricted oc-release account.
set -euo pipefail
[[ ${SSH_ORIGINAL_COMMAND:-} =~ ^release\ (deploy|rollback)\ ([0-9a-f]{40})\ ([0-9]+)\ ([0-9]+)$ ]] || exit 64
exec sudo -n /usr/local/sbin/oc-start "${BASH_REMATCH[1]}" "${BASH_REMATCH[2]}" "${BASH_REMATCH[3]}-${BASH_REMATCH[4]}"
