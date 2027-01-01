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

- Identificar el paquete completo y sus dependencias, incluyendo el punto de entrada compuesto para identidad/regalos/respaldo y el Worker PvP con sus objetos y configuración. La comprobación local de importaciones estáticas encontró 14 archivos para el primero y 2 para el respaldo anterior, sin archivos ausentes en esa copia parcial; no comprueba imports dinámicos, empaquetado o compatibilidad Cloudflare. El archivo de entrada PvP no estaba en la copia local parcial y su paquete no se comprobó allí.
- Revisar bindings, secretos existentes sin exponerlos, fechas de compatibilidad, servicios y Durable Objects. Verificar cómo se conservarán al cargar cada versión; no sustituir configuración a ciegas.
- Revisar por separado las 12 migraciones y sus interacciones con datos existentes. La 0003 crea la tabla de pausas necesaria para los Workers candidatos; la 0005 cambia el trigger de códigos y registra usos retirados. No iniciar pausas ni retiros de canjes mientras existan versiones incompatibles.
- El endpoint de solicitud de eliminación del candidato se expondría al desplegarlo; no hay un interruptor general para esa ruta. Definir cómo mantenerla fuera del alcance público hasta que la atención y el procedimiento de eliminación real sean operativos.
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
