# Ensayo experimental de presencia en una sala

Se preparó una operación interna experimental para retirar la entrada principal de un jugador de una sala cuando existe una retención de cuenta y no hay sesión activa ni eventos pendientes o referencias compartidas detectadas. Rechaza estados ambiguos y siempre requiere revisión adicional. No está conectada a un endpoint de producción.

Se ejecutaron 11 pruebas locales, incluidas repetición y fallo del guardado. En Cloudflare se probó con D1, SharedWorld y WebSockets aislados y dos jugadores ficticios: se detectó primero la referencia restante, se retiró la entrada de A, se repitió de forma segura y se conservó B. La identidad de A no se eliminó. El descubrimiento de salas fue simulado. Los recursos temporales del ensayo se eliminaron.

Pendiente antes de producción: descubrimiento completo de salas históricas, tratamiento de referencias compartidas o indirectas y escrituras en curso, pruebas de concurrencia y garantías entre la retención D1 y el guardado del objeto de sala, además de las pruebas reales de Android y Google. Este ensayo no demuestra un borrado integral ni autoriza borrar cuentas reales.
