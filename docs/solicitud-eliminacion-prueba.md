# Solicitudes de eliminación: prueba local

Este cambio registra una solicitud usando la sesión del juego. No ejecuta ninguna eliminación y no es un procedimiento completo para atender solicitudes reales.

## Flujo preparado

1. La persona conectada con Google Play abre Cuenta y guardado y confirma que desea crear una solicitud.
2. El servicio determina la cuenta a partir de la sesión validada y guarda una referencia. Los datos enviados por el cliente no pueden elegir otra cuenta.
3. La app muestra la referencia y ofrece abrir un correo a soporte. El correo no se envía automáticamente; el jugador debe enviarlo. Si cierra antes de enviarlo, puede repetir la solicitud y recuperar la misma referencia pendiente.
4. El operador debe buscar la referencia en la base correcta y corroborar que exista una solicitud pendiente. Un correo o nombre de jugador por sí solo no demuestra la identidad; tampoco debe tratarse la referencia como credencial para acceder a datos.

## Pendiente antes de usarlo con jugadores

- Validar envío de correo en Android real y el modo en que soporte consultará la solicitud sin exponer datos de otros jugadores.
- Preparar una migración de `0001-deletion-requests.sql` y despliegue compatible con la configuración real; no aplicar esta migración a producción como parte de pruebas locales.
- Definir y probar un proceso completo de eliminación manual para guardados, identidad, clanes, chats, clasificaciones, canjes y objetos de salas, evitando restauraciones por sesiones o copias aún activas.
- Integrar la sucesión de clanes existente en la rama de trabajo con transacciones y comprobaciones de concurrencia. No borrar un clan con miembros restantes.
- Definir cómo marcar solicitudes como completadas y cuándo retirar el identificador o cualquier registro que deba dejar de conservarse.
- Mantener la solicitud web para quien no pueda acceder a la app y establecer un procedimiento de verificación alternativo.
- Actualizar política, seguridad de datos de Play y acceso dentro del juego según el comportamiento comprobado; no prometer plazos o alcance que aún no se hayan validado.
- Verificar que las llamadas posteriores al cierre, sesiones antiguas, otras cuentas y otras salas queden cubiertas antes de completar una solicitud real.

## Ensayo del paso de clan

`0002-clan-removal.sql` y `clan-removal.mjs` son un prototipo aislado: retiran una membresía, promueven a la persona elegible y borran el clan si el líder era su último miembro. La operación SQL es atómica y vuelve a comprobar el rol antes de actuar. El reintento tras una salida ya realizada no retira a nadie más. Si se borra un clan vacío, sus tablas dependientes con borrado en cascada también se borran, incluidos mensajes históricos; esto debe revisarse antes de cualquier uso real.

Las pruebas locales usan SQLite en memoria con datos ficticios. No son una prueba en Cloudflare D1 ni autorizan ejecutar migraciones en la base real. El paso no verifica la identidad, no borra el resto de datos del solicitante ni invalida sesiones. La revisión de Cloudflare detectó múltiples objetos de salas con datos almacenados; falta inventariar y tratar sus referencias y demostrar que el procedimiento alcanza todos los almacenes aplicables.

## Ensayo de pausa y localización

`0003-account-holds.sql` y `account-availability.mjs` preparan una pausa de cuenta iniciada por soporte. La versión de prueba de identidad verifica la pausa y la existencia de la cuenta en los accesos a sesión, regalos y guardado; el guardado vuelve a comprobar la pausa dentro de la escritura para impedir que se complete después de activarla. Una cuenta eliminada no puede usar una sesión anterior para acceder a estos endpoints. El cambio requiere aplicar la migración antes de desplegar el Worker; sin la tabla, las solicitudes no funcionarán. Añade una consulta a la base por acceso autenticado y debe medirse su impacto.

**Limitación:** esto no desconecta automáticamente WebSockets abiertos ni garantiza detener trabajos en curso en otros servicios. La pausa no se debe usar como garantía de eliminación completa hasta coordinar y probar esas rutas, además de la posible recreación de cuentas y de guardados locales.

`room-inventory.mjs` es un inventario de solo lectura. Busca coincidencias exactas de los identificadores en columnas y JSON conocidos, enumera tablas indirectas y desconocidas, e informa errores de paginación o datos ilegibles. No lee textos de mensajes como resultado, no modifica datos y dispone de un adaptador Cloudflare probado en el entorno aislado. No garantiza cobertura de otros formatos, valores históricos, sistemas externos ni tablas no clasificadas. Un escaneo exitoso no prueba eliminación completa.

## Ensayo de cierre de sesiones en una sala

`revokeHeldAccount` es un RPC interno experimental de `SharedWorld`: comprueba la pausa en `CLANS_DB`, invalida los tickets que encuentra y cierra las conexiones asociadas a esa cuenta. El código auxiliar tiene pruebas aisladas con salas y cuentas ficticias. No hay aún un operador ni un adaptador que descubra todas las salas y llame al RPC, y no se ha probado el objeto real en Cloudflare. La prueba debe confirmar que `CLANS_DB` y la base de identidad son la misma base y que la migración de pausas está aplicada en el entorno aislado.

El cierre de una sala no es una barrera completa: una entrada o un mensaje iniciado antes de la pausa puede continuar en paralelo, el inventario puede omitir salas y hay tareas pendientes en otros objetos. Falta coordinar el cierre con las admisiones y trabajos en curso, repetir la comprobación de ausencia, y tratar datos y conexiones de otros servicios. No usar este RPC para solicitudes reales ni interpretar su éxito como eliminación completa.

## Ensayo conjunto de búsqueda y cierre

`room-session-sweep.mjs` combina el inventario con el cierre: verifica la pausa, recorre todas las páginas y solicita el cierre a todos los objetos de sala enumerados, incluso si su estado guardado no contiene a la cuenta o no tienen datos guardados. Esto evita tratar un checkpoint antiguo como una lista fiable de conexiones activas. El adaptador `room-revocation-adapter.mjs` permite conectar el RPC solo a espacios de nombres explícitamente configurados; no crea un endpoint público. Las pruebas usan SQLite en memoria y adaptadores ficticios, no Cloudflare.

El resultado `passSucceeded` solo informa el resultado de ese recorrido: `needsReview` permanece siempre activo. Una lista incompleta, objetos creados durante el recorrido, una conexión que se admite en paralelo, namespaces omitidos, tablas desconocidas, tareas en curso o referencias indirectas impiden afirmar que la cuenta ha quedado desconectada de todo el sistema. Se requiere un adaptador real de enumeración y consulta, una barrera de admisión, verificación de tareas y una prueba con recursos de Cloudflare separados antes de procesar solicitudes reales. No apuntar los adaptadores ni el RPC al entorno de producción durante el ensayo.

## Ensayo de admisión

La rama comprueba la existencia de la cuenta y su pausa antes y después de preparar la entrada en `SharedWorld`, y vuelve a verificarla al abrir el WebSocket. No se añade una consulta de D1 por mensaje de juego. Si el ticket se invalida mientras se consulta la base, no se acepta la conexión. Las pruebas locales incluyen la pausa durante una entrada en curso y la invalidación durante la apertura del socket.

Estas comprobaciones reducen las ventanas de carrera, pero una pausa puede activarse inmediatamente después de una consulta, y algunas operaciones anteriores a la segunda comprobación ya pueden haber escrito datos. No reemplazan el cierre de sesiones, la coordinación de trabajos ni una barrera completa. El código en la rama requiere la migración `0003-account-holds.sql` en la base que usa `CLANS_DB`; sin ella fallan las admisiones de cuentas normales.

La inspección de configuración de Cloudflare realizada el 22-12-2026 confirmó que `mundo-abierto-pvp` (`CLANS_DB`) y `cosmos-legacy-lite-test` (`DB`) apuntan a la misma base D1, también usada por `cosmos-legacy-api`. Por tanto el servicio con nombre `test` no proporciona una base aislada. Para el ensayo posterior se creó una base vacía separada llamada `cosmos-privacy-isolated-test` (ID `3d1cc3c8-38d6-4fa1-9274-e70771088f80`), sin copiar datos de producción. Se cargaron únicamente tablas mínimas y cuentas ficticias. La prueba D1 confirmó que el guardado condicionado no escribe para una cuenta pausada y sí permite guardar a otra; también confirmó que el consumo de Auto Pro condicionado impide descontar a la cuenta pausada y descuenta correctamente a la otra.

El registro de consumo de Auto Pro ahora comprueba cuenta y pausa en la misma sentencia que crea el uso. Se utiliza `RETURNING operation_id` para identificar una inserción exitosa: en la prueba real D1, `meta.changes` contó tanto la inserción como la actualización realizada por el trigger, por lo que no debe suponerse que el valor es siempre 1. Las consultas remotas probaron las sentencias SQL con datos ficticios, no el Worker completo ni las conexiones de juego. La migración de pausas debe existir antes de desplegar el código modificado. Persisten las carreras y rutas pendientes descritas arriba.

## Ensayo en Worker y salas aisladas

Se creó el Worker `cosmos-privacy-isolated-rooms` y el namespace SQLite `cosmos-privacy-isolated-rooms_PrivacyTestRoom` (`113d76b179b44f5ba07d1a737381a13e`), separados del Worker y el namespace del juego. Se verificó que los únicos bindings son la base D1 de prueba `cosmos-privacy-isolated-test` y ese namespace. El Worker utiliza la clase `SharedWorld` de la rama en el commit `ad2b09519b521438b6d60d6e69cc03ce31e0f0a1`; para cargar su módulo en Workers se eliminó solo en la copia de prueba el sufijo de versión de un import de `booster-purchases.js`.

Una prueba temporal en Cloudflare creó dos cuentas ficticias y una sala nueva, abrió dos WebSockets, activó la pausa de una cuenta y llamó al RPC interno de cierre de la sala. El socket de esa cuenta se cerró, se invalidó su ticket, su intento de volver a entrar fue rechazado y la otra conexión respondió a `ping`. La prueba invocó directamente una sala conocida: no ensayó la enumeración de todas las salas, la app Android ni los trabajos que ya estaban en curso. Tras la prueba se deshabilitaron `workers.dev` y las URL de vista previa y se sustituyó el endpoint de ensayo por un handler que responde 404.

También se aplicaron las migraciones de clanes y de sucesión a la base aislada y se ensayó la sentencia que retira al líder. Con un oficial, este pasó a líder y se preservaron la historia y otro clan; la consulta de historial no devolvió mensajes al antiguo miembro y sí al miembro actual. Sin oficiales, pasó a liderar el miembro más antiguo. Al retirar al último miembro se borró el clan y su historial. Son pruebas SQL de datos ficticios, no una prueba del flujo completo de eliminación ni de las rutas HTTP del chat.

Faltan la enumeración real de salas, coordinación de acciones en curso, cobertura de otros almacenes y un ensayo completo de eliminación. No se aplicaron migraciones en producción ni se modificaron datos reales.

## Prueba de enumeración y acciones interrumpidas

`cloudflare-room-inventory.mjs` adapta la lista paginada y las consultas SQL de solo lectura de la API de Cloudflare, con namespaces explícitos. En el namespace aislado se crearon dos salas cooperativas con `SharedWorld.enter`, ambas con la misma cuenta ficticia. Las consultas directas por ID encontraron la cuenta en ambas, pero la lista de objetos devolvió únicamente una tercera sala previa, incluso después de una nueva consulta. No se ha determinado la causa ni si la lista se actualizaría más tarde: no se debe asumir que un listado exitoso sea exhaustivo.

El inventario acepta salas conocidas desde otra fuente, consulta directamente las que faltan en el listado y registra `known_object_not_listed`; la coordinación también intenta cerrar esas salas conocidas. La prueba real localizó las dos salas al aportar sus IDs y señaló la enumeración como incompleta. `coverageVerified` permanece falso: sin un registro fiable de todas las salas, especialmente las históricas, el proceso no demuestra cobertura total. No se ha probado el cierre real de varias salas mediante el coordinador; tampoco se deben usar estos resultados para eliminar cuentas reales.

En `SharedWorld` se añadió una comprobación después de esperar al chat y antes de guardar tras otras esperas: si el socket ya se cerró o el jugador dejó de estar conectado, no continúa esa parte del procesamiento. Pruebas locales suspenden el chat o la consulta de tiempo, cierran el socket y verifican que la acción no avance. Esto no revierte escrituras que ya hubieran ocurrido dentro de las operaciones esperadas ni cubre todas las rutas o trabajos pendientes. El Worker aislado quedó sin endpoint de prueba y con `workers.dev` y vistas previas deshabilitados; la app y el servidor real no se actualizaron.

## Registro de salas y recuperación histórica parcial

Al volver a consultar el listado de Cloudflare el 24-12-2026, las dos salas ficticias previamente omitidas ya aparecían. La observación no establece un plazo máximo de actualización ni demuestra cobertura exhaustiva.

La rama agrega `0004-account-rooms.sql` y `account-rooms.mjs`. Antes de escribir datos en una sala, `SharedWorld.enter` registra la relación entre la cuenta y el ID de la sala en D1, con una misma sentencia que verifica la existencia de la cuenta y la ausencia de pausa. Es idempotente y evita añadir salas después de una pausa ya aplicada. La coordinación puede combinar ese índice con la lista de Cloudflare y salas conocidas de otras fuentes. Las cuentas invitadas de prueba quedan fuera del índice. Si no se puede registrar la sala, se rechaza la entrada de cuentas normales; esta dependencia y sus costos deben evaluarse antes del despliegue. Las migraciones `0003` y `0004` deben estar aplicadas en la base correcta antes de desplegar el código.

En la base D1 aislada se probó la sentencia real con dos salas y dos cuentas ficticias: no duplicó el registro, rechazó un registro tras la pausa y no impidió registrar a la otra cuenta. La integración del coordinador se probó localmente con dependencias simuladas. En una primera prueba del Worker aislado con tres entradas, las tres devolvieron ticket, pero solo una relación se observó en el índice; en una segunda prueba con cuentas y salas distintas, las tres entradas generaron las tres relaciones esperadas. Todavía no se ha identificado la causa de la discrepancia y debe investigarse, incluida la propagación de la versión entre objetos, antes de confiar en el índice o desplegarlo. La protección del registro ante una pausa se comprobó directamente en D1 y localmente; el primer ensayo integrado detectó el bloqueo pero no obtuvo el conjunto esperado de registros previos. El acceso temporal se deshabilitó tras las pruebas y se restauró el handler 404. No se aplicó `0004` a la base de producción.

`legacy-coop-rooms.mjs` prepara la recuperación parcial a partir de los directorios cooperativos `coop-directory-normal` y `coop-directory-test`. Debe consultar todas las filas aplicables de `coop_members` y convertir cada código usando el namespace de salas correcto; el límite de ocho del flujo de recompensas no debe utilizarse como inventario. Esta función se probó solo con directorios ficticios y aún requiere adaptadores y verificación en Cloudflare aislado. No cubre por sí sola partidas PvP, registros faltantes o eliminados, otras tablas, otros namespaces ni salas históricas anteriores al índice. El índice puede contener datos personales y necesita política de retención y eliminación. El procedimiento manual completo sigue pendiente; ninguna ausencia de filas prueba que la eliminación esté completa.

`cloudflare-legacy-coop.mjs` implementa un adaptador interno de solo lectura para consultar por cuenta ambos directorios mediante la API. En Cloudflare aislado, con tablas y cuentas ficticias, recuperó un código en cada ámbito y excluyó los de otra cuenta. La conversión de códigos a IDs se simuló: sigue sin demostrarse de extremo a extremo con el namespace real. Ver `procedimiento-eliminacion-ensayo.md` para la secuencia propuesta y los bloqueos antes de atender solicitudes reales.
