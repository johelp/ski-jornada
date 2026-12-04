# Cambios

Formato: [Keep a Changelog](https://keepachangelog.com/es-ES/1.1.0/). Fechas AAAA-MM-DD.

## 1.6.1 — 02/12/2026

- **Solo prima (0 h):** una clase puede cargarse con 0 horas si lleva al menos una prima (p. ej. una requerida propia cuando da la clase otro colega). Se muestra como «solo prima», no suma horas ni cuenta como día de clase. La importación y la comparativa con el software de reservas siguen exigiendo más de 0 h.
- **Estilo de campos:** los campos de búsqueda (p. ej. «Buscar profesor» en Clases impartidas), URL, contraseña y fecha-hora dentro de tarjetas ahora tienen el mismo estilo que el resto.

## [Sin publicar]

## [1.6.0] — 2026-11-24 · Prácticas de formación y control de horas

### Añadido
- **Prácticas de formación** (módulo apagable): marca «Persona en prácticas» en *Usuarios*. La persona registra fecha, inicio, fin (las **horas se calculan solas**), tipo de clase (Particular, Grupal, Club, Campamento, Chikimotion, Colegio) y profesor/coordinador; administración también puede registrar o corregir. Administración añade titulación, entidad, **horas requeridas** y una **observación**, y descarga la **planilla de control en PDF** (con bloque de firma y sello) para entregarla a la entidad certificadora. Se puede **cerrar la planilla** para que la persona ya no cambie nada. Sin solapes el mismo día. Migración `practicas`; sin dependencias nuevas. Ver `docs/PRACTICAS.md`.
- **Control de horas (Clases → Horas por profesor)** rediseñado: **lista compacta** en lugar de tarjetas, con la fila **desplegable** (el detalle y la revisión se abren justo debajo de cada profesor), opción **«Ocultar sin horas cargadas»** (activa por defecto), buscador y totales del mes.

- **Cargar clase sin hacer scroll:** el formulario del profesor se compactó para verse entero en la pantalla del móvil (día, horas, disciplina y primas en una vista; la nota va plegada) y la lista de clases queda debajo. Las horas rápidas son **2, 3, 4 y 6** (lo habitual); 1 h, media hora y otras cantidades se piden con **Otra**. Al cargar, **confirmación visible**: el botón se pone en verde con «¡Clase cargada!» y arriba aparece «Cargada: … · Deshacer»; el móvil vibra un instante.

### Corregido
- **«No se pudieron cargar las clases» intermitente:** los informes de todo el equipo (y los totales de temporada) lanzaban cientos de consultas a la vez contra SQLite y agotaban las conexiones; ahora se hacen de pocas en pocas. Además, la pantalla de clases del profesor **reintenta sola** ante un fallo de red o del servidor y, si no lo consigue, muestra un aviso fijo con **Reintentar** en lugar de un mensaje que desaparece.
- «Cargando…» en el control de horas antes de recibir los datos (antes decía «sin profesores» un instante).

### Pendiente
- **Bucle en el Inicio de una cuenta de administración al añadir la app a la pantalla de inicio:** no se ha podido reproducir; ver `docs/ROADMAP.md`.

## [1.5.0] — 2026-11-18 · Bonos y giftcards

### Añadido
- **Bonos y giftcards** (módulo apagable): valor prepagado en **euros u horas de clase**, con **código de seguimiento** (`BONO-XXXX-XXXX` / `GIFT-XXXX-XXXX`), titular opcional y **vencimiento opcional** (en meses, en días o en una fecha). Se **consumen** desde la app indicando la reserva ya cargada en el software de reservas; devolución de saldo, edición, anulación y reactivación, con historial por bono, búsqueda por código, filtros por estado, ficha imprimible y CSV. El consumo es atómico (nunca saldo negativo). Tarjeta «Bonos que vencen en 30 días» en el panel, eventos de webhook `bono.emitido` y `bono.consumido` y registro de actividad. Migración `bonos`; sin dependencias nuevas. Ver `docs/BONOS.md`.
- **Landing y documentación actualizadas:** bonos y giftcards, fichaje apagable y marca «pasado a planning» (funciones, casos de uso, preguntas frecuentes, pantalla de ejemplo de bonos).

## [1.4.0] — 2026-11-18 · Fichaje apagable y «pasado a planning»

### Añadido
- **Módulo de fichaje apagable** (*Config → Módulos*): una escuela que solo gestiona clases y primas puede quitar el reloj de fichar, Presencia, Zonas, las correcciones de fichajes y el recordatorio de salida. Desaparecen del menú, del panel y del panel del empleado; los endpoints responden 404 y **no se borra ningún dato**. Los informes siguen disponibles.
- **«Pasado a planning»** en las solicitudes de días libres aprobadas: botón para marcar (y quitar la marca), con fecha, filtro «solo las que faltan» y tarjeta «Aprobadas por pasar a planning» en el panel. La marca se limpia si se cambian las fechas, se reabre o se vuelve a responder. Endpoint `POST /api/admin/solicitudes/:id/planning`; queda en el registro de actividad. Migración `solicitud_en_planning`.

## [1.3.0] — 2026-11-16 · Flota de clientes

### Añadido
- **Flota de clientes** (solo en la instalación del proveedor, con `FLOTA_ON=true` y para la cuenta principal): registro de las instalaciones (nombre, tramo, anillo de actualización, direcciones públicas, proyectos, versión esperada, alta y renovación; **sin secretos**) y comprobación de su estado consultando `/api/salud` y `/api/config` de cada una (al día, desactualizado, caído, versión, commit, latencia, push). Nueva pantalla **Flota** y script `backend/scripts/flota.js` (código de salida 0/1/2, `--json`, `--archivo`). Defensa contra SSRF compartida con los webhooks (`backend/redSegura.js`). Migración `flota_clientes`; sin dependencias nuevas. Ver `docs/FLOTA.md`.
- Documento `docs/MODELO-DE-VENTA.md`: precios por tramos, costes estimados y opciones de gestión centralizada.

### Corregido
- El acceso por contraseña (solo demo y pruebas) devolvía el usuario sin `esPrincipal`, por lo que la cuenta principal no veía las opciones reservadas hasta recargar.

## [1.2.0] — 2026-11-16 · Notificaciones push, landing de venta y manual de despliegue

### Añadido
- **Landing de venta:** botón **Pedir demo** por WhatsApp (menú, inicio y cierre; `VITE_CONTACTO_WHATSAPP` cambia el número y `no` lo oculta), sección **¿Para qué sirve?** (antes/con la app), **8 casos de uso**, preguntas frecuentes y aviso de que esta web es una demo. Con `VITE_MODO_CLIENTE=1` (despliegues de cliente) queda solo de acceso, sin venta ni demo. Menú completo solo en pantallas anchas.
- **Manual de despliegue en producción para clientes nuevos** (`docs/MANUAL-DESPLIEGUE-CLIENTE.md`): paso a paso (secretos, Railway, DNS, Resend, Pages, comprobaciones, equipo, push, seguridad, copias), problemas frecuentes y anexos (hoja del cliente y acta). Plantillas de variables actualizadas.
- **Notificaciones push (Web Push + VAPID):** opt-in por dispositivo desde *Mi perfil*, con guía visual para iPhone y Android, aviso de inicio, prueba y lista de dispositivos. Cada aviso interno se envía también como push; recordatorio de salida y de fin de mes desde el servidor aunque la app esté cerrada. El permiso ya no se pide al entrar. Al cerrar sesión se quita el dispositivo. Claves con `npm run vapid`; ver `docs/NOTIFICACIONES-PUSH.md`. Migración `push_suscripciones`; dependencia `web-push`.

## [1.1.0] — 2026-11-15 · Colaboradores, firma y registro de jornada

### Añadido
- **Indicador de versión:** la app muestra `Versión 1.1.0 · commit · servidor 1.1.0` (menú lateral y «Más») y la landing la muestra en el pie. Si app y servidor no coinciden aparece un botón **Actualizar** que limpia la caché de la PWA. `GET /api/salud` devuelve `version` (semver) y `commit`. Guía en `docs/VERSIONADO.md`.
- **Landing actualizada:** nuevas funciones (registro de jornada con trazabilidad, colaboradores y subcontratas, documentos y firma, módulos a medida), dos pantallas de ejemplo nuevas (firmar un documento y colaboradores) y la versión en el pie.
- **Firma en pantalla estampada en el PDF (opción):** el empleado dibuja su firma, marca que recibió y leyó el documento y el servidor añade al PDF una **página final de constancia** con nombre, fecha y hora, huella SHA-256 del original, la firma y una **nota de alcance** (firma electrónica simple: deja constancia de recepción y visualización, sin el valor de una firma con certificado). Estado `FIRMA_EN_PANTALLA`, etiquetado «Firmado en pantalla (recepción)». No se admite si el PDF ya lleva firma digital (la invalidaría). Se apaga con `FIRMA_PANTALLA_HABILITADA=false`. Texto para el asesor en `docs/legal/TEXTO-FIRMA-EN-PANTALLA.md`. Nueva dependencia `pdf-lib`. Sin migración.
- **«Firmado, sin certificado»:** la firma manuscrita escaneada (PDF sin firma digital) y la firma digital con un **certificado propio** (autofirmado, p. ej. el de Adobe en un clic) se siguen aceptando como firmadas, pero se etiquetan aparte: *Firmado, sin certificado* y *Firmado, sin certificado reconocido*. Solo una firma con certificado emitido por una autoridad figura como *Firma electrónica íntegra*. Nuevo estado `INTEGRA_AUTOFIRMADA`; sin migración.
- **Comprobación de la firma electrónica de los PDF subidos (Autofirma, Fase 0):** el servidor detecta si el PDF lleva firma digital, comprueba que no se modificó desde que se firmó (resumen y firma criptográfica contra la clave del certificado incluido) y guarda el estado (`INTEGRA`, `CON_CAMBIOS`, `NO_COMPROBADA`, `SIN_FIRMA_ELECTRONICA`), la huella SHA-256 y el firmante (sin NIF). Un PDF alterado tras firmarse se rechaza (400). Se aplica a documentos del legajo y a la hoja mensual firmada; administración ve el detalle. Antes, cualquier PDF subido figuraba como firmado. No valida la cadena de confianza del certificado (Fase 3 del plan). Migración `firma_verificada`; sin dependencias nuevas.
- **Plan de integración de Autofirma App** (`docs/PLAN-AUTOFIRMA.md`): fases, requisitos del manual de la AGE, cambios de modelo y riesgos.
- **Editar solicitudes de días libres:** el empleado edita o retira las pendientes; administración corrige cualquier solicitud (también respondidas) o la reabre. Aviso a la otra parte, eventos `solicitud.modificada` y `solicitud.cancelada` y registro de actividad.
- **Exportar a Google Sheets** anotado en el roadmap como opción futura.
- **Datos de demostración en una instancia de pruebas desplegada:** `SEED_DEMO=true` siembra una sola vez al arrancar, con correos reales para las cuentas demo (`SEED_EMAILS`), sin claves de API conocidas ni la clave «ski123» y respetando la configuración de la escuela (`SEED_RESPETAR_CONFIG`).
- **Pantalla de carga de clases del profesor, rediseñada para el móvil:** día con *Hoy / Ayer / Otro día*, horas con botones grandes (≥ 44 px), la última disciplina recordada, botón que explica qué falta, Enter envía, aviso con **Deshacer** tras cargar, aviso de *mes anterior sin confirmar*, navegación de mes con ‹ ›, clases agrupadas por día, confirmación del mes sin diálogos nativos y roles accesibles en los botones.
- **Carga rápida del día** para colaboradores: colaborador, dimos/nos dieron, horas con botones, referencia y Enter; recuerda la última elección y lista lo cargado ese día.
- **Colaboradores y subcontratas:** cuenta de horas con escuelas y autónomos (dadas y recibidas por día, valor hora del trato, saldo en horas y euros, pagos y compensaciones, extracto PDF, estadísticas y aviso en el panel). Portal opcional para el colaborador, que acepta o pide revisar sus horas, sin acceso a nada más. Ver `docs/COLABORADORES.md`.
- **Módulos apagables por administración** (*Config → Módulos*): clases, días libres, documentos, comparativa, integraciones, avisos y colaboradores; se ocultan del menú y del panel, la API responde 404 y los datos se conservan.
- **Registro de jornada con correcciones trazables:** administración añade, modifica o anula fichajes con motivo obligatorio; se conserva el valor original, quién y cuándo (`CorreccionFichaje`); el fichaje anulado no se borra ni cuenta en los informes; el trabajador recibe un aviso; entra en el registro de actividad y en la exportación RGPD.
- **Documentación legal:** `docs/CUMPLIMIENTO-REGISTRO-JORNADA.md` y plantillas en `docs/legal/` (contrato de encargo, información al personal, política interna de fichaje).
- **WhatsApp activable desde la administración:** botón «Generar QR» (Integraciones → WhatsApp) que arranca el servidor Baileys, estado en vivo, desactivar y desvincular; avisos solo a quien los activa en su perfil; cola con pausas y tope diario; la sesión persiste en el volumen.
- **Integraciones:** pestaña *Ideas* con casos de uso, ejemplo de uso de la clave, eventos `solicitud.creada` y `solicitud.respondida`, protección SSRF en webhooks, validación de fechas en solicitudes y textos en español de España.
- **Acceso desde la app instalada:** código de 6 dígitos en el correo y en la pantalla de acceso (HMAC, 5 intentos, límite por email) para entrar sin salir de la app en iPhone.
- **Sesión persistente:** renovación al volver a primer plano, copia en IndexedDB, almacenamiento persistente, y un fallo temporal de la base ya no cierra la sesión (503 en lugar de 401).
- **Panel de administración práctico:** `GET /api/admin/resumen` y nuevo inicio con lo pendiente (solicitudes por estado con aprobación directa, horas por revisar, discrepancias, documentos sin firmar, próximas ausencias, invitados sin entrar).
- **RGPD:** información de privacidad y contrato de encargo aceptables en la app, con constancia versionada.
- **Seed completo** de datos de ejemplo, **auditoría de seguridad**, estimador de **dimensionamiento**, copias diarias comprimidas y manual de implementación y guías de uso.

### Eliminado
- **Firma dibujada (canvas) en Documentos:** subía una imagen que el servidor daba por «documento firmado» sin insertarla en el PDF y sin validez. Se quita la opción; el profesor sube el **PDF firmado** (y el servidor solo acepta PDF para firmar). Los documentos ya firmados con imagen se siguen viendo.

### Corregido
- **Botón «Ver» de Clases (administración):** el detalle se abría debajo de la tabla, fuera de pantalla, y parecía no responder. Ahora lleva hasta él y marca la fila.
- **Lista de empleados desactualizada:** se cargaba solo al iniciar sesión, así que las altas posteriores no aparecían en Usuarios hasta recargar (el panel de inicio sí se refrescaba). Ahora se actualiza al entrar en la pantalla y al volver a la app.
- **Panel de colaboradores:** las horas «pendientes» ya no se presentan como «por aclarar»; solo lo que el colaborador pide revisar. Para colaboradores sin acceso al portal se muestran como «cargadas».
- Textos del profesor en voseo («Elegí», «pedile») y decimales con punto («19.5 h») en la pantalla de clases.
- El seed de demostración fallaba si existían correcciones de fichajes (restricción de clave foránea).
- Cabecera tapada por el reloj y la batería en la app instalada (área segura superior).
- Seguridad: PDF falso servido como HTML, zona horaria de los informes, datos ficticios en el PDF legal, límite compartido en una misma wifi, inyección de fórmulas en CSV, HTML sin escapar en correos, mes/año inválidos (500).

## [1.0.0] — 2026-10-30 · MVP listo para el piloto

### Producto
- **Profesor:** fichaje (QR rotativo, GPS, NFC); carga de clases con disciplina y primas; totales del mes y de la temporada; informe mensual y económico en PDF; confirmación del mes; días libres; exportar mis datos.
- **Administración:** equipo (importar lista, invitaciones, estados, roles); disciplinas, primas y tarifas; revisión de horas (aprobar, discrepancia, corrección, notas por clase); comparativa con el resumen de instructores del sistema de reservas; importación de planning y cotejo por día; integraciones (claves de API, webhooks); informes de jornada; registro de actividad.
- **Acceso:** por invitación y enlace al correo, sin contraseñas y sin registro público; cuenta de administración de empresa; baja con revocación inmediata.
- **App:** PWA a pantalla completa con pantalla de apertura animada, atajos y aviso de instalación; landing con pantallas de ejemplo.

### Operación y seguridad
- Prueba de humo (89 comprobaciones) y CI en GitHub Actions.
- Arranque que se niega a funcionar con configuración insegura; chequeo de salud con base de datos; cierre ordenado; manejo global de errores.
- Copias de seguridad diarias automáticas y descarga manual; cabeceras de seguridad (CSP en modo informe).
- Dependencias sin vulnerabilidades conocidas (`nodemailer` 10, `express` 4.22).
- Plantillas y guía de multi-despliegue; documentación completa en `docs/`.

### Pendiente conocido
Región UE para datos reales, doble verificación de administración, código de 6 dígitos para iPhone, rediseño de algunas pantallas heredadas de administración. Ver `docs/ROADMAP.md` y `docs/CHECKLIST-PRODUCCION.md`.
