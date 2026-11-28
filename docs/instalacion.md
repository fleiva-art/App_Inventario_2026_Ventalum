# Instalar la app en el Sheets

Se hace una sola vez, desde la PC, con la cuenta dueña del Sheets "Inventario 2026 - Base de datos".

## 1. Copiar el código

1. Abrí el Sheets y entrá a **Extensiones > Apps Script**.
2. En **Configuración del proyecto** (ícono de engranaje), tildá **Mostrar el archivo de manifiesto "appsscript.json" en el editor**.
3. Volvé al **Editor** y creá estos archivos con el botón **+**, copiando el contenido de la carpeta `apps-script/` del repo:

   | Archivo en el editor | Tipo | Archivo del repo |
   |---|---|---|
   | `Logica` | Secuencia de comandos | `Logica.gs` |
   | `Config` | Secuencia de comandos | `Config.gs` |
   | `Resultados` | Secuencia de comandos | `Resultados.gs` |
   | `Preparar` | Secuencia de comandos | `Preparar.gs` |
   | `Api` | Secuencia de comandos | `Api.gs` |
   | `Index` | HTML | `Index.html` |
   | `appsscript.json` | (ya existe) | `appsscript.json` |

   Borrá el contenido de `Código.gs` que viene por defecto, o borrá el archivo.
4. Guardá con **Ctrl + S**.

## 2. Autorizar y probar con los datos 2025

1. En el editor, elegí la función `onOpen` y tocá **Ejecutar**. Aceptá los permisos (Sheets, Drive y servicio web).
2. Volvé al Sheets y recargá la página. Aparece el menú **Inventario**.
3. **Inventario > 1. Preparar inventario**: arma Objetivos y Marbetes con la MB52 cargada (hoy, la de 2025).
4. **Inventario > Pruebas > Simular conteos con datos 2025**: carga los 823 marbetes del año pasado como primer conteo.

## 3. Publicar la app

1. En el editor: **Implementar > Nueva implementación > Tipo: App web**.
2. **Ejecutar como:** Yo. **Quién tiene acceso:** Cualquier usuario.
   Así entran con legajo y PIN desde cualquier celular sin cuenta de Google.
   Si la empresa no permite esa opción, elegí "Cualquier usuario de ventalum.com" (en ese caso cada celular necesita una cuenta de la empresa).
3. Copiá el link. También queda en **Inventario > Link de la app**.
4. Cada vez que cambie el código: **Implementar > Gestionar implementaciones > Editar > Versión: nueva**. El link no cambia.

## 4. Usuarios de prueba

En la pestaña Usuarios todos tienen PIN `1234`. Para probar:

| Legajo | Rol | Qué ve |
|---|---|---|
| 9001 | ANALISTA | Todo |
| 9002 | GERENTE | Dashboard y aprobación |
| 523 | OPERARIO | Contar en ALG2 |

Para probar el rol de líder, cambiá el rol de algún operario a `LIDER` en la pestaña Usuarios.
Antes del 07/12 cambiá los PIN.

## 5. Volver a empezar las pruebas

**Inventario > Pruebas > Borrar conteos, justificaciones y aprobaciones**. Los marbetes y objetivos quedan.

## 6. Para el inventario real

1. Pegar la MB52 actual en **Stock SAP** (mismas columnas).
2. Completar **Usuarios** (líderes y operarios con legajo y PIN) y **Almacenes** (líder de cada uno).
3. **Inventario > 1. Preparar inventario** e imprimir los marbetes desde la app (menú Imprimir marbetes).
4. El 07/12, después del congelamiento, pegar la MB52 final y usar **Inventario > 2. Actualizar stock SAP sin cambiar marbetes**.
5. Al terminar el conteo, poner **Aprobaciones habilitadas = SI** en Config.
6. Con todo aprobado: **Inventario > Generar lista de ajuste SAP**.
