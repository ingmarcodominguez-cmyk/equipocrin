import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase.js'
import { jsPDF } from 'jspdf'
import html2canvas from 'html2canvas'

const parsearImporte = (val) => {
  if (val === null || val === undefined || val === '') return 0;
  if (typeof val === 'number') return val;
  
  const str = String(val).trim()
    .replace(/\s/g, '')
    .replace(/\$/g, '');

  if (str.includes(',')) {
    const limpio = str.replace(/\./g, '').replace(',', '.');
    const num = parseFloat(limpio);
    return isNaN(num) ? 0 : num;
  }
  
  if (str.includes('.')) {
    const partes = str.split('.');
    if (partes.length > 2 || partes[1].length === 3) {
      const limpio = str.replace(/\./g, '');
      const num = parseFloat(limpio);
      return isNaN(num) ? 0 : num;
    }
  }

  const num = parseFloat(str);
  return isNaN(num) ? 0 : num;
};

const limpiarTelefono = (tel) => {
  if (!tel) return '';
  let limpio = String(tel).replace(/\D/g, '');
  if (limpio.startsWith('0')) limpio = limpio.substring(1);
  if (!limpio.startsWith('54')) {
    if (limpio.length === 10) {
      limpio = '549' + limpio;
    } else {
      limpio = '54' + limpio;
    }
  }
  return limpio;
};

const DIAS_GRILLA = ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes'];
const FILAS_GRILLA = 4;
const HORARIOS_SUGERIDOS = [
  '09:00', '09:45', '10:30', '11:15', '12:00', '12:45',
  '14:00', '14:45', '15:30', '16:15', '17:00', '17:45', '18:30', '19:15', '20:00'
];

const crearGrillaVacia = (numero) => ({
  titulo: `Opción ${numero}`,
  filas: Array.from({ length: FILAS_GRILLA }, () =>
    Array.from({ length: DIAS_GRILLA.length }, () => ({ hora: '', profesional: '' }))
  )
});

const esModalidadTratamiento = (texto) =>
  (texto || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .includes('tratamiento');

export default function Presupuesto({ onVolver }) {
  const [listaPacientes, setListaPacientes] = useState([])
  const [cargandoPacientes, setCargandoPacientes] = useState(false)
  const [listaProfesionales, setListaProfesionales] = useState([])

  // Estados del Formulario
  const [fechaPresupuesto, setFechaPresupuesto] = useState(
    localStorage.getItem('crin_fecha_trabajo_simulada') || new Date().toISOString().split('T')[0]
  );
  const [nombrePaciente, setNombrePaciente] = useState('');
  const [dniPaciente, setDniPaciente] = useState('');
  const [modalidadPresupuesto, setModalidadPresupuesto] = useState('');
  const [horariosPresupuesto, setHorariosPresupuesto] = useState('');
  const [cantidadOpcionesGrilla, setCantidadOpcionesGrilla] = useState(0); // 0 = sin grilla, 1, 2 o 3 opciones
  const [grillasOpciones, setGrillasOpciones] = useState(() => [
    crearGrillaVacia(1),
    crearGrillaVacia(2),
    crearGrillaVacia(3)
  ]);
  const [valorPresupuesto, setValorPresupuesto] = useState('');
  const [vencimientoPresupuesto, setVencimientoPresupuesto] = useState('Del 1 al 10 de cada mes');
  const [conceptoPago1, setConceptoPago1] = useState('Obra Social (Subsidio de Salud)');
  const [montoPago1, setMontoPago1] = useState('');
  const [conceptoPago2, setConceptoPago2] = useState('Efectivo / Transferencia / Tarjeta');
  const [montoPago2, setMontoPago2] = useState('');
  const [conceptoPago3, setConceptoPago3] = useState('');
  const [montoPago3, setMontoPago3] = useState('');
  const [conceptoPago4, setConceptoPago4] = useState('');
  const [montoPago4, setMontoPago4] = useState('');
  const [incluirFirma, setIncluirFirma] = useState(false);
  const [idPacienteSeleccionado, setIdPacienteSeleccionado] = useState(null);
  const [subiendoPdf, setSubiendoPdf] = useState(false);
  const [creadoDocId, setCreadoDocId] = useState(null);
  const [telefonoPaciente, setTelefonoPaciente] = useState('');

  // Cargar lista de pacientes y profesionales para autocompletar
  useEffect(() => {
    async function cargarDatosIniciales() {
      setCargandoPacientes(true)
      try {
        const [{ data, error }, { data: usersData }, { data: prestData }] = await Promise.all([
          supabase
            .from('pacientes_motor')
            .select('id_paciente, nombre_apellido, dni, tel_padres, tel_alternativo')
            .order('nombre_apellido', { ascending: true }),
          supabase
            .from('users')
            .select('nombre')
            .order('nombre', { ascending: true }),
          supabase
            .from('prestadores_motor')
            .select('nombre_prestador')
            .order('nombre_prestador', { ascending: true })
        ]);

        if (error) throw error
        if (data) setListaPacientes(data)

        const profSet = new Set();
        (usersData || []).forEach(u => {
          const limpio = (u.nombre || '').replace(/\s*\(POR SESION\)\s*/i, '').trim();
          if (limpio && limpio.toUpperCase() !== 'MARCO DOMINGUEZ') profSet.add(limpio);
        });
        (prestData || []).forEach(p => {
          const limpio = (p.nombre_prestador || '').trim();
          if (limpio) profSet.add(limpio);
        });
        setListaProfesionales(Array.from(profSet).sort((a, b) => a.localeCompare(b)));
      } catch (err) {
        console.error("Error al cargar datos para presupuesto:", err)
      } finally {
        setCargandoPacientes(false)
      }
    }
    cargarDatosIniciales()
  }, [])

  const handleModalidadChange = (valor) => {
    setModalidadPresupuesto(valor);
    if (esModalidadTratamiento(valor) && cantidadOpcionesGrilla === 0) {
      setCantidadOpcionesGrilla(1);
    }
  };

  const handleCeldaGrillaChange = (opcionIdx, filaIdx, diaIdx, campo, valor) => {
    setGrillasOpciones(prev =>
      prev.map((opt, oI) => {
        if (oI !== opcionIdx) return opt;
        return {
          ...opt,
          filas: opt.filas.map((fila, fI) => {
            if (fI !== filaIdx) return fila;
            return fila.map((celda, dI) =>
              dI === diaIdx ? { ...celda, [campo]: valor } : celda
            );
          })
        };
      })
    );
  };

  const handleTituloGrillaChange = (opcionIdx, nuevoTitulo) => {
    setGrillasOpciones(prev =>
      prev.map((opt, oI) => (oI === opcionIdx ? { ...opt, titulo: nuevoTitulo } : opt))
    );
  };

  const handleLimpiarGrilla = (opcionIdx) => {
    setGrillasOpciones(prev =>
      prev.map((opt, oI) => (oI === opcionIdx ? crearGrillaVacia(opcionIdx + 1) : opt))
    );
  };

  const handleSeleccionarPacienteExistente = (e) => {
    const pId = e.target.value;
    if (!pId) {
      setNombrePaciente('');
      setDniPaciente('');
      setIdPacienteSeleccionado(null);
      setTelefonoPaciente('');
      setCreadoDocId(null);
      return;
    }

    const paciente = listaPacientes.find(p => String(p.id_paciente) === String(pId));
    if (paciente) {
      setNombrePaciente(paciente.nombre_apellido || '');
      setDniPaciente(paciente.dni || '');
      setIdPacienteSeleccionado(paciente.id_paciente);
      setTelefonoPaciente(paciente.tel_padres || paciente.tel_alternativo || '');
      setCreadoDocId(null); // Resetear documento creado para obligar a guardar el nuevo
    }
  };

  const handleTotalChange = (val) => {
    setValorPresupuesto(val);
    const total = parsearImporte(val);
    const m1 = parsearImporte(montoPago1);
    if (montoPago1 === '') {
      setMontoPago2(total > 0 ? String(total) : '');
    } else {
      const rem2 = Math.max(0, total - m1);
      setMontoPago2(rem2 > 0 ? String(rem2) : '');
    }
    setMontoPago3('');
    setMontoPago4('');
  };

  const handleMonto1Change = (val) => {
    setMontoPago1(val);
    const total = parsearImporte(valorPresupuesto);
    const m1 = parsearImporte(val);
    const rem2 = Math.max(0, total - m1);
    setMontoPago2(rem2 > 0 ? String(rem2) : '');
    setMontoPago3('');
    setMontoPago4('');
  };

  const handleMonto2Change = (val) => {
    setMontoPago2(val);
    const total = parsearImporte(valorPresupuesto);
    const m1 = parsearImporte(montoPago1);
    const m2 = parsearImporte(val);
    const rem3 = Math.max(0, total - m1 - m2);
    setMontoPago3(rem3 > 0 ? String(rem3) : '');
    setMontoPago4('');
  };

  const handleMonto3Change = (val) => {
    setMontoPago3(val);
    const total = parsearImporte(valorPresupuesto);
    const m1 = parsearImporte(montoPago1);
    const m2 = parsearImporte(montoPago2);
    const m3 = parsearImporte(val);
    const rem4 = Math.max(0, total - m1 - m2 - m3);
    setMontoPago4(rem4 > 0 ? String(rem4) : '');
  };

  const handleGuardarPdf = async () => {
    if (!idPacienteSeleccionado) {
      alert("Para guardar en la nube de Supabase y poder enviar por WhatsApp (con los botones de Aceptar/Rechazar), tenés que seleccionar un paciente registrado de la lista.\n\nSi es un paciente nuevo, registralo primero en la pestaña de Pacientes.");
      return;
    }
    if (!nombrePaciente.trim()) {
      alert("Por favor, ingresá el nombre del paciente antes de guardar.");
      return;
    }
    
    setSubiendoPdf(true);
    setCreadoDocId(null);
    try {
      // Compilar los datos del presupuesto en un objeto JSON
      const datosPresupuesto = {
        fecha: fechaPresupuesto,
        paciente: nombrePaciente,
        dni: dniPaciente,
        modalidad: modalidadPresupuesto,
        horarios: horariosPresupuesto,
        grillasHorarios: cantidadOpcionesGrilla > 0
          ? grillasOpciones.slice(0, cantidadOpcionesGrilla)
          : [],
        total: valorPresupuesto,
        vencimiento: vencimientoPresupuesto,
        incluirFirma: incluirFirma,
        pagos: [
          { c: conceptoPago1, m: montoPago1 },
          { c: conceptoPago2, m: montoPago2 },
          { c: conceptoPago3, m: montoPago3 },
          { c: conceptoPago4, m: montoPago4 }
        ]
      };

      const pathStorageJson = `JSON:${JSON.stringify(datosPresupuesto)}`;

      // Registrar en la tabla de base de datos 'documentos_pacientes'
      const { data: dbData, error: dbError } = await supabase
        .from('documentos_pacientes')
        .insert({
          id_paciente_excel: idPacienteSeleccionado,
          nombre_archivo: `[PENDIENTE] Presupuesto - ${nombrePaciente}`,
          url_storage: pathStorageJson,
          fecha_subida: new Date().toISOString()
        })
        .select();

      if (dbError) {
        throw dbError;
      }

      if (dbData && dbData.length > 0) {
        setCreadoDocId(dbData[0].id);
      }

      const publicLink = `https://equipocrin.vercel.app/?presupuesto=${dbData[0].id}`;
      alert(`¡Presupuesto guardado y vinculado con éxito en la nube de Supabase!\n\nA partir de ahora figurará en la sección "Documentos" del paciente.\n\nEnlace público:\n${publicLink}\n\nYa podés enviarlo por WhatsApp presionando el botón correspondiente.`);
    } catch (err) {
      console.error("Error al guardar presupuesto en nube:", err);
      alert(`Error al guardar el presupuesto en la nube: ${err.message}`);
    } finally {
      setSubiendoPdf(false);
    }
  };

  const handleEnviarWhatsApp = () => {
    if (!creadoDocId) {
      alert("Por favor, guardá primero el presupuesto en Supabase antes de enviarlo.");
      return;
    }
    const publicLink = `https://equipocrin.vercel.app/?presupuesto=${creadoDocId}`;
    const textoMsg = `¡Hola! Le compartimos el presupuesto del tratamiento para ${nombrePaciente}. Puede revisarlo, descargarlo y confirmarlo (Aceptar o Rechazar) ingresando en este link:\n\n${publicLink}`;
    
    const telLimpio = limpiarTelefono(telefonoPaciente);
    if (telLimpio) {
      const url = `https://wa.me/${telLimpio}?text=${encodeURIComponent(textoMsg)}`;
      window.open(url, '_blank');
    } else {
      const url = `https://wa.me/?text=${encodeURIComponent(textoMsg)}`;
      window.open(url, '_blank');
    }
  };

  return (
    <div style={{ padding: '0', backgroundColor: '#ffffff', color: '#1e293b', fontSize: '14px', minHeight: '100vh', display: 'flex', flexDirection: 'column' }}>
      
      {/* Estilo para impresión */}
      <style>{`
        @media print {
          /* Ocultamos todo en la página */
          body * {
            visibility: hidden !important;
          }
          /* Hacemos visible el área de presupuesto y sus hijos */
          #printable-presupuesto-area, #printable-presupuesto-area * {
            visibility: visible !important;
          }
          /* Forzamos que ocupe toda la pantalla de impresión */
          #printable-presupuesto-area {
            position: absolute !important;
            left: 0 !important;
            top: 0 !important;
            width: 100% !important;
            background: #ffffff !important;
            color: #000000 !important;
            padding: 25px 30px !important;
            box-shadow: none !important;
            border: none !important;
            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
          }
          .presupuesto-grilla-bloque {
            page-break-inside: avoid !important;
            break-inside: avoid !important;
          }
          /* Ocultar botones de navegación y configuración durante impresión */
          .no-print {
            display: none !important;
          }
        }
      `}</style>

      {/* Cabecera no imprimible */}
      <div className="no-print" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '2px solid #cbd5e1', paddingBottom: '15px', marginBottom: '25px' }}>
        <div>
          <h2 style={{ color: '#1e293b', margin: 0, fontSize: '22px', fontWeight: 'bold' }}>📄 Generador de Presupuesto</h2>
          <p style={{ margin: '4px 0 0 0', fontSize: '13px', color: '#64748b' }}>Escribí los datos para un nuevo paciente potencial o seleccioná uno existente.</p>
        </div>
        <button
          onClick={onVolver}
          style={{ background: '#64748b', color: '#fff', border: 'none', padding: '8px 16px', borderRadius: '6px', cursor: 'pointer', fontWeight: '500', transition: 'background 0.2s' }}
          onMouseOver={(e) => e.target.style.background = '#475569'}
          onMouseOut={(e) => e.target.style.background = '#64748b'}
        >
          ← Volver al Menú Principal
        </button>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(420px, 1fr))', gap: '28px', alignItems: 'start', marginBottom: '40px' }}>
        
        {/* Formulario de Configuración (Izquierda) */}
        <div className="no-print" style={{ background: '#f8fafc', padding: '25px', borderRadius: '14px', border: '1px solid #e2e8f0', display: 'flex', flexDirection: 'column', gap: '15px' }}>
          <h3 style={{ margin: '0 0 10px 0', fontSize: '16px', color: '#1e293b', fontWeight: 'bold', borderBottom: '1px solid #e2e8f0', paddingBottom: '8px' }}>⚙️ Datos del Presupuesto</h3>
          
          {/* Autocompletar desde paciente existente */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', background: '#eff6ff', padding: '12px', borderRadius: '8px', border: '1px solid #bfdbfe' }}>
            <label style={{ fontSize: '12px', fontWeight: 'bold', color: '#1e40af' }}>¿Auto-completar con Paciente Existente?</label>
            <select 
              onChange={handleSeleccionarPacienteExistente}
              defaultValue=""
              style={{ padding: '8px', borderRadius: '6px', border: '1px solid #93c5fd', fontSize: '13px', background: '#fff', outline: 'none' }}
            >
              <option value="">-- Seleccionar Paciente Registrado (Opcional) --</option>
              {listaPacientes.map(p => (
                <option key={p.id_paciente} value={p.id_paciente}>{p.nombre_apellido} {p.dni ? `(DNI: ${p.dni})` : ''}</option>
              ))}
            </select>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
            <label style={{ fontSize: '12px', fontWeight: 'bold', color: '#475569' }}>Nombre del Paciente:</label>
            <input 
              type="text" 
              placeholder="Ej: Juan Pérez" 
              value={nombrePaciente} 
              onChange={(e) => setNombrePaciente(e.target.value)}
              style={{ padding: '8px 12px', borderRadius: '8px', border: '1px solid #cbd5e1', fontSize: '14px' }}
            />
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
            <label style={{ fontSize: '12px', fontWeight: 'bold', color: '#475569' }}>DNI del Paciente (Opcional):</label>
            <input 
              type="text" 
              placeholder="Ej: 12.345.678" 
              value={dniPaciente} 
              onChange={(e) => setDniPaciente(e.target.value)}
              style={{ padding: '8px 12px', borderRadius: '8px', border: '1px solid #cbd5e1', fontSize: '14px' }}
            />
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
            <label style={{ fontSize: '12px', fontWeight: 'bold', color: '#475569' }}>Fecha de Emisión:</label>
            <input 
              type="date" 
              value={fechaPresupuesto} 
              onChange={(e) => setFechaPresupuesto(e.target.value)}
              style={{ padding: '8px 12px', borderRadius: '8px', border: '1px solid #cbd5e1', fontSize: '14px' }}
            />
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
            <label style={{ fontSize: '12px', fontWeight: 'bold', color: '#475569' }}>Modalidad del Tratamiento:</label>
            <input 
              type="text" 
              placeholder="Ej: Tratamiento / Taller de Estimulación / Módulo Integral" 
              value={modalidadPresupuesto} 
              onChange={(e) => handleModalidadChange(e.target.value)}
              style={{ padding: '8px 12px', borderRadius: '8px', border: '1px solid #cbd5e1', fontSize: '14px' }}
            />
            <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', marginTop: '4px' }}>
              {['Tratamiento', 'Módulo de Tratamiento', 'Tratamiento Neurocognitivo', 'Módulo Integral', 'Taller'].map(m => {
                const activo = modalidadPresupuesto.trim().toLowerCase() === m.toLowerCase();
                return (
                  <button
                    key={m}
                    type="button"
                    onClick={() => handleModalidadChange(m)}
                    style={{
                      fontSize: '11px',
                      padding: '4px 9px',
                      borderRadius: '12px',
                      background: activo ? '#1d4ed8' : '#dbeafe',
                      border: 'none',
                      color: activo ? '#ffffff' : '#1e40af',
                      fontWeight: activo ? 'bold' : '600',
                      cursor: 'pointer'
                    }}
                  >
                    {m}
                  </button>
                );
              })}
            </div>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
            <label style={{ fontSize: '12px', fontWeight: 'bold', color: '#475569' }}>Horarios / Frecuencia (Texto libre opcional):</label>
            <input 
              type="text" 
              placeholder="Ej: Lunes y Miércoles 16:00 hs / 2 sesiones semanales" 
              value={horariosPresupuesto} 
              onChange={(e) => setHorariosPresupuesto(e.target.value)}
              style={{ padding: '8px 12px', borderRadius: '8px', border: '1px solid #cbd5e1', fontSize: '14px' }}
            />
          </div>

          {/* Selector y Grillas de Horarios y Profesionales (Lunes a Viernes, 4 filas por opción) */}
          <div style={{
            background: (esModalidadTratamiento(modalidadPresupuesto) || cantidadOpcionesGrilla > 0) ? '#eff6ff' : '#f1f5f9',
            border: (esModalidadTratamiento(modalidadPresupuesto) || cantidadOpcionesGrilla > 0) ? '1.5px solid #93c5fd' : '1px solid #cbd5e1',
            borderRadius: '10px',
            padding: '12px',
            display: 'flex',
            flexDirection: 'column',
            gap: '10px'
          }}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
              <label style={{ fontSize: '12px', fontWeight: 'bold', color: '#1e3a8a', display: 'flex', alignItems: 'center', gap: '6px' }}>
                📅 Grillas de Horarios y Profesionales (Lun a Vie)
              </label>
              <span style={{ fontSize: '11px', color: '#475569' }}>
                Seleccioná cuántas opciones querés ofrecer (cada grilla tiene 5 días y 4 filas):
              </span>
              <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', marginTop: '2px' }}>
                {[
                  { val: 0, label: 'Sin grilla' },
                  { val: 1, label: '1 Opción' },
                  { val: 2, label: '2 Opciones' },
                  { val: 3, label: '3 Opciones' }
                ].map(item => {
                  const sel = cantidadOpcionesGrilla === item.val;
                  return (
                    <button
                      key={item.val}
                      type="button"
                      onClick={() => setCantidadOpcionesGrilla(item.val)}
                      style={{
                        flex: 1,
                        minWidth: '72px',
                        padding: '6px 8px',
                        borderRadius: '8px',
                        border: sel ? '1.5px solid #1d4ed8' : '1px solid #cbd5e1',
                        background: sel ? '#1d4ed8' : '#ffffff',
                        color: sel ? '#ffffff' : '#334155',
                        fontSize: '12px',
                        fontWeight: 'bold',
                        cursor: 'pointer',
                        transition: 'all 0.15s'
                      }}
                    >
                      {item.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <datalist id="presupuesto-lista-horarios">
              {HORARIOS_SUGERIDOS.map(h => <option key={h} value={h} />)}
            </datalist>
            <datalist id="presupuesto-lista-profesionales">
              {listaProfesionales.map(prof => <option key={prof} value={prof} />)}
            </datalist>

            {cantidadOpcionesGrilla > 0 && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', marginTop: '4px' }}>
                {grillasOpciones.slice(0, cantidadOpcionesGrilla).map((grilla, optIdx) => (
                  <div
                    key={optIdx}
                    style={{
                      background: '#ffffff',
                      border: '1px solid #bfdbfe',
                      borderRadius: '8px',
                      padding: '10px',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '8px'
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
                      <input
                        type="text"
                        value={grilla.titulo}
                        onChange={(e) => handleTituloGrillaChange(optIdx, e.target.value)}
                        placeholder={`Opción ${optIdx + 1}`}
                        style={{
                          flex: 1,
                          padding: '5px 8px',
                          borderRadius: '6px',
                          border: '1px solid #cbd5e1',
                          fontSize: '12.5px',
                          fontWeight: 'bold',
                          color: '#1e3a8a',
                          background: '#f8fafc'
                        }}
                      />
                      <button
                        type="button"
                        onClick={() => handleLimpiarGrilla(optIdx)}
                        title="Vaciar esta grilla"
                        style={{
                          padding: '5px 8px',
                          borderRadius: '6px',
                          border: '1px solid #fecaca',
                          background: '#fef2f2',
                          color: '#b91c1c',
                          fontSize: '11px',
                          fontWeight: 'bold',
                          cursor: 'pointer',
                          whiteSpace: 'nowrap'
                        }}
                      >
                        🧹 Limpiar
                      </button>
                    </div>

                    <div style={{ overflowX: 'auto' }}>
                      <table style={{ width: '100%', minWidth: '470px', borderCollapse: 'collapse', tableLayout: 'fixed' }}>
                        <thead>
                          <tr style={{ background: '#1e3a8a', color: '#ffffff' }}>
                            {DIAS_GRILLA.map(dia => (
                              <th
                                key={dia}
                                style={{
                                  padding: '5px 4px',
                                  fontSize: '11px',
                                  fontWeight: 'bold',
                                  textAlign: 'center',
                                  border: '1px solid #1e40af',
                                  width: '20%'
                                }}
                              >
                                {dia}
                              </th>
                            ))}
                          </tr>
                        </thead>
                        <tbody>
                          {grilla.filas.map((fila, filaIdx) => (
                            <tr key={filaIdx} style={{ background: filaIdx % 2 === 0 ? '#ffffff' : '#f8fafc' }}>
                              {fila.map((celda, diaIdx) => (
                                <td
                                  key={diaIdx}
                                  style={{
                                    border: '1px solid #cbd5e1',
                                    padding: '4px',
                                    verticalAlign: 'top'
                                  }}
                                >
                                  <input
                                    type="text"
                                    list="presupuesto-lista-horarios"
                                    placeholder="Hora"
                                    value={celda.hora}
                                    onChange={(e) => handleCeldaGrillaChange(optIdx, filaIdx, diaIdx, 'hora', e.target.value)}
                                    style={{
                                      width: '100%',
                                      boxSizing: 'border-box',
                                      padding: '3px 4px',
                                      marginBottom: '3px',
                                      border: '1px solid #e2e8f0',
                                      borderRadius: '4px',
                                      fontSize: '11px',
                                      fontWeight: 'bold',
                                      color: '#1e3a8a',
                                      background: '#fff'
                                    }}
                                  />
                                  <input
                                    type="text"
                                    list="presupuesto-lista-profesionales"
                                    placeholder="Profesional"
                                    value={celda.profesional}
                                    onChange={(e) => handleCeldaGrillaChange(optIdx, filaIdx, diaIdx, 'profesional', e.target.value)}
                                    style={{
                                      width: '100%',
                                      boxSizing: 'border-box',
                                      padding: '3px 4px',
                                      border: '1px solid #e2e8f0',
                                      borderRadius: '4px',
                                      fontSize: '10.5px',
                                      color: '#334155',
                                      background: '#fff'
                                    }}
                                  />
                                </td>
                              ))}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
            <label style={{ fontSize: '12px', fontWeight: 'bold', color: '#475569' }}>Valor de la Cuota:</label>
            <div style={{ display: 'flex', alignItems: 'center', background: '#fff', border: '1px solid #cbd5e1', borderRadius: '8px', paddingLeft: '12px', overflow: 'hidden' }}>
              <span style={{ color: '#64748b', fontWeight: 'bold', fontSize: '14px' }}>$</span>
              <input 
                type="text" 
                placeholder="Ej: 330000" 
                value={valorPresupuesto} 
                onChange={(e) => handleTotalChange(e.target.value)}
                style={{ border: 'none', outline: 'none', padding: '8px 12px 8px 6px', fontSize: '14px', width: '100%', background: 'transparent' }}
              />
            </div>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
            <label style={{ fontSize: '12px', fontWeight: 'bold', color: '#475569' }}>Fecha de Vencimiento de Cuotas:</label>
            <input 
              type="text" 
              value={vencimientoPresupuesto} 
              onChange={(e) => setVencimientoPresupuesto(e.target.value)}
              style={{ padding: '8px 12px', borderRadius: '8px', border: '1px solid #cbd5e1', fontSize: '14px' }}
            />
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
            <label style={{ fontSize: '12px', fontWeight: 'bold', color: '#475569' }}>Detalle de Formas de Pago (Concepto y Monto):</label>
            
            {/* Fila 1 */}
            <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
              <input 
                type="text" 
                placeholder="Concepto 1 (ej: Subsidio de Salud)" 
                value={conceptoPago1} 
                onChange={(e) => setConceptoPago1(e.target.value)}
                style={{ flex: 2, padding: '8px 12px', borderRadius: '8px', border: '1px solid #cbd5e1', fontSize: '13px' }}
              />
              <div style={{ flex: 1, display: 'flex', alignItems: 'center', background: '#fff', border: '1px solid #cbd5e1', borderRadius: '8px', paddingLeft: '10px', overflow: 'hidden' }}>
                <span style={{ color: '#64748b', fontWeight: 'bold', fontSize: '13px' }}>$</span>
                <input 
                  type="text" 
                  placeholder="Monto" 
                  value={montoPago1} 
                  onChange={(e) => handleMonto1Change(e.target.value)}
                  style={{ border: 'none', outline: 'none', padding: '8px 10px 8px 4px', fontSize: '13px', width: '100%', background: 'transparent' }}
                />
              </div>
            </div>

            {/* Fila 2 */}
            <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
              <input 
                type="text" 
                placeholder="Concepto 2 (ej: Efectivo)" 
                value={conceptoPago2} 
                onChange={(e) => setConceptoPago2(e.target.value)}
                style={{ flex: 2, padding: '8px 12px', borderRadius: '8px', border: '1px solid #cbd5e1', fontSize: '13px' }}
              />
              <div style={{ flex: 1, display: 'flex', alignItems: 'center', background: '#fff', border: '1px solid #cbd5e1', borderRadius: '8px', paddingLeft: '10px', overflow: 'hidden' }}>
                <span style={{ color: '#64748b', fontWeight: 'bold', fontSize: '13px' }}>$</span>
                <input 
                  type="text" 
                  placeholder="Monto" 
                  value={montoPago2} 
                  onChange={(e) => handleMonto2Change(e.target.value)}
                  style={{ border: 'none', outline: 'none', padding: '8px 10px 8px 4px', fontSize: '13px', width: '100%', background: 'transparent' }}
                />
              </div>
            </div>

            {/* Fila 3 */}
            <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
              <input 
                type="text" 
                placeholder="Concepto 3 (ej: Transferencia)" 
                value={conceptoPago3} 
                onChange={(e) => setConceptoPago3(e.target.value)}
                style={{ flex: 2, padding: '8px 12px', borderRadius: '8px', border: '1px solid #cbd5e1', fontSize: '13px' }}
              />
              <div style={{ flex: 1, display: 'flex', alignItems: 'center', background: '#fff', border: '1px solid #cbd5e1', borderRadius: '8px', paddingLeft: '10px', overflow: 'hidden' }}>
                <span style={{ color: '#64748b', fontWeight: 'bold', fontSize: '13px' }}>$</span>
                <input 
                  type="text" 
                  placeholder="Monto" 
                  value={montoPago3} 
                  onChange={(e) => handleMonto3Change(e.target.value)}
                  style={{ border: 'none', outline: 'none', padding: '8px 10px 8px 4px', fontSize: '13px', width: '100%', background: 'transparent' }}
                />
              </div>
            </div>

            {/* Fila 4 */}
            <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
              <input 
                type="text" 
                placeholder="Concepto 4 (ej: Tarjeta de Crédito)" 
                value={conceptoPago4} 
                onChange={(e) => setConceptoPago4(e.target.value)}
                style={{ flex: 2, padding: '8px 12px', borderRadius: '8px', border: '1px solid #cbd5e1', fontSize: '13px' }}
              />
              <div style={{ flex: 1, display: 'flex', alignItems: 'center', background: '#fff', border: '1px solid #cbd5e1', borderRadius: '8px', paddingLeft: '10px', overflow: 'hidden' }}>
                <span style={{ color: '#64748b', fontWeight: 'bold', fontSize: '13px' }}>$</span>
                <input 
                  type="text" 
                  placeholder="Monto" 
                  value={montoPago4} 
                  onChange={(e) => setMontoPago4(e.target.value)}
                  style={{ border: 'none', outline: 'none', padding: '8px 10px 8px 4px', fontSize: '13px', width: '100%', background: 'transparent' }}
                />
              </div>
            </div>
          </div>

          <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '13px', cursor: 'pointer', background: '#f5f3ff', padding: '10px', borderRadius: '8px', border: '1px solid #ddd', marginTop: '10px' }}>
            <input 
              type="checkbox" 
              checked={incluirFirma} 
              onChange={(e) => setIncluirFirma(e.target.checked)}
            />
            <strong>🖋️ Incluir Firma Digital de la Coordinación</strong>
          </label>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', marginTop: '10px' }}>
            <button
              onClick={() => window.print()}
              style={{ background: '#7c3aed', color: '#fff', border: 'none', padding: '12px 20px', borderRadius: '10px', fontWeight: 'bold', cursor: 'pointer', fontSize: '15px', boxShadow: '0 4px 6px rgba(124, 58, 237, 0.25)', transition: 'background 0.2s' }}
              onMouseOver={(e) => e.target.style.background = '#6d28d9'}
              onMouseOut={(e) => e.target.style.background = '#7c3aed'}
            >
              📥 Imprimir / Guardar como PDF local
            </button>

            <button
              onClick={handleGuardarPdf}
              disabled={subiendoPdf}
              style={{ 
                background: subiendoPdf ? '#94a3b8' : '#10b981', 
                color: '#fff', 
                border: 'none', 
                padding: '12px 20px', 
                borderRadius: '10px', 
                fontWeight: 'bold', 
                cursor: subiendoPdf ? 'not-allowed' : 'pointer', 
                fontSize: '15px', 
                boxShadow: '0 4px 6px rgba(16, 185, 129, 0.25)', 
                transition: 'background 0.2s',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '8px'
              }}
              onMouseOver={(e) => { if (!subiendoPdf) e.target.style.background = '#059669' }}
              onMouseOut={(e) => { if (!subiendoPdf) e.target.style.background = '#10b981' }}
            >
              {subiendoPdf ? '⏳ Generando y Subiendo a Supabase...' : '💾 Guardar en Supabase (Nube)'}
            </button>

            {creadoDocId && (
              <button
                onClick={handleEnviarWhatsApp}
                style={{ 
                  background: '#25d366', 
                  color: '#fff', 
                  border: 'none', 
                  padding: '12px 20px', 
                  borderRadius: '10px', 
                  fontWeight: 'bold', 
                  cursor: 'pointer', 
                  fontSize: '15px', 
                  boxShadow: '0 4px 6px rgba(37, 211, 102, 0.25)', 
                  transition: 'background 0.2s',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '8px'
                }}
                onMouseOver={(e) => e.target.style.background = '#128c7e'}
                onMouseOut={(e) => e.target.style.background = '#25d366'}
              >
                💬 Enviar enlace por WhatsApp
              </button>
            )}

            {creadoDocId && (
              <div style={{ background: '#ecfdf5', border: '1px solid #a7f3d0', padding: '12px', borderRadius: '10px', display: 'flex', flexDirection: 'column', gap: '6px', marginTop: '4px' }}>
                <span style={{ fontSize: '12px', fontWeight: 'bold', color: '#065f46' }}>✅ ¡Presupuesto guardado en la nube!</span>
                <a 
                  href={`https://equipocrin.vercel.app/?presupuesto=${creadoDocId}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  style={{ fontSize: '12.5px', color: '#2563eb', fontWeight: 'bold', textDecoration: 'underline', wordBreak: 'break-all' }}
                >
                  🔗 Abrir Enlace Público
                </a>
                <button
                  onClick={() => {
                    navigator.clipboard.writeText(`https://equipocrin.vercel.app/?presupuesto=${creadoDocId}`);
                    alert("¡Enlace copiado al portapapeles!");
                  }}
                  style={{ background: '#3b82f6', color: '#fff', border: 'none', padding: '6px 10px', borderRadius: '6px', fontSize: '11px', fontWeight: 'bold', cursor: 'pointer', marginTop: '4px' }}
                >
                  📋 Copiar Enlace
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Vista Previa del Presupuesto (Derecha) */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
          <span className="no-print" style={{ fontSize: '12px', fontWeight: 'bold', color: '#64748b' }}>👁️ Vista Previa en Pantalla:</span>
          
          {/* Contenedor Imprimible */}
          <div 
            id="printable-presupuesto-area" 
            style={{ 
              background: '#ffffff', 
              border: '1px solid #cbd5e1', 
              borderRadius: '12px', 
              padding: '40px', 
              boxShadow: '0 4px 12px rgba(0,0,0,0.05)',
              minHeight: '680px',
              display: 'flex',
              flexDirection: 'column',
              justifyContent: 'space-between',
              color: '#1e293b',
              fontFamily: 'Segoe UI, Helvetica, sans-serif'
            }}
          >
            <div>
              {/* Encabezado */}
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', borderBottom: '2px solid #3b82f6', paddingBottom: '15px', marginBottom: '25px' }}>
                <div>
                  <h1 style={{ margin: 0, fontSize: '26px', color: '#1e3a8a', fontWeight: '900', letterSpacing: '1px' }}>EQUIPO CRIN</h1>
                  <p style={{ margin: '4px 0 0 0', fontSize: '12px', color: '#64748b', fontWeight: 'bold' }}>Centro de Rehabilitación e Integración Neurocognitiva</p>
                </div>
                <div style={{ textAlign: 'right' }}>
                  <p style={{ margin: 0, fontSize: '13px', color: '#475569', fontWeight: '500' }}>
                    Fecha: <strong>{fechaPresupuesto ? new Date(fechaPresupuesto + 'T00:00:00').toLocaleDateString('es-AR', { day: 'numeric', month: 'long', year: 'numeric' }) : ''}</strong>
                  </p>
                </div>
              </div>

              {/* Título de la Hoja */}
              <div style={{ textAlign: 'center', marginBottom: '35px' }}>
                <h2 style={{ margin: 0, fontSize: '20px', color: '#1e3a8a', fontWeight: 'bold', textDecoration: 'underline' }}>PRESUPUESTO DE TRATAMIENTO</h2>
              </div>

              {/* Cuerpo de la Información */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: '18px', fontSize: '14px', lineHeight: '1.6' }}>
                
                <div style={{ borderBottom: '1px solid #f1f5f9', paddingBottom: '8px' }}>
                  <span style={{ color: '#64748b', fontWeight: '600', display: 'inline-block', width: '120px' }}>Paciente:</span>
                  <strong style={{ color: '#0f172a', fontSize: '15px' }}>{nombrePaciente ? nombrePaciente.toUpperCase() : 'Sin completar'}</strong>
                </div>

                <div style={{ borderBottom: '1px solid #f1f5f9', paddingBottom: '8px' }}>
                  <span style={{ color: '#64748b', fontWeight: '600', display: 'inline-block', width: '120px' }}>DNI:</span>
                  <strong style={{ color: '#0f172a' }}>{dniPaciente || 'S/D'}</strong>
                </div>

                <div style={{ borderBottom: '1px solid #f1f5f9', paddingBottom: '8px' }}>
                  <span style={{ color: '#64748b', fontWeight: '600', display: 'inline-block', width: '120px' }}>Modalidad:</span>
                  <strong style={{ color: '#0f172a' }}>{modalidadPresupuesto || 'Sin completar'}</strong>
                </div>

                {(horariosPresupuesto || cantidadOpcionesGrilla === 0) && (
                  <div style={{ borderBottom: '1px solid #f1f5f9', paddingBottom: '8px' }}>
                    <span style={{ color: '#64748b', fontWeight: '600', display: 'inline-block', width: '120px' }}>Horarios:</span>
                    <strong style={{ color: '#0f172a' }}>{horariosPresupuesto || 'Sin completar'}</strong>
                  </div>
                )}

                {cantidadOpcionesGrilla > 0 && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', marginTop: '2px' }}>
                    <span style={{ color: '#64748b', fontWeight: '600', display: 'block', fontSize: '13px' }}>
                      {cantidadOpcionesGrilla === 1
                        ? 'Cronograma de Horarios y Profesionales:'
                        : `Opciones de Horarios y Profesionales (${cantidadOpcionesGrilla} Propuestas):`}
                    </span>

                    {grillasOpciones.slice(0, cantidadOpcionesGrilla).map((grilla, optIdx) => (
                      <div key={optIdx} className="presupuesto-grilla-bloque" style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                        <div style={{
                          background: '#eff6ff',
                          border: '1px solid #bfdbfe',
                          borderBottom: 'none',
                          borderRadius: '6px 6px 0 0',
                          padding: '4px 10px',
                          fontSize: '11.5px',
                          fontWeight: 'bold',
                          color: '#1e3a8a',
                          textTransform: 'uppercase',
                          letterSpacing: '0.4px'
                        }}>
                          {grilla.titulo || `Opción ${optIdx + 1}`}
                        </div>
                        <div style={{ overflowX: 'auto' }}>
                          <table style={{ width: '100%', borderCollapse: 'collapse', tableLayout: 'fixed', fontSize: '11px' }}>
                            <thead>
                              <tr style={{ background: '#1e3a8a', color: '#ffffff' }}>
                                {DIAS_GRILLA.map(dia => (
                                  <th
                                    key={dia}
                                    style={{
                                      padding: '5px 4px',
                                      textAlign: 'center',
                                      fontWeight: 'bold',
                                      fontSize: '11px',
                                      border: '1px solid #1e3a8a',
                                      width: '20%'
                                    }}
                                  >
                                    {dia}
                                  </th>
                                ))}
                              </tr>
                            </thead>
                            <tbody>
                              {grilla.filas.map((fila, fIdx) => (
                                <tr key={fIdx} style={{ background: fIdx % 2 === 0 ? '#ffffff' : '#f8fafc' }}>
                                  {fila.map((celda, dIdx) => (
                                    <td
                                      key={dIdx}
                                      style={{
                                        border: '1px solid #cbd5e1',
                                        padding: '4px 5px',
                                        textAlign: 'center',
                                        verticalAlign: 'middle',
                                        height: '28px'
                                      }}
                                    >
                                      {celda.hora || celda.profesional ? (
                                        <div style={{ display: 'flex', flexDirection: 'column', gap: '1px', alignItems: 'center' }}>
                                          {celda.hora && (
                                            <span style={{ fontWeight: 'bold', color: '#1e3a8a', fontSize: '11px', lineHeight: '1.2' }}>
                                              {celda.hora}
                                            </span>
                                          )}
                                          {celda.profesional && (
                                            <span style={{ color: '#334155', fontSize: '10px', lineHeight: '1.2', wordBreak: 'break-word' }}>
                                              {celda.profesional}
                                            </span>
                                          )}
                                        </div>
                                      ) : (
                                        <span style={{ color: 'transparent' }}>&nbsp;</span>
                                      )}
                                    </td>
                                  ))}
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                <div style={{ borderBottom: '1px solid #f1f5f9', paddingBottom: '8px' }}>
                  <span style={{ color: '#64748b', fontWeight: '600', display: 'inline-block', width: '120px' }}>Valor de Cuota:</span>
                  <strong style={{ color: '#1e3a8a', fontSize: '16px' }}>
                    {valorPresupuesto && parsearImporte(valorPresupuesto) > 0 ? `$${parsearImporte(valorPresupuesto).toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : (valorPresupuesto || 'Sin completar')}
                  </strong>
                </div>

                <div style={{ borderBottom: '1px solid #f1f5f9', paddingBottom: '8px' }}>
                  <span style={{ color: '#64748b', fontWeight: '600', display: 'inline-block', width: '120px' }}>Vencimiento:</span>
                  <strong style={{ color: '#0f172a' }}>{vencimientoPresupuesto || 'Sin completar'}</strong>
                </div>

                {/* Forma de Pago (Casilleros) */}
                <div style={{ marginTop: '10px' }}>
                  <span style={{ color: '#64748b', fontWeight: '600', display: 'block', marginBottom: '10px' }}>Detalle de las Formas de Pago:</span>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                    {conceptoPago1 && (
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                        <span style={{ display: 'inline-block', width: '16px', height: '16px', border: '1px solid #475569', background: '#f1f5f9', textAlign: 'center', lineHeight: '14px', fontSize: '11px', fontWeight: 'bold' }}>X</span>
                        <span>{conceptoPago1}</span>
                        {montoPago1 && (
                          <strong style={{ marginLeft: 'auto' }}>
                            {parsearImporte(montoPago1) > 0 ? `$${parsearImporte(montoPago1).toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : montoPago1}
                          </strong>
                        )}
                      </div>
                    )}
                    {conceptoPago2 && (
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                        <span style={{ display: 'inline-block', width: '16px', height: '16px', border: '1px solid #475569', background: '#f1f5f9', textAlign: 'center', lineHeight: '14px', fontSize: '11px', fontWeight: 'bold' }}>X</span>
                        <span>{conceptoPago2}</span>
                        {montoPago2 && (
                          <strong style={{ marginLeft: 'auto' }}>
                            {parsearImporte(montoPago2) > 0 ? `$${parsearImporte(montoPago2).toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : montoPago2}
                          </strong>
                        )}
                      </div>
                    )}
                    {conceptoPago3 && (
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                        <span style={{ display: 'inline-block', width: '16px', height: '16px', border: '1px solid #475569', background: '#f1f5f9', textAlign: 'center', lineHeight: '14px', fontSize: '11px', fontWeight: 'bold' }}>X</span>
                        <span>{conceptoPago3}</span>
                        {montoPago3 && (
                          <strong style={{ marginLeft: 'auto' }}>
                            {parsearImporte(montoPago3) > 0 ? `$${parsearImporte(montoPago3).toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : montoPago3}
                          </strong>
                        )}
                      </div>
                    )}
                    {conceptoPago4 && (
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                        <span style={{ display: 'inline-block', width: '16px', height: '16px', border: '1px solid #475569', background: '#f1f5f9', textAlign: 'center', lineHeight: '14px', fontSize: '11px', fontWeight: 'bold' }}>X</span>
                        <span>{conceptoPago4}</span>
                        {montoPago4 && (
                          <strong style={{ marginLeft: 'auto' }}>
                            {parsearImporte(montoPago4) > 0 ? `$${parsearImporte(montoPago4).toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : montoPago4}
                          </strong>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </div>

            {/* Firmas y Datos de Pie */}
            <div style={{ marginTop: '55px' }}>
              <div style={{ display: 'flex', justifyContent: 'center', marginTop: '40px', padding: '0 20px' }}>
                <div style={{ width: '200px', borderTop: '1px solid #cbd5e1', textAlign: 'center', paddingTop: '8px', fontSize: '12px', color: '#64748b', position: 'relative' }}>
                  {incluirFirma && (
                    <img 
                      src="/firma_coordinacion.png" 
                      alt="Firma" 
                      style={{ 
                        position: 'absolute', 
                        bottom: '22px', 
                        left: '50%', 
                        transform: 'translateX(-50%)', 
                        height: '55px', 
                        objectFit: 'contain',
                        mixBlendMode: 'multiply',
                        pointerEvents: 'none'
                      }}
                      onError={(e) => {
                        e.target.style.display = 'none';
                      }}
                    />
                  )}
                  Firma Coordinación
                </div>
              </div>
              <div style={{ textAlign: 'center', marginTop: '40px', borderTop: '1px solid #e2e8f0', paddingTop: '12px', fontSize: '11px', color: '#94a3b8' }}>
                EQUIPO CRIN - Centro de Estimulación y Neurorehabilitación Cognitiva
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
