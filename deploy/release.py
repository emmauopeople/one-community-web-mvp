"""Installed controller. Never run a controller supplied by the requested revision."""
from pathlib import Path
import json, os, re, signal, subprocess, sys, time, uuid

ROOT = Path('/var/lib/onecommunity')
REPO = 'https://github.com/emmauopeople/one-community-web-mvp.git'
SERVICES = {'skill-api': 'services/skill-visibility', 'admin-api': 'apps/admin-api',
            'public-web': 'apps/public-web', 'admin-web': 'apps/admin-web', 'migrate': ''}
DOMAINS = {'public': 'servicecam.org', 'admin': 'admin.servicecam.org'}


def run(*args, cwd=ROOT, env=None):
    return subprocess.check_output(args, cwd=cwd, env=env, text=True).strip()


def write(path, data):
    temp = path.with_suffix('.tmp')
    temp.write_text(data)
    temp.replace(path)


def require(ok, reason):
    if not ok:
        raise RuntimeError(reason)


def compose(color, sha, *args):
    return run('docker', 'compose', '-p', 'oc-' + color, '-f', 'deploy/compose.yml',
               *args, cwd=ROOT / sha, env=dict(os.environ, REV=sha, COLOR=color))


def images(sha):
    return {name: run('docker', 'image', 'inspect', '-f', '{{.Id}}', f'oc-{name}:{sha}')
            for name in SERVICES}


def prepare(op, sha):
    record = ROOT / ('healthy-' + sha)
    path = ROOT / sha
    if op == 'deploy':
        require(run('git', 'ls-remote', REPO, 'refs/heads/release').split()[0] == sha, 'stale release')
    if record.exists():
        require(images(sha) == json.loads(record.read_text()), 'image mismatch')
    else:
        require(op == 'deploy', 'unknown rollback')
        if not path.exists():
            run('git', 'clone', '--single-branch', '-b', 'release', '--depth=1', REPO, sha)
        require(run('git', 'rev-parse', 'HEAD', cwd=path) == sha, 'unexpected revision')
        require(not run('git', 'status', '--porcelain', '--ignored', cwd=path), 'dirty checkout')
        for name, folder in SERVICES.items():
            kind = 'tools' if not folder else name.split('-')[1]
            run('docker', 'build', '-q', '-f', 'infra/Dockerfile.' + kind,
                '--build-arg', 'APP_DIR=' + folder, '-t', f'oc-{name}:{sha}', '.', cwd=path)
    require(run('git', 'rev-parse', 'HEAD', cwd=path) == sha, 'release mismatch')
    require(not run('git', 'status', '--porcelain', '--ignored', cwd=path), 'modified release')


def route(color, sha):
    config = 'server { listen 8080 default_server; server_name _; return 404; }\n'
    for role, host in DOMAINS.items():
        config += f"""server {{
  listen 8080;
  server_name {host};
  client_max_body_size 10m;
  location / {{
    proxy_set_header Host $host;
    proxy_hide_header X-OC-Release;
    add_header X-OC-Release {sha} always;
    proxy_pass http://{role}-{color}:8080;
  }}
}}
"""
    write(ROOT / 'router/default.conf', config)
    run('docker', 'exec', 'oc-router', 'nginx', '-t')
    run('docker', 'exec', 'oc-router', 'nginx', '-s', 'reload')


def external(sha):
    for role, host in DOMAINS.items():
        checks = {'/': 200, '/api/admin/health': 404}
        if role == 'public':
            checks.update({'/api/skills/search?q=plumbing': 200, '/api/health/db': 404,
                           '/api/metrics': 404, '/api/admin/providers': 404})
        for path, status in checks.items():
            url = 'https://' + host + path + ('&' if '?' in path else '?') + 'oc=' + uuid.uuid4().hex
            result = run('curl', '-sS', '--max-time', '8', '-H', 'Cache-Control: no-cache',
                         '-w', '\\n%{http_code}:%header{x-oc-release}', url)
            body, _, marker = result.rpartition('\n')
            require(marker == f'{status}:{sha}', 'unexpected route ' + role + path)
            if path == '/':
                require('<html' in body.lower(), 'invalid home')
            if 'search?' in path:
                require(isinstance(json.loads(body)['results'], list), 'invalid search')


def probe(color, sha):
    for service in ('skill-api', 'admin-api'):
        cid = compose(color, sha, 'ps', '-q', service)
        require(run('docker', 'inspect', '-f', '{{.State.Health.Status}}', cid) == 'healthy', service)
    compose(color, sha, 'exec', '-T', 'skill-api', 'node', '-e', """
const http = require('node:http');
for (const [role,host] of [['public','servicecam.org'],['admin','admin.servicecam.org']]) {
  const req=http.get({hostname:role+'-gateway',port:8080,headers:{Host:host}},res=>{
    let body=''; res.on('data',c=>body+=c);
    res.on('end',()=>{if(res.statusCode!==200||!/<html/i.test(body))process.exit(1)});
  }); req.setTimeout(5000,()=>req.destroy(new Error('timeout')));
}""")


def promote(old, new):
    for _ in range(3):
        probe(*new)
        time.sleep(5)
    try:
        route(*new)
        deadline = time.monotonic() + 300
        while True:
            time.sleep(5)
            external(new[1])
            probe(*new)
            if time.monotonic() >= deadline:
                break
        write(ROOT / ('healthy-' + new[1]), json.dumps(images(new[1])))
        write(ROOT / 'active', ' '.join(new))
    except BaseException:
        route(*old)
        write(ROOT / 'active', ' '.join(old))
        time.sleep(5)
        external(old[1])
        raise


def main(op, sha, job):
    require(op in ('deploy', 'rollback') and re.fullmatch('[0-9a-f]{40}', sha)
            and re.fullmatch('[0-9]+-[0-9]+', job), 'invalid request')
    with (ROOT / 'lock').open('a') as lock:
        execute(lock, op, sha, job)


def execute(lock, op, sha, job):
    import fcntl
    fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
    ledger = ROOT / ('run-' + job)
    ledger.touch(exist_ok=False)
    old = (ROOT / 'active').read_text().split()
    require(len(old)==2 and old[0] in ('blue','green') and re.fullmatch('[0-9a-f]{40}',old[1])
            and sha != old[1], 'invalid active state')
    color = 'green' if old[0]=='blue' else 'blue'
    write(ledger, f'pending {op} {sha} from {old[1]}')
    probe(*old)
    external(old[1])
    prepare(op, sha)
    compose(color, sha, 'config', '--quiet')
    print(run('/usr/local/lib/onecommunity/backup.sh', job), flush=True)
    if op == 'deploy':
        require(run('git','ls-remote',REPO,'refs/heads/release').split()[0] == sha, 'superseded')
        compose(color, sha, 'run', '--rm', '--no-deps', 'migrate')
    compose(color, sha, 'up', '-d', '--wait', '--wait-timeout', '120', '--force-recreate')
    promote(old, [color, sha])
    write(ledger, f'success {op} {sha} from {old[1]}')


if __name__ == '__main__':
    def stop(*_):
        raise SystemExit(1)
    signal.signal(signal.SIGTERM, stop)
    main(*sys.argv[1:])
