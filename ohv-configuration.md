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

## Applied changes

- VPS1 Docker Compose v5.5.0 is installed. No modems were detected. Disabled and stopped ModemManager using systemctl disable --now ModemManager.service. Verified inactive and disabled. Revert if needed with systemctl enable --now ModemManager.service.
- VPS1 UFW now restricts TCP 5432 to the three non-loopback sources already covered by pg_hba.conf. These are VPS2, the existing external client /32 and the 172.19.0.0/16 Docker subnet. Removed the unrestricted IPv4 and IPv6 rules. Verified UFW status, pg_isready and SSH 9094 listener. No replication slots were found. Remove remaining 5432 exceptions once the cluster retires. The pre-change firewall configuration is archived.
- The admin backend address was on 172.18.0.0/16, outside the existing database allowlist. It was unhealthy before cleanup. No additional access was granted.
- Direct inspection confirmed the VPS2 church auth, church-core and document services all reference VPS1 as their database host. Stopping PostgreSQL on VPS1 interrupts these services. Coordinate retirement or migrate their databases and connections first.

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
