import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {mkdtemp,rm,rmdir} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {judge} from '../app/judge.mjs';
import {levelAt,levelCount,learningRoute} from '../app/curriculum.mjs';
import {createJobGroup,jobGroup,jobLifetime,redisKeys} from '../service/queue.mjs';
const root=fileURLToPath(new URL('..',import.meta.url));
const testQueue=process.env.CQ_TEST_QUEUE_REDIS_URL||process.env.CQ_TEST_REDIS_URL;
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
function stopped(child){
  return new Promise(resolve=>{
    if(!child||child.exitCode!==null||child.signalCode!==null)return resolve();
    child.once('exit',resolve);child.kill();
  });
}
test('los 3.000 retos tienen una solución comprobada y 100 niveles distintos en la ruta',()=>{
  assert.equal(levelCount,3000);
  assert.equal(new Set(learningRoute).size,100);
  for(let id=1;id<=levelCount;id++){
    const level=levelAt(id);assert.equal(judge({id,code:level.solution}).passed,true,'nivel '+id);
  }
});
test('validación, casos privados y límites del intérprete',()=>{
  assert.equal(judge({id:1,code:'function solve(cajas) { return 0; }'}).passed,false);
  const good=judge({id:1,code:levelAt(1).solution});
  assert.equal(good.cases[0].expected,undefined);
  assert.match(judge({id:1,code:'function solve(cajas) { while(true) {} return 0; }'}).error,/Límite de pasos/);
  assert.match(judge({id:1,code:'function solve(cajas) { return require("fs"); }'}).error,/Función no disponible/);
  assert.match(judge({id:1,code:'function solve(cajas) { return solve(cajas); }'}).error,/llamadas de función/);
  assert.equal(judge({id:1,code:'function solve(cajas) { let a=[]; for(let i=0; i<20; i++){ a=append(a,a); } return a; }'}).passed,false);
});
test('el ejecutor Redis recupera un trabajo reclamado y confirma el resultado',{timeout:12000,skip:!testQueue},async t=>{
  const {createClient}=await import('redis');
  const redis=createClient({url:testQueue});
  redis.on('error',()=>{});await redis.connect();
  const prefix='cq:test:'+randomUUID(), keys=redisKeys(prefix), key=randomUUID();
  let worker;
  t.after(async()=>{
    await stopped(worker);
    try{await redis.del([keys.stream,keys.result(key)]);}finally{await redis.close();}
  });
  await createJobGroup(redis,keys.stream);
  const id=await redis.xAdd(keys.stream,'*',{payload:JSON.stringify({key,id:1,code:levelAt(1).solution,expires:Date.now()+jobLifetime})});
  await redis.xReadGroup(jobGroup,'consumer-abandoned',{key:keys.stream,id:'>'},{COUNT:1});
  assert.equal((await redis.xPending(keys.stream,jobGroup)).pending,1);
  worker=spawn(process.execPath,['service/runner.mjs'],{cwd:root,env:{...process.env,REDIS_URL:testQueue,CQ_REDIS_PREFIX:prefix},stdio:'inherit'});
  let answer;
  for(let n=0;n<140&&!answer;n++){
    await pause(50);
    answer=await redis.get(keys.result(key));
  }
  assert.ok(answer,'el trabajo abandonado volvió a procesarse');
  assert.equal(JSON.parse(answer).passed,true);
  assert.equal((await redis.xPending(keys.stream,jobGroup)).pending,0);
  assert.equal((await redis.xRange(keys.stream,id,id)).length,0);
});
test('flujo HTTP: ruta de 100 retos, ranking en vivo, repaso y tareas docentes',{timeout:120000},async t=>{
  const temp=await mkdtemp(path.join(os.tmpdir(),'codequest-test-')), file=path.join(temp,'store.json');
  const prefix='cq:test:'+randomUUID(), keys=redisKeys(prefix);
  const env={...process.env,PORT:'0',HOST:'127.0.0.1',CQ_DATA:file,CQ_DEMO:'1',CQ_HTTPS:'0',CQ_REDIS_PREFIX:prefix,
    DATABASE_URL:process.env.CQ_TEST_PG_URL||'',REDIS_URL:process.env.CQ_TEST_REDIS_URL||'',CQ_QUEUE_REDIS_URL:testQueue||''};
  let worker;
  if(testQueue)worker=spawn(process.execPath,['service/runner.mjs'],{cwd:root,env:{...env,REDIS_URL:testQueue},stdio:'inherit'});
  const child=spawn(process.execPath,['service/server.mjs'],{cwd:root,env});
  let cookie='';
  let reader;
  t.after(async()=>{
    await reader?.cancel().catch(()=>{});
    await Promise.all([stopped(child),stopped(worker)]);
    if(env.REDIS_URL||testQueue){
      const {createClient}=await import('redis');
      for(const url of new Set([env.REDIS_URL,testQueue].filter(Boolean))){
        const client=createClient({url});client.on('error',()=>{});await client.connect();
        try{
          for await(const batch of client.scanIterator({MATCH:prefix+':*'}))if(batch.length)await client.del(batch);
        }finally{await client.close();}
      }
    }
    await rm(file,{force:true});await rmdir(temp);
  });
  const output=await new Promise((resolve,reject)=>{
    let received='';
    const timeout=setTimeout(()=>reject(Error('El servidor no inició: '+received)),10000);
    child.stderr.on('data',chunk=>{received+=String(chunk);});
    child.stdout.on('data',data=>{const m=String(data).match(/puerto (\d+)/);if(m){clearTimeout(timeout);resolve(m[1]);}});
    child.on('error',reject);
    child.once('exit',code=>{clearTimeout(timeout);reject(Error('Servidor terminó '+code+': '+received));});
  });
  const host='http://127.0.0.1:'+output;
  const call=async(endpoint,data,auth=cookie)=>{
    const response=await fetch(host+endpoint,{headers:{'Content-Type':'application/json',...(auth?{Cookie:auth}:{})},
      ...(data===undefined?{}:{method:'POST',body:JSON.stringify(data)})});
    return {status:response.status,body:await response.json(),cookie:response.headers.get('set-cookie')?.split(';')[0]};
  };
  assert.match(await (await fetch(host+'/')).text(),/CodeQuest/);
  for(const asset of ['/ui.js','/vendor/react.js','/vendor/react-dom.js','/vendor/monaco/loader.js','/vendor/monaco/editor/editor.main.js']){
    const response=await fetch(host+asset);assert.equal(response.status,200,asset);await response.arrayBuffer();
  }
  const config=(await call('/api/config')).body;assert.equal(config.levelCount,3000);
  const level=(await call('/api/levels/1')).body;assert.equal(level.solution,undefined);assert.equal(level.cases,undefined);
  assert.equal((await call('/api/register',null)).status,400);
  assert.equal((await call('/api/register',{name:'Sin identificador',password:'prueba-tolerante',country:'MX'})).status,400);
  const handle='eleva_'+Date.now().toString(36);
  const registered=await call('/api/register',{name:'Estudiante de pruebas',handle,password:'prueba-tolerante',country:'MX'});
  assert.equal(registered.status,201);cookie=registered.cookie;
  assert.equal((await call('/api/classes',{name:'clase sin permiso'})).status,403);
  assert.equal((await call('/api/classes/join',{invite:'QUEST1'})).status,200);
  const failed=(await call('/api/attempts',{id:1,code:'function solve(cajas) { return -1; }'})).body;
  assert.equal(failed.passed,false);assert.equal(failed.awarded,0);assert.ok(failed.progress.levels[1].dueAt>Date.now());
  const live=await fetch(host+'/api/events');assert.equal(live.headers.get('content-type'),'text/event-stream');reader=live.body.getReader();
  await reader.read();
  const first=(await call('/api/attempts',{id:1,code:levelAt(1).solution})).body;
  assert.equal(first.awarded,100);
  const change=await Promise.race([reader.read(),new Promise((_,reject)=>setTimeout(()=>reject(Error('Sin evento SSE')),1500))]);
  assert.match(new TextDecoder().decode(change.value),/"changed":true/);
  await reader.cancel();reader=null;
  const duplicate=(await call('/api/attempts',{id:1,code:levelAt(1).solution})).body;assert.equal(duplicate.awarded,0);
  for(const id of learningRoute.slice(1)){
    const result=await call('/api/attempts',{id,code:levelAt(id).solution});
    assert.equal(result.status,200,'HTTP nivel '+id);assert.equal(result.body.passed,true,'nivel '+id);
  }
  const own=(await call('/api/me')).body;assert.equal(own.progress.xp,10000);assert.equal(own.streak,1);
  for(const mode of ['all','weekly','country']){
    const rank=(await call('/api/ranking?filter='+mode+'&country=MX')).body.ranking;
    assert.ok(rank.some(x=>x.handle===handle&&x.name===undefined&&x.id===undefined&&x.xp===10000),'ranking '+mode);
  }
  if(env.REDIS_URL){
    const {createClient}=await import('redis');
    const cache=createClient({url:env.REDIS_URL});cache.on('error',()=>{});await cache.connect();
    try{
      assert.equal(await cache.zScore(keys.global,handle),10000);
      assert.equal(await cache.zScore(keys.country('MX'),handle),10000);
      const week=new Date();week.setUTCHours(0,0,0,0);week.setUTCDate(week.getUTCDate()-(week.getUTCDay()+6)%7);
      assert.equal(await cache.zScore(keys.weekly(week.toISOString().slice(0,10)),handle),10000);
      assert.ok(await cache.ttl(keys.session(cookie.split('=')[1]))>0);
    }finally{await cache.close();}
  }
  const teacher=await call('/api/login',{handle:'profesora',password:'enseña-demo'},'');
  assert.equal(teacher.status,200);
  const title='Aula '+handle;
  const made=(await call('/api/classes',{name:title},teacher.cookie)).body.classes.find(c=>c.name===title);
  assert.ok(made.invite);
  assert.equal((await call('/api/classes/join',{invite:made.invite})).status,200);
  const assigned=(await call('/api/classes/'+made.id+'/tasks',{title:'Proyecto de clase',level:learningRoute[0]},teacher.cookie)).body.classes.find(c=>c.id===made.id);
  assert.equal(assigned.students[0].tasks[assigned.tasks[0].id],true);
  const learnerClass=(await call('/api/classes')).body.classes.find(c=>c.id===made.id);
  assert.equal(learnerClass.invite,undefined);assert.equal(learnerClass.students,undefined);
  assert.equal((await call('/api/logout',{})).status,200);
  assert.equal((await call('/api/me')).status,401);
});
