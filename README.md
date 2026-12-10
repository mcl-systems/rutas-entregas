# Rutas y Entregas · MCL Logística

App interna para programar las rutas diarias de mensajería, entregas y cobros, cerrar cada entrega, dar seguimiento a los faltantes hasta una resolución validada y auditar todo el proceso. Ventas consulta la programación y recibe un correo cuando se publica o cambia una ruta.

Usa el mismo stack de las otras apps: **la página vive en GitHub Pages, Apps Script es el backend y Google Sheets guarda los datos.** No se paga nada: Gmail, Drive, Sheets, Apps Script y la capa gratuita de Gemini.

## Cómo encaja

```
web/                     ← página (GitHub Pages)
  index.html             ← toda la interfaz
  js/config.js           ← lo único que se edita: URL de la API (y, opcional, el ID de Google)
apps-script/             ← backend (se copia al proyecto de Apps Script del libro de Sheets)
  Code.gs                ← API, acceso con código al correo o con Google, sesiones
  Permisos.gs            ← qué ve y qué puede cambiar cada rol (se valida en el servidor)
  Datos.gs               ← lectura y escritura de las hojas
  Correos.gs             ← avisos a Ventas, recordatorio de cierre, resumen diario a Auditores
  Archivos.gs            ← adjuntos en una carpeta privada de Drive
  Asistente.gs           ← asistente IA con Gemini (capa gratuita, opcional)
  Setup.gs               ← menú de instalación en la hoja
  appsscript.json        ← manifiesto (zona horaria y permisos)
tests/                   ← pruebas del backend, servidor local y prueba de punta a punta
plantillas/              ← plantillas para la carga masiva (clientes, motoristas, usuarios, entregas)
```

Sin `API_URL`, la página abre en **modo demostración** con datos de ejemplo, igual que la demo que ya revisaron.

## Instalación (unos 30 minutos)

### 1. La hoja y el backend
1. Con la cuenta de Google de la empresa que será dueña de los datos, cree un libro nuevo en Google Sheets. Nómbrelo, por ejemplo, **Rutas y Entregas · Datos**.
2. Abra **Extensiones → Apps Script**.
3. En **Configuración del proyecto** (engranaje), active **Mostrar el archivo de manifiesto "appsscript.json"**.
4. Cree un archivo por cada `.gs` de la carpeta `apps-script/` con el mismo nombre, pegue su contenido y reemplace también `appsscript.json`. Guarde.
5. Vuelva a la hoja y recárguela. Aparece el menú **🚚 Rutas y Entregas**.
6. Menú **1. Instalar o reparar hojas**. La primera vez Google pide permisos: acéptelos. Se crean las hojas, los trámites y motivos iniciales, la configuración y la carpeta de adjuntos en Drive.
7. Menú **2. Crear administrador** con su correo y nombre.

### 2. Publicar la API
1. En Apps Script: **Implementar → Nueva implementación → Aplicación web**.
2. **Ejecutar como: Yo**. **Quién tiene acceso: Cualquier usuario**. La app controla el acceso con su lista de usuarios y el código por correo.
3. Copie la URL que termina en `/exec`.

> Cada vez que cambie un archivo `.gs`: **Implementar → Gestionar implementaciones → Editar → Versión: nueva versión**. Así la URL no cambia.

### 3. Publicar la página en GitHub Pages
1. Cree un repositorio y suba esta carpeta completa.
2. Edite `web/js/config.js` y pegue la URL en `API_URL`.
3. En GitHub: **Settings → Pages → Source: GitHub Actions**. Cada `push` a `main` corre las pruebas y publica `web/`.

### 4. Primer ingreso
1. Abra la página, escriba su correo y entre con el código que llega por correo.
2. En **Config**, escriba la lista de correos de Ventas, la razón social de la hoja del motorista y los horarios.
3. En **Catálogos → Usuarios**, dé de alta a Carlos Ramírez (Registrador), a los auditores y a Ventas. También se puede con **Carga masiva** usando `plantillas/usuarios.tsv`.
4. Cargue clientes, motoristas y trámites. Para clientes use `plantillas/Plantilla de clientes.xlsx`: **una fila por dirección**, repitiendo el nombre del cliente en cada una; los días de quedan y pago basta ponerlos en una fila. En **Catálogos → Clientes → Carga masiva** suba el archivo (o pegue las filas), pulse *Validar filas* e *Importar*. Volver a cargar el mismo archivo no duplica direcciones: solo agrega las nuevas y actualiza días y horarios. El resto de plantillas (`.tsv`) se abren en Excel y se pegan igual.
5. En la hoja: menú **3. Activar recordatorios y resumen diario**.

## Opcional

### Acceso de Ventas por dominio
En **Config → Acceso**, active **Alta automática de Ventas por dominio** y escriba el dominio (por ejemplo `mcl.com.sv`). Cualquier correo de ese dominio entra como Ventas, con solo consulta, sin alta previa. Queda en la bitácora y se puede desactivar a la persona después.

### Entrar con Google (cuenta de la empresa)
Como el correo de MCL es de Google Workspace, este es el ingreso recomendado: un clic, sin código. Se hace una sola vez, con una cuenta @mcl.com.sv, y es gratis.
1. Entre a <https://console.cloud.google.com> y cree un proyecto (por ejemplo «Rutas y Entregas»). No necesita facturación.
2. **APIs y servicios → Pantalla de consentimiento de OAuth**: elija tipo de usuario **Interno**. Así solo pueden entrar cuentas de MCL; Google rechaza cualquier otra antes de llegar a la app. Ponga el nombre de la app y su correo de contacto.
3. **APIs y servicios → Credenciales → Crear credenciales → ID de cliente de OAuth**, tipo *Aplicación web*. En **Orígenes de JavaScript autorizados** agregue la dirección de la página (por ejemplo `https://usuario.github.io`). No hace falta URI de redirección.
4. Copie el ID (termina en `.apps.googleusercontent.com`) y péguelo en `GOOGLE_CLIENT_ID` de `web/js/config.js` y en la propiedad del script `GOOGLE_CLIENT_ID` (Apps Script → Configuración del proyecto → Propiedades del script).
5. En la app, **Config → Acceso**, active **Permitir entrar con cuenta de Google** y escriba el dominio `mcl.com.sv`.

Aun con Google, solo entran las personas dadas de alta en **Catálogos → Usuarios** (o Ventas por dominio, si está activo). El código por correo queda como respaldo.

### Asistente IA con Gemini (capa gratuita)
1. Saque una clave gratuita en <https://aistudio.google.com/apikey>, en un proyecto **sin facturación**.
2. Guárdela en la propiedad del script `GEMINI_API_KEY`.
3. Opcional: `GEMINI_MODEL` (por defecto `gemini-2.5-flash`) y `GEMINI_MODEL_RESPALDO` (por defecto `gemini-2.5-flash-lite`).

Sin clave, el asistente no aparece y el resto funciona igual. En la capa gratuita, Google puede usar lo que recibe para mejorar sus productos. Por eso, antes de enviar nada, los nombres de clientes y personas se cambian por códigos (CLIENTE_07, PERSONA_03) y se restauran solo en la respuesta. Montos, fechas y números de documento sí se envían. El límite por persona se ajusta con `IA_LIMITE_POR_HORA` en la hoja Config (20 por defecto).

## Marca MCL

La app usa la línea gráfica de la hoja membretada: azul marino `#043754`, azul MCL `#1d6094`, verde lima `#c5f70c` de acento, verde olivo `#748b17` y la letra Century Gothic (viene con Office; si un equipo no la tiene, usa Archivo).
**Logo:** guarde el logo como `web/img/logo-mcl.png` (fondo transparente, unos 300 px de ancho) y súbalo al repositorio. Si el archivo no está, la app dibuja «MCL LOGÍSTICA» con texto.

## Visitas y reprogramaciones

- **Regresos del mismo día:** al registrar una entrega como Completada se indica si fue a la primera o cuántas veces se regresó antes. Cada regreso guarda fecha, hora, motivo (siempre obligatorio), comentario y responsable (obligatorios desde la visita que indique Config → `visitasComentario`, por defecto la 2.ª). Se guardan en la columna `visitas` de Entregas.
- **Otro día:** los parciales y no realizados sin resolución aparecen en la bandeja **Por reprogramar** de la vista Día. «Agregar a ruta» crea la siguiente visita enlazada (`origenId`). Al agregar una entrega a mano, si el cliente o el documento tiene un faltante pendiente, la app sugiere enlazarla.
- **Cierre del caso:** cuando se completa la última visita, los faltantes anteriores sin resolución reciben una resolución «Reprogramada» automática, que igual pasa por la validación del Auditor.
- **Automático (opcional):** Config → `autoReprog` (apagado por defecto). Encendido, al crear la ruta de un motorista (o al cerrar la del día anterior) sus faltantes pendientes se agregan solos como nueva visita.
- **Auditoría:** % de entregas a la primera, visitas promedio, completadas otro día y días hasta completar, motivos de regreso, desglose por motorista, trámite y cliente, alertas («3 o más visitas», «Faltante sin reprogramar ni resolver», «Reprogramación con documento o cliente distinto») y hoja **Visitas** en el informe de Excel.
- **Si ya tenía la app instalada:** ejecute *Instalar o reparar hojas* desde el menú 🚚 de la hoja para que se agregue la columna `visitas`.

## Seguridad y control
- **Permisos en el servidor:** cada guardado se valida en Apps Script según el rol, aunque alguien manipule la página. Ventas no recibe resultados, responsables, resoluciones ni montos (salvo que Config lo permita).
- **Segregación de funciones:** nadie valida una resolución que registró, y las de $1,000 o más (configurable) necesitan dos auditores distintos. El autor y la hora de resoluciones, validaciones, hallazgos y revisiones los pone el servidor, no la página.
- **Bitácora:** cada inicio de sesión, cambio y validación queda en la hoja **Bitacora**. Los registros de catálogos se desactivan, no se borran. Solo se borran entregas sin resultado y rutas en borrador.
- **Adjuntos:** quedan en una carpeta privada de Drive, sin enlace público. La API revisa el rol antes de entregar cada archivo.
- **Sesiones:** duran 6 horas y se renuevan con el uso. Desactivar a un usuario corta su acceso de inmediato.
- **Varios usuarios a la vez:** cada fila guarda el último cambio. La página se actualiza sola cada 90 segundos cuando no hay cambios pendientes.

## Límites de las cuentas gratuitas
- **Correos:** una cuenta Gmail gratuita envía hasta unos 100 destinatarios al día; Google Workspace, unos 1,500. Si la lista de Ventas es grande, conviene usar un grupo de correo como único destinatario.
- **Apps Script:** cada solicitud tiene un máximo de 6 minutos. Para el volumen esperado, de decenas de entregas al día, sobra.
- **Gemini gratuito:** tiene límites de solicitudes por minuto y por día. Si se agotan, el asistente avisa y se pausa hasta el día siguiente.
- **Drive:** los adjuntos ocupan el espacio de la cuenta dueña (15 GB en cuentas gratuitas). Cada archivo puede pesar hasta 8 MB.

## Desarrollo y pruebas
- `npm test`: 12 pruebas del backend con un simulador de Google (acceso, alta por dominio, permisos por rol, segregación y doble validación, borrados, auditoría, adjuntos, correos programados y asistente).
- `npm run dev`: servidor local en <http://localhost:8787> con el backend real sobre el simulador y usuarios de prueba (admin@, carlos@, armando@, sofia@ y ventas@mcl.com.sv). Los códigos de acceso se ven en <http://localhost:8787/__correos>.
- `python3 tests/e2e.py`, con el servidor local corriendo y Playwright instalado: recorre la página real contra el backend. Inicia sesión, arma y publica una ruta con un adjunto, registra un faltante, lo resuelve, hace la doble validación con dos auditores, registra un hallazgo, entra como Ventas y prueba el alta por dominio.
