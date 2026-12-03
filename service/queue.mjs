// The web process and the correction process share these contracts, not credentials.
export const jobGroup='judge';
export const jobLifetime=15000;
export const reclaimAfter=3000;

export function redisKeys(prefix=process.env.CQ_REDIS_PREFIX||'cq:v2'){
  if(!/^[a-zA-Z0-9:_-]{1,70}$/.test(prefix))throw Error('Prefijo Redis inválido.');
  return {
    stream:prefix+':jobs',
    result:key=>prefix+':result:'+key,
    session:token=>prefix+':session:'+token,
    global:prefix+':ranking:all',
    country:country=>prefix+':ranking:country:'+country,
    weekly:date=>prefix+':ranking:week:'+date
  };
}

export async function createJobGroup(redis,key){
  try{await redis.xGroupCreate(key,jobGroup,'0',{MKSTREAM:true});}
  catch(error){if(!error.message.startsWith('BUSYGROUP'))throw error;}
}

export function validJob(job){
  return job&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(job.key)
    &&Number.isSafeInteger(job.id)&&job.id>0&&typeof job.code==='string'&&job.code.length<=4500
    &&Number.isSafeInteger(job.expires)&&job.expires>Date.now();
}
