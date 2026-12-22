import {readFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import assert from 'node:assert/strict';
import {parse} from 'yaml';
const workflow = parse(readFileSync('.github/workflows/production.yml','utf8'));
assert.deepEqual(Object.keys(workflow.on), ['workflow_dispatch']);
assert.equal(workflow.jobs.production.environment,'production');
assert.equal(workflow.jobs.production.needs,'verify');
assert.equal(workflow.concurrency['cancel-in-progress'],false);
for (const job of Object.values(workflow.jobs)) {
  for(const step of job.steps) execFileSync('bash',['-n'],{input:step.run});
}
const env = {...process.env, REV:'test',COLOR:'blue',CLOUDFLARED_IMAGE:'cloudflare/cloudflared:test'};
for (const file of ['compose','edge']) {
  const cfg=JSON.parse(execFileSync('docker',['compose','-f','deploy/'+file+'.yml','--profile','tools','config','--no-env-resolution','--format','json'],{env}));
  for(const [name,service] of Object.entries(cfg.services)){
    assert(!['seed','mailpit','postgres'].includes(name));
    assert(!service.ports?.length);
    if(['skill-api','admin-api','migrate'].includes(name)){
      assert.equal(service.environment.PGSSLMODE,'verify-full');
      assert.equal(service.environment.LOCAL_DEVELOPMENT,'false');
    }
  }
}
console.log('Release controls and production Compose checks passed');
