# Preparación de actualización y recuperación — Cosmos Legacy

Estado: preparación, no autorización de despliegue. Referencia de código: 01d00f6dab3285b4e116e57d9ad6c64129f9626a. La revisión es una instantánea; volver a comprobar todo inmediatamente antes de cualquier cambio.

## Servicios y recuperación observados

La D1 del juego es compartida por identidad/regalos/respaldo ligero, respaldo anterior y PvP/clanes. En una consulta de solo lectura se pudo obtener un marcador de recuperación D1 y consultar las versiones que servían tráfico:

| Worker | Versión observada |
| --- | --- |
| cosmos-legacy-lite-test | bc177539-3af2-4b48-9b35-460e6282a4fc |
| cosmos-legacy-api | 7f3e5d5a-a05c-4d8f-a2f7-82a9c618e047 |
| mundo-abierto-pvp | c6c52679-f775-430d-a18b-d538706270ad |

Que se puedan consultar las versiones y un marcador no prueba que el retroceso vaya a funcionar ni cuánto tiempo estarán disponibles. No se ejecutó una restauración ni un despliegue de recuperación. El marcador consultado no es un respaldo previamente validado y debe obtenerse de nuevo justo antes de la ventana.

## Bloqueos antes de preparar un despliegue

- Identificar el paquete completo y sus dependencias, incluyendo el punto de entrada compuesto para identidad/regalos/respaldo y el Worker PvP con sus objetos y configuración. La comprobación local de importaciones estáticas encontró 14 archivos para el primero y 2 para el respaldo anterior, sin archivos ausentes en esa copia parcial; no comprueba imports dinámicos, empaquetado o compatibilidad Cloudflare. Se examinó después el grafo de importaciones literales de PvP desde el árbol GitHub del commit 87da4f6: 62 rutas de archivo distintas más una referencia con parámetro; la comprobación no produce un paquete ni valida imports calculados.
- Revisar bindings, secretos existentes sin exponerlos, fechas de compatibilidad, servicios y Durable Objects. Verificar cómo se conservarán al cargar cada versión; no sustituir configuración a ciegas.
- Revisar por separado las 12 migraciones y sus interacciones con datos existentes. La 0003 crea la tabla de pausas necesaria para los Workers candidatos; la 0005 cambia el trigger de códigos y registra usos retirados. No iniciar pausas ni retiros de canjes mientras existan versiones incompatibles.
- La solicitud desde el juego requiere ahora PRIVACY_DELETION_REQUESTS_ENABLED exactamente igual a 'true'; por defecto responde 503 sin crear la solicitud. La verificación web tiene un interruptor independiente (PRIVACY_WEB_VERIFICATION_ENABLED): no asumir que el primero la desactiva. Mantener ambos desactivados hasta tener canales y atención listos y probar su configuración real.
- Acordar una ventana de cambio y una estrategia de preservación de datos y recuperación probada en infraestructura aislada, incluidos Durable Objects. Verificar el estado de la aplicación Android y el método para detenerse de forma controlada. No afirmar que el borrado real está listo.

## Secuencia preliminar y puntos de parada

1. Registrar versiones y configuración efectivamente activas, comprobar que no hayan cambiado y obtener un marcador D1 inmediatamente antes del cambio. Confirmar el mecanismo y plazo de recuperación aplicable; esto por sí solo no prueba restauración.
2. Aplicar solo migraciones previamente revisadas y verificadas. La tabla de pausas debe existir antes de cargar código que la consulte; las modificaciones de regalos requieren coordinación entre trigger y panel. Ante error o resultado inesperado, detenerse y diagnosticar.
3. Preparar las versiones con el conjunto completo de módulos y bindings preservados; verificar identidad, guardado, regalos, ambos respaldos, cooperativo y clanes con cuentas de prueba. Mantener sin ejecutar pausas y eliminaciones reales mientras la cadena completa no esté validada.
4. Comprobar salud, compatibilidad y funcionamiento Android; documentar los resultados y cualquier fallo. No declarar concluida la eliminación integral si quedan almacenes o salas por verificar.

El orden exacto de los tres Workers, la publicación de solicitudes y las comprobaciones de cada etapa siguen pendientes de validación. Ninguno de estos pasos se ha ejecutado en producción.

## Decisiones ante un fallo

- Detener la actualización y preservar registros técnicos sin tokens ni datos personales. Identificar qué migraciones y versiones llegaron a aplicarse antes de actuar.
- Volver a una versión de Worker solo tras verificar compatibilidad con el esquema actual, secretos y estado de los Durable Objects. Revertir código no revierte la base ni necesariamente las operaciones ya realizadas; la disponibilidad de una versión no garantiza su despliegue.
- No borrar tablas ni reinstalar triggers automáticamente. En particular, el panel antiguo puede subcontar usos retirados de códigos. No retirar una pausa de una cuenta en proceso para solucionar un error sin analizar todas las operaciones.
- Una restauración D1 retrocede toda la base compartida: puede perder guardados, canjes y otros cambios posteriores y volver a introducir datos previamente eliminados; tampoco restaura automáticamente los Durable Objects ni otros sistemas. Requiere evaluar y coordinar todos esos efectos y no constituye un rollback inocuo.
- Tras cualquier recuperación, verificar las versiones y datos afectados antes de reabrir el servicio. Si no puede demostrarse la integridad, mantener el incidente abierto.

## Evidencia y límites

Las pruebas ya realizadas usaron datos ficticios locales o infraestructura aislada; no prueban una actualización completa, recuperación en producción, Google real ni el borrado integral de una cuenta real. Esta revisión no modificó producción y no generó una app nueva.

## Control de solicitudes y revisión de dependencias PvP

Se añadió un control deshabilitado por defecto a /v1/privacy/deletion-request: con el valor ausente, false o TRUE responde 503 y no registra una solicitud; solo la cadena exacta true permite llegar al flujo autenticado. Esto no deshabilita el flujo web, que tiene su propia configuración, ni completa una eliminación. Pasaron 20 pruebas locales seleccionadas de solicitudes, enrutamiento, respaldos y códigos, con identidades y bases ficticias. No se desplegó ni se probó el interruptor en Cloudflare o Android.

Se recorrieron las importaciones literales accesibles desde server/pvp/worker.mjs del árbol GitHub 87da4f6: 62 rutas de archivos distintas presentes en el árbol y un identificador de importación adicional js/damage-boosters.js?v=478 desde js/booster-purchases.js. El archivo sin parámetro existe; aún debe verificarse cómo se resuelve ese parámetro al empaquetar para Workers. La única importación externa identificada fue cloudflare:workers. Esta búsqueda por texto no detecta imports calculados ni demuestra que el paquete compile o funcione.

Los bindings actuales consultados de PvP usan LOBBIES con clase ArenaLobby y ROOMS con clase ArenaRoom; el Worker candidato exporta ambas clases. Su coincidencia de nombres no demuestra compatibilidad de estado, migraciones o despliegue. Falta generar y validar el paquete completo en un entorno aislado, con configuración equivalente y sin alterar los namespaces existentes. No se modificaron los servicios ni la base de producción.

## Carga de prueba del paquete PvP en Cloudflare

Se prepararon 62 archivos del commit 605e1b9fc57b3e77faee7e4e04a80c41dc30421f y se intentó cargar el Worker como módulos ESM sin bundler. Cloudflare rechazó la primera carga: js/booster-purchases.js solicita js/damage-boosters.js?v=478 y ese nombre de módulo no se incluyó. Al añadir una entrada con ese nombre exacto y el contenido idéntico del archivo js/damage-boosters.js, Cloudflare aceptó los 63 módulos, con compatibility_date 2026-10-11 y nodejs_compat. El inventario y los hashes Git están en tests/fixtures/privacy-cloudflare/pvp-worker-modules.json. Es una instantánea de este commit, no una lista válida automáticamente para futuras versiones. El alias es una solución para esta carga multipart, no una conclusión sobre todos los bundlers.

El Worker de prueba se creó con dos namespaces Durable Object nuevos y sin bindings D1 o de servicio de producción. Su ruta /health respondió ok y la versión 0.13.0. Se deshabilitó su subdominio, se eliminó el Worker y se comprobó su ausencia en la lista. Esto verifica aceptación y arranque básico del paquete; no comprueba partidas, datos, autenticación, acceso a D1, compatibilidad de estado de Durable Objects, los bindings ni la configuración real. No se construyó un AAB ni se modificaron los servicios de producción.
