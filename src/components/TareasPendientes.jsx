import React, { useState, useEffect, useMemo } from 'react';
import { supabase } from '../lib/supabase';

const obtenerTimestampFecha = (fechaStr) => {
  if (!fechaStr) return 0;
  const str = String(fechaStr).trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(str)) {
    const t = new Date(str.slice(0, 10) + 'T00:00:00').getTime();
    return isNaN(t) ? 0 : t;
  }
  if (/^\d{1,2}\/\d{1,2}\/\d{4}$/.test(str)) {
    const [d, m, y] = str.split('/').map(Number);
    const t = new Date(y, m - 1, d).getTime();
    return isNaN(t) ? 0 : t;
  }
  const t = new Date(str).getTime();
  return isNaN(t) ? 0 : t;
};

const formatearFechaAR = (fechaStr) => {
  if (!fechaStr) return 'S/D';
  const ts = obtenerTimestampFecha(fechaStr);
  if (!ts) return String(fechaStr);
  return new Date(ts).toLocaleDateString('es-AR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric'
  });
};

export default function TareasPendientes({ onVolver, onAbrirFicha }) {
  const [esCelular, setEsCelular] = useState(() => (typeof window !== 'undefined' ? window.innerWidth <= 768 : false));

  useEffect(() => {
    const handleResize = () => setEsCelular(window.innerWidth <= 768);
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  const [tareas, setTareas] = useState([]);
  const [cargando, setCargando] = useState(true);
  const [busqueda, setBusqueda] = useState('');
  const [agruparPorPaciente, setAgruparPorPaciente] = useState(false); // Por defecto: lista cronológica por fecha descendente
  const [ordenFecha, setOrdenFecha] = useState('desc'); // 'desc' = más recientes primero

  // Estados para edición en línea
  const [editandoId, setEditandoId] = useState(null);
  const [editandoTexto, setEditandoTexto] = useState('');

  const cargarTareas = async () => {
    setCargando(true);
    try {
      const { data, error } = await supabase
        .from('observaciones_paciente_motor')
        .select('*')
        .eq('pendiente', 'SI')
        .order('fecha', { ascending: false })
        .order('id', { ascending: false });

      if (error) {
        if (error.code === 'P0001' || error.message.includes('relation') || error.message.includes('does not exist')) {
          console.warn("La tabla observaciones_paciente_motor no existe todavía.");
          setTareas([]);
        } else {
          throw error;
        }
      } else {
        setTareas(data || []);
      }
    } catch (err) {
      console.error("Error al cargar observaciones y tareas pendientes:", err);
      alert("Error al cargar observaciones y tareas pendientes: " + err.message);
    } finally {
      setCargando(false);
    }
  };

  useEffect(() => {
    cargarTareas();
  }, []);

  const marcarRealizada = async (id) => {
    try {
      const { error } = await supabase
        .from('observaciones_paciente_motor')
        .update({ pendiente: 'NO' })
        .eq('id', id);

      if (error) throw error;

      // Actualizar localmente la lista para feedback instantáneo
      setTareas(prev => prev.filter(t => t.id !== id));
    } catch (err) {
      console.error("Error al marcar realizada:", err);
      alert("Error: " + err.message);
    }
  };

  const guardarEdicion = async (id) => {
    if (!editandoTexto.trim()) {
      alert("El detalle de la observación/tarea no puede estar vacío.");
      return;
    }
    try {
      const { error } = await supabase
        .from('observaciones_paciente_motor')
        .update({ tarea: editandoTexto })
        .eq('id', id);

      if (error) throw error;

      setTareas(prev => prev.map(t => (t.id === id ? { ...t, tarea: editandoTexto } : t)));
      setEditandoId(null);
    } catch (err) {
      console.error("Error al editar tarea:", err);
      alert("Error al guardar cambios: " + err.message);
    }
  };

  const compararTareas = (a, b) => {
    const tsA = obtenerTimestampFecha(a.fecha);
    const tsB = obtenerTimestampFecha(b.fecha);
    if (tsA !== tsB) {
      return ordenFecha === 'desc' ? tsB - tsA : tsA - tsB;
    }
    const idA = Number(a.id) || 0;
    const idB = Number(b.id) || 0;
    return ordenFecha === 'desc' ? idB - idA : idA - idB;
  };

  const filtradasOrdenadas = useMemo(() => {
    const buscarLimpio = (busqueda || '').toLowerCase().trim();
    return tareas
      .filter(t => {
        if (!buscarLimpio) return true;
        const matchNombre = (t.nombre || '').toLowerCase().includes(buscarLimpio);
        const matchTarea = (t.tarea || '').toLowerCase().includes(buscarLimpio);
        const matchFecha = formatearFechaAR(t.fecha).includes(buscarLimpio) || (t.fecha || '').includes(buscarLimpio);
        return matchNombre || matchTarea || matchFecha;
      })
      .sort(compararTareas);
  }, [tareas, busqueda, ordenFecha]);

  const gruposPorPaciente = useMemo(() => {
    if (!agruparPorPaciente) return [];
    const mapa = filtradasOrdenadas.reduce((acc, t) => {
      const key = t.id_paciente ? `ID_${t.id_paciente}` : `NAME_${(t.nombre || 'Sin Paciente Asignado').trim().toUpperCase()}`;
      if (!acc[key]) acc[key] = [];
      acc[key].push(t);
      return acc;
    }, {});

    return Object.entries(mapa)
      .map(([grupoKey, lista]) => [grupoKey, [...lista].sort(compararTareas)])
      .sort((a, b) => {
        const cmp = compararTareas(a[1][0], b[1][0]);
        if (cmp !== 0) return cmp;
        return (a[1][0]?.nombre || '').localeCompare(b[1][0]?.nombre || '');
      });
  }, [filtradasOrdenadas, agruparPorPaciente, ordenFecha]);

  return (
    <div style={{ background: '#ffffff', padding: esCelular ? '14px 10px' : '30px', borderRadius: esCelular ? '12px' : '20px', border: '1px solid #e2e8f0', boxShadow: '0 10px 25px rgba(0,0,0,0.08)', color: '#1e293b', fontFamily: 'Segoe UI, system-ui, sans-serif', boxSizing: 'border-box', overflowX: 'hidden', width: '100%', maxWidth: '100%' }}>
      {/* Cabecera */}
      <div style={{ display: 'flex', flexDirection: esCelular ? 'column' : 'row', justifyContent: 'space-between', alignItems: esCelular ? 'stretch' : 'center', marginBottom: '20px', borderBottom: '2px solid #e2e8f0', paddingBottom: '12px', gap: '10px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
          <h3 style={{ margin: 0, color: '#5b21b6', fontSize: esCelular ? '18px' : '21px', fontWeight: 'bold', display: 'flex', alignItems: 'center', gap: '8px' }}>
            📋 Observaciones y Tareas Pendientes
          </h3>
          <span style={{
            fontSize: '12px',
            fontWeight: 'bold',
            padding: '4px 10px',
            borderRadius: '20px',
            background: '#fef3c7',
            color: '#92400e',
            border: '1px solid #fde68a'
          }}>
            {busqueda.trim()
              ? `${filtradasOrdenadas.length} de ${tareas.length} pendientes`
              : `${tareas.length} ${tareas.length === 1 ? 'pendiente' : 'pendientes'}`}
          </span>
        </div>

        <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
          <button
            onClick={cargarTareas}
            disabled={cargando}
            style={{ background: '#f8fafc', border: '1px solid #cbd5e1', padding: '8px 14px', borderRadius: '8px', cursor: 'pointer', fontSize: '13px', fontWeight: '600', color: '#334155' }}
          >
            🔄 Actualizar
          </button>
          <button
            onClick={onVolver}
            style={{ background: '#e2e8f0', border: 'none', padding: '8px 16px', borderRadius: '8px', cursor: 'pointer', fontSize: '13px', fontWeight: '600', color: '#475569' }}
          >
            ← Volver al Menú
          </button>
        </div>
      </div>

      {/* Barra de búsqueda y controles */}
      <div style={{ marginBottom: '20px', display: 'flex', flexDirection: esCelular ? 'column' : 'row', gap: '10px', alignItems: esCelular ? 'stretch' : 'center' }}>
        <input
          type="text"
          placeholder="🔍 Buscar por paciente, observación, tarea o fecha..."
          value={busqueda}
          onChange={(e) => setBusqueda(e.target.value)}
          style={{ flex: 1, padding: '11px 14px', borderRadius: '10px', border: '1px solid #cbd5e1', fontSize: '14px', outline: 'none', boxSizing: 'border-box', width: '100%' }}
        />

        <button
          onClick={() => setOrdenFecha(prev => (prev === 'desc' ? 'asc' : 'desc'))}
          style={{
            background: '#eff6ff',
            color: '#1e40af',
            border: '1px solid #bfdbfe',
            padding: '11px 16px',
            borderRadius: '10px',
            cursor: 'pointer',
            fontSize: '13px',
            fontWeight: 'bold',
            whiteSpace: 'nowrap',
            width: esCelular ? '100%' : 'auto',
            textAlign: 'center'
          }}
        >
          {ordenFecha === 'desc' ? '📅 Más recientes primero ↓' : '📅 Más antiguas primero ↑'}
        </button>

        <button
          onClick={() => setAgruparPorPaciente(!agruparPorPaciente)}
          style={{
            background: agruparPorPaciente ? '#5b21b6' : '#f1f5f9',
            color: agruparPorPaciente ? '#ffffff' : '#475569',
            border: agruparPorPaciente ? '1px solid #5b21b6' : '1px solid #cbd5e1',
            padding: '11px 16px',
            borderRadius: '10px',
            cursor: 'pointer',
            fontSize: '13px',
            fontWeight: 'bold',
            transition: 'all 0.2s',
            whiteSpace: 'nowrap',
            width: esCelular ? '100%' : 'auto',
            textAlign: 'center'
          }}
        >
          {agruparPorPaciente ? '📋 Ver lista por fecha' : '👤 Agrupar por Paciente'}
        </button>
      </div>

      {cargando ? (
        <p style={{ textAlign: 'center', color: '#64748b', padding: '25px' }}>Cargando observaciones y tareas pendientes...</p>
      ) : filtradasOrdenadas.length === 0 ? (
        <div style={{ textAlign: 'center', color: '#64748b', fontStyle: 'italic', background: '#f8fafc', padding: '30px', borderRadius: '12px', border: '1px dashed #cbd5e1' }}>
          {tareas.length === 0 ? '✨ ¡Excelente! No hay observaciones ni tareas pendientes registradas.' : 'No se encontraron resultados con esa búsqueda.'}
        </div>
      ) : agruparPorPaciente ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
          {gruposPorPaciente.map(([grupoKey, tareasDelPaciente]) => {
            const primerItem = tareasDelPaciente[0];
            const nombrePaciente = (primerItem?.nombre || 'Sin Paciente Asignado').trim();
            return (
              <div key={grupoKey} style={{ background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '14px', padding: '16px', boxShadow: '0 4px 6px -1px rgba(0, 0, 0, 0.02)' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', borderBottom: '1px solid #e2e8f0', paddingBottom: '8px', marginBottom: '12px', flexWrap: 'wrap' }}>
                  <h4 style={{ margin: 0, fontSize: '15px', fontWeight: 'bold', color: '#1e3a8a', display: 'flex', alignItems: 'center', gap: '8px' }}>
                    👤 {nombrePaciente.toUpperCase()}
                    <span style={{ fontSize: '11px', background: '#dbeafe', color: '#1e40af', padding: '2px 8px', borderRadius: '12px', fontWeight: 'bold' }}>
                      {tareasDelPaciente.length} {tareasDelPaciente.length === 1 ? 'pendiente' : 'pendientes'}
                    </span>
                  </h4>
                  {onAbrirFicha && primerItem?.id_paciente && (
                    <button
                      onClick={() => onAbrirFicha({ id_paciente: primerItem.id_paciente, nombre_apellido: nombrePaciente })}
                      style={{ background: '#eff6ff', border: '1px solid #bfdbfe', color: '#1d4ed8', padding: '5px 10px', borderRadius: '6px', cursor: 'pointer', fontSize: '12px', fontWeight: 'bold' }}
                    >
                      📂 Ver Ficha
                    </button>
                  )}
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                  {tareasDelPaciente.map(t => (
                    <div key={t.id} style={{ background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: '10px', padding: '14px 16px', display: 'flex', flexDirection: esCelular ? 'column' : 'row', justifyContent: 'space-between', alignItems: esCelular ? 'stretch' : 'center', gap: '14px', boxShadow: '0 1px 3px rgba(0,0,0,0.01)' }}>
                      {editandoId === t.id ? (
                        <div style={{ flex: 1 }}>
                          <div style={{ display: 'flex', gap: '8px', alignItems: 'center', marginBottom: '6px' }}>
                            <span style={{ fontSize: '12px', fontWeight: 'bold', color: '#1e40af', background: '#eff6ff', padding: '2px 7px', borderRadius: '5px' }}>
                              📅 {formatearFechaAR(t.fecha)}
                            </span>
                          </div>
                          <textarea
                            value={editandoTexto}
                            onChange={(e) => setEditandoTexto(e.target.value)}
                            rows="2"
                            style={{ width: '100%', boxSizing: 'border-box', padding: '10px', border: '1px solid #c084fc', borderRadius: '8px', fontSize: '14px', fontFamily: 'inherit', resize: 'vertical', outline: 'none', marginBottom: '8px' }}
                          />
                          <div style={{ display: 'flex', gap: '8px' }}>
                            <button
                              onClick={() => guardarEdicion(t.id)}
                              style={{ background: '#5b21b6', color: '#fff', border: 'none', padding: '6px 12px', borderRadius: '6px', cursor: 'pointer', fontSize: '12px', fontWeight: 'bold' }}
                            >
                              💾 Guardar
                            </button>
                            <button
                              onClick={() => setEditandoId(null)}
                              style={{ background: '#e2e8f0', color: '#475569', border: 'none', padding: '6px 12px', borderRadius: '6px', cursor: 'pointer', fontSize: '12px', fontWeight: 'bold' }}
                            >
                              Cancelar
                            </button>
                          </div>
                        </div>
                      ) : (
                        <>
                          <div style={{ flex: 1 }}>
                            <div style={{ display: 'flex', gap: '8px', alignItems: 'center', marginBottom: '6px', flexWrap: 'wrap' }}>
                              <span style={{ fontSize: '12px', fontWeight: 'bold', color: '#1e40af', background: '#eff6ff', border: '1px solid #dbeafe', padding: '2px 8px', borderRadius: '6px' }}>
                                📅 {formatearFechaAR(t.fecha)}
                              </span>
                              <span style={{ fontSize: '11px', background: '#fef3c7', color: '#b45309', fontWeight: 'bold', padding: '2px 7px', borderRadius: '4px' }}>
                                PENDIENTE
                              </span>
                            </div>
                            <p style={{ margin: 0, fontSize: '14px', color: '#334155', whiteSpace: 'pre-line', lineHeight: '1.45' }}>{t.tarea}</p>
                          </div>
                          <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexShrink: 0, width: esCelular ? '100%' : 'auto', justifyContent: esCelular ? 'stretch' : 'flex-start' }}>
                            <button
                              onClick={() => {
                                setEditandoId(t.id);
                                setEditandoTexto(t.tarea);
                              }}
                              style={{ flex: esCelular ? 1 : 'none', textAlign: 'center', background: 'transparent', border: '1px solid #cbd5e1', color: '#475569', padding: '8px 12px', borderRadius: '6px', cursor: 'pointer', fontSize: '12px', fontWeight: 'bold' }}
                            >
                              ✏️ Editar
                            </button>
                            <button
                              onClick={() => marcarRealizada(t.id)}
                              style={{ flex: esCelular ? 1 : 'none', textAlign: 'center', background: '#10b981', color: '#fff', border: 'none', padding: '8px 12px', borderRadius: '6px', cursor: 'pointer', fontSize: '12px', fontWeight: 'bold' }}
                            >
                              ✓ Completar
                            </button>
                          </div>
                        </>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        /* Vista Principal: Todas las observaciones y tareas pendientes ordenadas estrictamente por fecha descendente */
        <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
          {filtradasOrdenadas.map(t => (
            <div
              key={t.id}
              style={{
                background: '#ffffff',
                border: '1px solid #e2e8f0',
                borderLeft: '4px solid #7c3aed',
                borderRadius: '10px',
                padding: '14px 16px',
                display: 'flex',
                flexDirection: esCelular ? 'column' : 'row',
                justifyContent: 'space-between',
                alignItems: esCelular ? 'stretch' : 'center',
                gap: esCelular ? '10px' : '18px',
                boxShadow: '0 2px 4px rgba(0,0,0,0.03)'
              }}
            >
              {editandoId === t.id ? (
                <div style={{ flex: 1 }}>
                  <div style={{ display: 'flex', gap: '8px', alignItems: 'center', marginBottom: '6px', flexWrap: 'wrap' }}>
                    <span style={{ fontSize: '12px', fontWeight: 'bold', color: '#1e40af', background: '#eff6ff', padding: '2px 8px', borderRadius: '6px' }}>
                      📅 {formatearFechaAR(t.fecha)}
                    </span>
                    <span style={{ fontSize: '14px', fontWeight: 'bold', color: '#0f172a' }}>👤 {(t.nombre || 'Sin paciente').trim().toUpperCase()}</span>
                  </div>
                  <textarea
                    value={editandoTexto}
                    onChange={(e) => setEditandoTexto(e.target.value)}
                    rows="3"
                    style={{ width: '100%', boxSizing: 'border-box', padding: '10px', border: '1px solid #c084fc', borderRadius: '8px', fontSize: '14px', fontFamily: 'inherit', resize: 'vertical', outline: 'none', marginBottom: '8px' }}
                  />
                  <div style={{ display: 'flex', gap: '8px' }}>
                    <button
                      onClick={() => guardarEdicion(t.id)}
                      style={{ background: '#5b21b6', color: '#fff', border: 'none', padding: '6px 12px', borderRadius: '6px', cursor: 'pointer', fontSize: '12px', fontWeight: 'bold' }}
                    >
                      💾 Guardar
                    </button>
                    <button
                      onClick={() => setEditandoId(null)}
                      style={{ background: '#e2e8f0', color: '#475569', border: 'none', padding: '6px 12px', borderRadius: '6px', cursor: 'pointer', fontSize: '12px', fontWeight: 'bold' }}
                    >
                      Cancelar
                    </button>
                  </div>
                </div>
              ) : (
                <>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ display: 'flex', gap: '8px', alignItems: 'center', marginBottom: '6px', flexWrap: 'wrap' }}>
                      <span style={{ fontSize: '12px', fontWeight: '800', color: '#1e40af', background: '#eff6ff', border: '1px solid #bfdbfe', padding: '3px 8px', borderRadius: '6px' }}>
                        📅 {formatearFechaAR(t.fecha)}
                      </span>
                      <span style={{ fontSize: '14px', fontWeight: 'bold', color: '#0f172a' }}>
                        👤 {(t.nombre || 'Sin paciente').trim().toUpperCase()}
                      </span>
                      <span style={{ fontSize: '10.5px', background: '#fef3c7', color: '#b45309', fontWeight: 'bold', padding: '2px 7px', borderRadius: '4px' }}>
                        PENDIENTE
                      </span>
                    </div>
                    <p style={{ margin: 0, fontSize: '14px', color: '#334155', whiteSpace: 'pre-line', lineHeight: '1.45', wordBreak: 'break-word' }}>
                      {t.tarea}
                    </p>
                  </div>

                  <div style={{ display: 'flex', gap: '6px', alignItems: 'center', flexShrink: 0, width: esCelular ? '100%' : 'auto', flexWrap: 'wrap' }}>
                    {onAbrirFicha && t.id_paciente && (
                      <button
                        onClick={() => onAbrirFicha({ id_paciente: t.id_paciente, nombre_apellido: t.nombre })}
                        style={{ flex: esCelular ? 1 : 'none', textAlign: 'center', background: '#eff6ff', border: '1px solid #bfdbfe', color: '#1d4ed8', padding: '8px 11px', borderRadius: '8px', cursor: 'pointer', fontSize: '12px', fontWeight: 'bold' }}
                      >
                        📂 Ficha
                      </button>
                    )}
                    <button
                      onClick={() => {
                        setEditandoId(t.id);
                        setEditandoTexto(t.tarea);
                      }}
                      style={{ flex: esCelular ? 1 : 'none', textAlign: 'center', background: 'transparent', border: '1px solid #cbd5e1', color: '#475569', padding: '8px 12px', borderRadius: '8px', cursor: 'pointer', fontSize: '12px', fontWeight: 'bold' }}
                    >
                      ✏️ Editar
                    </button>
                    <button
                      onClick={() => marcarRealizada(t.id)}
                      style={{ flex: esCelular ? 1 : 'none', textAlign: 'center', background: '#10b981', color: '#fff', border: 'none', padding: '8px 12px', borderRadius: '8px', cursor: 'pointer', fontSize: '12px', fontWeight: 'bold' }}
                    >
                      ✓ Completar
                    </button>
                  </div>
                </>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
