#!/bin/bash
# VPS1. The oc-backup SSH alias on VPS2 is restricted to a single pg_dump.
set -euo pipefail
umask 077
[[ $1 =~ ^[0-9]+-[0-9]+$ ]]
dir=$(mktemp -d /var/lib/onecommunity/backup.XXXXXX)
id=
cleanup() {
  if [[ -n $id ]]; then docker rm -f "$id" >/dev/null || true; fi
  rm -f -- "$dir/db" "$dir/db.age"
  rmdir "$dir"
}
trap cleanup EXIT
ssh -T -o BatchMode=yes -o StrictHostKeyChecking=yes oc-backup dump > "$dir/db"
pg_restore --list "$dir/db" >/dev/null
id=$(docker run --rm -d --network none -e POSTGRES_HOST_AUTH_METHOD=trust \
  postgres:17-alpine@sha256:b0f9560a2de083e2cc7382e75f808c7381a32852a7ec49117deedb300e552b24)
for i in {1..45}; do
  if docker exec "$id" pg_isready -h 127.0.0.1 -U postgres >/dev/null; then break; fi
  sleep 1
done
docker exec -i "$id" pg_restore -U postgres --no-owner --no-acl --exit-on-error -d postgres < "$dir/db"
docker exec "$id" psql -X -U postgres -At -v ON_ERROR_STOP=1 -c \
  'SELECT count(*)>=12 FROM schema_migrations; SELECT 1 FROM users,admin_users,skills,skill_media LIMIT 0' | grep -qx t
age -R /etc/onecommunity/recovery.recipients -o "$dir/db.age" "$dir/db"
dest="oc-private:onecommunity-backups/releases/$1.dump.age"
digest=$(sha256sum < "$dir/db.age")
rclone copyto --immutable "$dir/db.age" "$dest"
test "$(rclone cat "$dest" | sha256sum)" = "$digest"
echo "Backup verified $1 $digest"
