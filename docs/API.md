# API de CodeQuest

Todas las rutas reciben y responden JSON salvo el flujo de eventos SSE. El inicio de sesión y el registro entregan la cookie HTTP-only `cq_session`. Los errores devuelven `{ "error": "mensaje" }`.

| Método | Ruta | Acceso | Parámetros |
| --- | --- | --- | --- |
| GET | `/api/config` | Público | Capítulos, ruta inicial, países, cantidad de retos y capacidades de la instalación |
| GET | `/api/levels?from=1` | Público | Hasta 20 retos consecutivos |
| GET | `/api/levels/:id` | Público | Enunciado, ejemplo, nota y plantilla, sin soluciones |
| POST | `/api/login` | Público | `handle`, `password` |
| POST | `/api/register` | Público | `handle`, `password`, `name`, `country` |
| POST | `/api/logout` | Sesión | Cierra la sesión |
| GET | `/api/me` | Sesión | Perfil, XP, racha y repasos pendientes |
| POST | `/api/attempts` | Estudiante | `id` numérico y `code` de hasta 4500 caracteres |
| GET | `/api/ranking?filter=all&country=PA` | Público | Filtros `all`, `weekly` o `country` |
| GET | `/api/events` | Público | Evento `{"changed":true}` al cambiar la clasificación |
| GET | `/api/classes` | Sesión | Aulas propias o de las que el usuario es miembro |
| POST | `/api/classes` | Docente | `name` |
| POST | `/api/classes/join` | Estudiante | `invite` |
| POST | `/api/classes/:id/tasks` | Docente titular | `title` y `level` numérico |

## Respuesta a un intento

```json
{
  "passed": true,
  "awarded": 100,
  "cases": [
    {"label": "Caso reservado 1", "passed": true},
    {"label": "Ejemplo público", "passed": true, "input": [2], "expected": 4, "actual": 4}
  ]
}
```

La respuesta incluye también el progreso actualizado y la racha. Aprobar por primera vez suma 100 XP. Los repasos aprobados amplían el intervalo de revisión y los intentos fallidos programan un repaso para quince minutos después. La clasificación semanal usa semanas UTC a partir del lunes.
