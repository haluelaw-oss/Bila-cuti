// Cloudflare Worker for Bila Cuti. Keep FIREBASE_SERVICE_ACCOUNT as an encrypted secret.
const PROJECT = 'bila-cuti';
const API_KEY = 'AIzaSyD4aPy2VyuPAIJ01ZmXe64hbIOBnAvfbiw';
const IDENTITY = 'https://identitytoolkit.googleapis.com/v1';
const ORIGINS = new Set(['https://bila-cuti.web.app','https://bila-cuti.firebaseapp.com','https://haluelaw-oss.github.io']);
const enc = new TextEncoder();
const base64url = bytes => btoa(String.fromCharCode(...bytes)).replace(/=/g,'').replace(/\+/g,'-').replace(/\//g,'_');
const json64 = value => base64url(enc.encode(JSON.stringify(value)));
function fail(status,message){throw Object.assign(new Error(message),{status})}
async function call(url,options){
  let response;
  try { response=await fetch(url,options); } catch { fail(502,'Google service unavailable. Retry later.'); }
  let data;
  try { data=await response.json(); } catch { fail(502,'Unexpected Google service response.'); }
  return {ok:response.ok,status:response.status,data};
}
const post = (url,body,token) => call(url,{method:'POST',headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},body:JSON.stringify(body)});
function notFound(result){
  return !result.ok && [400,404].includes(result.status) && result.data?.error?.message==='USER_NOT_FOUND';
}
function upstream(result,operation){
  // Report only a safe status code, never Google's raw response or credentials.
  fail(502,operation+' failed (Google HTTP '+result.status+').');
}
async function serviceToken(env){
  let sa;
  try{sa=JSON.parse(env.FIREBASE_SERVICE_ACCOUNT)}catch{fail(500,'Worker service account is not configured.')}
  if(sa.project_id!==PROJECT||!sa.client_email||!sa.private_key)fail(500,'Worker service account project mismatch.');
  const now=Math.floor(Date.now()/1000);
  const unsigned=json64({alg:'RS256',typ:'JWT'})+'.'+json64({iss:sa.client_email,scope:'https://www.googleapis.com/auth/cloud-platform',aud:'https://oauth2.googleapis.com/token',iat:now,exp:now+3600});
  const pk=Uint8Array.from(atob(sa.private_key.replace(/-----BEGIN PRIVATE KEY-----|-----END PRIVATE KEY-----|\s/g,'')),c=>c.charCodeAt(0));
  const key=await crypto.subtle.importKey('pkcs8',pk,{name:'RSASSA-PKCS1-v1_5',hash:'SHA-256'},false,['sign']);
  const sig=await crypto.subtle.sign('RSASSA-PKCS1-v1_5',key,enc.encode(unsigned));
  const result=await call('https://oauth2.googleapis.com/token',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({grant_type:'urn:ietf:params:oauth:grant-type:jwt-bearer',assertion:unsigned+'.'+base64url(new Uint8Array(sig))})});
  if(!result.ok||typeof result.data?.access_token!=='string')upstream(result,'Service authentication');
  return result.data.access_token;
}
function claimsOf(token){
  try{
    const part=token.split('.')[1].replace(/-/g,'+').replace(/_/g,'/');
    return JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(part.padEnd(Math.ceil(part.length/4)*4,'=')),c=>c.charCodeAt(0))));
  }catch{fail(401,'Sign in again.')}
}
function validUid(uid){return typeof uid==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(uid)}
async function memberRole(uid,access){
  const result=await call('https://firestore.googleapis.com/v1/projects/'+PROJECT+'/databases/(default)/documents/bcMembers/'+encodeURIComponent(uid),{headers:{Authorization:'Bearer '+access}});
  if(result.status===404)return null;
  if(!result.ok)upstream(result,'Member lookup');
  return result.data?.fields?.role?.stringValue;
}
async function lookup(uid,access){
  const result=await post(IDENTITY+'/projects/'+PROJECT+'/accounts:lookup',{localId:[uid]},access);
  if(notFound(result))return null;
  if(!result.ok)upstream(result,'Login lookup');
  if(!result.data||typeof result.data!=='object'||Array.isArray(result.data)||result.data.error)fail(502,'Unexpected account lookup response.');
  // Protobuf JSON can omit an empty repeated users field.
  const users=result.data.users;
  if(users===undefined||Array.isArray(users)&&users.length===0)return null;
  if(!Array.isArray(users)||users.length!==1||users[0]?.localId!==uid)fail(502,'Unexpected account lookup response.');
  return users[0];
}
async function authenticate(request,env){
  const match=request.headers.get('Authorization')?.match(/^Bearer ([^\s]+)$/);
  if(!match)fail(401,'Sign in again.');
  const token=match[1],claims=claimsOf(token),now=Math.floor(Date.now()/1000);
  if(claims.aud!==PROJECT||claims.iss!=='https://securetoken.google.com/'+PROJECT||!validUid(claims.sub)||claims.firebase?.tenant||!Number.isFinite(claims.exp)||claims.exp<=now||!Number.isFinite(claims.auth_time)||claims.auth_time>now+30||now-claims.auth_time>300)fail(401,'Verify your admin PIN again.');
  // Google validates the ID token before any decoded claims are trusted.
  const result=await post(IDENTITY+'/accounts:lookup?key='+API_KEY,{idToken:token});
  if(!result.ok){if([400,401,403].includes(result.status))fail(401,'Sign in again.');upstream(result,'Admin authentication');}
  const caller=result.data?.users?.[0];
  if(caller?.localId!==claims.sub||caller.disabled)fail(401,'Sign in again.');
  const access=await serviceToken(env);
  const current=await lookup(claims.sub,access);
  if(!current||current.disabled||Number(current.validSince||0)>claims.auth_time)fail(401,'Sign in again.');
  if(await memberRole(claims.sub,access)!=='admin')fail(403,'Admin access required.');
  return {uid:claims.sub,access};
}
async function deleteLogin(uid,access){
  if(!await lookup(uid,access))return 'already-deleted';
  const result=await post(IDENTITY+'/projects/'+PROJECT+'/accounts:delete',{localId:uid},access);
  if(!result.ok&&!notFound(result))upstream(result,'Account deletion');
  if(await lookup(uid,access))fail(502,'Login still exists. Retry deletion.');
  return 'deleted';
}
export default {
  async fetch(request,env){
    const origin=request.headers.get('Origin');
    const headers={'Content-Type':'application/json','Cache-Control':'no-store','Vary':'Origin','Access-Control-Allow-Methods':'POST, OPTIONS, GET','Access-Control-Allow-Headers':'Authorization, Content-Type'};
    if(ORIGINS.has(origin))headers['Access-Control-Allow-Origin']=origin;
    const reply=(status,body)=>new Response(JSON.stringify(body),{status,headers});
    try{
      const path=new URL(request.url).pathname;
      if(origin&&!ORIGINS.has(origin))return reply(403,{message:'Origin not allowed.'});
      if(request.method==='OPTIONS')return new Response(null,{status:204,headers});
      if(request.method==='GET'&&path==='/')return reply(200,{message:'Bila Cuti API ready',version:2});
      if(request.method!=='POST'||path!=='/delete-staff')return reply(404,{message:'Not found.'});
      const caller=await authenticate(request,env);
      let body;try{body=await request.json()}catch{fail(400,'Invalid request.')}
      const uid=body?.uid;
      if(!validUid(uid)||uid===caller.uid)fail(400,'Invalid staff account.');
      if(await memberRole(uid,caller.access)!=='deleted')fail(409,'Remove team access before deleting the login.');
      const outcome=await deleteLogin(uid,caller.access);
      return reply(200,{message:'Staff login permanently deleted',uid,authDeleted:true,outcome});
    }catch(error){
      return reply(error.status||500,{message:error.status?error.message:'Worker configuration or service error.'});
    }
  }
};
