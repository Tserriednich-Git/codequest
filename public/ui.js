'use strict';
if(!window.React||!window.ReactDOM){
  document.getElementById('app').textContent='Ejecuta npm ci para instalar la interfaz y vuelve a abrir CodeQuest.';
}else(()=>{
  const {createElement:h,useEffect,useRef,useState}=React;
  const e=h;
  const button=(label,properties={})=>e('button',{type:'button',...properties},label);
  const badge=(label,kind='')=>e('span',{className:'badge '+kind},label);
  async function api(path,data){
    const res=await fetch('/api'+path,data===undefined?undefined:{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});
    const body=await res.json();if(!res.ok)throw Error(body.error||'Solicitud fallida.');return body;
  }
  const countryNames={PA:'Panamá',MX:'México',CO:'Colombia',AR:'Argentina',PE:'Perú',CL:'Chile',ES:'España',US:'Estados Unidos',OT:'Otro'};
  let monacoReady;
  function loadEditor(){
    if(!window.require?.config)return Promise.resolve(null);
    if(!monacoReady){
      window.require.config({paths:{vs:'/vendor/monaco'}});
      monacoReady=new Promise(resolve=>window.require(['vs/editor/editor.main'],()=>resolve(window.monaco),()=>resolve(null)));
    }
    return monacoReady;
  }
  function Editor({level,onValue}){
    const holder=useRef(null), [fallback,setFallback]=useState(true), value=useRef(level.starter), callback=useRef(onValue);
    callback.current=onValue;
    useEffect(()=>{
      let editor,cancelled=false;loadEditor().then(monaco=>{
        if(cancelled||!monaco||!holder.current)return;
        monaco.editor.defineTheme('quest',{base:'vs-dark',inherit:true,rules:[{token:'comment',foreground:'6a728d'},{token:'keyword',foreground:'c6abff'},{token:'number',foreground:'ffcf91'}],colors:{'editor.background':'#101326','editorLineNumber.foreground':'#7883a0','editorCursor.foreground':'#b99cff'}});
        editor=monaco.editor.create(holder.current,{value:value.current,language:'javascript',theme:'quest',automaticLayout:true,minimap:{enabled:false},lineNumbers:'on',fontSize:15,tabSize:2,scrollBeyondLastLine:false,padding:{top:18},ariaLabel:'Editor de solución'});
        editor.onDidChangeModelContent(()=>{value.current=editor.getValue();callback.current(value.current);});setFallback(false);
      });
      return()=>{cancelled=true;editor?.dispose();};
    },[]);
    return e('div',{className:'editor-body'},e('div',{ref:holder,className:'monaco',hidden:fallback}),
      fallback&&e('textarea',{className:'code-input',spellCheck:false,'aria-label':'Editor de solución',defaultValue:level.starter,onChange:event=>{value.current=event.target.value;callback.current(value.current);}}));
  }
  function Login({save,config,close}){
    const [register,setRegister]=useState(false),[error,setError]=useState('');
    async function submit(event){
      event.preventDefault();setError('');
      try{const data=Object.fromEntries(new FormData(event.currentTarget));save(await api(register?'/register':'/login',data));close();}
      catch(problem){setError(problem.message);}
    }
    async function demo(teacher){
      try{save(await api('/login',teacher?{handle:'profesora',password:'enseña-demo'}:{handle:'alumno',password:'aprende-demo'}));close();}
      catch(problem){setError(problem.message);}
    }
    return e('div',{className:'overlay'},e('section',{className:'dialog',role:'dialog','aria-modal':'true','aria-labelledby':'login-title'},
      e('div',{className:'row'},e('h2',{id:'login-title'},register?'Crea tu perfil':'Entra a CodeQuest'),button('Cerrar',{className:'quiet',onClick:close})),
      e('form',{onSubmit:submit},e('label',null,'Usuario',e('input',{name:'handle',autoComplete:'username',required:true})),
        register&&e('label',null,'Nombre público',e('input',{name:'name',maxLength:45,required:true})),
        register&&e('label',null,'País',e('select',{name:'country'},config?.countries.map(c=>e('option',{key:c,value:c},countryNames[c])))),
        e('label',null,'Contraseña',e('input',{name:'password',type:'password',autoComplete:register?'new-password':'current-password',required:true})),
        error&&e('p',{role:'alert',className:'feedback bad'},error),
        e('button',{className:'primary',type:'submit'},register?'Crear perfil':'Iniciar sesión')),
      button(register?'Ya tengo cuenta':'Crear perfil de estudiante',{className:'quiet',onClick:()=>setRegister(!register)}),
      config?.demo&&e('div',{className:'demo-buttons'},button('Demo estudiante',{onClick:()=>demo(false)}),button('Demo profesora',{onClick:()=>demo(true)}))));
  }
  function Ranking({country}){
    const [filter,setFilter]=useState('all'),[rows,setRows]=useState([]),[status,setStatus]=useState('');
    useEffect(()=>{
      let cancelled=false;
      const update=()=>api('/ranking?filter='+filter+'&country='+(country||'PA')).then(data=>{if(!cancelled){setRows(data.ranking);setStatus('');}}).catch(error=>{if(!cancelled)setStatus(error.message);});
      update();const source=new EventSource('/api/events');source.onmessage=update;
      return()=>{cancelled=true;source.close();};
    },[filter,country]);
    return e('section',{className:'card'},e('div',{className:'row'},e('h2',null,'Clasificación'),badge('Actualización en vivo','green')),
      e('div',{className:'pills'},[['all','Global'],['weekly','Esta semana'],['country','Mi país']].map(([id,label])=>button(label,{key:id,className:id===filter?'active':'quiet',onClick:()=>setFilter(id)}))),
      status&&e('p',{role:'alert'},status),e('div',{className:'table-wrap'},e('table',null,
        e('thead',null,e('tr',null,['Puesto','Perfil','País','Retos','XP'].map(x=>e('th',{key:x},x)))),
        e('tbody',null,rows.map((x,i)=>e('tr',{key:x.handle},e('td',null,i+1),e('td',null,'@'+x.handle),e('td',null,countryNames[x.country]||x.country),e('td',null,x.solved),e('td',{className:'purple'},x.xp)))))));
  }
  function Classes({profile,onLogin,openLevel}){
    const [classes,setClasses]=useState([]),[error,setError]=useState('');
    useEffect(()=>{if(profile)api('/classes').then(data=>setClasses(data.classes)).catch(x=>setError(x.message));else setClasses([]);},[profile?.user.id]);
    async function submit(event,path,transform=x=>x){
      event.preventDefault();const form=event.currentTarget;
      try{setClasses((await api(path,transform(Object.fromEntries(new FormData(form))))).classes);form.reset();setError('');}
      catch(problem){setError(problem.message);}
    }
    if(!profile)return e('section',{className:'card'},e('h2',null,'Aula'),e('p',null,'Inicia sesión para ver clases y tareas.'),button('Iniciar sesión',{className:'primary',onClick:onLogin}));
    const teacher=profile.user.role==='teacher';
    return e('section',{className:'card'},e('h2',null,teacher?'Panel docente':'Mis clases'),error&&e('p',{role:'alert'},error),
      e('form',{className:'inline',onSubmit:event=>submit(event,teacher?'/classes':'/classes/join')},
        e('input',{name:teacher?'name':'invite','aria-label':teacher?'Nombre de la clase':'Código de invitación',placeholder:teacher?'Nombre de la clase':'Código de invitación',required:true}),
        e('button',{type:'submit',className:'primary'},teacher?'Crear clase':'Unirme')),
      classes.map(c=>e('article',{className:'classroom',key:c.id},e('div',{className:'row'},e('h3',null,c.name),teacher&&badge('Invitación '+c.invite)),
        c.tasks.length?e('ul',{className:'tasks'},c.tasks.map(t=>e('li',{key:t.id},e('span',null,t.title),button('Abrir reto '+t.level,{className:'quiet',onClick:()=>openLevel(t.level)})))):e('p',{className:'muted'},'Aún no hay tareas.'),
        teacher&&e(React.Fragment,null,e('form',{className:'inline',onSubmit:event=>submit(event,'/classes/'+c.id+'/tasks',d=>({...d,level:Number(d.level)}))},
          e('input',{name:'title','aria-label':'Título de la tarea',placeholder:'Título de tarea',required:true}),
          e('input',{name:'level','aria-label':'Número de reto',placeholder:'Reto',type:'number',min:1,max:3000,required:true}),
          e('button',{type:'submit'},'Asignar')),
        e('div',{className:'table-wrap'},e('table',null,e('thead',null,e('tr',null,['Estudiante','Retos','Tareas','XP'].map(col=>e('th',{key:col},col)))),
          e('tbody',null,c.students.map(s=>e('tr',{key:s.id},e('td',null,s.name),e('td',null,s.solved),e('td',null,Object.values(s.tasks).filter(Boolean).length+' / '+c.tasks.length),e('td',null,s.xp))))))))));
  }
  function App(){
    const [config,setConfig]=useState(null),[profile,setProfile]=useState(null),[showLogin,setShowLogin]=useState(false),
      [page,setPage]=useState('practice'),[level,setLevel]=useState(null),[id,setId]=useState(1),
      [result,setResult]=useState(null),[pending,setPending]=useState(false),[solution,setSolution]=useState(''),
      [error,setError]=useState(''),[tab,setTab]=useState('overview'),[showHint,setShowHint]=useState(false),[filter,setFilter]=useState(0);
    useEffect(()=>{api('/config').then(setConfig).catch(x=>setError(x.message));api('/me').then(setProfile).catch(()=>{});},[]);
    useEffect(()=>{
      let done=false;setLevel(null);setResult(null);setError('');setShowHint(false);
      api('/levels/'+id).then(data=>{if(!done){setLevel(data);setSolution(data.starter);}}).catch(x=>{if(!done)setError(x.message);});
      return()=>{done=true;};
    },[id]);
    const openLevel=n=>{setPage('practice');setId(n);setTab('overview');};
    async function run(){
      if(!profile){setShowLogin(true);return;}
      setPending(true);setError('');setResult(null);setTab('tests');
      try{const data=await api('/attempts',{id,code:solution});setResult(data);setProfile(data);}
      catch(problem){setError(problem.message);}
      finally{setPending(false);}
    }
    async function signOut(){try{await api('/logout',{});setProfile(null);}catch(problem){setError(problem.message);}}
    const solved=Object.values(profile?.progress.levels||{}).filter(x=>x.solvedAt).length;
    const routeSolved=config?.route.filter(x=>profile?.progress.levels[x]?.solvedAt).length||0;
    const currentLevelIndex=config?.route.indexOf(id)??-1;
    const route=config?.route.slice(filter*20,filter*20+20)||[];
    return e(React.Fragment,null,
      e('header',{className:'top'},e('a',{className:'logo',href:'/',title:'Inicio de CodeQuest'},e('span',{className:'logo-icon'},'⌘'),e('span',null,'CodeQuest')),
        e('nav',{'aria-label':'Secciones'},[['practice','Práctica'],['ranking','Ranking'],['review','Repaso'],['classes','Aulas']].map(([k,v])=>button(v,{key:k,className:page===k?'nav-active':'quiet',onClick:()=>setPage(k)}))),
        e('div',{className:'account'},profile?e(React.Fragment,null,badge(profile.progress.xp+' XP','purple'),button('Salir',{className:'quiet',onClick:signOut,'aria-label':'Cerrar sesión de '+profile.user.name})):button('Iniciar sesión',{className:'primary',onClick:()=>setShowLogin(true)}))),
      e('main',{className:'wrap'},
        e('section',{className:'hero'},e('div',null,e('p',{className:'kicker'},'TU LABORATORIO DE CÓDIGO'),e('h1',null,'Aprende resolviendo.'),e('p',{className:'hero-text'},'Practica JavaScript con retos cortos, pruebas automáticas y una ruta que empieza desde cero.')),
          e('div',{className:'hero-art','aria-hidden':'true'},e('span',null,'{'),e('span',{className:'art-key'},'solve'),e('span',null,'}'))),
        page==='ranking'&&e(Ranking,{country:profile?.user.country}),
        page==='classes'&&e(Classes,{profile,onLogin:()=>setShowLogin(true),openLevel}),
        page==='review'&&e('section',{className:'card'},e('div',{className:'row'},e('h2',null,'Repaso espaciado'),badge((profile?.due.length||0)+' pendientes')),
          e('p',{className:'muted'},profile?'Los retos pendientes vuelven según tus resultados.':'Inicia sesión para guardar y repasar tus intentos.'),
          profile?.due.length?e('ul',{className:'tasks'},profile.due.map(id=>e('li',{key:id},e('span',null,'Reto '+id),button('Repasar',{onClick:()=>openLevel(id)})))):null,
          e('div',{className:'stats'},e('div',null,e('strong',null,solved),e('span',null,'Retos aprobados')),
            e('div',null,e('strong',null,profile?.streak||0),e('span',null,'Días de racha')),
            e('div',null,e('strong',null,solved>=100?'Maestría':solved>=20?'Fundamentos':solved>=1?'Primer reto':'Por comenzar'),e('span',null,'Último logro')))),
        page==='practice'&&e('div',{className:'workspace'},
          e('aside',{className:'card sidebar'},e('h2',null,'Ruta de aprendizaje'),
            e('div',{className:'progress-meta'},e('span',null,routeSolved+' de 100 completados'),e('progress',{value:routeSolved,max:100,'aria-label':'Progreso de la ruta'})),
            e('div',{className:'tracks'},config?.tracks.map((track,i)=>button(e(React.Fragment,null,e('span',{className:'track-number'},track.mark),e('span',null,track.name)),{key:track.mark,className:i===filter?'active track':'track quiet',onClick:()=>setFilter(i)}))),
            e('p',{className:'muted'},config?.tracks[filter]?.subtitle),e('div',{className:'levels'},route.map((n,i)=>button(String(filter*20+i+1),{key:n,className:n===id?'active':profile?.progress.levels[n]?.solvedAt?'complete':'quiet','aria-label':'Nivel de ruta '+(filter*20+i+1),onClick:()=>openLevel(n)}))),
            e('form',{className:'open-level',onSubmit:event=>{event.preventDefault();openLevel(Number(new FormData(event.currentTarget).get('level')));}},
              e('label',null,'Explorar los '+(config?.levelCount||3000)+' retos',e('input',{type:'number',min:1,max:3000,name:'level',placeholder:'ID del reto',required:true})),e('button',{type:'submit'},'Abrir'))),
          e('section',{className:'card challenge'},level&&e(React.Fragment,null,e('p',{className:'kicker'},config?.tracks[level.track]?.name),
              e('h2',null,level.title),e('p',null,level.prompt),badge(currentLevelIndex>=0?'Nivel '+(currentLevelIndex+1)+' de 100':'Reto '+id),
              e('div',{className:'example'},e('h3',null,'Ejemplo'),e('code',null,'Entrada: '+JSON.stringify(level.example[0])+' → '+JSON.stringify(level.example[1]))),
              button(showHint?'Ocultar nota':'Ver nota de aprendizaje',{className:'quiet hint',onClick:()=>setShowHint(!showHint)}),showHint&&e('p',{className:'lesson'},level.hint),
              e('details',null,e('summary',null,'Sintaxis disponible'),e('p',null,'Usa function solve(...), funciones auxiliares, return, let, if/else, for, while, arreglos y operadores habituales. Funciones de práctica: len, sum, abs, floor, min, max, append, sort, reverse y has. Termina instrucciones con punto y coma.')))),
          e('section',{className:'card coding'},e('div',{className:'row editor-head'},e('h2',null,'Solución'),badge('JavaScript educativo')),
            level&&e(Editor,{key:level.id,level,onValue:setSolution}),
            e('div',{className:'run-bar'},button(pending?'Evaluando…':'Ejecutar pruebas',{className:'primary',onClick:run,disabled:pending||!level}),
              result?.passed&&currentLevelIndex>=0&&currentLevelIndex+1<config.route.length&&button('Siguiente reto',{onClick:()=>openLevel(config.route[currentLevelIndex+1])})),
            error&&e('p',{role:'alert',className:'feedback bad'},error),
            e('div',{className:'results','aria-live':'polite'},tab==='tests'&&result?e(React.Fragment,null,
              e('p',{className:'feedback '+(result.passed?'good':'bad')},result.passed?(result.awarded?'Reto aprobado. +'+result.awarded+' XP.':'Reto aprobado.'):result.error||'Hay pruebas pendientes de pasar.'),
              result.cases?.map(c=>e('p',{key:c.label,className:'result-row'},e('span',null,(c.passed?'✓ ':'✕ ')+c.label),!c.passed&&c.input&&e('code',null,'Esperado: '+JSON.stringify(c.expected)+' · Resultado: '+JSON.stringify(c.actual))))):e('p',{className:'muted'},'Los resultados de las pruebas aparecerán aquí.'))))),
      showLogin&&e(Login,{save:setProfile,config,close:()=>setShowLogin(false)}));
  }
  ReactDOM.createRoot(document.getElementById('app')).render(e(App));
})();
