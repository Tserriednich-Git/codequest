// A deliberately small JavaScript teaching language. No eval, modules, or host objects.
const keywords = new Set(['function','let','const','return','if','else','for','while','true','false']);
function lex(source) {
  if (typeof source !== 'string' || source.length > 4500) throw Error('El programa admite hasta 4500 caracteres.');
  const input = source.replace(/\/\/[^\n]*/g, '');
  const matches = /\s+|\d+(?:\.\d+)?|[A-Za-z_$][\w$]*|"[^"\n]*"|'[^'\n]*'|===|!==|==|!=|<=|>=|&&|\|\||\+\+|--|[+*\/%=<>!\-;,(){}\[\]]/gy;
  const tokens = [];
  while (matches.lastIndex < input.length) {
    const index = matches.lastIndex, match = matches.exec(input);
    if (!match) throw Error('Símbolo no admitido cerca de: ' + input.slice(index,index+12));
    if (!/^\s+$/.test(match[0])) tokens.push(match[0]);
  }
  return [...tokens, '<fin>'];
}
const precedence = new Map([['||',1],['&&',2],['===',3],['!==',3],['==',3],['!=',3],['<',4],['<=',4],['>',4],['>=',4],['+',5],['-',5],['*',6],['/',6],['%',6]]);
export function compile(source) {
  const tokens=lex(source); let at=0;
  const peek=()=>tokens[at];
  const take=()=>tokens[at++];
  const accept=t=>peek()===t&&(take(),true);
  const require=t=>{if(!accept(t))throw Error('Se esperaba «'+t+'» y apareció «'+peek()+'».');};
  const name=()=>{const t=peek(); if(!/^[\w$]+$/.test(t)||!/^[A-Za-z_$]/.test(t)||keywords.has(t))throw Error('Nombre de variable no válido: '+t);return take();};
  function list(end,read) {
    const out=[];
    if(!accept(end)){do out.push(read());while(accept(','));require(end);}
    return out;
  }
  function expression(min=0) {
    let node; const token=take();
    if (token==='(') {node=expression();require(')');}
    else if(token==='[') node=['array',list(']',expression)];
    else if(token==='!'||token==='-') node=['unary',token,expression(7)];
    else if(/^\d/.test(token))node=['value',Number(token)];
    else if(/^['"]/.test(token))node=['value',token.slice(1,-1)];
    else if(token==='true'||token==='false')node=['value',token==='true'];
    else if(/^[A-Za-z_$][\w$]*$/.test(token)&&!keywords.has(token))node=accept('(')?['call',token,list(')',expression)]:['get',token];
    else throw Error('Expresión no válida cerca de «'+token+'».');
    while(accept('[')){node=['index',node,expression()];require(']');}
    while((precedence.get(peek())||0)>min){const op=take();node=['binary',op,node,expression(precedence.get(op))];}
    return node;
  }
  function assignment() {
    if(accept('let')||accept('const')) {const id=name();require('=');return ['new',id,expression()];}
    const id=name();
    if(accept('++'))return ['set',id,['binary','+',['get',id],['value',1]]];
    if(accept('--'))return ['set',id,['binary','-',['get',id],['value',1]]];
    require('=');return ['set',id,expression()];
  }
  function block(){require('{');const result=[];while(!accept('}')){if(peek()==='<fin>')throw Error('Falta cerrar un bloque con }');result.push(statement());}return result;}
  function statement(){
    if(accept('return')){const value=expression();require(';');return ['return',value];}
    if(accept('if')){require('(');const cond=expression();require(')');return ['if',cond,block(),accept('else')?block():[]];}
    if(accept('for')){require('(');const start=assignment();require(';');const cond=expression();require(';');const step=assignment();require(')');return ['for',start,cond,step,block()];}
    if(accept('while')){require('(');const cond=expression();require(')');return ['while',cond,block()];}
    const result=assignment();require(';');return result;
  }
  const functions=new Map();
  while(peek()!=='<fin>'){
    require('function');const id=name();require('(');const args=list(')',name);
    if(new Set(args).size!==args.length)throw Error('Los parámetros deben tener nombres distintos.');
    if(functions.has(id)||helpers.has(id))throw Error('Nombre de función ocupado: '+id);
    functions.set(id,{args,body:block()});
  }
  if(!functions.has('solve'))throw Error('Declara una función solve para devolver la solución.');
  return functions;
}
const operators={
  '+':(a,b)=>a+b,'-':(a,b)=>a-b,'*':(a,b)=>a*b,'/':(a,b)=>a/b,'%':(a,b)=>a%b,
  '<':(a,b)=>a<b,'<=':(a,b)=>a<=b,'>':(a,b)=>a>b,'>=':(a,b)=>a>=b,
  '==':(a,b)=>a===b,'!=':(a,b)=>a!==b,'===':(a,b)=>a===b,'!==':(a,b)=>a!==b
};
const sequence=x=>{if(!Array.isArray(x)&&typeof x!=='string')throw Error('Se esperaba un arreglo o texto.');return x;};
const number=x=>{if(typeof x!=='number'||!Number.isFinite(x))throw Error('Se esperaba un número finito.');return x;};
const helpers=new Map(Object.entries({
  len:x=>sequence(x).length,
  sum:x=>[...sequence(x)].reduce((a,b)=>a+number(b),0),
  abs:x=>Math.abs(number(x)),
  floor:x=>Math.floor(number(x)),
  min:(a,b)=>Math.min(number(a),number(b)),
  max:(a,b)=>Math.max(number(a),number(b)),
  append:(a,b)=>[...sequence(a),b],
  sort:x=>[...sequence(x)].sort((a,b)=>number(a)-number(b)),
  reverse:x=>[...sequence(x)].reverse(),
  has:(a,b)=>sequence(a).includes(b)
}));
export function execute(program, inputs) {
  let budget=25000;
  const tick=()=>{if(--budget<0)throw Error('Límite de pasos agotado. Revisa la condición del ciclo.');};
  let env, depth=0;
  function checked(value) {
    const pending=[value]; let size=0;
    while(pending.length){
      const current=pending.pop();
      if(++size>512)throw Error('El resultado tiene demasiados elementos.');
      if(typeof current==='number'&&!Number.isFinite(current))throw Error('El resultado numérico no es finito.');
      if((typeof current==='string'||Array.isArray(current))&&current.length>256)throw Error('Texto o arreglo demasiado grande.');
      if(Array.isArray(current))pending.push(...current);
    }
    return value;
  }
  function value(node) {
    tick(); const [kind,a,b,c]=node;
    switch(kind){
      case 'value':return a;
      case 'array':return checked(a.map(value));
      case 'get':if(!env.has(a))throw Error('Variable desconocida: '+a);return env.get(a);
      case 'index':{const index=number(value(b));if(!Number.isInteger(index)||index<0)throw Error('Índice no válido.');return sequence(value(a))[index];}
      case 'unary':return a==='!'?!value(b):checked(-number(value(b)));
      case 'binary':
        if(a==='&&')return value(b)&&value(c);
        if(a==='||')return value(b)||value(c);
        return checked(operators[a](value(b),value(c)));
      case 'call':{
        const args=b.map(value), fn=helpers.get(a);
        if(fn)return checked(fn(...args));
        if(!program.has(a))throw Error('Función no disponible: '+a);
        return run(a,args);
      }
    }
  }
  function block(nodes) {for(const node of nodes){const result=statement(node);if(result)return result;}}
  function statement([kind,a,b,c,d]) {
    tick();
    switch(kind){
      case 'return':return {answer:value(a)};
      case 'new':env.set(a,value(b));return;
      case 'set':if(!env.has(a))throw Error('Declara la variable antes de asignarla: '+a);env.set(a,value(b));return;
      case 'if':return block(value(a)?b:c);
      case 'while':while(value(a)){const result=block(b);if(result)return result;}return;
      case 'for':
        statement(a);
        while(value(b)){const result=block(d);if(result)return result;statement(c);}
    }
  }
  function run(name,args){
    const definition=program.get(name);
    if(definition.args.length!==args.length)throw Error(name+' espera '+definition.args.length+' parámetros.');
    if(depth>=64)throw Error('Demasiadas llamadas de función anidadas.');
    const prior=env;depth++;
    env=new Map(definition.args.map((arg,index)=>[arg,args[index]]));
    try{
      const result=block(definition.body);
      if(!result||result.answer===undefined)throw Error('La función debe devolver un resultado definido.');
      return result.answer;
    }finally{env=prior;depth--;}
  }
  return run('solve',structuredClone(inputs));
}
