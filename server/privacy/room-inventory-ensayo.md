# Inventario experimental de salas: identificadores incrustados

El inventario de solo lectura busca el identificador de cuenta o piloto sin distinguir mayúsculas, incluso dentro de valores o claves JSON y columnas conocidas. Puede producir coincidencias que requieran revisión. El límite de páginas evita una enumeración indefinida; si se alcanza, el informe marca error. Los objetos conocidos omitidos se inspeccionan igualmente, pero no se declara exitosa la enumeración.

Se ejecutaron 14 pruebas locales con SQLite y datos ficticios, incluidas referencias incrustadas, JSON inválido, paginación incompleta y el flujo de sala previo. En esta etapa no se ejecutó el inventario contra producción ni un ensayo nuevo en Cloudflare.

El inventario sigue siendo parcial: no acredita cobertura completa de salas históricas, referencias indirectas, datos fuera de las tablas clasificadas o concurrentes. Las entradas de directorios pueden ser candidatas sin participación demostrada. No usar para justificar borrado real o declarar completo el borrado.
