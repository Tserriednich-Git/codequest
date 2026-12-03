import {createServer} from 'node:http';
import {randomUUID,scryptSync,timingSafeEqual} from 'node:crypto';
import {fork} from 'node:child_process';
import {existsSync} from 'node:fs';
import {mkdir,readFile,writeFile,rename} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {levelCount,learningRoute,publicLevel,tracks} from '../app/curriculum.mjs';
import {jobLifetime,redisKeys} from './queue.mjs';
const root=fileURLToPath(new URL('..',import.meta.url));
const file=process.env.CQ_DATA||path.join(root,'.data','store.json');
const hash=(pass,salt=randomUUID())=>salt+':'+scryptSync(pass,salt,32).toString('hex');
const verify=(pass,saved)=>{const [salt,hex]=saved.split(':');return timingSafeEqual(Buffer.from(hex,'hex'),Buffer.from(hash(pass,salt).split(':')[1],'hex'));};
const safeUser=({pass,...user})=>user;
const countryCodes=['PA','MX','CO','AR','PE','CL','ES','US','OT'];
const seed=()=>{
  if(process.env.CQ_DEMO==='0'){
    const handle=process.env.CQ_TEACHER_HANDLE, password=process.env.CQ_TEACHER_PASSWORD;
    if(!/^[a-z][a-z0-9_-]{2,25}$/.test(handle||'')||typeof password!=='string'||password.length<14)
      throw Error('Configura CQ_TEACHER_HANDLE y una CQ_TEACHER_PASSWORD de al menos 14 caracteres.');
    return {users:{'first-teacher':{id:'first-teacher',name:'Docente',handle,role:'teacher',country:'OT',pass:hash(password)}},progress:{},classes:[]};
  }
  return {
  users:{'demo-learner':{id:'demo-learner',name:'Alex Rivera',handle:'alumno',role:'learner',country:'PA',pass:hash('aprende-demo')},
    'demo-teacher':{id:'demo-teacher',name:'Sofía Torres',handle:'profesora',role:'teacher',country:'PA',pass:hash('enseña-demo')}},
  progress:{},classes:[{id:'clase-demo',name:'Programación desde cero',teacher:'demo-teacher',invite:'QUEST1',members:['demo-learner'],tasks:[{id:'tarea-demo',title:'Primer problema',level:1}]}]
  };
};
let database,redis,queueRedis,state;
const keys=redisKeys();
if(process.env.DATABASE_URL){
  const {default:pg}=await import('pg');
  database=new pg.Pool({connectionString:process.env.DATABASE_URL});
  await database.query('CREATE TABLE IF NOT EXISTS codequest_state (id integer PRIMARY KEY, document jsonb NOT NULL)');
  const existing=await database.query('SELECT id FROM codequest_state WHERE id=1');
  if(!existing.rowCount)await database.query('INSERT INTO codequest_state (id,document) VALUES (1,$1) ON CONFLICT DO NOTHING',[seed()]);
}else{
  try{state=JSON.parse(await readFile(file,'utf8'));}catch(error){if(error.code!=='ENOENT')throw error;state=seed();}
}
async function connectRedis(url){
  const {createClient}=await import('redis');
  const client=createClient({url,disableOfflineQueue:true,socket:{connectTimeout:3000}});
  client.on('error',error=>console.error(error.message));
  await client.connect();
  return client;
}
if(process.env.REDIS_URL)redis=await connectRedis(process.env.REDIS_URL);
const queueAddress=process.env.CQ_QUEUE_REDIS_URL||process.env.REDIS_URL;
if(queueAddress)queueRedis=queueAddress===process.env.REDIS_URL?redis:await connectRedis(queueAddress);
const snapshot=async()=>database?(await database.query('SELECT document FROM codequest_state WHERE id=1')).rows[0].document:structuredClone(state);
let transaction=Promise.resolve();
function mutate(fn){
  if(database)return (async()=>{
    const client=await database.connect();
    try{await client.query('BEGIN');const {rows}=await client.query('SELECT document FROM codequest_state WHERE id=1 FOR UPDATE');const draft=rows[0].document,result=fn(draft);
      await client.query('UPDATE codequest_state SET document=$1 WHERE id=1',[draft]);await client.query('COMMIT');return result;
    }catch(error){await client.query('ROLLBACK');throw error;}finally{client.release();}
  })();
  const task=transaction.then(async()=>{
    const draft=structuredClone(state),result=fn(draft);
    await mkdir(path.dirname(file),{recursive:true});await writeFile(file+'.tmp',JSON.stringify(draft));await rename(file+'.tmp',file);
    state=draft;return result;
  });
  transaction=task.catch(()=>{});return task;
}
const sessions=new Map(), streams=new Set(), activeJobs=new Map(), loginLimits=new Map();
const DAY=86400000;
const dateKey=time=>new Date(time).toISOString().slice(0,10);
const isoWeekStart=now=>{const date=new Date(now);date.setUTCHours(0,0,0,0);date.setUTCDate(date.getUTCDate()-(date.getUTCDay()+6)%7);return +date;};
const empty=()=>({levels:{},xp:0,days:[]});
const progressFor=(s,id)=>s.progress[id]||empty();
function streak(days,now=Date.now()){
  let elapsed=days.includes(dateKey(now))?0:1;
  const start=elapsed;while(days.includes(dateKey(now-elapsed*DAY)))elapsed++;
  return elapsed-start;
}
function standings(s, filter, country){
  const start=isoWeekStart(Date.now());
  return Object.values(s.users).filter(u=>u.role==='learner'&&(filter!=='country'||u.country===country)).map(u=>{
    const p=progressFor(s,u.id);
    const xp=filter==='weekly'?Object.values(p.levels).filter(l=>l.solvedAt>=start).reduce((n,l)=>n+l.points,0):p.xp;
    return {handle:u.handle,country:u.country,xp,solved:Object.values(p.levels).filter(l=>l.solvedAt).length};
  }).sort((a,b)=>b.xp-a.xp||a.handle.localeCompare(b.handle,'es')).slice(0,50);
}
async function publish(s,user,now){
  if(redis)try{
    const progress=progressFor(s,user.id), start=isoWeekStart(now), weekly=keys.weekly(dateKey(start));
    const setScore={comparison:'GT'};
    const weekScore=Object.values(progress.levels).filter(level=>level.solvedAt>=start).reduce((sum,level)=>sum+level.points,0);
    await redis.multi().zAdd(keys.global,{score:progress.xp,value:user.handle},setScore)
      .zAdd(keys.country(user.country),{score:progress.xp,value:user.handle},setScore)
      .zAdd(weekly,{score:weekScore,value:user.handle},setScore).expireAt(weekly,Math.floor((start+14*DAY)/1000)).exec();
  }catch(error){console.error('Ranking:',error.message);}
  for(const client of streams)client.write('data: {"changed":true}\n\n');
}
function requestError(message,status=400){return Object.assign(Error(message),{status});}
async function body(req){
  let chunks=[],length=0;
  for await(const piece of req){length+=piece.length;if(length>15000)throw requestError('Solicitud demasiado grande.',413);chunks.push(piece);}
  let document;
  try{document=JSON.parse(Buffer.concat(chunks).toString()||'{}');}catch{throw requestError('JSON no válido.');}
  if(!document||typeof document!=='object'||Array.isArray(document))throw requestError('Se esperaba un objeto JSON.');
  return document;
}
const send=(res,status,data)=>{res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});res.end(JSON.stringify(data));};
const cookie=req=>/(?:^|; )cq_session=([a-f0-9-]+)/.exec(req.headers.cookie||'')?.[1];
async function setSession(res,user){
  const token=randomUUID(),session={id:user.id,until:Date.now()+7*DAY};
  if(redis)await redis.set(keys.session(token),JSON.stringify(session),{EX:604800});
  else sessions.set(token,session);
  res.setHeader('Set-Cookie','cq_session='+token+'; Path=/; HttpOnly; SameSite=Lax; Max-Age=604800'+(process.env.CQ_HTTPS==='1'?'; Secure':''));
}
async function requireUser(req,s){
  const token=cookie(req);
  const session=token?(redis?JSON.parse(await redis.get(keys.session(token))):sessions.get(token)):null;
  const user=session?.until>Date.now()?s.users[session.id]:null;
  if(!redis&&session&&!user)sessions.delete(token);
  if(!user)throw requestError('Inicia sesión para continuar.',401);
  return user;
}
async function judgeJob(id,code){
  if(queueRedis){
    try{
      if(await queueRedis.xLen(keys.stream)>=100)throw requestError('Cola llena. Vuelve a intentarlo en unos segundos.',503);
      const key=randomUUID(),expires=Date.now()+jobLifetime;
      await queueRedis.xAdd(keys.stream,'*',{payload:JSON.stringify({key,id,code,expires})});
      while(Date.now()<expires){
        await new Promise(r=>setTimeout(r,65));const hit=await queueRedis.getDel(keys.result(key));if(hit)return JSON.parse(hit);
      }
    }catch(error){
      if(error.status)throw error;
      console.error('Cola:',error.message);
      throw requestError('La cola de corrección no está disponible. Intenta de nuevo.',503);
    }
    throw requestError('El ejecutor no respondió a tiempo.',503);
  }
  return new Promise((resolve,reject)=>{
    const env=Object.fromEntries(['SystemRoot','WINDIR','TEMP','TMP','TMPDIR'].filter(k=>process.env[k]).map(k=>[k,process.env[k]]));
    const child=fork(new URL('./runner.mjs',import.meta.url),[],{execArgv:['--max-old-space-size=32'],env,stdio:['ignore','ignore','ignore','ipc']});
    const timer=setTimeout(()=>{child.kill();reject(requestError('El ejecutor no respondió a tiempo.',503));},2200);
    child.once('message',result=>{clearTimeout(timer);resolve(result);});child.once('exit',()=>{clearTimeout(timer);reject(requestError('El ejecutor se cerró.',503));});
    child.once('error',error=>{clearTimeout(timer);reject(error);});child.send({id,code});
  });
}
const publicData=(s,u)=>{const p=progressFor(s,u.id);return {user:safeUser(u),progress:p,streak:streak(p.days),due:Object.entries(p.levels).filter(([,l])=>l.dueAt<=Date.now()).map(([id])=>Number(id))};};
function classroomView(s,u){
  return s.classes.filter(c=>u.role==='teacher'?c.teacher===u.id:c.members.includes(u.id)).map(c=>{
    const {invite,members,...rest}=c;
    if(u.role!=='teacher')return rest;
    return {...rest,invite,students:members.map(id=>{const p=progressFor(s,id);
      return {id,name:s.users[id]?.name||'Estudiante',xp:p.xp,solved:Object.values(p.levels).filter(l=>l.solvedAt).length,
        tasks:Object.fromEntries(c.tasks.map(t=>[t.id,Boolean(p.levels[t.level]?.solvedAt)]))};})};});
}
function loginAttempts(req){
  const address=req.socket.remoteAddress,now=Date.now(),prior=loginLimits.get(address);
  if(!prior||now-prior.start>60000){loginLimits.set(address,{start:now,count:1});return;}
  if(++prior.count>25)throw requestError('Demasiados intentos. Espera y vuelve a probar.',429);
}
const mime={'.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8','.js':'text/javascript; charset=utf-8','.map':'application/json','.woff2':'font/woff2','.ttf':'font/ttf'};
const vendor={
  '/vendor/react.js':'react/umd/react.production.min.js',
  '/vendor/react-dom.js':'react-dom/umd/react-dom.production.min.js'
};
const asset=pathname=>{
  if(vendor[pathname])return path.join(root,'node_modules',vendor[pathname]);
  if(/^\/vendor\/monaco\/[a-zA-Z0-9_./-]+$/.test(pathname)&&!pathname.includes('..'))return path.join(root,'node_modules','monaco-editor','min','vs',pathname.slice(15));
  if(['/','/ui.js','/style.css'].includes(pathname))return path.join(root,'public',pathname==='/'?'index.html':pathname.slice(1));
};
const methods=['POST','DELETE'];
const server=createServer(async(req,res)=>{
  try{
    const url=new URL(req.url,'http://codequest.invalid'), p=url.pathname, m=req.method;
    if(!p.startsWith('/api/')){
      const found=asset(p);if(m!=='GET'||!found||!existsSync(found))return send(res,404,{error:'Archivo no encontrado.'});
      res.writeHead(200,{'Content-Type':mime[path.extname(found)]||'application/octet-stream','X-Content-Type-Options':'nosniff'});
      return res.end(await readFile(found));
    }
    if(methods.includes(m)&&req.headers.origin&&new URL(req.headers.origin).host!==req.headers.host)throw requestError('Origen no permitido.',403);
    if(p==='/api/config'&&m==='GET')return send(res,200,{tracks,route:learningRoute,levelCount,countries:countryCodes,demo:process.env.CQ_DEMO!=='0',monaco:existsSync(path.join(root,'node_modules','monaco-editor'))});
    if(p==='/api/levels'&&m==='GET'){
      const start=Math.max(1,Math.min(levelCount,Number(url.searchParams.get('from'))||1));
      if(!Number.isInteger(start))throw requestError('Índice de nivel no válido.');
      return send(res,200,{levels:Array.from({length:Math.min(levelCount-start+1,20)},(_,i)=>publicLevel(start+i))});
    }
    const levelMatch=/^\/api\/levels\/(\d+)$/.exec(p);
    if(levelMatch&&m==='GET'){const l=publicLevel(Number(levelMatch[1]));return send(res,l?200:404,l||{error:'Nivel desconocido.'});}
    const s=await snapshot();
    if(p==='/api/login'&&m==='POST'){
      loginAttempts(req); const {handle,password}=await body(req);
      const user=Object.values(s.users).find(u=>u.handle===String(handle).toLowerCase());
      if(typeof password!=='string'||password.length>100||!user||!verify(password,user.pass))throw requestError('Usuario o clave incorrectos.',401);
      await setSession(res,user);return send(res,200,publicData(s,user));
    }
    if(p==='/api/register'&&m==='POST'){
      loginAttempts(req);const {handle,password,name,country}=await body(req);
      if(typeof handle!=='string'||!/^[a-z][a-z0-9_-]{2,25}$/.test(handle)||typeof name!=='string'||name.trim().length<2||name.trim().length>45||typeof password!=='string'||password.length<8||password.length>100||!countryCodes.includes(country))throw requestError('Datos de registro inválidos.');
      const user={id:randomUUID(),handle,name:name.trim(),country,role:'learner',pass:hash(password)};
      await mutate(d=>{if(Object.values(d.users).some(u=>u.handle===handle))throw requestError('Ese usuario ya existe.',409);d.users[user.id]=user;});
      await setSession(res,user);return send(res,201,publicData(await snapshot(),user));
    }
    if(p==='/api/logout'&&m==='POST'){
      const token=cookie(req);
      if(token){if(redis)await redis.del(keys.session(token));else sessions.delete(token);}
      res.setHeader('Set-Cookie','cq_session=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0'+(process.env.CQ_HTTPS==='1'?'; Secure':''));
      return send(res,200,{ok:true});
    }
    if(p==='/api/events'&&m==='GET'){
      if(streams.size>=150)throw requestError('Demasiadas conexiones.',503);
      res.writeHead(200,{'Content-Type':'text/event-stream','Cache-Control':'no-cache','Connection':'keep-alive'});
      res.write(': connected\n\n');streams.add(res);const heartbeat=setInterval(()=>res.write(': ping\n\n'),15000);
      res.on('close',()=>{clearInterval(heartbeat);streams.delete(res);});return;
    }
    if(p==='/api/ranking'&&m==='GET'){
      const filter=url.searchParams.get('filter'), country=url.searchParams.get('country')||'PA';
      let rows=standings(s,filter,country);
      if(redis)try{
        const rankKey=filter==='weekly'?keys.weekly(dateKey(isoWeekStart(Date.now()))):filter==='country'?keys.country(country):keys.global;
        const ranked=await redis.zRangeWithScores(rankKey,0,49,{REV:true});
        const byHandle=new Map(rows.map(x=>[x.handle,x]));
        if(ranked.length===rows.length&&ranked.every(x=>byHandle.get(x.value)?.xp===x.score)){
          rows=ranked.map(x=>byHandle.get(x.value)).sort((a,b)=>b.xp-a.xp||a.handle.localeCompare(b.handle,'es'));
        }
      }catch(error){console.error('Caché de ranking:',error.message);}
      return send(res,200,{ranking:rows});
    }
    const user=await requireUser(req,s);
    if(p==='/api/me'&&m==='GET')return send(res,200,publicData(s,user));
    if(p==='/api/attempts'&&m==='POST'){
      if(user.role!=='learner')throw requestError('Usa una cuenta de estudiante para resolver retos.',403);
      const {id,code}=await body(req);if(!publicLevel(id)||typeof code!=='string'||code.length>4500)throw requestError('Reto o código inválido.');
      if(activeJobs.has(user.id)||activeJobs.size>=16)throw requestError('Hay una corrección en curso. Espera unos segundos.',429);
      activeJobs.set(user.id,true);
      try {
        const result=await judgeJob(id,code);const now=Date.now();
        const awarded=await mutate(d=>{
          const progress=d.progress[user.id]??=empty(), item=progress.levels[id]??={attempts:0,solvedAt:null,points:0,reviewCount:0,dueAt:now};
          item.attempts++;item.lastPassed=result.passed;item.lastAt=now;
          const points=result.passed&&!item.solvedAt?100:0;
          if(points){item.solvedAt=now;item.points=points;progress.xp+=points;}
          item.reviewCount=result.passed?item.reviewCount+1:0;
          item.dueAt=now+(result.passed?[1,3,7,14,30][Math.min(item.reviewCount-1,4)]*DAY:15*60000);
          if(result.passed&&!progress.days.includes(dateKey(now)))progress.days.push(dateKey(now));
          return points;
        });
        const updated=await snapshot();
        if(awarded)await publish(updated,user,now);
        return send(res,200,{...result,awarded,...publicData(updated,user)});
      }finally{activeJobs.delete(user.id);}
    }
    if(p==='/api/classes'&&m==='GET')return send(res,200,{classes:classroomView(s,user)});
    if(p==='/api/classes'&&m==='POST'){
      if(user.role!=='teacher')throw requestError('Solo un profesor puede crear clases.',403);
      const {name}=await body(req);if(typeof name!=='string'||name.trim().length<3||name.trim().length>60)throw requestError('Nombre de clase inválido.');
      const classroom={id:randomUUID(),name:name.trim(),teacher:user.id,invite:randomUUID().slice(0,8).toUpperCase(),members:[],tasks:[]};
      await mutate(d=>d.classes.push(classroom));return send(res,201,{classes:classroomView(await snapshot(),user)});
    }
    if(p==='/api/classes/join'&&m==='POST'){
      if(user.role!=='learner')throw requestError('Solo estudiantes pueden unirse a una clase.',403);
      const {invite}=await body(req);
      await mutate(d=>{const c=d.classes.find(c=>c.invite===String(invite).trim().toUpperCase());if(!c)throw requestError('Código de invitación no encontrado.',404);if(!c.members.includes(user.id))c.members.push(user.id);});
      return send(res,200,{classes:classroomView(await snapshot(),user)});
    }
    const taskMatch=/^\/api\/classes\/([a-z0-9-]+)\/tasks$/.exec(p);
    if(taskMatch&&m==='POST'){
      const {title,level}=await body(req);if(!publicLevel(level)||typeof title!=='string'||title.trim().length<3||title.length>60)throw requestError('Tarea inválida.');
      await mutate(d=>{const c=d.classes.find(c=>c.id===taskMatch[1]&&c.teacher===user.id);if(!c)throw requestError('Clase no encontrada.',404);c.tasks.push({id:randomUUID(),title:title.trim(),level});});
      return send(res,201,{classes:classroomView(await snapshot(),user)});
    }
    return send(res,404,{error:'Ruta no encontrada.'});
  }catch(error){if(res.headersSent){res.end();return;}if(!error.status)console.error(error);send(res,error.status||500,{error:error.status?error.message:'Error interno.'});}
});
server.listen(Number(process.env.PORT||4171),process.env.HOST||'127.0.0.1',()=>console.log('CodeQuest listo en puerto '+server.address().port));
