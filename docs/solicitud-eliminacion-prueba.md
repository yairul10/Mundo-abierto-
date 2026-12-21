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
