# Cosmos Legacy: lista única para decidir la prueba abierta

Revisión del repositorio: main `3aee2d0`; rama de ensayo `364b913`. Esto resume la evidencia disponible, no certifica el despliegue, la versión publicada ni Play Console.

## Decisión actual

**Aún no se puede recomendar una prueba abierta como lista:** falta un procedimiento completo y verificable para atender solicitudes de eliminación reales, y no se ha verificado la versión Android ni la configuración de Play Console. Un proceso manual puede ser parte de la solución, pero debe poder completar y comprobar todos los pasos necesarios; no basta una solicitud o una pausa.

## Lista de cierre

| Área | Estado comprobado | Qué falta para cerrar |
| --- | --- | --- |
| Solicitud dentro del juego | La rama experimental muestra la opción y registra una solicitud en su servicio; se ensayó localmente. El archivo equivalente de main no contiene esa opción. | Decidir e integrar la versión que se publicará, validar dependencias, desplegar de forma coordinada y probar la solicitud en Android real. |
| Solicitud externa | La rama tiene `delete-account.html`, correo y flujo Google experimental. El archivo no existe en main; no se verificó la URL pública o Play Console. | Publicar un canal funcional, probarlo y verificar el enlace en Play Console. El flujo web Google requiere configuración y prueba real; no es imprescindible elegirlo si existe otra vía operativa que cumpla los requisitos. |
| Verificación de titularidad | Se preparó vinculación a sesión autenticada y flujo web con proveedor simulado. El correo o referencia por sí solos no acreditan titularidad. | Probar un método fiable con Google real y definir alternativa cuando no hay acceso al juego. No borrar una cuenta sin identificarla con seguridad. |
| Datos de cuenta y progreso | En pruebas locales y D1 aislada se ensayó parte del borrado y reversión preservando otra cuenta. | Concluir un procedimiento aplicable a los almacenes reales, incluidas copias y escrituras en curso. El paso final de identidad es solo una operación ficticia local; falta una operación verificable y segura para producción. |
| Salas, sesiones y datos compartidos | Se ensayó cierre, chat, sucesión y retirada limitada de presencia con cuentas ficticias. Directorios históricos pueden estar incompletos y la lista de Cloudflare no certifica toda la cobertura. | Identificar y revisar todas las fuentes aplicables, resolver operaciones pendientes, referencias compartidas y verificación final. Si una parte no se puede comprobar, registrar el bloqueo y resolverlo antes de declarar terminado el borrado. |
| Clanes, mensajes y reportes | Hay pruebas de sucesión y desvinculación de mensajes que conservan datos de otros jugadores. | Definir tratamiento del contenido y retención de reportes, incluyendo identificadores indirectos; aplicar solo la conservación legítima y comunicarla. |
| Política y Play Console | La rama actualiza la política; main tiene una versión anterior y menciona correo para datos de progreso. No se verificó qué versión está publicada ni las declaraciones actuales. | Contrastar con el comportamiento real, publicar los enlaces correctos y verificar privacidad, Seguridad de los datos y canal de eliminación en Play Console. |
| Versión candidata | main está en `3aee2d0`; la rama experimental está 90 commits por delante y contiene migraciones y cambios de servidor. No implica que esté desplegada o en el AAB. | Seleccionar una versión candidata y revisar compatibilidad y migraciones antes de desplegar; probar inicio Google, guardado, cooperativo y recuperación en un dispositivo real. |

## Ensayo final de aceptación

Con dos cuentas de prueba y recursos claramente identificados, registrar la solicitud de A, verificar su titularidad, ejecutar el procedimiento completo, comprobar la ausencia de los datos de A en las fuentes pertinentes y que B conserva progreso y clan. Probar sesión anterior, nuevo inicio con Google, copia local y un fallo/reintento. Registrar qué se comprobó y qué no. Solo declarar cerrado cuando se resuelvan los hallazgos, el canal sea operativo y Play Console y la compilación candidata se hayan revisado.

No ejecutar la operación ficticia sobre cuentas reales; no usar `cosmos-legacy-lite-test` como si fuera base aislada. El usuario ya indicó que tiene acceso positivo en Play Console, pero este documento no verifica su estado actual.

## Avance: operación final de identidad en ensayo aislado

Se preparó una operación de una sola sentencia SQL con triggers, limitada a identificadores ficticios fijos y una marca de ensayo; no es un operador de producción. Se detiene si falta la pausa o solicitud, hay referencias D1 conocidas o flujos web pendientes. En SQLite local, con la instantánea de esquema completo y migraciones de ensayo, pasaron tres pruebas específicas y seis del flujo previo: se conservaron los datos de B, se bloqueó por datos pendientes y el fallo de borrado revirtió identidad, solicitud y pausa. 

En una base D1 temporal separada con esquema simplificado y cuentas ficticias se confirmó el bloqueo por datos pendientes, reversión de un fallo inyectado, reintento y preservación de B. La base temporal se eliminó y se verificó su retirada. Esta prueba no incluye las demás tablas y restricciones reales, ni salas, concurrencia entre sistemas, servicios externos, Android o Google. Tampoco prueba el recorrido completo en D1. Sigue faltando una operación final de producción, con verificación integral y barrera para escrituras tardías; no aplicar esta prueba a cuentas reales.

## Integración de ensayo de identidad con salas

El coordinador exclusivamente ficticio en SQLite en memoria usa ahora la operación SQL de identidad de `tests/fixtures/privacy-final-d1-fixture.sql`. Después del paso privado ejecuta una segunda revisión de la sala conocida inmediatamente antes de la identidad. En un ensayo se introdujo una referencia de A entre las dos revisiones: el coordinador se detuvo en `room_review_final` y conservó la identidad y la pausa. Después de retirar esa referencia simulada, el reintento completó el caso ficticio sin cambiar el guardado de B. También se conservaron las pruebas de fallo y reversión del último paso. Pasaron 16 pruebas locales seleccionadas.

Solo se probó la integración local; la enumeración y las conexiones fueron simuladas, y no demuestra cobertura de salas históricas ni ausencia de escrituras tras la segunda revisión. No se probó la integración nueva completa en Cloudflare ni Android, y permanece deshabilitada para producción. Sigue pendiente diseñar una barrera de operaciones en curso y comprobar un recorrido real seguro con datos ficticios en infraestructura aislada antes de atender solicitudes reales.

## Integración en Cloudflare aislado

Se ejecutó el coordinador de prueba con D1 temporal y la instantánea de esquema sin datos reales, migraciones experimentales, dos cuentas ficticias y un Worker y namespace SharedWorld temporales. Los dos chats se prepararon antes del recorrido. La prueba provocó un fallo de escritura de sala y confirmó que el proceso se detenía; tras reintentar, detectó la presencia persistida de A y se detuvo. El ensayo retiró esa entrada, simuló una referencia tardía antes de la última revisión y confirmó que se detenía en room_review_final manteniendo la identidad de A. Tras retirar la referencia ficticia y quitar manualmente el índice de esa única sala de ensayo, el reintento completó la eliminación de identidad ficticia; se verificó que el guardado de B seguía existiendo y B quedó como líder. La comprobación no comparó el contenido del guardado de B byte a byte.

Las salas se enumeraron mediante una lista simulada de una sola sala conocida; el borrado del índice de esa sala fue explícito dentro del ensayo. La prueba no demuestra cobertura histórica, seguridad ante una escritura que ocurra después de la última revisión, tratamiento completo de datos indirectos, ni comportamiento de Android o Google reales. La operación final sigue limitada a IDs ficticios y productionReady=false. Pasaron 16 pruebas locales. El Worker, namespace y base temporal se eliminaron y se comprobó su retirada; no se usaron ni modificaron datos de producción.

## Cierre de entradas de sala ya iniciadas

En la rama experimental se registran las entradas de cuenta que están en curso en cada sala, compartiendo el control que ya existía para el chat. Durante el cierre de chat de una cuenta pausada se bloquean nuevas entradas en esa sala, se espera a que terminen las ya iniciadas y se vuelve a obtener el mundo y la lista de sockets para invalidar tickets o conexiones creados después del primer cierre. Si la espera vence o se pierde la pausa, el paso falla y no declara éxito.

Con SQLite local, objetos y conexiones simulados se probó una entrada de A retenida que crea un ticket y socket después de la primera revocación; la segunda revocación los cerró y conservó a B. También se probó el vencimiento de espera. Pasaron 16 pruebas locales seleccionadas. No se ha validado esta nueva integración con SharedWorld y WebSockets reales en Cloudflare ni su efecto sobre rendimiento. El control es por sala y en memoria, no cubre todos los servicios ni demuestra una barrera atómica entre D1 y salas. La migración previa de recompensas, resultados compartidos, trabajos externos, cobertura histórica y escrituras tras el cierre siguen requiriendo revisión. No desplegarlo ni usarlo para solicitudes reales basándose solo en esta prueba.

## Cierre de entrada tardía probado en Cloudflare aislado

Se creó una D1 temporal con esquema mínimo y cuentas ficticias, y un Worker y namespace SQLite separados. Una clase de ensayo heredada de SharedWorld demoró una entrada de A ya registrada; tras la pausa y la primera revocación, el ensayo liberó esa entrada e inyectó deliberadamente un ticket tardío. El cierre esperó la entrada e invalidó ambos tickets de A; B permaneció conectado y respondió a ping por WebSocket. Se usaron componentes D1, SharedWorld y WebSockets reales en infraestructura aislada; la escritura tardía fue código especial del ensayo, no una operación normal reproducida íntegramente. No se demostró un cierre de todas las operaciones de todos los servicios, múltiples salas, cobertura histórica ni rendimiento en producción. No se probó borrado integral ni Android o Google. productionReady sigue en false.

El Worker, namespace y D1 temporales se eliminaron y se verificó su retirada. No se usaron datos reales. La corrección permanece en la rama y no está desplegada en el juego.

## Espera de entrada integrada al recorrido ficticio

En una D1, Worker y namespace temporales aislados, se integró al coordinador de ensayo la espera de entradas de sala. Con A y B ficticios y WebSockets reales se detuvo una entrada especial de A, se activó la pausa y se inyectó un fallo de escritura para comprobar que el proceso se detenía. Durante el reintento, una vez bloqueadas las nuevas entradas en la sala, se liberó la entrada y se inyectó deliberadamente un ticket tardío. El cierre lo invalidó y B respondió a ping. El recorrido volvió a detectar la presencia de A y se detuvo; el ensayo retiró esa presencia, inyectó otra referencia en la última revisión y volvió a detenerse conservando la identidad de A. Después de una limpieza ficticia y de eliminar manualmente el índice de la única sala de ensayo, el reintento retiró la identidad ficticia de A y se verificó que el guardado de B seguía existiendo y B quedó líder. No se comparó el contenido del guardado de B byte a byte.

La lista de salas se simuló; las escrituras tardías fueron inyectadas por código de ensayo, no una reproducción íntegra de cada operación normal. El resultado no demuestra cobertura de salas históricas, barrera de todos los servicios ni seguridad de escrituras que ocurran después de la última revisión. No se probó Android ni Google reales. La operación final conserva IDs ficticios fijos y productionReady=false; no es un procedimiento para cuentas reales. Pasaron 11 pruebas locales seleccionadas. Se eliminaron y verificaron el Worker, namespace y D1 temporales; no se modificaron datos de producción.

## Revisión previa de identidad para el operador

Se preparó `reviewFinalIdentity`, una consulta de solo lectura para una cuenta y solicitud concretas. Verifica la coincidencia de solicitud pendiente y pausa; cuenta referencias conocidas sin devolver contenidos; señala tablas faltantes o desconocidas y errores de consulta. Se clasificó también `privacy_clan_removals` como tabla de comandos conocida. Usa la sesión primaria cuando el adaptador la ofrece.

La revisión SIEMPRE devuelve `readyForDeletion:false`: la D1 por sí sola no demuestra cobertura de salas ni fin de operaciones en curso. No elimina identidad, no acepta una aprobación externa como sustituto de la barrera y no está conectada a un endpoint o panel. Pasaron 12 pruebas locales seleccionadas, con estructura de ensayo y cuentas ficticias; no se ha probado contra datos reales ni desplegado. Falta todavía un procedimiento final ejecutable seguro para solicitudes reales, además de verificar las salas, escrituras concurrentes y servicios externos. No presentar esta revisión como una eliminación completada.

## Revisión de texto compartido antes de cerrar una sala

El inventario experimental busca los identificadores de cuenta y piloto dentro de nombres y textos de mensajes, reportes, originales, traducciones y razones de sanciones, y devuelve solo tablas y conteos, no el contenido. Las referencias indirectas de originales y traducciones con filas se señalan para revisión aunque no se detecte un identificador. El coordinador de ensayo ahora se detiene antes de la identidad si esas referencias requieren revisión. En una prueba local se añadió y retiró manualmente texto ficticio para probar ese bloqueo; no se retiró ningún mensaje real. Esto puede bloquear también contenido de otras personas: no debe borrarse automáticamente por ese motivo.

Se calificaron las columnas con su tabla en las consultas para que un esquema que omite una columna produzca error, en lugar de interpretar el nombre entre comillas como texto en SQLite. Pasaron 19 pruebas locales seleccionadas, incluidas las de esquema histórico incompleto, coincidencias en texto y datos de B. No se probó esta modificación en Cloudflare ni se desplegó. Buscar estos dos identificadores no detecta todos los datos personales, nombres, referencias indirectas o salas históricas. La revisión no autoriza retirar el índice de una sala real ni demuestra borrado integral.

## Identificación experimental de mensajes para revisión

Se preparó una función interna no conectada a producción que, después de verificar una solicitud pendiente y pausa, y tras comprobar que no haya ticket ni socket activo detectado, registra en la sala las referencias de mensajes cuyo autor es la cuenta o su piloto y reportes presentados por esa cuenta o vinculados a sus mensajes. Conserva únicamente referencia de solicitud, tipo e ID de contenido; no copia ni modifica el texto, los mensajes o los reportes. Las pruebas locales comprobaron conservación de B, reintento después de anonimizar, bloqueo con sesión activa o sin pausa y reversión al fallar. Pasaron 16 pruebas locales seleccionadas.

El registro temporal también es vinculable a una persona y necesita control de acceso, plazo y eliminación posterior; por eso el inventario lo marca para revisión mientras tenga filas. Esta función es experimental, no está conectada al cierre ni desplegada, y no demuestra que todos los mensajes históricos o menciones indirectas estén identificados. Una pausa y dos lecturas D1 no garantizan atomicidad entre D1 y la sala ni el fin de todas las operaciones en curso. El tratamiento y conservación de contenido y reportes se debe definir antes de usarlo con solicitudes reales; no se han retirado mensajes reales.

## Registro de mensajes integrado al ensayo local de cierre

El cierre de chat admite un paso previo opcional, usado solo por el ensayo local, que registra las referencias para revisión después de esperar las entradas y antes de anonimizar. Si ese paso falla o no devuelve el resultado esperado, no se anonimiza el mensaje; si se pierde la pausa, el cierre se detiene. El coordinador ficticio identifica el registro como dato pendiente y se bloquea antes de eliminar identidad. La prueba retiró manualmente las referencias ficticias para simular una revisión futura y poder comprobar el reintento; eso no constituye un procedimiento de revisión de contenido real ni una autorización para retirar referencias reales. Los mensajes y reportes de la otra cuenta ficticia permanecieron en la prueba.

Pasaron 20 pruebas locales seleccionadas. No se integró el paso al RPC del juego ni se probó esta integración en Cloudflare. El registro contiene referencias vinculables y sigue pendiente un método seguro de acceso, revisión, retención y eliminación; también faltan chat global, salas históricas, otras referencias y coordinación completa de escrituras. El resultado no autoriza eliminar una cuenta real.

## Ensayo de revisión manual y retirada de referencias

Un prototipo exclusivamente local, limitado a SQLite en memoria y una cuenta y solicitud ficticias fijas, permite inspeccionar cada mensaje y reporte listado en el registro temporal. Incluye originales y traducciones de los mensajes listados. Exige una decisión explícita de conservar por cada referencia; comprueba la pausa y la solicitud y compara el contenido listado con la instantánea de revisión. Si falta una decisión, un elemento o la pausa, o cambia el contenido, no retira las referencias. Cuando todo coincide, borra solamente el registro temporal dentro de una transacción; mensajes, originales, traducciones y reportes permanecen. Las decisiones son simuladas en la prueba, no una revisión humana real. Pasaron 21 pruebas locales seleccionadas.

La herramienta solo acepta la base y los IDs ficticios del ensayo: no hay interfaz de operador, autenticación ni despliegue. La comparación no descubre todas las referencias históricas ni evita una escritura nueva fuera de la lista; tampoco confirma qué información personal aparece en el texto o qué retención es legítima. Sigue pendiente diseñar el acceso autorizado y la retención del registro, atender menciones y otros servicios, y verificar el procedimiento completo antes de solicitudes reales.

## Revisión de mensajes integrada al recorrido local

El recorrido local de dos cuentas ficticias ahora usa el prototipo de revisión de referencias en lugar de borrar el registro temporal directamente: tras comprobar el bloqueo por referencias, simula una decisión de conservar para cada elemento, comprueba que el contenido no haya cambiado y retira las referencias. Antes y después se compararon los mensajes y reportes de la sala, que permanecieron iguales; el ensayo pudo continuar. Pasaron 21 pruebas locales seleccionadas. La base de prueba de identidad y la base de la sala son SQLite en memoria separadas: verificar una y escribir en la otra no es una transacción conjunta.

Las decisiones fueron automáticas y ficticias, no un dictamen humano ni autorización para conservar información personal concreta. No existe un panel con autenticación, ni una operación segura para solicitudes reales, y no se ejecutó esta integración en Cloudflare. Faltan cobertura histórica, referencias indirectas, escrituras concurrentes y tratamiento y conservación de los datos. El resultado no habilita borrar cuentas reales ni confirma que la prueba abierta esté lista.
