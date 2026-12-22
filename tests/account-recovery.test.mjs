import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire,registerHooks} from 'node:module';
import {fileURLToPath} from 'node:url';
import {PGlite} from '@electric-sql/pglite';
import {citext} from '@electric-sql/pglite/contrib/citext';
import {loadMigrations,applyMigrations} from '../scripts/migration-core.mjs';
const require=createRequire(new URL('../services/skill-visibility/package.json',import.meta.url));
const express=require('express'),request=require('supertest'),bcrypt=require('bcrypt');
registerHooks({load(url,ctx,next){if(url.endsWith('/nodemailer/lib/nodemailer.js'))return {format:'module',shortCircuit:true,source:'export default {createTransport:()=>({sendMail:(mail)=>globalThis.recoveryMail(mail)})}'};return next(url,ctx);}});
test('public/admin recovery uses isolated single-use codes, rate/attempt/expiry limits and revokes prior sessions',async t=>{
 const db=new PGlite({extensions:{citext}});await db.waitReady;t.after(()=>db.close());
 const query=async(sql,args)=>args?db.query(sql,args):db.exec(sql).then(r=>r.at(-1));
 await applyMigrations({query},await loadMigrations(fileURLToPath(new URL('../database/migrations',import.meta.url))));
 await db.exec("INSERT INTO users(email,phone,password_hash,role,display_name) VALUES('same@fixture.test','123456789','old','provider','Provider'); INSERT INTO admin_users(email,full_name,password_hash,role) VALUES('same@fixture.test','Root','old','root_admin')");
 process.env.SESSION_SECRET='recovery-test-secret';process.env.SMTP_HOST='mailpit';process.env.SMTP_FROM='no-reply@fixture.test';
 let mails=[],fail=false;globalThis.recoveryMail=mail=>{if(fail)throw Error('mail failure');mails.push(mail);};
 const {recoveryRouter}=await import('../services/skill-visibility/src/services/accountRecovery.js');
 const {recoveryRouter:adminRecovery}=await import('../apps/admin-api/src/services/accountRecovery.js');
 const app=express();app.use(express.json());app.use('/public',recoveryRouter({query,scope:'public'}));app.use('/admin',adminRecovery({query,scope:'admin'}));
 const begin=async(scope,purpose='password',email='same@fixture.test')=>(await request(app).post(`/${scope}/begin`).send({email,purpose}).expect(200)).body;
 const complete=(scope,id,code,purpose='password',password='NewPassword123!')=>({expect:async expected=>{
  let resetToken;
  if(purpose==='password'){
   const verification=await request(app).post(`/${scope}/verify`).send({challengeId:id,code});
   if(verification.status!==200){assert.equal(verification.status,expected);return verification;}
   resetToken=verification.body.resetToken;
  }
  return request(app).post(`/${scope}/complete`).send({challengeId:id,code,purpose,password,resetToken}).expect(expected);
 }});
 const unknown=await begin('public','password','unknown@fixture.test');assert.equal(mails.length,0);
 const publicCode=await begin('public');assert.equal(publicCode.message,unknown.message);assert.equal(mails.length,1);
 const code=mails[0].text.match(/code is: (\d{6})/)[1];
 await complete('admin',publicCode.challengeId,code).expect(400);
 await complete('public',publicCode.challengeId,code,'identity').expect(400);
 const throttled=await begin('public');assert.equal(mails.length,1);await complete('public',throttled.challengeId,code).expect(400);
 await complete('public',publicCode.challengeId,'000000').expect(400);
 await complete('public',publicCode.challengeId,code).expect(200);
 await complete('public',publicCode.challengeId,code).expect(400);
 const user=(await query('SELECT * FROM users')).rows[0];assert(await bcrypt.compare('NewPassword123!',user.password_hash));assert.equal(user.auth_version,1);
 assert.equal((await query('SELECT password_hash FROM admin_users')).rows[0].password_hash,'old');
 const identity=await begin('public','identity');const identityCode=mails.at(-1).text.match(/code is: (\d{6})/)[1];
 const recovered=await complete('public',identity.challengeId,identityCode,'identity').expect(200);assert.equal(recovered.body.email,'same@fixture.test');assert.equal(recovered.body.name,'Provider');assert(!('password_hash' in recovered.body));
 const admin=await begin('admin');const adminCode=mails.at(-1).text.match(/code is: (\d{6})/)[1];
 for(let i=0;i<5;i++)await complete('admin',admin.challengeId,'000000').expect(400);
 await complete('admin',admin.challengeId,adminCode).expect(400);
 await query("UPDATE account_recovery SET requested_at=now()-interval '2 minutes' WHERE scope='admin'");
 const expired=await begin('admin');const expiredCode=mails.at(-1).text.match(/code is: (\d{6})/)[1];await query("UPDATE account_recovery SET expires_at=now()-interval '1 minute' WHERE scope='admin'");await complete('admin',expired.challengeId,expiredCode).expect(400);
 await query("UPDATE account_recovery SET requested_at=now()-interval '2 minutes' WHERE scope='admin'");
 const good=await begin('admin');const goodCode=mails.at(-1).text.match(/code is: (\d{6})/)[1];await request(app).post('/admin/complete').send({challengeId:good.challengeId,code:goodCode,purpose:'password',password:'NewPassword123!'}).expect(400);
 const verified=await request(app).post('/admin/verify').send({challengeId:good.challengeId,code:goodCode}).expect(200);
 assert.equal((await query('SELECT password_hash FROM admin_users')).rows[0].password_hash,'old');
 await request(app).post('/public/complete').send({challengeId:good.challengeId,resetToken:verified.body.resetToken,purpose:'password',password:'NewPassword123!'}).expect(400);
 await request(app).post('/admin/complete').send({challengeId:good.challengeId,resetToken:verified.body.resetToken,purpose:'password',password:'NewPassword123!'}).expect(200);
 await request(app).post('/admin/complete').send({challengeId:good.challengeId,resetToken:verified.body.resetToken,purpose:'password',password:'NewPassword123!'}).expect(400);
assert.equal((await query('SELECT auth_version FROM admin_users')).rows[0].auth_version,1);
 await query("UPDATE account_recovery SET requested_at=now()-interval '2 minutes' WHERE scope='public'");fail=true;const failed=await begin('public');assert(failed.challengeId);assert((await query("SELECT consumed_at FROM account_recovery WHERE challenge_id=$1",[failed.challengeId])).rows[0].consumed_at);
});
