import { useState, useEffect, useCallback, useRef } from 'react';
import { generarPDFClases } from './pdfClases';
import { REVISION } from './VistaMisClases';
import { filaCsv } from './csv';
import VistaComparativa from './VistaComparativa';

const eur = n => (n == null ? '—' : `${n.toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`);
const fechaCorta = f => { const [, m, d] = f.split('-'); return `${d}/${m}`; };
const nh = n => String(Math.round(Number(n) * 100) / 100).replace('.', ',');
const mesActual = () => { const n = new Date(); return `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, '0')}`; };

// Vista del administrador: resumen mensual por profesor (para cotejar con el planning) y
// configuración de disciplinas y primas (con sus importes).
export default function VistaAdminClases({ api, h, toast$, config }) {
  const [tab, setTab] = useState('resumen');
  const [mes, setMes] = useState(mesActual());
  const [resumenCargado, setResumen] = useState(null); // null = aún cargando
  const resumen = resumenCargado || [];
  const [detalle, setDetalle] = useState(null);
  const [tipos, setTipos] = useState([]);
  const [primas, setPrimas] = useState([]);
  const [nuevoTipo, setNuevoTipo] = useState('');
  const [notaRev, setNotaRev] = useState('');
  const refDetalle = useRef(null);
  const [ocultarVacios, setOcultarVacios] = useState(true);
  const [buscar, setBuscar] = useState('');
  const [nuevaPrima, setNuevaPrima] = useState({ nombre: '', importe: '', modo: 'POR_HORA' });

  const err = e => toast$(e.response?.data?.error || 'Error', 'error');

  const cargarResumen = useCallback(async () => {
    try { setResumen((await api.get(`/api/admin/clases/resumen/${mes}`, { headers: h() })).data); } catch (e) { err(e); }
  }, [mes]);
  const cargarCatalogo = useCallback(async () => {
    try {
      const [t, p] = await Promise.all([api.get('/api/admin/tipos-clase', { headers: h() }), api.get('/api/admin/primas', { headers: h() })]);
      setTipos(t.data); setPrimas(p.data);
    } catch (e) { err(e); }
  }, []);

  useEffect(() => { setDetalle(null); setResumen(null); cargarResumen(); }, [cargarResumen]);
  useEffect(() => { cargarCatalogo(); }, [cargarCatalogo]);
  // Al abrir un profesor, llevar la vista hasta su detalle (se abre debajo de la tabla y, con lista larga o en el móvil, quedaba fuera de pantalla)
  const profesorAbierto = detalle?.profesor?.id;
  useEffect(() => { if (profesorAbierto) refDetalle.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }); }, [profesorAbierto]);

  const verDetalle = async id => {
    try { setDetalle((await api.get(`/api/clases/informe/${mes}?profesorId=${id}`, { headers: h() })).data); setNotaRev(''); } catch (e) { err(e); }
  };
  const revisar = async estado => {
    try {
      await api.post('/api/admin/clases/revision', { profesorId: detalle.profesor.id, mes, estado, nota: notaRev }, { headers: h() });
      toast$('Revisión enviada al profesor ✓', 'success');
      verDetalle(detalle.profesor.id); cargarResumen();
    } catch (e) { err(e); }
  };
  const anotar = async (c, marca, nota) => {
    try {
      await api.put(`/api/admin/clases/${c.id}/anotacion`, { marca, nota }, { headers: h() });
      verDetalle(detalle.profesor.id);
    } catch (e) { err(e); }
  };
  const reabrir = async () => {
    if (!window.confirm('¿Reabrir el mes para que el profesor pueda corregir?')) return;
    try {
      await api.post('/api/admin/clases/reabrir', { profesorId: detalle.profesor.id, mes }, { headers: h() });
      toast$('Mes reabierto', 'success'); verDetalle(detalle.profesor.id); cargarResumen();
    } catch (e) { err(e); }
  };

  const crearTipo = async () => {
    if (!nuevoTipo.trim()) return;
    try { await api.post('/api/admin/tipos-clase', { nombre: nuevoTipo }, { headers: h() }); setNuevoTipo(''); cargarCatalogo(); } catch (e) { err(e); }
  };
  const actualizar = async (ruta, id, body) => {
    try { await api.put(`/api/admin/${ruta}/${id}`, body, { headers: h() }); cargarCatalogo(); } catch (e) { err(e); }
  };
  const crearPrima = async () => {
    if (!nuevaPrima.nombre.trim()) return;
    try {
      await api.post('/api/admin/primas', nuevaPrima, { headers: h() });
      setNuevaPrima({ nombre: '', importe: '', modo: 'POR_HORA' }); cargarCatalogo();
    } catch (e) { err(e); }
  };

  const exportarCSV = () => {
    const filas = [['Profesor', 'Horas', 'Clases', 'Días', 'Importe', 'Estado'],
      ...resumen.map(r => [`${r.apellidos}, ${r.nombre}`, r.totalHoras, r.cantidadClases, r.diasConClases, r.importeTotal ?? '', r.confirmado ? 'Confirmado' : 'Sin confirmar'])];
    const csv = '﻿' + filas.map(f => filaCsv(f, ';', { decimalComa: true })).join('\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    a.download = `clases_${mes}.csv`; a.click(); URL.revokeObjectURL(a.href);
  };

  // Lista de control: por defecto solo quien tiene horas cargadas en el mes; se puede ver a todo el equipo
  const sinHoras = resumen.filter(r => !r.totalHoras && !r.cantidadClases).length;
  const q = buscar.trim().toLowerCase();
  const visibles = resumen.filter(r => (!ocultarVacios || r.totalHoras || r.cantidadClases) && (!q || `${r.apellidos} ${r.nombre}`.toLowerCase().includes(q)));
  const totalHorasMes = visibles.reduce((a, r) => a + (r.totalHoras || 0), 0);
  const conImporte = visibles.some(r => r.importeTotal != null);
  const totalImporte = conImporte ? visibles.reduce((a, r) => a + (r.importeTotal || 0), 0) : null;
  const confirmados = visibles.filter(r => r.confirmado).length;

  const panelDetalle = detalle && (
            <div className="detalle-prof" ref={refDetalle}>
              <div className="card-header">
                <h3>{detalle.profesor.nombre} {detalle.profesor.apellidos} — {detalle.totalHoras} h {detalle.importeTotal != null && `· ${eur(detalle.importeTotal)}`}</h3>
                <div style={{ display: 'flex', gap: '0.5rem' }}>
                  <button className="btn-sm" onClick={() => generarPDFClases(detalle, config || {})}>PDF</button>
                  {detalle.confirmado && <button className="btn-sm" onClick={reabrir}>Reabrir mes</button>}
                </div>
              </div>
              {detalle.planning && (
                <div className="cotejo">
                  <h3>Cotejo con el planning</h3>
                  <p className="form-hint">
                    Planificadas <strong>{detalle.planning.totalPlanificadas} h</strong> · cargadas <strong>{detalle.planning.totalCargadas} h</strong> ·{' '}
                    {detalle.planning.diasConDiferencia ? <span className="texto-aviso">{detalle.planning.diasConDiferencia} día(s) con diferencia</span> : <span className="texto-ok">sin diferencias</span>}
                  </p>
                  <div className="cotejo-filas">
                    {detalle.planning.filas.map(f => (
                      <div key={f.fecha} className={`cotejo-fila${f.diferencia ? ' dif' : ''}`}>
                        <span>{fechaCorta(f.fecha)}</span>
                        <span>Plan. {f.planificadas} h</span>
                        <span>Carg. {f.cargadas} h</span>
                        <strong>{f.diferencia > 0 ? '+' : ''}{f.diferencia} h</strong>
                      </div>
                    ))}
                  </div>
                </div>
              )}
              {detalle.confirmado || detalle.revision ? (
                <div className="panel-revision">
                  <p className="form-hint">
                    Estado: <strong>{detalle.revision ? REVISION[detalle.revision.estado]?.label : detalle.confirmado ? 'Confirmado por el profesor, sin revisar' : 'Sin confirmar'}</strong>
                    {detalle.revision?.nota && <> · última nota: “{detalle.revision.nota}”</>}
                  </p>
                  <label htmlFor="nota-rev">Nota para el profesor</label>
                  <textarea id="nota-rev" rows="2" maxLength="600" value={notaRev} onChange={e => setNotaRev(e.target.value)}
                    placeholder="Ej. Horas correctas / Discrepancia con la reserva del día 10" />
                  <div className="chips">
                    {['Horas correctas', 'Discrepancia con reservas', 'Falta cargar clases', 'Revisar las primas'].map(t => (
                      <button type="button" key={t} className="chip chip-sm chip-btn" onClick={() => setNotaRev(t)}>{t}</button>
                    ))}
                  </div>
                  <div className="action-buttons">
                    <button className="btn-approve" disabled={!detalle.confirmado} onClick={() => revisar('APROBADO')}>Aprobar</button>
                    <button className="btn-sm" onClick={() => revisar('DISCREPANCIA')}>Marcar discrepancia</button>
                    <button className="btn-sm" onClick={() => revisar('CORRECCION')}>Pedir corrección</button>
                    <button className="btn-sm" onClick={() => revisar('COMENTARIO')}>Solo comentar</button>
                  </div>
                  <p className="form-hint">“Pedir corrección” reabre el mes para que el profesor edite. Todo llega al profesor por aviso y correo.</p>
                </div>
              ) : null}
              {!detalle.detalle.length ? <p>Sin clases cargadas.</p> : (
                <div className="clases-lista">
                  {detalle.detalle.map(c => (
                    <div key={c.id} className="clase-item">
                      <div className="clase-fecha">{fechaCorta(c.fecha)}</div>
                      <div className="clase-info">
                        <span><strong>{c.tipoNombre}</strong> · {c.horas ? `${c.horas} h` : 'solo prima'}</span>
                        {c.primas.length > 0 && <div className="clase-primas">{c.primas.map(p => <span key={p.id} className="chip chip-sm">{p.nombre}</span>)}</div>}
                        {c.notas && <small>{c.notas}</small>}
                      </div>
                      <div className="clase-importe">{eur(c.importe)}</div>
                      <AnotacionClase c={c} onGuardar={anotar} />
                    </div>
                  ))}
                </div>
              )}
            </div>
  );

  return (
    <div>
      <div className="informe-tabs">
        <button className={`btn-tab${tab === 'resumen' ? ' active' : ''}`} onClick={() => setTab('resumen')}>Horas por profesor</button>
        <button className={`btn-tab${tab === 'cmp' ? ' active' : ''}`} onClick={() => setTab('cmp')}>Comparar con reservas</button>
        <button className={`btn-tab${tab === 'config' ? ' active' : ''}`} onClick={() => setTab('config')}>Disciplinas y primas</button>
      </div>

      {tab === 'resumen' && (
        <div className="card">
          <div className="card-header">
            <h2>Clases impartidas</h2>
            <div style={{ display: 'flex', gap: '0.5rem' }}>
              <input type="month" value={mes} onChange={e => e.target.value && setMes(e.target.value)} />
              <button className="btn-sm" onClick={exportarCSV}>CSV</button>
            </div>
          </div>
          <div className="horas-barra">
            <label className="horas-filtro"><input type="checkbox" checked={ocultarVacios} onChange={e => setOcultarVacios(e.target.checked)} /> Ocultar sin horas cargadas{sinHoras > 0 ? ` (${sinHoras})` : ''}</label>
            <input type="search" aria-label="Buscar profesor" placeholder="Buscar profesor" value={buscar} onChange={e => setBuscar(e.target.value)} />
          </div>
          <p className="form-hint horas-totales">{visibles.length} de {resumen.length} profesores · <strong>{nh(totalHorasMes)} h</strong>{totalImporte != null && <> · <strong>{eur(totalImporte)}</strong></>} · {confirmados} confirmado{confirmados === 1 ? '' : 's'}</p>
          {!visibles.length && <p className="empty-state">{resumenCargado === null ? 'Cargando…' : resumen.length ? 'Nadie con horas cargadas este mes. Desmarca «Ocultar sin horas» para ver a todo el equipo.' : 'Aún no hay profesores en el equipo.'}</p>}
          <ul className="lista-horas">
            <li className="lista-horas-cab" aria-hidden="true"><span>Profesor</span><span>Horas</span><span className="col-ext">Clases</span><span className="col-ext">Importe</span><span>Estado</span><span /></li>
            {visibles.map(r => {
              const abierto = detalle?.profesor?.id === r.id;
              const rev = r.revisionEstado ? REVISION[r.revisionEstado] : null;
              return (
                <li key={r.id} className={`fila-horas${abierto ? ' abierta' : ''}${r.totalHoras ? '' : ' vacia'}`}>
                  <button type="button" className="fila-horas-cab" onClick={() => (abierto ? setDetalle(null) : verDetalle(r.id))} aria-expanded={abierto}>
                    <span className="fh-nombre">{r.apellidos}, {r.nombre}</span>
                    <span className="fh-horas">{r.totalHoras ? `${nh(r.totalHoras)} h` : '—'}</span>
                    <span className="col-ext">{r.cantidadClases || '—'}</span>
                    <span className="col-ext">{r.cantidadClases ? eur(r.importeTotal) : '—'}</span>
                    <span className="fh-estado">{r.cantidadClases ? <span className={`estado-badge ${rev ? rev.clase : r.confirmado ? 'aprobado' : 'pendiente'}`}>{rev ? rev.label.replace(' por administración', '') : r.confirmado ? 'Por revisar' : 'Sin confirmar'}</span> : <span className="fh-sin">Sin horas</span>}</span>
                    <span className="fh-flecha" aria-hidden="true">{abierto ? '▲' : '▼'}</span>
                  </button>
                  {abierto && <div className="fila-horas-cuerpo" ref={refDetalle}>
                    <p className="form-hint fh-resumen">{r.cantidadClases} clase{r.cantidadClases === 1 ? '' : 's'} en {r.diasConClases} día{r.diasConClases === 1 ? '' : 's'} · {r.confirmado ? `confirmado el ${new Date(r.confirmadoAt).toLocaleDateString('es-ES')}` : 'el profesor aún no confirmó el mes'}</p>
                    {panelDetalle}
                  </div>}
                </li>
              );
            })}
          </ul>

        </div>
      )}

      {tab === 'cmp' && <VistaComparativa api={api} h={h} toast$={toast$} />}

      {tab === 'config' && (
        <>
          <div className="card">
            <h2>Disciplinas</h2>
            <div className="catalogo-lista">
              {tipos.map(t => (
                <div key={t.id} className={`catalogo-item${t.activo ? '' : ' inactivo'}`}>
                  <input defaultValue={t.nombre} onBlur={e => e.target.value.trim() !== t.nombre && actualizar('tipos-clase', t.id, { nombre: e.target.value })} />
                  <label><input type="checkbox" checked={t.activo} onChange={e => actualizar('tipos-clase', t.id, { activo: e.target.checked })} /> Activa</label>
                </div>
              ))}
            </div>
            <div className="form-row">
              <div className="form-group"><input placeholder="Nueva disciplina (ej. Snowboard)" value={nuevoTipo} onChange={e => setNuevoTipo(e.target.value)} /></div>
              <button className="btn-primary" onClick={crearTipo}>+ Agregar</button>
            </div>
          </div>

          <div className="card">
            <h2>Primas</h2>
            <p className="form-hint">El importe se suma a la tarifa por hora del profesor. “Por hora” multiplica por las horas de la clase; “Por clase” es un monto fijo.</p>
            <div className="catalogo-lista">
              {primas.map(p => (
                <div key={p.id} className={`catalogo-item${p.activa ? '' : ' inactivo'}`}>
                  <input defaultValue={p.nombre} onBlur={e => e.target.value.trim() !== p.nombre && actualizar('primas', p.id, { nombre: e.target.value })} />
                  <input type="number" min="0" step="0.5" style={{ maxWidth: '6rem' }} placeholder="€" defaultValue={p.importe ?? ''}
                    onBlur={e => String(p.importe ?? '') !== e.target.value && actualizar('primas', p.id, { importe: e.target.value })} />
                  <select value={p.modo} onChange={e => actualizar('primas', p.id, { modo: e.target.value })}>
                    <option value="POR_HORA">€ por hora</option><option value="POR_CLASE">€ por clase</option>
                  </select>
                  <label><input type="checkbox" checked={p.activa} onChange={e => actualizar('primas', p.id, { activa: e.target.checked })} /> Activa</label>
                </div>
              ))}
            </div>
            <div className="catalogo-item">
              <input placeholder="Nueva prima (ej. Idioma)" value={nuevaPrima.nombre} onChange={e => setNuevaPrima({ ...nuevaPrima, nombre: e.target.value })} />
              <input type="number" min="0" step="0.5" style={{ maxWidth: '6rem' }} placeholder="€" value={nuevaPrima.importe} onChange={e => setNuevaPrima({ ...nuevaPrima, importe: e.target.value })} />
              <select value={nuevaPrima.modo} onChange={e => setNuevaPrima({ ...nuevaPrima, modo: e.target.value })}>
                <option value="POR_HORA">€ por hora</option><option value="POR_CLASE">€ por clase</option>
              </select>
              <button className="btn-primary" onClick={crearPrima}>+ Agregar</button>
            </div>
            <p className="form-hint">La tarifa base por hora se configura en cada profesor, en Usuarios → Editar.</p>
          </div>
        </>
      )}
    </div>
  );
}

// Marca (OK / A revisar) y nota de administración sobre una clase concreta
function AnotacionClase({ c, onGuardar }) {
  const [abierto, setAbierto] = useState(false);
  const [nota, setNota] = useState(c.notaAdmin || '');
  useEffect(() => { setNota(c.notaAdmin || ''); }, [c.notaAdmin]);
  return (
    <div className="anotacion">
      <div className="anotacion-botones">
        <button type="button" className={`btn-sm${c.marca === 'OK' ? ' marca-activa-ok' : ''}`} aria-pressed={c.marca === 'OK'}
          onClick={() => onGuardar(c, c.marca === 'OK' ? null : 'OK', nota)}>OK</button>
        <button type="button" className={`btn-sm${c.marca === 'REVISAR' ? ' marca-activa-revisar' : ''}`} aria-pressed={c.marca === 'REVISAR'}
          onClick={() => onGuardar(c, c.marca === 'REVISAR' ? null : 'REVISAR', nota)}>Revisar</button>
        <button type="button" className="btn-sm" onClick={() => setAbierto(a => !a)} aria-expanded={abierto}>Nota</button>
      </div>
      {c.notaAdmin && !abierto && <small className="marca marca-revisar">{c.notaAdmin}</small>}
      {abierto && (
        <div className="anotacion-edit">
          <input aria-label="Nota sobre la clase" maxLength="300" value={nota} onChange={e => setNota(e.target.value)} placeholder="Nota visible para el profesor" />
          <button type="button" className="btn-sm" onClick={() => { onGuardar(c, c.marca, nota); setAbierto(false); }}>Guardar</button>
        </div>
      )}
    </div>
  );
}
