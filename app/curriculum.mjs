export const tracks = [
  {name:'Variables y funciones', mark:'01', subtitle:'Valores, operaciones y funciones auxiliares.'},
  {name:'Condiciones', mark:'02', subtitle:'Decisiones y operadores lógicos.'},
  {name:'Bucles', mark:'03', subtitle:'Contadores, acumuladores y patrones.'},
  {name:'Arreglos', mark:'04', subtitle:'Recorridos y datos estructurados.'},
  {name:'Algoritmos', mark:'05', subtitle:'Búsqueda, ordenamiento y resolución.'}
];
const templates = [
 ['Conversión de inventario','cajas',0,n=>`Cada caja trae ${n} unidades. Devuelve cuántas unidades corresponden a la cantidad de cajas recibidas.`,n=>`return cajas * ${n};`,n=>[[[0],0],[[2],2*n],[[11],11*n]],'Multiplica la cantidad de cajas por las unidades por caja.'],
 ['Costo de entrega','unidades',0,n=>`Una entrega tiene un cargo fijo de ${n} y cada unidad cuesta 3. Extrae el cálculo variable a una función auxiliar y devuelve el costo total.`,n=>`return ${n} + subtotal(unidades);`,n=>[[[0],n],[[4],n+12],[[12],n+36]],'Haz que subtotal reciba la cantidad y devuelva cantidad × 3. Llama a la función desde solve y agrega el cargo fijo.'],
 ['Control de iluminación','luz',1,n=>`Devuelve true cuando la intensidad sea menor que ${n}; en los demás casos devuelve false.`,n=>`return luz < ${n};`,n=>[[[n-1],true],[[n],false],[[n+1],false]],'Presta atención a si el valor del umbral está incluido.'],
 ['Estación de recarga','saldo',1,n=>`Si el saldo es por lo menos ${n}, descuenta ${n}. Si es insuficiente, devuelve el saldo intacto.`,n=>`if (saldo >= ${n}) { return saldo - ${n}; } return saldo;`,n=>[[[n-1],n-1],[[n],0],[[n+10],10]],'Piensa por separado en el saldo suficiente y el saldo insuficiente.'],
 ['Producción por turnos','turnos',2,n=>`En el turno i se fabrican i × ${n} piezas, empezando desde i = 1. Suma la producción hasta el último turno inclusive.`,n=>`let total = 0; for (let i = 1; i <= turnos; i++) { total = total + i * ${n}; } return total;`,n=>[[[0],0],[[2],3*n],[[6],21*n]],'Inicializa un acumulador en cero y agrega la producción de cada turno.'],
 ['Informe de múltiplos','limite',2,n=>`Cuenta los enteros del 1 hasta limite que sean múltiplos de ${n}, incluido el límite.`,n=>`let total = 0; let i = 1; while (i <= limite) { if (i % ${n} === 0) { total++; } i++; } return total;`,n=>[[[n-1],0],[[n],1],[[3*n+1],3]],'El residuo de un múltiplo es cero. Actualiza el contador en cada iteración.'],
 ['Filtro de sensores','valores',3,n=>`Devuelve un arreglo con las mediciones mayores o iguales a ${n}. Conserva el orden original.`,n=>`let salida = []; for (let i=0; i<len(valores); i++) { if (valores[i]>=${n}) { salida=append(salida,valores[i]); } } return salida;`,n=>[[[[]],[]],[[[n-1,n,n+4]],[n,n+4]],[[[n+5,n-4,n+1]],[n+5,n+1]]],'Usa len(arreglo) y append(arreglo, valor). append devuelve un arreglo nuevo.'],
 ['Lecturas ajustadas','valores',3,n=>`Agrega ${n} a cada lectura y devuelve un arreglo con las nuevas lecturas en el mismo orden.`,n=>`let salida=[]; for(let i=0;i<len(valores);i++){salida=append(salida,valores[i]+${n});} return salida;`,n=>[[[[]],[]],[[[0,2]],[n,n+2]],[[[-n,4,0]],[0,n+4,n]]],'Recorre el arreglo desde el índice 0 hasta len(valores) - 1.'],
 ['Primera coincidencia','valores',4,n=>`Encuentra el índice de la primera aparición de ${n}. Devuelve -1 si el valor no aparece.`,n=>`for (let i=0; i<len(valores); i++) { if(valores[i]===${n}) { return i; } } return -1;`,n=>[[[[]],-1],[[[n-1,n,n]],1],[[[n,n-2]],0],[[[n+1]],-1]],'Puedes terminar el recorrido con return cuando encuentres la primera coincidencia.'],
 ['Menor medición válida','valores',4,n=>`Devuelve la menor medición mayor o igual a ${n}, o -1 si no hay ninguna. Las lecturas pueden venir en cualquier orden.`,n=>`let menor=-1;for(let i=0;i<len(valores);i++){let lectura=valores[i];if(lectura>=${n}&&(menor===-1||lectura<menor)){menor=lectura;}}return menor;`,n=>[[[[]],-1],[[[n+9,n+2,n-1]],n+2],[[[n-1,n-2]],-1],[[[n+1,n,n+9]],n]],'Conserva el mejor candidato encontrado y actualízalo cuando corresponda.']
];
export const levelCount=3000;
export function levelAt(id){
  if(!Number.isInteger(id)||id<1||id>levelCount)return null;
  const template=Math.floor((id-1)/300), variant=(id-1)%300+2;
  const [title,args,track,prompt,answer,test,hint]=templates[template];
  const helper=template===1;
  return {id,track,title:title+' · '+(variant-1),args,prompt:prompt(variant),
    solution:(helper?'function subtotal(cantidad) { return cantidad * 3; }\n':'')+`function solve(${args}) { ${answer(variant)} }`,cases:test(variant),hint,
    starter:(helper?'function subtotal(cantidad) {\n  return 0;\n}\n\n':'')+`function solve(${args}) {\n  // Escribe tu solución aquí\n  return 0;\n}`};
}
// A paced route alternates both templates in each topic before advancing.
export const learningRoute=Array.from({length:100},(_,i)=>{
  const track=Math.floor(i/20), template=track*2+i%2;
  return template*300+Math.floor((i%20)/2)+1;
});
export const routeIndex=id=>learningRoute.indexOf(id);
export function publicLevel(id){
  const l=levelAt(id);if(!l)return null;
  const {solution,cases,...visible}=l;
  return {...visible,example:cases[1],testCount:cases.length};
}
