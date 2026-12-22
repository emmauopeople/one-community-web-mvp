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
- Earlier VPS2 inventory reported 4 vCPU, 7.6 GiB RAM, 72 GiB storage, church Swarm services and monitoring listeners. Current state is unverified. An inactive PostgreSQL system service alone does not exclude containers or retained data.

## Backup and rollback record

VPS1 has a root-restricted local backup under /var/backups/servicecam. The initial directory holds cluster globals, custom dumps of postgres, onecommunity, auth_db, church_core_db and document_core_db, and an archive of PostgreSQL and UFW configuration. All five dumps and roles restored successfully into an isolated PostgreSQL 16 instance, subsequently stopped. The legacy-apps.tar.gz archive covers the myapp and admin-app directories including Compose files, bind-mounted configuration and certificates. Archive readability and checksums were verified. These files contain secrets and must stay outside Git.

This backup does not cover the Windows MVP, external object storage, all Docker volumes or an off-host disaster recovery copy. Preserve the old images, volumes and datadir until rollback is no longer needed. For recovery verify SHA256SUMS in the backup root and initial directory. Prefer restarting the retained cluster with matching PostgreSQL 16 packages. For logical recovery use a fresh isolated cluster with a distinct bootstrap superuser, restore globals via psql with ON_ERROR_STOP, create each missing database and use pg_restore --exit-on-error for each dump. Restore the original Compose directories and start only previously active services after checking port ownership.

## Planned configuration and acceptance checks

1. Confirm retirement of legacy workloads and collect final backups after stopping writers. Inventory VPS2 clusters, Swarm services, mounts, listeners, firewall and active clients before changing packages. Do not initialize a new cluster over an existing data directory.
2. On VPS1 retire legacy Compose services, remove the PostgreSQL server and obsolete 5432 firewall rules. Verify no postgres process or listener, no PostgreSQL container and no port conflicts. Retain client tools if required for operations.
3. On VPS2 reuse a healthy native PostgreSQL 17 cluster if available. Configure loopback and private listening addresses, a restricted pg_hba.conf rule for VPS1, dedicated application, migration and monitoring roles, and encrypted off-host backups. Test a restore and verify database access from VPS1.
4. Create production Compose settings separate from the local compose.yaml. Supply external DATABASE_URL to both APIs and the one-off migrate job. Remove local postgres dependencies, seed and Mailpit. Configure production SMTP, object storage, TLS and credentials outside Git. Route servicecam.org and admin.servicecam.org to their respective web and API services. Preserve https://servicecam.org/api for mobile.
5. Keep metrics endpoints private. Scrape VPS1 host and container metrics plus VPS2 database metrics from postgres_exporter on VPS1. Persist Prometheus data and configure Alertmanager independently of the PC. VPS2 OS metrics require a separate host collector if approved.
6. Rehearse restore of the actual Windows MVP database and validate uploads. Freeze source writes, take a final dump, restore and apply pending migrations once. Check row counts, login, search, uploads, admin and mobile before routing traffic. Keep the prior origin available and reconcile any new writes before rolling back.
