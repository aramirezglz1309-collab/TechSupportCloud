# TechSupport Cloud · Cierre del paso 100

Inicio en 77.8.2 sobre master, HEAD 239e081. Fin en 100 de 115 (86,96 % por número de pasos, sin ponderar esfuerzo). Se preservaron los cambios locales de autenticación, rutas y pruebas. No quedan pasos parciales entre el 77 y el 100. Quedan 101–115. Retomar en el 101 según el roadmap, sin incluir en esta entrega la consulta del historial completo.

## Resultado por módulo

| Pasos | Funcionalidad y comprobación |
| --- | --- |
| 77 | Cambio de rol, revalidación, bloqueo, último administrador, incremento de versión, reversión y liberación. Línea base 31, con las 12 pruebas nuevas 43. |
| 78–82 | Estado 0/1, detalle, búsqueda, filtros, paginación y confirmación de cambios. Dos pruebas adicionales y verificación de revocación por rol y estado con MySQL. |
| 83–86 | Categorías con nombre único, descripción, edición y baja lógica. Se mantiene la relación con tickets anteriores. |
| 87–92 | Esquema y catálogos comprobados, alta con creador de sesión, prioridad Media y estado Nuevo. Búsqueda, filtros y detalle con acceso por rol, creador o asignación. |
| 93–98 | Solo el administrador cambia prioridad y asigna a técnicos activos. Se registra cada modificación en ticket_history con el actor de la sesión. |
| 99–100 | Lectura cronológica y creación de comentarios, autor autenticado, control de acceso tras reasignación y verificación de persistencia. |

La asignación inicial pasa de Nuevo a Asignado. Reasignar mantiene el estado antes de resolver. Solo el responsable técnico o administrador ya asignado puede pasar de Asignado o Reabierto a En proceso, luego a Resuelto y Cerrado. El creador puede solicitar reapertura desde Resuelto o Cerrado. Mientras está pendiente se evita cerrar o duplicar la solicitud. El administrador la aprueba (Reabierto) o rechaza (se mantiene el estado). La última decisión se reconoce por tres descripciones fijas de ticket_history. Conservar esas cadenas al ampliar el historial. El límite de descripción de ticket y comentario es de 16 000 unidades UTF-16 para respetar TEXT en utf8mb4.

## API bajo /api

| Grupo | Métodos y rutas |
| --- | --- |
| Existentes | POST auth/register, auth/login · GET auth/me, health, db-test, protected-test, users, users/roles |
| Local previo finalizado | PATCH users/:id/role |
| Nuevos usuarios | GET users/:id · PATCH users/:id/status |
| Categorías administrativas | GET y POST categories · PATCH categories/:id, categories/:id/status |
| Tickets | GET tickets/catalogs, tickets/technicians (administrador), tickets, tickets/:id · POST tickets |
| Gestión | PATCH tickets/:id/assignment, tickets/:id/priority, tickets/:id/status, tickets/:id/reopen |
| Comentarios | GET y POST tickets/:id/comments |

Los listados usan search y page. Usuarios permite role_id, is_active y limit. Tickets permite category_id, priority_id, status_id y view (all, mine, assigned). La consulta de categorías activas para cualquier sesión se realiza en tickets/catalogs.

## Verificación reproducible en Windows

Desde la raíz, con Node.js, las dependencias instaladas y la configuración local existente de MySQL 8, ejecutar en PowerShell

```powershell
Set-Location backend
npm.cmd test
npm.cmd run test:mysql
npm.cmd run test:all
node server.js
```

La última suite reúne las dos anteriores. Se usó Node 24.18.0. Abrir http://localhost:3000 e iniciar sesión. Revisar Tickets, Mis tickets y, según el rol, Asignados a mí, Usuarios y Categorías. Usar un entorno de pruebas para las escrituras. No ejecutar seed.js sobre datos reales.

- Resultado final de test:all, 51 aprobadas, 0 fallidas y 0 omitidas. Las 45 pruebas con mocks funcionan sin MySQL. Las seis agrupadas de integración usan Express, JWT de prueba y una conexión MySQL exclusiva. Requieren CREATE TEMPORARY TABLE y acceso al esquema. CREATE TEMPORARY TABLE LIKE replica columnas e índices, sin copiar datos ni claves foráneas. Los nombres aleatorios separan las tablas y la desconexión las descarta. Se comprobó lectura tras commit y rollback por fallo simulado de auditoría.
- El esquema y los nombres de catálogos operativos se consultaron en modo de lectura. Sin cambios en registros operativos ni migraciones nuevas. Se conserva 001_add_token_version.sql, ya presente el campo en el esquema inspeccionado.
- Navegador con servidor efímero y sesión administrativa de prueba, listados de usuarios y categorías, creación y detalle de ticket, comentario con HTML mostrado como texto y asignación. La autenticación de prueba sustituía el inicio de sesión manual. Los otros roles se verificaron por HTTP.
- Se corrigieron dos errores en pruebas durante el desarrollo. Una cuenta desactivada devuelve 403 y la categoría debe localizarse por ID en lugar de asumir la primera posición. Se validó sintaxis con node --check y se revisó el diff.
- Queda como validación adicional probar concurrencia entre conexiones, claves foráneas en una réplica completa, dispositivos móviles y flujos visuales de cada rol. No se ensayaron escrituras operativas. Antes de producción conviene revisar la exposición de las rutas de diagnóstico existentes y el almacenamiento del JWT en localStorage frente a XSS. La interfaz nueva muestra texto con textContent.

## Archivos y Git

Nuevos en backend, routes/support.js, routes/categories.routes.js, routes/tickets.routes.js y checks/mysql.js. Nuevo en frontend, js/crm.js. Informe nuevo en la raíz.

Modificados respecto a HEAD en backend, middleware/auth.middleware.js, routes/users.routes.js, tests/auth.middleware.test.js, tests/users.routes.test.js, server.js y package.json. En frontend, dashboard.css, js/dashboard.js y pages/dashboard.html. Los cambios previos del usuario se mantienen.

Preparación local conjunta por compartir dashboard, servidor y pruebas. Sin commit ni push. Mensajes propuestos para separar la revisión por módulo

1. Completar roles, estado y administración de usuarios con revocación de sesiones.
2. Gestionar categorías con validación y baja lógica.
3. Crear y consultar tickets según permisos y propiedad.
4. Controlar asignaciones, prioridad, transiciones y reapertura.
5. Integrar comentarios y validar el MVP hasta el paso 100.
