# Inventario de objetos: revisión de Cloudflare

Consulta de solo lectura a la API de Cloudflare: se enumeró hasta agotar el cursor de los espacios de ArenaRoom y ArenaLobby del Worker mundo-abierto-pvp. En el momento de la consulta se obtuvieron respectivamente 273 y 11 objetos, todos con hasStoredData=true. Se consultaron únicamente metadatos y totales, no datos de jugadores. No demuestra una instantánea consistente durante cambios ni cobertura de otros espacios, datos en memoria o referencias indirectas.

La documentación de Cloudflare indica que los datos KV de un Durable Object con SQLite están en __cf_kv y no pueden leerse mediante SQL. El inventario experimental marca __cf_kv o _cf_KV como no clasificado si aparece en el esquema; no debe inferirse que la falta de esa tabla demuestre ausencia de datos KV. Una instancia con hasStoredData=false ahora marca error, pues el inventario no comprueba su estado en memoria. El coordinador de prueba bloquea errores y tablas no clasificadas.

Validación: 19 pruebas locales con datos ficticios, incluidas las dos condiciones nuevas, búsquedas históricas y el coordinador de prueba. No se desplegaron cambios al juego ni se examinó el contenido de las salas reales. La cobertura integral y el borrado de cuentas reales siguen sin certificarse.

Documentación: https://developers.cloudflare.com/durable-objects/api/sqlite-storage-api/
