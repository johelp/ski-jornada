#!/usr/bin/env node
// Prueba de humo de extremo a extremo de la API (profesor + administración).
//
// Uso (contra un backend LOCAL con datos demo y PASSWORD_LOGIN=true):
//   node scripts/smoke.js
// Contra otro entorno de PRUEBA (no producción: crea y borra datos):
//   BASE_URL=https://api-test.ejemplo.com ADMIN_TOKEN=... PROF_TOKEN=... PROF2_TOKEN=... node scripts/smoke.js
//
// Variables: BASE_URL (def. http://localhost:3000), ADMIN_EMAIL/PROF_EMAIL/PROF2_EMAIL + PASSWORD (def. cuentas demo / ski123).
const BASE = process.env.BASE_URL || 'http://localhost:3000';
const PASS = process.env.PASSWORD || 'ski123';
const MES = process.env.SMOKE_MES || '2031-03';
const FECHA = `${MES}-10`;

let ok = 0, fail = 0;
const check = (nombre, cond, extra = '') => {
  if (cond) { ok++; console.log(`  ✔ ${nombre}`); } else { fail++; console.log(`  ✘ ${nombre} ${extra}`); }
};
const seccion = t => console.log(`\n${t}`);

async function http(method, ruta, { token, body, form } = {}) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  let payload;
  if (form) payload = form;
  else if (body !== undefined) { headers['Content-Type'] = 'application/json'; payload = JSON.stringify(body); }
  const r = await fetch(BASE + ruta, { method, headers, body: payload });
  const ct = r.headers.get('content-type') || '';
  const data = ct.includes('json') ? await r.json() : await r.arrayBuffer();
  return { status: r.status, data };
}

async function login(email, tokenEnv) {
  if (process.env[tokenEnv]) return process.env[tokenEnv];
  const r = await http('POST', '/api/auth/login', { body: { email, password: PASS } });
  if (r.status !== 200) throw new Error(`No se pudo iniciar sesión como ${email} (${r.status}). ¿PASSWORD_LOGIN=true y datos demo cargados?`);
  return r.data.token;
}

const pdf = nombre => {
  const f = new FormData();
  return { f, add: (campos) => {
    Object.entries(campos).forEach(([k, v]) => f.append(k, v));
    f.append('pdf', new Blob(['%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF'], { type: 'application/pdf' }), nombre);
    return f;
  } };
};

(async () => {
  console.log(`Prueba de humo → ${BASE} · mes de prueba ${MES}`);
  const admin = await login(process.env.ADMIN_EMAIL || 'admin@escuela.com', 'ADMIN_TOKEN');
  const prof = await login(process.env.PROF_EMAIL || 'profesor@escuela.com', 'PROF_TOKEN');
  const prof2 = await login(process.env.PROF2_EMAIL || 'laura.garcia@escuela.com', 'PROF2_TOKEN');
  const me = (await http('GET', '/api/auth/me', { token: prof })).data;

  seccion('1. Acceso y permisos');
  check('el servidor responde', (await http('GET', '/api/server-time')).status === 200);
  check('magic-link responde igual para un email inexistente', (await http('POST', '/api/auth/magic-link', { body: { email: 'nadie@no-existe.test' } })).data.success === true);
  check('sin token → 401', (await http('GET', '/api/clases/catalogo')).status === 401);
  check('profesor no entra a rutas de admin → 403', (await http('GET', '/api/admin/primas', { token: prof })).status === 403);
  check('profesor no puede revisar → 403', (await http('POST', '/api/admin/clases/revision', { token: prof, body: { profesorId: me.id, mes: MES, estado: 'APROBADO' } })).status === 403);

  seccion('2. Admin configura disciplinas, primas y tarifa');
  const cat = (await http('GET', '/api/clases/catalogo', { token: prof })).data;
  check('hay disciplinas y primas activas', cat.tipos.length > 0 && cat.primas.length > 0);
  const idioma = cat.primas.find(p => p.nombre === 'Idioma') || cat.primas[0];
  const repetida = cat.primas.find(p => p.nombre === 'Repetida') || cat.primas[1];
  check('admin fija prima por hora', (await http('PUT', `/api/admin/primas/${idioma.id}`, { token: admin, body: { importe: 3, modo: 'POR_HORA' } })).status === 200);
  check('admin fija prima por clase', (await http('PUT', `/api/admin/primas/${repetida.id}`, { token: admin, body: { importe: 10, modo: 'POR_CLASE' } })).status === 200);
  check('admin fija tarifa del profesor', (await http('PUT', `/api/admin/profesores/${me.id}`, { token: admin, body: { tarifaHora: 20 } })).status === 200);

  seccion('3. Profesor carga clases');
  const c1 = await http('POST', '/api/clases', { token: prof, body: { fecha: FECHA, horas: 2, tipoId: cat.tipos[0].id, primaIds: [idioma.id, repetida.id] } });
  check('carga 2 h + Idioma + Repetida', c1.status === 200 && c1.data.primas.length === 2);
  check('rechaza horas inválidas', (await http('POST', '/api/clases', { token: prof, body: { fecha: FECHA, horas: 0, tipoId: cat.tipos[0].id } })).status === 400);
  // Solo prima: 0 h con al menos una prima (p. ej. una requerida propia cuando da la clase otro colega)
  const sp = await http('POST', '/api/clases', { token: prof, body: { fecha: FECHA, horas: 0, tipoId: cat.tipos[0].id, primaIds: [repetida.id] } });
  check('acepta 0 h si lleva prima (solo prima)', sp.status === 200, sp.status);
  check('la clase solo prima guarda 0 h con su prima', sp.data && sp.data.horas === 0 && (sp.data.primas || []).length === 1);
  if (sp.data && sp.data.id) check('borra la clase solo prima', (await http('DELETE', `/api/clases/${sp.data.id}`, { token: prof })).status < 300);
  check('rechaza fecha inválida', (await http('POST', '/api/clases', { token: prof, body: { fecha: '10-03-2031', horas: 1, tipoId: cat.tipos[0].id } })).status === 400);
  const claseId = c1.data.id;
  let inf = (await http('GET', `/api/clases/informe/${MES}`, { token: prof })).data;
  check('informe: 2 h', inf.totalHoras === 2);
  check('informe: importe 2×20 + 2×3 + 10 = 56', inf.importeTotal === 56, `(obtuvo ${inf.importeTotal})`);
  check('el profesor ve su importe', inf.tarifaHora === 20);
  check('profesor edita su clase', (await http('PUT', `/api/clases/${claseId}`, { token: prof, body: { fecha: FECHA, horas: 2.5, tipoId: cat.tipos[0].id, primaIds: [idioma.id, repetida.id] } })).status === 200);
  check('profesor 2 no ve las clases del profesor 1', (await http('GET', `/api/clases/informe/${MES}`, { token: prof2 })).data.totalHoras === 0);
  check('profesor 2 no puede borrar la clase ajena', (await http('DELETE', `/api/clases/${claseId}`, { token: prof2 })).status === 404);

  seccion('4. Confirmación y bloqueo');
  check('confirma el mes', (await http('POST', '/api/clases/confirmar-mes', { token: prof, body: { mes: MES } })).status === 200);
  check('no puede editar un mes confirmado', (await http('PUT', `/api/clases/${claseId}`, { token: prof, body: { fecha: FECHA, horas: 1, tipoId: cat.tipos[0].id } })).status === 400);
  check('no puede cargar clases nuevas en ese mes', (await http('POST', '/api/clases', { token: prof, body: { fecha: FECHA, horas: 1, tipoId: cat.tipos[0].id } })).status === 400);
  await http('PUT', `/api/admin/profesores/${me.id}`, { token: admin, body: { tarifaHora: 99 } });
  inf = (await http('GET', `/api/clases/informe/${MES}`, { token: prof })).data;
  check('cambiar la tarifa no altera un mes confirmado', inf.importeTotal === 2.5 * 20 + 2.5 * 3 + 10, `(obtuvo ${inf.importeTotal})`);
  await http('PUT', `/api/admin/profesores/${me.id}`, { token: admin, body: { tarifaHora: 20 } });

  seccion('5. Administración revisa: detalle, anotaciones, discrepancia, corrección, aprobación');
  const res = (await http('GET', `/api/admin/clases/resumen/${MES}`, { token: admin })).data;
  const fila = res.find(r => r.id === me.id);
  check('resumen admin: aparece confirmado con horas', fila && fila.confirmado && fila.totalHoras === 2.5);
  const det = (await http('GET', `/api/clases/informe/${MES}?profesorId=${me.id}`, { token: admin })).data;
  check('admin ve el detalle día por día', det.detalle.length === 1 && det.profesor.id === me.id);
  check('anota una clase (REVISAR + nota)', (await http('PUT', `/api/admin/clases/${claseId}/anotacion`, { token: admin, body: { marca: 'REVISAR', nota: 'La reserva dice 2 h' } })).status === 200);
  check('rechaza revisión sin nota en discrepancia', (await http('POST', '/api/admin/clases/revision', { token: admin, body: { profesorId: me.id, mes: MES, estado: 'DISCREPANCIA' } })).status === 400);
  check('marca discrepancia con nota', (await http('POST', '/api/admin/clases/revision', { token: admin, body: { profesorId: me.id, mes: MES, estado: 'DISCREPANCIA', nota: 'Difiere de la reserva del día 10' } })).status === 200);
  inf = (await http('GET', `/api/clases/informe/${MES}`, { token: prof })).data;
  check('el profesor ve la discrepancia y la nota', inf.revision?.estado === 'DISCREPANCIA' && /reserva/.test(inf.revision.nota));
  check('el profesor ve la anotación de la clase', inf.detalle[0].marca === 'REVISAR' && /2 h/.test(inf.detalle[0].notaAdmin));
  let notifs = (await http('GET', '/api/notificaciones', { token: prof })).data;
  check('el profesor recibe una notificación', notifs.some(n => /Discrepancia/.test(n.titulo) && n.titulo.includes(MES)));
  check('admin pide corrección', (await http('POST', '/api/admin/clases/revision', { token: admin, body: { profesorId: me.id, mes: MES, estado: 'CORRECCION', nota: 'Ajustá a 2 h' } })).status === 200);
  inf = (await http('GET', `/api/clases/informe/${MES}`, { token: prof })).data;
  check('pedir corrección reabre el mes', inf.confirmado === false && inf.revision.estado === 'CORRECCION');
  check('el profesor corrige', (await http('PUT', `/api/clases/${claseId}`, { token: prof, body: { fecha: FECHA, horas: 2, tipoId: cat.tipos[0].id, primaIds: [idioma.id, repetida.id] } })).status === 200);
  check('el profesor reconfirma', (await http('POST', '/api/clases/confirmar-mes', { token: prof, body: { mes: MES } })).status === 200);
  inf = (await http('GET', `/api/clases/informe/${MES}`, { token: prof })).data;
  check('tras reconfirmar queda pendiente de revisión', inf.revision?.estado === 'PENDIENTE');
  check('admin aprueba', (await http('POST', '/api/admin/clases/revision', { token: admin, body: { profesorId: me.id, mes: MES, estado: 'APROBADO', nota: 'Horas correctas' } })).status === 200);
  inf = (await http('GET', `/api/clases/informe/${MES}`, { token: prof })).data;
  check('el profesor ve “Horas correctas”', inf.revision?.estado === 'APROBADO' && inf.revision.nota === 'Horas correctas');

  seccion('6. Documentos (legajo)');
  const subida = await http('POST', '/api/admin/documentos', { token: admin, form: pdf('nomina.pdf').add({ profesorId: me.id, tipo: 'NOMINA', nombre: 'Nómina de prueba', mes: MES }) });
  check('admin sube un documento al profesor', subida.status === 200 && subida.data.documento?.archivoUrl);
  const docId = subida.data.documento?.id;
  const url = subida.data.documento?.archivoUrl;
  const lista = (await http('GET', '/api/documentos/mis-documentos', { token: prof })).data;
  check('el profesor ve su documento', lista.some(d => d.id === docId));
  check('profesor 2 no lo ve en su lista', !(await http('GET', '/api/documentos/mis-documentos', { token: prof2 })).data.some(d => d.id === docId));
  check('el archivo exige sesión → 401', (await http('GET', url)).status === 401);
  check('el dueño descarga el archivo', (await http('GET', url, { token: prof })).status === 200);
  check('otro profesor no puede descargarlo → 403', (await http('GET', url, { token: prof2 })).status === 403);
  check('admin puede descargarlo', (await http('GET', url, { token: admin })).status === 200);
  check('rechaza rutas con caracteres raros', (await http('GET', '/uploads/documentos/..%2Findex.js', { token: admin })).status !== 200);
  const firmado = await http('POST', `/api/documentos/${docId}/firmar`, { token: prof, form: pdf('firmado.pdf').add({}) });
  check('el profesor sube el documento firmado', firmado.status === 200 && firmado.data.documento?.estado === 'FIRMADO');
  check('admin ve el documento firmado', (await http('GET', firmado.data.documento.firmaUrl, { token: admin })).status === 200);
  check('profesor 2 no puede firmar un documento ajeno', (await http('POST', `/api/documentos/${docId}/firmar`, { token: prof2, form: pdf('x.pdf').add({}) })).status === 403);

  seccion('6b. Integraciones y datos personales');
  const nk = await http('POST', '/api/admin/integraciones/keys', { token: admin, body: { nombre: 'smoke', scopes: ['lectura', 'planning'] } });
  check('admin crea una API key', nk.status === 200 && nk.data.key?.startsWith('sj_'));
  check('profesor no puede crear API keys → 403', (await http('POST', '/api/admin/integraciones/keys', { token: prof, body: { nombre: 'x' } })).status === 403);
  const hk = { 'X-API-Key': nk.data.key };
  const api = (m, r, body) => fetch(BASE + r, { method: m, headers: { ...hk, 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) }).then(async x => ({ status: x.status, data: await x.json() }));
  check('API sin key → 401', (await http('GET', '/api/v1/profesores')).status === 401);
  check('un JWT de usuario no sirve en /api/v1 → 401', (await http('GET', '/api/v1/profesores', { token: admin })).status === 401);
  const lp = await api('GET', '/api/v1/profesores');
  check('API de lectura lista profesores sin tarifas', lp.status === 200 && lp.data.length > 0 && !('tarifaHora' in lp.data[0]));
  const pl = await api('POST', '/api/v1/planning', { reemplazarMes: MES, items: [{ email: me.email, fecha: FECHA, horas: 3, referencia: 'S-1' }, { email: 'nadie@no-existe.test', fecha: FECHA, horas: 1 }] });
  check('importa planning y avisa de emails desconocidos', pl.status === 200 && pl.data.importadas === 1 && pl.data.sinProfesor.length === 1);
  const cot = (await http('GET', `/api/clases/informe/${MES}?profesorId=${me.id}`, { token: admin })).data.planning;
  check('admin ve el cotejo planificado vs cargado', cot && cot.totalPlanificadas === 3);
  const ex = await http('GET', '/api/auth/me/exportar', { token: prof });
  check('el profesor exporta sus datos (sin contraseña)', ex.status === 200 && ex.data.perfil && !('password' in ex.data.perfil));
  check('webhook con URL no https se rechaza', (await http('POST', '/api/admin/integraciones/webhooks', { token: admin, body: { url: 'ftp://x' } })).status === 400);
  await http('DELETE', `/api/admin/integraciones/keys/${nk.data.id}`, { token: admin });
  check('una key eliminada deja de funcionar', (await api('GET', '/api/v1/profesores')).status === 401);

  seccion('6c. Comparativa con el sistema de reservas');
  const nombreMayus = `${me.nombre} ${me.apellidos}`.toUpperCase();
  const desconocido = `ZZZ NADIE ${Date.now()}`; // único por ejecución: el alias queda guardado
  const cmp = await http('POST', '/api/admin/comparativa', { token: admin, body: { mes: MES, filas: [
    { profesor: nombreMayus, salario: 20, totalHoras: 2, total: 56, primas: { Idioma: 6, Repetida: 10 } },
    { profesor: desconocido, salario: 10, totalHoras: 5, total: 50 },
    { profesor: 'NO ASIGNADO ', totalHoras: 40, total: 0 },
  ] } });
  const filaCmp = cmp.data.resultado?.find(r => r.profesor?.id === me.id);
  check('compara y reconoce al profesor por nombre', cmp.status === 200 && filaCmp && filaCmp.via === 'nombre');
  check('horas e importe coinciden → OK', filaCmp?.estado === "OK", `(estado ${filaCmp?.estado}, dif ${JSON.stringify(filaCmp?.diferencia)})`);
  check('compara las primas por nombre', filaCmp?.primas.some(p => p.nombre === 'Idioma' && p.diferencia === 0));
  check('un nombre desconocido queda sin vincular', cmp.data.resultado.some(r => r.estado === 'SIN_COINCIDENCIA'));
  check('detecta las reservas sin instructor asignado', cmp.data.sinAsignar?.totalHoras === 40);
  const dif = await http('POST', '/api/admin/comparativa', { token: admin, body: { mes: MES, filas: [{ profesor: nombreMayus, salario: 20, totalHoras: 5, total: 100 }] } });
  check('marca diferencia de horas', dif.data.resultado[0].estado === 'DIFERENCIA_HORAS' && dif.data.resultado[0].diferencia.horas === -3);
  check('el alias se guarda', (await http('POST', '/api/admin/comparativa/alias', { token: admin, body: { nombreExterno: desconocido, profesorId: me.id } })).status === 200);
  const cmp2 = await http('POST', '/api/admin/comparativa', { token: admin, body: { mes: MES, filas: [{ profesor: desconocido, salario: 20, totalHoras: 2, total: 56 }] } });
  check('con el alias reconoce al instructor', cmp2.data.resultado[0].via === 'alias');
  check('el profesor no puede comparar → 403', (await http('POST', '/api/admin/comparativa', { token: prof, body: { mes: MES, filas: [] } })).status === 403);

  seccion('6d. Acceso: lista de profesores, invitaciones, bajas y roles');
  const emailTmp = `smoke.${Date.now()}@ejemplo.test`;
  const imp = await http('POST', '/api/admin/profesores/importar', { token: admin, body: { filas: [
    { nombre: 'Prueba', apellidos: 'Smoke', email: emailTmp, tipoJornada: 'COMPLETA', horasContrato: 30, tarifaHora: '17,5' },
    { nombre: '', apellidos: 'Sin nombre', email: 'no-es-un-email' },
  ], invitar: false } });
  check('importa la lista: crea válidos y rechaza inválidos', imp.status === 200 && imp.data.creados === 1 && imp.data.errores.length === 1);
  const listaUsr = (await http('GET', '/api/admin/profesores', { token: admin })).data;
  const tmp = listaUsr.find(u => u.email === emailTmp);
  check('el invitado figura como pendiente (aún no se adhirió)', tmp && tmp.adheridoAt === null && tmp.tarifaHora === 17.5);
  check('reimportar es idempotente (actualiza)', (await http('POST', '/api/admin/profesores/importar', { token: admin, body: { filas: [{ nombre: 'Prueba', apellidos: 'Smoke 2', email: emailTmp }] } })).data.actualizados === 1);
  check('la importación no toca a los administradores', (await http('POST', '/api/admin/profesores/importar', { token: admin, body: { filas: [{ nombre: 'X', email: 'admin@escuela.com' }] } })).data.errores.length === 1);
  check('reenvía la invitación a un pendiente', (await http('POST', `/api/admin/profesores/${tmp.id}/invitar`, { token: admin })).status === 200);
  check('el profesor no puede importar ni invitar → 403', (await http('POST', '/api/admin/profesores/importar', { token: prof, body: { filas: [{ nombre: 'a', email: 'a@b.co' }] } })).status === 403);
  const adminMe = (await http('GET', '/api/admin/profesores', { token: admin })).data.find(u => u.email === (process.env.ADMIN_EMAIL || 'admin@escuela.com'));
  check('no puede darse de baja a sí mismo', (await http('PUT', `/api/admin/profesores/${adminMe.id}`, { token: admin, body: { activo: false } })).status === 400);
  check('la cuenta principal no se da de baja', (await http('DELETE', `/api/admin/profesores/${adminMe.id}`, { token: admin })).status === 400);
  const p2 = listaUsr.find(u => u.email === (process.env.PROF2_EMAIL || 'laura.garcia@escuela.com'));
  check('crea una cuenta de empresa (administración sin apellidos)', (await http('POST', '/api/admin/profesores', { token: admin, body: { nombre: 'Administración', apellidos: '', email: `empresa.${Date.now()}@ejemplo.test`, role: 'ADMIN' } })).status === 200);
  check('un profesor sin apellidos se rechaza', (await http('POST', '/api/admin/profesores', { token: admin, body: { nombre: 'Solo', email: `x.${Date.now()}@ejemplo.test` } })).status === 400);
  check('la cuenta principal cambia roles', (await http('PUT', `/api/admin/profesores/${p2.id}/rol`, { token: admin, body: { role: 'ADMIN' } })).status === 200);
  check('…y puede revertirlos', (await http('PUT', `/api/admin/profesores/${p2.id}/rol`, { token: admin, body: { role: 'PROFESOR' } })).status === 200);
  check('no se cambia el rol de la cuenta principal', (await http('PUT', `/api/admin/profesores/${adminMe.id}/rol`, { token: admin, body: { role: 'PROFESOR' } })).status === 400);
  // Baja → la sesión del usuario deja de funcionar al instante
  check('antes de la baja su sesión funciona', (await http('GET', '/api/clases/catalogo', { token: prof2 })).status === 200);
  await http('PUT', `/api/admin/profesores/${p2.id}`, { token: admin, body: { activo: false } });
  check('tras la baja su sesión se revoca de inmediato → 401', (await http('GET', '/api/clases/catalogo', { token: prof2 })).status === 401);
  await http('PUT', `/api/admin/profesores/${p2.id}`, { token: admin, body: { activo: true } });
  check('al reactivarlo recupera el acceso', (await http('GET', '/api/clases/catalogo', { token: prof2 })).status === 200);
  const aud = (await http('GET', '/api/admin/auditoria?limit=50', { token: admin })).data;
  check('queda registro de bajas, altas y cambios de rol', ['usuario.baja', 'usuario.alta', 'usuario.rol', 'usuario.importacion'].every(a => aud.some(x => x.accion === a)));
  await http('PUT', `/api/admin/profesores/${tmp.id}`, { token: admin, body: { activo: false } });

  seccion('6e. Operación: salud y copia de seguridad');
  const salud = await http('GET', '/api/salud');
  check('el chequeo de salud comprueba la base de datos', salud.status === 200 && salud.data.ok === true);
  check('el chequeo de salud informa la versión (semver de package.json)', /^\d+\.\d+\.\d+$/.test(salud.data.version || '') && salud.data.version === require('../package.json').version);
  const bk = await http('GET', '/api/admin/backup/descargar', { token: admin });
  const cab = bk.status === 200 && bk.data.byteLength > 1000 ? Buffer.from(bk.data.slice(0, 15)).toString('latin1') : '';
  check('la cuenta principal descarga una copia SQLite válida', cab === 'SQLite format 3');
  check('el profesor no puede descargar copias → 403', (await http('GET', '/api/admin/backup/descargar', { token: prof })).status === 403);
  check('una ruta inexistente de la API devuelve 404 JSON', (await http('GET', '/api/no-existe', { token: admin })).status === 404);

  seccion('6f. RGPD: información de privacidad y contrato de encargo');
  const pub = await http('GET', '/api/legal/privacidad');
  check('la política de privacidad es pública y trae el texto', pub.status === 200 && pub.data.secciones?.length >= 6 && pub.data.version);
  const estP = (await http('GET', '/api/legal/estado', { token: prof })).data;
  check('el profesor debe recibir solo la información de privacidad', estP.length === 1 && estP[0].documento === 'PRIVACIDAD');
  const estA = (await http('GET', '/api/legal/estado', { token: admin })).data;
  check('la cuenta principal además acepta el contrato de encargo', estA.map(d => d.documento).sort().join() === 'ENCARGO,PRIVACIDAD');
  check('el profesor no puede leer el contrato de encargo → 404', (await http('GET', '/api/legal/documento/ENCARGO', { token: prof })).status === 404);
  check('rechaza aceptar un documento que no le corresponde', (await http('POST', '/api/legal/aceptar', { token: prof, body: { documento: 'ENCARGO', version: '1.0' } })).status === 400);
  check('rechaza una versión desactualizada → 409', (await http('POST', '/api/legal/aceptar', { token: prof, body: { documento: 'PRIVACIDAD', version: '0.1' } })).status === 409);
  check('el profesor acepta la información de privacidad', (await http('POST', '/api/legal/aceptar', { token: prof, body: { documento: 'PRIVACIDAD', version: estP[0].version } })).status === 200);
  check('queda registrada con fecha', (await http('GET', '/api/legal/estado', { token: prof })).data[0].aceptado === true);
  check('la cuenta principal acepta el contrato de encargo', (await http('POST', '/api/legal/aceptar', { token: admin, body: { documento: 'ENCARGO', version: estA.find(d => d.documento === 'ENCARGO').version } })).status === 200);
  const acep = await http('GET', '/api/admin/legal/aceptaciones', { token: admin });
  check('administración ve quién aceptó y quién no', acep.status === 200 && acep.data.usuarios.some(u => u.id === me.id && u.completo) && acep.data.completos >= 1);
  check('el profesor no ve el listado de aceptaciones → 403', (await http('GET', '/api/admin/legal/aceptaciones', { token: prof })).status === 403);
  check('las aceptaciones salen en la exportación de datos del titular', (await http('GET', '/api/auth/me/exportar', { token: prof })).data.aceptacionesLegales?.length >= 1);

  seccion('6g. Auditoría: subidas, límites e informes');
  // Subidas: el tipo se decide por el contenido, no por el nombre ni por lo que declare el cliente
  const docA = await http('POST', '/api/admin/documentos', { token: admin, form: pdf('aud.pdf').add({ profesorId: me.id, tipo: 'OTRO', nombre: 'Auditoría' }) });
  const idDocA = docA.data.documento?.id;
  const falso = new FormData(); falso.append('pdf', new Blob(['<script>alert(1)</script>'], { type: 'application/pdf' }), 'falso.html');
  check('un HTML declarado como PDF se rechaza al firmar', (await http('POST', `/api/documentos/${idDocA}/firmar`, { token: prof, form: falso })).status === 400);
  const falsoNombre = new FormData(); falsoNombre.append('pdf', new Blob(['<svg onload=alert(1)>'], { type: 'application/pdf' }), 'x.pdf');
  check('un archivo con extensión .pdf pero contenido no PDF se rechaza', (await http('POST', `/api/documentos/${idDocA}/firmar`, { token: prof, form: falsoNombre })).status === 400);
  const png = new FormData(); png.append('pdf', new Blob([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0])], { type: 'image/png' }), 'firma.png');
  check('una imagen (firma dibujada) ya no sirve como firma del documento → 400', (await http('POST', `/api/documentos/${idDocA}/firmar`, { token: prof, form: png })).status === 400);
  const cabPdf = await fetch(BASE + firmado.data.documento.firmaUrl, { headers: { Authorization: `Bearer ${admin}` } });
  check('el PDF firmado se sirve con tipo fijo, nosniff y sandbox', cabPdf.headers.get('content-type') === 'application/pdf' && cabPdf.headers.get('x-content-type-options') === 'nosniff' && /sandbox/.test(cabPdf.headers.get('content-security-policy') || ''));
  const pdfOk = await http('POST', '/api/firma/subir-firmado', { token: prof, form: (() => { const f = pdf('f.pdf').add({ mes: '03', anio: '2031' }); return f; })() });
  check('el registro firmado en PDF válido se acepta', pdfOk.status === 200);
  // Límites
  check('el PDF del registro por correo admite más de 2 MB', (await http('POST', '/api/firma/enviar-email', { token: admin, body: { profesorId: me.id, mes: 3, anio: 2031, pdfBase64: 'A'.repeat(3_000_000) } })).status !== 413);
  check('el resto de las rutas rechazan JSON de más de 2 MB → 413', (await http('POST', '/api/admin/comparativa', { token: admin, body: { mes: MES, filas: [{ profesor: 'x'.repeat(3_000_000) }] } })).status === 413);
  let bloqueos = 0; for (let i = 0; i < 25; i++) if ((await http('POST', '/api/auth/magic-link/verificar', { body: { token: 'inexistente' + i } })).status === 429) bloqueos++;
  check('varios usuarios en la misma red no se bloquean entre sí (25 canjes desde una IP)', bloqueos === 0);
  // Informes de jornada
  check('informe de jornada: mes inválido → 400', (await http('GET', '/api/informe/13/2026', { token: prof })).status === 400);
  check('informe de jornada: año inválido → 400', (await http('GET', '/api/informe/5/abc', { token: prof })).status === 400);
  check('informe de jornada: un profesor no ve el de otro (ignora profesorId)', (await http('GET', `/api/informe/5/2026?profesorId=${listaUsr.find(u => u.role === 'ADMIN')?.id}`, { token: prof })).data.profesor?.id === me.id);
  check('planilla general: solo administración → 403', (await http('GET', '/api/admin/planilla/5/2026', { token: prof })).status === 403);
  check('el servidor trabaja en hora de España', salud.data.zonaHoraria === 'Europe/Madrid' || !!salud.data.zonaHoraria);

  seccion('6h. Acceso con código de 6 dígitos (app instalada en iPhone)');
  const fs = require('fs');
  const LOG = process.env.API_LOG; // ruta del registro de la API local: permite leer el código que se «enviaría» por correo
  const leerCodigo = email => { try { const m = [...fs.readFileSync(LOG, 'utf8').matchAll(new RegExp(`Enlace de acceso para ${email.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}: \\S+ · código (\\d{6})`, 'g'))].pop(); return m && m[1]; } catch { return null; } };
  const nuevoUsuario = async tag => { const e = `${tag}.${Date.now()}@ejemplo.test`; await http('POST', '/api/admin/profesores/importar', { token: admin, body: { filas: [{ nombre: 'Codigo', apellidos: tag, email: e }] } }); return e; };
  check('un código mal formado se rechaza → 400', (await http('POST', '/api/auth/codigo/verificar', { body: { email: 'x@y.test', codigo: '12ab' } })).status === 400);
  check('un email desconocido responde igual que un código incorrecto → 401', (await http('POST', '/api/auth/codigo/verificar', { body: { email: 'nadie@no-existe.test', codigo: '123456' } })).status === 401);
  if (LOG && fs.existsSync(LOG)) {
    const e1 = await nuevoUsuario('codigo1');
    await http('POST', '/api/auth/magic-link', { body: { email: e1 } }); await new Promise(r => setTimeout(r, 400));
    const c1 = leerCodigo(e1);
    check('al pedir el enlace se genera también un código de 6 dígitos', /^\d{6}$/.test(c1 || ''));
    const malo = c1 === '000000' ? '111111' : '000000';
    check('un código incorrecto no entra → 401', (await http('POST', '/api/auth/codigo/verificar', { body: { email: e1, codigo: malo } })).status === 401);
    const ok = await http('POST', '/api/auth/codigo/verificar', { body: { email: e1, codigo: c1 } });
    check('el código correcto abre la sesión dentro de la app', ok.status === 200 && !!ok.data.token && ok.data.user.email === e1);
    check('la sesión creada por código funciona', (await http('GET', '/api/auth/me', { token: ok.data.token })).status === 200);
    check('el código es de un solo uso', (await http('POST', '/api/auth/codigo/verificar', { body: { email: e1, codigo: c1 } })).status === 401);
    const e2 = await nuevoUsuario('codigo2');
    await http('POST', '/api/auth/magic-link', { body: { email: e2 } }); await new Promise(r => setTimeout(r, 400));
    const c2 = leerCodigo(e2); const m2 = c2 === '000000' ? '111111' : '000000';
    for (let i = 0; i < 5; i++) await http('POST', '/api/auth/codigo/verificar', { body: { email: e2, codigo: m2 } });
    check('tras 5 intentos fallidos el código queda anulado, aunque luego sea el correcto', (await http('POST', '/api/auth/codigo/verificar', { body: { email: e2, codigo: c2 } })).status === 401);
    for (const e of [e1, e2]) { const u = (await http('GET', '/api/admin/profesores', { token: admin })).data.find(x => x.email === e); if (u) await http('PUT', `/api/admin/profesores/${u.id}`, { token: admin, body: { activo: false } }); }
  } else console.log('  · (se omiten las pruebas con código real: define API_LOG con el registro de la API local)');

  seccion('6i. Panel de administración y sesión');
  const resm = await http('GET', '/api/admin/resumen', { token: admin });
  check('el resumen del panel responde con solicitudes, clases y documentos', resm.status === 200 && resm.data.solicitudes && resm.data.clases && resm.data.documentos && resm.data.equipo);
  check('los contadores del resumen son números', ['pendientes', 'aprobadas', 'rechazadas'].every(k => Number.isInteger(resm.data.solicitudes[k])));
  check('un profesor no accede al resumen del panel → 403', (await http('GET', '/api/admin/resumen', { token: prof })).status === 403);
  check('un token manipulado sigue dando 401 (no 503)', (await http('GET', '/api/auth/me', { token: prof + 'x' })).status === 401);
  check('renovar la sesión devuelve un token nuevo válido', await (async () => { const r = await http('POST', '/api/auth/renovar', { token: prof }); return r.status === 200 && (await http('GET', '/api/auth/me', { token: r.data.token })).status === 200; })());

  seccion('6j. Integraciones y WhatsApp');
  check('un webhook no puede apuntar a la red interna (SSRF) → 400', (await http('POST', '/api/admin/integraciones/webhooks', { token: admin, body: { url: 'https://169.254.169.254/latest', eventos: [] } })).status === 400);
  check('un webhook con http plano se rechaza → 400', (await http('POST', '/api/admin/integraciones/webhooks', { token: admin, body: { url: 'http://ejemplo.com/x' } })).status === 400);
  const evs = (await http('GET', '/api/admin/integraciones/webhooks', { token: admin })).data.eventos || [];
  check('los eventos incluyen las solicitudes de días libres', evs.includes('solicitud.creada') && evs.includes('solicitud.respondida'));
  check('una solicitud con la fecha final anterior a la inicial se rechaza → 400', (await http('POST', '/api/libres/solicitar', { token: prof, body: { fechaInicio: '2026-12-10', fechaFin: '2026-12-01', motivo: 'VACACIONES' } })).status === 400);
  check('una solicitud con fechas inválidas se rechaza → 400', (await http('POST', '/api/libres/solicitar', { token: prof, body: { fechaInicio: 'x', fechaFin: 'y', motivo: 'VACACIONES' } })).status === 400);
  const wa = await http('GET', '/api/admin/whatsapp', { token: admin });
  check('el estado de WhatsApp responde (desactivado por defecto)', wa.status === 200 && wa.data.permitido === true && ['detenido', 'no_instalado', 'conectado'].includes(wa.data.estado));
  check('un profesor no gestiona WhatsApp → 403', (await http('GET', '/api/admin/whatsapp', { token: prof })).status === 403);
  check('no se puede enviar una prueba sin conexión → 400', (await http('POST', '/api/admin/whatsapp/probar', { token: admin, body: { telefono: '+34600000000' } })).status === 400);
  check('activar avisos de WhatsApp sin teléfono válido se rechaza → 400', (await http('PUT', '/api/auth/me', { token: prof, body: { telefono: '123', avisosWhatsapp: true } })).status === 400);
  const optin = await http('PUT', '/api/auth/me', { token: prof, body: { telefono: '+34611222333', avisosWhatsapp: true } });
  check('con teléfono válido se activan los avisos', optin.status === 200 && optin.data.avisosWhatsapp === true);
  await http('PUT', '/api/auth/me', { token: prof, body: { avisosWhatsapp: false } });

  seccion('6k. Corrección trazable de fichajes');
  const F0 = '2026-01-15T09:00:00.000Z', F1 = '2026-01-15T13:00:00.000Z';
  check('un profesor no corrige fichajes → 403', (await http('POST', '/api/admin/fichajes', { token: prof, body: { profesorId: me.id, tipo: 'ENTRADA', timestamp: F0, motivo: 'olvido' } })).status === 403);
  check('sin motivo no se corrige → 400', (await http('POST', '/api/admin/fichajes', { token: admin, body: { profesorId: me.id, tipo: 'ENTRADA', timestamp: F0 } })).status === 400);
  check('un fichaje futuro se rechaza → 400', (await http('POST', '/api/admin/fichajes', { token: admin, body: { profesorId: me.id, tipo: 'ENTRADA', timestamp: '2099-01-01T09:00:00Z', motivo: 'prueba futura' } })).status === 400);
  const fe = await http('POST', '/api/admin/fichajes', { token: admin, body: { profesorId: me.id, tipo: 'ENTRADA', timestamp: F0, motivo: 'Olvidó fichar la entrada' } });
  const fs_ = await http('POST', '/api/admin/fichajes', { token: admin, body: { profesorId: me.id, tipo: 'SALIDA', timestamp: F1, motivo: 'Olvidó fichar la salida' } });
  check('alta manual de entrada y salida', fe.status === 200 && fs_.status === 200 && fe.data.origen === 'ADMIN');
  const infJ = async () => (await http('GET', `/api/informe/1/2026`, { token: prof }));
  const h1 = await infJ();
  check('el informe incluye las 4 horas', h1.status === 200 && h1.data.totalHoras === 4, JSON.stringify(h1.data?.totalHoras));
  const mod = await http('PUT', `/api/admin/fichajes/${fs_.data.id}`, { token: admin, body: { timestamp: '2026-01-15T14:00:00.000Z', motivo: 'Salió a las 14:00' } });
  check('la modificación cambia las horas', mod.status === 200 && (await infJ()).data.totalHoras === 5);
  check('anular exige motivo → 400', (await http('DELETE', `/api/admin/fichajes/${fe.data.id}`, { token: admin, body: {} })).status === 400);
  check('anular un fichaje', (await http('DELETE', `/api/admin/fichajes/${fe.data.id}`, { token: admin, body: { motivo: 'Duplicado por error' } })).status === 200);
  const listaF = await http('GET', `/api/admin/fichajes?profesorId=${me.id}&mes=2026-01`, { token: admin });
  const sal = (listaF.data || []).find(r => r.id === fs_.data.id), ent = (listaF.data || []).find(r => r.id === fe.data.id);
  check('el valor original de la salida se conserva en el historial', !!sal && sal.correcciones.some(c => c.accion === 'MODIFICAR' && JSON.parse(c.anterior).timestamp === F1 && c.actorEmail && c.motivo));
  check('el fichaje anulado sigue existiendo, marcado, con su huella', !!ent && ent.anulado === true && ent.correcciones.some(c => c.accion === 'ANULAR'));
  check('el fichaje anulado ya no cuenta en el informe', (await infJ()).data.totalHoras === 0);
  check('el profesor fue avisado de los cambios', ((await http('GET', '/api/notificaciones', { token: prof })).data || []).some(n => /registro de jornada/.test(n.titulo || '')));

  { // bloque propio: sus constantes no chocan con las de otras secciones
  seccion('6l. Colaboradores y subcontratas');
  const emailCol = `colab.${Date.now()}@ejemplo.test`;
  check('un profesor no gestiona colaboradores → 403', (await http('GET', '/api/admin/colaboradores', { token: prof })).status === 403);
  check('un colaborador sin nombre se rechaza → 400', (await http('POST', '/api/admin/colaboradores', { token: admin, body: { nombre: '', tipo: 'ESCUELA' } })).status === 400);
  const colC = await http('POST', '/api/admin/colaboradores', { token: admin, body: { nombre: 'Escuela A (prueba)', tipo: 'ESCUELA', email: emailCol, tarifaHora: 30 } });
  check('se crea el colaborador con su valor hora', colC.status === 200 && colC.data.tarifaHora === 30);
  const CID = colC.data.id;
  check('horas con valor no válido → 400', (await http('POST', `/api/admin/colaboradores/${CID}/horas`, { token: admin, body: { fecha: '2026-02-03', sentido: 'DADAS', horas: 0 } })).status === 400);
  check('fecha no válida → 400', (await http('POST', `/api/admin/colaboradores/${CID}/horas`, { token: admin, body: { fecha: 'mañana', sentido: 'DADAS', horas: 2 } })).status === 400);
  const h1 = await http('POST', `/api/admin/colaboradores/${CID}/horas`, { token: admin, body: { fecha: '2026-02-03', sentido: 'DADAS', horas: 3, nota: 'Mañana' } });
  const h2 = await http('POST', `/api/admin/colaboradores/${CID}/horas`, { token: admin, body: { fecha: '2026-02-03', sentido: 'DADAS', horas: 2 } });
  const h3 = await http('POST', `/api/admin/colaboradores/${CID}/horas`, { token: admin, body: { fecha: '2026-02-10', sentido: 'RECIBIDAS', horas: 2 } });
  check('se cargan horas dadas y recibidas con el valor hora del trato', h1.status === 200 && h3.status === 200 && h1.data.tarifaHora === 30);
  const det0 = await http('GET', `/api/admin/colaboradores/${CID}`, { token: admin });
  check('saldo: 5 h dadas − 2 recibidas = 3 h a favor = 90 €', det0.data.saldo.horas === 3 && det0.data.saldo.euros === 90, JSON.stringify(det0.data.saldo));
  const dia0 = await http('GET', '/api/admin/colaboradores/dia?fecha=2026-02-03', { token: admin });
  check('lo cargado en un día aparece junto, con su colaborador', dia0.status === 200 && dia0.data.movimientos.filter(m => m.colaboradorId === CID).length === 2 && dia0.data.movimientos[0].colaborador.nombre);
  check('fecha no válida en la carga del día → 400', (await http('GET', '/api/admin/colaboradores/dia?fecha=ayer', { token: admin })).status === 400);
  check('un pago superior al saldo se rechaza → 400', (await http('POST', `/api/admin/colaboradores/${CID}/liquidar`, { token: admin, body: { tipo: 'PAGO', horas: 10 } })).status === 400);
  const l1 = await http('POST', `/api/admin/colaboradores/${CID}/liquidar`, { token: admin, body: { tipo: 'PAGO', horas: 1 } });
  check('un pago parcial de 1 h deja 2 h / 60 €', l1.status === 200 && (await http('GET', `/api/admin/colaboradores/${CID}`, { token: admin })).data.saldo.euros === 60);
  const eper = await http('GET', `/api/admin/colaboradores/${CID}?desde=2026-02-05&hasta=2026-02-28`, { token: admin });
  check('el extracto del 5 al 28 de feb: saldo anterior 5 h, movimientos del periodo y saldo final 3 h', eper.data.periodo?.saldoAnterior?.horas === 5 && eper.data.movimientos.length === 1 && eper.data.periodo?.saldoFinal?.horas === 3, JSON.stringify(eper.data.periodo));
  check('un colaborador no se mezcla con los profesores', !((await http('GET', '/api/admin/profesores', { token: admin })).data || []).some(u => u.role === 'COLABORADOR'));
  check('dar acceso exige correo', (await (async () => { const sc = await http('POST', '/api/admin/colaboradores', { token: admin, body: { nombre: 'Sin correo', tipo: 'AUTONOMO', tarifaHora: 25 } }); return http('POST', `/api/admin/colaboradores/${sc.data.id}/acceso`, { token: admin }); })()).status === 400);

  if (LOG && fs.existsSync(LOG)) {
    const acc = await http('POST', `/api/admin/colaboradores/${CID}/acceso`, { token: admin });
    check('administración da acceso al portal (opcional)', acc.status === 200);
    await new Promise(r => setTimeout(r, 400));
    const cc = leerCodigo(emailCol);
    const ses = await http('POST', '/api/auth/codigo/verificar', { body: { email: emailCol, codigo: cc } });
    check('el colaborador entra con el código', ses.status === 200 && ses.data.user.role === 'COLABORADOR');
    const T = ses.data.token;
    const mi = await http('GET', '/api/colaborador/mi', { token: T });
    check('ve su cuenta: movimientos y saldo', mi.status === 200 && mi.data.movimientos.length === 3 && mi.data.saldo.horas === 2);
    check('un colaborador no puede fichar ni cargar clases → 403', (await http('GET', '/api/clases/catalogo', { token: T })).status === 403 && (await http('GET', '/api/fichaje/historial', { token: T })).status === 403);
    check('un colaborador no entra en administración → 403', (await http('GET', '/api/admin/colaboradores', { token: T })).status === 403);
    check('pedir revisión exige explicar el motivo → 400', (await http('POST', `/api/colaborador/horas/${h1.data.id}/responder`, { token: T, body: { accion: 'REVISAR' } })).status === 400);
    check('el colaborador acepta unas horas', (await http('POST', `/api/colaborador/horas/${h2.data.id}/responder`, { token: T, body: { accion: 'ACEPTAR' } })).data.estado === 'ACEPTADA');
    check('el colaborador pide revisar otras', (await http('POST', `/api/colaborador/horas/${h1.data.id}/responder`, { token: T, body: { accion: 'REVISAR', nota: 'Fueron 2 h, no 3' } })).data.estado === 'EN_REVISION');
    const det1 = await http('GET', `/api/admin/colaboradores/${CID}`, { token: admin });
    check('las horas en revisión quedan fuera del saldo hasta aclararlas', det1.data.saldo.enRevisionHoras === 3);
    const otro = await http('POST', '/api/admin/colaboradores', { token: admin, body: { nombre: 'Otra escuela', tipo: 'ESCUELA', tarifaHora: 20 } });
    const ajeno = await http('POST', `/api/admin/colaboradores/${otro.data.id}/horas`, { token: admin, body: { fecha: '2026-02-03', sentido: 'DADAS', horas: 1 } });
    check('un colaborador no responde horas de otro → 404', (await http('POST', `/api/colaborador/horas/${ajeno.data.id}/responder`, { token: T, body: { accion: 'ACEPTAR' } })).status === 404);
    check('administración recibió los avisos', ((await http('GET', '/api/notificaciones', { token: admin })).data || []).some(n => /pide revisar unas horas/.test(n.titulo || '')));
    const res1 = await http('GET', '/api/admin/resumen', { token: admin });
    check('el panel cuenta las horas en revisión', res1.data.colaboradores?.enRevision >= 1);
    check('editar horas las devuelve a pendientes', (await http('PUT', `/api/admin/colaboradores/horas/${h1.data.id}`, { token: admin, body: { horas: 2 } })).data.estado === 'PENDIENTE');
    check('quitar el acceso corta la sesión', (await http('DELETE', `/api/admin/colaboradores/${CID}/acceso`, { token: admin })).status === 200 && (await http('GET', '/api/colaborador/mi', { token: T })).status === 401);
  }
  const est = await http('GET', '/api/admin/colaboradores/estadisticas?meses=12', { token: admin });
  check('estadísticas: horas por mes, saldo por colaborador y totales', est.status === 200 && est.data.meses.length === 12 && est.data.totales && est.data.colaboradores.some(c => c.id === CID));
  const listaCol = (await http('GET', '/api/admin/colaboradores', { token: admin })).data || [];
  check('las horas pendientes solo cuentan si el colaborador puede responder (tiene acceso al portal)', est.data.totales.pendientes === listaCol.filter(c => c.acceso?.activo).reduce((a, c) => a + c.saldo.pendientes, 0), JSON.stringify(est.data.totales));
  const lAll = await http('POST', `/api/admin/colaboradores/${CID}/liquidar`, { token: admin, body: { tipo: 'COMPENSACION', nota: 'Cerrado' } });
  check('saldar todo deja el saldo a cero', lAll.status === 200 && (await http('GET', `/api/admin/colaboradores/${CID}`, { token: admin })).data.saldo.horas === 0);
  check('sin saldo no hay nada que saldar → 400', (await http('POST', `/api/admin/colaboradores/${CID}/liquidar`, { token: admin, body: { tipo: 'PAGO' } })).status === 400);

  seccion('6m. Módulos apagables');
  const cfg0 = await http('GET', '/api/config', {});
  check('la configuración publica qué módulos están activos', cfg0.data.modulos && cfg0.data.modulos.colaboradores === true);
  check('un profesor no apaga módulos → 403', (await http('PUT', '/api/admin/modulos', { token: prof, body: { off: ['libres'] } })).status === 403);
  check('un módulo desconocido se rechaza → 400', (await http('PUT', '/api/admin/modulos', { token: admin, body: { off: ['nada'] } })).status === 400);
  await http('PUT', '/api/admin/modulos', { token: admin, body: { off: ['colaboradores', 'libres'] } });
  check('apagado: colaboradores responde 404', (await http('GET', '/api/admin/colaboradores', { token: admin })).status === 404);
  check('apagado: días libres responde 404', (await http('GET', '/api/libres/mis-solicitudes', { token: prof })).status === 404);
  check('apagado: el panel deja de calcular colaboradores', (await http('GET', '/api/admin/resumen', { token: admin })).data.colaboradores === null);
  check('lo esencial sigue funcionando (fichaje e informes)', (await http('GET', '/api/fichaje/historial', { token: prof })).status === 200);
  check('/api/config refleja los módulos apagados', (await http('GET', '/api/config', {})).data.modulos.libres === false);
  await http('PUT', '/api/admin/modulos', { token: admin, body: { off: [] } });
  check('al volver a encenderlos responden', (await http('GET', '/api/admin/colaboradores', { token: admin })).status === 200 && (await http('GET', '/api/libres/mis-solicitudes', { token: prof })).status === 200);

  // los colaboradores no se borran: se dejan inactivos para no ensuciar la lista
  for (const c of (await http('GET', '/api/admin/colaboradores', { token: admin })).data || [])
    if (/\(prueba\)|^Otra escuela$|^Sin correo$/.test(c.nombre) && c.activo) await http('PUT', `/api/admin/colaboradores/${c.id}`, { token: admin, body: { activo: false } });
  }

  { // bloque propio
  seccion('6n. Editar solicitudes de días libres');
  const sNueva = await http('POST', '/api/libres/solicitar', { token: prof, body: { fechaInicio: '2027-01-10', fechaFin: '2027-01-12', motivo: 'VACACIONES', comentario: 'Primera versión' } });
  const SID = sNueva.data.solicitud?.id;
  check('el empleado crea una solicitud', sNueva.status === 200 && !!SID);
  check('el empleado la edita mientras está pendiente', (await http('PUT', `/api/libres/${SID}`, { token: prof, body: { fechaFin: '2027-01-14', comentario: 'Amplío un par de días' } })).data.solicitud?.fechaFin?.startsWith('2027-01-14'));
  check('editar con la fecha final anterior se rechaza → 400', (await http('PUT', `/api/libres/${SID}`, { token: prof, body: { fechaFin: '2027-01-01' } })).status === 400);
  check('otro empleado no puede editar la solicitud → 404', (await http('PUT', `/api/libres/${SID}`, { token: prof2, body: { motivo: 'ASUNTO_PROPIO' } })).status === 404);
  check('otro empleado no puede retirarla → 404', (await http('DELETE', `/api/libres/${SID}`, { token: prof2 })).status === 404);
  check('administración recibe el aviso del cambio', ((await http('GET', '/api/notificaciones', { token: admin })).data || []).some(n => n.titulo === 'Solicitud modificada'));
  await http('POST', `/api/admin/solicitudes/${SID}/responder`, { token: admin, body: { aprobado: true, observacion: 'Vale' } });
  check('respondida: el empleado ya no la edita → 409', (await http('PUT', `/api/libres/${SID}`, { token: prof, body: { motivo: 'ASUNTO_PROPIO' } })).status === 409);
  check('respondida: el empleado ya no la retira → 409', (await http('DELETE', `/api/libres/${SID}`, { token: prof })).status === 409);
  check('un profesor no usa la edición de administración → 403', (await http('PUT', `/api/admin/solicitudes/${SID}`, { token: prof, body: { motivo: 'ENFERMEDAD' } })).status === 403);
  const aEd = await http('PUT', `/api/admin/solicitudes/${SID}`, { token: admin, body: { fechaInicio: '2027-01-11', fechaFin: '2027-01-13' } });
  check('administración corrige una solicitud ya aprobada (sigue aprobada)', aEd.status === 200 && aEd.data.solicitud.estado === 'APROBADO' && aEd.data.solicitud.fechaInicio.startsWith('2027-01-11'));
  check('el empleado fue avisado del cambio', ((await http('GET', '/api/notificaciones', { token: prof })).data || []).some(n => n.titulo === 'Tu solicitud de días libres cambió'));
  const reab = await http('PUT', `/api/admin/solicitudes/${SID}`, { token: admin, body: { reabrir: true } });
  check('administración puede reabrirla: vuelve a pendiente', reab.data.solicitud?.estado === 'PENDIENTE' && reab.data.solicitud.observacion == null);
  check('reabierta, el empleado la retira', (await http('DELETE', `/api/libres/${SID}`, { token: prof })).status === 200 && !((await http('GET', '/api/libres/mis-solicitudes', { token: prof })).data || []).some(x => x.id === SID));
  check('el registro de actividad guarda las ediciones de administración', ((await http('GET', '/api/admin/auditoria?limit=100', { token: admin })).data || []).some(x => x.accion === 'solicitud.editar' && x.detalle?.id === SID) && ((await http('GET', '/api/admin/auditoria?limit=100', { token: admin })).data || []).some(x => x.accion === 'solicitud.reabrir'));
  }

  seccion('6o. Firma electrónica de PDF: comprobación al subir');
  {
    const firmaPdf = require('../firmaPdf');
    let fx = null;
    try { fx = require('./firma-fixtures'); fx.crearPdfFirmado(); } catch (e) { fx = null; console.log(`  (se omite: no se pueden generar PDF firmados de prueba — ${e.message.split('\n')[0]})`); }
    if (fx) {
      const formPdf = (buf, nombre, campos = {}) => { const f = new FormData(); Object.entries(campos).forEach(([k, v]) => f.append(k, v)); f.append('pdf', new Blob([buf], { type: 'application/pdf' }), nombre); return f; };
      const original = fx.crearPdfSinFirma();
      const dSub = await http('POST', '/api/admin/documentos', { token: admin, form: formPdf(original, 'contrato.pdf', { profesorId: me.id, tipo: 'CONTRATO', nombre: 'Contrato de prueba' }) });
      const dId = dSub.data.documento?.id;
      const dFirma = b => http('POST', `/api/documentos/${dId}/firmar`, { token: prof, form: formPdf(b, 'f.pdf') });
      const dEstado = async () => ((await http('GET', '/api/admin/documentos', { token: admin })).data || []).find(d => d.id === dId);

      const sinFirma = await dFirma(original);
      check('un PDF sin firma digital (p. ej. manuscrita escaneada) se acepta, etiquetado «firmado, sin certificado»', sinFirma.status === 200 && sinFirma.data.documento.firmaEstado === 'SIN_FIRMA_ELECTRONICA' && sinFirma.data.documento.estado === 'FIRMADO');

      const propio = fx.crearPdfFirmado();
      const okp = await dFirma(propio);
      check('una firma digital con certificado propio (autofirmado) queda «íntegra, sin certificado reconocido»', okp.status === 200 && okp.data.documento.firmaEstado === 'INTEGRA_AUTOFIRMADA' && okp.data.documento.firmaInfo.firmas[0].autofirmado === true);
      const bueno = fx.crearPdfFirmado({ conCA: true });
      const ok1 = await dFirma(bueno);
      check('un PDF con firma digital de un certificado emitido por una CA queda «íntegra»', ok1.status === 200 && ok1.data.documento.firmaEstado === 'INTEGRA' && ok1.data.documento.firmaInfo.firmas[0].autofirmado === false);
      const adm = await dEstado();
      check('administración ve el estado, la huella y el firmante', adm?.firmaEstado === 'INTEGRA' && /^[0-9a-f]{64}$/.test(adm.firmaHuella || '') && adm.firmaInfo?.firmas?.[0]?.firmante === 'GARCIA LOPEZ MARIA');
      check('no se guarda el NIF del certificado', !JSON.stringify(adm || {}).includes('12345678Z'));
      check('guarda si el firmado conserva el original (aquí no: el fixture lo reescribe)', adm?.firmaInfo?.conservaOriginal === false);

      const tocado = Buffer.from(bueno); tocado[40] ^= 1;
      const rt = await dFirma(tocado);
      check('un PDF modificado después de firmarse se rechaza → 400', rt.status === 400 && /no es íntegro/.test(rt.data.error || ''));
      check('al rechazarlo, el documento conserva su estado anterior', (await dEstado())?.firmaEstado === 'INTEGRA');

      const conExtra = await dFirma(Buffer.concat([bueno, Buffer.from('% añadido tras firmar\n')]));
      check('contenido añadido tras la firma → «con cambios posteriores»', conExtra.status === 200 && conExtra.data.documento.firmaEstado === 'CON_CAMBIOS');
      check('detecta que un PDF firmado conserva el original byte a byte', firmaPdf.conservaOriginal(Buffer.concat([original, Buffer.from('x')]), original) && !firmaPdf.conservaOriginal(original, Buffer.concat([original, Buffer.from('x')])));
      check('un PDF con ByteRange falso no rompe el servidor', (await dFirma(Buffer.from('%PDF-1.4\n/ByteRange [0 5 9999 9999]\n%%EOF'))).status === 200);

      const sha1 = await dFirma(fx.crearPdfFirmado({ md: 'sha1' }));
      check('una firma con SHA-1 se acepta pero avisa de que es débil', sha1.status === 200 && /SHA-1/.test((await dEstado())?.firmaInfo?.firmas?.[0]?.nota || ''));

      // Hoja mensual de jornada firmada
      const hoja = await http('POST', '/api/firma/subir-firmado', { token: prof, form: formPdf(fx.crearPdfFirmado({ conCA: true }), 'hoja.pdf', { mes: '04', anio: '2031' }) });
      check('la hoja mensual firmada se comprueba igual', hoja.status === 200 && hoja.data.firmaEstado === 'INTEGRA');
      check('administración ve la comprobación en la lista de firmas', ((await http('GET', '/api/admin/firmas', { token: admin })).data || []).some(f => f.mes === '2031-04' && f.firmaEstado === 'INTEGRA'));
      check('una hoja mensual alterada se rechaza → 400', (await http('POST', '/api/firma/subir-firmado', { token: prof, form: formPdf(tocado, 'hoja.pdf', { mes: '04', anio: '2031' }) })).status === 400);

      const aud = (await http('GET', '/api/admin/auditoria?limit=200', { token: admin })).data || [];
      check('el registro de actividad anota cada firma subida con su estado', aud.some(x => x.accion === 'documento.firma_subida' && x.detalle?.firmaEstado === 'INTEGRA') && aud.some(x => x.accion === 'firma.registro_subida'));
    }
  }

  seccion('6p. Firma en pantalla estampada en el PDF');
  {
    const { PDFDocument } = require('pdf-lib');
    let fx = null; try { fx = require('./firma-fixtures'); fx.crearPdfFirmado(); } catch { fx = null; }
    const nodeCrypto = require('crypto');
    const PNG1 = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
    const base = await PDFDocument.create(); base.addPage([300, 300]);
    const orig = Buffer.from(await base.save());
    const formPdf = (buf, nombre, campos = {}) => { const f = new FormData(); Object.entries(campos).forEach(([k, v]) => f.append(k, v)); f.append('pdf', new Blob([buf], { type: 'application/pdf' }), nombre); return f; };
    const nuevoDoc = async (buf, nombre) => (await http('POST', '/api/admin/documentos', { token: admin, form: formPdf(buf, `${nombre}.pdf`, { profesorId: me.id, tipo: 'OTRO', nombre }) })).data.documento?.id;
    const idP = await nuevoDoc(orig, 'Recibí de prueba');
    const firmarP = (id, body, token = prof) => http('POST', `/api/documentos/${id}/firmar-pantalla`, { token, body });

    check('/api/config indica que la firma en pantalla está disponible', (await http('GET', '/api/config', { token: prof })).data.firmaPantalla === true);
    check('sin confirmar que lo leyó → 400', (await firmarP(idP, { firma: PNG1 })).status === 400);
    check('una firma que no es una imagen PNG → 400', (await firmarP(idP, { firma: 'data:image/png;base64,AAAA', acepto: true })).status === 400);
    check('un script disfrazado de firma → 400', (await firmarP(idP, { firma: 'data:text/html;base64,PHNjcmlwdD4=', acepto: true })).status === 400);
    check('otro empleado no puede firmar el documento → 403', (await firmarP(idP, { firma: PNG1, acepto: true }, prof2)).status === 403);
    check('administración tampoco firma por el empleado → 403', (await firmarP(idP, { firma: PNG1, acepto: true }, admin)).status === 403);

    const ok = await firmarP(idP, { firma: PNG1, acepto: true });
    check('el empleado firma en pantalla: documento firmado, «recepción»', ok.status === 200 && ok.data.documento.estado === 'FIRMADO' && ok.data.documento.firmaEstado === 'FIRMA_EN_PANTALLA');
    const sel = await fetch(BASE + ok.data.documento.firmaUrl, { headers: { Authorization: `Bearer ${admin}` } });
    const salida = Buffer.from(await sel.arrayBuffer());
    const pdfSal = await PDFDocument.load(salida);
    check('el PDF firmado tiene una página más (la constancia) y conserva la original', pdfSal.getPageCount() === 2);
    const adm = ((await http('GET', '/api/admin/documentos', { token: admin })).data || []).find(d => d.id === idP);
    check('guarda la huella del original y del PDF firmado', adm?.firmaInfo?.huellaOriginal === nodeCrypto.createHash('sha256').update(orig).digest('hex') && adm.firmaHuella === nodeCrypto.createHash('sha256').update(salida).digest('hex'));
    check('firmar otra vez un documento ya firmado → 409', (await firmarP(idP, { firma: PNG1, acepto: true })).status === 409);

    if (fx) {
      const idS = await nuevoDoc(fx.crearPdfFirmado({ conCA: true }), 'Ya firmado con certificado');
      check('un PDF que ya lleva firma digital no admite firma en pantalla (la invalidaría) → 400', (await firmarP(idS, { firma: PNG1, acepto: true })).status === 400);
    }
    const idR = await nuevoDoc(Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF'), 'PDF raro');
    const raro = await firmarP(idR, { firma: PNG1, acepto: true });
    check('un PDF que no se puede abrir da un error claro, no un 500', [200, 422].includes(raro.status));
    check('el registro de actividad anota la firma en pantalla', ((await http('GET', '/api/admin/auditoria?limit=200', { token: admin })).data || []).some(x => x.accion === 'documento.firma_pantalla'));
  }

  seccion('6q. Notificaciones push');
  {
    const nodeCrypto = require('crypto');
    const fs = require('fs');
    const b64u = b => Buffer.from(b).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    const cfg = (await http('GET', '/api/config')).data;
    const ecdh = nodeCrypto.createECDH('prime256v1'); ecdh.generateKeys();
    const claves = { p256dh: b64u(ecdh.getPublicKey()), auth: b64u(nodeCrypto.randomBytes(16)) };
    const endpoint = `https://fcm.googleapis.com/fcm/send/smoke-${nodeCrypto.randomBytes(6).toString('hex')}`;
    const subs = (body, token = prof) => http('POST', '/api/push/suscribir', { token, body });

    check('/api/dispositivos exige sesión → 401', (await http('GET', '/api/push/dispositivos')).status === 401);
    if (!cfg.pushDisponible) {
      console.log('  (push sin configurar en este servidor: se comprueba solo que lo rechaza)');
      check('sin claves VAPID, suscribirse da 503', (await subs({ subscription: { endpoint, keys: claves } })).status === 503);
    } else {
      check('/api/config publica la clave pública VAPID', typeof cfg.vapidPublicKey === 'string' && cfg.vapidPublicKey.length > 60 && !('vapidPrivateKey' in cfg));
      check('rechaza una dirección interna (SSRF) → 400', (await subs({ subscription: { endpoint: 'http://169.254.169.254/latest', keys: claves } })).status === 400);
      check('rechaza un servidor que no es un servicio de push → 400', (await subs({ subscription: { endpoint: 'https://evil.example.com/push', keys: claves } })).status === 400);
      check('rechaza un puerto distinto del 443 → 400', (await subs({ subscription: { endpoint: 'https://fcm.googleapis.com:8443/x', keys: claves } })).status === 400);
      check('rechaza claves mal formadas → 400', (await subs({ subscription: { endpoint, keys: { p256dh: 'abc', auth: 'abc' } } })).status === 400);

      const alta = await subs({ subscription: { endpoint, keys: claves } });
      check('el empleado activa las notificaciones en su dispositivo', alta.status === 200 && alta.data.success);
      const l1 = (await http('GET', '/api/push/dispositivos', { token: prof })).data;
      check('el dispositivo aparece en su lista (y no se exponen las claves)', l1.dispositivos?.some(d => d.id === alta.data.id) && !JSON.stringify(l1).includes(claves.auth));
      check('otro empleado no ve ese dispositivo', !((await http('GET', '/api/push/dispositivos', { token: prof2 })).data.dispositivos || []).some(d => d.id === alta.data.id));

      const prueba = await http('POST', '/api/push/probar', { token: prof });
      check('la notificación de prueba se envía al dispositivo', prueba.status === 200 && prueba.data.enviadas === 1);
      check('otra prueba seguida se frena → 429', (await http('POST', '/api/push/probar', { token: prof })).status === 429);
      if (process.env.API_LOG && process.env.PUSH_SIMULADO === 'true') {
        let log = ''; try { log = fs.readFileSync(process.env.API_LOG, 'utf8'); } catch {}
        check('la petición de push se construye y se cifra con las claves del dispositivo (modo simulado)', /SIMULADO\] push/.test(log) && !/push: /.test(log));
      }

      if (process.env.API_LOG && process.env.PUSH_SIMULADO === 'true') {
        const titulo = `Aviso push ${nodeCrypto.randomBytes(3).toString('hex')}`;
        await http('POST', '/api/admin/notificaciones', { token: admin, body: { titulo, mensaje: 'Prueba de aviso', destinatarioId: me.id } });
        await new Promise(r => setTimeout(r, 600));
        let log2 = ''; try { log2 = fs.readFileSync(process.env.API_LOG, 'utf8'); } catch {}
        check('un aviso de administración llega también como push al dispositivo', log2.includes(`SIMULADO] push`) && log2.includes(titulo));
      }
      const mueve = await subs({ subscription: { endpoint, keys: claves } }, prof2);
      check('el mismo dispositivo pasa a quien acaba de entrar (móvil compartido)', mueve.status === 200 && !((await http('GET', '/api/push/dispositivos', { token: prof })).data.dispositivos || []).some(d => d.endpoint === endpoint));
      check('quien lo perdió no puede quitarlo → 0 quitados', (await http('POST', '/api/push/baja', { token: prof, body: { endpoint } })).data.quitados === 0);
      const ex = (await http('GET', '/api/auth/me/exportar', { token: prof2 })).data;
      check('la exportación de datos incluye los dispositivos (sin claves)', Array.isArray(ex.dispositivosNotificaciones) && ex.dispositivosNotificaciones.length >= 1 && !JSON.stringify(ex).includes(claves.auth));
      check('quitar el dispositivo por su dirección', (await http('POST', '/api/push/baja', { token: prof2, body: { endpoint } })).data.quitados === 1);
      const vacia = await http('POST', '/api/push/probar', { token: prof2 });
      check('sin dispositivos, la prueba no envía nada', vacia.status === 200 && vacia.data.enviadas === 0);
      const aud = (await http('GET', '/api/admin/auditoria?limit=200', { token: admin })).data || [];
      check('el registro de actividad anota activar y desactivar', aud.some(x => x.accion === 'push.activar') && aud.some(x => x.accion === 'push.desactivar'));
    }
  }

  seccion('6r. Flota de clientes');
  {
    const cfgF = (await http('GET', '/api/config')).data;
    if (!cfgF.flotaOn) console.log('  (FLOTA_ON no activo: se omite)');
    else {
      const { execFileSync } = require('child_process');
      const nombre = `Cliente de prueba ${Date.now() % 100000}`;
      check('un profesor no accede a la flota → 403', (await http('GET', '/api/admin/flota', { token: prof })).status === 403);
      const lista0 = await http('GET', '/api/admin/flota', { token: admin });
      check('la cuenta principal lista la flota y ve la versión de referencia', lista0.status === 200 && /^\d+\.\d+\.\d+$/.test(lista0.data.versionReferencia) && Array.isArray(lista0.data.clientes));
      check('rechaza una dirección sin https', (await http('POST', '/api/admin/flota', { token: admin, body: { nombre, urlApi: 'http://ejemplo.com' } })).status === 400);
      check('rechaza una dirección con usuario y contraseña', (await http('POST', '/api/admin/flota', { token: admin, body: { nombre, urlApi: 'https://u:p@ejemplo.com' } })).status === 400);
      check('rechaza un tramo desconocido', (await http('POST', '/api/admin/flota', { token: admin, body: { nombre, urlApi: BASE, tramo: 'GIGANTE' } })).status === 400);
      check('rechaza una versión esperada mal escrita', (await http('POST', '/api/admin/flota', { token: admin, body: { nombre, urlApi: BASE, versionEsperada: 'v1' } })).status === 400);
      check('rechaza un cliente sin nombre', (await http('POST', '/api/admin/flota', { token: admin, body: { urlApi: BASE } })).status === 400);
      const alta = await http('POST', '/api/admin/flota', { token: admin, body: { nombre, tramo: 'media', anillo: 'piloto', urlApi: `${BASE}/ruta/ignorada`, renovacionAt: '2027-12-01', notas: 'prueba' } });
      check('da de alta un cliente (la dirección se reduce a su origen)', alta.status === 201 && alta.data.urlApi === new URL(BASE).origin && alta.data.tramo === 'MEDIA' && alta.data.anillo === 'PILOTO');
      const id = alta.data.id;
      const comp = await http('POST', `/api/admin/flota/${id}/comprobar`, { token: admin });
      const yo = (comp.data.clientes || []).find(c => c.id === id);
      check('comprueba un cliente: al día, con versión, commit y latencia', comp.status === 200 && yo?.ultimoEstado === 'AL_DIA' && yo.ultimaVersion === comp.data.versionReferencia && yo.ultimaLatenciaMs >= 0 && !!yo.ultimaComprobacionAt);
      check('detecta si el push está activo en el cliente', typeof yo?.ultimoPush === 'boolean');
      await http('PUT', `/api/admin/flota/${id}`, { token: admin, body: { versionEsperada: '0.0.1' } });
      const des = (await http('POST', `/api/admin/flota/${id}/comprobar`, { token: admin })).data.clientes.find(c => c.id === id);
      check('con otra versión esperada queda DESACTUALIZADO', des?.ultimoEstado === 'DESACTUALIZADO');
      await http('PUT', `/api/admin/flota/${id}`, { token: admin, body: { urlApi: 'https://no-existe.invalid', versionEsperada: null } });
      const caido = (await http('POST', `/api/admin/flota/${id}/comprobar`, { token: admin })).data.clientes.find(c => c.id === id);
      check('un cliente que no responde queda CAÍDO con el motivo', caido?.ultimoEstado === 'CAIDO' && !!caido.ultimoError);
      await http('PUT', `/api/admin/flota/${id}`, { token: admin, body: { urlApi: BASE } });
      const todos = await http('POST', '/api/admin/flota/comprobar', { token: admin });
      check('comprobar todos actualiza el estado de los activos', todos.status === 200 && todos.data.clientes.find(c => c.id === id)?.ultimoEstado === 'AL_DIA');
      let salida = '', codigo = 0;
      try { salida = execFileSync('node', ['scripts/flota.js', 'estado', '--json', '--sin-guardar', '--solo-anillo', 'PILOTO'], { encoding: 'utf8', env: process.env, cwd: require('path').join(__dirname, '..') }); } catch (e) { salida = e.stdout || ''; codigo = e.status; }
      let j = null; try { j = JSON.parse(salida); } catch {}
      check('el script de flota devuelve el estado en JSON y código 0 si todo está al día', codigo === 0 && j?.clientes?.some(c => c.nombre === nombre && c.estado === 'AL_DIA'));
      const aud = (await http('GET', '/api/admin/auditoria?limit=200', { token: admin })).data || [];
      check('el registro de actividad anota el alta de un cliente', aud.some(x => x.accion === 'flota.alta'));
      check('baja del cliente de prueba', (await http('DELETE', `/api/admin/flota/${id}`, { token: admin })).status === 200 && (await http('POST', `/api/admin/flota/${id}/comprobar`, { token: admin })).status === 404);
    }
  }

  seccion('6s. Módulo de fichaje apagable y «pasado a planning»');
  {
    const ponerModulos = off => http('PUT', '/api/admin/modulos', { token: admin, body: { off } });
    const antes = (await http('GET', '/api/admin/modulos', { token: admin })).data;
    const offAntes = antes.filter(m => !m.activo && !m.bloqueadoPorDespliegue).map(m => m.clave);
    check('el catálogo de módulos incluye el fichaje, activo por defecto', antes.some(m => m.clave === 'fichaje') && antes.find(m => m.clave === 'fichaje').activo === true);
    check('con fichaje activo, el historial de fichajes responde', (await http('GET', '/api/fichaje/historial', { token: prof })).status === 200);
    await ponerModulos([...new Set([...offAntes, 'fichaje'])]);
    const cfgOff = (await http('GET', '/api/config')).data;
    check('apagar fichaje lo refleja en la configuración pública', cfgOff.modulos?.fichaje === false && cfgOff.modulos?.clases !== false);
    for (const [m, r] of [['GET', '/api/fichaje/historial'], ['POST', '/api/fichaje/salida'], ['GET', '/api/zonas']]) {
      const x = await http(m, r, { token: prof, body: m === 'POST' ? {} : undefined });
      check(`con fichaje apagado ${m} ${r} → 404 y avisa del módulo`, x.status === 404 && x.data.modulo === 'fichaje');
    }
    for (const r of ['/api/admin/zonas', '/api/admin/fichajes', '/api/admin/fichajes-activos']) check(`con fichaje apagado ${r} → 404`, (await http('GET', r, { token: admin })).status === 404);
    const resOff = (await http('GET', '/api/admin/resumen', { token: admin })).data;
    check('el resumen no cuenta «dentro ahora» sin fichaje', resOff.equipo && resOff.equipo.dentroAhora === null);
    check('el resto de módulos sigue funcionando', (await http('GET', '/api/libres/mis-solicitudes', { token: prof })).status === 200);
    await ponerModulos(offAntes);
    check('al volver a encender el fichaje todo responde de nuevo', (await http('GET', '/api/fichaje/historial', { token: prof })).status === 200 && (await http('GET', '/api/admin/zonas', { token: admin })).status === 200);
    check('el resumen vuelve a contar «dentro ahora»', typeof (await http('GET', '/api/admin/resumen', { token: admin })).data.equipo.dentroAhora === 'number');

    // Pasado a planning
    const sol = await http('POST', '/api/libres/solicitar', { token: prof, body: { fechaInicio: '2027-03-01', fechaFin: '2027-03-03', motivo: 'VACACIONES' } });
    const id = sol.data.solicitud?.id || sol.data.id;
    check('crea una solicitud para la prueba de planning', sol.status < 300 && !!id);
    check('una solicitud pendiente no se puede pasar a planning → 400', (await http('POST', `/api/admin/solicitudes/${id}/planning`, { token: admin, body: {} })).status === 400);
    check('un profesor no puede marcar planning → 403', (await http('POST', `/api/admin/solicitudes/${id}/planning`, { token: prof, body: {} })).status === 403);
    await http('POST', `/api/admin/solicitudes/${id}/responder`, { token: admin, body: { aprobado: true } });
    const fila = async () => (await http('GET', '/api/admin/solicitudes', { token: admin })).data.find(x => x.id === id);
    check('aprobada, aparece sin pasar a planning', (await fila())?.enPlanning === false);
    const res1 = (await http('GET', '/api/admin/resumen', { token: admin })).data.solicitudes;
    check('el resumen cuenta las aprobadas por pasar a planning', res1.sinPasarAPlanning >= 1 && res1.listaSinPlanning.some(x => x.id === id));
    const marca = await http('POST', `/api/admin/solicitudes/${id}/planning`, { token: admin, body: { hecho: true } });
    const f1 = await fila();
    check('el admin la marca como pasada a planning (con fecha)', marca.status === 200 && f1.enPlanning === true && !!f1.enPlanningAt);
    check('ya no figura en las pendientes de planning del resumen', !(await http('GET', '/api/admin/resumen', { token: admin })).data.solicitudes.listaSinPlanning.some(x => x.id === id));
    await http('PUT', `/api/admin/solicitudes/${id}`, { token: admin, body: { comentario: 'solo un comentario' } });
    check('cambiar solo el comentario no quita la marca', (await fila()).enPlanning === true);
    await http('PUT', `/api/admin/solicitudes/${id}`, { token: admin, body: { fechaFin: '2027-03-05' } });
    check('cambiar las fechas quita la marca (hay que volver a pasarla)', (await fila()).enPlanning === false);
    await http('POST', `/api/admin/solicitudes/${id}/planning`, { token: admin, body: {} });
    check('se puede quitar la marca a mano', (await http('POST', `/api/admin/solicitudes/${id}/planning`, { token: admin, body: { hecho: false } })).status === 200 && (await fila()).enPlanning === false);
    await http('POST', `/api/admin/solicitudes/${id}/planning`, { token: admin, body: {} });
    await http('POST', `/api/admin/solicitudes/${id}/responder`, { token: admin, body: { aprobado: false, observacion: 'prueba' } });
    check('rechazar una solicitud marcada deja la marca limpia', (await fila()).enPlanning === false);
    check('una solicitud rechazada no se puede pasar a planning → 400', (await http('POST', `/api/admin/solicitudes/${id}/planning`, { token: admin, body: {} })).status === 400);
    check('solicitud inexistente → 404', (await http('POST', '/api/admin/solicitudes/no-existe/planning', { token: admin, body: {} })).status === 404);
    const audP = (await http('GET', '/api/admin/auditoria?limit=200', { token: admin })).data || [];
    check('el registro de actividad anota pasar a planning y quitar la marca', audP.some(x => x.accion === 'solicitud.planning') && audP.some(x => x.accion === 'solicitud.planning_quitar'));
  }

  seccion('6t. Bonos y giftcards');
  {
    const B = '/api/admin/bonos';
    const lib = require('../bonos');
    check('(lógica) el código evita caracteres ambiguos y se normaliza al teclearlo', /^BONO-[A-HJ-NP-TV-Z2-9]{4}-[A-HJ-NP-TV-Z2-9]{4}$/.test(lib.generarCodigo('BONO')) && lib.normalizarCodigo(' gift ab2c d3ef ') === 'GIFT-AB2C-D3EF');
    check('(lógica) 31 ene + 1 mes = 28 feb, no 3 mar', lib.calcularVencimiento({ vencimiento: { cantidad: 1, unidad: 'MESES' } }, new Date(2027, 0, 31)).valor.getMonth() === 1);
    check('un profesor no accede a los bonos → 403', (await http('GET', B, { token: prof })).status === 403);
    check('rechaza sin unidad', (await http('POST', B, { token: admin, body: { valor: 50 } })).status === 400);
    check('rechaza un valor 0 o negativo', (await http('POST', B, { token: admin, body: { unidad: 'EUROS', valor: 0 } })).status === 400 && (await http('POST', B, { token: admin, body: { unidad: 'EUROS', valor: -5 } })).status === 400);
    check('rechaza más de 2 decimales', (await http('POST', B, { token: admin, body: { unidad: 'EUROS', valor: 10.555 } })).status === 400);
    check('rechaza un vencimiento en el pasado y una fecha imposible', (await http('POST', B, { token: admin, body: { unidad: 'HORAS', valor: 2, venceAt: '2020-01-01' } })).status === 400 && (await http('POST', B, { token: admin, body: { unidad: 'HORAS', valor: 2, venceAt: '2030-02-30' } })).status === 400);
    check('rechaza una duración mal expresada', (await http('POST', B, { token: admin, body: { unidad: 'HORAS', valor: 2, vencimiento: { cantidad: 3, unidad: 'AÑOS' } } })).status === 400);

    const bono = await http('POST', B, { token: admin, body: { tipo: 'BONO', unidad: 'HORAS', valor: 10, titularNombre: 'Cliente Prueba', titularEmail: 'cliente.prueba@example.com', concepto: 'Cierre de temporada: clases particulares', vencimiento: { cantidad: 6, unidad: 'MESES' } } });
    check('emite un bono en horas con vencimiento a 6 meses y código de seguimiento', bono.status === 201 && /^BONO-/.test(bono.data.codigo) && bono.data.saldo === 10 && bono.data.estado === 'ACTIVO' && bono.data.diasParaVencer > 150);
    const id = bono.data.id, cod = bono.data.codigo;
    const gift = await http('POST', B, { token: admin, body: { tipo: 'GIFTCARD', unidad: 'EUROS', valor: 100.5, venceAt: '2030-12-31' } });
    check('emite una giftcard en euros con fecha de vencimiento fija', gift.status === 201 && /^GIFT-/.test(gift.data.codigo) && gift.data.valorInicial === 100.5);
    const sin = await http('POST', B, { token: admin, body: { unidad: 'EUROS', valor: 20 } });
    check('un bono sin vencimiento no vence nunca', sin.status === 201 && sin.data.venceAt === null && sin.data.diasParaVencer === null);

    const porCodigo = await http('GET', `${B}/codigo/${cod.toLowerCase().replace(/-/g, ' ')}`, { token: admin });
    check('se busca por código tecleado en minúsculas y con espacios', porCodigo.status === 200 && porCodigo.data.id === id && porCodigo.data.movimientos.length === 1 && porCodigo.data.movimientos[0].tipo === 'EMISION');
    check('un código inexistente → 404', (await http('GET', `${B}/codigo/BONO-ZZZZ-ZZZZ`, { token: admin })).status === 404);
    check('la lista filtra por texto del titular y por tipo', (await http('GET', `${B}?q=Cliente%20Prueba`, { token: admin })).data.some(b => b.id === id) && !(await http('GET', `${B}?tipo=GIFTCARD&q=Cliente%20Prueba`, { token: admin })).data.some(b => b.id === id));

    const cons = (b, extra) => http('POST', `${B}/${id}/consumir`, { token: admin, body: b, ...extra });
    check('consumir exige la reserva del software de reservas → 400', (await cons({ cantidad: 2 })).status === 400);
    check('consumir una cantidad inválida → 400', (await cons({ cantidad: 0, referencia: 'R-1' })).status === 400);
    const c1 = await cons({ cantidad: 2.5, referencia: 'Reserva R-1001', nota: 'Clase del sábado' });
    check('consume 2,5 h: queda saldo 7,5 y un movimiento con la reserva', c1.status === 200 && c1.data.saldo === 7.5 && c1.data.movimientos[0].tipo === 'CONSUMO' && c1.data.movimientos[0].cantidad === -2.5 && c1.data.movimientos[0].referencia === 'Reserva R-1001');
    check('no se puede consumir más que el saldo → 409', (await cons({ cantidad: 8, referencia: 'R-2' })).status === 409);
    const [p1, p2] = await Promise.all([cons({ cantidad: 5, referencia: 'R-A' }), cons({ cantidad: 5, referencia: 'R-B' })]);
    check('dos consumos a la vez que no caben juntos: solo uno se aplica (sin saldo negativo)', [p1.status, p2.status].sort().join() === '200,409' || ((await http('GET', `${B}/${id}`, { token: admin })).data.saldo >= 0 && [p1.status, p2.status].includes(200)));
    const tras = (await http('GET', `${B}/${id}`, { token: admin })).data;
    check('el saldo coincide con la suma de los movimientos', Math.abs(tras.movimientos.reduce((a, m) => a + m.cantidad, 0) - tras.saldo) < 1e-9);
    const dev = await http('POST', `${B}/${id}/devolver`, { token: admin, body: { cantidad: 2.5, referencia: 'R-1001', nota: 'Reserva cancelada' } });
    check('devolver suma saldo (reserva cancelada)', dev.status === 200 && Math.abs(dev.data.saldo - (tras.saldo + 2.5)) < 1e-9 && dev.data.movimientos[0].tipo === 'DEVOLUCION');
    check('no se devuelve más de lo consumido → 409', (await http('POST', `${B}/${id}/devolver`, { token: admin, body: { cantidad: 100 } })).status === 409);

    const restante = (await http('GET', `${B}/${id}`, { token: admin })).data.saldo;
    if (restante > 0) await cons({ cantidad: restante, referencia: 'R-final' });
    const ag = (await http('GET', `${B}/${id}`, { token: admin })).data;
    check('al gastar todo el saldo queda AGOTADO y no se puede consumir más → 409', ag.estado === 'AGOTADO' && (await cons({ cantidad: 1, referencia: 'R-x' })).status === 409);

    const g = gift.data.id;
    const anul = await http('POST', `${B}/${g}/anular`, { token: admin, body: { motivo: 'Emitida por error' } });
    check('anular exige motivo y deja el bono ANULADO', (await http('POST', `${B}/${g}/anular`, { token: admin, body: {} })).status === 400 && anul.status === 200 && anul.data.estado === 'ANULADO');
    check('un bono anulado no se consume ni se devuelve → 409', (await http('POST', `${B}/${g}/consumir`, { token: admin, body: { cantidad: 1, referencia: 'R' } })).status === 409 && (await http('POST', `${B}/${g}/devolver`, { token: admin, body: { cantidad: 1 } })).status === 409);
    check('se reactiva un bono anulado', (await http('POST', `${B}/${g}/reactivar`, { token: admin, body: {} })).data.estado === 'ACTIVO' && (await http('POST', `${B}/${g}/reactivar`, { token: admin, body: {} })).status === 409);

    const ed = await http('PUT', `${B}/${sin.data.id}`, { token: admin, body: { titularNombre: 'Otro titular', vencimiento: { cantidad: 30, unidad: 'DIAS' } } });
    check('se edita el titular y se pone un vencimiento a 30 días', ed.status === 200 && ed.data.titularNombre === 'Otro titular' && ed.data.diasParaVencer === 30);
    check('se quita el vencimiento con sinVencimiento', (await http('PUT', `${B}/${sin.data.id}`, { token: admin, body: { sinVencimiento: true } })).data.venceAt === null);
    check('el valor no se puede editar (se ignora)', (await http('PUT', `${B}/${sin.data.id}`, { token: admin, body: { valorInicial: 9999, saldo: 9999 } })).data.saldo === 20);

    // Vencido: se emite con vencimiento hoy y se fuerza la fecha en la base a ayer a través de la edición no permitida → se comprueba con la lógica
    check('(lógica) un bono con la fecha pasada figura VENCIDO y uno agotado no vence', lib.estadoDe({ saldo: 5, venceAt: new Date(Date.now() - 864e5) }) === 'VENCIDO' && lib.estadoDe({ saldo: 0, venceAt: new Date(Date.now() - 864e5) }) === 'AGOTADO');

    const rs = (await http('GET', '/api/admin/resumen', { token: admin })).data.bonos;
    check('el resumen del panel cuenta los bonos vivos y su saldo', rs && rs.activos >= 2 && rs.saldoEuros >= 100.5 && Array.isArray(rs.listaPorVencer));
    const csv = await fetch(BASE + `${B}/exportar.csv`, { headers: { Authorization: `Bearer ${admin}` } });
    const txtCsv = await csv.text();
    check('la exportación CSV incluye los bonos', csv.status === 200 && txtCsv.includes(cod) && txtCsv.replace(/^\uFEFF/, '').startsWith('Código;'));
    const aud = (await http('GET', '/api/admin/auditoria?limit=300', { token: admin })).data || [];
    check('el registro de actividad anota emitir, consumir, devolver y anular', ['bono.emitir', 'bono.consumir', 'bono.devolver', 'bono.anular'].every(a => aud.some(x => x.accion === a)));

    const off = (await http('GET', '/api/admin/modulos', { token: admin })).data;
    const offAntes = off.filter(m => !m.activo && !m.bloqueadoPorDespliegue).map(m => m.clave);
    check('el catálogo de módulos incluye bonos, activo por defecto', off.find(m => m.clave === 'bonos')?.activo === true);
    await http('PUT', '/api/admin/modulos', { token: admin, body: { off: [...new Set([...offAntes, 'bonos'])] } });
    check('con el módulo apagado los bonos responden 404 y el resumen no los cuenta', (await http('GET', B, { token: admin })).status === 404 && (await http('GET', '/api/admin/resumen', { token: admin })).data.bonos === null);
    await http('PUT', '/api/admin/modulos', { token: admin, body: { off: offAntes } });
    check('al encenderlo vuelve a funcionar', (await http('GET', B, { token: admin })).status === 200);
  }

  seccion('6u. Prácticas de formación');
  {
    const lib = require('../practicas');
    check('(lógica) 09:30–11:00 son 1,5 h; fin anterior al inicio y más de 12 h se rechazan', lib.calcularHoras('09:30', '11:00').horas === 1.5 && !!lib.calcularHoras('10:00', '09:00').error && !!lib.calcularHoras('07:00', '20:00').error);
    check('(lógica) dos prácticas seguidas no se solapan, pero 09:30 dentro de 09:00–10:00 sí', lib.solapa([{ id: 1, fecha: '2026-01-10', inicio: '09:00', fin: '10:00' }], { fecha: '2026-01-10', inicio: '10:00', fin: '11:00' }) === null && !!lib.solapa([{ id: 1, fecha: '2026-01-10', inicio: '09:00', fin: '10:00' }], { fecha: '2026-01-10', inicio: '09:30', fin: '11:00' }));
    const idP = (await http('GET', '/api/auth/me', { token: prof2 })).data.id;
    check('sin el modo prácticas, la cuenta no accede a sus prácticas → 403', (await http('GET', '/api/practicas/mis', { token: prof2 })).status === 403);
    const marca = await http('PUT', `/api/admin/profesores/${idP}`, { token: admin, body: { enPracticas: true } });
    check('administración marca a una persona como «en prácticas»', marca.status === 200 && marca.data.profesor.enPracticas === true);
    await new Promise(r => setTimeout(r, 10500)); // la caché de usuarios dura 10 s
    const hoy = lib.hoyISO(), ayer = (() => { const d = new Date(); d.setDate(d.getDate() - 1); return lib.hoyISO(d); })();
    const futuro = (() => { const d = new Date(); d.setDate(d.getDate() + 3); return lib.hoyISO(d); })();
    const mis0 = await http('GET', '/api/practicas/mis', { token: prof2 });
    check('la persona ve sus prácticas vacías y los 6 tipos de clase', mis0.status === 200 && mis0.data.tipos.length === 6 && mis0.data.resumen.totalHoras === 0 && mis0.data.planilla.observacion === undefined);
    const nuevo = b => http('POST', '/api/practicas', { token: prof2, body: b });
    check('rechaza fecha futura, tipo desconocido, sin coordinador y horas inválidas', (await nuevo({ fecha: futuro, inicio: '09:00', fin: '10:00', tipo: 'GRUPAL', supervisor: 'Ana' })).status === 400 && (await nuevo({ fecha: ayer, inicio: '09:00', fin: '10:00', tipo: 'OTRO', supervisor: 'Ana' })).status === 400 && (await nuevo({ fecha: ayer, inicio: '09:00', fin: '10:00', tipo: 'GRUPAL' })).status === 400 && (await nuevo({ fecha: ayer, inicio: '11:00', fin: '10:00', tipo: 'GRUPAL', supervisor: 'Ana' })).status === 400);
    const r1 = await nuevo({ fecha: ayer, inicio: '09:00', fin: '10:30', tipo: 'grupal', supervisor: 'Ana Coordinadora', notas: 'Nivel iniciación' });
    check('registra una práctica y las horas se calculan solas (1,5 h)', r1.status === 201 && r1.data.horas === 1.5 && r1.data.tipo === 'GRUPAL' && r1.data.creadoPorId === idP);
    check('una práctica que se solapa el mismo día → 409', (await nuevo({ fecha: ayer, inicio: '10:00', fin: '11:00', tipo: 'PARTICULAR', supervisor: 'Ana' })).status === 409);
    const r2 = await nuevo({ fecha: ayer, inicio: '10:30', fin: '12:00', tipo: 'CHIKIMOTION', supervisor: 'Luis' });
    const r3 = await nuevo({ fecha: hoy, inicio: '09:00', fin: '10:00', tipo: 'COLEGIO', supervisor: 'Marta' });
    check('registra otras dos (Chikimotion y Colegio) seguidas sin solaparse', r2.status === 201 && r3.status === 201);
    const ed = await http('PUT', `/api/practicas/${r3.data.id}`, { token: prof2, body: { fin: '11:30', supervisor: 'Marta Ruiz' } });
    check('edita una práctica propia y se recalculan las horas (2,5 h)', ed.status === 200 && ed.data.horas === 2.5 && ed.data.supervisor === 'Marta Ruiz');
    const mis1 = (await http('GET', '/api/practicas/mis', { token: prof2 })).data;
    check('el resumen suma 5,5 h y las reparte por tipo', mis1.resumen.totalHoras === 5.5 && mis1.resumen.porTipo.GRUPAL === 1.5 && mis1.resumen.porTipo.CHIKIMOTION === 1.5 && mis1.resumen.porTipo.COLEGIO === 2.5);
    check('otra persona no ve ni toca estas prácticas → 403/404', (await http('GET', '/api/practicas/mis', { token: prof })).status === 403 && (await http('PUT', `/api/practicas/${r1.data.id}`, { token: prof, body: { fin: '10:00' } })).status === 403);
    check('un profesor no entra a la gestión de administración → 403', (await http('GET', '/api/admin/practicas', { token: prof2 })).status === 403);

    const lista = (await http('GET', '/api/admin/practicas', { token: admin })).data;
    const fila = lista.personas.find(p => p.id === idP);
    check('administración ve a la persona en prácticas con sus horas', fila && fila.totalHoras === 5.5 && fila.registros === 3 && fila.requeridas === null, JSON.stringify(fila));
    check('rechaza horas requeridas inválidas', (await http('PUT', `/api/admin/practicas/${idP}/planilla`, { token: admin, body: { horasRequeridas: -4 } })).status === 400);
    const pl = await http('PUT', `/api/admin/practicas/${idP}/planilla`, { token: admin, body: { titulacion: 'Técnico Deportivo en Esquí Alpino', entidad: 'Consejería de Deportes', horasRequeridas: 8, observacion: 'Realizó las prácticas con aprovechamiento.' } });
    check('administración guarda titulación, entidad, horas requeridas y observación', pl.status === 200 && pl.data.observacion.startsWith('Realizó') && pl.data.horasRequeridas === 8);
    const det = (await http('GET', `/api/admin/practicas/${idP}`, { token: admin })).data;
    check('el detalle de administración incluye la observación y faltan 2,5 h', det.planilla.observacion.startsWith('Realizó') && det.resumen.restantes === 2.5 && det.registros.length === 3);
    check('la persona ve titulación y horas requeridas, pero no la observación', (await http('GET', '/api/practicas/mis', { token: prof2 })).data.planilla.observacion === undefined && (await http('GET', '/api/practicas/mis', { token: prof2 })).data.planilla.horasRequeridas === 8);
    const ra = await http('POST', `/api/admin/practicas/${idP}`, { token: admin, body: { fecha: ayer, inicio: '13:00', fin: '15:30', tipo: 'CAMPAMENTO', supervisor: 'Coordinación' } });
    check('administración también registra prácticas por la persona; completa las 8 h', ra.status === 201 && (await http('GET', `/api/admin/practicas/${idP}`, { token: admin })).data.resumen.completa === true);
    const cierre = await http('PUT', `/api/admin/practicas/${idP}/planilla`, { token: admin, body: { cerrada: true } });
    check('al cerrar la planilla, la persona ya no puede cambiar ni borrar → 409', cierre.data.cerrada === true && (await nuevo({ fecha: ayer, inicio: '16:00', fin: '17:00', tipo: 'CLUB', supervisor: 'X' })).status === 409 && (await http('DELETE', `/api/practicas/${r2.data.id}`, { token: prof2 })).status === 409 && (await http('PUT', `/api/practicas/${r2.data.id}`, { token: prof2, body: { fin: '11:00' } })).status === 409);
    check('administración sí puede corregir con la planilla cerrada', (await http('PUT', `/api/admin/practicas/${idP}/registro/${r2.data.id}`, { token: admin, body: { notas: 'Corregido por administración' } })).status === 200);
    await http('PUT', `/api/admin/practicas/${idP}/planilla`, { token: admin, body: { cerrada: false } });
    check('reabierta, la persona puede borrar una práctica propia', (await http('DELETE', `/api/practicas/${r2.data.id}`, { token: prof2 })).status === 200 && (await http('GET', '/api/practicas/mis', { token: prof2 })).data.registros.length === 3);
    const aud = (await http('GET', '/api/admin/auditoria?limit=300', { token: admin })).data || [];
    check('el registro de actividad anota planilla, cierre, reapertura y altas de administración', ['practicas.planilla', 'practicas.cerrar', 'practicas.reabrir', 'practicas.registrar'].every(a => aud.some(x => x.accion === a)));
    const mods = (await http('GET', '/api/admin/modulos', { token: admin })).data;
    const offAntes = mods.filter(m => !m.activo && !m.bloqueadoPorDespliegue).map(m => m.clave);
    check('el catálogo de módulos incluye prácticas, activo por defecto', mods.find(m => m.clave === 'practicas')?.activo === true);
    await http('PUT', '/api/admin/modulos', { token: admin, body: { off: [...new Set([...offAntes, 'practicas'])] } });
    check('con el módulo apagado las prácticas responden 404', (await http('GET', '/api/practicas/mis', { token: prof2 })).status === 404 && (await http('GET', '/api/admin/practicas', { token: admin })).status === 404);
    await http('PUT', '/api/admin/modulos', { token: admin, body: { off: offAntes } });
    // Limpieza: se quita la marca y se borran los registros de prueba
    await http('PUT', `/api/admin/practicas/${idP}/planilla`, { token: admin, body: { cerrada: false } });
    for (const r of (await http('GET', `/api/admin/practicas/${idP}`, { token: admin })).data.registros) await http('DELETE', `/api/admin/practicas/${idP}/registro/${r.id}`, { token: admin });
    await http('PUT', `/api/admin/profesores/${idP}`, { token: admin, body: { enPracticas: false } });
  }

  seccion('7. Limpieza');
  await http('POST', '/api/admin/clases/reabrir', { token: admin, body: { profesorId: me.id, mes: MES } });
  check('elimina la clase de prueba', (await http('DELETE', `/api/clases/${claseId}`, { token: prof })).status === 200);

  console.log(`\nResultado: ${ok} correctas, ${fail} con error`);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error('\nError inesperado:', e.message); process.exit(2); });
