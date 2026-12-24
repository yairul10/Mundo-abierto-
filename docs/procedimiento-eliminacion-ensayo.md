# Procedimiento manual: borrador de ensayo

**No utilizar con solicitudes reales.** El proceso completo no está implementado ni validado. Este documento guía únicamente pruebas con cuentas ficticias en recursos aislados y no sustituye la revisión de la política de privacidad ni de las obligaciones aplicables.

## Antes de iniciar

1. Confirmar que el Worker, la base y todos los namespaces son los del ensayo aislado. No usar `cosmos-legacy-lite-test` como prueba aislada: comparte la base con el juego.
2. Preparar al menos dos cuentas ficticias, con guardados, recompensas, un clan y salas distintas y compartidas. Registrar qué datos pertenecen a cada una.
3. Identificar la solicitud y verificar al solicitante por un método independiente y probado. El correo, el nombre del jugador y la referencia de solicitud no acreditan por sí solos el control de la cuenta. El flujo alternativo para solicitudes web sin acceso al juego sigue sin definirse.

## Secuencia que se debe ensayar

1. Poner en pausa exclusivamente la cuenta verificada. Confirmar en la base de prueba que la pausa está activa antes de seguir.
2. Consultar el índice de salas de esa cuenta y complementar con directorios históricos, salas conocidas y el inventario de los namespaces. La lista de Cloudflare puede demorar en reflejar objetos recientes. Registrar y resolver consultas fallidas, objetos omitidos y tablas desconocidas; no tratar un resultado vacío como prueba de ausencia.
3. Revocar las sesiones en las salas conocidas. Verificar intentos de entrada, conexiones abiertas y operaciones en curso. No pasar al borrado si no se ha demostrado que todos los lugares aplicables pueden localizarse y dejar de escribir.
4. Retirar la membresía con la sucesión acordada: oficial más antiguo, o miembro más antiguo si no hay oficiales; si no queda nadie, eliminar el clan y su historial. Verificar acceso denegado al historial para quien salió y preservación para miembros restantes.
5. Identificar y eliminar los datos personales aplicables en guardado, identidad, regalos, tiempo de Auto Pro, clasificaciones, chats, salas y otros servicios o copias. **Las operaciones para este paso no están completas**; no ejecutar eliminaciones parciales como si cubrieran toda la cuenta. Determinar previamente cualquier retención legítima y cómo se informa al usuario.
6. Comprobar que una sesión o guardado anterior no restaure los datos y revisar el caso de volver a iniciar sesión con Google. Verificar también datos locales, copias y proveedores; no suponer que borrar el registro principal elimina todas las copias.
7. Solo después de la verificación integral, documentar el resultado y comunicarlo al solicitante. Los estados de finalización y la retención del registro de solicitud siguen pendientes de diseño.

## Comprobaciones de aceptación pendientes

- Reproducir y explicar el ensayo donde faltaron relaciones de salas en el índice; demostrar la transición segura entre versiones de los objetos.
- Comprobar en Cloudflare aislado la conversión de los códigos históricos de cooperativo a IDs reales y cubrir PvP, guerras y demás namespaces.
- Completar y probar una operación de eliminación integral con cuentas ficticias, incluidos errores, reintentos y acciones concurrentes.
- Revisar que el registro de salas no degrade la conexión y definir su retención y limpieza.
- Probar la solicitud desde Android y desde la web, y documentar un mecanismo viable de verificación de identidad.

## Hallazgos adicionales

- La comprobación de D1 de solo lectura `d1-account-inventory.mjs` cuenta referencias de una cuenta en tablas conocidas y señala tablas compartidas, faltantes o desconocidas. No devuelve contenido de registros. Está probada localmente, no cubre datos anidados, identificadores derivados, Durable Objects, copias ni proveedores y no certifica eliminación.
- Los límites de uso de `gift_codes` se calculaban contando filas de `gift_code_claims`. La migración experimental `0005-gift-retired-uses.sql` conserva un contador agregado por código al eliminar una fila, y la validación y el panel incluyen ese contador. Toda eliminación de canje consume permanentemente el cupo. En SQLite local y en la base separada `cosmos-gift-privacy-test` se comprobó que eliminar el canje ficticio no habilita un canje extra ni borra el de otra cuenta; si falla el registro agregado, la operación se revierte en la prueba local. El agregado no contiene un identificador de jugador, pero se debe evaluar su posible identificación indirecta y su retención. La regla «una vez por cuenta» no puede vincular una cuenta ya eliminada con una cuenta nueva sin conservar identificadores y requiere una decisión separada.
- Esta migración no se aplicó a producción. El servidor del panel nuevo requiere la tabla nueva; hay que aplicar la migración completa antes de desplegar el código, coordinar el despliegue, probar concurrencia y prever compatibilidad/rollback. No eliminar canjes reales hasta completar el procedimiento integral.
- La migración experimental también impide insertar un canje si la cuenta está pausada o ya no existe. El código de intentos de canje y la creación o reapertura de solicitudes verifican la cuenta dentro de cada sentencia de escritura. Las pruebas locales interrumpen esas operaciones al activar la pausa y el D1 aislado verificó inserciones y actualización del contador de intentos y la inserción de solicitudes. Requiere aplicar `0003-account-holds.sql` antes que `0005`; otras operaciones en curso requieren revisión adicional y estas validaciones no demuestran que se haya detenido toda escritura asociada a la cuenta.
- Se inspeccionó exclusivamente el esquema de la base del juego; `account_ship_grants` referencia `players` sin una regla `ON DELETE CASCADE`, y existen tablas de historial, invitaciones y acciones compartidas. Hay que tratar explícitamente esas dependencias y datos de otros jugadores. No se modificaron datos de producción.
- Tres ensayos adicionales del servidor aislado indicaron la versión del código de cada sala y registraron las nueve entradas esperadas; los tres intentos posteriores a la pausa fueron bloqueados. No permiten determinar la causa de la prueba anterior incompleta ni probar transiciones entre versiones.
- El inicio de sesión comprueba la pausa dentro de la sentencia que actualiza el nombre. Se probó localmente que una pausa entre la autorización y la escritura rechaza la actualización, y que una cuenta activa puede iniciar sesión; la sentencia se probó también en D1 aislado. Una sesión iniciada antes del borrado de la identidad y una posterior recreación de la cuenta todavía necesitan coordinación y pruebas específicas: esta protección no resuelve ese caso.
- `account-review.mjs` reúne en un informe de lectura el índice de salas, la búsqueda histórica, el inventario D1 y el inventario de salas. En las pruebas locales señala errores parciales y nunca marca la eliminación como lista; todavía no hay un operador ni una prueba integral conectada a producción.
- Una prueba local confirmó que, después de retirar el vínculo de identidad y la cuenta ficticia, un nuevo acceso con la misma identidad externa crea otra cuenta con un ID distinto. Eso no demuestra por sí solo restauración de progreso, pero obliga a revisar la sincronización local y la concurrencia antes de completar una eliminación. No implica bloquear permanentemente a alguien que quiera empezar una partida nueva.
- En Cloudflare aislado se consultaron los directorios cooperativos ficticios y se convirtieron sus dos códigos a IDs mediante `idFromName` del namespace de prueba; se comprobó que consultar por nombre y por ID llega a cada mismo objeto. Solo cubre los dos casos preparados, no garantiza descubrir todas las salas históricas ni las de PvP. El Worker temporal del mapeo quedó deshabilitado y su handler responde 404.
