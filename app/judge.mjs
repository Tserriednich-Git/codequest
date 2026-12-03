import {compile,execute} from './interpreter.mjs';
import {levelAt} from './curriculum.mjs';
export function judge({id,code}){
  const level=levelAt(id);if(!level)return {passed:false,error:'Nivel desconocido.'};
  try {
    const parsed=compile(code);
    const cases=level.cases.map(([input,expected],index)=>{
      const actual=execute(parsed,input), passed=JSON.stringify(expected)===JSON.stringify(actual);
      return index===1?{passed,input,expected,actual,label:'Ejemplo público'}:{passed,label:'Caso reservado '+(index+1)};
    });
    return {passed:cases.every(t=>t.passed),cases};
  } catch(error) { return {passed:false,error:error.message}; }
}
