import express from 'express';
import rateLimit from 'express-rate-limit';
import bcrypt from 'bcrypt';
import {randomInt, randomUUID, randomBytes, createHmac} from 'node:crypto';
import nodemailer from 'nodemailer';

export function recoveryRouter({query, scope}) {
 const router=express.Router(), admin=scope==='admin';
 const table=admin?'admin_users':'users';
 const active=admin?'is_active=true':"status='active'";
 const name=admin?'full_name':'display_name';
 const hash=(id,code)=>createHmac('sha256',process.env.SESSION_SECRET).update(`${scope}:${id}:${code}`).digest('hex');
 router.use(rateLimit({windowMs:15*60*1000,max:30,standardHeaders:true,legacyHeaders:false}));
 router.post('/begin',async(req,res)=>{
  const email=typeof req.body.email==='string'?req.body.email.trim().toLowerCase():'';
  const purpose=req.body.purpose;
  if(email.length>254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||!['password','identity'].includes(purpose))return res.status(400).json({error:'Check your email and recovery option.'});
  const challengeId=randomUUID(), code=String(randomInt(100000,1000000));
  try {
   const accounts=await query(`SELECT id FROM ${table} WHERE email=$1 AND ${active}`,[email]);
   const account=accounts.rows[0];
   const result=await query(`INSERT INTO account_recovery(scope,email,purpose,challenge_id,account_id,code_hash,expires_at)
    VALUES($1,$2,$3,$4,$5,$6,now()+interval '15 minutes')
    ON CONFLICT(scope,email,purpose) DO UPDATE SET challenge_id=$4,account_id=$5,code_hash=$6,
    expires_at=now()+interval '15 minutes',attempts=0,consumed_at=NULL,reset_token_hash=NULL,reset_expires_at=NULL,reset_used_at=NULL,requested_at=now(),
    sends=CASE WHEN account_recovery.window_start<now()-interval '1 hour' THEN 1 ELSE account_recovery.sends+1 END,
    window_start=CASE WHEN account_recovery.window_start<now()-interval '1 hour' THEN now() ELSE account_recovery.window_start END
    WHERE account_recovery.requested_at<now()-interval '60 seconds'
    AND (account_recovery.sends<5 OR account_recovery.window_start<now()-interval '1 hour') RETURNING challenge_id`,
    [scope,email,purpose,challengeId,account?.id||null,hash(challengeId,code)]);
   if(account && result.rows.length){
    try {
     const transport=nodemailer.createTransport({host:process.env.SMTP_HOST,port:Number(process.env.SMTP_PORT||587),secure:Number(process.env.SMTP_PORT||587)===465,
      ...(process.env.SMTP_USER?{auth:{user:process.env.SMTP_USER,pass:process.env.SMTP_PASS}}:{}),connectionTimeout:10000,socketTimeout:15000});
     await transport.sendMail({from:process.env.SMTP_FROM,to:email,subject:purpose==='password'?'One Community password reset code':'One Community login details recovery code',
      text:`Your One Community ${admin?'admin ':''}${purpose==='password'?'password reset':'login details recovery'} code is: ${code}\nIt expires in 15 minutes. If you did not request this, ignore this email.\n\nThis message is from One Community. Do not reply to this email.\nContact us: https://servicecam.org`});
    }catch{
     await query('UPDATE account_recovery SET consumed_at=now() WHERE challenge_id=$1',[challengeId]);
    }
   }
   // Same response for unknown/inactive accounts, throttled requests and mail failures.
   return res.json({challengeId,message:'If this email has an active account, a code will be sent. Wait at least one minute before requesting another code.'});
  }catch{return res.status(503).json({error:'Account recovery is temporarily unavailable.'});}
 });
 router.post('/verify',async(req,res)=>{
  const {challengeId,code}=req.body;
  if(!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(challengeId||'')||!/^\d{6}$/.test(code||''))return res.status(400).json({error:'Invalid or expired code. Request a new code.'});
  const token=randomBytes(32).toString('hex');
  try{
   const {rows}=await query(`UPDATE account_recovery SET attempts=attempts+1,
    consumed_at=CASE WHEN code_hash=$3 THEN now() ELSE consumed_at END,
    reset_token_hash=CASE WHEN code_hash=$3 THEN $4 ELSE NULL END,
    reset_expires_at=CASE WHEN code_hash=$3 THEN now()+interval '10 minutes' ELSE NULL END
    WHERE challenge_id=$1 AND scope=$2 AND purpose='password' AND consumed_at IS NULL AND expires_at>now() AND attempts<5
    AND account_id IN (SELECT id FROM ${table} WHERE ${active})
    RETURNING code_hash=$3 AS valid`,[challengeId,scope,hash(challengeId,code),hash(challengeId,token)]);
   if(!rows[0]?.valid)return res.status(400).json({error:'Invalid or expired code. Request a new code.'});
   return res.json({ok:true,resetToken:token});
  }catch{return res.status(503).json({error:'Account recovery is temporarily unavailable.'});}
 });
 router.post('/complete',async(req,res)=>{
  const {challengeId,code,purpose,password,resetToken}=req.body;
  if(!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(challengeId||'')||!(purpose==='password'?/^[0-9a-f]{64}$/.test(resetToken||''):/^\d{6}$/.test(code||''))||!['password','identity'].includes(purpose))return res.status(400).json({error:'Invalid or expired code. Request a new code.'});
  if(purpose==='password'&&(typeof password!=='string'||password.length<8||Buffer.byteLength(password,'utf8')>72))return res.status(400).json({error:'Password must be at least 8 characters and at most 72 bytes.'});
  try {
   const passwordHash=purpose==='password'?await bcrypt.hash(password,12):null;
   const result=purpose==='password'?await query(`WITH checked AS (
    UPDATE account_recovery SET reset_used_at=now() WHERE challenge_id=$1 AND scope=$2 AND purpose='password'
    AND reset_token_hash=$3 AND reset_used_at IS NULL AND reset_expires_at>now() RETURNING account_id
   ) UPDATE ${table} SET password_hash=$4,auth_version=auth_version+1,updated_at=now()
    WHERE id IN (SELECT account_id FROM checked) AND ${active} RETURNING email,${name} AS name`,
    [challengeId,scope,hash(challengeId,resetToken),passwordHash]):await query(`WITH checked AS (
    UPDATE account_recovery SET attempts=attempts+1,consumed_at=CASE WHEN code_hash=$3 THEN now() ELSE consumed_at END
    WHERE challenge_id=$1 AND scope=$2 AND purpose='identity' AND consumed_at IS NULL AND expires_at>now() AND attempts<5
    RETURNING account_id,code_hash=$3 AS valid
   ) SELECT email,${name} AS name FROM ${table} WHERE id IN(SELECT account_id FROM checked WHERE valid) AND ${active}`,
    [challengeId,scope,hash(challengeId,code)]);
   if(!result.rows.length)return res.status(400).json({error:'Invalid or expired code. Request a new code.'});
   if(purpose==='password'){
    const done=()=>res.json({ok:true,message:'Password updated. Sign in with your new password.'});
    if(admin && req.session?.destroy)return req.session.destroy(done);
    if(!admin && req.session)req.session=null;
    return done();
   }
   return res.json({ok:true,email:result.rows[0].email,name:result.rows[0].name||'',message:'Use this email address to sign in.'});
  }catch{return res.status(503).json({error:'Account recovery is temporarily unavailable.'});}
 });
 return router;
}
