import {useState,useEffect,useRef} from 'react';
import {t,useLocale} from '../i18n/index.js';
export default function AccountRecovery({api,initialOpen=false,onCancel}){
 useLocale();const epoch=useRef(0);const [open,setOpen]=useState(initialOpen),[step,setStep]=useState('email'),[purpose,setPurpose]=useState('password'),[email,setEmail]=useState(''),[challengeId,setChallenge]=useState(''),[code,setCode]=useState(''),[resetToken,setToken]=useState(''),[password,setPassword]=useState(''),[confirm,setConfirm]=useState(''),[busy,setBusy]=useState(false),[message,setMessage]=useState(''),[details,setDetails]=useState(null),[cooldown,setCooldown]=useState(0);
 useEffect(()=>{if(!open)return;const timer=setInterval(()=>setCooldown(v=>Math.max(0,v-1)),1000);return()=>clearInterval(timer);},[open]);
 const cancel=()=>{epoch.current++;setBusy(false);if(onCancel)onCancel();setOpen(false);setStep('email');setCode('');setToken('');setPassword('');setConfirm('');setMessage('');setDetails(null);};
 async function send(){const generation=epoch.current;const {data}=await api.post('/auth/recovery/begin',{email,purpose});if(generation!==epoch.current)return;setChallenge(data.challengeId);setCode('');setStep('code');setMessage(data.message);setCooldown(60);}
 async function submit(e){e.preventDefault();if(busy)return;const generation=epoch.current;setBusy(true);setMessage('');try{
 if(step==='email')await send();
 else if(step==='code'){
  if(purpose==='password'){const {data}=await api.post('/auth/recovery/verify',{challengeId,code});if(generation!==epoch.current)return;setToken(data.resetToken);setCode('');setStep('password');}
  else{const {data}=await api.post('/auth/recovery/complete',{challengeId,code,purpose});if(generation!==epoch.current)return;setDetails(data);setMessage(data.message);setStep('success');}
 }else if(step==='password'){if(password!==confirm)throw Error('Passwords do not match.');const {data}=await api.post('/auth/recovery/complete',{challengeId,resetToken,purpose,password});if(generation!==epoch.current)return;setMessage(data.message);setToken('');setPassword('');setConfirm('');setStep('success');}
 }catch(e){if(generation===epoch.current)setMessage(e.response?.data?.error||e.message);}finally{if(generation===epoch.current)setBusy(false);}}
 const field='block w-full border rounded-xl p-3 mt-1';
 const card=<section role="dialog" aria-modal="true" aria-label={t('Recover your account')} className="bg-white rounded-2xl p-6 w-full max-w-md space-y-4">
 <h2 className="text-xl font-semibold">{t('Recover your account')}</h2>
 <form onSubmit={submit} className="space-y-3">
 {step==='email'&&<><label className="block">{t('Recovery option')}<select className={field} value={purpose} disabled={busy} onChange={e=>setPurpose(e.target.value)}><option value="password">{t('Reset Password')}</option><option value="identity">{t('Recover login details')}</option></select></label>
 <label className="block">{t('Email')}<input className={field} required type="email" maxLength={254} autoComplete="email" value={email} onChange={e=>setEmail(e.target.value)}/></label></>}
 {step==='code'&&<><label className="block">{t('Verification Code')}<input className={field} required inputMode="numeric" pattern="[0-9]{6}" maxLength={6} autoComplete="one-time-code" value={code} onChange={e=>setCode(e.target.value)}/></label>
 <button type="button" className="text-blue-700 disabled:opacity-50" disabled={busy||cooldown>0} onClick={async()=>{setBusy(true);try{await send();}catch(e){setMessage(e.response?.data?.error||e.message);}finally{setBusy(false);}}}>{t('Resend code')}{cooldown>0?` (${cooldown}s)`:''}</button></>}
 {step==='password'&&<><label className="block">{t('New Password')}<input className={field} type="password" required minLength={8} maxLength={72} autoComplete="new-password" value={password} onChange={e=>setPassword(e.target.value)}/></label>
 <label className="block">{t('Confirm Password')}<input className={field} type="password" required autoComplete="new-password" value={confirm} onChange={e=>setConfirm(e.target.value)}/></label></>}
 {message&&<p role="status">{t(message)}</p>}{details&&<p>{details.name}<br/>{details.email}</p>}
 {step!=='success'&&<button className="bg-blue-700 text-white rounded-xl p-3 disabled:opacity-50" disabled={busy||(step==='code'&&!/^[0-9]{6}$/.test(code))||(step==='password'&&(password.length<8||password!==confirm))}>{t(busy?'Saving…':step==='email'?'Send Code':step==='code'?'Verify Code':'Reset Password')}</button>}
 <button type="button" className="block text-blue-700" onClick={cancel}>{t(step==='success'?'Back to login':'Cancel')}</button>
 </form></section>;
 if(!open)return <button type="button" className="text-blue-700 mt-4" onClick={()=>setOpen(true)}>{t('Forgot password or login details?')}</button>;
 return initialOpen?card:<div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4 overflow-y-auto">{card}</div>;
}
