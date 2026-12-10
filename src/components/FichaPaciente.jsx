import React, { useState, useEffect } from 'react';
import { supabase } from '../lib/supabase.js';
import { extraerPeriodoDeFacturaOS, obtenerSesionesPacienteParaPeriodo, obtenerPeriodoActual, formatearPeriodoNombre } from '../lib/agendaHistorial.js';
import FormularioAcuerdo from './FormularioAcuerdo.jsx';
import Documentos from './Documentos.jsx';

const deducirSesiones = (valores) => {
  if (!valores || valores.length === 0) return [];
  const nonZero = valores.filter(v => v > 0.01);
  if (nonZero.length === 0) return valores.map(() => 0);
  const minVal = Math.min(...nonZero);
  for (let scale = 1; scale <= 20; scale++) {
    const candidate = valores.map(v => {
      if (v <= 0.01) return 0;
      const rawRatio = (v / minVal) * scale;
      return Math.round(rawRatio * 100) / 100;
    });
    const allIntegers = candidate.every(c => Math.abs(c - Math.round(c)) < 0.05);
    if (allIntegers) {
      return candidate.map(c => Math.round(c));
    }
  }
  return valores.map(v => (v > 0.01 ? Math.round(v / minVal) : 0));
};

const formatearFechaDDMMAAAA = (fechaStr) => {
  if (!fechaStr || fechaStr === 'S/D') return 'S/D';
  if (fechaStr.includes('/')) return fechaStr;
  const cleanStr = fechaStr.split('T')[0].trim();
  const parts = cleanStr.split('-');
  if (parts.length === 3) {
    const [year, month, day] = parts;
    return `${day}/${month}/${year}`;
  }
  return fechaStr;
};

const formatearFecha = formatearFechaDDMMAAAA;

const calcularEdadPaciente = (fecha) => {
  if (!fecha) return '';
  const str = String(fecha).trim();
  if (!str) return '';
  let dia, mes, anio;
  if (str.includes('/')) {
    const partes = str.split('/');
    if (partes.length === 3) {
      if (partes[0].length === 4) {
        anio = parseInt(partes[0], 10);
        mes = parseInt(partes[1], 10) - 1;
        dia = parseInt(partes[2], 10);
      } else {
        dia = parseInt(partes[0], 10);
        mes = parseInt(partes[1], 10) - 1;
        anio = parseInt(partes[2], 10);
      }
    }
  } else if (str.includes('-')) {
    const partes = str.split('-');
    if (partes.length === 3) {
      if (partes[0].length === 4) {
        anio = parseInt(partes[0], 10);
        mes = parseInt(partes[1], 10) - 1;
        dia = parseInt(partes[2], 10);
      } else {
        dia = parseInt(partes[0], 10);
        mes = parseInt(partes[1], 10) - 1;
        anio = parseInt(partes[2], 10);
      }
    }
  }
  if (isNaN(dia) || isNaN(mes) || isNaN(anio) || anio === undefined) {
    const d = new Date(str);
    if (!isNaN(d.getTime())) {
      dia = d.getDate();
      mes = d.getMonth();
      anio = d.getFullYear();
    } else {
      return '';
    }
  }
  const anioCompleto = anio < 100 ? (anio > 30 ? 1900 + anio : 2000 + anio) : anio;
  const hoy = new Date();
  let edad = hoy.getFullYear() - anioCompleto;
  const mesDiff = hoy.getMonth() - mes;
  if (mesDiff < 0 || (mesDiff === 0 && hoy.getDate() < dia)) {
    edad--;
  }
  return edad >= 0 ? String(edad) : '';
};

export default function FichaPaciente({ onVolver, usuario, pacientePreseleccionado }) {
  const [listaPacientes, setListaPacientes] = useState([]);
  const [busquedaPacienteSelect, setBusquedaPacienteSelect] = useState('');

  // Estados para Observaciones y Tareas
  const [observaciones, setObservaciones] = useState([]);
  const [cargandoObservaciones, setCargandoObservaciones] = useState(false);
  const [modalObservacionAbierto, setModalObservacionAbierto] = useState(false);
  const [modalTareasPopupAbierto, setModalTareasPopupAbierto] = useState(false);
  const [tareasPendientesPopup, setTareasPendientesPopup] = useState([]);
  const [nuevaObservacionTarea, setNuevaObservacionTarea] = useState('');
  const [nuevaObservacionFecha, setNuevaObservacionFecha] = useState('');
  const [nuevaObservacionPendiente, setNuevaObservacionPendiente] = useState('SI');
  const [procesandoObservacion, setProcesandoObservacion] = useState(false);
  const [editandoObsId, setEditandoObsId] = useState(null);
  const [editandoObsTexto, setEditandoObsTexto] = useState('');

  const [pacienteSeleccionado, setPacienteSeleccionado] = useState(null);
  const [acuerdos, setAcuerdos] = useState([]);
  const [deudasAgrupadas, setDeudasAgrupadas] = useState([]);
  const [movimientosDetallados, setMovimientosDetallados] = useState([]);
  const [prestaciones, setPrestaciones] = useState([]);
  const [cargando, setCargando] = useState(false);
  const [cargandoPacientes, setCargandoPacientes] = useState(true);
  const [mensaje, setMensaje] = useState({ texto: '', tipo: '' });
  
  const [vistaActiva, setVistaActiva] = useState('menu');
  const [editandoDatosPersonales, setEditandoDatosPersonales] = useState(false);
  const [guardandoDatosPersonales, setGuardandoDatosPersonales] = useState(false);
  const [formDatosPersonales, setFormDatosPersonales] = useState({
    nombre_apellido: '',
    dni: '',
    fecha_nacimiento: '',
    tel_padres: '',
    tel_alternativo: '',
    domicilio: '',
    escuela: '',
    obra_social: '',
    diagnostico: '',
    estado: 'ACTIVO'
  });
  const [sesionesFijas, setSesionesFijas] = useState([]);
  const [usuariosList, setUsuariosList] = useState([]);
  const [cargandoAgenda, setCargandoAgenda] = useState(false);
  const [documentos, setDocumentos] = useState([]);
  const [cargandoDocumentos, setCargandoDocumentos] = useState(false);
  const [liquidacionesPrestadores, setLiquidacionesPrestadores] = useState([]);
  const [cargandoLiquidaciones, setCargandoLiquidaciones] = useState(false);
  const [filtroPrestador, setFiltroPrestador] = useState('');

  // Estados para Facturación a Obra Social
  const [modalFacturarOS, setModalFacturarOS] = useState(false);
  const [acuerdoAFacturar, setAcuerdoAFacturar] = useState(null);
  const [formFacturarOS, setFormFacturarOS] = useState({
    obraSocial: '',
    monto: '',
    nroFactura: '',
    fecha: new Date().toISOString().split('T')[0],
    observaciones: ''
  });
  const [guardandoFacturaOS, setGuardandoFacturaOS] = useState(false);

  // Estados para Registro de Pago
  const [modalPagoAbierto, setModalPagoAbierto] = useState(false);
  const [prestadoresList, setPrestadoresList] = useState([]);
  const [cargandoPrestadores, setCargandoPrestadores] = useState(false);
  const [deudaSeleccionadaId, setDeudaSeleccionadaId] = useState('');
  const [importePago, setImportePago] = useState('');
  const [fechaPago, setFechaPago] = useState('');
  const [formaPago, setFormaPago] = useState('Efectivo');
  const [billeteraNombre, setBilleteraNombre] = useState('MERCADOPAGO');
  const [bancoNombre, setBancoNombre] = useState('GALICIA');
  const [turnoSeleccionado, setTurnoSeleccionado] = useState('MAÑANA');
  const [recibidoPor, setRecibidoPor] = useState('');
  const [entregadoPor, setEntregadoPor] = useState('');
  const [sesionesPrestadores, setSesionesPrestadores] = useState({});
  const [distribucionPorMonto, setDistribucionPorMonto] = useState(false);
  const [montosPrestadores, setMontosPrestadores] = useState({});
  const [infoAgendaHistoricaPago, setInfoAgendaHistoricaPago] = useState(null);
  const [procesandoPago, setProcesandoPago] = useState(false);
  const [cargandoUltimaDist, setCargandoUltimaDist] = useState(false);
  const [ultimaDistInfo, setUltimaDistInfo] = useState(null);
  const [modalDistPagoAbierto, setModalDistPagoAbierto] = useState(false);
  const [distPagoId, setDistPagoId] = useState(null);
  const [distPagoInfo, setDistPagoInfo] = useState(null);
  const [cargandoDistPago, setCargandoDistPago] = useState(false);

  // Estados para Nota de Crédito / Débito (Ajustes)
  const [modalAjusteAbierto, setModalAjusteAbierto] = useState(false);
  const [tipoAjusteSeleccionado, setTipoAjusteSeleccionado] = useState('nota_credito');

  // Estados para Pago Combinado / Split
  const [usarPagoCombinado, setUsarPagoCombinado] = useState(false);
  const [pagoEfectivo, setPagoEfectivo] = useState('');
  const [pagoBilletera, setPagoBilletera] = useState('');
  const [pagoBanco, setPagoBanco] = useState('');

  // Estados para Modal de Historial de ID Deuda
  const [historialDeudaModal, setHistorialDeudaModal] = useState(null);
  const [cargandoHistorialDeuda, setCargandoHistorialDeuda] = useState(false);
  const [deudaAjusteId, setDeudaAjusteId] = useState('');
  const [importeAjuste, setImporteAjuste] = useState('');
  const [fechaAjuste, setFechaAjuste] = useState('');
  const [conceptoAjuste, setConceptoAjuste] = useState('');
  const [observacionAjuste, setObservacionAjuste] = useState('');
  const [procesandoAjuste, setProcesandoAjuste] = useState(false);

  useEffect(() => {
    async function cargarDatosIniciales() {
      try {
        const [
          { data: pacientesData, error: errorPacientes },
          { data: prestacionesData, error: errorPrestaciones },
          { data: prestadoresData, error: errorPrestadores }
        ] = await Promise.all([
          supabase.from('pacientes_motor').select('*'),
          supabase.from('prestaciones_motor').select('*'),
          supabase.from('prestadores_motor').select('*')
        ]);

        if (errorPacientes) throw errorPacientes;
        if (errorPrestaciones) throw errorPrestaciones;
        if (errorPrestadores) throw errorPrestadores;

        const ordenados = (pacientesData || []).sort((a, b) => {
          const nombreA = (a.nombre_apellido || '').toLowerCase();
          const nombreB = (b.nombre_apellido || '').toLowerCase();
          return nombreA.localeCompare(nombreB);
        });

        setListaPacientes(ordenados);
        setPrestaciones(prestacionesData || []);
        setPrestadoresList(prestadoresData || []);
      } catch (error) {
        console.error('Error al inicializar datos:', error);
        setMensaje({ texto: 'Error al cargar datos iniciales: ' + error.message, tipo: 'error' });
      } finally {
        setCargandoPacientes(false);
      }
    }
    cargarDatosIniciales();
  }, []);

  useEffect(() => {
    async function cargarPacientePreseleccionado() {
      if (pacientePreseleccionado && listaPacientes.length > 0 && prestaciones.length > 0) {
        const pId = pacientePreseleccionado.id_paciente;
        const encontrado = listaPacientes.find(p => String(p.id_paciente) === String(pId));
        if (encontrado) {
          await seleccionarPacientePorId(pId, true);
        }
      }
    }
    cargarPacientePreseleccionado();
  }, [pacientePreseleccionado, listaPacientes, prestaciones]);



  const parsearMoneda = (val) => {
    if (val === null || val === undefined || val === '') return 0;
    if (typeof val === 'number') return val;
    
    const str = String(val).trim();
    
    // Si contiene coma, asumimos formato en español (ej: 290.400,00 o 16770,6)
    if (str.includes(',')) {
      const limpio = str.replace(/\./g, '').replace(',', '.');
      const num = Number(limpio);
      return isNaN(num) ? 0 : num;
    }
    
    // Si no contiene coma pero contiene puntos
    if (str.includes('.')) {
      const partes = str.split('.');
      // Si hay más de un punto, son separadores de miles (ej: 1.290.400)
      if (partes.length > 2) {
        const limpio = str.replace(/\./g, '');
        const num = Number(limpio);
        return isNaN(num) ? 0 : num;
      }
      
      // Si hay un solo punto, puede ser decimal (16770.6) o miles (290.400)
      // Si la parte decimal tiene exactamente 3 dígitos, se asume que es miles (ej: 290.400 o 1.500)
      const decimales = partes[1];
      if (decimales.length === 3) {
        const limpio = str.replace(/\./g, '');
        const num = Number(limpio);
        return isNaN(num) ? 0 : num;
      }
      
      // En cualquier otro caso (ej: 16770.6, 16770.60, 15.5), el punto es decimal
      const num = Number(str);
      return isNaN(num) ? 0 : num;
    }
    
    // Si no tiene puntos ni comas, es un número entero limpio
    const num = Number(str);
    return isNaN(num) ? 0 : num;
  };

  const cargarAgendaPaciente = async (paciente) => {
    if (!paciente) return;
    setCargandoAgenda(true);
    try {
      if (usuariosList.length === 0) {
        const { data: uData } = await supabase.from('users').select('id, nombre');
        if (uData) setUsuariosList(uData);
      }

      const uuidPaciente = '00000000-0000-0000-0000-' + String(paciente.id_paciente).padStart(12, '0');

      if (uuidPaciente) {
        const { data: sData } = await supabase
          .from('sesiones_fijas')
          .select('*')
          .eq('paciente_id', uuidPaciente)
          .eq('estado', 'ACTIVO');
        setSesionesFijas(sData || []);
      } else {
        const { data: sDataName } = await supabase
          .from('sesiones_fijas')
          .select('*')
          .eq('paciente_nombre', paciente.nombre_apellido)
          .eq('estado', 'ACTIVO');
        setSesionesFijas(sDataName || []);
      }
    } catch (err) {
      console.error("Error al cargar la agenda fija del paciente:", err);
    } finally {
      setCargandoAgenda(false);
    }
  };

  const cargarObservaciones = async (idPaciente, esSeleccionNueva = false) => {
    setCargandoObservaciones(true);
    try {
      const { data, error } = await supabase
        .from('observaciones_paciente_motor')
        .select('*')
        .eq('id_paciente', idPaciente)
        .order('fecha', { ascending: false });

      if (error) {
        if (error.code === 'P0001' || error.message.includes('relation') || error.message.includes('does not exist')) {
          console.warn("La tabla observaciones_paciente_motor no existe todavía.");
          setObservaciones([]);
        } else {
          throw error;
        }
      } else {
        const obsData = data || [];
        setObservaciones(obsData);

        // Si se acaba de seleccionar el paciente y tiene tareas pendientes, disparar el modal emergente
        if (esSeleccionNueva) {
          const pendientes = obsData.filter(o => o.pendiente === 'SI');
          if (pendientes.length > 0) {
            setTareasPendientesPopup(pendientes);
            setModalTareasPopupAbierto(true);
          }
        }
      }
    } catch (error) {
      console.error("Error al cargar observaciones:", error);
    } finally {
      setCargandoObservaciones(false);
    }
  };

  const cargarDocumentos = async (idPaciente) => {
    if (!idPaciente) return;
    setCargandoDocumentos(true);
    try {
      const { data, error } = await supabase
        .from('documentos_pacientes')
        .select('*')
        .eq('id_paciente_excel', idPaciente)
        .order('fecha_subida', { ascending: false });

      if (error) throw error;
      setDocumentos(data || []);
    } catch (err) {
      console.error("Error al cargar documentos del paciente:", err);
    } finally {
      setCargandoDocumentos(false);
    }
  };

  const cargarLiquidacionesPrestadores = async (idPaciente, nombrePaciente) => {
    if (!idPaciente) return;
    setCargandoLiquidaciones(true);
    try {
      const nombreBuscar = nombrePaciente ? nombrePaciente.trim() : '';
      let query = supabase.from('movprestadores_motor').select('*');
      
      if (nombreBuscar) {
        query = query.or(`id_paciente.eq.${idPaciente},concepto.ilike.%${nombreBuscar}%`);
      } else {
        query = query.eq('id_paciente', idPaciente);
      }

      const { data, error } = await query.order('fecha', { ascending: false });

      if (error) throw error;

      // Filtrado inteligente en frontend para evitar solapamiento de nombres similares
      const filtrados = (data || []).filter(m => {
        if (m.id_paciente && String(m.id_paciente) === String(idPaciente)) {
          return true;
        }
        
        const conceptoUpper = (m.concepto || '').toUpperCase();
        const nombreUpper = nombreBuscar.toUpperCase();
        
        if (conceptoUpper.includes(nombreUpper)) {
          const otrosPacientesConMismoInicio = listaPacientes.filter(p => 
            p.id_paciente !== idPaciente && 
            p.nombre_apellido && 
            p.nombre_apellido.trim().toUpperCase().startsWith(nombreUpper)
          );
          
          const perteneceAOtro = otrosPacientesConMismoInicio.some(p => 
            conceptoUpper.includes(p.nombre_apellido.trim().toUpperCase())
          );
          
          return !perteneceAOtro;
        }
        
        return false;
      });

      // Filtrar reversos y sus originales correspondientes
      const items = [...filtrados];
      const toIgnore = new Set();

      for (let i = 0; i < items.length; i++) {
        if (toIgnore.has(items[i].id_mov)) continue;

        const m1 = items[i];
        const concepto1 = (m1.concepto || '').toUpperCase().trim();
        
        if (concepto1.startsWith('REVERSO')) {
          const baseConcepto = concepto1.replace(/^REVERSO\s*/i, '').trim();
          const debe1 = parsearMoneda(m1.debe);
          const haber1 = parsearMoneda(m1.haber);

          const originalIdx = items.findIndex((m2, idx) => {
            if (idx === i || toIgnore.has(m2.id_mov)) return false;
            
            const concepto2 = (m2.concepto || '').toUpperCase().trim();
            if (concepto2.startsWith('REVERSO')) return false;

            if (concepto2 !== baseConcepto && concepto2.replace(/\s+/g, '') !== baseConcepto.replace(/\s+/g, '')) return false;
            if (String(m2.id_prestador) !== String(m1.id_prestador)) return false;

            const debe2 = parsearMoneda(m2.debe);
            const haber2 = parsearMoneda(m2.haber);
            
            const matchImporte = (debe1 > 0 && haber2 === debe1) || (haber1 > 0 && debe2 === haber1);
            return matchImporte;
          });

          if (originalIdx !== -1) {
            toIgnore.add(m1.id_mov);
            toIgnore.add(items[originalIdx].id_mov);
          }
        }
      }

      const finalLiquidaciones = items.filter(m => !toIgnore.has(m.id_mov));
      setLiquidacionesPrestadores(finalLiquidaciones);
    } catch (err) {
      console.error("Error al cargar historial de liquidaciones:", err);
    } finally {
      setCargandoLiquidaciones(false);
    }
  };

  const registrarNuevaObservacion = async () => {
    if (!nuevaObservacionTarea.trim()) {
      alert("Por favor escriba el detalle de la observación o tarea.");
      return;
    }
    
    setProcesandoObservacion(true);
    try {
      const fechaInsert = nuevaObservacionFecha || localStorage.getItem('crin_fecha_trabajo_simulada') || new Date().toISOString().split('T')[0];
      const datosAInsertar = {
        id_paciente: pacienteSeleccionado.id_paciente,
        nombre: pacienteSeleccionado.nombre_apellido,
        fecha: fechaInsert,
        tarea: nuevaObservacionTarea,
        pendiente: nuevaObservacionPendiente
      };

      const { error } = await supabase
        .from('observaciones_paciente_motor')
        .insert([datosAInsertar]);

      if (error) throw error;

      alert("Observación registrada con éxito.");
      setNuevaObservacionTarea('');
      setModalObservacionAbierto(false);
      await cargarObservaciones(pacienteSeleccionado.id_paciente);
    } catch (err) {
      console.error("Error al registrar observación:", err);
      alert("Error al guardar: " + err.message);
    } finally {
      setProcesandoObservacion(false);
    }
  };

  const cambiarEstadoPendiente = async (obsId, nuevoEstado) => {
    try {
      const { error } = await supabase
        .from('observaciones_paciente_motor')
        .update({ pendiente: nuevoEstado })
        .eq('id', obsId);

      if (error) throw error;
      await cargarObservaciones(pacienteSeleccionado.id_paciente);
    } catch (err) {
      console.error("Error al cambiar estado de la tarea:", err);
      alert("Error al actualizar estado: " + err.message);
    }
  };

  const completarTareaDesdePopup = async (obsId) => {
    try {
      await cambiarEstadoPendiente(obsId, 'NO');
      setTareasPendientesPopup(prev => {
        const updated = prev.filter(item => item.id !== obsId);
        if (updated.length === 0) {
          setModalTareasPopupAbierto(false);
        }
        return updated;
      });
    } catch (err) {
      console.error("Error al completar tarea desde popup:", err);
    }
  };

  const guardarEdicionObs = async (id) => {
    if (!editandoObsTexto.trim()) {
      alert("La observación o tarea no puede estar vacía.");
      return;
    }
    try {
      const { error } = await supabase
        .from('observaciones_paciente_motor')
        .update({ tarea: editandoObsTexto })
        .eq('id', id);

      if (error) throw error;
      await cargarObservaciones(pacienteSeleccionado.id_paciente);
      setEditandoObsId(null);
    } catch (err) {
      console.error("Error al editar observación:", err);
      alert("Error al guardar cambios: " + err.message);
    }
  };

  const descargarExcelResumenDetallado = () => {
    if (!pacienteSeleccionado || movimientosDetallados.length === 0) return;

    let csvContent = "\uFEFF"; // UTF-8 BOM
    csvContent += "sep=;\n"; // Excel separator instruction
    csvContent += `Resumen Detallado de Cuenta Corriente - Paciente: ${pacienteSeleccionado.nombre_apellido} (DNI: ${pacienteSeleccionado.dni || 'S/D'})\n\n`;
    csvContent += "Fecha;Prestación / Acuerdo;Subtipo;Concepto;Debe;Haber;Saldo\n";

    let runningBalance = 0;
    movimientosDetallados.forEach(mov => {
      const valDebe = parsearMoneda(mov.debe);
      const valHaber = parsearMoneda(mov.haber);
      runningBalance = runningBalance + valDebe - valHaber;

      const fecha = mov.fecha_movimiento || mov.fecha_vencimiento || 'S/D';
      const prestacion = (mov.nombre_prestacion || '').replace(/;/g, ' ');
      const subtipo = (mov.subtipo || '').replace(/;/g, ' ');
      let concepto = (mov.concepto || '').replace(/;/g, ' ');
      const sub = (mov.subtipo || '').toUpperCase();
      if (sub === 'RECARGO_MORA' || concepto.toUpperCase().includes('RECARGO') || sub.startsWith('RECARGO')) {
        concepto += ` - ID Deuda: #${mov.id_deuda}`;
      }
      
      const debeStr = valDebe !== 0 ? valDebe.toFixed(2).replace('.', ',') : '';
      const haberStr = valHaber !== 0 ? valHaber.toFixed(2).replace('.', ',') : '';
      const saldoStr = runningBalance.toFixed(2).replace('.', ',');

      csvContent += `${fecha};${prestacion};${subtipo};${concepto};${debeStr};${haberStr};${saldoStr}\n`;
    });

    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    
    const cleanName = pacienteSeleccionado.nombre_apellido
      .trim()
      .toUpperCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^A-Z0-9]/g, '_');
    
    link.setAttribute("href", url);
    link.setAttribute("download", `Resumen_Detallado_${cleanName}.csv`);
    link.style.visibility = 'hidden';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  async function seleccionarPacientePorId(e, esSeleccionNueva = false) {
    const pacienteIdStr = e && e.target ? e.target.value : e;
    if (!pacienteIdStr) {
      setPacienteSeleccionado(null);
      setAcuerdos([]);
      setDeudasAgrupadas([]);
      setMovimientosDetallados([]);
      setVistaActiva('menu');
      setModalTareasPopupAbierto(false);
      setTareasPendientesPopup([]);
      return;
    }

    const esCambioDePaciente = esSeleccionNueva || !pacienteSeleccionado || String(pacienteSeleccionado.id_paciente) !== String(pacienteIdStr);

    const pacienteEncontrado = listaPacientes.find(p => String(p.id_paciente) === String(pacienteIdStr));
    setPacienteSeleccionado(pacienteEncontrado);
    setVistaActiva('menu');
    setCargando(true);
    setMensaje({ texto: '', tipo: '' });

    try {
      const [
        { data: acuerdosData, error: errorAcuerdos },
        { data: movimientosData, error: errorMovimientos },
        { data: prestacionesData, error: errorPrestaciones }
      ] = await Promise.all([
        supabase.from('acuerdos_motor').select('*').eq('id_paciente', pacienteEncontrado.id_paciente),
        supabase.from('movimientoscuenta_motor').select('*').eq('id_paciente', pacienteEncontrado.id_paciente),
        supabase.from('prestaciones_motor').select('*')
      ]);

      if (errorAcuerdos) throw errorAcuerdos;
      if (errorMovimientos) throw errorMovimientos;

      const listaPrestacionesActual = (prestacionesData && !errorPrestaciones && prestacionesData.length > 0)
        ? prestacionesData
        : prestaciones;

      if (prestacionesData && !errorPrestaciones && prestacionesData.length > 0) {
        setPrestaciones(prestacionesData);
      }

      // Cargar observaciones indicando si es selección de paciente para disparar el popup de tareas pendientes
      await cargarObservaciones(pacienteEncontrado.id_paciente, esCambioDePaciente);
      await cargarAgendaPaciente(pacienteEncontrado);
      await cargarDocumentos(pacienteEncontrado.id_paciente);
      await cargarLiquidacionesPrestadores(pacienteEncontrado.id_paciente, pacienteEncontrado.nombre_apellido);
      setFiltroPrestador('');

      const acuerdosConPrestacion = await Promise.all((acuerdosData || []).map(async (acuerdo) => {
        let prestacionEncontrada = listaPrestacionesActual.find(
          p => String(p.id_prestacion || p.id).trim() === String(acuerdo.id_prestacion).trim()
        );
        if (!prestacionEncontrada && acuerdo.id_prestacion) {
          const { data: pSingle } = await supabase
            .from('prestaciones_motor')
            .select('*')
            .eq('id_prestacion', acuerdo.id_prestacion)
            .maybeSingle();
          if (pSingle) {
            prestacionEncontrada = pSingle;
          }
        }
        return {
          ...acuerdo,
          nombre_prestacion: prestacionEncontrada ? prestacionEncontrada.nombre_prestacion : `Prestación ID: ${acuerdo.id_prestacion || 'S/D'}`
        };
      }));

      const acuerdosSinCeros = acuerdosConPrestacion.filter(acuerdo => {
        const esOS = Boolean(
          acuerdo.nombre_prestacion?.toUpperCase().startsWith('OS-') ||
          acuerdo.nombre_prestacion?.toUpperCase().startsWith('OS ') ||
          acuerdo.observaciones?.toUpperCase().includes('OBRA SOCIAL') ||
          acuerdo.observaciones?.includes('OBRA_SOCIAL') ||
          acuerdo.observaciones?.includes('FACTURADO')
        );
        if (esOS) return true; // Mantener siempre acuerdos de obra social

        const valor = acuerdo.importe_actual;
        if (valor === null || valor === undefined || valor === '') return false;
        return parsearMoneda(valor) !== 0;
      });

      setAcuerdos(acuerdosSinCeros);

      const movimientosEnriquecidos = (movimientosData || []).map(mov => {
        const acuerdoAsociado = acuerdosConPrestacion.find(ac => String(ac.id_acuerdo) === String(mov.id_acuerdo));
        return {
          ...mov,
          nombre_prestacion: acuerdoAsociado ? acuerdoAsociado.nombre_prestacion : (mov.id_acuerdo ? `Acuerdo ID: ${mov.id_acuerdo}` : 'Sin Acuerdo')
        };
      });

      // Ordenamos cronológicamente por fecha_movimiento y luego por id_movimiento
      const movimientosOrdenados = movimientosEnriquecidos.sort((a, b) => {
        const dateA = a.fecha_movimiento || a.fecha_vencimiento || '';
        const dateB = b.fecha_movimiento || b.fecha_vencimiento || '';
        if (dateA !== dateB) {
          return dateA.localeCompare(dateB);
        }
        const idA = parseInt(a.id_movimiento, 10) || 0;
        const idB = parseInt(b.id_movimiento, 10) || 0;
        return idA - idB;
      });

      setMovimientosDetallados(movimientosOrdenados);

      const mapaDeudas = {};

      (movimientosData || []).forEach(mov => {
        const idDeuda = mov.id_deuda;
        if (!idDeuda) return;

        if (!mapaDeudas[idDeuda]) {
          mapaDeudas[idDeuda] = {
            id_deuda: idDeuda,
            movimientos: []
          };
        }
        mapaDeudas[idDeuda].movimientos.push(mov);
      });

      const deudasProcesadas = Object.values(mapaDeudas).map(grupo => {
        let totalDebe = 0;
        let totalHaber = 0;
        let idAcuerdoEncontrado = null;
        let subtipoPrincipal = 'S/D';
        let conceptoPrincipal = 'S/D';
        let fechaVencimiento = 'S/D';

        const movimientoGenerador = grupo.movimientos.find(m => {
          const sub = (m.subtipo || '').trim().toLowerCase();
          return sub === 'acuerdo_unico' || sub === 'cuota_mensual';
        });

        if (movimientoGenerador) {
          subtipoPrincipal = movimientoGenerador.subtipo;
          conceptoPrincipal = movimientoGenerador.concepto || 'S/D';
          idAcuerdoEncontrado = movimientoGenerador.id_acuerdo;
          fechaVencimiento = movimientoGenerador.fecha_vencimiento || movimientoGenerador.fecha_movimiento || 'S/D';
        } else {
          const primerMov = grupo.movimientos[0];
          subtipoPrincipal = primerMov.subtipo || 'S/D';
          conceptoPrincipal = primerMov.concepto || 'S/D';
          idAcuerdoEncontrado = primerMov.id_acuerdo;
          fechaVencimiento = primerMov.fecha_vencimiento || primerMov.fecha_movimiento || 'S/D';
        }

        grupo.movimientos.forEach(m => {
          totalDebe += parsearMoneda(m.debe);
          totalHaber += parsearMoneda(m.haber);
          if (!idAcuerdoEncontrado && m.id_acuerdo) {
            idAcuerdoEncontrado = m.id_acuerdo;
          }
        });

        const saldoReal = totalDebe - totalHaber;

        const acuerdoAsociado = acuerdosConPrestacion.find(ac => String(ac.id_acuerdo) === String(idAcuerdoEncontrado));

        return {
          id_deuda: grupo.id_deuda,
          id_acuerdo: idAcuerdoEncontrado,
          subtipo: subtipoPrincipal,
          concepto: conceptoPrincipal,
          fecha_vencimiento: fechaVencimiento,
          saldoReal,
          nombre_prestacion: acuerdoAsociado ? acuerdoAsociado.nombre_prestacion : (idAcuerdoEncontrado ? `Acuerdo ID: ${idAcuerdoEncontrado}` : 'Sin Acuerdo')
        };
      });

      const deudasConSaldoPendiente = deudasProcesadas.filter(d => Math.abs(d.saldoReal) > 0.01);

      setDeudasAgrupadas(deudasConSaldoPendiente);

    } catch (error) {
      console.error('Error al cargar datos del paciente:', error);
      setMensaje({ texto: 'Error al cargar información del paciente: ' + error.message, tipo: 'error' });
    } finally {
      setCargando(false);
    }
  };

  const actualizarAcuerdoEnBD = async (idAcuerdo, campo, valor) => {
    try {
      const { error } = await supabase
        .from('acuerdos_motor')
        .update({ [campo]: valor })
        .eq('id_acuerdo', idAcuerdo);

      if (error) throw error;

      if (campo === 'importe_actual') {
        const acuerdoTarget = acuerdos.find(ac => ac.id_acuerdo === idAcuerdo);
        const esOS = Boolean(
          acuerdoTarget?.nombre_prestacion?.toUpperCase().startsWith('OS-') ||
          acuerdoTarget?.nombre_prestacion?.toUpperCase().startsWith('OS ') ||
          acuerdoTarget?.observaciones?.toUpperCase().includes('OBRA SOCIAL') ||
          acuerdoTarget?.observaciones?.includes('OBRA_SOCIAL') ||
          acuerdoTarget?.observaciones?.includes('FACTURADO')
        );

        const num = parsearMoneda(valor);
        if (!esOS && (num === 0 || valor === '' || valor === null)) {
          setAcuerdos(acuerdos.filter(ac => ac.id_acuerdo !== idAcuerdo));
          setMensaje({ texto: 'Acuerdo ocultado por tener importe 0.', tipo: 'exito' });
          setTimeout(() => setMensaje({ texto: '', tipo: '' }), 2500);
          return;
        }

        // Si es de obra social o tiene importe, mantener en el estado actualizado
        setAcuerdos(acuerdos.map(ac => ac.id_acuerdo === idAcuerdo ? { ...ac, [campo]: valor } : ac));
        return;
      }

      if (campo === 'estado') {
        const nuevoEstado = String(valor).toUpperCase();
        if (nuevoEstado === 'FINALIZADO' || nuevoEstado === 'RESCINDIDO') {
          // Verificar si el paciente tiene OTROS acuerdos activos
          const otrosAcuerdosActivos = acuerdos.filter(ac => ac.id_acuerdo !== idAcuerdo && String(ac.estado).toUpperCase() === 'ACTIVO');

          if (otrosAcuerdosActivos.length === 0) {
            if (pacienteSeleccionado?.id_paciente) {
              await supabase
                .from('pacientes_motor')
                .update({ estado: 'INACTIVO' })
                .eq('id_paciente', pacienteSeleccionado.id_paciente);

              const uuidPaciente = '00000000-0000-0000-0000-' + String(pacienteSeleccionado.id_paciente).padStart(12, '0');
              await supabase
                .from('sesiones_fijas')
                .update({ estado: 'INACTIVO' })
                .eq('paciente_id', uuidPaciente);

              setPacienteSeleccionado(prev => prev ? ({ ...prev, estado: 'INACTIVO' }) : null);
            }
            setAcuerdos(acuerdos.map(ac => ac.id_acuerdo === idAcuerdo ? { ...ac, [campo]: valor } : ac));
            setMensaje({ texto: 'Acuerdo finalizado. Sin otros acuerdos activos, paciente y turnos pasados a INACTIVO.', tipo: 'exito' });
            setTimeout(() => setMensaje({ texto: '', tipo: '' }), 3000);
            return;
          } else {
            setAcuerdos(acuerdos.map(ac => ac.id_acuerdo === idAcuerdo ? { ...ac, [campo]: valor } : ac));
            setMensaje({ texto: 'Acuerdo finalizado. El paciente permanece ACTIVO ya que posee otros acuerdos vigentes.', tipo: 'exito' });
            setTimeout(() => setMensaje({ texto: '', tipo: '' }), 3000);
            return;
          }
        } else if (nuevoEstado === 'ACTIVO') {
          if (pacienteSeleccionado?.id_paciente) {
            await supabase
              .from('pacientes_motor')
              .update({ estado: 'ACTIVO' })
              .eq('id_paciente', pacienteSeleccionado.id_paciente);

            const uuidPaciente = '00000000-0000-0000-0000-' + String(pacienteSeleccionado.id_paciente).padStart(12, '0');
            await supabase
              .from('sesiones_fijas')
              .update({ estado: 'ACTIVO' })
              .eq('paciente_id', uuidPaciente);

            setPacienteSeleccionado(prev => prev ? ({ ...prev, estado: 'ACTIVO' }) : null);
          }
          setAcuerdos(acuerdos.map(ac => ac.id_acuerdo === idAcuerdo ? { ...ac, [campo]: valor } : ac));
          setMensaje({ texto: 'Acuerdo y paciente reactivados como ACTIVOS en todo el sistema.', tipo: 'exito' });
          setTimeout(() => setMensaje({ texto: '', tipo: '' }), 3000);
          return;
        }
      }

      setAcuerdos(acuerdos.map(ac => ac.id_acuerdo === idAcuerdo ? { ...ac, [campo]: valor } : ac));
      setMensaje({ texto: 'Modificación guardada.', tipo: 'exito' });
      setTimeout(() => setMensaje({ texto: '', tipo: '' }), 2500);
    } catch (error) {
      console.error('Error al actualizar:', error);
      setMensaje({ texto: 'Error al guardar el cambio.', tipo: 'error' });
    }
  };

  const manejarEliminarAcuerdo = async (acuerdo) => {
    if (!acuerdo || !acuerdo.id_acuerdo) return;

    try {
      // 1. Verificar si hay pagos registrados en pagos_motor vinculados a este acuerdo
      const { data: pagosAsociados, error: errPagos } = await supabase
        .from('pagos_motor')
        .select('id_pago, importe, fecha_pago')
        .eq('id_acuerdo', acuerdo.id_acuerdo);

      if (errPagos) throw errPagos;

      if (pagosAsociados && pagosAsociados.length > 0) {
        alert(
          `⛔ NO SE PUEDE ELIMINAR EL ACUERDO #${acuerdo.id_acuerdo}\n\n` +
          `Este acuerdo (${acuerdo.nombre_prestacion}) tiene ${pagosAsociados.length} pago(s) registrado(s) en el sistema.\n\n` +
          `No es posible eliminar acuerdos con pagos o cobros asociados.`
        );
        return;
      }

      // 2. Consultar movimientos en movimientoscuenta_motor asociados a este acuerdo
      const { data: movsAcuerdo, error: errMovs } = await supabase
        .from('movimientoscuenta_motor')
        .select('*')
        .eq('id_acuerdo', acuerdo.id_acuerdo);

      if (errMovs) throw errMovs;

      const movimientos = movsAcuerdo || [];

      // Si tiene más de 1 movimiento en la cuenta corriente, ya hubo movimientos posteriores (recargos, notas, etc.)
      if (movimientos.length > 1) {
        alert(
          `⛔ NO SE PUEDE ELIMINAR EL ACUERDO #${acuerdo.id_acuerdo}\n\n` +
          `Este acuerdo (${acuerdo.nombre_prestacion}) posee ${movimientos.length} movimientos registrados en su cuenta corriente (cuotas adicionales, recargos o notas).\n\n` +
          `Solo se permite eliminar si únicamente tiene el movimiento inicial de creación.`
        );
        return;
      }

      let movimientoInicialAEliminar = null;

      if (movimientos.length === 1) {
        const mov = movimientos[0];

        // Verificar si este único movimiento tiene abonos en haber o pago asociado
        const haberVal = parsearMoneda(mov.haber);
        if (haberVal > 0 || mov.id_pago || mov.tipo_movimiento === 'pago') {
          alert(
            `⛔ NO SE PUEDE ELIMINAR EL ACUERDO #${acuerdo.id_acuerdo}\n\n` +
            `El movimiento asociado a este acuerdo corresponde a un pago o crédito (Haber: $${haberVal.toLocaleString('es-AR')}).\n\n` +
            `No se puede eliminar.`
          );
          return;
        }

        // Verificar si la deuda asociada a este movimiento tuvo pagos, notas de crédito o recargos imputados
        if (mov.id_deuda) {
          const { data: movsDeuda, error: errDeuda } = await supabase
            .from('movimientoscuenta_motor')
            .select('id_movimiento, debe, haber, tipo_movimiento, id_pago')
            .eq('id_deuda', mov.id_deuda)
            .eq('id_acuerdo', acuerdo.id_acuerdo);

          if (errDeuda) throw errDeuda;

          const otrosMovs = (movsDeuda || []).filter(m => String(m.id_movimiento) !== String(mov.id_movimiento));
          if (otrosMovs.length > 0) {
            alert(
              `⛔ NO SE PUEDE ELIMINAR EL ACUERDO #${acuerdo.id_acuerdo}\n\n` +
              `La deuda originada por este acuerdo (#${mov.id_deuda}) tiene ${otrosMovs.length} movimiento(s) imputado(s) posterior(es) (pagos, notas o recargos).\n\n` +
              `Por seguridad contable no es posible eliminarlo.`
            );
            return;
          }
        }

        // Es el movimiento inicial legítimo creado automáticamente con el acuerdo
        movimientoInicialAEliminar = mov;
      }

      // 3. Confirmación del usuario
      const montoFormateado = parsearMoneda(acuerdo.importe_actual).toLocaleString('es-AR', { minimumFractionDigits: 2 });
      const mensajeConfirmacion =
        `¿Está seguro de que desea eliminar permanentemente este acuerdo?\n\n` +
        `• ID Acuerdo: #${acuerdo.id_acuerdo}\n` +
        `• Prestación: ${acuerdo.nombre_prestacion}\n` +
        `• Estado: ${acuerdo.estado || 'ACTIVO'}\n` +
        `• Importe: $${montoFormateado}\n\n` +
        (movimientoInicialAEliminar
          ? `ℹ️ Se eliminará también el movimiento de débito inicial generado al crearlo (Mov #${movimientoInicialAEliminar.id_movimiento}) para que no quede deuda pendiente en la cuenta corriente.\n\n`
          : `ℹ️ El acuerdo no posee movimientos registrados en la cuenta corriente.\n\n`) +
        `¿Desea proceder?`;

      if (!window.confirm(mensajeConfirmacion)) return;

      // 4. Si hay un movimiento inicial de creación, eliminarlo primero
      if (movimientoInicialAEliminar) {
        const { error: errDelMov } = await supabase
          .from('movimientoscuenta_motor')
          .delete()
          .eq('id_movimiento', movimientoInicialAEliminar.id_movimiento);

        if (errDelMov) throw errDelMov;
      }

      // 5. Eliminar el acuerdo en acuerdos_motor
      const { error: errDelete } = await supabase
        .from('acuerdos_motor')
        .delete()
        .eq('id_acuerdo', acuerdo.id_acuerdo);

      if (errDelete) throw errDelete;

      // 6. Recargar ficha completa del paciente para reflejar saldos, acuerdos y movimientos actualizados
      if (pacienteSeleccionado?.id_paciente) {
        await seleccionarPacientePorId({ target: { value: pacienteSeleccionado.id_paciente } });
      } else {
        setAcuerdos(prev => prev.filter(a => a.id_acuerdo !== acuerdo.id_acuerdo));
      }

      setMensaje({
        texto: `Acuerdo #${acuerdo.id_acuerdo} (${acuerdo.nombre_prestacion})${movimientoInicialAEliminar ? ' y su débito inicial' : ''} eliminado(s) exitosamente.`,
        tipo: 'exito'
      });
      setTimeout(() => setMensaje({ texto: '', tipo: '' }), 4000);

    } catch (err) {
      console.error("Error al eliminar acuerdo:", err);
      alert("Error al eliminar el acuerdo: " + err.message);
    }
  };

  const abrirModalFacturarOS = (acuerdo) => {
    setAcuerdoAFacturar(acuerdo);
    
    // Extraer obra social sugerida con prioridad correcta
    let osSugerida = '';
    if (acuerdo.observaciones && acuerdo.observaciones.toUpperCase().includes('OBRA_SOCIAL:')) {
      const match = acuerdo.observaciones.match(/OBRA_SOCIAL:([^\s,\]]+)/i);
      if (match && match[1]) osSugerida = match[1];
    } else if (acuerdo.observaciones && acuerdo.observaciones.toUpperCase().includes('COBERTURA OBRA SOCIAL:')) {
      const match = acuerdo.observaciones.match(/COBERTURA OBRA SOCIAL:\s*([^\s,\]\[]+)/i);
      if (match && match[1]) osSugerida = match[1];
    } else if (pacienteSeleccionado?.obra_social && pacienteSeleccionado.obra_social.trim() !== '') {
      osSugerida = pacienteSeleccionado.obra_social.trim();
    } else if (acuerdo.nombre_prestacion) {
      const nom = acuerdo.nombre_prestacion.toUpperCase();
      if (nom.includes('BOREAL')) osSugerida = 'BOREAL';
      else if (nom.includes('SANCOR')) osSugerida = 'SANCOR SALUD';
      else if (nom.includes('SUBSIDIO')) osSugerida = 'SUBSIDIO DE SALUD';
      else if (nom.includes('OSDE')) osSugerida = 'OSDE';
      else if (nom.includes('SWISS')) osSugerida = 'SWISS MEDICAL';
      else if (nom.includes('PREVENCION')) osSugerida = 'PREVENCION SALUD';
      else if (nom.startsWith('OS-')) {
        const parte = nom.substring(3).trim();
        osSugerida = parte.split(' ')[0];
      }
    }

    setFormFacturarOS({
      obraSocial: osSugerida ? osSugerida.toUpperCase() : '',
      monto: acuerdo.importe_actual && parsearMoneda(acuerdo.importe_actual) > 0 ? String(acuerdo.importe_actual) : '',
      nroFactura: '',
      fecha: new Date().toISOString().split('T')[0],
      observaciones: ''
    });
    setModalFacturarOS(true);
  };

  const guardarFacturacionOS = async (e) => {
    if (e) e.preventDefault();
    if (!acuerdoAFacturar) return;

    const montoNum = parsearMoneda(formFacturarOS.monto);
    if (!montoNum || montoNum <= 0) {
      alert('Por favor, ingresá un monto facturado válido y mayor a 0.');
      return;
    }
    const osFinal = (formFacturarOS.obraSocial || 'OBRA SOCIAL').trim().toUpperCase();
    if (!osFinal) {
      alert('Por favor, ingresá el nombre de la Obra Social.');
      return;
    }

    try {
      setGuardandoFacturaOS(true);

      // 1. Obtener siguiente id_movimiento en movimientoscuenta_motor
      const { data: ultMov, error: errUlt } = await supabase
        .from('movimientoscuenta_motor')
        .select('id_movimiento')
        .order('id_movimiento', { ascending: false })
        .limit(1);

      if (errUlt) throw errUlt;
      const nextIdMov = (ultMov && ultMov[0]?.id_movimiento ? ultMov[0].id_movimiento : 0) + 1;

      // 2. Registrar el movimiento en la Cuenta Corriente de la Obra Social (id_paciente = 0 para no tocar la cuenta del paciente)
      const conceptoFactura = `Factura ${formFacturarOS.nroFactura ? '#' + formFacturarOS.nroFactura : 'S/N'} - ${osFinal} - Pac: ${pacienteSeleccionado.nombre_apellido} - Prestación: ${acuerdoAFacturar.nombre_prestacion}${formFacturarOS.observaciones ? ' - ' + formFacturarOS.observaciones : ''}`;

      const movOS = {
        id_movimiento: nextIdMov,
        id_paciente: 0, // 0 = Aislado de la cuenta personal del paciente
        id_acuerdo: acuerdoAFacturar.id_acuerdo,
        tipo_movimiento: 'FACTURA_OS',
        subtipo: osFinal,
        concepto: conceptoFactura,
        debe: montoNum,
        haber: 0,
        saldo: 0,
        fecha_movimiento: formFacturarOS.fecha || new Date().toISOString().split('T')[0],
        fecha_registro: new Date().toISOString(),
        usuario: usuario || 'Admin'
      };

      const { error: errInsertMov } = await supabase
        .from('movimientoscuenta_motor')
        .insert([movOS]);

      if (errInsertMov) throw errInsertMov;

      // 3. Actualizar el acuerdo en acuerdos_motor para registrar que fue facturado
      const nuevaObs = `${acuerdoAFacturar.observaciones || ''} [FACTURADO O.S: $${montoNum.toLocaleString('es-AR')} - Factura: ${formFacturarOS.nroFactura || 'S/N'} - O.S: ${osFinal} - Fecha: ${formFacturarOS.fecha}]`.trim();

      const { error: errUpdAcuerdo } = await supabase
        .from('acuerdos_motor')
        .update({
          observaciones: nuevaObs,
          importe_actual: montoNum
        })
        .eq('id_acuerdo', acuerdoAFacturar.id_acuerdo);

      if (errUpdAcuerdo) throw errUpdAcuerdo;

      setModalFacturarOS(false);
      setAcuerdoAFacturar(null);

      // 4. Recargar ficha del paciente
      if (pacienteSeleccionado?.id_paciente) {
        await seleccionarPacientePorId({ target: { value: pacienteSeleccionado.id_paciente } });
      }

      setMensaje({
        texto: `✅ Facturación de $${montoNum.toLocaleString('es-AR')} registrada con éxito en la Cuenta de ${osFinal}. El saldo del paciente se mantiene en $0.`,
        tipo: 'exito'
      });
      setTimeout(() => setMensaje({ texto: '', tipo: '' }), 4500);

    } catch (err) {
      console.error('Error al registrar facturación a obra social:', err);
      alert('Error al registrar facturación: ' + (err.message || err));
    } finally {
      setGuardandoFacturaOS(false);
    }
  };

  useEffect(() => {
    if (modalPagoAbierto) {
      async function cargarPrestadores() {
        setCargandoPrestadores(true);
        try {
          const { data, error } = await supabase
            .from('prestadores_motor')
            .select('*');
          if (error) throw error;
          const activos = (data || []).filter(p => !p.estado || (p.estado || '').trim().toUpperCase() === 'ACTIVO');
          setPrestadoresList(activos);
          
          // Inicializar las sesiones a 0 y montos a vacío para cada prestador
          const sesInitial = {};
          const montosInitial = {};
          activos.forEach(p => {
            sesInitial[p.id_prestador] = 0;
            montosInitial[p.id_prestador] = '';
          });
          setSesionesPrestadores(sesInitial);
          setMontosPrestadores(montosInitial);
          setDistribucionPorMonto(false);
          
          // Autocompletado diferido al gancho reactivo
        } catch (error) {
          console.error("Error al cargar prestadores:", error);
        } finally {
          setCargandoPrestadores(false);
        }
      }
      cargarPrestadores();
      
      // Inicializar campos de pago por defecto
      const getTodayLocal = () => {
        const today = new Date();
        const year = today.getFullYear();
        const month = String(today.getMonth() + 1).padStart(2, '0');
        const day = String(today.getDate()).padStart(2, '0');
        return `${year}-${month}-${day}`;
      };
      setFechaPago(localStorage.getItem('crin_fecha_trabajo_simulada') || getTodayLocal());
      setFormaPago('Efectivo');
      setBilleteraNombre('MERCADOPAGO');
      setBancoNombre('GALICIA');
      setTurnoSeleccionado('MAÑANA');
      setRecibidoPor(usuario || '');
      setEntregadoPor(pacienteSeleccionado?.nombre_apellido || '');
      setImportePago('');
      setDeudaSeleccionadaId('');
      setUsarPagoCombinado(false);
      setPagoEfectivo('');
      setPagoBilletera('');
      setPagoBanco('');
    }
  }, [modalPagoAbierto, pacienteSeleccionado, usuario]);

  const aplicarDistribucionAutomatica = async (idDeuda) => {
    if (!prestadoresList || prestadoresList.length === 0) return;

    const sesZero = {};
    prestadoresList.forEach(p => {
      sesZero[p.id_prestador] = 0;
    });

    let deberiaAutocompletar = false;
    let periodoDeuda = obtenerPeriodoActual();
    setInfoAgendaHistoricaPago(null);
    if (idDeuda === '' || idDeuda === 'FIFO') {
      deberiaAutocompletar = (acuerdos || []).some(ac => ac.tipo_acuerdo === 'MENSUAL' && ac.estado === 'ACTIVO');
      const primeraPendiente = deudasAgrupadas.find(d => d.saldoPendiente > 0.01);
      if (primeraPendiente) {
        if (primeraPendiente.ciclo_mora && /^\d{6}$/.test(String(primeraPendiente.ciclo_mora))) {
          const cm = String(primeraPendiente.ciclo_mora);
          periodoDeuda = `${cm.slice(0, 4)}-${cm.slice(4, 6)}`;
        } else if (primeraPendiente.fecha_vencimiento) {
          periodoDeuda = String(primeraPendiente.fecha_vencimiento).slice(0, 7);
        }
      }
    } else if (idDeuda) {
      const deudaSel = deudasAgrupadas.find(d => String(d.id_deuda) === String(idDeuda));
      if (deudaSel) {
        const acuerdoAsociado = acuerdos.find(ac => String(ac.id_acuerdo) === String(deudaSel.id_acuerdo));
        deberiaAutocompletar = acuerdoAsociado?.tipo_acuerdo === 'MENSUAL';
        if (deudaSel.ciclo_mora && /^\d{6}$/.test(String(deudaSel.ciclo_mora))) {
          const cm = String(deudaSel.ciclo_mora);
          periodoDeuda = `${cm.slice(0, 4)}-${cm.slice(4, 6)}`;
        } else if (deudaSel.fecha_vencimiento) {
          periodoDeuda = String(deudaSel.fecha_vencimiento).slice(0, 7);
        } else if (deudaSel.concepto) {
          periodoDeuda = extraerPeriodoDeFacturaOS(deudaSel.concepto, deudaSel.fecha_movimiento);
        }
      }
    }

    if (!deberiaAutocompletar) {
      setSesionesPrestadores(sesZero);
      return;
    }

    if (pacienteSeleccionado?.id_paciente) {
      try {
        const uuidTarget = '00000000-0000-0000-0000-' + String(pacienteSeleccionado.id_paciente).padStart(12, '0');
        const { sesiones, origen, huboCambiosEnMes } = await obtenerSesionesPacienteParaPeriodo(uuidTarget, periodoDeuda);
        setInfoAgendaHistoricaPago({ origen, periodo: periodoDeuda, huboCambiosEnMes });

        if (sesiones && sesiones.length > 0) {
            const { data: users } = await supabase.from('users').select('*');

            const idViviana = prestadoresList.find(p => p.nombre_prestador.toUpperCase().includes('VIVIANA'))?.id_prestador || 1;
            const PRESTADORES_EXPLICITOS = [
              'JIMENEZ ANA',
              'LAGARDE MARIA',
              'VACA JESSICA',
              'PAZ BARRAZA LAURA',
              'OLIVERA MARINA',
              'VELIZ MATIAS',
              'VELIZ PAULA'
            ].map(n => n.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim());

            const encontrarPrestadorIdLocal = (usuarioNombre, pList) => {
              if (!usuarioNombre) return null;
              const normalizedUser = usuarioNombre.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim();
              if (normalizedUser.includes('por sesion') || normalizedUser.includes('sesion')) return null;
              const userWords = normalizedUser.split(/\s+/).filter(w => w.length >= 2);

              for (const p of pList) {
                const normalizedPrestador = p.nombre_prestador.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim();
                const prestadorWords = normalizedPrestador.split(/\s+/).filter(w => w.length >= 2);
                const match = userWords.every(word => prestadorWords.includes(word));
                if (match) return p.id_prestador;
              }
              
              for (const p of pList) {
                const normalizedPrestador = p.nombre_prestador.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim();
                const prestadorWords = normalizedPrestador.split(/\s+/).filter(w => w.length >= 2);
                const matches = userWords.filter(word => prestadorWords.includes(word));
                if (matches.length >= 2) {
                  return p.id_prestador;
                }
              }
              return null;
            };

            const sesActual = { ...sesZero };

            sesiones.forEach(s => {
              const prof = (users || []).find(u => u.id === s.profesional_id);
              if (!prof) {
                sesActual[idViviana] = (sesActual[idViviana] || 0) + 1;
                return;
              }

              const normProfNombre = prof.nombre.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim();

              // REGLA: Si es Auxiliar o trabaja en modalidad "POR SESION" (ej: MARINA OLIVERA (POR SESION)),
              // la sesión SIEMPRE se atribuye a VIVIANA JIMENEZ (el centro).
              // Al auxiliar se le liquida por aparte según la liquidación de auxiliares.
              const esAuxiliarOPorSesion = (prof.rol || '').toUpperCase().includes('AUXILIAR') ||
                                           normProfNombre.includes('por sesion') ||
                                           normProfNombre.includes('(por sesion)') ||
                                           normProfNombre.includes('sesion');

              if (esAuxiliarOPorSesion) {
                sesActual[idViviana] = (sesActual[idViviana] || 0) + 1;
                return;
              }

              const esExplicito = PRESTADORES_EXPLICITOS.some(n => {
                const pWords = n.split(/\s+/);
                const profWords = normProfNombre.split(/\s+/);
                return pWords.every(w => profWords.includes(w)) || profWords.every(w => pWords.includes(w));
              });

              if (esExplicito) {
                const matchedPrestadorId = encontrarPrestadorIdLocal(prof.nombre, prestadoresList);
                if (matchedPrestadorId) {
                  sesActual[matchedPrestadorId] = (sesActual[matchedPrestadorId] || 0) + 1;
                } else {
                  sesActual[idViviana] = (sesActual[idViviana] || 0) + 1;
                }
              } else {
                sesActual[idViviana] = (sesActual[idViviana] || 0) + 1;
              }
            });

            setSesionesPrestadores(sesActual);
          } else {
            setSesionesPrestadores(sesZero);
          }
      } catch (err) {
        console.error("Error al aplicar distribución de sesiones:", err);
        setSesionesPrestadores(sesZero);
      }
    } else {
      setSesionesPrestadores(sesZero);
    }
  };

  useEffect(() => {
    if (modalPagoAbierto && prestadoresList.length > 0) {
      aplicarDistribucionAutomatica(deudaSeleccionadaId);
    }
  }, [deudaSeleccionadaId, modalPagoAbierto, prestadoresList]);

const confirmarRegistroPago = async () => {
    // 1. Validar Importe
    const importeNum = parseFloat(importePago);
    if (isNaN(importeNum) || importeNum <= 0) {
      alert("Por favor ingrese un importe de pago válido mayor a 0.");
      return;
    }
    
    // 2. Validar Fecha
    if (!fechaPago || fechaPago.trim() === '') {
      alert("Por favor seleccione la fecha del pago.");
      return;
    }
    
    // 3. Validar Deuda Seleccionada
    if (!deudaSeleccionadaId) {
      alert("Por favor seleccione la deuda a pagar.");
      return;
    }
    
    // 4. Validar Detalles según la Forma de Pago (Simple o Combinada)
    if (usarPagoCombinado) {
      const valEf = parseFloat(pagoEfectivo) || 0;
      const valBi = parseFloat(pagoBilletera) || 0;
      const valBa = parseFloat(pagoBanco) || 0;
      const sumaMetodos = Math.round((valEf + valBi + valBa) * 100) / 100;
      
      if (Math.abs(sumaMetodos - importeNum) > 0.01) {
        alert(`La suma de los medios de pago ($${sumaMetodos.toLocaleString('es-AR')}) no coincide con el importe total a pagar ($${importeNum.toLocaleString('es-AR')}).`);
        return;
      }
      if (valBi > 0 && (!billeteraNombre || billeteraNombre.trim() === '')) {
        alert("Por favor seleccione la billetera virtual para el cobro por QR.");
        return;
      }
      if (valBa > 0 && (!bancoNombre || bancoNombre.trim() === '')) {
        alert("Por favor seleccione el banco receptor para la transferencia.");
        return;
      }
    } else {
      if (formaPago === 'QR (Mercado Pago)') {
        if (!billeteraNombre || billeteraNombre.trim() === '') {
          alert("Por favor seleccione la billetera virtual.");
          return;
        }
      } else if (formaPago === 'Transferencia / Depósito') {
        if (!bancoNombre || bancoNombre.trim() === '') {
          alert("Por favor seleccione el banco receptor.");
          return;
        }
      }
    }
    
    // 5. Validar Distribución de Sesiones o Montos a Prestadores
    if (distribucionPorMonto) {
      const totalMonto = Object.values(montosPrestadores).reduce((acc, curr) => acc + (parseFloat(curr) || 0), 0);
      if (totalMonto <= 0) {
        alert("Por favor distribuya al menos $1 entre los prestadores de la lista para poder proceder con el pago.");
        return;
      }
      if (totalMonto > (importeNum + 0.01)) {
        alert(`El total de la distribución por montos ($${totalMonto.toLocaleString('es-AR')}) supera el importe total a pagar ($${importeNum.toLocaleString('es-AR')}).`);
        return;
      }
    } else {
      const totalSesiones = Object.values(sesionesPrestadores).reduce((acc, curr) => acc + (parseInt(curr) || 0), 0);
      if (totalSesiones <= 0) {
        alert("Por favor distribuya al menos 1 sesión entre los prestadores de la lista para poder proceder con el pago.");
        return;
      }
    }
    
    setProcesandoPago(true);
    try {
      // 🛠️ RESOLVER OBJETO DE DEUDA SELECCIONADA DE FORMA SEGURA
      let deudaSeleccionadaObj = null;
      if (deudaSeleccionadaId !== 'FIFO') {
        deudaSeleccionadaObj = deudasAgrupadas.find(d => String(d.id_deuda) === String(deudaSeleccionadaId));
      } else {
        deudaSeleccionadaObj = deudasAgrupadas[0] || null;
      }

      // 1. Obtener el próximo id_pago consultando movimientoscuenta_motor (filtrando NULL)
      const { data: maxPagoDataMov, error: errorMaxPagoMov } = await supabase
        .from('movimientoscuenta_motor')
        .select('id_pago')
        .not('id_pago', 'is', null)
        .order('id_pago', { ascending: false })
        .limit(1);
        
      if (errorMaxPagoMov) throw errorMaxPagoMov;

      const { data: maxPagoDataPrest, error: errorMaxPagoPrest } = await supabase
        .from('movprestadores_motor')
        .select('id_pago')
        .not('id_pago', 'is', null)
        .order('id_pago', { ascending: false })
        .limit(1);

      if (errorMaxPagoPrest) throw errorMaxPagoPrest;

      const { data: maxPagoDataMotorTab, error: errorMaxPagoDataMotor } = await supabase
        .from('pagos_motor')
        .select('id_pago')
        .not('id_pago', 'is', null)
        .order('id_pago', { ascending: false })
        .limit(1);

      if (errorMaxPagoDataMotor) throw errorMaxPagoDataMotor;

      const maxPagoMov = (maxPagoDataMov && maxPagoDataMov[0]?.id_pago) ? parseInt(maxPagoDataMov[0].id_pago) : 0;
      const maxPagoPrest = (maxPagoDataPrest && maxPagoDataPrest[0]?.id_pago) ? parseInt(maxPagoDataPrest[0].id_pago) : 0;
      const maxPagoMotorTab = (maxPagoDataMotorTab && maxPagoDataMotorTab[0]?.id_pago) ? parseInt(maxPagoDataMotorTab[0].id_pago) : 0;
      const nextIdPago = Math.max(maxPagoMov, maxPagoPrest, maxPagoMotorTab) + 1;

      const { data: maxMovData, error: errorMaxMov } = await supabase
        .from('movimientoscuenta_motor')
        .select('id_movimiento')
        .order('id_movimiento', { ascending: false })
        .limit(1);

      if (errorMaxMov) throw errorMaxMov;
      const nextIdMovimiento = (maxMovData && maxMovData[0]?.id_movimiento ? parseInt(maxMovData[0].id_movimiento) : 0) + 1;
      
      const asignaciones = [];
      let restante = importeNum;

      if (deudaSeleccionadaId === 'FIFO') {
        const deudasOrdenadas = [...deudasAgrupadas].sort((a, b) => {
          const dateA = a.fecha_vencimiento || '';
          const dateB = b.fecha_vencimiento || '';
          return dateA.localeCompare(dateB);
        });

        for (const d of deudasOrdenadas) {
          if (restante <= 0) break;
          const monto = Math.min(restante, d.saldoReal);
          if (monto > 0) {
            asignaciones.push({
              id_deuda: d.id_deuda,
              id_acuerdo: d.id_acuerdo,
              montoAsignado: monto,
              concepto: d.concepto
            });
            restante -= monto;
          }
        }

        if (restante > 0) {
          if (asignaciones.length > 0) {
            asignaciones[0].montoAsignado = Math.round((asignaciones[0].montoAsignado + restante) * 100) / 100;
          } else {
            asignaciones.push({
              id_deuda: null,
              id_acuerdo: null,
              montoAsignado: restante,
              concepto: 'Pago a cuenta'
            });
          }
        }
      } else {
        const deudaSel = deudasAgrupadas.find(d => String(d.id_deuda) === String(deudaSeleccionadaId));
        if (!deudaSel) {
          throw new Error("La deuda seleccionada no es válida.");
        }

        const balanceSeleccionada = deudaSel.saldoReal;
        const montoAsignadoSeleccionada = Math.min(restante, balanceSeleccionada);
        
        asignaciones.push({
          id_deuda: deudaSel.id_deuda,
          id_acuerdo: deudaSel.id_acuerdo,
          montoAsignado: montoAsignadoSeleccionada,
          concepto: deudaSel.concepto
        });
        
        restante -= montoAsignadoSeleccionada;
        
        if (restante > 0) {
          const otrasDeudas = deudasAgrupadas
            .filter(d => String(d.id_deuda) !== String(deudaSeleccionadaId))
            .sort((a, b) => {
              const dateA = a.fecha_vencimiento || '';
              const dateB = b.fecha_vencimiento || '';
              return dateA.localeCompare(dateB);
            });
            
          for (const d of otrasDeudas) {
            if (restante <= 0) break;
            const monto = Math.min(restante, d.saldoReal);
            if (monto > 0) {
              asignaciones.push({
                id_deuda: d.id_deuda,
                id_acuerdo: d.id_acuerdo,
                montoAsignado: monto,
                concepto: d.concepto
              });
              restante -= monto;
            }
          }
        }
        
        if (restante > 0) {
          asignaciones[0].montoAsignado = Math.round((asignaciones[0].montoAsignado + restante) * 100) / 100;
        }
      }
      
      const nuevosMovimientos = asignaciones.map((asig, idx) => ({
        id_movimiento: nextIdMovimiento + idx,
        id_paciente: pacienteSeleccionado.id_paciente,
        id_acuerdo: asig.id_acuerdo,
        id_deuda: asig.id_deuda,
        fecha_movimiento: fechaPago,
        fecha_cuota_origen: fechaPago,
        fecha_vencimiento: fechaPago,
        tipo_movimiento: 'pago',
        subtipo: 'pago_cuota',
        concepto: `Cobro: Pago de ${asig.concepto}`,
        debe: '0',
        haber: asig.montoAsignado.toString(),
        saldo: '0.00',
        id_pago: nextIdPago,
        usuario: usuario || 'Sistema'
      }));
      
      const { error: errInsertMovs } = await supabase
        .from('movimientoscuenta_motor')
        .insert(nuevosMovimientos);
        
      if (errInsertMovs) throw errInsertMovs;

      // Si alguna deuda pagada desde la ficha del paciente corresponde a una prestación/factura de Obra Social,
      // reflejar también el cobro (PAGO_OS) en la cuenta corriente de la Obra Social (id_paciente = 0)
      let offsetMovOS = nuevosMovimientos.length;
      for (const asig of asignaciones) {
        if (asig.id_acuerdo && (asig.concepto || '').toUpperCase().includes('O.S.')) {
          const { data: facOS } = await supabase
            .from('movimientoscuenta_motor')
            .select('*')
            .eq('id_paciente', 0)
            .eq('id_acuerdo', asig.id_acuerdo)
            .eq('tipo_movimiento', 'FACTURA_OS')
            .maybeSingle();

          if (facOS) {
            const movPagoOS = {
              id_movimiento: nextIdMovimiento + offsetMovOS,
              id_paciente: 0,
              id_acuerdo: asig.id_acuerdo,
              id_origen: facOS.id_movimiento,
              tipo_movimiento: 'PAGO_OS',
              subtipo: facOS.subtipo || 'OBRA SOCIAL',
              concepto: `Cobro / Liquidación O.S. ${facOS.subtipo || ''} (Cancela ${(facOS.concepto || '').split(' - ')[0] || 'Factura'}) - Comp: #S/N (${formaPago.toUpperCase()})`,
              debe: '0',
              haber: asig.montoAsignado.toString(),
              saldo: '0',
              id_pago: nextIdPago,
              fecha_movimiento: fechaPago,
              fecha_registro: new Date().toISOString(),
              usuario: usuario || 'Sistema'
            };
            await supabase.from('movimientoscuenta_motor').insert([movPagoOS]);
            offsetMovOS++;
          }
        }
      }
      
      if (usarPagoCombinado) {
        const valEf = parseFloat(pagoEfectivo) || 0;
        const valBi = parseFloat(pagoBilletera) || 0;
        const valBa = parseFloat(pagoBanco) || 0;

        if (valEf > 0) {
          const registroCaja = {
            fecha: fechaPago,
            usuario: usuario || 'Sistema',
            recibido_por: null,
            entregado_por: null,
            turno: null,
            id_turno: null,
            tipo: 'INGRESO',
            concepto: `Cobranza paciente (Efectivo/Comb): ${pacienteSeleccionado.nombre_apellido}`,
            medio_pago: 'EFECTIVO',
            importe: valEf.toString(),
            saldo: '0.00',
            id_pago: nextIdPago,
            observaciones: `Imputado a deuda ID: ${deudaSeleccionadaId} | Parte de Pago Combinado`,
            cierre_turno: false
          };
          const { error: errCaja } = await supabase.from('caja_motor').insert([registroCaja]);
          if (errCaja) throw errCaja;
        }

        if (valBi > 0) {
          const registroBilletera = {
            fecha: fechaPago,
            usuario: usuario || 'Sistema',
            billetera: billeteraNombre.toUpperCase(),
            tipo: 'INGRESO',
            concepto: `Cobranza paciente QR (Comb): ${pacienteSeleccionado.nombre_apellido}`,
            importe: valBi,
            saldo: valBi,
            id_pago: nextIdPago
          };
          const { error: errBill } = await supabase.from('billeteras_motor').insert([registroBilletera]);
          if (errBill) throw errBill;
        }

        if (valBa > 0) {
          const registroBanco = {
            fecha: fechaPago,
            usuario: usuario || 'Sistema',
            banco: bancoNombre.toUpperCase(),
            tipo: 'INGRESO',
            concepto: `Cobranza paciente Transf (Comb): ${pacienteSeleccionado.nombre_apellido}`,
            importe: valBa,
            saldo: valBa,
            id_pago: nextIdPago
          };
          const { error: errBanco } = await supabase.from('bancos_motor').insert([registroBanco]);
          if (errBanco) throw errBanco;
        }
      } else {
        if (formaPago === 'Efectivo') {
          const registroCaja = {
            fecha: fechaPago,
            usuario: usuario || 'Sistema',
            recibido_por: null,
            entregado_por: null,
            turno: null,
            id_turno: null,
            tipo: 'INGRESO',
            concepto: `Cobranza paciente: ${pacienteSeleccionado.nombre_apellido}`,
            medio_pago: 'EFECTIVO',
            importe: importeNum.toString(),
            saldo: '0.00',
            id_pago: nextIdPago,
            observaciones: `Imputado a deuda ID: ${deudaSeleccionadaId}`,
            cierre_turno: false
          };
          
          const { error: errCaja } = await supabase.from('caja_motor').insert([registroCaja]);
          if (errCaja) throw errCaja;
          
        } else if (formaPago === 'QR (Mercado Pago)') {
          const registroBilletera = {
            fecha: fechaPago,
            usuario: usuario || 'Sistema',
            billetera: billeteraNombre.toUpperCase(),
            tipo: 'INGRESO',
            concepto: `Cobranza paciente QR: ${pacienteSeleccionado.nombre_apellido}`,
            importe: importeNum,
            saldo: importeNum,
            id_pago: nextIdPago
          };
          
          const { error: errBill } = await supabase.from('billeteras_motor').insert([registroBilletera]);
          if (errBill) throw errBill;
          
        } else if (formaPago === 'Transferencia / Depósito') {
          const registroBanco = {
            fecha: fechaPago,
            usuario: usuario || 'Sistema',
            banco: bancoNombre.toUpperCase(),
            tipo: 'INGRESO',
            concepto: `Cobranza paciente Transf: ${pacienteSeleccionado.nombre_apellido}`,
            importe: importeNum,
            saldo: importeNum,
            id_pago: nextIdPago
          };
          
          const { error: errBanco } = await supabase.from('bancos_motor').insert([registroBanco]);
          if (errBanco) throw errBanco;
        }
      }
      
      let importesDistribuidos = {};
      let prestadoresConDistribucion = [];

      if (distribucionPorMonto) {
        prestadoresConDistribucion = prestadoresList.filter(p => (parseFloat(montosPrestadores[p.id_prestador]) || 0) > 0);
        prestadoresConDistribucion.forEach((p) => {
          importesDistribuidos[p.id_prestador] = parseFloat(montosPrestadores[p.id_prestador]);
        });
      } else {
        const totalSesiones = Object.values(sesionesPrestadores).reduce((acc, curr) => acc + (parseInt(curr) || 0), 0);
        if (totalSesiones > 0) {
          prestadoresConDistribucion = prestadoresList.filter(p => (sesionesPrestadores[p.id_prestador] || 0) > 0);
          let sumaImportes = 0;
          
          prestadoresConDistribucion.forEach((p) => {
            const ses = sesionesPrestadores[p.id_prestador];
            let share = (ses / totalSesiones) * importeNum;
            share = Math.round(share * 100) / 100;
            
            importesDistribuidos[p.id_prestador] = share;
            sumaImportes += share;
          });
          
          const diffRedondeo = Math.round((importeNum - sumaImportes) * 100) / 100;
          if (diffRedondeo !== 0 && prestadoresConDistribucion.length > 0) {
            const firstId = prestadoresConDistribucion[0].id_prestador;
            importesDistribuidos[firstId] = Math.round((importesDistribuidos[firstId] + diffRedondeo) * 100) / 100;
          }
        }
      }

      if (prestadoresConDistribucion.length > 0) {
        let nombreAcuerdoRef = 'Sin Acuerdo';
        if (deudaSeleccionadaId !== 'FIFO' && deudaSeleccionadaObj?.nombre_prestacion && deudaSeleccionadaObj.nombre_prestacion !== 'Sin Acuerdo') {
          nombreAcuerdoRef = deudaSeleccionadaObj.nombre_prestacion;
        } else {
          const acuerdoMensual = acuerdos?.find(ac => ac.tipo_acuerdo === 'MENSUAL' && ac.estado === 'ACTIVO');
          if (acuerdoMensual) {
            nombreAcuerdoRef = acuerdoMensual.nombre_prestacion;
          } else if (deudaSeleccionadaObj?.nombre_prestacion && deudaSeleccionadaObj.nombre_prestacion !== 'Sin Acuerdo') {
            nombreAcuerdoRef = deudaSeleccionadaObj.nombre_prestacion;
          } else if (acuerdos && acuerdos.length > 0) {
            nombreAcuerdoRef = acuerdos[0].nombre_prestacion;
          }
        }

        const nuevosMovPrestadores = prestadoresConDistribucion.map(p => ({
          id_prestador: p.id_prestador,
          id_paciente: pacienteSeleccionado.id_paciente,
          fecha: fechaPago,
          id_pago: nextIdPago,
          concepto: `Liquidación paciente: ${pacienteSeleccionado.nombre_apellido}`,
          debe: '0',
          haber: importesDistribuidos[p.id_prestador].toString(),
          saldo: '0.00',
          usuario: usuario || 'Sistema',
          acuerdo: nombreAcuerdoRef
        }));
        
        const { error: errInsertPrestadores } = await supabase
          .from('movprestadores_motor')
          .insert(nuevosMovPrestadores);
          
        if (errInsertPrestadores) throw errInsertPrestadores;
      }
      
      const valEf = parseFloat(pagoEfectivo) || 0;
      const valBi = parseFloat(pagoBilletera) || 0;
      const valBa = parseFloat(pagoBanco) || 0;

      const nuevoRegistroPago = {
        id_pago: nextIdPago,
        id_cuota: null,
        id_paciente: pacienteSeleccionado.id_paciente.toString(),
        fecha_pago: fechaPago,
        importe: importeNum.toString().replace('.', ','),
        observacion: usarPagoCombinado 
          ? `Cobro combinado | ID Deuda: ${deudaSeleccionadaId} | Ef: $${valEf}, MP: $${valBi}, Transf: $${valBa}`
          : `Imputado a deuda ID: ${deudaSeleccionadaId}`,
        forma_pago: usarPagoCombinado ? 'COMBINADO' : formaPago.toUpperCase(),
        usuario: usuario || 'Sistema',
        fecha_registro: new Date().toISOString(),
        id_acuerdo: deudaSeleccionadaObj ? deudaSeleccionadaObj.id_acuerdo : null,
        estado: 'ACTIVO'
      };

      const { error: errInsertPagoMotor } = await supabase
        .from('pagos_motor')
        .insert([nuevoRegistroPago]);

      if (errInsertPagoMotor) throw errInsertPagoMotor;
      
      setMensaje({ texto: "Pago registrado exitosamente.", tipo: 'exito' });
      setModalPagoAbierto(false);
      
      seleccionarPacientePorId({ target: { value: pacienteSeleccionado.id_paciente } });
      
    } catch (error) {
      console.error("Error al registrar pago:", error);
      alert("Error al registrar pago: " + error.message);
    } finally {
      setProcesandoPago(false);
    }
  };

  const consultarUltimaDistribucion = async () => {
    if (!pacienteSeleccionado) return;
    setCargandoUltimaDist(true);
    setUltimaDistInfo(null);
    try {
      const { data: pagos, error: errPagos } = await supabase
        .from('pagos_motor')
        .select('*')
        .eq('id_paciente', pacienteSeleccionado.id_paciente.toString())
        .eq('estado', 'ACTIVO')
        .order('id_pago', { ascending: false })
        .limit(1);

      if (errPagos) throw errPagos;
      if (!pagos || pagos.length === 0) {
        alert("Este paciente no registra pagos previos activos.");
        return;
      }

      const ultimoPago = pagos[0];

      const { data: movs, error: errMovs } = await supabase
        .from('movprestadores_motor')
        .select('*')
        .eq('id_pago', ultimoPago.id_pago);

      if (errMovs) throw errMovs;

      const lineas = (movs || []).map(m => {
        const prestadorObj = prestadoresList.find(p => p.id_prestador === m.id_prestador);
        return {
          ...m,
          nombre_prestador: prestadorObj ? prestadorObj.nombre_prestador : `Prestador ID: ${m.id_prestador}`
        };
      });

      // Deducir las sesiones a partir de la proporción de haberes
      const importes = lineas.map(l => parsearMoneda(l.haber));
      const sesionesDeducidas = deducirSesiones(importes);
      
      const lineasConSesiones = lineas.map((l, index) => ({
        ...l,
        sesionesDeducidas: sesionesDeducidas[index] || 0
      }));

      setUltimaDistInfo({
        pago: ultimoPago,
        lineas: lineasConSesiones
      });
    } catch (err) {
      console.error("Error al consultar última distribución:", err);
      alert("Error al obtener la información: " + err.message);
    } finally {
      setCargandoUltimaDist(false);
    }
  };

  const obtenerBadgeFormaPago = (forma) => {
    if (!forma) {
      return {
        texto: 'No especificada',
        icono: '💳',
        bg: '#f1f5f9',
        color: '#475569',
        border: '#cbd5e1'
      };
    }

    const f = forma.toString().toUpperCase().trim();

    if (f.includes('EFECTIVO')) {
      return {
        texto: 'EFECTIVO',
        icono: '💵',
        bg: '#dcfce7',
        color: '#166534',
        border: '#86efac'
      };
    }
    if (f.includes('TRANSF') || f.includes('DEPÓSITO') || f.includes('DEPOSITO') || f.includes('BANCO')) {
      return {
        texto: forma,
        icono: '🏦',
        bg: '#e0f2fe',
        color: '#0369a1',
        border: '#bae6fd'
      };
    }
    if (f.includes('QR') || f.includes('MERCADO PAGO') || f.includes('MP')) {
      return {
        texto: forma,
        icono: '📱',
        bg: '#fef3c7',
        color: '#92400e',
        border: '#fde68a'
      };
    }
    if (f.includes('COMBINADO')) {
      return {
        texto: 'COMBINADO',
        icono: '🔀',
        bg: '#f3e8ff',
        color: '#7e22ce',
        border: '#d8b4fe'
      };
    }
    if (f.includes('MULTIPLE') || f.includes('MÚLTIPLE')) {
      return {
        texto: 'PAGO MÚLTIPLE',
        icono: '💳',
        bg: '#f1f5f9',
        color: '#334155',
        border: '#cbd5e1'
      };
    }

    return {
      texto: forma,
      icono: '💳',
      bg: '#f8fafc',
      color: '#334155',
      border: '#cbd5e1'
    };
  };

  const verDistribucionPago = async (idPago, montoPago, fechaPago) => {
    setDistPagoId(idPago);
    setModalDistPagoAbierto(true);
    setCargandoDistPago(true);
    setDistPagoInfo(null);
    try {
      // 1. Consultar el pago en pagos_motor para recuperar la forma de pago, observacion y usuario
      const { data: pagoData, error: errPago } = await supabase
        .from('pagos_motor')
        .select('*')
        .eq('id_pago', idPago)
        .maybeSingle();

      if (errPago) {
        console.warn("Aviso al consultar pago en pagos_motor:", errPago);
      }

      const formaPagoRecuperada = pagoData?.forma_pago || 'No especificada';
      const observacionRecuperada = pagoData?.observacion || null;
      const usuarioRecuperado = pagoData?.usuario || null;

      // 2. Consultar distribuciones en movprestadores_motor
      const { data: movs, error: errMovs } = await supabase
        .from('movprestadores_motor')
        .select('*')
        .eq('id_pago', idPago);

      if (errMovs) throw errMovs;

      if (!movs || movs.length === 0) {
        setDistPagoInfo({
          id_pago: idPago,
          monto: montoPago,
          fecha: fechaPago,
          forma_pago: formaPagoRecuperada,
          observacion: observacionRecuperada,
          usuario: usuarioRecuperado,
          lineas: []
        });
        return;
      }

      const idsPrestadores = [...new Set(movs.map(m => m.id_prestador))];
      const { data: prestadoresInfo, error: errPrestadores } = await supabase
        .from('prestadores_motor')
        .select('id_prestador, nombre_prestador')
        .in('id_prestador', idsPrestadores);

      if (errPrestadores) throw errPrestadores;

      const mapaNombres = {};
      (prestadoresInfo || []).forEach(p => {
        mapaNombres[String(p.id_prestador)] = p.nombre_prestador;
      });

      const lineas = movs.map(m => {
        return {
          ...m,
          nombre_prestador: mapaNombres[String(m.id_prestador)] || `Prestador ID: ${m.id_prestador}`
        };
      });

      const importes = lineas.map(l => parsearMoneda(l.haber));
      const sesionesDeducidas = deducirSesiones(importes);
      
      const lineasConSesiones = lineas.map((l, index) => ({
        ...l,
        sesionesDeducidas: sesionesDeducidas[index] || 0
      }));

      setDistPagoInfo({
        id_pago: idPago,
        monto: montoPago,
        fecha: fechaPago,
        forma_pago: formaPagoRecuperada,
        observacion: observacionRecuperada,
        usuario: usuarioRecuperado,
        lineas: lineasConSesiones
      });
    } catch (err) {
      console.error("Error al ver distribución de pago:", err);
      alert("Error al cargar la distribución: " + err.message);
    } finally {
      setCargandoDistPago(false);
    }
  };

  const handleNuevoAcuerdoGuardado = async (newIdAcuerdo) => {
    // 1. Cambiar a la pestaña acuerdos para que el usuario vea la tarjeta creada
    setVistaActiva('acuerdos');

    // 2. Recargar el paciente
    await seleccionarPacientePorId({ target: { value: pacienteSeleccionado.id_paciente } });
    
    // 3. Verificar si el nuevo acuerdo es de Obra Social o sin cargo al paciente
    const { data: acNuevo } = await supabase
      .from('acuerdos_motor')
      .select('id_acuerdo, importe_actual, observaciones')
      .eq('id_acuerdo', newIdAcuerdo)
      .maybeSingle();

    const esOS = acNuevo && (
      parseFloat(acNuevo.importe_actual || 0) === 0 ||
      acNuevo.observaciones?.toUpperCase().includes('OBRA SOCIAL') ||
      acNuevo.observaciones?.includes('OBRA_SOCIAL') ||
      acNuevo.observaciones?.includes('FACTURADO')
    );

    // Si es de Obra Social, NO abrir modal de cobro (el paciente no debe pagar nada)
    if (esOS) return;

    // 4. Si es acuerdo particular con deuda, abrir modal de cobro/pago
    setTimeout(() => {
      setModalPagoAbierto(true);
      supabase.from('movimientoscuenta_motor')
        .select('id_deuda, debe')
        .eq('id_acuerdo', newIdAcuerdo)
        .order('id_movimiento', { ascending: false })
        .limit(1)
        .then(({ data }) => {
          if (data && data.length > 0) {
            const dId = String(data[0].id_deuda);
            setDeudaSeleccionadaId(dId);
            setImportePago(String(data[0].debe));
          }
        });
    }, 200);
  };

  useEffect(() => {
    if (modalAjusteAbierto) {
      setFechaAjuste(localStorage.getItem('crin_fecha_trabajo_simulada') || new Date().toISOString().split('T')[0]);
      setDeudaAjusteId('');
      setImporteAjuste('');
      setConceptoAjuste(tipoAjusteSeleccionado === 'nota_credito' ? 'Bonificación por acuerdo' : 'Intereses por mora');
      setObservacionAjuste('');
    }
  }, [modalAjusteAbierto, tipoAjusteSeleccionado]);

  const confirmarRegistroAjuste = async () => {
    const importeNum = parseFloat(importeAjuste);
    if (isNaN(importeNum) || importeNum <= 0) {
      alert("Por favor ingrese un importe válido mayor a 0.");
      return;
    }
    if (!deudaAjusteId) {
      alert("Por favor seleccione la deuda a la cual aplicar el ajuste.");
      return;
    }
    
    setProcesandoAjuste(true);
    try {
      // 1. Insertar en la tabla ajustes_motor
      const registroAjuste = {
        id_paciente: pacienteSeleccionado.id_paciente,
        fecha_ajuste: fechaAjuste,
        tipo_ajuste: tipoAjusteSeleccionado,
        importe: importeNum.toString(),
        concepto: conceptoAjuste || (tipoAjusteSeleccionado === 'nota_credito' ? 'Nota de Crédito' : 'Nota de Débito'),
        observacion: observacionAjuste || '',
        usuario: usuario || 'Sistema'
      };
      
      const { data: insertResult, error: errAjuste } = await supabase
        .from('ajustes_motor')
        .insert([registroAjuste])
        .select('*');
        
      if (errAjuste) throw errAjuste;
      const nuevoAjusteId = insertResult && insertResult[0]?.id_ajuste ? insertResult[0].id_ajuste : null;
      
      // 2. Obtener el próximo id_movimiento
      const { data: maxMovData, error: errorMaxMov } = await supabase
        .from('movimientoscuenta_motor')
        .select('id_movimiento')
        .order('id_movimiento', { ascending: false })
        .limit(1);

      if (errorMaxMov) throw errorMaxMov;
      let nextIdMovimiento = (maxMovData && maxMovData[0]?.id_movimiento ? parseInt(maxMovData[0].id_movimiento) : 0) + 1;

      // 3. Imputar movimientos de acuerdo a si es FIFO o seleccionada
      if (deudaAjusteId === 'FIFO' && tipoAjusteSeleccionado === 'nota_credito') {
        const mapaSaldos = {};
        movimientosDetallados.forEach(m => {
          if (!m.id_deuda) return;
          if (!mapaSaldos[m.id_deuda]) {
            mapaSaldos[m.id_deuda] = {
              id_deuda: m.id_deuda,
              id_acuerdo: m.id_acuerdo,
              concepto: m.concepto || `Deuda #${m.id_deuda}`,
              debe: 0,
              haber: 0,
              fecha_vencimiento: m.fecha_vencimiento || m.fecha_movimiento || ''
            };
          }
          mapaSaldos[m.id_deuda].debe += parsearMoneda(m.debe);
          mapaSaldos[m.id_deuda].haber += parsearMoneda(m.haber);
        });

        const sortedDeudas = Object.values(mapaSaldos)
          .map(d => ({ ...d, saldoReal: d.debe - d.haber }))
          .filter(d => d.saldoReal > 0.01)
          .sort((a, b) => a.fecha_vencimiento.localeCompare(b.fecha_vencimiento));

        let restante = importeNum;
        const nuevosMovs = [];

        for (const d of sortedDeudas) {
          if (restante <= 0) break;
          const montoAsignar = Math.min(restante, d.saldoReal);
          if (montoAsignar > 0) {
            nuevosMovs.push({
              id_movimiento: nextIdMovimiento,
              id_paciente: pacienteSeleccionado.id_paciente,
              id_acuerdo: d.id_acuerdo,
              id_deuda: d.id_deuda,
              fecha_movimiento: fechaAjuste,
              fecha_cuota_origen: fechaAjuste,
              fecha_vencimiento: fechaAjuste,
              tipo_movimiento: 'ajuste',
              subtipo: 'nota_credito',
              concepto: `N.Crédito: ${conceptoAjuste || 'Ajuste general'}`,
              debe: '0',
              haber: montoAsignar.toString(),
              saldo: '0.00',
              usuario: usuario || 'Sistema',
              id_origen: nuevoAjusteId
            });
            restante -= montoAsignar;
            nextIdMovimiento++;
          }
        }

        if (restante > 0) {
          nuevosMovs.push({
            id_movimiento: nextIdMovimiento,
            id_paciente: pacienteSeleccionado.id_paciente,
            id_acuerdo: null,
            id_deuda: null,
            fecha_movimiento: fechaAjuste,
            fecha_cuota_origen: fechaAjuste,
            fecha_vencimiento: fechaAjuste,
            tipo_movimiento: 'ajuste',
            subtipo: 'nota_credito',
            concepto: `N.Crédito: ${conceptoAjuste || 'Ajuste general'}`,
            debe: '0',
            haber: restante.toString(),
            saldo: '0.00',
            usuario: usuario || 'Sistema',
            id_origen: nuevoAjusteId
          });
          nextIdMovimiento++;
        }

        const { error: errInsertMovs } = await supabase
          .from('movimientoscuenta_motor')
          .insert(nuevosMovs);

        if (errInsertMovs) throw errInsertMovs;

      } else {
        const mapaSaldos = {};
        movimientosDetallados.forEach(m => {
          if (!m.id_deuda) return;
          if (!mapaSaldos[m.id_deuda]) {
            mapaSaldos[m.id_deuda] = {
              id_deuda: m.id_deuda,
              concepto: m.concepto || `Deuda #${m.id_deuda}`,
              id_acuerdo: m.id_acuerdo
            };
          }
        });
        const deuda = mapaSaldos[deudaAjusteId];
        if (!deuda && deudaAjusteId !== 'FIFO') {
          throw new Error("Deuda seleccionada no encontrada.");
        }

        const nuevoMovimiento = {
          id_movimiento: nextIdMovimiento,
          id_paciente: pacienteSeleccionado.id_paciente,
          id_acuerdo: deuda ? deuda.id_acuerdo : null,
          id_deuda: deuda ? deuda.id_deuda : null,
          fecha_movimiento: fechaAjuste,
          fecha_cuota_origen: fechaAjuste,
          fecha_vencimiento: fechaAjuste,
          tipo_movimiento: 'ajuste',
          subtipo: tipoAjusteSeleccionado,
          concepto: `${tipoAjusteSeleccionado === 'nota_credito' ? 'N.Crédito' : 'N.Débito'}: ${conceptoAjuste}`,
          debe: tipoAjusteSeleccionado === 'nota_debito' ? importeNum.toString() : '0',
          haber: tipoAjusteSeleccionado === 'nota_credito' ? importeNum.toString() : '0',
          saldo: '0.00',
          usuario: usuario || 'Sistema',
          id_origen: nuevoAjusteId
        };
        
        const { error: errMov } = await supabase
          .from('movimientoscuenta_motor')
          .insert([nuevoMovimiento]);
          
        if (errMov) throw errMov;
      }
      
      setMensaje({ texto: `${tipoAjusteSeleccionado === 'nota_credito' ? 'Nota de Crédito' : 'Nota de Débito'} registrada correctamente.`, tipo: 'exito' });
      setModalAjusteAbierto(false);
      
      // Recargar la ficha de paciente
      seleccionarPacientePorId({ target: { value: pacienteSeleccionado.id_paciente } });
      
    } catch (error) {
      console.error("Error al registrar ajuste:", error);
      alert("Error al registrar ajuste: " + error.message);
    } finally {
      setProcesandoAjuste(false);
    }
  };

  const aplicarCruzeSaldosAFavor = async () => {
    if (!window.confirm("¿Deseas imputar automáticamente los saldos a favor acumulados contra las deudas pendientes de este paciente?")) {
      return;
    }
    setCargando(true);
    try {
      const { data: maxMovData, error: errorMaxMov } = await supabase
        .from('movimientoscuenta_motor')
        .select('id_movimiento')
        .order('id_movimiento', { ascending: false })
        .limit(1);

      if (errorMaxMov) throw errorMaxMov;
      let nextIdMovimiento = (maxMovData && maxMovData[0]?.id_movimiento ? parseInt(maxMovData[0].id_movimiento) : 0) + 1;

      const creditos = deudasAgrupadas.filter(d => d.saldoReal < -0.01).map(d => ({ ...d, saldoRestante: Math.abs(d.saldoReal) }));
      const debitos = deudasAgrupadas.filter(d => d.saldoReal > 0.01).map(d => ({ ...d, saldoRestante: d.saldoReal }));

      const nuevosMovimientos = [];
      const fechaHoy = localStorage.getItem('crin_fecha_trabajo_simulada') || new Date().toISOString().split('T')[0];

      for (const cred of creditos) {
        for (const deb of debitos) {
          if (cred.saldoRestante <= 0) break;
          if (deb.saldoRestante <= 0) continue;

          const montoAImputar = Math.min(cred.saldoRestante, deb.saldoRestante);
          if (montoAImputar > 0) {
            // Nota de Débito en la cuenta del crédito (para saldar el saldo negativo)
            nuevosMovimientos.push({
              id_movimiento: nextIdMovimiento++,
              id_paciente: pacienteSeleccionado.id_paciente,
              id_acuerdo: cred.id_acuerdo || 0,
              id_deuda: cred.id_deuda,
              fecha_movimiento: fechaHoy,
              fecha_cuota_origen: fechaHoy,
              fecha_vencimiento: fechaHoy,
              tipo_movimiento: 'ajuste',
              subtipo: 'nota_debito',
              concepto: `N.Débito: Imputación de saldo a favor a Deuda #${deb.id_deuda}`,
              debe: montoAImputar.toFixed(2),
              haber: '0',
              saldo: '0.00',
              usuario: usuario || 'Sistema'
            });

            // Nota de Crédito en la cuenta del débito (para saldar la deuda)
            nuevosMovimientos.push({
              id_movimiento: nextIdMovimiento++,
              id_paciente: pacienteSeleccionado.id_paciente,
              id_acuerdo: deb.id_acuerdo || 0,
              id_deuda: deb.id_deuda,
              fecha_movimiento: fechaHoy,
              fecha_cuota_origen: fechaHoy,
              fecha_vencimiento: fechaHoy,
              tipo_movimiento: 'ajuste',
              subtipo: 'nota_credito',
              concepto: `N.Crédito: Imputación de saldo a favor desde Deuda #${cred.id_deuda}`,
              debe: '0',
              haber: montoAImputar.toFixed(2),
              saldo: '0.00',
              usuario: usuario || 'Sistema'
            });

            cred.saldoRestante -= montoAImputar;
            deb.saldoRestante -= montoAImputar;
          }
        }
      }

      if (nuevosMovimientos.length > 0) {
        const { error: errInsert } = await supabase
          .from('movimientoscuenta_motor')
          .insert(nuevosMovimientos);
        
        if (errInsert) throw errInsert;

        setMensaje({ texto: `Se han imputado con éxito los saldos a favor. Se generaron ${nuevosMovimientos.length} movimientos de ajuste.`, tipo: 'exito' });
        await seleccionarPacientePorId({ target: { value: pacienteSeleccionado.id_paciente } });
      } else {
        alert("No se encontraron saldos a favor compatibles para cruzar.");
      }

    } catch (err) {
      console.error("Error al cruzar saldos a favor:", err);
      alert("Error al cruzar saldos a favor: " + err.message);
    } finally {
      setCargando(false);
    }
  };

  const manejarReversionPago = async (idPago) => {
    if (!window.confirm(`¿Está seguro de que desea revertir el pago con ID Pago #${idPago}? Esto insertará contra-movimientos en la cuenta corriente, caja/medios de pago, y liquidaciones de prestadores.`)) {
      return;
    }
    
    setCargando(true);
    setMensaje({ texto: 'Procesando reversión de pago...', tipo: 'info' });
    
    try {
      const fechaHoy = localStorage.getItem('crin_fecha_trabajo_simulada') || new Date().toISOString().split('T')[0];

      // 1. Obtener movimientos originales de movimientoscuenta_motor con ese id_pago
      const { data: movsOriginales, error: errGetMovs } = await supabase
        .from('movimientoscuenta_motor')
        .select('*')
        .eq('id_pago', idPago);
        
      if (errGetMovs) throw errGetMovs;
      
      if (!movsOriginales || movsOriginales.length === 0) {
        throw new Error("No se encontraron registros del pago original en movimientoscuenta_motor.");
      }

      // Filtrar movimientos que ya hayan sido revertidos para no duplicar la reversión
      const { data: reversosExistentes, error: errCheckRevs } = await supabase
        .from('movimientoscuenta_motor')
        .select('*')
        .eq('id_pago', idPago)
        .eq('subtipo', 'reverso_pago');
        
      if (errCheckRevs) throw errCheckRevs;
      if (reversosExistentes && reversosExistentes.length > 0) {
        throw new Error("Este pago ya ha sido revertido anteriormente.");
      }

      // 1c. Obtener el próximo id_movimiento para la reversión
      const { data: maxMovData, error: errorMaxMov } = await supabase
        .from('movimientoscuenta_motor')
        .select('id_movimiento')
        .order('id_movimiento', { ascending: false })
        .limit(1);

      if (errorMaxMov) throw errorMaxMov;
      const nextIdMovimiento = (maxMovData && maxMovData[0]?.id_movimiento ? parseInt(maxMovData[0].id_movimiento) : 0) + 1;

      // 2. Insertar contra-movimientos en movimientoscuenta_motor (Reverso del Pago)
      // Para la cuenta de Obra Social (id_paciente === 0), se elimina el PAGO_OS para que la factura vuelva a quedar Pendiente limpiamente
      const movsOSOriginales = movsOriginales.filter(orig => Number(orig.id_paciente) === 0);
      const movsPacienteOriginales = movsOriginales.filter(orig => Number(orig.id_paciente) !== 0);

      if (movsOSOriginales.length > 0) {
        const idsMovOS = movsOSOriginales.map(o => o.id_movimiento);
        await supabase
          .from('movimientoscuenta_motor')
          .delete()
          .in('id_movimiento', idsMovOS);
      }

      const nuevosReversosMov = movsPacienteOriginales.map((orig, idx) => {
        const valDebeOrig = parsearMoneda(orig.debe);
        const valHaberOrig = parsearMoneda(orig.haber);
        
        return {
          id_movimiento: nextIdMovimiento + idx,
          id_paciente: orig.id_paciente,
          id_acuerdo: orig.id_acuerdo,
          id_deuda: orig.id_deuda,
          fecha_movimiento: fechaHoy,
          fecha_cuota_origen: fechaHoy,
          fecha_vencimiento: fechaHoy,
          tipo_movimiento: 'ajuste',
          subtipo: 'reverso_pago',
          concepto: `REVERSO Pago: ${orig.concepto}`,
          debe: valHaberOrig.toString(), // Lo que estaba en Haber pasa a Debe (aumenta deuda)
          haber: valDebeOrig.toString(), // Lo que estaba en Debe pasa a Haber
          saldo: '0.00',
          id_pago: idPago, // Mantener el mismo id_pago para relacionarlos
          usuario: usuario || 'Sistema'
        };
      });

      if (nuevosReversosMov.length > 0) {
        const { error: errInsertMovs } = await supabase
          .from('movimientoscuenta_motor')
          .insert(nuevosReversosMov);
          
        if (errInsertMovs) throw errInsertMovs;
      }

      // 3. Revertir en medios de pago (Caja, Billetera o Banco)
      // Buscar en caja_motor
      const { data: cajaOrig, error: errCaja } = await supabase
        .from('caja_motor')
        .select('*')
        .eq('id_pago', idPago)
        .eq('tipo', 'INGRESO');
        
      if (errCaja) throw errCaja;
      
      if (cajaOrig && cajaOrig.length > 0) {
        const hhmm = new Date().toTimeString().split(' ')[0].substring(0, 5).replace(':', '');
        const yyyymmdd = fechaHoy.replace(/-/g, '');
        const autoIdTurno = `${yyyymmdd}_${hhmm}_${(usuario || 'USER').toUpperCase()}`;
        
        const nuevosReversosCaja = cajaOrig.map(orig => ({
          fecha: fechaHoy,
          usuario: usuario || 'Sistema',
          recibido_por: orig.recibido_por,
          entregado_por: orig.entregado_por,
          turno: orig.turno,
          id_turno: autoIdTurno,
          tipo: 'EGRESO',
          concepto: `REVERSO Cobranza: ${orig.concepto}`,
          medio_pago: orig.medio_pago,
          importe: orig.importe,
          saldo: '0.00',
          id_pago: idPago,
          observaciones: `Reversión automática de pago ID: ${idPago}`,
          cierre_turno: false
        }));
        
        const { error: errInsertCaja } = await supabase
          .from('caja_motor')
          .insert(nuevosReversosCaja);
          
        if (errInsertCaja) throw errInsertCaja;
      }

      // Buscar en billeteras_motor
      const { data: billOrig, error: errBill } = await supabase
        .from('billeteras_motor')
        .select('*')
        .eq('id_pago', idPago)
        .eq('tipo', 'INGRESO');
        
      if (errBill) throw errBill;
      
      if (billOrig && billOrig.length > 0) {
        const nuevosReversosBill = billOrig.map(orig => ({
          fecha: fechaHoy,
          usuario: usuario || 'Sistema',
          billetera: orig.billetera,
          tipo: 'EGRESO',
          concepto: `REVERSO Cobranza QR: ${orig.concepto}`,
          importe: orig.importe,
          saldo: -orig.importe,
          id_pago: idPago
        }));
        
        const { error: errInsertBill } = await supabase
          .from('billeteras_motor')
          .insert(nuevosReversosBill);
          
        if (errInsertBill) throw errInsertBill;
      }

      // Buscar en bancos_motor
      const { data: bancoOrig, error: errBanco } = await supabase
        .from('bancos_motor')
        .select('*')
        .eq('id_pago', idPago)
        .eq('tipo', 'INGRESO');
        
      if (errBanco) throw errBanco;
      
      if (bancoOrig && bancoOrig.length > 0) {
        const nuevosReversosBanco = bancoOrig.map(orig => ({
          fecha: fechaHoy,
          usuario: usuario || 'Sistema',
          banco: orig.banco,
          tipo: 'EGRESO',
          concepto: `REVERSO Cobranza Transf: ${orig.concepto}`,
          importe: orig.importe,
          saldo: -orig.importe,
          id_pago: idPago
        }));
        
        const { error: errInsertBanco } = await supabase
          .from('bancos_motor')
          .insert(nuevosReversosBanco);
          
        if (errInsertBanco) throw errInsertBanco;
      }

      // 4. Revertir liquidación a prestadores en movprestadores_motor
      const { data: prestadoresOrig, error: errPrestadores } = await supabase
        .from('movprestadores_motor')
        .select('*')
        .eq('id_pago', idPago);
        
      if (errPrestadores) throw errPrestadores;
      
      if (prestadoresOrig && prestadoresOrig.length > 0) {
        const nuevosReversosPrestadores = prestadoresOrig.map(orig => {
          const valDebe = parseFloat(orig.debe) || 0;
          const valHaber = parseFloat(orig.haber) || 0;
          
          return {
            id_prestador: orig.id_prestador,
            id_paciente: orig.id_paciente,
            fecha: fechaHoy,
            id_pago: idPago,
            concepto: `REVERSO ${orig.concepto}`,
            debe: valHaber.toString(), // Lo que estaba en Haber (pago) pasa a Debe
            haber: valDebe.toString(), // Lo que estaba en Debe pasa a Haber
            saldo: '0.00',
            usuario: usuario || 'Sistema',
            acuerdo: orig.acuerdo
          };
        });
        
        const { error: errInsertPrestadores } = await supabase
          .from('movprestadores_motor')
          .insert(nuevosReversosPrestadores);
          
        if (errInsertPrestadores) throw errInsertPrestadores;
      }

      // 5. Marcar como ANULADO en pagos_motor
      const { error: errUpdatePagoMotor } = await supabase
        .from('pagos_motor')
        .update({ estado: 'ANULADO' })
        .eq('id_pago', idPago);

      if (errUpdatePagoMotor) throw errUpdatePagoMotor;

      setMensaje({ texto: "El pago y todas sus distribuciones fueron revertidos correctamente.", tipo: 'exito' });
      setTimeout(() => setMensaje({ texto: '', tipo: '' }), 4000);
      
      // Recargar la ficha
      seleccionarPacientePorId({ target: { value: pacienteSeleccionado.id_paciente } });
      
    } catch (error) {
      console.error("Error al revertir pago:", error);
      alert("Error al revertir pago: " + error.message);
      } finally {
        setCargando(false);
      }
    };

    const manejarEliminacionAjuste = async (mov) => {
      const esNC = String(mov.subtipo || '').toLowerCase() === 'nota_credito';
      const tipoTexto = esNC ? 'Nota de Crédito' : 'Nota de Débito';
      const importeStr = esNC ? mov.haber : mov.debe;

      if (!window.confirm(`¿Está seguro de que desea eliminar esta ${tipoTexto} por $${parseFloat(importeStr).toLocaleString('es-AR')}?\nEsta acción eliminará el registro de forma permanente en la cuenta corriente del paciente y en el módulo de ajustes.`)) {
        return;
      }

      setCargando(true);
      setMensaje({ texto: `Eliminando ${tipoTexto}...`, tipo: 'info' });

      try {
        // 1. Si el movimiento tiene id_origen, eliminamos por ese identificador único de lote
        if (mov.id_origen) {
          const { error: errDelMov } = await supabase
            .from('movimientoscuenta_motor')
            .delete()
            .eq('id_origen', mov.id_origen);

          if (errDelMov) throw errDelMov;

          const { error: errDelAjuste } = await supabase
            .from('ajustes_motor')
            .delete()
            .eq('id_ajuste', mov.id_origen);

          if (errDelAjuste) {
            console.warn("No se pudo eliminar de ajustes_motor por id_ajuste:", errDelAjuste.message);
          }
        } else {
          // Fallback heredado para movimientos antiguos sin id_origen
          const { error: errDelMov } = await supabase
            .from('movimientoscuenta_motor')
            .delete()
            .eq('id_paciente', mov.id_paciente)
            .eq('fecha_movimiento', mov.fecha_movimiento)
            .eq('tipo_movimiento', mov.tipo_movimiento)
            .eq('subtipo', mov.subtipo)
            .eq('concepto', mov.concepto);

          if (errDelMov) throw errDelMov;

          const prefijo = esNC ? 'N.Crédito: ' : 'N.Débito: ';
          let conceptoOriginal = mov.concepto || '';
          if (conceptoOriginal.startsWith(prefijo)) {
            conceptoOriginal = conceptoOriginal.substring(prefijo.length);
          } else if (conceptoOriginal.startsWith('N.Crédito:')) {
            conceptoOriginal = conceptoOriginal.substring('N.Crédito:'.length);
          } else if (conceptoOriginal.startsWith('N.Débito:')) {
            conceptoOriginal = conceptoOriginal.substring('N.Débito:'.length);
          }
          conceptoOriginal = conceptoOriginal.trim();

          const { error: errDelAjuste } = await supabase
            .from('ajustes_motor')
            .delete()
            .eq('id_paciente', mov.id_paciente)
            .eq('fecha_ajuste', mov.fecha_movimiento)
            .eq('tipo_ajuste', mov.subtipo)
            .or(`concepto.eq."${conceptoOriginal}",concepto.eq."${esNC ? 'Nota de Crédito' : 'Nota de Débito'}"`);

          if (errDelAjuste) {
            console.warn("No se pudo eliminar de ajustes_motor:", errDelAjuste.message);
          }
        }

        setMensaje({ texto: `${tipoTexto} eliminada correctamente de todos los registros.`, tipo: 'exito' });
        setTimeout(() => setMensaje({ texto: '', tipo: '' }), 4000);
        
        // Recargar la ficha
        seleccionarPacientePorId({ target: { value: pacienteSeleccionado.id_paciente } });

      } catch (error) {
        console.error("Error al eliminar ajuste:", error);
        alert("Error al eliminar ajuste: " + error.message);
      } finally {
        setCargando(false);
      }
    };

    const consultarHistorialDeuda = async (idDeuda) => {
      setCargandoHistorialDeuda(true);
      try {
        const { data: movimientos, error: errorMov } = await supabase
          .from('movimientoscuenta_motor')
          .select('*')
          .eq('id_deuda', idDeuda)
          .order('id_movimiento', { ascending: true });

        if (errorMov) throw errorMov;

        if (!movimientos || movimientos.length === 0) {
          alert("No se encontraron movimientos para el ID Deuda " + idDeuda);
          return;
        }

        setHistorialDeudaModal({
          idDeuda,
          movimientos
        });
      } catch (err) {
        console.error("Error al consultar historial:", err);
        alert("Error al cargar el historial: " + err.message);
      } finally {
        setCargandoHistorialDeuda(false);
      }
    };

  const obtenerColorEstado = (estado) => {
    const est = (estado || '').toLowerCase();
    if (est.includes('activo')) return { bg: '#dcfce7', color: '#166534' };
    if (est.includes('finalizado')) return { bg: '#e2e8f0', color: '#334155' };
    if (est.includes('rescindido')) return { bg: '#fee2e2', color: '#991b1b' };
    return { bg: '#fef9c3', color: '#854d0e' };
  };

  const sumaTotalDeuda = deudasAgrupadas.reduce((acc, curr) => acc + curr.saldoReal, 0);

  const totalDebeGeneral = movimientosDetallados.reduce((acc, m) => acc + parsearMoneda(m.debe), 0);
  const totalHaberGeneral = movimientosDetallados.reduce((acc, m) => acc + parsearMoneda(m.haber), 0);
  const saldoFinalGeneral = totalDebeGeneral - totalHaberGeneral;

  const idsPagosRevertidos = new Set(
    movimientosDetallados
      .filter(m => m.subtipo === 'reverso_pago')
      .map(m => m.id_pago)
      .filter(id => id !== null && id !== undefined)
  );

  return (
    <div style={{ maxWidth: '1200px', margin: '0 auto', background: '#fff', padding: '30px', borderRadius: '12px', boxShadow: '0 4px 6px rgba(0,0,0,0.05)' }}>
      
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid #e2e8f0', paddingBottom: '15px', marginBottom: '20px' }}>
        <h2 style={{ color: '#1e293b', margin: 0, fontSize: '22px' }}>🗂️ Ficha Integral de Paciente</h2>
        <button
          onClick={onVolver}
          style={{ background: '#64748b', color: '#fff', border: 'none', padding: '8px 16px', borderRadius: '6px', cursor: 'pointer', fontWeight: '500' }}
        >
          ← Volver al Menú
        </button>
      </div>

      {mensaje.texto && (
        <div style={{ padding: '10px 15px', marginBottom: '20px', borderRadius: '6px', background: mensaje.tipo === 'error' ? '#fee2e2' : '#dcfce7', color: mensaje.tipo === 'error' ? '#991b1b' : '#166534', fontWeight: '500' }}>
          {mensaje.texto}
        </div>
      )}

      {!pacienteSeleccionado && (() => {
        const term = busquedaPacienteSelect.trim().toLowerCase();
        const pacientesFiltrados = term
          ? listaPacientes.filter(p =>
              (p.nombre_apellido && p.nombre_apellido.toLowerCase().includes(term)) ||
              (p.dni && String(p.dni).includes(term)) ||
              String(p.id_paciente) === term ||
              (p.obra_social && p.obra_social.toLowerCase().includes(term))
            )
          : listaPacientes;

        return (
          <div style={{ marginBottom: '25px' }}>
            <label style={{ display: 'block', fontSize: '14px', fontWeight: 'bold', color: '#334155', marginBottom: '8px' }}>
              🔍 Buscar y Seleccionar Paciente:
            </label>

            <div style={{ position: 'relative', marginBottom: '12px' }}>
              <input
                type="text"
                autoFocus
                disabled={cargandoPacientes}
                placeholder={cargandoPacientes ? 'Cargando pacientes...' : 'Escribí apellido, nombre, DNI o ID del paciente...'}
                value={busquedaPacienteSelect}
                onChange={(e) => setBusquedaPacienteSelect(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && pacientesFiltrados.length === 1) {
                    seleccionarPacientePorId(String(pacientesFiltrados[0].id_paciente), true);
                  }
                }}
                style={{
                  width: '100%',
                  padding: '13px 40px 13px 14px',
                  border: '2px solid #93c5fd',
                  borderRadius: '10px',
                  fontSize: '15px',
                  background: '#ffffff',
                  color: '#0f172a',
                  fontWeight: '500',
                  outline: 'none',
                  boxSizing: 'border-box',
                  boxShadow: '0 2px 6px rgba(59, 130, 246, 0.08)'
                }}
              />
              {busquedaPacienteSelect && (
                <button
                  type="button"
                  onClick={() => setBusquedaPacienteSelect('')}
                  title="Limpiar búsqueda"
                  style={{
                    position: 'absolute',
                    right: '12px',
                    top: '50%',
                    transform: 'translateY(-50%)',
                    background: 'none',
                    border: 'none',
                    color: '#64748b',
                    fontSize: '16px',
                    fontWeight: 'bold',
                    cursor: 'pointer',
                    padding: '4px'
                  }}
                >
                  ✖
                </button>
              )}
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '12px', color: '#64748b', marginBottom: '8px', padding: '0 2px' }}>
              <span>
                Mostrando <strong>{pacientesFiltrados.length}</strong> de {listaPacientes.length} pacientes
              </span>
              {pacientesFiltrados.length === 1 && (
                <span style={{ color: '#059669', fontWeight: '700' }}>
                  💡 Presioná Enter o hacé clic para abrir
                </span>
              )}
            </div>

            <div style={{
              maxHeight: '420px',
              overflowY: 'auto',
              border: '1px solid #e2e8f0',
              borderRadius: '10px',
              background: '#f8fafc',
              display: 'flex',
              flexDirection: 'column',
              gap: '6px',
              padding: '8px'
            }}>
              {cargandoPacientes ? (
                <div style={{ padding: '30px', textAlign: 'center', color: '#64748b' }}>
                  Cargando pacientes...
                </div>
              ) : pacientesFiltrados.length === 0 ? (
                <div style={{ padding: '30px', textAlign: 'center', color: '#64748b' }}>
                  No se encontró ningún paciente con &ldquo;<strong>{busquedaPacienteSelect}</strong>&rdquo;.
                </div>
              ) : (
                pacientesFiltrados.map((p) => (
                  <button
                    key={p.id_paciente}
                    type="button"
                    onClick={() => seleccionarPacientePorId(String(p.id_paciente), true)}
                    style={{
                      width: '100%',
                      padding: '11px 14px',
                      background: '#ffffff',
                      border: '1px solid #e2e8f0',
                      borderRadius: '8px',
                      cursor: 'pointer',
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      textAlign: 'left',
                      transition: 'all 0.12s',
                      gap: '10px'
                    }}
                    onMouseOver={(e) => {
                      e.currentTarget.style.background = '#eff6ff';
                      e.currentTarget.style.borderColor = '#60a5fa';
                    }}
                    onMouseOut={(e) => {
                      e.currentTarget.style.background = '#ffffff';
                      e.currentTarget.style.borderColor = '#e2e8f0';
                    }}
                  >
                    <div>
                      <div style={{ fontWeight: '700', color: '#0f172a', fontSize: '14.5px' }}>
                        👤 {p.nombre_apellido}
                      </div>
                      <div style={{ fontSize: '12px', color: '#64748b', marginTop: '2px' }}>
                        DNI: <strong>{p.dni || 'S/D'}</strong> • ID: <strong>{p.id_paciente}</strong>
                        {p.obra_social ? ` • O.S.: ${p.obra_social}` : ''}
                      </div>
                    </div>
                    <span style={{
                      background: '#eff6ff',
                      color: '#1d4ed8',
                      border: '1px solid #bfdbfe',
                      padding: '5px 11px',
                      borderRadius: '6px',
                      fontSize: '12px',
                      fontWeight: '700',
                      whiteSpace: 'nowrap'
                    }}>
                      Abrir Ficha →
                    </span>
                  </button>
                ))
              )}
            </div>
          </div>
        );
      })()}

      {pacienteSeleccionado && (
        <div>
          <div style={{ background: '#f1f5f9', padding: '15px 20px', borderRadius: '8px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '20px' }}>
            <div>
              <h3 style={{ margin: 0, color: '#0f172a', fontSize: '18px' }}>{pacienteSeleccionado.nombre_apellido}</h3>
              <p style={{ margin: '4px 0 0 0', fontSize: '13px', color: '#64748b' }}>
                DNI: {pacienteSeleccionado.dni || 'S/D'} | ID Paciente: {pacienteSeleccionado.id_paciente} | Obra Social: {pacienteSeleccionado.obra_social || 'S/D'}
              </p>
            </div>
            <button
              onClick={() => { setPacienteSeleccionado(null); setAcuerdos([]); setDeudasAgrupadas([]); setMovimientosDetallados([]); setVistaActiva('menu'); setModalTareasPopupAbierto(false); setTareasPendientesPopup([]); setBusquedaPacienteSelect(''); }}
              style={{ background: 'transparent', border: '1px solid #cbd5e1', padding: '6px 12px', borderRadius: '6px', color: '#475569', cursor: 'pointer', fontSize: '13px', fontWeight: '600' }}
            >
              Cambiar Paciente
            </button>
          </div>

          {vistaActiva === 'menu' && (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '15px', marginTop: '20px', marginBottom: '20px' }}>
              <div 
                onClick={() => setVistaActiva('acuerdos')}
                style={{ border: '2px solid #cbd5e1', borderRadius: '10px', padding: '20px', textAlign: 'center', cursor: 'pointer', background: '#fff', transition: 'all 0.2s', boxShadow: '0 2px 4px rgba(0,0,0,0.02)' }}
                onMouseOver={(e) => e.currentTarget.style.transform = 'scale(1.02)'}
                onMouseOut={(e) => e.currentTarget.style.transform = 'scale(1)'}
              >
                <div style={{ fontSize: '24px', marginBottom: '8px' }}>📋</div>
                <h4 style={{ margin: '0 0 6px 0', color: '#1e293b', fontSize: '15px' }}>Ver y Editar Acuerdos</h4>
                <p style={{ margin: 0, fontSize: '12px', color: '#64748b' }}>Consultar y modificar importes, vencimientos y estados.</p>
              </div>

              <div 
                onClick={() => setVistaActiva('cuenta_corriente')}
                style={{ border: '2px solid #cbd5e1', borderRadius: '10px', padding: '20px', textAlign: 'center', cursor: 'pointer', background: '#fff', transition: 'all 0.2s', boxShadow: '0 2px 4px rgba(0,0,0,0.02)' }}
                onMouseOver={(e) => e.currentTarget.style.transform = 'scale(1.02)'}
                onMouseOut={(e) => e.currentTarget.style.transform = 'scale(1)'}
              >
                <div style={{ fontSize: '24px', marginBottom: '8px' }}>💰</div>
                <h4 style={{ margin: '0 0 6px 0', color: '#1e293b', fontSize: '15px' }}>Deudas Pendientes</h4>
                <p style={{ margin: 0, fontSize: '12px', color: '#64748b' }}>Deudas agrupadas sin ceros con su suma total al pie.</p>
              </div>

              <div 
                onClick={() => setVistaActiva('resumen_detallado')}
                style={{ border: '2px solid #2563eb', borderRadius: '10px', padding: '20px', textAlign: 'center', cursor: 'pointer', background: '#eff6ff', transition: 'all 0.2s', boxShadow: '0 2px 4px rgba(0,0,0,0.02)' }}
                onMouseOver={(e) => e.currentTarget.style.transform = 'scale(1.02)'}
                onMouseOut={(e) => e.currentTarget.style.transform = 'scale(1)'}
              >
                <div style={{ fontSize: '24px', marginBottom: '8px' }}>📊</div>
                <h4 style={{ margin: '0 0 6px 0', color: '#1e293b', fontSize: '15px' }}>Resumen Detallado</h4>
                <p style={{ margin: 0, fontSize: '12px', color: '#475569' }}>Todos los movimientos de cuenta (debe, haber y saldos).</p>
              </div>

              <div 
                onClick={() => setVistaActiva('observaciones')}
                style={{ 
                  border: observaciones.some(o => o.pendiente === 'SI') ? '2px solid #f59e0b' : '2px solid #cbd5e1', 
                  borderRadius: '10px', 
                  padding: '20px', 
                  textAlign: 'center', 
                  cursor: 'pointer', 
                  background: observaciones.some(o => o.pendiente === 'SI') ? '#fffbeb' : '#fff', 
                  transition: 'all 0.2s', 
                  boxShadow: '0 2px 4px rgba(0,0,0,0.02)',
                  position: 'relative'
                }}
                onMouseOver={(e) => e.currentTarget.style.transform = 'scale(1.02)'}
                onMouseOut={(e) => e.currentTarget.style.transform = 'scale(1)'}
              >
                {observaciones.some(o => o.pendiente === 'SI') && (
                  <span style={{
                    position: 'absolute',
                    top: '8px',
                    right: '8px',
                    background: '#f59e0b',
                    color: '#ffffff',
                    fontSize: '11px',
                    fontWeight: '800',
                    padding: '2px 8px',
                    borderRadius: '10px'
                  }}>
                    {observaciones.filter(o => o.pendiente === 'SI').length} Pendiente{observaciones.filter(o => o.pendiente === 'SI').length !== 1 ? 's' : ''}
                  </span>
                )}
                <div style={{ fontSize: '24px', marginBottom: '8px' }}>📝</div>
                <h4 style={{ margin: '0 0 6px 0', color: '#1e293b', fontSize: '15px' }}>Observaciones y Tareas</h4>
                <p style={{ margin: 0, fontSize: '12px', color: '#64748b' }}>Seguimiento del tratamiento, observaciones y tareas pendientes.</p>
              </div>

              <div 
                onClick={() => setVistaActiva('nuevo_acuerdo')}
                style={{ border: '2px solid #86efac', borderRadius: '10px', padding: '20px', textAlign: 'center', cursor: 'pointer', background: '#f0fdf4', transition: 'all 0.2s', boxShadow: '0 2px 4px rgba(0,0,0,0.02)' }}
                onMouseOver={(e) => e.currentTarget.style.transform = 'scale(1.02)'}
                onMouseOut={(e) => e.currentTarget.style.transform = 'scale(1)'}
              >
                <div style={{ fontSize: '24px', marginBottom: '8px' }}>➕🤝</div>
                <h4 style={{ margin: '0 0 6px 0', color: '#16a34a', fontSize: '15px' }}>Nuevo Acuerdo</h4>
                <p style={{ margin: 0, fontSize: '12px', color: '#15803d' }}>Registrar directamente un nuevo acuerdo y plan de cobro.</p>
              </div>
              <div 
                onClick={() => setVistaActiva('agenda_fija')}
                style={{ border: '2px solid #cbd5e1', borderRadius: '10px', padding: '20px', textAlign: 'center', cursor: 'pointer', background: '#fff', transition: 'all 0.2s', boxShadow: '0 2px 4px rgba(0,0,0,0.02)' }}
                onMouseOver={(e) => e.currentTarget.style.transform = 'scale(1.02)'}
                onMouseOut={(e) => e.currentTarget.style.transform = 'scale(1)'}
              >
                <div style={{ fontSize: '24px', marginBottom: '8px' }}>📅</div>
                <h4 style={{ margin: '0 0 6px 0', color: '#6b21a8', fontSize: '15px' }}>Agenda Fija</h4>
                <p style={{ margin: 0, fontSize: '12px', color: '#64748b' }}>Días, horarios y prestadores semanales asignados.</p>
              </div>

              <div 
                onClick={() => setVistaActiva('documentos')}
                style={{ border: '2px solid #cbd5e1', borderRadius: '10px', padding: '20px', textAlign: 'center', cursor: 'pointer', background: '#fff', transition: 'all 0.2s', boxShadow: '0 2px 4px rgba(0,0,0,0.02)' }}
                onMouseOver={(e) => e.currentTarget.style.transform = 'scale(1.02)'}
                onMouseOut={(e) => e.currentTarget.style.transform = 'scale(1)'}
              >
                <div style={{ fontSize: '24px', marginBottom: '8px' }}>📁</div>
                <h4 style={{ margin: '0 0 6px 0', color: '#0ea5e9', fontSize: '15px' }}>Documentos del Paciente</h4>
                <p style={{ margin: 0, fontSize: '12px', color: '#64748b' }}>Historias clínicas, CUD, contratos y presupuestos guardados.</p>
              </div>

              <div 
                onClick={() => setVistaActiva('liquidaciones_prestadores')}
                style={{ border: '2px solid #cbd5e1', borderRadius: '10px', padding: '20px', textAlign: 'center', cursor: 'pointer', background: '#fff', transition: 'all 0.2s', boxShadow: '0 2px 4px rgba(0,0,0,0.02)' }}
                onMouseOver={(e) => e.currentTarget.style.transform = 'scale(1.02)'}
                onMouseOut={(e) => e.currentTarget.style.transform = 'scale(1)'}
              >
                <div style={{ fontSize: '24px', marginBottom: '8px' }}>💸</div>
                <h4 style={{ margin: '0 0 6px 0', color: '#b91c1c', fontSize: '15px' }}>Historial de Liquidaciones</h4>
                <p style={{ margin: 0, fontSize: '12px', color: '#64748b' }}>Detalle de lo liquidado a prestadores por este paciente.</p>
              </div>

              <div 
                onClick={() => {
                  setEditandoDatosPersonales(false);
                  setVistaActiva('datos_personales');
                }}
                style={{ border: '2px solid #cbd5e1', borderRadius: '10px', padding: '20px', textAlign: 'center', cursor: 'pointer', background: '#fff', transition: 'all 0.2s', boxShadow: '0 2px 4px rgba(0,0,0,0.02)' }}
                onMouseOver={(e) => e.currentTarget.style.transform = 'scale(1.02)'}
                onMouseOut={(e) => e.currentTarget.style.transform = 'scale(1)'}
              >
                <div style={{ fontSize: '24px', marginBottom: '8px' }}>👤</div>
                <h4 style={{ margin: '0 0 6px 0', color: '#0f766e', fontSize: '15px' }}>Datos Personales</h4>
                <p style={{ margin: 0, fontSize: '12px', color: '#64748b' }}>Todos los datos del paciente: edad, contacto, escuela, obra social y diagnóstico.</p>
              </div>

            </div>
          )}

          {vistaActiva === 'datos_personales' && pacienteSeleccionado && (() => {
            const edadCalculada = calcularEdadPaciente(pacienteSeleccionado.fecha_nacimiento) || pacienteSeleccionado.edad || 'S/D';
            const iniciarEdicionDatos = () => {
              setFormDatosPersonales({
                nombre_apellido: pacienteSeleccionado.nombre_apellido || '',
                dni: pacienteSeleccionado.dni || '',
                fecha_nacimiento: pacienteSeleccionado.fecha_nacimiento || '',
                tel_padres: pacienteSeleccionado.tel_padres || '',
                tel_alternativo: pacienteSeleccionado.tel_alternativo || '',
                domicilio: pacienteSeleccionado.domicilio || '',
                escuela: pacienteSeleccionado.escuela || '',
                obra_social: pacienteSeleccionado.obra_social || '',
                diagnostico: pacienteSeleccionado.diagnostico || '',
                estado: pacienteSeleccionado.estado || 'ACTIVO'
              });
              setEditandoDatosPersonales(true);
            };

            const guardarDatosPersonales = async () => {
              if (!formDatosPersonales.nombre_apellido.trim()) {
                alert('El nombre y apellido es obligatorio.');
                return;
              }
              setGuardandoDatosPersonales(true);
              try {
                const nuevaEdad = calcularEdadPaciente(formDatosPersonales.fecha_nacimiento);
                const payload = {
                  nombre_apellido: formDatosPersonales.nombre_apellido.trim(),
                  dni: formDatosPersonales.dni.trim(),
                  fecha_nacimiento: formDatosPersonales.fecha_nacimiento.trim(),
                  edad: nuevaEdad || pacienteSeleccionado.edad || '',
                  tel_padres: formDatosPersonales.tel_padres.trim(),
                  tel_alternativo: formDatosPersonales.tel_alternativo.trim(),
                  domicilio: formDatosPersonales.domicilio.trim(),
                  escuela: formDatosPersonales.escuela.trim(),
                  obra_social: formDatosPersonales.obra_social.trim(),
                  diagnostico: formDatosPersonales.diagnostico.trim(),
                  estado: formDatosPersonales.estado || 'ACTIVO'
                };
                const { error } = await supabase
                  .from('pacientes_motor')
                  .update(payload)
                  .eq('id_paciente', pacienteSeleccionado.id_paciente);
                if (error) throw error;

                const actualizado = { ...pacienteSeleccionado, ...payload };
                setPacienteSeleccionado(actualizado);
                setListaPacientes(prev => prev.map(p => String(p.id_paciente) === String(pacienteSeleccionado.id_paciente) ? actualizado : p));
                setEditandoDatosPersonales(false);
                setMensaje({ texto: 'Datos personales actualizados correctamente.', tipo: 'exito' });
                setTimeout(() => setMensaje({ texto: '', tipo: '' }), 3000);
              } catch (err) {
                console.error('Error al actualizar datos personales:', err);
                alert('Error al guardar: ' + err.message);
              } finally {
                setGuardandoDatosPersonales(false);
              }
            };

            const camposVista = [
              { label: 'Nombre y Apellido', value: pacienteSeleccionado.nombre_apellido || 'S/D' },
              { label: 'DNI', value: pacienteSeleccionado.dni || 'S/D' },
              { label: 'Edad', value: edadCalculada !== 'S/D' ? `${edadCalculada} años` : 'S/D' },
              { label: 'Fecha de Nacimiento', value: pacienteSeleccionado.fecha_nacimiento || 'S/D' },
              { label: 'Teléfono Padres / Principal', value: pacienteSeleccionado.tel_padres || 'S/D' },
              { label: 'Teléfono Alternativo', value: pacienteSeleccionado.tel_alternativo || 'S/D' },
              { label: 'Domicilio', value: pacienteSeleccionado.domicilio || 'S/D' },
              { label: 'Escuela', value: pacienteSeleccionado.escuela || 'S/D' },
              { label: 'Obra Social', value: pacienteSeleccionado.obra_social || 'S/D' },
              { label: 'Diagnóstico', value: pacienteSeleccionado.diagnostico || 'S/D' },
              { label: 'Estado', value: pacienteSeleccionado.estado || 'ACTIVO' },
              { label: 'ID Paciente', value: pacienteSeleccionado.id_paciente }
            ];

            return (
              <div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '15px', borderBottom: '2px solid #e2e8f0', paddingBottom: '8px', flexWrap: 'wrap', gap: '10px' }}>
                  <h4 style={{ color: '#0f766e', margin: 0 }}>👤 Datos Personales del Paciente</h4>
                  <div style={{ display: 'flex', gap: '10px' }}>
                    {!editandoDatosPersonales && (
                      <button
                        onClick={iniciarEdicionDatos}
                        style={{ background: '#0f766e', color: '#fff', border: 'none', padding: '6px 12px', borderRadius: '6px', cursor: 'pointer', fontSize: '13px', fontWeight: 'bold' }}
                      >
                        ✏️ Editar Datos
                      </button>
                    )}
                    <button
                      onClick={() => { setEditandoDatosPersonales(false); setVistaActiva('menu'); }}
                      style={{ background: '#e2e8f0', border: 'none', padding: '6px 12px', borderRadius: '6px', cursor: 'pointer', fontSize: '13px', fontWeight: '600', color: '#334155' }}
                    >
                      ← Volver al Menú de la Ficha
                    </button>
                  </div>
                </div>

                {!editandoDatosPersonales ? (
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: '12px' }}>
                    {camposVista.map((c, idx) => (
                      <div key={idx} style={{ background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '8px', padding: '12px 14px' }}>
                        <div style={{ fontSize: '11px', fontWeight: '700', color: '#64748b', textTransform: 'uppercase', marginBottom: '4px' }}>{c.label}</div>
                        <div style={{ fontSize: '14px', fontWeight: '600', color: '#1e293b', wordBreak: 'break-word' }}>{c.value}</div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div style={{ background: '#f8fafc', border: '1px solid #cbd5e1', borderRadius: '10px', padding: '18px' }}>
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: '12px' }}>
                      <div>
                        <label style={{ display: 'block', fontSize: '12px', fontWeight: '600', color: '#475569', marginBottom: '4px' }}>Nombre y Apellido</label>
                        <input value={formDatosPersonales.nombre_apellido} onChange={e => setFormDatosPersonales({ ...formDatosPersonales, nombre_apellido: e.target.value })} style={{ width: '100%', padding: '8px', borderRadius: '6px', border: '1px solid #cbd5e1', boxSizing: 'border-box' }} />
                      </div>
                      <div>
                        <label style={{ display: 'block', fontSize: '12px', fontWeight: '600', color: '#475569', marginBottom: '4px' }}>DNI</label>
                        <input value={formDatosPersonales.dni} onChange={e => setFormDatosPersonales({ ...formDatosPersonales, dni: e.target.value })} style={{ width: '100%', padding: '8px', borderRadius: '6px', border: '1px solid #cbd5e1', boxSizing: 'border-box' }} />
                      </div>
                      <div>
                        <label style={{ display: 'block', fontSize: '12px', fontWeight: '600', color: '#475569', marginBottom: '4px' }}>Fecha de Nacimiento (DD/MM/AAAA)</label>
                        <input value={formDatosPersonales.fecha_nacimiento} onChange={e => setFormDatosPersonales({ ...formDatosPersonales, fecha_nacimiento: e.target.value })} style={{ width: '100%', padding: '8px', borderRadius: '6px', border: '1px solid #cbd5e1', boxSizing: 'border-box' }} />
                      </div>
                      <div>
                        <label style={{ display: 'block', fontSize: '12px', fontWeight: '600', color: '#475569', marginBottom: '4px' }}>Teléfono Padres / Principal</label>
                        <input value={formDatosPersonales.tel_padres} onChange={e => setFormDatosPersonales({ ...formDatosPersonales, tel_padres: e.target.value })} style={{ width: '100%', padding: '8px', borderRadius: '6px', border: '1px solid #cbd5e1', boxSizing: 'border-box' }} />
                      </div>
                      <div>
                        <label style={{ display: 'block', fontSize: '12px', fontWeight: '600', color: '#475569', marginBottom: '4px' }}>Teléfono Alternativo</label>
                        <input value={formDatosPersonales.tel_alternativo} onChange={e => setFormDatosPersonales({ ...formDatosPersonales, tel_alternativo: e.target.value })} style={{ width: '100%', padding: '8px', borderRadius: '6px', border: '1px solid #cbd5e1', boxSizing: 'border-box' }} />
                      </div>
                      <div>
                        <label style={{ display: 'block', fontSize: '12px', fontWeight: '600', color: '#475569', marginBottom: '4px' }}>Domicilio</label>
                        <input value={formDatosPersonales.domicilio} onChange={e => setFormDatosPersonales({ ...formDatosPersonales, domicilio: e.target.value })} style={{ width: '100%', padding: '8px', borderRadius: '6px', border: '1px solid #cbd5e1', boxSizing: 'border-box' }} />
                      </div>
                      <div>
                        <label style={{ display: 'block', fontSize: '12px', fontWeight: '600', color: '#475569', marginBottom: '4px' }}>Escuela</label>
                        <input value={formDatosPersonales.escuela} onChange={e => setFormDatosPersonales({ ...formDatosPersonales, escuela: e.target.value })} style={{ width: '100%', padding: '8px', borderRadius: '6px', border: '1px solid #cbd5e1', boxSizing: 'border-box' }} />
                      </div>
                      <div>
                        <label style={{ display: 'block', fontSize: '12px', fontWeight: '600', color: '#475569', marginBottom: '4px' }}>Obra Social</label>
                        <input value={formDatosPersonales.obra_social} onChange={e => setFormDatosPersonales({ ...formDatosPersonales, obra_social: e.target.value })} style={{ width: '100%', padding: '8px', borderRadius: '6px', border: '1px solid #cbd5e1', boxSizing: 'border-box' }} />
                      </div>
                      <div>
                        <label style={{ display: 'block', fontSize: '12px', fontWeight: '600', color: '#475569', marginBottom: '4px' }}>Diagnóstico</label>
                        <input value={formDatosPersonales.diagnostico} onChange={e => setFormDatosPersonales({ ...formDatosPersonales, diagnostico: e.target.value })} style={{ width: '100%', padding: '8px', borderRadius: '6px', border: '1px solid #cbd5e1', boxSizing: 'border-box' }} />
                      </div>
                      <div>
                        <label style={{ display: 'block', fontSize: '12px', fontWeight: '600', color: '#475569', marginBottom: '4px' }}>Estado</label>
                        <select value={formDatosPersonales.estado} onChange={e => setFormDatosPersonales({ ...formDatosPersonales, estado: e.target.value })} style={{ width: '100%', padding: '8px', borderRadius: '6px', border: '1px solid #cbd5e1', boxSizing: 'border-box', background: '#fff' }}>
                          <option value="ACTIVO">ACTIVO</option>
                          <option value="INACTIVO">INACTIVO</option>
                          <option value="PROVISORIO">PROVISORIO</option>
                        </select>
                      </div>
                    </div>
                    <div style={{ display: 'flex', gap: '10px', marginTop: '16px' }}>
                      <button
                        onClick={guardarDatosPersonales}
                        disabled={guardandoDatosPersonales}
                        style={{ background: '#0f766e', color: '#fff', border: 'none', padding: '8px 16px', borderRadius: '6px', cursor: 'pointer', fontWeight: 'bold', fontSize: '13px' }}
                      >
                        {guardandoDatosPersonales ? 'Guardando...' : '💾 Guardar Cambios'}
                      </button>
                      <button
                        onClick={() => setEditandoDatosPersonales(false)}
                        disabled={guardandoDatosPersonales}
                        style={{ background: '#e2e8f0', color: '#334155', border: 'none', padding: '8px 16px', borderRadius: '6px', cursor: 'pointer', fontWeight: '600', fontSize: '13px' }}
                      >
                        Cancelar
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })()}

          {vistaActiva === 'acuerdos' && (
            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '15px', borderBottom: '2px solid #e2e8f0', paddingBottom: '8px' }}>
                <h4 style={{ color: '#1e293b', margin: 0 }}>📋 Acuerdos Activos</h4>
                <div style={{ display: 'flex', gap: '10px' }}>
                  <button
                    onClick={() => setVistaActiva('nuevo_acuerdo')}
                    style={{ background: '#10b981', color: '#fff', border: 'none', padding: '6px 12px', borderRadius: '6px', cursor: 'pointer', fontSize: '13px', fontWeight: 'bold' }}
                  >
                    ➕ Incluir Nuevo Acuerdo
                  </button>
                  <button
                    onClick={() => setVistaActiva('menu')}
                    style={{ background: '#e2e8f0', border: 'none', padding: '6px 12px', borderRadius: '6px', cursor: 'pointer', fontSize: '13px', fontWeight: '600', color: '#334155' }}
                  >
                    ← Volver al Menú de la Ficha
                  </button>
                </div>
              </div>

              {cargando ? (
                <p style={{ color: '#64748b' }}>Cargando acuerdos...</p>
              ) : acuerdos.length === 0 ? (
                <p style={{ color: '#64748b', fontStyle: 'italic', background: '#f8fafc', padding: '20px', borderRadius: '8px', textAlign: 'center' }}>
                  Este paciente no registra acuerdos con importes distintos de cero en `acuerdos_motor`.
                </p>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '15px' }}>
                  {acuerdos.map((acuerdo) => {
                    const estBadge = obtenerColorEstado(acuerdo.estado);
                    const esOS = Boolean(
                      acuerdo.nombre_prestacion?.toUpperCase().startsWith('OS-') ||
                      acuerdo.nombre_prestacion?.toUpperCase().startsWith('OS ') ||
                      acuerdo.observaciones?.toUpperCase().includes('OBRA SOCIAL') ||
                      acuerdo.observaciones?.includes('OBRA_SOCIAL') ||
                      acuerdo.observaciones?.includes('FACTURADO')
                    );
                    const estaFacturado = Boolean(acuerdo.observaciones?.includes('FACTURADO'));

                    return (
                      <div key={acuerdo.id_acuerdo} style={{ border: `1px solid ${esOS ? '#93c5fd' : '#cbd5e1'}`, borderRadius: '8px', padding: '20px', background: esOS ? '#f8faff' : '#fff' }}>
                        <div style={{ marginBottom: '12px', paddingBottom: '8px', borderBottom: '1px solid #f1f5f9', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                            <span style={{ fontSize: '15px', fontWeight: 'bold', color: '#2563eb' }}>
                              🩺 Prestación: {acuerdo.nombre_prestacion}
                            </span>
                            {esOS && (
                              <span style={{ fontSize: '11px', background: '#dbeafe', color: '#1e40af', padding: '2px 8px', borderRadius: '4px', fontWeight: 'bold' }}>
                                🏛️ OBRA SOCIAL (Sin deuda paciente)
                              </span>
                            )}
                          </div>
                          <div style={{ display: 'flex', gap: '10px', alignItems: 'center' }}>
                            <select
                              value={acuerdo.estado || 'ACTIVO'}
                              onChange={(e) => actualizarAcuerdoEnBD(acuerdo.id_acuerdo, 'estado', e.target.value)}
                              style={{ fontSize: '12px', fontWeight: 'bold', padding: '4px 8px', borderRadius: '6px', border: '1px solid #cbd5e1', background: estBadge.bg, color: estBadge.color, cursor: 'pointer' }}
                            >
                              <option value="ACTIVO">ACTIVO</option>
                              <option value="FINALIZADO">FINALIZADO</option>
                              <option value="RESCINDIDO">RESCINDIDO</option>
                            </select>
                            <span style={{ fontSize: '12px', color: '#64748b' }}>ID: {acuerdo.id_acuerdo}</span>
                            <button
                              type="button"
                              onClick={() => manejarEliminarAcuerdo(acuerdo)}
                              title="Eliminar acuerdo (solo si no tiene movimientos de cuenta asociados)"
                              style={{
                                background: '#fee2e2',
                                color: '#dc2626',
                                border: '1px solid #fca5a5',
                                padding: '4px 8px',
                                borderRadius: '6px',
                                fontSize: '12px',
                                fontWeight: 'bold',
                                cursor: 'pointer',
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '4px',
                                transition: 'all 0.2s'
                              }}
                              onMouseOver={(e) => {
                                e.currentTarget.style.background = '#dc2626';
                                e.currentTarget.style.color = '#fff';
                              }}
                              onMouseOut={(e) => {
                                e.currentTarget.style.background = '#fee2e2';
                                e.currentTarget.style.color = '#dc2626';
                              }}
                            >
                              🗑️ Eliminar
                            </button>
                          </div>
                        </div>

                        {esOS && (
                          <div style={{
                            background: '#f8fafc',
                            border: '1px solid #e2e8f0',
                            borderRadius: '6px',
                            padding: '8px 12px',
                            marginBottom: '14px',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            flexWrap: 'wrap',
                            gap: '8px',
                            fontSize: '12px',
                            color: '#475569'
                          }}>
                            <span>🏛️ Cobertura a cargo de Obra Social. No genera deuda personal en la ficha del paciente ($0).</span>
                            <span style={{ fontWeight: 'bold', color: estaFacturado ? '#16a34a' : '#d97706' }}>
                              {estaFacturado ? '✅ Facturado / Cobrado en Cuentas Corrientes' : '⏳ Pendiente de facturar en Cuentas Corrientes'}
                            </span>
                          </div>
                        )}

                        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '15px' }}>
                          <div>
                            <label style={{ display: 'block', fontSize: '12px', fontWeight: 'bold', color: '#475569', marginBottom: '5px' }}>
                              {esOS ? 'Importe Cobertura O.S. ($)' : 'Importe Actual ($)'}
                            </label>
                            {esOS ? (
                              <div style={{
                                padding: '8px 10px',
                                background: '#f8fafc',
                                border: '1px solid #cbd5e1',
                                borderRadius: '6px',
                                color: '#1e293b',
                                fontSize: '13px',
                                fontWeight: 'bold'
                              }}>
                                {parsearMoneda(acuerdo.importe_actual) > 0
                                  ? `$ ${parsearMoneda(acuerdo.importe_actual).toLocaleString('es-AR', { minimumFractionDigits: 2 })}`
                                  : '$ 0,00 (A liquidar por O.S.)'}
                              </div>
                            ) : (
                              <input
                                type="text"
                                defaultValue={acuerdo.importe_actual || ''}
                                onBlur={(e) => actualizarAcuerdoEnBD(acuerdo.id_acuerdo, 'importe_actual', e.target.value)}
                                style={{ width: '100%', padding: '8px', border: '1px solid #cbd5e1', borderRadius: '6px', fontWeight: 'bold' }}
                              />
                            )}
                            <span style={{ fontSize: '11px', color: '#64748b' }}>
                              {esOS
                                ? 'Gestión centralizada desde Cuentas Corrientes de O.S.'
                                : 'Clic fuera para guardar'}
                            </span>
                          </div>

                          <div>
                            <label style={{ display: 'block', fontSize: '12px', fontWeight: 'bold', color: '#475569', marginBottom: '5px' }}>
                              Día de Vencimiento
                            </label>
                            <input
                              type="number"
                              defaultValue={acuerdo.dia_vencimiento || ''}
                              onBlur={(e) => actualizarAcuerdoEnBD(acuerdo.id_acuerdo, 'dia_vencimiento', parseInt(e.target.value) || null)}
                              style={{ width: '100%', padding: '8px', border: '1px solid #cbd5e1', borderRadius: '6px' }}
                            />
                            <span style={{ fontSize: '11px', color: '#64748b' }}>Clic fuera para guardar</span>
                          </div>

                          <div>
                            <label style={{ display: 'block', fontSize: '12px', fontWeight: 'bold', color: '#475569', marginBottom: '5px' }}>
                              ¿Admite Recargo?
                            </label>
                            <select
                              value={acuerdo.admite_recargo || 'SI'}
                              onChange={(e) => actualizarAcuerdoEnBD(acuerdo.id_acuerdo, 'admite_recargo', e.target.value)}
                              style={{ width: '100%', padding: '8px', border: '1px solid #cbd5e1', borderRadius: '6px', fontSize: '13px', fontWeight: 'bold', background: '#fff', cursor: 'pointer' }}
                            >
                              <option value="SI">SI</option>
                              <option value="NO">NO</option>
                            </select>
                            <span style={{ fontSize: '11px', color: '#64748b' }}>Cambio inmediato</span>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {vistaActiva === 'nuevo_acuerdo' && (
            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '15px', borderBottom: '2px solid #e2e8f0', paddingBottom: '8px' }}>
                <h4 style={{ color: '#1e293b', margin: 0 }}>➕ Registrar Nuevo Acuerdo para el Paciente</h4>
                <button
                  onClick={() => setVistaActiva('acuerdos')}
                  style={{ background: '#e2e8f0', border: 'none', padding: '6px 12px', borderRadius: '6px', cursor: 'pointer', fontSize: '13px', fontWeight: '600', color: '#334155' }}
                >
                  ← Cancelar y Volver
                </button>
              </div>
              <FormularioAcuerdo 
                onVolver={() => setVistaActiva('acuerdos')}
                pacientePreseleccionado={pacienteSeleccionado}
                onGuardadoExitoso={handleNuevoAcuerdoGuardado}
              />
            </div>
          )}

          {vistaActiva === 'cuenta_corriente' && (
            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '15px', borderBottom: '2px solid #e2e8f0', paddingBottom: '8px' }}>
                <h4 style={{ color: '#1e293b', margin: 0 }}>💰 Cuenta Corriente (Deudas Pendientes)</h4>
                <div style={{ display: 'flex', gap: '10px' }}>
                  {deudasAgrupadas.length > 0 && (
                    <button
                      onClick={() => setModalPagoAbierto(true)}
                      style={{ background: '#10b981', color: '#fff', border: 'none', padding: '6px 16px', borderRadius: '6px', cursor: 'pointer', fontSize: '13px', fontWeight: '600', transition: 'background 0.2s' }}
                      onMouseOver={(e) => e.target.style.background = '#059669'}
                      onMouseOut={(e) => e.target.style.background = '#10b981'}
                    >
                      💵 Registrar Pago
                    </button>
                  )}
                  {deudasAgrupadas.some(d => d.saldoReal < -0.01) && deudasAgrupadas.some(d => d.saldoReal > 0.01) && (
                    <button
                      onClick={aplicarCruzeSaldosAFavor}
                      style={{ background: '#8b5cf6', color: '#fff', border: 'none', padding: '6px 16px', borderRadius: '6px', cursor: 'pointer', fontSize: '13px', fontWeight: '600', transition: 'background 0.2s' }}
                      onMouseOver={(e) => e.target.style.background = '#7c3aed'}
                      onMouseOut={(e) => e.target.style.background = '#8b5cf6'}
                    >
                      ⚡ Imputar Saldos a Favor
                    </button>
                  )}
                  {movimientosDetallados.length > 0 && (
                    <>
                      <button
                        onClick={() => { setTipoAjusteSeleccionado('nota_credito'); setModalAjusteAbierto(true); }}
                        style={{ background: '#0ea5e9', color: '#fff', border: 'none', padding: '6px 16px', borderRadius: '6px', cursor: 'pointer', fontSize: '13px', fontWeight: '600', transition: 'background 0.2s' }}
                        onMouseOver={(e) => e.target.style.background = '#0284c7'}
                        onMouseOut={(e) => e.target.style.background = '#0ea5e9'}
                      >
                        ➕ Nota de Crédito
                      </button>
                      <button
                        onClick={() => { setTipoAjusteSeleccionado('nota_debito'); setModalAjusteAbierto(true); }}
                        style={{ background: '#f59e0b', color: '#fff', border: 'none', padding: '6px 16px', borderRadius: '6px', cursor: 'pointer', fontSize: '13px', fontWeight: '600', transition: 'background 0.2s' }}
                        onMouseOver={(e) => e.target.style.background = '#d97706'}
                        onMouseOut={(e) => e.target.style.background = '#f59e0b'}
                      >
                        ➖ Nota de Débito
                      </button>
                    </>
                  )}
                  <button
                    onClick={() => setVistaActiva('menu')}
                    style={{ background: '#e2e8f0', border: 'none', padding: '6px 12px', borderRadius: '6px', cursor: 'pointer', fontSize: '13px', fontWeight: '600', color: '#334155' }}
                  >
                    ← Volver al Menú de la Ficha
                  </button>
                </div>
              </div>

              {cargando ? (
                <p style={{ color: '#64748b' }}>Cargando cuenta corriente...</p>
              ) : deudasAgrupadas.length === 0 ? (
                <p style={{ color: '#64748b', fontStyle: 'italic', background: '#f8fafc', padding: '20px', borderRadius: '8px', textAlign: 'center' }}>
                  Este paciente no registra deudas pendientes (sin saldo a cobrar) en este momento.
                </p>
              ) : (
                <div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '15px', flexWrap: 'wrap', gap: '10px' }}>
                    <span style={{ fontSize: '13px', color: '#0f766e', fontWeight: 'bold' }}>
                      💡 Hacé clic sobre el número de ID Deuda (ej: #959) para ver su historial completo.
                    </span>
                    <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                      <label style={{ fontSize: '12px', fontWeight: 'bold', color: '#475569' }}>Buscar ID Deuda:</label>
                      <input 
                        type="text" 
                        placeholder="Ej: 33..."
                        id="criterioBusquedaDeudaFicha"
                        onKeyDown={async (e) => {
                          if (e.key === 'Enter') {
                            const val = e.target.value.trim();
                            if (val) {
                              await consultarHistorialDeuda(parseInt(val, 10));
                              e.target.value = '';
                            }
                          }
                        }}
                        style={{ padding: '6px 12px', borderRadius: '8px', border: '1px solid #cbd5e1', width: '90px', fontSize: '13px', outline: 'none' }}
                      />
                      <button 
                        onClick={async () => {
                          const el = document.getElementById('criterioBusquedaDeudaFicha');
                          const val = el ? el.value.trim() : '';
                          if (val) {
                            await consultarHistorialDeuda(parseInt(val, 10));
                            el.value = '';
                          }
                        }}
                        style={{ background: '#0f766e', color: '#fff', border: 'none', padding: '6px 12px', borderRadius: '8px', cursor: 'pointer', fontSize: '12px', fontWeight: 'bold' }}
                      >
                        Consultar
                      </button>
                    </div>
                  </div>
                  <div style={{ overflowX: 'auto' }}>
                    <table style={{ width: '100%', borderCollapse: 'collapse', background: '#fff', fontSize: '13px', textAlign: 'left' }}>
                      <thead>
                        <tr style={{ background: '#f1f5f9', color: '#334155', borderBottom: '2px solid #cbd5e1' }}>
                          <th style={{ padding: '10px' }}>ID Deuda</th>
                          <th style={{ padding: '10px' }}>Prestación / Acuerdo</th>
                          <th style={{ padding: '10px' }}>Subtipo</th>
                          <th style={{ padding: '10px' }}>Concepto</th>
                          <th style={{ padding: '10px' }}>Vencimiento</th>
                          <th style={{ padding: '10px', textAlign: 'right' }}>Saldo Pendiente ($)</th>
                        </tr>
                      </thead>
                      <tbody>
                        {deudasAgrupadas.map((deuda) => (
                          <tr key={deuda.id_deuda} style={{ borderBottom: '1px solid #e2e8f0' }}>
                            <td 
                              onClick={() => consultarHistorialDeuda(deuda.id_deuda)}
                              style={{ 
                                padding: '10px', 
                                fontWeight: 'bold', 
                                color: '#0f766e', 
                                cursor: 'pointer',
                                textDecoration: 'underline'
                              }}
                              title="Ver historial completo de esta deuda"
                            >
                              #{deuda.id_deuda}
                            </td>
                            <td style={{ padding: '10px', fontWeight: '500', color: '#2563eb' }}>
                              {deuda.nombre_prestacion}
                            </td>
                            <td style={{ padding: '10px' }}>
                              <span style={{ padding: '2px 8px', borderRadius: '4px', background: deuda.subtipo === 'cuota_mensual' ? '#e0f2fe' : '#f3e8ff', color: deuda.subtipo === 'cuota_mensual' ? '#0369a1' : '#6b21a8', fontWeight: 'bold', fontSize: '11px' }}>
                                {deuda.subtipo}
                              </span>
                            </td>
                            <td style={{ padding: '10px', fontWeight: 'bold', color: '#334155' }}>
                              {deuda.concepto}
                            </td>
                            <td style={{ padding: '10px', color: '#475569', whiteSpace: 'nowrap' }}>
                              {formatearFechaDDMMAAAA(deuda.fecha_vencimiento)}
                            </td>
                            <td style={{ padding: '10px', textAlign: 'right', fontWeight: 'bold', color: deuda.saldoReal > 0 ? '#dc2626' : '#16a34a', fontSize: '14px' }}>
                              ${deuda.saldoReal.toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                      <tfoot>
                        <tr style={{ background: '#f8fafc', borderTop: '2px solid #cbd5e1' }}>
                          <td colSpan="5" style={{ padding: '12px 10px', fontWeight: 'bold', color: '#1e293b', textAlign: 'right', fontSize: '14px' }}>
                            Suma Total de Deuda Pendiente:
                          </td>
                          <td style={{ padding: '12px 10px', textAlign: 'right', fontWeight: 'bold', color: '#dc2626', fontSize: '16px' }}>
                            ${sumaTotalDeuda.toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                          </td>
                        </tr>
                      </tfoot>
                    </table>
                  </div>
                </div>
              )}
            </div>
          )}

          {vistaActiva === 'resumen_detallado' && (
            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '15px', borderBottom: '2px solid #e2e8f0', paddingBottom: '8px' }}>
                <h4 style={{ color: '#1e293b', margin: 0 }}>📊 Resumen de Cuenta Detallado (Todos los Movimientos)</h4>
                <div style={{ display: 'flex', gap: '10px' }}>
                  <button
                    onClick={descargarExcelResumenDetallado}
                    style={{ background: '#10b981', color: '#fff', border: 'none', padding: '6px 14px', borderRadius: '6px', cursor: 'pointer', fontSize: '13px', fontWeight: '600', display: 'flex', alignItems: 'center', gap: '5px', transition: 'background 0.2s' }}
                    onMouseOver={(e) => e.target.style.background = '#059669'}
                    onMouseOut={(e) => e.target.style.background = '#10b981'}
                  >
                    📥 Descargar Excel
                  </button>
                  <button
                    onClick={() => setVistaActiva('menu')}
                    style={{ background: '#e2e8f0', border: 'none', padding: '6px 12px', borderRadius: '6px', cursor: 'pointer', fontSize: '13px', fontWeight: '600', color: '#334155' }}
                  >
                    ← Volver al Menú de la Ficha
                  </button>
                </div>
              </div>

              {cargando ? (
                <p style={{ color: '#64748b' }}>Cargando resumen detallado...</p>
              ) : movimientosDetallados.length === 0 ? (
                <p style={{ color: '#64748b', fontStyle: 'italic', background: '#f8fafc', padding: '20px', borderRadius: '8px', textAlign: 'center' }}>
                  Este paciente no registra movimientos en su cuenta corriente.
                </p>
              ) : (
                <div>
                  <div style={{ overflowX: 'auto' }}>
                    <table style={{ width: '100%', borderCollapse: 'collapse', background: '#fff', fontSize: '13px', textAlign: 'left' }}>
                      <thead>
                        <tr style={{ background: '#f1f5f9', color: '#334155', borderBottom: '2px solid #cbd5e1' }}>
                          <th style={{ padding: '10px' }}>Fecha</th>
                          <th style={{ padding: '10px' }}>Prestación / Acuerdo</th>
                          <th style={{ padding: '10px' }}>Subtipo</th>
                          <th style={{ padding: '10px' }}>Concepto</th>
                          <th style={{ padding: '10px', textAlign: 'right' }}>Debe ($)</th>
                          <th style={{ padding: '10px', textAlign: 'right' }}>Haber ($)</th>
                          <th style={{ padding: '10px', textAlign: 'right' }}>Saldo ($)</th>
                          <th style={{ padding: '10px', textAlign: 'center' }}>Acciones</th>
                        </tr>
                      </thead>
                      <tbody>
                        {(() => {
                          let runningBalance = 0;
                          return movimientosDetallados.map((mov, index) => {
                            const valDebe = parsearMoneda(mov.debe);
                            const valHaber = parsearMoneda(mov.haber);
                            runningBalance = runningBalance + valDebe - valHaber;
                            return (
                              <tr key={mov.id_movimiento || index} style={{ borderBottom: '1px solid #e2e8f0' }}>
                                <td style={{ padding: '10px', color: '#475569', whiteSpace: 'nowrap' }}>
                                  {formatearFechaDDMMAAAA(mov.fecha_movimiento || mov.fecha_vencimiento)}
                                </td>
                                <td style={{ padding: '10px', fontWeight: '500', color: '#2563eb' }}>
                                  {mov.nombre_prestacion}
                                </td>
                                <td style={{ padding: '10px' }}>
                                  <span style={{ padding: '2px 8px', borderRadius: '4px', background: '#f1f5f9', color: '#334155', fontWeight: 'bold', fontSize: '11px' }}>
                                    {mov.subtipo || 'S/D'}
                                  </span>
                                </td>
                                <td style={{ padding: '10px', fontWeight: 'bold', color: '#334155' }}>
                                  {(() => {
                                    const conc = mov.concepto || 'S/D';
                                    const sub = (mov.subtipo || '').toUpperCase();
                                    if (sub === 'RECARGO_MORA' || conc.toUpperCase().includes('RECARGO') || sub.startsWith('RECARGO')) {
                                      return `${conc} - ID Deuda: #${mov.id_deuda}`;
                                    }
                                    return conc;
                                  })()}
                                </td>
                                <td style={{ padding: '10px', textAlign: 'right', fontWeight: '600', color: valDebe > 0 ? '#dc2626' : '#64748b' }}>
                                  {valDebe > 0 ? `$${valDebe.toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : '-'}
                                </td>
                                <td style={{ padding: '10px', textAlign: 'right', fontWeight: '600', color: valHaber > 0 ? '#16a34a' : '#64748b' }}>
                                  {valHaber > 0 ? `$${valHaber.toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : '-'}
                                </td>
                                <td style={{ padding: '10px', textAlign: 'right', fontWeight: '600', color: runningBalance > 0 ? '#dc2626' : runningBalance < 0 ? '#16a34a' : '#64748b' }}>
                                  {`$${runningBalance.toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`}
                                </td>
                                <td style={{ padding: '10px', textAlign: 'center', whiteSpace: 'nowrap' }}>
                                  <div style={{ display: 'flex', gap: '6px', justifyContent: 'center', alignItems: 'center', whiteSpace: 'nowrap' }}>
                                    {mov.id_pago && mov.subtipo !== 'reverso_pago' && (
                                      <button
                                        onClick={() => verDistribucionPago(mov.id_pago, valHaber, mov.fecha_movimiento || mov.fecha_vencimiento)}
                                        style={{ background: '#0284c7', color: '#fff', border: 'none', padding: '6px 12px', borderRadius: '6px', cursor: 'pointer', fontSize: '11px', fontWeight: 'bold', transition: 'background 0.2s' }}
                                        onMouseOver={(e) => e.target.style.background = '#0369a1'}
                                        onMouseOut={(e) => e.target.style.background = '#0284c7'}
                                      >
                                        🩺 Distribución
                                      </button>
                                    )}
                                    {mov.id_pago && mov.subtipo !== 'reverso_pago' && !idsPagosRevertidos.has(mov.id_pago) && (
                                      <button
                                        onClick={() => manejarReversionPago(mov.id_pago)}
                                        style={{ background: '#dc2626', color: '#fff', border: 'none', padding: '6px 12px', borderRadius: '6px', cursor: 'pointer', fontSize: '11px', fontWeight: 'bold', transition: 'background 0.2s' }}
                                        onMouseOver={(e) => e.target.style.background = '#991b1b'}
                                        onMouseOut={(e) => e.target.style.background = '#dc2626'}
                                      >
                                        Revertir
                                      </button>
                                    )}
                                    {String(mov.tipo_movimiento || '').toLowerCase() === 'ajuste' && 
                                      (String(mov.subtipo || '').toLowerCase() === 'nota_credito' || String(mov.subtipo || '').toLowerCase() === 'nota_debito') && (
                                       <button
                                         onClick={() => manejarEliminacionAjuste(mov)}
                                         style={{ background: '#dc2626', color: '#fff', border: 'none', padding: '6px 12px', borderRadius: '6px', cursor: 'pointer', fontSize: '11px', fontWeight: 'bold', transition: 'background 0.2s' }}
                                         onMouseOver={(e) => e.target.style.background = '#991b1b'}
                                         onMouseOut={(e) => e.target.style.background = '#dc2626'}
                                       >
                                         Eliminar
                                       </button>
                                     )}
                                  </div>
                                </td>
                              </tr>
                            );
                          });
                        })()}
                      </tbody>
                      <tfoot>
                        <tr style={{ background: '#f8fafc', borderTop: '2px solid #cbd5e1' }}>
                          <td colSpan="4" style={{ padding: '12px 10px', fontWeight: 'bold', color: '#1e293b', textAlign: 'right', fontSize: '14px' }}>
                            Totales Generales / Saldo Final:
                          </td>
                          <td style={{ padding: '12px 10px', textAlign: 'right', fontWeight: 'bold', color: '#dc2626', fontSize: '14px' }}>
                            ${totalDebeGeneral.toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                          </td>
                          <td style={{ padding: '12px 10px', textAlign: 'right', fontWeight: 'bold', color: '#16a34a', fontSize: '14px' }}>
                            ${totalHaberGeneral.toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                          </td>
                          <td style={{ padding: '12px 10px', textAlign: 'right', fontWeight: 'bold', color: saldoFinalGeneral > 0 ? '#dc2626' : saldoFinalGeneral < 0 ? '#16a34a' : '#64748b', fontSize: '14px' }}>
                            ${saldoFinalGeneral.toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                          </td>
                          <td style={{ padding: '10px' }} />
                        </tr>
                        <tr style={{ background: '#f1f5f9' }}>
                          <td colSpan="4" style={{ padding: '10px', fontWeight: 'bold', color: '#0f172a', textAlign: 'right', fontSize: '14px' }}>
                            Saldo Neto (Debe - Haber):
                          </td>
                          <td colSpan="4" style={{ padding: '10px', textAlign: 'center', fontWeight: 'bold', color: saldoFinalGeneral > 0 ? '#dc2626' : '#16a34a', fontSize: '15px' }}>
                            ${saldoFinalGeneral.toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                          </td>
                        </tr>
                      </tfoot>
                    </table>
                  </div>
                </div>
              )}
            </div>
          )}

          {vistaActiva === 'observaciones' && (
            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '15px', borderBottom: '2px solid #e2e8f0', paddingBottom: '8px' }}>
                <h4 style={{ color: '#1e293b', margin: 0 }}>📝 Observaciones y Tareas del Paciente</h4>
                <div style={{ display: 'flex', gap: '10px' }}>
                  <button
                    onClick={() => {
                      setNuevaObservacionFecha(localStorage.getItem('crin_fecha_trabajo_simulada') || new Date().toISOString().split('T')[0]);
                      setNuevaObservacionTarea('');
                      setNuevaObservacionPendiente('SI');
                      setModalObservacionAbierto(true);
                    }}
                    style={{ background: '#10b981', color: '#fff', border: 'none', padding: '6px 12px', borderRadius: '6px', cursor: 'pointer', fontSize: '13px', fontWeight: '600' }}
                  >
                    ➕ Nueva Observación / Tarea
                  </button>
                  <button
                    onClick={() => setVistaActiva('menu')}
                    style={{ background: '#e2e8f0', border: 'none', padding: '6px 12px', borderRadius: '6px', cursor: 'pointer', fontSize: '13px', fontWeight: '600', color: '#334155' }}
                  >
                    ← Volver al Menú de la Ficha
                  </button>
                </div>
              </div>

              {cargandoObservaciones ? (
                <p style={{ color: '#64748b' }}>Cargando observaciones...</p>
              ) : observaciones.length === 0 ? (
                <p style={{ color: '#64748b', fontStyle: 'italic', background: '#f8fafc', padding: '20px', borderRadius: '8px', textAlign: 'center' }}>
                  No se registran observaciones ni tareas para este paciente. Presiona "Nueva Observación" para agregar una.
                </p>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '15px' }}>
                  {/* Tareas Pendientes */}
                  {observaciones.some(o => o.pendiente === 'SI') && (
                    <div style={{ background: '#fffbeb', border: '1px solid #fef3c7', borderRadius: '12px', padding: '15px' }}>
                      <h5 style={{ margin: '0 0 10px 0', color: '#b45309', fontSize: '14px', fontWeight: 'bold' }}>⚠️ Tareas Pendientes de Tratamiento</h5>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                        {observaciones.filter(o => o.pendiente === 'SI').map(o => (
                          <div key={o.id} style={{ background: '#ffffff', border: '1px solid #fde68a', borderRadius: '8px', padding: '12px', display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '15px' }}>
                            {editandoObsId === o.id ? (
                              <div style={{ flex: 1 }}>
                                <textarea
                                  value={editandoObsTexto}
                                  onChange={(e) => setEditandoObsTexto(e.target.value)}
                                  rows="3"
                                  style={{ width: '100%', padding: '10px', border: '1px solid #cbd5e1', borderRadius: '8px', fontSize: '14px', fontFamily: 'inherit', resize: 'vertical', outline: 'none', marginBottom: '8px' }}
                                />
                                <div style={{ display: 'flex', gap: '8px' }}>
                                  <button
                                    onClick={() => guardarEdicionObs(o.id)}
                                    style={{ background: '#10b981', color: '#fff', border: 'none', padding: '6px 12px', borderRadius: '6px', cursor: 'pointer', fontSize: '12px', fontWeight: 'bold' }}
                                  >
                                    💾 Guardar
                                  </button>
                                  <button
                                    onClick={() => setEditandoObsId(null)}
                                    style={{ background: '#e2e8f0', color: '#475569', border: 'none', padding: '6px 12px', borderRadius: '6px', cursor: 'pointer', fontSize: '12px', fontWeight: 'bold' }}
                                  >
                                    Cancelar
                                  </button>
                                </div>
                              </div>
                            ) : (
                              <>
                                <div style={{ flex: 1 }}>
                                  <div style={{ display: 'flex', gap: '8px', alignItems: 'center', marginBottom: '4px' }}>
                                    <span style={{ fontSize: '11px', fontWeight: 'bold', background: '#fef3c7', color: '#b45309', padding: '2px 6px', borderRadius: '4px' }}>PENDIENTE</span>
                                    <span style={{ fontSize: '12px', color: '#64748b', fontWeight: '500' }}>
                                      {o.fecha ? new Date(o.fecha + 'T00:00:00').toLocaleDateString('es-AR') : 'S/D'}
                                    </span>
                                  </div>
                                  <p style={{ margin: 0, fontSize: '14px', color: '#1e293b', whiteSpace: 'pre-line' }}>{o.tarea}</p>
                                </div>
                                <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexShrink: 0 }}>
                                  <button
                                    onClick={() => {
                                      setEditandoObsId(o.id);
                                      setEditandoObsTexto(o.tarea);
                                    }}
                                    style={{ background: 'transparent', border: '1px solid #cbd5e1', color: '#475569', padding: '5px 10px', borderRadius: '6px', cursor: 'pointer', fontSize: '11px', fontWeight: '600' }}
                                  >
                                    ✏️ Editar
                                  </button>
                                  <button
                                    onClick={() => cambiarEstadoPendiente(o.id, 'NO')}
                                    style={{ background: '#10b981', color: '#fff', border: 'none', padding: '6px 12px', borderRadius: '6px', cursor: 'pointer', fontSize: '12px', fontWeight: 'bold' }}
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
                  )}

                  {/* Historial Completo / Notas */}
                  <div style={{ background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '12px', padding: '15px' }}>
                    <h5 style={{ margin: '0 0 10px 0', color: '#334155', fontSize: '14px', fontWeight: 'bold' }}>📋 Historial Completo de Observaciones</h5>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                      {observaciones.map(o => (
                        <div key={o.id} style={{ background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: '8px', padding: '12px', display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '15px' }}>
                          {editandoObsId === o.id ? (
                            <div style={{ flex: 1 }}>
                              <div style={{ display: 'flex', gap: '8px', alignItems: 'center', marginBottom: '6px' }}>
                                <span style={{ fontSize: '12px', color: '#64748b', fontWeight: '500' }}>
                                  {o.fecha ? new Date(o.fecha + 'T00:00:00').toLocaleDateString('es-AR') : 'S/D'}
                                </span>
                              </div>
                              <textarea
                                value={editandoObsTexto}
                                onChange={(e) => setEditandoObsTexto(e.target.value)}
                                rows="3"
                                style={{ width: '100%', padding: '10px', border: '1px solid #cbd5e1', borderRadius: '8px', fontSize: '14px', fontFamily: 'inherit', resize: 'vertical', outline: 'none', marginBottom: '8px' }}
                              />
                              <div style={{ display: 'flex', gap: '8px' }}>
                                <button
                                  onClick={() => guardarEdicionObs(o.id)}
                                  style={{ background: '#10b981', color: '#fff', border: 'none', padding: '6px 12px', borderRadius: '6px', cursor: 'pointer', fontSize: '12px', fontWeight: 'bold' }}
                                >
                                  💾 Guardar
                                </button>
                                <button
                                  onClick={() => setEditandoObsId(null)}
                                  style={{ background: '#e2e8f0', color: '#475569', border: 'none', padding: '6px 12px', borderRadius: '6px', cursor: 'pointer', fontSize: '12px', fontWeight: 'bold' }}
                                >
                                  Cancelar
                                </button>
                              </div>
                            </div>
                          ) : (
                            <>
                              <div style={{ flex: 1 }}>
                                <div style={{ display: 'flex', gap: '8px', alignItems: 'center', marginBottom: '4px' }}>
                                  <span style={{ 
                                    fontSize: '11px', 
                                    fontWeight: 'bold', 
                                    background: o.pendiente === 'SI' ? '#fef3c7' : '#e2e8f0', 
                                    color: o.pendiente === 'SI' ? '#b45309' : '#475569', 
                                    padding: '2px 6px', 
                                    borderRadius: '4px' 
                                  }}>
                                    {o.pendiente === 'SI' ? 'PENDIENTE' : 'COMPLETADA'}
                                  </span>
                                  <span style={{ fontSize: '12px', color: '#64748b', fontWeight: '500' }}>
                                    {o.fecha ? new Date(o.fecha + 'T00:00:00').toLocaleDateString('es-AR') : 'S/D'}
                                  </span>
                                </div>
                                <p style={{ margin: 0, fontSize: '14px', color: o.pendiente === 'SI' ? '#1e293b' : '#64748b', textDecoration: o.pendiente === 'NO' ? 'line-through' : 'none', whiteSpace: 'pre-line' }}>
                                  {o.tarea}
                                </p>
                              </div>
                              <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexShrink: 0 }}>
                                <button
                                  onClick={() => {
                                    setEditandoObsId(o.id);
                                    setEditandoObsTexto(o.tarea);
                                  }}
                                  style={{ background: 'transparent', border: '1px solid #cbd5e1', color: '#475569', padding: '5px 10px', borderRadius: '6px', cursor: 'pointer', fontSize: '11px', fontWeight: '600' }}
                                >
                                  ✏️ Editar
                                </button>
                                <button
                                  onClick={() => cambiarEstadoPendiente(o.id, o.pendiente === 'SI' ? 'NO' : 'SI')}
                                  style={{ 
                                    background: 'transparent', 
                                    border: '1px solid #cbd5e1', 
                                    color: '#475569', 
                                    padding: '5px 10px', 
                                    borderRadius: '6px', 
                                    cursor: 'pointer', 
                                    fontSize: '11px', 
                                    fontWeight: '600'
                                  }}
                                >
                                  {o.pendiente === 'SI' ? 'Marcar Completada' : 'Reabrir / Marcar Pendiente'}
                                </button>
                              </div>
                            </>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}

          {vistaActiva === 'agenda_fija' && (
            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '15px', borderBottom: '2px solid #e2e8f0', paddingBottom: '8px' }}>
                <h4 style={{ color: '#1e293b', margin: 0 }}>📅 Agenda Fija Semanal</h4>
                <button
                  onClick={() => setVistaActiva('menu')}
                  style={{ background: '#e2e8f0', border: 'none', padding: '6px 12px', borderRadius: '6px', cursor: 'pointer', fontSize: '13px', fontWeight: '600', color: '#334155' }}
                >
                  ← Volver al Menú de la Ficha
                </button>
              </div>

              {cargandoAgenda ? (
                <p style={{ color: '#64748b' }}>Cargando agenda fija...</p>
              ) : sesionesFijas.length === 0 ? (
                <p style={{ color: '#64748b', fontStyle: 'italic', background: '#f8fafc', padding: '20px', borderRadius: '8px', textAlign: 'center' }}>
                  No se registran turnos fijos cargados para este paciente en la agenda.
                </p>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
                  
                  {/* Vista Visual Semanal */}
                  <div style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: '12px', padding: '20px', boxShadow: '0 4px 6px -1px rgba(0,0,0,0.05)' }}>
                    <h5 style={{ margin: '0 0 15px 0', color: '#0f172a', fontSize: '14px', fontWeight: 'bold' }}>📅 Distribución Semanal</h5>
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5, 1fr)', gap: '10px', minWidth: '500px', overflowX: 'auto' }}>
                      {['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes'].map(dia => {
                        const turnosDia = sesionesFijas
                          .filter(s => s.dia_semana === dia)
                          .sort((a, b) => a.hora.localeCompare(b.hora));
                        return (
                          <div key={dia} style={{ background: '#f8fafc', borderRadius: '8px', padding: '10px', minHeight: '150px', border: '1px solid #f1f5f9' }}>
                            <div style={{ borderBottom: '2px solid #a855f7', paddingBottom: '6px', marginBottom: '10px', fontWeight: 'bold', fontSize: '13px', color: '#6b21a8', textAlign: 'center' }}>
                              {dia}
                            </div>
                            <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                              {turnosDia.length === 0 ? (
                                <span style={{ fontSize: '11px', color: '#94a3b8', fontStyle: 'italic', textAlign: 'center', marginTop: '10px', display: 'block' }}>Sin turnos</span>
                              ) : (
                                turnosDia.map(t => {
                                  const prof = usuariosList.find(u => String(u.id) === String(t.profesional_id));
                                  return (
                                    <div key={t.id} style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: '6px', padding: '6px', fontSize: '11.5px', boxShadow: '0 1px 2px rgba(0,0,0,0.02)' }}>
                                      <strong style={{ color: '#a855f7', display: 'block' }}>⏰ {t.hora}</strong>
                                      <span style={{ color: '#475569', fontWeight: '500' }}>👤 {prof?.nombre || 'Sin prof'}</span>
                                      {t.tipo_prestacion && (
                                        <span style={{ display: 'block', fontSize: '10px', color: '#64748b', fontStyle: 'italic' }}>({t.tipo_prestacion})</span>
                                      )}
                                    </div>
                                  );
                                })
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {/* Detalle en Tabla */}
                  <div style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: '12px', padding: '20px', overflowX: 'auto', boxShadow: '0 4px 6px -1px rgba(0,0,0,0.05)' }}>
                    <h5 style={{ margin: '0 0 15px 0', color: '#0f172a', fontSize: '14px', fontWeight: 'bold' }}>📋 Detalle de Turnos</h5>
                    <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '13px', textAlign: 'left' }}>
                      <thead>
                        <tr style={{ background: '#f8fafc', borderBottom: '2px solid #cbd5e1' }}>
                          <th style={{ padding: '10px', color: '#475569', fontWeight: '600' }}>Día</th>
                          <th style={{ padding: '10px', color: '#475569', fontWeight: '600' }}>Hora</th>
                          <th style={{ padding: '10px', color: '#475569', fontWeight: '600' }}>Prestador / Profesional</th>
                          <th style={{ padding: '10px', color: '#475569', fontWeight: '600' }}>Observaciones</th>
                        </tr>
                      </thead>
                      <tbody>
                        {sesionesFijas
                          .sort((a, b) => {
                            const ordenDias = { 'Lunes': 1, 'Martes': 2, 'Miércoles': 3, 'Jueves': 4, 'Viernes': 5 };
                            const diaA = ordenDias[a.dia_semana] || 9;
                            const diaB = ordenDias[b.dia_semana] || 9;
                            if (diaA !== diaB) return diaA - diaB;
                            return a.hora.localeCompare(b.hora);
                          })
                          .map(t => {
                            const prof = usuariosList.find(u => String(u.id) === String(t.profesional_id));
                            return (
                              <tr key={t.id} style={{ borderBottom: '1px solid #e2e8f0' }}>
                                <td style={{ padding: '10px', fontWeight: 'bold', color: '#6b21a8' }}>{t.dia_semana}</td>
                                <td style={{ padding: '10px', fontWeight: '500' }}>{t.hora} hs</td>
                                <td style={{ padding: '10px', color: '#334155' }}>{prof?.nombre || 'No asignado'}</td>
                                <td style={{ padding: '10px', color: '#64748b', fontStyle: 'italic' }}>{t.observaciones || '-'}</td>
                              </tr>
                            );
                          })}
                      </tbody>
                    </table>
                  </div>

                </div>
              )}
            </div>
          )}

          {vistaActiva === 'documentos' && (
            <div>
              <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: '15px' }}>
                <button
                  onClick={() => setVistaActiva('menu')}
                  style={{ background: '#334155', border: 'none', padding: '8px 16px', borderRadius: '8px', cursor: 'pointer', fontSize: '13px', fontWeight: '600', color: '#f8fafc' }}
                >
                  ← Volver al Menú de la Ficha
                </button>
              </div>
              <Documentos 
                pacientePreseleccionado={pacienteSeleccionado} 
                onVolver={() => setVistaActiva('menu')}
                esEmbebido={true}
              />
            </div>
          )}

          {vistaActiva === 'liquidaciones_prestadores' && (
            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '15px', borderBottom: '2px solid #e2e8f0', paddingBottom: '8px' }}>
                <h4 style={{ color: '#1e293b', margin: 0 }}>💸 Historial de Liquidaciones a Prestadores</h4>
                <div style={{ display: 'flex', gap: '10px', alignItems: 'center' }}>
                  <select
                    value={filtroPrestador}
                    onChange={(e) => setFiltroPrestador(e.target.value)}
                    style={{ padding: '6px 12px', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '13px', background: '#fff', color: '#1e293b', outline: 'none' }}
                  >
                    <option value="">-- Todos los prestadores --</option>
                    {prestadoresList.map(p => (
                      <option key={p.id_prestador} value={p.id_prestador}>{p.nombre_prestador}</option>
                    ))}
                  </select>
                  <button
                    onClick={() => cargarLiquidacionesPrestadores(pacienteSeleccionado.id_paciente, pacienteSeleccionado.nombre_apellido)}
                    disabled={cargandoLiquidaciones}
                    style={{ background: '#0284c7', color: '#fff', border: 'none', padding: '6px 12px', borderRadius: '6px', cursor: 'pointer', fontSize: '13px', fontWeight: 'bold' }}
                  >
                    {cargandoLiquidaciones ? 'Cargando...' : '🔄 Refrescar'}
                  </button>
                  <button
                    onClick={() => setVistaActiva('menu')}
                    style={{ background: '#e2e8f0', border: 'none', padding: '6px 12px', borderRadius: '6px', cursor: 'pointer', fontSize: '13px', fontWeight: '600', color: '#334155' }}
                  >
                    ← Volver al Menú de la Ficha
                  </button>
                </div>
              </div>

              {cargandoLiquidaciones ? (
                <p style={{ color: '#64748b' }}>Cargando liquidaciones...</p>
              ) : liquidacionesPrestadores.length === 0 ? (
                <p style={{ color: '#64748b', fontStyle: 'italic', background: '#f8fafc', padding: '20px', borderRadius: '8px', textAlign: 'center' }}>
                  No se registran liquidaciones a prestadores vinculadas a este paciente.
                </p>
              ) : (
                (() => {
                  const filtradas = liquidacionesPrestadores.filter(m => {
                    if (!filtroPrestador) return true;
                    return String(m.id_prestador) === String(filtroPrestador);
                  });

                  if (filtradas.length === 0) {
                    return (
                      <p style={{ color: '#64748b', fontStyle: 'italic', background: '#f8fafc', padding: '20px', borderRadius: '8px', textAlign: 'center' }}>
                        No se registran liquidaciones para el prestador seleccionado.
                      </p>
                    );
                  }

                  return (
                    <div style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: '12px', padding: '20px', overflowX: 'auto', boxShadow: '0 4px 6px -1px rgba(0,0,0,0.05)' }}>
                      <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '13px', textAlign: 'left' }}>
                        <thead>
                          <tr style={{ background: '#f8fafc', borderBottom: '2px solid #cbd5e1' }}>
                            <th style={{ padding: '10px', color: '#475569', fontWeight: '600' }}>Fecha</th>
                            <th style={{ padding: '10px', color: '#475569', fontWeight: '600' }}>Prestador / Profesional</th>
                            <th style={{ padding: '10px', color: '#475569', fontWeight: '600' }}>Concepto / Detalle</th>
                            <th style={{ padding: '10px', color: '#475569', fontWeight: '600' }}>Acuerdo / Convenio</th>
                            <th style={{ padding: '10px', color: '#475569', fontWeight: '600', textAlign: 'right' }}>Importe Liquidado</th>
                          </tr>
                        </thead>
                        <tbody>
                          {filtradas.map(m => {
                            const prestadorObj = prestadoresList.find(p => String(p.id_prestador) === String(m.id_prestador));
                            const nombrePrestador = prestadorObj ? prestadorObj.nombre_prestador : `ID Prestador: ${m.id_prestador}`;
                            const haberVal = parsearMoneda(m.haber);
                            const debeVal = parsearMoneda(m.debe);
                            const esCredito = haberVal > 0;
                            const montoMostrar = esCredito ? haberVal : debeVal;

                            return (
                              <tr key={m.id_mov} style={{ borderBottom: '1px solid #e2e8f0' }}>
                                <td style={{ padding: '10px', fontWeight: '500' }}>{new Date(m.fecha).toLocaleDateString('es-AR')}</td>
                                <td style={{ padding: '10px', fontWeight: 'bold', color: '#1e293b' }}>{nombrePrestador}</td>
                                <td style={{ padding: '10px', color: '#475569' }}>{m.concepto || '-'}</td>
                                <td style={{ padding: '10px', color: '#64748b' }}>{m.acuerdo || 'Particular'}</td>
                                <td style={{ 
                                  padding: '10px', 
                                  textAlign: 'right', 
                                  fontWeight: '600',
                                  color: esCredito ? '#16a34a' : '#dc2626' 
                                }}>
                                  {esCredito ? '+' : '-'}${montoMostrar.toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  );
                })()
              )}
            </div>
          )}

      {modalPagoAbierto && (
        <div style={{
          position: 'fixed',
          top: 0, left: 0, right: 0, bottom: 0,
          backgroundColor: 'rgba(15, 23, 42, 0.75)',
          backdropFilter: 'blur(4px)',
          display: 'flex',
          justifyContent: 'center',
          alignItems: 'center',
          zIndex: 1100,
          padding: '20px'
        }}>
          <div style={{
            backgroundColor: '#ffffff',
            borderRadius: '12px',
            width: '100%',
            maxWidth: '750px',
            boxShadow: '0 20px 25px -5px rgba(0, 0, 0, 0.1), 0 10px 10px -5px rgba(0, 0, 0, 0.04)',
            padding: '30px',
            color: '#1e293b',
            maxHeight: '90vh',
            overflowY: 'auto',
            fontFamily: 'Segoe UI, system-ui, sans-serif'
          }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid #e2e8f0', paddingBottom: '15px', marginBottom: '20px' }}>
              <h3 style={{ margin: 0, fontSize: '16px', fontWeight: 'bold', color: '#0f172a' }}>
                💵 Registrar Pago ({pacienteSeleccionado?.nombre_apellido})
              </h3>
              <button
                onClick={() => setModalPagoAbierto(false)}
                style={{ background: 'transparent', border: 'none', fontSize: '20px', cursor: 'pointer', color: '#94a3b8' }}
              >
                &times;
              </button>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: (usarPagoCombinado || formaPago === 'Efectivo') ? '1fr' : '1fr 1fr', gap: '20px', marginBottom: '20px' }}>
              
              {/* Columna Izquierda: Detalles del Pago */}
              <div>
                 <div style={{ marginBottom: '15px' }}>
                  <label style={{ display: 'block', fontSize: '12px', fontWeight: 'bold', color: '#475569', marginBottom: '6px' }}>
                    Seleccionar Deuda Primaria a Pagar *
                  </label>
                  <select
                    value={deudaSeleccionadaId}
                    onChange={(e) => {
                      setDeudaSeleccionadaId(e.target.value);
                      if (e.target.value === 'FIFO') {
                        const totalDeuda = deudasAgrupadas.reduce((acc, curr) => acc + curr.saldoReal, 0);
                        setImportePago(totalDeuda.toString());
                      } else {
                        const seleccionada = deudasAgrupadas.find(d => String(d.id_deuda) === String(e.target.value));
                        if (seleccionada) {
                          setImportePago(seleccionada.saldoReal.toString());
                        }
                      }
                    }}
                    style={{ width: '100%', padding: '10px', border: '1px solid #cbd5e1', borderRadius: '8px', fontSize: '14px', background: '#f8fafc', color: '#0f172a' }}
                  >
                    <option value="">-- Seleccionar Deuda --</option>
                    <option value="FIFO" style={{ fontWeight: 'bold', color: '#2563eb' }}>⚡ Pago General FIFO (Cancelar deudas más antiguas)</option>
                    {deudasAgrupadas.map(d => (
                      <option key={d.id_deuda} value={d.id_deuda}>
                        #{d.id_deuda} - {d.concepto} (Saldo: ${d.saldoReal.toLocaleString('es-AR')})
                      </option>
                    ))}
                  </select>
                </div>

                <div style={{ marginBottom: '15px' }}>
                  <label style={{ display: 'block', fontSize: '12px', fontWeight: 'bold', color: '#475569', marginBottom: '6px' }}>
                    Importe a Pagar ($) *
                  </label>
                  <div style={{ display: 'flex', gap: '8px' }}>
                    <input
                      type="number"
                      value={importePago}
                      onChange={(e) => setImportePago(e.target.value)}
                      placeholder="Ej: 290400"
                      style={{ flex: 1, padding: '10px', border: '1px solid #cbd5e1', borderRadius: '8px', fontSize: '14px', fontWeight: 'bold' }}
                    />
                    {deudaSeleccionadaId && (
                      <button
                        type="button"
                        onClick={() => {
                          if (deudaSeleccionadaId === 'FIFO') {
                            const totalDeuda = deudasAgrupadas.reduce((acc, curr) => acc + curr.saldoReal, 0);
                            setImportePago(totalDeuda.toString());
                          } else {
                            const seleccionada = deudasAgrupadas.find(d => String(d.id_deuda) === String(deudaSeleccionadaId));
                            if (seleccionada) setImportePago(seleccionada.saldoReal.toString());
                          }
                        }}
                        style={{ padding: '8px 12px', background: '#e2e8f0', border: 'none', borderRadius: '8px', fontSize: '12px', fontWeight: '600', cursor: 'pointer', color: '#334155' }}
                      >
                        Pagar Total
                      </button>
                    )}
                  </div>
                  <span style={{ fontSize: '11px', color: '#64748b', display: 'block', marginTop: '4px' }}>
                    Si el monto supera la deuda primaria, o si seleccionó Pago General FIFO, se aplicará el sobrante/total en sistema FIFO a las deudas.
                  </span>
                </div>

                <div style={{ marginBottom: '15px' }}>
                  <label style={{ display: 'block', fontSize: '12px', fontWeight: 'bold', color: '#475569', marginBottom: '6px' }}>
                    Fecha de Pago *
                  </label>
                  <input
                    type="date"
                    value={fechaPago}
                    onChange={(e) => setFechaPago(e.target.value)}
                    style={{ width: '100%', padding: '10px', border: '1px solid #cbd5e1', borderRadius: '8px', fontSize: '14px' }}
                  />
                  {localStorage.getItem('crin_fecha_trabajo_simulada') && (
                    <span style={{ fontSize: '11px', color: '#d97706', display: 'block', marginTop: '4px', fontWeight: 'bold' }}>
                      ⚠️ Estás usando la fecha simulada del sistema ({fechaPago.split('-').reverse().join('/')}).{' '}
                      <button 
                        type="button"
                        onClick={() => {
                          localStorage.removeItem('crin_fecha_trabajo_simulada');
                          const today = new Date();
                          const year = today.getFullYear();
                          const month = String(today.getMonth() + 1).padStart(2, '0');
                          const day = String(today.getDate()).padStart(2, '0');
                          setFechaPago(`${year}-${month}-${day}`);
                          window.location.reload();
                        }}
                        style={{ background: 'none', border: 'none', color: '#dc2626', cursor: 'pointer', textDecoration: 'underline', padding: 0, fontSize: '11px', fontWeight: 'bold' }}
                      >
                        (Restablecer fecha real)
                      </button>
                    </span>
                  )}
                </div>

                <div style={{ marginBottom: '15px', display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <input 
                    type="checkbox" 
                    id="checkboxPagoCombinado"
                    checked={usarPagoCombinado} 
                    onChange={(e) => {
                      setUsarPagoCombinado(e.target.checked);
                      if (e.target.checked) {
                        setPagoEfectivo('');
                        setPagoBilletera('');
                        setPagoBanco('');
                      }
                    }}
                    style={{ width: '16px', height: '16px', cursor: 'pointer' }}
                  />
                  <label htmlFor="checkboxPagoCombinado" style={{ fontSize: '13px', fontWeight: 'bold', color: '#0f766e', cursor: 'pointer' }}>
                    🔀 Combinar múltiples medios de pago
                  </label>
                </div>

                {!usarPagoCombinado && (
                  <div style={{ marginBottom: '15px' }}>
                    <label style={{ display: 'block', fontSize: '12px', fontWeight: 'bold', color: '#475569', marginBottom: '6px' }}>
                      Forma de Pago *
                    </label>
                    <select
                      value={formaPago}
                      onChange={(e) => setFormaPago(e.target.value)}
                      style={{ width: '100%', padding: '10px', border: '1px solid #cbd5e1', borderRadius: '8px', fontSize: '14px', background: '#f8fafc', color: '#0f172a' }}
                    >
                      <option value="Efectivo">Efectivo (Va a Caja)</option>
                      <option value="QR (Mercado Pago)">QR / Mercado Pago (Va a Billetera)</option>
                      <option value="Transferencia / Depósito">Transferencia / Depósito (Va a Banco)</option>
                    </select>
                  </div>
                )}
              </div>

              {/* Seccion Combinada */}
              {usarPagoCombinado && (
                <div style={{ background: '#f0fdfa', border: '1px solid #99f6e4', padding: '15px', borderRadius: '10px', width: '100%', boxSizing: 'border-box' }}>
                  <h4 style={{ margin: '0 0 10px 0', fontSize: '13px', fontWeight: 'bold', color: '#0f766e' }}>
                    🔀 Desglose del Pago Combinado
                  </h4>
                  
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '15px', marginBottom: '15px' }}>
                    <div>
                      <label style={{ display: 'block', fontSize: '11px', fontWeight: 'bold', color: '#475569', marginBottom: '4px' }}>
                        Monto en Efectivo ($):
                      </label>
                      <input 
                        type="number"
                        placeholder="0"
                        value={pagoEfectivo}
                        onChange={(e) => setPagoEfectivo(e.target.value)}
                        style={{ width: '100%', padding: '8px', border: '1px solid #cbd5e1', borderRadius: '6px', fontSize: '13px', boxSizing: 'border-box' }}
                      />
                    </div>

                    <div>
                      <label style={{ display: 'block', fontSize: '11px', fontWeight: 'bold', color: '#475569', marginBottom: '4px' }}>
                        Monto en QR / Mercado Pago ($):
                      </label>
                      <input 
                        type="number"
                        placeholder="0"
                        value={pagoBilletera}
                        onChange={(e) => setPagoBilletera(e.target.value)}
                        style={{ width: '100%', padding: '8px', border: '1px solid #cbd5e1', borderRadius: '6px', fontSize: '13px', boxSizing: 'border-box', marginBottom: '5px' }}
                      />
                      {parseFloat(pagoBilletera) > 0 && (
                        <select
                          value={billeteraNombre}
                          onChange={(e) => setBilleteraNombre(e.target.value)}
                          style={{ width: '100%', padding: '6px', border: '1px solid #cbd5e1', borderRadius: '4px', fontSize: '12px' }}
                        >
                          <option value="MERCADOPAGO">MERCADOPAGO</option>
                          <option value="MODO">MODO</option>
                          <option value="UALA">UALA</option>
                          <option value="OTRA">OTRA</option>
                        </select>
                      )}
                    </div>

                    <div>
                      <label style={{ display: 'block', fontSize: '11px', fontWeight: 'bold', color: '#475569', marginBottom: '4px' }}>
                        Monto en Transferencia ($):
                      </label>
                      <input 
                        type="number"
                        placeholder="0"
                        value={pagoBanco}
                        onChange={(e) => setPagoBanco(e.target.value)}
                        style={{ width: '100%', padding: '8px', border: '1px solid #cbd5e1', borderRadius: '6px', fontSize: '13px', boxSizing: 'border-box', marginBottom: '5px' }}
                      />
                      {parseFloat(pagoBanco) > 0 && (
                        <select
                          value={bancoNombre}
                          onChange={(e) => setBancoNombre(e.target.value)}
                          style={{ width: '100%', padding: '6px', border: '1px solid #cbd5e1', borderRadius: '4px', fontSize: '12px' }}
                        >
                          <option value="GALICIA">BANCO GALICIA</option>
                          <option value="SANTANDER">BANCO SANTANDER</option>
                          <option value="MACRO">BANCO MACRO</option>
                          <option value="BELO">BELO / DIGITAL</option>
                          <option value="OTRO">OTRO BANCO</option>
                        </select>
                      )}
                    </div>
                  </div>

                  {(() => {
                    const valEf = parseFloat(pagoEfectivo) || 0;
                    const valBi = parseFloat(pagoBilletera) || 0;
                    const valBa = parseFloat(pagoBanco) || 0;
                    const totalIngresado = valEf + valBi + valBa;
                    const totalRequerido = parseFloat(importePago) || 0;
                    const coinciden = Math.abs(totalIngresado - totalRequerido) < 0.01;

                    return (
                      <div style={{ borderTop: '1px solid #99f6e4', paddingTop: '10px', marginTop: '10px', fontSize: '12px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <div>
                          <span>Suma Ingresada: <strong>${totalIngresado.toLocaleString('es-AR')}</strong></span>
                          <span style={{ margin: '0 8px' }}>|</span>
                          <span>Total Requerido: <strong>${totalRequerido.toLocaleString('es-AR')}</strong></span>
                        </div>
                        <div>
                          {coinciden ? (
                            <span style={{ color: '#16a34a', fontWeight: 'bold' }}>✓ Coincide</span>
                          ) : (
                            <span style={{ color: '#dc2626', fontWeight: 'bold' }}>
                              ❌ Resta: ${(totalRequerido - totalIngresado).toLocaleString('es-AR')}
                            </span>
                          )}
                        </div>
                      </div>
                    );
                  })()}
                </div>
              )}

              {/* Columna Derecha: Campos Condicionales según Medio de Pago (solo si no es Efectivo y no es Combinado) */}
              {!usarPagoCombinado && formaPago !== 'Efectivo' && (
                <div style={{ background: '#f8fafc', padding: '15px', borderRadius: '8px', border: '1px solid #e2e8f0' }}>
                  <h4 style={{ margin: '0 0 12px 0', fontSize: '13px', fontWeight: 'bold', color: '#334155' }}>
                    ⚙️ Detalles del Destino Financiero
                  </h4>

                  {formaPago === 'QR (Mercado Pago)' && (
                    <div>
                      <div style={{ marginBottom: '12px' }}>
                        <label style={{ display: 'block', fontSize: '11px', fontWeight: 'bold', color: '#64748b', marginBottom: '4px' }}>
                          Billetera Virtual *
                        </label>
                        <select
                          value={billeteraNombre}
                          onChange={(e) => setBilleteraNombre(e.target.value)}
                          style={{ width: '100%', padding: '8px', border: '1px solid #cbd5e1', borderRadius: '6px', fontSize: '13px' }}
                        >
                          <option value="MERCADOPAGO">MERCADOPAGO</option>
                          <option value="MODO">MODO</option>
                          <option value="UALA">UALA</option>
                          <option value="OTRA">OTRA</option>
                        </select>
                      </div>
                    </div>
                  )}

                  {formaPago === 'Transferencia / Depósito' && (
                    <div>
                      <div style={{ marginBottom: '12px' }}>
                        <label style={{ display: 'block', fontSize: '11px', fontWeight: 'bold', color: '#64748b', marginBottom: '4px' }}>
                          Banco Receptor *
                        </label>
                        <select
                          value={bancoNombre}
                          onChange={(e) => setBancoNombre(e.target.value)}
                          style={{ width: '100%', padding: '8px', border: '1px solid #cbd5e1', borderRadius: '6px', fontSize: '13px' }}
                        >
                          <option value="GALICIA">BANCO GALICIA</option>
                          <option value="SANTANDER">BANCO SANTANDER</option>
                          <option value="MACRO">BANCO MACRO</option>
                          <option value="BELO">BELO / DIGITAL</option>
                          <option value="OTRO">OTRO BANCO</option>
                        </select>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Distribución a Prestadores */}
            <div style={{ borderTop: '1px solid #e2e8f0', paddingTop: '20px', marginBottom: '25px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px' }}>
                <h4 style={{ margin: 0, fontSize: '14px', fontWeight: 'bold', color: '#0f172a' }}>
                  🩺 Distribución de Honorarios a Prestadores
                </h4>
                {/* Selector de Modo de Distribución */}
                <div style={{ display: 'flex', background: '#f1f5f9', padding: '3px', borderRadius: '8px', border: '1px solid #e2e8f0' }}>
                  <button
                    type="button"
                    onClick={() => setDistribucionPorMonto(false)}
                    style={{
                      border: 'none',
                      background: !distribucionPorMonto ? '#ffffff' : 'none',
                      color: !distribucionPorMonto ? '#0f172a' : '#64748b',
                      padding: '4px 10px',
                      borderRadius: '6px',
                      fontSize: '11px',
                      fontWeight: 'bold',
                      cursor: 'pointer',
                      boxShadow: !distribucionPorMonto ? '0 1px 3px rgba(0,0,0,0.1)' : 'none',
                      transition: 'all 0.15s'
                    }}
                  >
                    🔢 Por Sesiones
                  </button>
                  <button
                    type="button"
                    onClick={() => setDistribucionPorMonto(true)}
                    style={{
                      border: 'none',
                      background: distribucionPorMonto ? '#ffffff' : 'none',
                      color: distribucionPorMonto ? '#0f172a' : '#64748b',
                      padding: '4px 10px',
                      borderRadius: '6px',
                      fontSize: '11px',
                      fontWeight: 'bold',
                      cursor: 'pointer',
                      boxShadow: distribucionPorMonto ? '0 1px 3px rgba(0,0,0,0.1)' : 'none',
                      transition: 'all 0.15s'
                    }}
                  >
                    💵 Por Monto Directo
                  </button>
                </div>
              </div>

              <p style={{ margin: '0 0 15px 0', fontSize: '12px', color: '#64748b' }}>
                {distribucionPorMonto 
                  ? "Ingresá directamente el monto en pesos que le corresponde cobrar a cada profesional de este pago."
                  : "Asigná la cantidad de sesiones dadas por cada profesional para prorratear el importe ingresado."
                }
              </p>

              {/* Informador de Totales distribuidos en modo monto */}
              {distribucionPorMonto && (
                <div style={{ display: 'flex', justifyContent: 'space-between', background: '#f8fafc', padding: '8px 12px', borderRadius: '6px', fontSize: '12px', marginBottom: '12px', border: '1px solid #cbd5e1' }}>
                  <span>Total Pago: <strong>${(parseFloat(importePago) || 0).toLocaleString('es-AR', { minimumFractionDigits: 2 })}</strong></span>
                  <span>Distribuido: <strong style={{ color: '#16a34a' }}>${Object.values(montosPrestadores).reduce((acc, curr) => acc + (parseFloat(curr) || 0), 0).toLocaleString('es-AR', { minimumFractionDigits: 2 })}</strong></span>
                  <span>Restante: <strong style={{ color: ((parseFloat(importePago) || 0) - Object.values(montosPrestadores).reduce((acc, curr) => acc + (parseFloat(curr) || 0), 0)) < 0 ? '#dc2626' : '#475569' }}>
                    ${((parseFloat(importePago) || 0) - Object.values(montosPrestadores).reduce((acc, curr) => acc + (parseFloat(curr) || 0), 0)).toLocaleString('es-AR', { minimumFractionDigits: 2 })}
                  </strong></span>
                </div>
              )}

              {infoAgendaHistoricaPago && infoAgendaHistoricaPago.origen !== 'SIN_SESIONES' && (
                <div style={{
                  marginBottom: '10px',
                  padding: '8px 12px',
                  borderRadius: '8px',
                  fontSize: '12px',
                  fontWeight: '600',
                  border: infoAgendaHistoricaPago.origen === 'CONSOLIDADO_MES'
                    ? '1px solid #86efac'
                    : (infoAgendaHistoricaPago.origen === 'CAMBIO_AGENDA' || infoAgendaHistoricaPago.huboCambiosEnMes)
                      ? '1px solid #93c5fd'
                      : '1px solid #fde68a',
                  background: infoAgendaHistoricaPago.origen === 'CONSOLIDADO_MES'
                    ? '#f0fdf4'
                    : (infoAgendaHistoricaPago.origen === 'CAMBIO_AGENDA' || infoAgendaHistoricaPago.huboCambiosEnMes)
                      ? '#eff6ff'
                      : '#fffbeb',
                  color: infoAgendaHistoricaPago.origen === 'CONSOLIDADO_MES'
                    ? '#166534'
                    : (infoAgendaHistoricaPago.origen === 'CAMBIO_AGENDA' || infoAgendaHistoricaPago.huboCambiosEnMes)
                      ? '#1e40af'
                      : '#92400e'
                }}>
                  {infoAgendaHistoricaPago.origen === 'CONSOLIDADO_MES' && !infoAgendaHistoricaPago.huboCambiosEnMes && (
                    <span>📜 <strong>Agenda histórica consolidada ({formatearPeriodoNombre(infoAgendaHistoricaPago.periodo)}):</strong> sesiones según cómo atendían ese mes.</span>
                  )}
                  {(infoAgendaHistoricaPago.origen === 'CAMBIO_AGENDA' || infoAgendaHistoricaPago.huboCambiosEnMes) && (
                    <span>🔄 <strong>Cambio de agenda detectado en {formatearPeriodoNombre(infoAgendaHistoricaPago.periodo)}:</strong> revisá la distribución según los cambios históricos de ese período.</span>
                  )}
                  {infoAgendaHistoricaPago.origen === 'ACTIVO_VIGENTE' && !infoAgendaHistoricaPago.huboCambiosEnMes && (
                    <span>✅ <strong>Agenda vigente en {formatearPeriodoNombre(infoAgendaHistoricaPago.periodo)}</strong>.</span>
                  )}
                  {infoAgendaHistoricaPago.origen === 'ACTUAL_FALLBACK' && (
                    <span>⚠️ <strong>Sin historial guardado para {formatearPeriodoNombre(infoAgendaHistoricaPago.periodo)}</strong> (anterior al inicio del historial). Se muestra la agenda actual.</span>
                  )}
                </div>
              )}

              {cargandoPrestadores ? (
                <p style={{ fontSize: '13px', color: '#64748b' }}>Cargando listado de prestadores...</p>
              ) : prestadoresList.length === 0 ? (
                <p style={{ fontSize: '13px', color: '#64748b', fontStyle: 'italic' }}>No se encontraron prestadores activos en `prestadores_motor`.</p>
              ) : (
                <div style={{ border: '1px solid #cbd5e1', borderRadius: '8px', overflow: 'hidden' }}>
                  <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '13px', textAlign: 'left' }}>
                    <thead>
                      <tr style={{ background: '#f1f5f9', color: '#475569', borderBottom: '1px solid #cbd5e1' }}>
                        <th style={{ padding: '8px 10px' }}>Prestador</th>
                        <th style={{ padding: '8px 10px' }}>Especialidad</th>
                        {!distribucionPorMonto ? (
                          <>
                            <th style={{ padding: '8px 10px', width: '100px', textAlign: 'center' }}>Sesiones</th>
                            <th style={{ padding: '8px 10px', textAlign: 'right' }}>Monto Estimado</th>
                          </>
                        ) : (
                          <th style={{ padding: '8px 10px', width: '150px', textAlign: 'right' }}>Monto Directo ($)</th>
                        )}
                      </tr>
                    </thead>
                    <tbody>
                      {prestadoresList.map(p => {
                        const ses = sesionesPrestadores[p.id_prestador] || 0;
                        const totalSes = Object.values(sesionesPrestadores).reduce((acc, curr) => acc + (parseInt(curr) || 0), 0);
                        const impTotal = parseFloat(importePago) || 0;
                        const estimado = totalSes > 0 ? ((ses / totalSes) * impTotal).toFixed(2) : '0.00';
                        const montoDirecto = montosPrestadores[p.id_prestador] || '';

                        return (
                          <tr key={p.id_prestador} style={{ borderBottom: '1px solid #e2e8f0' }}>
                            <td style={{ padding: '8px 10px', fontWeight: '500', color: '#1e293b' }}>
                              {p.nombre_prestador}
                            </td>
                            <td style={{ padding: '8px 10px', color: '#64748b' }}>
                              {p.especialidad || 'S/D'}
                            </td>
                            {!distribucionPorMonto ? (
                              <>
                                <td style={{ padding: '8px 10px', textAlign: 'center' }}>
                                  <input
                                    type="number"
                                    min="0"
                                    value={ses}
                                    onChange={(e) => {
                                      const val = Math.max(0, parseInt(e.target.value) || 0);
                                      setSesionesPrestadores({
                                        ...sesionesPrestadores,
                                        [p.id_prestador]: val
                                      });
                                    }}
                                    style={{ width: '60px', padding: '4px 6px', border: '1px solid #cbd5e1', borderRadius: '4px', textAlign: 'center' }}
                                  />
                                </td>
                                <td style={{ padding: '8px 10px', textAlign: 'right', fontWeight: 'bold', color: parseFloat(estimado) > 0 ? '#16a34a' : '#64748b' }}>
                                  ${parseFloat(estimado).toLocaleString('es-AR', { minimumFractionDigits: 2 })}
                                </td>
                              </>
                            ) : (
                              <td style={{ padding: '8px 10px', textAlign: 'right' }}>
                                <input
                                  type="number"
                                  min="0"
                                  step="any"
                                  value={montoDirecto}
                                  onChange={(e) => {
                                    const val = e.target.value;
                                    setMontosPrestadores({
                                      ...montosPrestadores,
                                      [p.id_prestador]: val
                                    });
                                  }}
                                  placeholder="0.00"
                                  style={{ width: '120px', padding: '4px 8px', border: '1px solid #cbd5e1', borderRadius: '4px', textAlign: 'right', fontWeight: 'bold', color: '#16a34a' }}
                                />
                              </td>
                            )}
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            {/* Acciones de Modal */}
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '12px', borderTop: '1px solid #e2e8f0', paddingTop: '20px' }}>
              <button
                type="button"
                onClick={() => setModalPagoAbierto(false)}
                disabled={procesandoPago}
                style={{ background: '#f1f5f9', border: '1px solid #cbd5e1', padding: '8px 16px', borderRadius: '8px', cursor: 'pointer', fontSize: '13px', fontWeight: '600', color: '#475569' }}
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={confirmarRegistroPago}
                disabled={procesandoPago}
                style={{ background: '#10b981', color: '#fff', border: 'none', padding: '8px 20px', borderRadius: '8px', cursor: 'pointer', fontSize: '13px', fontWeight: '600', display: 'flex', alignItems: 'center', gap: '6px' }}
              >
                {procesandoPago ? 'Procesando...' : 'Confirmar Pago'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal Ajuste (Nota de Crédito / Débito) */}
      {modalAjusteAbierto && (() => {
        // Calcular deudas con sus saldos acumulados de movimientosDetallados
        const mapaSaldos = {};
        movimientosDetallados.forEach(m => {
          if (!m.id_deuda) return;
          if (!mapaSaldos[m.id_deuda]) {
            mapaSaldos[m.id_deuda] = {
              id_deuda: m.id_deuda,
              concepto: m.concepto || `Deuda #${m.id_deuda}`,
              debe: 0,
              haber: 0
            };
          }
          mapaSaldos[m.id_deuda].debe += parsearMoneda(m.debe);
          mapaSaldos[m.id_deuda].haber += parsearMoneda(m.haber);
        });
        
        const deudasDisponibles = Object.values(mapaSaldos).map(d => ({
          ...d,
          saldoReal: d.debe - d.haber
        }));

        return (
          <div style={{
            position: 'fixed',
            top: 0, left: 0, right: 0, bottom: 0,
            backgroundColor: 'rgba(15, 23, 42, 0.75)',
            backdropFilter: 'blur(4px)',
            display: 'flex',
            justifyContent: 'center',
            alignItems: 'center',
            zIndex: 1100,
            padding: '20px'
          }}>
            <div style={{
              backgroundColor: '#ffffff',
              borderRadius: '12px',
              width: '100%',
              maxWidth: '550px',
              boxShadow: '0 20px 25px -5px rgba(0, 0, 0, 0.1), 0 10px 10px -5px rgba(0, 0, 0, 0.04)',
              padding: '30px',
              color: '#1e293b',
              maxHeight: '90vh',
              overflowY: 'auto',
              fontFamily: 'Segoe UI, system-ui, sans-serif'
            }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid #e2e8f0', paddingBottom: '15px', marginBottom: '20px' }}>
                <h3 style={{ margin: 0, fontSize: '16px', fontWeight: 'bold', color: '#0f172a' }}>
                  {tipoAjusteSeleccionado === 'nota_credito' ? '➕ Registrar Nota de Crédito' : '➖ Registrar Nota de Débito'}
                </h3>
                <button
                  onClick={() => setModalAjusteAbierto(false)}
                  style={{ background: 'transparent', border: 'none', fontSize: '20px', cursor: 'pointer', color: '#94a3b8' }}
                >
                  &times;
                </button>
              </div>

              <div style={{ marginBottom: '15px' }}>
                <label style={{ display: 'block', fontSize: '12px', fontWeight: 'bold', color: '#475569', marginBottom: '6px' }}>
                  Paciente
                </label>
                <input
                  type="text"
                  readOnly
                  value={pacienteSeleccionado?.nombre_apellido || ''}
                  style={{ width: '100%', padding: '10px', border: '1px solid #cbd5e1', borderRadius: '8px', fontSize: '14px', background: '#f1f5f9', color: '#64748b' }}
                />
              </div>

              <div style={{ marginBottom: '15px' }}>
                <label style={{ display: 'block', fontSize: '12px', fontWeight: 'bold', color: '#475569', marginBottom: '6px' }}>
                  Seleccionar Deuda a Afectar *
                </label>
                <select
                  value={deudaAjusteId}
                  onChange={(e) => {
                    setDeudaAjusteId(e.target.value);
                    if (e.target.value === 'FIFO') {
                      const totalDeuda = deudasDisponibles.reduce((acc, curr) => acc + curr.saldoReal, 0);
                      setImporteAjuste(totalDeuda.toString());
                    }
                  }}
                  style={{ width: '100%', padding: '10px', border: '1px solid #cbd5e1', borderRadius: '8px', fontSize: '14px', background: '#f8fafc', color: '#0f172a' }}
                >
                  <option value="">-- Seleccionar Deuda --</option>
                  {tipoAjusteSeleccionado === 'nota_credito' && (
                    <option value="FIFO" style={{ fontWeight: 'bold', color: '#2563eb' }}>⚡ Aplicar General FIFO (Saldar deudas más antiguas)</option>
                  )}
                  {deudasDisponibles.map(d => (
                    <option key={d.id_deuda} value={d.id_deuda}>
                      #{d.id_deuda} - {d.concepto} (Saldo: ${d.saldoReal.toLocaleString('es-AR')})
                    </option>
                  ))}
                </select>
              </div>

              <div style={{ marginBottom: '15px' }}>
                <label style={{ display: 'block', fontSize: '12px', fontWeight: 'bold', color: '#475569', marginBottom: '6px' }}>
                  Importe del Ajuste ($) *
                </label>
                <input
                  type="number"
                  value={importeAjuste}
                  onChange={(e) => setImporteAjuste(e.target.value)}
                  placeholder="Ej: 5000"
                  style={{ width: '100%', padding: '10px', border: '1px solid #cbd5e1', borderRadius: '8px', fontSize: '14px', fontWeight: 'bold' }}
                />
              </div>

              <div style={{ marginBottom: '15px' }}>
                <label style={{ display: 'block', fontSize: '12px', fontWeight: 'bold', color: '#475569', marginBottom: '6px' }}>
                  Fecha del Ajuste *
                </label>
                <input
                  type="date"
                  value={fechaAjuste}
                  onChange={(e) => setFechaAjuste(e.target.value)}
                  style={{ width: '100%', padding: '10px', border: '1px solid #cbd5e1', borderRadius: '8px', fontSize: '14px' }}
                />
              </div>

              <div style={{ marginBottom: '15px' }}>
                <label style={{ display: 'block', fontSize: '12px', fontWeight: 'bold', color: '#475569', marginBottom: '6px' }}>
                  Concepto *
                </label>
                <input
                  type="text"
                  value={conceptoAjuste}
                  onChange={(e) => setConceptoAjuste(e.target.value)}
                  placeholder="Ej: Bonificación por acuerdo"
                  style={{ width: '100%', padding: '10px', border: '1px solid #cbd5e1', borderRadius: '8px', fontSize: '14px' }}
                />
              </div>

              <div style={{ marginBottom: '20px' }}>
                <label style={{ display: 'block', fontSize: '12px', fontWeight: 'bold', color: '#475569', marginBottom: '6px' }}>
                  Observación / Nota interna
                </label>
                <textarea
                  value={observacionAjuste}
                  onChange={(e) => setObservacionAjuste(e.target.value)}
                  placeholder="Escriba aquí los detalles o justificación de la nota..."
                  rows="3"
                  style={{ width: '100%', padding: '10px', border: '1px solid #cbd5e1', borderRadius: '8px', fontSize: '14px', fontFamily: 'inherit', resize: 'vertical' }}
                />
              </div>

              {/* Acciones de Modal */}
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '12px', borderTop: '1px solid #e2e8f0', paddingTop: '20px' }}>
                <button
                  type="button"
                  onClick={() => setModalAjusteAbierto(false)}
                  disabled={procesandoAjuste}
                  style={{ background: '#f1f5f9', border: '1px solid #cbd5e1', padding: '8px 16px', borderRadius: '8px', cursor: 'pointer', fontSize: '13px', fontWeight: '600', color: '#475569' }}
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  onClick={confirmarRegistroAjuste}
                  disabled={procesandoAjuste}
                  style={{
                    background: tipoAjusteSeleccionado === 'nota_credito' ? '#0ea5e9' : '#f59e0b',
                    color: '#fff',
                    border: 'none',
                    padding: '8px 20px',
                    borderRadius: '8px',
                    cursor: 'pointer',
                    fontSize: '13px',
                    fontWeight: '600'
                  }}
                >
                  {procesandoAjuste ? 'Procesando...' : 'Confirmar Nota'}
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Modal Nueva Observacion / Tarea */}
      {modalObservacionAbierto && (
        <div style={{
          position: 'fixed',
          top: 0, left: 0, right: 0, bottom: 0,
          backgroundColor: 'rgba(15, 23, 42, 0.75)',
          backdropFilter: 'blur(4px)',
          display: 'flex',
          justifyContent: 'center',
          alignItems: 'center',
          zIndex: 1100,
          padding: '20px'
        }}>
          <div style={{
            backgroundColor: '#ffffff',
            borderRadius: '12px',
            width: '100%',
            maxWidth: '500px',
            boxShadow: '0 20px 25px -5px rgba(0, 0, 0, 0.1)',
            padding: '25px',
            color: '#1e293b',
            fontFamily: 'Segoe UI, system-ui, sans-serif'
          }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid #e2e8f0', paddingBottom: '12px', marginBottom: '15px' }}>
              <h3 style={{ margin: 0, fontSize: '16px', fontWeight: 'bold', color: '#0f172a' }}>
                ➕ Nueva Observación / Tarea
              </h3>
              <button
                onClick={() => setModalObservacionAbierto(false)}
                style={{ background: 'transparent', border: 'none', fontSize: '20px', cursor: 'pointer', color: '#94a3b8' }}
              >
                &times;
              </button>
            </div>

            <div style={{ marginBottom: '15px' }}>
              <label style={{ display: 'block', fontSize: '12px', fontWeight: 'bold', color: '#475569', marginBottom: '6px' }}>
                Paciente
              </label>
              <input
                type="text"
                readOnly
                value={pacienteSeleccionado?.nombre_apellido || ''}
                style={{ width: '100%', padding: '10px', border: '1px solid #cbd5e1', borderRadius: '8px', fontSize: '14px', background: '#f1f5f9', color: '#64748b' }}
              />
            </div>

            <div style={{ marginBottom: '15px' }}>
              <label style={{ display: 'block', fontSize: '12px', fontWeight: 'bold', color: '#475569', marginBottom: '6px' }}>
                Fecha *
              </label>
              <input
                type="date"
                value={nuevaObservacionFecha}
                onChange={(e) => setNuevaObservacionFecha(e.target.value)}
                style={{ width: '100%', padding: '10px', border: '1px solid #cbd5e1', borderRadius: '8px', fontSize: '14px' }}
              />
            </div>

            <div style={{ marginBottom: '15px' }}>
              <label style={{ display: 'block', fontSize: '12px', fontWeight: 'bold', color: '#475569', marginBottom: '6px' }}>
                Detalle de la Observación / Tarea *
              </label>
              <textarea
                value={nuevaObservacionTarea}
                onChange={(e) => setNuevaObservacionTarea(e.target.value)}
                placeholder="Escribe la observación clínica, tarea o recordatorio..."
                rows="4"
                style={{ width: '100%', padding: '10px', border: '1px solid #cbd5e1', borderRadius: '8px', fontSize: '14px', fontFamily: 'inherit', resize: 'vertical' }}
              />
            </div>

            <div style={{ marginBottom: '20px' }}>
              <label style={{ display: 'block', fontSize: '12px', fontWeight: 'bold', color: '#475569', marginBottom: '6px' }}>
                ¿Requiere seguimiento (Pendiente)?
              </label>
              <select
                value={nuevaObservacionPendiente}
                onChange={(e) => setNuevaObservacionPendiente(e.target.value)}
                style={{ width: '100%', padding: '10px', border: '1px solid #cbd5e1', borderRadius: '8px', fontSize: '14px', background: '#f8fafc' }}
              >
                <option value="SI">SI (Aparecerá en el panel de pendientes)</option>
                <option value="NO">NO (Queda registrado solo como nota histórica)</option>
              </select>
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '12px', borderTop: '1px solid #e2e8f0', paddingTop: '15px' }}>
              <button
                type="button"
                onClick={() => setModalObservacionAbierto(false)}
                disabled={procesandoObservacion}
                style={{ background: '#f1f5f9', border: '1px solid #cbd5e1', padding: '8px 16px', borderRadius: '8px', cursor: 'pointer', fontSize: '13px', fontWeight: '600', color: '#475569' }}
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={registrarNuevaObservacion}
                disabled={procesandoObservacion}
                style={{
                  background: '#10b981',
                  color: '#fff',
                  border: 'none',
                  padding: '8px 20px',
                  borderRadius: '8px',
                  cursor: 'pointer',
                  fontSize: '13px',
                  fontWeight: '600'
                }}
              >
                {procesandoObservacion ? 'Guardando...' : 'Guardar Observación'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL EMERGENTE DE OBSERVACIONES Y TAREAS PENDIENTES AL SELECCIONAR PACIENTE */}
      {modalTareasPopupAbierto && (
        <div 
          style={{
            position: 'fixed',
            top: 0, left: 0, right: 0, bottom: 0,
            backgroundColor: 'rgba(15, 23, 42, 0.75)',
            backdropFilter: 'blur(4px)',
            display: 'flex',
            justifyContent: 'center',
            alignItems: 'center',
            zIndex: 999999,
            padding: '20px'
          }}
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              setModalTareasPopupAbierto(false);
            }
          }}
        >
          <div 
            style={{
              backgroundColor: '#ffffff',
              borderRadius: '16px',
              width: '100%',
              maxWidth: '650px',
              maxHeight: '90vh',
              boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.35)',
              border: '2px solid #f59e0b',
              display: 'flex',
              flexDirection: 'column',
              overflow: 'hidden',
              fontFamily: 'Segoe UI, system-ui, sans-serif'
            }}
          >
            {/* Header */}
            <div style={{
              background: 'linear-gradient(135deg, #fffbeb 0%, #fef3c7 100%)',
              borderBottom: '1px solid #fde68a',
              padding: '16px 20px',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center'
            }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                <span style={{ fontSize: '28px' }}>⚠️</span>
                <div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <h3 style={{ margin: 0, fontSize: '18px', fontWeight: '800', color: '#92400e' }}>
                      Tareas Pendientes de Atención
                    </h3>
                    <span style={{
                      background: '#f59e0b',
                      color: '#ffffff',
                      fontSize: '11px',
                      fontWeight: '800',
                      padding: '2px 8px',
                      borderRadius: '12px',
                      textTransform: 'uppercase'
                    }}>
                      {tareasPendientesPopup.length} {tareasPendientesPopup.length === 1 ? 'Pendiente' : 'Pendientes'}
                    </span>
                  </div>
                  <p style={{ margin: '2px 0 0 0', fontSize: '13px', color: '#78350f', fontWeight: '600' }}>
                    👤 {pacienteSeleccionado?.nombre_apellido} {pacienteSeleccionado?.dni ? `(DNI: ${pacienteSeleccionado.dni})` : ''} • ID #{pacienteSeleccionado?.id_paciente}
                  </p>
                </div>
              </div>

              {/* Botón X destacado para cerrar */}
              <button
                type="button"
                onClick={() => setModalTareasPopupAbierto(false)}
                title="Cerrar ventana (X)"
                style={{
                  background: '#ffffff',
                  border: '1px solid #cbd5e1',
                  borderRadius: '50%',
                  width: '36px',
                  height: '36px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  cursor: 'pointer',
                  fontSize: '18px',
                  fontWeight: 'bold',
                  color: '#475569',
                  boxShadow: '0 2px 5px rgba(0,0,0,0.1)',
                  transition: 'all 0.15s'
                }}
                onMouseOver={(e) => {
                  e.currentTarget.style.background = '#fee2e2';
                  e.currentTarget.style.color = '#b91c1c';
                  e.currentTarget.style.borderColor = '#fca5a5';
                }}
                onMouseOut={(e) => {
                  e.currentTarget.style.background = '#ffffff';
                  e.currentTarget.style.color = '#475569';
                  e.currentTarget.style.borderColor = '#cbd5e1';
                }}
              >
                ✕
              </button>
            </div>

            {/* Cuerpo del Modal con el listado de tareas */}
            <div style={{
              padding: '20px',
              overflowY: 'auto',
              flex: 1,
              display: 'flex',
              flexDirection: 'column',
              gap: '14px',
              background: '#f8fafc'
            }}>
              <div style={{
                background: '#eff6ff',
                border: '1px solid #bfdbfe',
                borderRadius: '8px',
                padding: '10px 14px',
                fontSize: '13px',
                color: '#1e40af',
                display: 'flex',
                alignItems: 'center',
                gap: '8px'
              }}>
                <span>💡</span>
                <span>
                  Este paciente cuenta con observaciones registradas que requieren seguimiento antes de continuar.
                </span>
              </div>

              {tareasPendientesPopup.map((t, idx) => (
                <div 
                  key={t.id || idx}
                  style={{
                    background: '#ffffff',
                    border: '1px solid #fed7aa',
                    borderLeft: '5px solid #f97316',
                    borderRadius: '10px',
                    padding: '14px 16px',
                    boxShadow: '0 2px 6px rgba(0,0,0,0.04)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '8px'
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                      <span style={{
                        background: '#ffedd5',
                        color: '#c2410c',
                        fontSize: '11px',
                        fontWeight: 'bold',
                        padding: '2px 8px',
                        borderRadius: '6px'
                      }}>
                        ⚠️ PENDIENTE
                      </span>
                      <span style={{ fontSize: '12px', color: '#64748b', fontWeight: '600' }}>
                        📅 {formatearFecha(t.fecha)}
                      </span>
                    </div>

                    <button
                      type="button"
                      onClick={() => completarTareaDesdePopup(t.id)}
                      style={{
                        background: '#10b981',
                        color: '#ffffff',
                        border: 'none',
                        padding: '5px 12px',
                        borderRadius: '6px',
                        fontSize: '12px',
                        fontWeight: 'bold',
                        cursor: 'pointer',
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '4px',
                        boxShadow: '0 1px 3px rgba(16,185,129,0.2)'
                      }}
                      title="Marcar como tarea realizada / completada"
                    >
                      ✓ Completar
                    </button>
                  </div>

                  <p style={{
                    margin: 0,
                    fontSize: '14px',
                    lineHeight: '1.5',
                    color: '#0f172a',
                    fontWeight: '600',
                    whiteSpace: 'pre-line'
                  }}>
                    {t.tarea}
                  </p>
                </div>
              ))}
            </div>

            {/* Footer con acciones */}
            <div style={{
              padding: '14px 20px',
              background: '#ffffff',
              borderTop: '1px solid #e2e8f0',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center'
            }}>
              <button
                type="button"
                onClick={() => {
                  setModalTareasPopupAbierto(false);
                  setVistaActiva('observaciones');
                }}
                style={{
                  background: 'transparent',
                  border: '1px solid #cbd5e1',
                  color: '#475569',
                  padding: '8px 16px',
                  borderRadius: '8px',
                  cursor: 'pointer',
                  fontSize: '13px',
                  fontWeight: '600'
                }}
              >
                📝 Ir a Observaciones y Tareas
              </button>

              <button
                type="button"
                onClick={() => setModalTareasPopupAbierto(false)}
                style={{
                  background: '#0284c7',
                  color: '#ffffff',
                  border: 'none',
                  padding: '8px 22px',
                  borderRadius: '8px',
                  cursor: 'pointer',
                  fontSize: '13px',
                  fontWeight: 'bold',
                  boxShadow: '0 2px 4px rgba(2,132,199,0.25)'
                }}
              >
                Cerrar (X)
              </button>
            </div>
          </div>
        </div>
      )}

      {modalDistPagoAbierto && (
        <div style={{
          position: 'fixed',
          top: 0, left: 0, right: 0, bottom: 0,
          backgroundColor: 'rgba(15, 23, 42, 0.75)',
          backdropFilter: 'blur(4px)',
          display: 'flex',
          justifyContent: 'center',
          alignItems: 'center',
          zIndex: 1200,
          padding: '20px'
        }}>
          <div style={{
            backgroundColor: '#ffffff',
            borderRadius: '12px',
            width: '100%',
            maxWidth: '600px',
            boxShadow: '0 20px 25px -5px rgba(0, 0, 0, 0.1), 0 10px 10px -5px rgba(0, 0, 0, 0.04)',
            padding: '25px',
            color: '#1e293b',
            maxHeight: '90vh',
            overflowY: 'auto',
            fontFamily: 'Segoe UI, system-ui, sans-serif'
          }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid #e2e8f0', paddingBottom: '15px', marginBottom: '20px' }}>
              <h3 style={{ margin: 0, fontSize: '16px', fontWeight: 'bold', color: '#0f172a' }}>
                🩺 Distribución de Honorarios a Prestadores (Pago #{distPagoId})
              </h3>
              <button
                onClick={() => setModalDistPagoAbierto(false)}
                style={{ background: 'transparent', border: 'none', fontSize: '20px', cursor: 'pointer', color: '#94a3b8' }}
              >
                &times;
              </button>
            </div>

            {cargandoDistPago ? (
              <p style={{ textAlign: 'center', padding: '30px', color: '#64748b', fontSize: '14px' }}>Cargando distribución de honorarios...</p>
            ) : distPagoInfo ? (
              <div>
                <div style={{ background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '10px', padding: '14px', marginBottom: '20px', fontSize: '13px' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
                    <span style={{ color: '#64748b' }}>Importe del Pago:</span>
                    <strong style={{ color: '#0f172a', fontSize: '15px' }}>${distPagoInfo.monto.toLocaleString('es-AR', { minimumFractionDigits: 2 })}</strong>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
                    <span style={{ color: '#64748b' }}>Fecha de Pago:</span>
                    <strong style={{ color: '#0f172a' }}>{distPagoInfo.fecha ? new Date(distPagoInfo.fecha + 'T00:00:00').toLocaleDateString('es-AR') : 'S/D'}</strong>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span style={{ color: '#64748b' }}>Forma de Pago:</span>
                    {(() => {
                      const badge = obtenerBadgeFormaPago(distPagoInfo.forma_pago);
                      return (
                        <span style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '5px',
                          padding: '3px 10px',
                          borderRadius: '6px',
                          fontWeight: 'bold',
                          fontSize: '12px',
                          background: badge.bg,
                          color: badge.color,
                          border: `1px solid ${badge.border}`
                        }}>
                          <span>{badge.icono}</span>
                          <span>{badge.texto}</span>
                        </span>
                      );
                    })()}
                  </div>
                  {distPagoInfo.observacion && !distPagoInfo.observacion.startsWith('Imputado a deuda ID:') && (
                    <div style={{ marginTop: '10px', paddingTop: '8px', borderTop: '1px dashed #cbd5e1', fontSize: '12px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px' }}>
                      <span style={{ color: '#64748b', whiteSpace: 'nowrap' }}>Observación / Detalle:</span>
                      <span style={{ color: '#334155', fontWeight: '500', textAlign: 'right' }}>{distPagoInfo.observacion}</span>
                    </div>
                  )}
                  {distPagoInfo.usuario && (
                    <div style={{ marginTop: '6px', fontSize: '11px', color: '#94a3b8', textAlign: 'right' }}>
                      Registrado por: <strong>{distPagoInfo.usuario}</strong>
                    </div>
                  )}
                </div>

                <h4 style={{ margin: '0 0 10px 0', fontSize: '13px', fontWeight: 'bold', color: '#334155' }}>Detalle de Liquidación por Profesional:</h4>
                {distPagoInfo.lineas.length === 0 ? (
                  <p style={{ fontStyle: 'italic', color: '#64748b', textAlign: 'center', padding: '20px' }}>Este pago no tiene registradas distribuciones a prestadores en movprestadores_motor.</p>
                ) : (
                  <div style={{ border: '1px solid #cbd5e1', borderRadius: '8px', overflow: 'hidden' }}>
                    <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '13px', textAlign: 'left' }}>
                      <thead>
                        <tr style={{ background: '#f1f5f9', color: '#475569', borderBottom: '1px solid #cbd5e1' }}>
                          <th style={{ padding: '10px' }}>Prestador</th>
                          <th style={{ padding: '10px' }}>Concepto</th>
                          <th style={{ padding: '10px', textAlign: 'center' }}>Sesiones Deducidas</th>
                          <th style={{ padding: '10px', textAlign: 'right' }}>Monto Acreditado</th>
                        </tr>
                      </thead>
                      <tbody>
                        {distPagoInfo.lineas.map((l, idx) => (
                          <tr key={idx} style={{ borderBottom: '1px solid #e2e8f0' }}>
                            <td style={{ padding: '10px', fontWeight: '500', color: '#0f172a' }}>{l.nombre_prestador}</td>
                            <td style={{ padding: '10px', color: '#64748b' }}>{l.acuerdo || 'Liquidación'}</td>
                            <td style={{ padding: '10px', textAlign: 'center', fontWeight: 'bold', color: '#0284c7' }}>
                              {l.sesionesDeducidas} {l.sesionesDeducidas === 1 ? 'sesión' : 'sesiones'}
                            </td>
                            <td style={{ padding: '10px', textAlign: 'right', fontWeight: 'bold', color: '#16a34a' }}>
                              ${parsearMoneda(l.haber).toLocaleString('es-AR', { minimumFractionDigits: 2 })}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            ) : (
              <p style={{ textAlign: 'center', padding: '20px', color: '#dc2626' }}>No se pudo recuperar la distribución de este pago.</p>
            )}

            <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: '25px', borderTop: '1px solid #e2e8f0', paddingTop: '15px' }}>
              <button
                type="button"
                onClick={() => setModalDistPagoAbierto(false)}
                style={{ background: '#3b82f6', color: '#fff', border: 'none', padding: '8px 20px', borderRadius: '8px', cursor: 'pointer', fontSize: '13px', fontWeight: '600' }}
              >
                Cerrar
              </button>
            </div>
          </div>
        </div>
      )}

        </div>
      )}

      {/* MODAL DE HISTORIAL DE DEUDA POR ID */}
      {historialDeudaModal && (
        <div style={{ position: 'fixed', top: 0, left: 0, width: '100vw', height: '100vh', background: 'rgba(0,0,0,0.5)', display: 'flex', justifyContent: 'center', alignItems: 'center', zIndex: 999999 }}>
          <div style={{ background: '#fff', borderRadius: '20px', width: '90%', maxWidth: '850px', padding: '25px', boxShadow: '0 20px 25px -5px rgba(0,0,0,0.1)', boxSizing: 'border-box' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '2px solid #0f766e', paddingBottom: '12px', marginBottom: '15px' }}>
              <h3 style={{ margin: 0, color: '#0f766e', fontSize: '18px', fontWeight: '800' }}>
                📊 Historial del ID Deuda: #{historialDeudaModal.idDeuda}
              </h3>
              <button 
                onClick={() => setHistorialDeudaModal(null)} 
                style={{ background: '#f1f5f9', color: '#475569', border: '1px solid #cbd5e1', padding: '8px 15px', borderRadius: '8px', cursor: 'pointer', fontWeight: 'bold', fontSize: '13px' }}
              >
                Cerrar
              </button>
            </div>

            {/* Resumen del Balance de este ID Deuda */}
            {(() => {
              let totalDebe = 0;
              let totalHaber = 0;
              historialDeudaModal.movimientos.forEach(m => {
                const parseVal = (val) => {
                  if (val === null || val === undefined || val === '') return 0;
                  if (typeof val === 'number') return val;
                  const valStr = String(val).trim();
                  if (valStr.includes(',')) {
                    const clean = valStr.replace(/\./g, '').replace(',', '.');
                    const res = parseFloat(clean);
                    return isNaN(res) ? 0 : res;
                  }
                  const res = parseFloat(valStr);
                  return isNaN(res) ? 0 : res;
                };
                totalDebe += parseVal(m.debe);
                totalHaber += parseVal(m.haber);
              });
              const saldoPendiente = totalDebe - totalHaber;

              return (
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '12px', marginBottom: '18px' }}>
                  <div style={{ background: '#f8fafc', padding: '10px 15px', borderRadius: '10px', border: '1px solid #e2e8f0', textAlign: 'center' }}>
                    <span style={{ fontSize: '11px', color: '#64748b', fontWeight: 'bold' }}>TOTAL DEBE</span>
                    <h4 style={{ margin: '4px 0 0 0', color: '#dc2626', fontSize: '16px', fontWeight: '800' }}>
                      ${totalDebe.toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </h4>
                  </div>
                  <div style={{ background: '#f8fafc', padding: '10px 15px', borderRadius: '10px', border: '1px solid #e2e8f0', textAlign: 'center' }}>
                    <span style={{ fontSize: '11px', color: '#64748b', fontWeight: 'bold' }}>TOTAL HABER</span>
                    <h4 style={{ margin: '4px 0 0 0', color: '#16a34a', fontSize: '16px', fontWeight: '800' }}>
                      ${totalHaber.toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </h4>
                  </div>
                  <div style={{ background: saldoPendiente > 0.01 ? '#fef2f2' : '#f0fdf4', padding: '10px 15px', borderRadius: '10px', border: '1px solid', borderColor: saldoPendiente > 0.01 ? '#fecaca' : '#bbf7d0', textAlign: 'center' }}>
                    <span style={{ fontSize: '11px', color: saldoPendiente > 0.01 ? '#b91c1c' : '#15803d', fontWeight: 'bold' }}>SALDO PENDIENTE</span>
                    <h4 style={{ margin: '4px 0 0 0', color: saldoPendiente > 0.01 ? '#dc2626' : '#16a34a', fontSize: '16px', fontWeight: '800' }}>
                      ${saldoPendiente.toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </h4>
                  </div>
                </div>
              );
            })()}

            {/* Listado de movimientos */}
            <div style={{ overflowY: 'auto', maxHeight: '350px', borderRadius: '10px', border: '1px solid #e2e8f0' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: '12px' }}>
                <thead>
                  <tr style={{ background: '#f8fafc', borderBottom: '2px solid #e2e8f0', position: 'sticky', top: 0, zIndex: 10 }}>
                    <th style={{ padding: '10px', color: '#475569', fontWeight: 'bold' }}>Fecha</th>
                    <th style={{ padding: '10px', color: '#475569', fontWeight: 'bold' }}>Tipo</th>
                    <th style={{ padding: '10px', color: '#475569', fontWeight: 'bold' }}>Concepto</th>
                    <th style={{ padding: '10px', color: '#475569', fontWeight: 'bold', textAlign: 'right' }}>Debe (+)</th>
                    <th style={{ padding: '10px', color: '#475569', fontWeight: 'bold', textAlign: 'right' }}>Haber (-)</th>
                    <th style={{ padding: '10px', color: '#475569', fontWeight: 'bold' }}>Usuario</th>
                  </tr>
                </thead>
                <tbody>
                  {historialDeudaModal.movimientos.map((m, index) => {
                    const parseVal = (val) => {
                      if (val === null || val === undefined || val === '') return 0;
                      if (typeof val === 'number') return val;
                      const valStr = String(val).trim();
                      if (valStr.includes(',')) {
                        const clean = valStr.replace(/\./g, '').replace(',', '.');
                        const res = parseFloat(clean);
                        return isNaN(res) ? 0 : res;
                      }
                      const res = parseFloat(valStr);
                      return isNaN(res) ? 0 : res;
                    };
                    const debe = parseVal(m.debe);
                    const haber = parseVal(m.haber);

                    return (
                      <tr key={m.id_movimiento || index} style={{ borderBottom: '1px solid #f1f5f9' }}>
                        <td style={{ padding: '10px', color: '#334155', fontWeight: '500' }}>
                          {(() => {
                            if (!m.fecha_movimiento) return 'S/D';
                            const parts = m.fecha_movimiento.split('T')[0].split('-');
                            return parts.length === 3 ? `${parts[2]}/${parts[1]}/${parts[0]}` : m.fecha_movimiento;
                          })()}
                        </td>
                        <td style={{ padding: '10px' }}>
                          <span style={{ 
                            padding: '2px 6px', 
                            borderRadius: '4px', 
                            fontSize: '10px', 
                            fontWeight: 'bold',
                            background: m.tipo_movimiento?.toUpperCase() === 'CUOTA' ? '#e0f2fe' : m.tipo_movimiento?.toUpperCase() === 'PAGO' ? '#dcfce7' : '#fef3c7',
                            color: m.tipo_movimiento?.toUpperCase() === 'CUOTA' ? '#0369a1' : m.tipo_movimiento?.toUpperCase() === 'PAGO' ? '#15803d' : '#b45309'
                          }}>
                            {m.tipo_movimiento || m.subtipo || 'S/D'}
                          </span>
                        </td>
                        <td style={{ padding: '10px', color: '#475569' }}>
                          {m.concepto || 'S/D'}
                        </td>
                        <td style={{ padding: '10px', textAlign: 'right', fontWeight: '600', color: debe > 0 ? '#dc2626' : '#94a3b8' }}>
                          {debe > 0 ? `$${debe.toLocaleString('es-AR', { minimumFractionDigits: 2 })}` : '-'}
                        </td>
                        <td style={{ padding: '10px', textAlign: 'right', fontWeight: '600', color: haber > 0 ? '#16a34a' : '#94a3b8' }}>
                          {haber > 0 ? `$${haber.toLocaleString('es-AR', { minimumFractionDigits: 2 })}` : '-'}
                        </td>
                        <td style={{ padding: '10px', color: '#64748b' }}>
                          {m.usuario || 'Sistema'}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* MODAL PARA FACTURACIÓN A OBRA SOCIAL */}
      {modalFacturarOS && acuerdoAFacturar && (
        <div style={{
          position: 'fixed',
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          backgroundColor: 'rgba(15, 23, 42, 0.65)',
          display: 'flex',
          justifyContent: 'center',
          alignItems: 'center',
          zIndex: 9999,
          padding: '20px'
        }}>
          <div style={{
            background: '#fff',
            borderRadius: '12px',
            maxWidth: '540px',
            width: '100%',
            padding: '24px',
            boxShadow: '0 20px 25px -5px rgba(0, 0, 0, 0.2), 0 10px 10px -5px rgba(0, 0, 0, 0.04)'
          }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px', borderBottom: '1px solid #e2e8f0', paddingBottom: '12px' }}>
              <div>
                <h3 style={{ margin: 0, fontSize: '18px', color: '#0f172a', display: 'flex', alignItems: 'center', gap: '8px' }}>
                  📄 Facturar a Obra Social
                </h3>
                <p style={{ margin: '4px 0 0 0', fontSize: '12px', color: '#64748b' }}>
                  Paciente: <strong>{pacienteSeleccionado?.nombre_apellido}</strong> | Acuerdo ID: #{acuerdoAFacturar.id_acuerdo}
                </p>
              </div>
              <button
                type="button"
                onClick={() => { setModalFacturarOS(false); setAcuerdoAFacturar(null); }}
                style={{ background: 'transparent', border: 'none', fontSize: '18px', cursor: 'pointer', color: '#64748b' }}
              >
                ✕
              </button>
            </div>

            <form onSubmit={guardarFacturacionOS}>
              <div style={{ background: '#f8fafc', padding: '12px', borderRadius: '8px', marginBottom: '16px', border: '1px solid #e2e8f0' }}>
                <div style={{ fontSize: '13px', color: '#334155' }}>
                  <strong>Prestación:</strong> {acuerdoAFacturar.nombre_prestacion}
                </div>
                <div style={{ fontSize: '12px', color: '#0284c7', marginTop: '4px', display: 'flex', alignItems: 'center', gap: '4px' }}>
                  ℹ️ Este importe se derivará a la <strong>Cuenta Corriente de la Obra Social</strong>. El paciente mantendrá saldo $0.
                </div>
              </div>

              <div style={{ marginBottom: '14px' }}>
                <label style={{ display: 'block', marginBottom: '5px', fontWeight: 'bold', fontSize: '13px', color: '#334155' }}>
                  Obra Social Destino *
                </label>
                <input
                  type="text"
                  list="lista-os-factura"
                  placeholder="Ej: BOREAL, SANCOR SALUD, SUBSIDIO DE SALUD, etc."
                  value={formFacturarOS.obraSocial}
                  onChange={(e) => setFormFacturarOS({ ...formFacturarOS, obraSocial: e.target.value })}
                  style={{ width: '100%', padding: '9px', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '14px', fontWeight: 'bold' }}
                  required
                />
                <datalist id="lista-os-factura">
                  <option value="BOREAL" />
                  <option value="SANCOR SALUD" />
                  <option value="SUBSIDIO DE SALUD" />
                  <option value="OSDE" />
                  <option value="SWISS MEDICAL" />
                  <option value="PREVENCION SALUD" />
                  <option value="MEDIFE" />
                  <option value="PAMI" />
                </datalist>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px', marginBottom: '14px' }}>
                <div>
                  <label style={{ display: 'block', marginBottom: '5px', fontWeight: 'bold', fontSize: '13px', color: '#334155' }}>
                    Monto Facturado ($) *
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    placeholder="Ej: 150000"
                    value={formFacturarOS.monto}
                    onChange={(e) => setFormFacturarOS({ ...formFacturarOS, monto: e.target.value })}
                    style={{ width: '100%', padding: '9px', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '15px', fontWeight: 'bold', color: '#15803d' }}
                    required
                  />
                </div>

                <div>
                  <label style={{ display: 'block', marginBottom: '5px', fontWeight: 'bold', fontSize: '13px', color: '#334155' }}>
                    Fecha de Facturación *
                  </label>
                  <input
                    type="date"
                    value={formFacturarOS.fecha}
                    onChange={(e) => setFormFacturarOS({ ...formFacturarOS, fecha: e.target.value })}
                    style={{ width: '100%', padding: '9px', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '14px' }}
                    required
                  />
                </div>
              </div>

              <div style={{ marginBottom: '14px' }}>
                <label style={{ display: 'block', marginBottom: '5px', fontWeight: 'bold', fontSize: '13px', color: '#334155' }}>
                  N° de Factura / Lote / Liquidación
                </label>
                <input
                  type="text"
                  placeholder="Ej: FAC-0001-00045892 o Lote Sep-2026"
                  value={formFacturarOS.nroFactura}
                  onChange={(e) => setFormFacturarOS({ ...formFacturarOS, nroFactura: e.target.value })}
                  style={{ width: '100%', padding: '9px', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '14px' }}
                />
              </div>

              <div style={{ marginBottom: '16px' }}>
                <label style={{ display: 'block', marginBottom: '5px', fontWeight: 'bold', fontSize: '13px', color: '#334155' }}>
                  Observaciones adicionales
                </label>
                <textarea
                  rows="2"
                  placeholder="Detalles sobre la factura o expediente..."
                  value={formFacturarOS.observaciones}
                  onChange={(e) => setFormFacturarOS({ ...formFacturarOS, observaciones: e.target.value })}
                  style={{ width: '100%', padding: '9px', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '13px' }}
                />
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: '20px' }}>
                <button
                  type="button"
                  onClick={() => { setModalFacturarOS(false); setAcuerdoAFacturar(null); }}
                  disabled={guardandoFacturaOS}
                  style={{
                    padding: '9px 16px',
                    borderRadius: '6px',
                    border: '1px solid #cbd5e1',
                    background: '#f1f5f9',
                    color: '#334155',
                    cursor: 'pointer',
                    fontWeight: 'bold',
                    fontSize: '13px'
                  }}
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={guardandoFacturaOS}
                  style={{
                    padding: '9px 20px',
                    borderRadius: '6px',
                    border: 'none',
                    background: '#059669',
                    color: '#fff',
                    cursor: 'pointer',
                    fontWeight: 'bold',
                    fontSize: '13px',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '6px'
                  }}
                >
                  {guardandoFacturaOS ? 'Guardando...' : 'Confirmar y Enviar a O.S.'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

    </div>
  );
}