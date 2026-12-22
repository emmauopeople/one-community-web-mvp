# One Community OVH configuration

## Scope and deployment source

Use approved revisions of emmauopeople/one-community-web-mvp and emmauopeople/one-community-mobile-mvp on release. Record both commit IDs at cutover. Compare the running Windows deployment with release first because the previous checkout included local edits. No Kubernetes repository is required.

| Location | Intended workload | Network |
| --- | --- | --- |
| VPS1 servicecam-app-01 | Docker Compose for Traefik, public-web, admin-web, skill-api, admin-api, Prometheus, Alertmanager, cAdvisor, node_exporter and postgres_exporter | SSH 9094, HTTP 80 and HTTPS 443 |
| VPS2 servicecam-db-01 | Native PostgreSQL 17 and backups, no application or monitoring containers | SSH 22 per earlier inventory, PostgreSQL 5432 from VPS1 over private connectivity only |
| Operator PC | Grafana in Docker with a persistent data volume | Private access to VPS1 Prometheus |

## Observed state before migration

VPS1 has 6 vCPU, 11 GiB RAM and an approximately 96 GiB root filesystem with 83 GiB available. Docker Swarm is inactive. The two existing Compose projects are unrelated to the target release.

- myapp runs cameroonskills-backend, frontend, nginx and certbot. Nginx owns ports 80 and 443. The backend points to the host bridge gateway.
- admin-app runs admin-backend (unhealthy), frontend, Prometheus and cAdvisor. The backend targets host.docker.internal. Prometheus and cAdvisor publish on loopback ports 9090 and 8080. The admin nginx and certbot containers and a hello-world container were already stopped.
- Native PostgreSQL 16 main listens on all IPv4 and IPv6 interfaces. UFW permits 5432 from anywhere and separately from VPS2. A session snapshot showed no other clients, which does not establish that the databases are unused.
- SSH listens on 9094. UFW also permits OpenSSH on 22. Preserve working SSH access. Dynatrace OneAgent is active. Review its monitoring owner before retirement. Preserve host networking, cloud guest agent, time sync, security updates, logging and disk services.
- VPS2 inventory confirmed 4 vCPU, 7.6 GiB RAM, no swap and 32 GiB available on a 72 GiB root filesystem. Before provisioning it had PostgreSQL 16.16 client tools and a cached postgres:16 image. No running PostgreSQL server, local cluster marker outside image storage, database dump or scheduled database backup was found.
- VPS2 is a single-node Swarm leader. The church-app auth, church-core, document and frontend services each run one replica. Standalone Nginx, Certbot, Prometheus, Node Exporter and cAdvisor bring the total to nine running containers. Sixteen anonymous volumes occupy 12 GiB. Fourteen were dangling. Do not prune them without inspecting and backing up their contents.
- VPS2 UFW was inactive with IPv4 and IPv6 INPUT policies ACCEPT. The provider firewall is unverified. TCP listeners included 22, 80, 443, 2377, 4001–4003, 4080, 7946, 8081, 9090 and 9100. UDP listeners included 4789 and 7946. Retire the Swarm and legacy monitoring ports as part of the approved outage.

## Change history

- VPS1 Docker Compose v5.5.0 is installed. No modems were detected. Disabled and stopped ModemManager using systemctl disable --now ModemManager.service. Verified inactive and disabled. Revert if needed with systemctl enable --now ModemManager.service.
- VPS1 UFW initially restricted TCP 5432 to the three non-loopback sources already covered by pg_hba.conf. These are VPS2, the existing external client /32 and the 172.19.0.0/16 Docker subnet. Removed the unrestricted IPv4 and IPv6 rules. Verified UFW status, pg_isready and SSH 9094 listener. No replication slots were found. Remove remaining 5432 exceptions once the cluster retires. The pre-change firewall configuration is archived.
- The admin backend address was on 172.18.0.0/16, outside the existing database allowlist. It was unhealthy before cleanup. No additional access was granted.
- Direct inspection confirmed the VPS2 church auth, church-core and document services all reference VPS1 as their database host. Stopping PostgreSQL on VPS1 interrupts these services. Coordinate retirement or migrate their databases and connections first.

## Initial retirement and database provisioning

This section records the pre-cleanup state. The final cleanup below supersedes the restart instructions.

The operator approved retirement of both legacy websites and the church stack after backups. This approval does not cover deleting their data.

### VPS1

- Stopped the eight previously active containers and set restart policies to no. Docker remains active for the new Compose deployment. Legacy containers, images, networks, volumes and bind mounts remain available. No volume pruning was performed.
- Under /var/backups/servicecam the files legacy-inspect.json and volume-inspect.json record the old settings. volumes-pre.tar, volumes-final.tar and apps-final.tar.gz cover the legacy volumes and project directories. Verify with sha256sum -c DOCKER-SHA256SUMS from the backup directory. Restore original restart policies from the inspection file only if rolling back. The previous Certbot policy was no and the other seven were unless-stopped.
- After checking there were no other client sessions, removed all remaining UFW exceptions for 5432, repeated the logical backup and isolated restore test, stopped 16/main and archived the stopped data directory in pg16-cold.tar. Verify COLD-SHA256SUMS and final/SHA256SUMS from their respective directories. Removed postgresql-16, postgresql and postgresql-contrib without purging data. Also removed postgresql-client-16, postgresql-client-common and postgresql-common after checking removal dependencies. No installed postgresql packages, running containers or 5432 listener remained. SSH 9094 and Docker were active. HTTP and HTTPS were free. The stopped cluster data remains in /var/lib/postgresql/16/main. Isolated test copies are under the root-only restore-tests directory in the backup tree. Root had 82 GiB available.
- Rollback requires PostgreSQL 16 binaries, preserved data/configuration and scoped connectivity for the original clients. Do not restore the former worldwide UFW rules. Verify database health before restarting legacy backends. Stop any replacement reverse proxy before starting the old Nginx.

### VPS2

Native PostgreSQL 17.12 was installed using the signed PGDG repository. The new cluster is local only. Local socket authentication uses peer and loopback TCP uses SCRAM. Cluster 17/main is enabled at boot and online on 127.0.0.1:5432 and the Unix socket. Client 16.16 was retained. Only the default databases exist. The legacy application databases were not imported.

| Setting | Location |
| --- | --- |
| Server | /etc/postgresql/17/main/postgresql.conf |
| Client access | /etc/postgresql/17/main/pg_hba.conf |
| Data | /var/lib/postgresql/17/main |
| Service | postgresql@17-main.service |
| Package source | https://apt.postgresql.org/pub/repos/apt noble-pgdg |

All four church services were scaled to zero. Nginx, Certbot, Prometheus, Node Exporter and cAdvisor were stopped with restart policies disabled. docker.service and docker.socket are disabled and inactive. Only SSH remained externally bound over TCP. Swarm membership, images and volumes were preserved. Do not start Docker casually on this host because it can reactivate Swarm listeners.

The root-only directory /root/vps2-retirement-20261222/ (0700, about 10 GiB) contains configurations, certificates, service definitions, church filesystems, active volumes, rollback settings and cold Swarm state. Checksums and cold volume comparisons passed after separating the stale Prometheus runtime lock. Root had 25 GiB available. The archive is local. For rollback first recover the original databases and scoped client access on VPS1. Re-enable Docker and its socket, restore policies from containers.json, start the five standalone containers and scale the four church services back to one replica each.

## Final application cleanup

### VPS1

After comparing the archives with the stopped projects and database cluster, removed the 11 containers, 31 images, 22 volumes, admin-network and myapp_default. Removed the retired myapp, admin-app, swarmapp and pg_backup directories and the offline PostgreSQL 16 data and configuration directories. Uninstalled Dynatrace OneAgent via its vendor uninstaller and archived residual configuration and logs. SSH and Docker remained active. Docker reported no images, containers, volumes or build cache. Root had 87 GiB available.

The protected /var/backups/servicecam directory occupied 1,487,941,632 bytes on disk. Additional records include extra-legacy.tar.gz for legacy scripts, church dumps and cluster configuration, stopped-containers.json, old-images.json and OneAgent archives. EXTRA-SHA256SUMS and AGENT-SHA256SUMS cover the extra archives. Recovery now requires recreating the application directories, Docker networks, images and volumes using the archives and inspection records. Registry availability for old images has not been verified.

### VPS2

The final VPS2 retirement backup included deployment.tar, engine.tar.zst and the original retirement files. All 16 manifest entries passed verification. The first transfer was interrupted when the source changed. The replacement transfer used the finalized tree with stable metadata.

## Off-server copies on 2026-12-22

The Windows operator PC holds the following files in D:\ServiceCam-Backups with private access and matching .sha256 sidecars. Both archives passed SHA-256 comparison and tar readability checks. The archived paths described above are historical source paths.

| Archive | Bytes | SHA-256 |
| --- | ---: | --- |
| servicecam-vps1-20261222.tar.gz | 846007299 | 0076a75f17d620d6622ba56429d053c46f1cf3ad44c5ed495f659bec3cb5cfc2 |
| servicecam-vps2-20261222.tar.gz | 11517869017 | 4d1ec944703359eb0f38ad60e11cac5bf5091030215cc16d3fd2b135d0f660fc |

The VPS1 source directory and transfer archive were deleted after verification. VPS2 source removal is pending direct approval. For recovery check the sidecar against Get-FileHash -Algorithm SHA256 on the PC, then extract into a private staging directory on an isolated Linux system. Never commit backup contents to Git.

## Verification after maintenance

On VPS1 check docker ps, ss -lnt, ufw status and systemctl is-active docker ssh. Expect no legacy containers or 5432 rules. On VPS2 use pg_lsclusters, pg_isready -h 127.0.0.1, sudo -u postgres psql -X -c 'SHOW listen_addresses', ss -lnt and systemctl is-active docker.service docker.socket. Expect 17/main online, local connections only and both Docker units inactive.

## Backup and rollback record

VPS1 has a root-restricted local backup under /var/backups/servicecam. The initial directory holds cluster globals, custom dumps of postgres, onecommunity, auth_db, church_core_db and document_core_db, and an archive of PostgreSQL and UFW configuration. All five dumps and roles restored successfully into an isolated PostgreSQL 16 instance, subsequently stopped. The legacy-apps.tar.gz archive covers the myapp and admin-app directories including Compose files, bind-mounted configuration and certificates. Archive readability and checksums were verified. These files contain secrets and must stay outside Git.

This backup does not cover the Windows MVP, external object storage, or an off-host disaster recovery copy. For recovery verify SHA256SUMS in the backup root and initial directory. For physical recovery restore pg16-cold.tar and the archived configuration on an isolated host with matching PostgreSQL 16 packages. For logical recovery use a fresh isolated cluster with a distinct bootstrap superuser, restore globals via psql with ON_ERROR_STOP, create each missing database and use pg_restore --exit-on-error for each dump. Restore the original Compose directories and start only previously active services after checking port ownership.

## Planned configuration and acceptance checks

1. Keep a second encrypted copy of the verified Windows archives and rehearse recovery.
2. On VPS1 before deployment, verify no postgres process or listener, no PostgreSQL container and no port conflicts. Use a disposable client or the VPS2 client for database checks.
3. On VPS2 use the new native PostgreSQL 17 cluster. Configure loopback and private listening addresses, a restricted pg_hba.conf rule for VPS1, dedicated application, migration and monitoring roles, and encrypted off-host backups. Test a restore and verify database access from VPS1.
4. Create production Compose settings separate from the local compose.yaml. Supply external DATABASE_URL to both APIs and the one-off migrate job. Remove local postgres dependencies, seed and Mailpit. Configure production SMTP, object storage, TLS and credentials outside Git. Route servicecam.org and admin.servicecam.org to their respective web and API services. Preserve https://servicecam.org/api for mobile.
5. Keep metrics endpoints private. Scrape VPS1 host and container metrics plus VPS2 database metrics from postgres_exporter on VPS1. Persist Prometheus data and configure Alertmanager independently of the PC. VPS2 OS metrics require a separate host collector if approved.
6. Rehearse restore of the actual Windows MVP database and validate uploads. Freeze source writes, take a final dump, restore and apply pending migrations once. Check row counts, login, search, uploads, admin and mobile before routing traffic. Keep the prior origin available and reconcile any new writes before rolling back.
