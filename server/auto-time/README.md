# Auto Pro: integración de prueba

El Auto Pro usa un saldo en D1 separado del guardado local. Al canjear un código, el disparador acredita el tiempo a la cuenta; la sala comprueba el saldo y compra intervalos de un segundo mientras está activo. Cada operación tiene un identificador único y un reintento no vuelve a descontarlo. El servidor no acepta el saldo enviado por el cliente. Si falla la base de datos o se agota el tiempo, se detiene la autorización.

La implementación y la migración `0002-auto-pro-ledger.sql` están pendientes de despliegue. Un corte durante la confirmación puede descontar hasta un segundo sin utilizarlo; esta limitación fue aceptada para la prueba. Esta versión hace escrituras a D1 aproximadamente una vez por segundo por jugador activo, por lo que debe medirse su costo y comportamiento antes de ampliar el acceso. Los tests locales de sala usan SQLite simulado y no sustituyen una prueba en Workers ni en Android.

Antes de publicar: aplicar la migración después de la migración de regalos, desplegar el servidor de identidad y el Worker cooperativo con sus bindings existentes, verificar compatibilidad con versiones antiguas y probar con dos cuentas, reconexiones y la aplicación Android. Los saldos no deben ser controlados por valores del cliente. El Auto de PvE se guarda localmente y permite uso sin conexión después del canje.
