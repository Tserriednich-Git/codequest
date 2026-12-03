# CodeQuest

Plataforma en español para aprender a programar resolviendo ejercicios con pruebas automáticas. La ruta de inicio ofrece 100 retos repartidos en cinco módulos. El catálogo usa 10 plantillas versionadas para generar 3.000 variantes reproducibles.

## Inicio en un comando

Con Docker y Compose, ejecuta:

```sh
docker compose up --build
```

Abre `http://127.0.0.1:4171`. El perfil de estudiante de prueba es **alumno** con clave `aprende-demo`. El perfil docente es **profesora** con clave `enseña-demo`. El aula inicial usa la invitación **QUEST1**. También puedes crear tu propio perfil de estudiante.

Sin Docker, con Node.js 24 y npm:

```sh
npm ci && npm start
```

Este modo guarda los datos en `.data/store.json` y lanza un proceso dedicado por intento. Configura `CQ_DATA` para usar otra ruta y `PORT` para cambiar el puerto.

## Qué incluye

- React y Monaco con recursos locales y un editor de texto alternativo mientras se inicializa Monaco.
- Ruta de variables, condiciones, bucles, arreglos y algoritmos. Cada reto define su función, notas, ejemplo y pruebas reservadas.
- XP por primera resolución, rachas diarias, logros iniciales y repaso espaciado según intentos.
- Ranking global, semanal y por país declarado. La vista pública usa el identificador de usuario. El evento SSE avisa que cambió la clasificación.
- Aula docente con invitaciones, tareas asociadas a retos y progreso visible solo en las aulas correspondientes.
- Cuentas de demostración, pruebas y documentación REST en [docs/API.md](docs/API.md).

## Arquitectura

| Pieza | Responsabilidad |
| --- | --- |
| `public/` | Aplicación React, editor Monaco, consola de resultados y vistas de estudiante y profesor. |
| `app/curriculum.mjs` | Plantillas, variantes y ruta inicial versionadas. |
| `app/interpreter.mjs` | Intérprete educativo con gramática reducida, funciones permitidas, límites de tamaño y presupuesto de pasos. |
| `service/server.mjs` | API REST, sesiones, progreso, aulas, clasificación y eventos SSE. |
| `service/runner.mjs` | Corrección de retos en un proceso separado o un contenedor con red interna. |
| PostgreSQL | Estado persistente; las mutaciones usan bloqueo transaccional de una fila. |
| Redis de aplicación | Sesiones con caducidad y clasificaciones global, semanal y por país. |
| Redis de la cola | Redis Streams para correcciones confirmadas y resultados efímeros del ejecutor. |

El editor reconoce una selección de JavaScript de aprendizaje. Usa `function solve`, funciones auxiliares, declaraciones, arreglos, operadores, `if`, `for`, `while` y las funciones del catálogo de ayuda. El texto del alumno se traduce a un árbol sintáctico y se interpreta con recursos acotados. Los casos privados se conservan en el servidor. El contenedor de corrección tiene imagen propia, red interna y límites de CPU, memoria y procesos. Su única dependencia de red es el Redis dedicado a la cola. Confirma trabajos tras guardar el resultado y recupera los reclamados por un ejecutor que se interrumpió.

## Pruebas

```sh
npm test
```

La suite comprueba las 3.000 soluciones de referencia, el aislamiento de la gramática, una ruta HTTP de 100 aprobaciones, XP sin duplicados, ranking en vivo, repaso y permisos de aula. Usa almacenamiento local temporal por defecto. Para probar bases dedicadas y desechables, exporta `CQ_TEST_PG_URL`, `CQ_TEST_REDIS_URL` y `CQ_TEST_QUEUE_REDIS_URL` antes de ejecutar `npm test`. La variante Redis verifica la recuperación de un trabajo abandonado y los datos guardados en las tablas de clasificación y sesión.

## Despliegue

1. Usa un host con Docker Compose o un orquestador compatible. Sirve la aplicación desde un proxy HTTPS que preserve el encabezado Host y permita streaming de SSE sin almacenamiento intermedio.
2. Define una contraseña PostgreSQL propia. En el Compose incluido debe ser apta para una cadena URL. En otro entorno controla la cadena `DATABASE_URL` mediante secretos.
3. Para un entorno de usuarios reales, usa una base nueva con `CQ_DEMO=0` y define `CQ_TEACHER_HANDLE`, `CQ_TEACHER_PASSWORD` de al menos 14 caracteres y `CQ_HTTPS=1`. La inicialización solo siembra una base vacía. Las cuentas de demo de una base existente deben retirarse antes de reutilizarla.
4. Mantén PostgreSQL y Redis en redes privadas. Usa `REDIS_URL` para las sesiones y clasificaciones de web y `CQ_QUEUE_REDIS_URL` para la cola. Al ejecutor asígnale únicamente el Redis de cola mediante su variable `REDIS_URL`. Publica únicamente el proxy que sirve la app y respalda la base PostgreSQL.
5. Ejecuta las pruebas y comprueba registro, cierre de sesión, corrección y streaming de ranking desde el proxy.

Esta entrega usa una instancia web y una fila de estado para simplificar una demostración reproducible. Con Redis, las sesiones sobreviven al reinicio de la instancia web durante su vigencia. El modo local usa sesiones en memoria. Para escalar a múltiples instancias, separa las entidades en tablas, distribuye las notificaciones SSE mediante Pub/Sub y limita el tráfico en el proxy. El Compose expone el servicio web solo en loopback. Los ejemplos y pruebas de referencia incluidos en el repositorio son inspeccionables por quien tenga acceso al código.

## Commits y CI

GitHub Actions instala desde el lockfile y ejecuta la suite. Usa Conventional Commits, por ejemplo `feat(curriculum): añade plantilla de búsqueda` o `fix(ranking): ordena empates`.
