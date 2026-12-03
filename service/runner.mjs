import {judge} from '../app/judge.mjs';
import {randomUUID} from 'node:crypto';
import {createJobGroup,jobGroup,reclaimAfter,redisKeys,validJob} from './queue.mjs';
if(process.env.REDIS_URL){
  const {createClient}=await import('redis');
  const redis=createClient({url:process.env.REDIS_URL});
  redis.on('error',error=>console.error('Redis:',error.message)); await redis.connect();
  const keys=redisKeys(), consumer=randomUUID();
  await createJobGroup(redis,keys.stream);
  console.log('Ejecutor de CodeQuest listo.');
  let cursor='0-0';
  async function processMessage({id,message}){
    let job;
    try{job=JSON.parse(message.payload);}catch{}
    const completed=redis.multi();
    if(validJob(job))completed.set(keys.result(job.key),JSON.stringify(judge(job)),{EX:45});
    await completed.xAck(keys.stream,jobGroup,id).xDel(keys.stream,id).exec();
  }
  for(;;){
    try {
      const claimed=await redis.xAutoClaim(keys.stream,jobGroup,consumer,reclaimAfter,cursor,{COUNT:8});
      cursor=claimed.nextId;
      for(const message of claimed.messages)if(message)await processMessage(message);
      const streams=await redis.xReadGroup(jobGroup,consumer,{key:keys.stream,id:'>'},{BLOCK:1000,COUNT:4});
      for(const stream of streams||[])for(const message of stream.messages)await processMessage(message);
    }catch(error){
      if(error.message.includes('NOGROUP')){cursor='0-0';await createJobGroup(redis,keys.stream);}
      else console.error('Ejecutor:',error.message);
      await new Promise(resolve=>setTimeout(resolve,1000));
    }
  }
}else{
  process.on('message',job=>{
    process.send(judge(job),()=>process.disconnect());
  });
}
