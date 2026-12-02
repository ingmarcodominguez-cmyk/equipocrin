import { useEffect, useState, useRef } from 'react'
import { supabase } from './lib/supabase.js'
import Layout from './components/Layout.jsx'
import FormularioPaciente from './components/FormularioPaciente.jsx'
import FormularioAcuerdo from './components/FormularioAcuerdo.jsx'
import FichaPaciente from './components/FichaPaciente.jsx'
import SimuladorMotorMora from './components/SimuladorMotorMora.jsx'
import FichaPrestadores from './components/FichaPrestadores.jsx'
import AsistenciaAuxiliares from './components/AsistenciaAuxiliares.jsx'
import AsistenciaPacientes from './components/AsistenciaPacientes.jsx'
import LiquidacionAuxiliares from './components/LiquidacionAuxiliares.jsx'
import CajaDiaria from './components/CajaDiaria.jsx'
import TareasPendientes from './components/TareasPendientes.jsx'
import EstadosCuenta from './components/EstadosCuenta.jsx'
import ReporteAcuerdosMensuales from './components/ReporteAcuerdosMensuales.jsx'
import AjusteMasivo from './components/AjusteMasivo.jsx'
import ReporteCobranzas from './components/ReporteCobranzas.jsx'
import Presupuesto from './components/Presupuesto.jsx'
import PresupuestoPublico from './components/PresupuestoPublico.jsx'
import PlanillaGastos from './components/PlanillaGastos.jsx'
import BotonPantallaCompleta from './components/BotonPantallaCompleta.jsx'
import CuentasObrasSociales from './components/CuentasObrasSociales.jsx'
import CargaMasivaAcuerdosOS from './components/CargaMasivaAcuerdosOS.jsx'
import ListadoPacientes from './components/ListadoPacientes.jsx'

// Locks para evitar ejecuciones concurrentes de los motores
let motorRecargosLock = false;
let cuotasMensualesLock = false;

const normalizarRol = (r) => {
  if (!r) return '';
  return String(r)
    .trim()
    .toUpperCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
};

function App() {
  const loadedUserIdRef = useRef(null)
  const [session, setSession] = useState(null)
  const [userData, setUserData] = useState(null)
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [cargando, setCargando] = useState(true)
  const [mensajeCarga, setMensajeCarga] = useState('Iniciando sistema...')
  
  const [modoSeleccionado, setModoSeleccionado] = useState(null)
  const [crinAccion, setCrinAccion] = useState(null)
  
  const [listaPacientes, setListaPacientes] = useState([])
  const [busquedaPaciente, setBusquedaPaciente] = useState('')
  const [pacienteSeleccionado, setPacienteSeleccionado] = useState(null)
  const [cargandoPacientes, setCargandoPacientes] = useState(false)

  // Estado para el emulador de fecha global y porcentaje de aumento en interfaz
  const [fechaSimuladaInput, setFechaSimuladaInput] = useState(
    localStorage.getItem('crin_fecha_trabajo_simulada') || new Date().toISOString().split('T')[0]
  )
  const [porcentajeAumentoInput, setPorcentajeAumentoInput] = useState('0')

  // Estados para Modal de Detección de Nuevo Mes y Aumento
  const [modalNuevoMesAbierto, setModalNuevoMesAbierto] = useState(false);
  const [nuevoMesInfo, setNuevoMesInfo] = useState({ periodoInt: 0, nombreMes: '', anio: 0 });
  const [aumentoNuevoMes, setAumentoNuevoMes] = useState('10');
  const [tieneAumentoNuevoMes, setTieneAumentoNuevoMes] = useState(null);
  const [acuerdosCandidatosModal, setAcuerdosCandidatosModal] = useState([]);
  const [totalAcuerdosMensualesModal, setTotalAcuerdosMensualesModal] = useState(0);

  // Estados para buscador por ID
  const [criterioBusquedaId, setCriterioBusquedaId] = useState('')
  const [pacienteBuscado, setPacienteBuscado] = useState(null)
  const [origenFicha, setOrigenFicha] = useState(null)
  const [buscandoId, setBuscandoId] = useState(false)

  // Estados para buscador de ID Deuda
  const [criterioBusquedaDeudaId, setCriterioBusquedaDeudaId] = useState('')
  const [buscandoDeuda, setBuscandoDeuda] = useState(false)
  const [deudaConsultadaData, setDeudaConsultadaData] = useState(null)

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session)
      if (data.session) cargarPerfil(data.session.user.id)
      else setCargando(false)
    })

    const { data: listener } = supabase.auth.onAuthStateChange((_event, session) => {
      setSession(session)
      if (session) cargarPerfil(session.user.id)
      else { 
        setUserData(null)
        setCargando(false)
        setModoSeleccionado(null)
        setCrinAccion(null)
        setPacienteSeleccionado(null) 
      }
    })
    return () => listener.subscription.unsubscribe()
  }, [])

  // Ejecución automática en segundo plano al iniciar sesión para ADMINISTRACIÓN o DIRECCIÓN
  // Ejecución automática en segundo plano al iniciar la app, reanudar o enfocar
  useEffect(() => {
    if (userData && Object.keys(userData).length > 0) {
      const ejecutarSilencioso = () => {
        console.log(`[Motor de Recargos Autónomo] Ejecutando verificación de mora en segundo plano...`);
        const fechaActualTrabajo = obtenerFechaTrabajo();
        if (typeof ejecutarMotorRecargosDB === 'function') {
          ejecutarMotorRecargosDB(fechaActualTrabajo).catch(err => {
            console.error("[Motor Autónomo] Error en verificación de mora:", err);
          });
        }
      };

      // 1. Ejecutar al iniciar la app
      ejecutarSilencioso();

      // 2. Ejecutar al volver a enfocar la ventana o pestaña (útil en móviles al reabrir/desbloquear)
      const handleVisibilityChange = () => {
        if (document.visibilityState === 'visible') {
          console.log("[Motor Autónomo] Pestaña visible, re-ejecutando motor...");
          ejecutarSilencioso();
        }
      };

      const handleFocus = () => {
        console.log("[Motor Autónomo] Ventana enfocada, re-ejecutando motor...");
        ejecutarSilencioso();
      };

      document.addEventListener('visibilitychange', handleVisibilityChange);
      window.addEventListener('focus', handleFocus);

      return () => {
        document.removeEventListener('visibilitychange', handleVisibilityChange);
        window.removeEventListener('focus', handleFocus);
      };
    }
  }, [userData]);

  async function cargarPerfil(userId) {
    if (loadedUserIdRef.current === userId) {
      return;
    }
    setCargando(true)
    setMensajeCarga('Cargando perfil de usuario...')
    try {
      const { data: perfil, error } = await supabase.from('users').select('*').eq('id', userId).single()
      if (error) {
        console.error("Error de Supabase al cargar perfil:", error.message);
        setUserData({});
      } else {
        console.log("Perfil del usuario cargado:", perfil);
        const uData = perfil || {};
        setUserData(uData);
        loadedUserIdRef.current = userId;
        
        // Auto-seleccionar modo 'app' para usuarios no administradores
        const rolNorm = normalizarRol(uData.rol);
        if (rolNorm !== 'ADMINISTRACION' && rolNorm !== 'DIRECCION') {
          setModoSeleccionado('app');
        }
      }
    } catch (err) {
      console.error("Error al cargar perfil:", err);
      setUserData({});
    } finally {
      setCargando(false)
    }
  }

  async function cargarPacientesParaListar() {
    setCargandoPacientes(true)
    const { data, error } = await supabase
      .from('pacientes_motor')
      .select('*')
      .order('nombre_apellido', { ascending: true })
    
    if (error) {
      alert('Error al cargar pacientes: ' + error.message)
    } else {
      setListaPacientes(data || [])
    }
    setCargandoPacientes(false)
  }

  // Obtener fecha de trabajo actual (respeta el emulador)
  function obtenerFechaTrabajo() {
    const fechaSimuladaStr = localStorage.getItem('crin_fecha_trabajo_simulada');
    if (fechaSimuladaStr) {
      return new Date(fechaSimuladaStr + 'T00:00:00');
    }
    return new Date();
  }

  function obtenerSiguientePeriodo(periodo) {
    const anio = Math.floor(periodo / 100);
    const mes = periodo % 100;
    let nuevoMes = mes + 1;
    let nuevoAnio = anio;
    if (nuevoMes > 12) {
      nuevoMes = 1;
      nuevoAnio++;
    }
    return (nuevoAnio * 100) + nuevoMes;
  }

  function parsearImporteAcuerdo(val) {
    const importeStr = String(val || '0').trim();
    if (importeStr.includes(',')) {
      return parseFloat(importeStr.replace(/\./g, '').replace(',', '.')) || 0;
    } else if (importeStr.includes('.')) {
      const partes = importeStr.split('.');
      if (partes.length > 2 || partes[1].length === 3) {
        return parseFloat(importeStr.replace(/\./g, '')) || 0;
      }
      return parseFloat(importeStr) || 0;
    }
    return parseFloat(importeStr) || 0;
  }

  // Evalúa si un acuerdo mensual activo cumple su ciclo de 3 meses de validez en el período (anio, mes)
  function evaluarCumpleTrimestreAcuerdo(acuerdo, anio, mes) {
    const nombresMeses = ["Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio", "Julio", "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre"];
    const rawFecha = acuerdo.fecha_acuerdo || acuerdo.fecha_registro;

    let anioAcuerdo = null;
    let mesAcuerdo = null;
    let diaAcuerdo = 1;

    if (rawFecha && typeof rawFecha === 'string') {
      if (rawFecha.includes('-')) {
        const partes = rawFecha.split('T')[0].split('-');
        if (partes.length >= 2) {
          anioAcuerdo = parseInt(partes[0], 10);
          mesAcuerdo = parseInt(partes[1], 10);
          diaAcuerdo = parseInt(partes[2], 10) || 1;
        }
      } else if (rawFecha.includes('/')) {
        const partes = rawFecha.split('/');
        if (partes.length >= 3) {
          diaAcuerdo = parseInt(partes[0], 10) || 1;
          mesAcuerdo = parseInt(partes[1], 10);
          anioAcuerdo = parseInt(partes[2], 10);
        }
      }
    }

    if (!anioAcuerdo || !mesAcuerdo) {
      const diffDesdeSep = (anio - 2026) * 12 + (mes - 9);
      return {
        correspondeAumento: diffDesdeSep > 0 && diffDesdeSep % 3 === 0,
        mesInicioLabel: 'Histórico (Base Sep 2026)'
      };
    }

    // Regla del día 20: Si inicia después del día 20, su mes computable de inicio es el siguiente
    let mesInicio = mesAcuerdo;
    let anioInicio = anioAcuerdo;
    if (diaAcuerdo > 20) {
      mesInicio++;
      if (mesInicio > 12) {
        mesInicio = 1;
        anioInicio++;
      }
    }

    // Línea de corte general: Acuerdos con inicio computable <= Julio 2026 (Grupo Histórico)
    const esHistorico = (anioInicio < 2026) || (anioInicio === 2026 && mesInicio <= 7);

    if (esHistorico) {
      const diffDesdeSep = (anio - 2026) * 12 + (mes - 9);
      return {
        correspondeAumento: diffDesdeSep > 0 && diffDesdeSep % 3 === 0,
        mesInicioLabel: 'Histórico (Base Sep 2026)'
      };
    } else {
      const diffMeses = (anio - anioInicio) * 12 + (mes - mesInicio);
      return {
        correspondeAumento: diffMeses > 0 && diffMeses % 3 === 0,
        mesInicioLabel: `${nombresMeses[mesInicio - 1]} ${anioInicio}`
      };
    }
  }

  // ⚙️ MOTOR DE GENERACIÓN DE CUOTAS (CON VIGÍA A PRUEBA DE BRECHAS Y CONTROL INDIVIDUAL DE AUMENTOS)
  async function generarCuotasMensualesDB(forzarPrueba = false, aumentosParam = null) {
    if (cuotasMensualesLock) {
      console.log("[Motor de Cuotas] Ya hay una ejecución del motor de cuotas en curso. Omitiendo.");
      return;
    }
    cuotasMensualesLock = true;
    try {
      const fechaTrabajo = obtenerFechaTrabajo();
      const mesActual = fechaTrabajo.getMonth() + 1; 
      const anioActual = fechaTrabajo.getFullYear();
      const periodoActualInt = (anioActual * 100) + mesActual; 

      const nombresMeses = ["Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio", "Julio", "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre"];

      // aumentosParam puede ser un objeto { [id_acuerdo]: porcentaje } desde el modal interactivo, o un número desde el simulador
      const esMapaIndividual = aumentosParam !== null && typeof aumentosParam === 'object';
      const porcentajeGeneralFallback = (!esMapaIndividual && aumentosParam !== null)
        ? (parseFloat(aumentosParam) || 0)
        : (parseFloat(porcentajeAumentoInput) || 0);

      // 1. Consultar al VIGÍA (tabla control_periodos_motor)
      const { data: periodosProcesados, error: errorVigia } = await supabase
        .from('control_periodos_motor')
        .select('periodo_int')
        .order('periodo_int', { ascending: false })
        .limit(1);

      if (errorVigia) {
        throw new Error("Error al consultar el vigía: " + errorVigia.message);
      }

      const ultimoPeriodoProcesado = periodosProcesados && periodosProcesados.length > 0 ? periodosProcesados[0].periodo_int : 0;

      // Determinamos los períodos a generar para cubrir cualquier brecha o acuerdo cargado tardíamente
      const periodosAProcesar = [];
      if (ultimoPeriodoProcesado === 0 || forzarPrueba) {
        periodosAProcesar.push(periodoActualInt);
      } else if (ultimoPeriodoProcesado < periodoActualInt) {
        let aux = obtenerSiguientePeriodo(ultimoPeriodoProcesado);
        while (aux <= periodoActualInt) {
          periodosAProcesar.push(aux);
          aux = obtenerSiguientePeriodo(aux);
        }
      } else {
        // El período ya fue abierto previamente para la masa general, pero incluimos el período actual
        // para asegurar que cualquier acuerdo nuevo o cargado tardíamente genere su cuota faltante.
        periodosAProcesar.push(periodoActualInt);
      }

      // 2. Traer acuerdos activos
      const { data: acuerdosActivos, error: errorAcuerdos } = await supabase
        .from('acuerdos_motor')
        .select('*');

      if (errorAcuerdos) {
        throw new Error("Error al consultar acuerdos_motor: " + errorAcuerdos.message);
      }

      const acuerdosFiltrados = (acuerdosActivos || []).filter(acuerdo => {
        const tipo = (acuerdo.tipo_acuerdo || '').trim().toLowerCase();
        const estado = (acuerdo.estado || '').trim().toLowerCase();
        return tipo === 'mensual' && estado === 'activo';
      });

      if (acuerdosFiltrados.length === 0) {
        return;
      }

      // 3. Obtener mayor id_deuda e id_movimiento existente
      const { data: todosMovimientos, error: errorMovs } = await supabase
        .from('movimientoscuenta_motor')
        .select('id_movimiento, id_deuda')
        .order('id_movimiento', { ascending: false });

      if (errorMovs) {
        throw new Error("Error al consultar movimientoscuenta_motor: " + errorMovs.message);
      }

      let maxIdDeuda = 0;
      let maxIdMovimiento = 0;
      if (todosMovimientos) {
        if (todosMovimientos.length > 0) {
          maxIdMovimiento = parseInt(todosMovimientos[0].id_movimiento, 10) || 0;
        }
        for (const mov of todosMovimientos) {
          const idDeudaNum = parseInt(mov.id_deuda, 10);
          if (!isNaN(idDeudaNum) && idDeudaNum > maxIdDeuda) {
            maxIdDeuda = idDeudaNum;
          }
        }
      }

      // 3b. Obtener cuotas ya generadas para evitar duplicaciones (y permitir actualizar su importe si se re-lanza el período)
      const { data: cuotasExistentes, error: errorCuotas } = await supabase
        .from('movimientoscuenta_motor')
        .select('id_movimiento, id_acuerdo, ciclo_mora, debe')
        .eq('tipo_movimiento', 'cuota')
        .in('ciclo_mora', periodosAProcesar);

      if (errorCuotas) {
        throw new Error("Error al consultar cuotas existentes: " + errorCuotas.message);
      }

      const mapaCuotasExistentes = {};
      (cuotasExistentes || []).forEach(c => {
        mapaCuotasExistentes[`${c.id_acuerdo}_${c.ciclo_mora}`] = c;
      });

      const nuevosMovimientosBulk = [];
      const actualizacionesMovimientosExistentes = [];
      const actualizacionesAcuerdos = [];
      const controlPeriodosBulk = [];

      // Mapeamos los acuerdos filtrados a memoria para llevar registro de sus importes
      const listaAcuerdosEnMemoria = acuerdosFiltrados.map(a => ({
        ...a,
        importeBase: parsearImporteAcuerdo(a.importe_actual || a.monto_cuota_base)
      }));

      // Procesamos cada período faltante cronológicamente
      for (const periodo of periodosAProcesar) {
        const anio = Math.floor(periodo / 100);
        const mes = periodo % 100;
        const nombreMesStr = nombresMeses[mes - 1];

        if (periodo > ultimoPeriodoProcesado) {
          controlPeriodosBulk.push({
            periodo_int: periodo,
            nombre_periodo: `${nombreMesStr} ${anio}`
          });
        }

        for (const acuerdo of listaAcuerdosEnMemoria) {
          const keyCuota = `${acuerdo.id_acuerdo}_${periodo}`;
          const cuotaExistente = mapaCuotasExistentes[keyCuota];

          let nuevoImporte = acuerdo.importeBase;

          // Determinamos si a este acuerdo se le aplica aumento en este período
          if (periodo === periodoActualInt) {
            let pctAplicar = 0;

            if (esMapaIndividual) {
              if (Object.prototype.hasOwnProperty.call(aumentosParam, acuerdo.id_acuerdo)) {
                pctAplicar = parseFloat(aumentosParam[acuerdo.id_acuerdo]) || 0;
              }
            } else if (porcentajeGeneralFallback > 0) {
              const evalTrim = evaluarCumpleTrimestreAcuerdo(acuerdo, anio, mes);
              if (evalTrim.correspondeAumento) {
                pctAplicar = porcentajeGeneralFallback;
              }
            }

            if (pctAplicar > 0) {
              nuevoImporte = Math.round(nuevoImporte * (1 + pctAplicar / 100));
              acuerdo.haAumentado = true;
            }
            acuerdo.importeBase = nuevoImporte;
          }

          if (cuotaExistente) {
            // Si la cuota ya existía en este período y el acuerdo recibió aumento, actualizamos el debe de esa cuota sin tocar su id_deuda
            if (acuerdo.haAumentado && String(cuotaExistente.debe) !== nuevoImporte.toString()) {
              actualizacionesMovimientosExistentes.push(
                supabase
                  .from('movimientoscuenta_motor')
                  .update({ debe: nuevoImporte.toString() })
                  .eq('id_movimiento', cuotaExistente.id_movimiento)
              );
            }
            continue;
          }

          maxIdDeuda++;
          const nuevoIdDeuda = maxIdDeuda.toString();

          maxIdMovimiento++;
          const nuevoIdMovimiento = maxIdMovimiento;

          const diaVencimientoPactado = acuerdo.dia_vencimiento || 10;
          const mesStrPadded = String(mes).padStart(2, '0');
          const diaStrPadded = String(diaVencimientoPactado).padStart(2, '0');
          const fechaVencimientoStr = `${anio}-${mesStrPadded}-${diaStrPadded}`;
          const fechaMovimientoStr = `${anio}-${mesStrPadded}-01`;

          nuevosMovimientosBulk.push({
            id_movimiento: nuevoIdMovimiento,
            id_acuerdo: acuerdo.id_acuerdo,
            id_paciente: acuerdo.id_paciente,
            id_deuda: nuevoIdDeuda,
            tipo_movimiento: 'cuota',
            subtipo: 'cuota_mensual',
            concepto: `Cuota ${nombreMesStr} ${anio}`,
            debe: nuevoImporte.toString(),
            haber: '0',
            ciclo_mora: periodo,
            fecha_movimiento: fechaMovimientoStr,
            fecha_vencimiento: fechaVencimientoStr,
            fecha_cuota_origen: fechaVencimientoStr
          });
        }
      }

      // Si hubo acuerdos con aumento aprobado, actualizamos importe_actual en acuerdos_motor
      for (const acuerdo of listaAcuerdosEnMemoria) {
        if (acuerdo.haAumentado) {
          actualizacionesAcuerdos.push(
            supabase
              .from('acuerdos_motor')
              .update({ importe_actual: acuerdo.importeBase.toString() })
              .eq('id_acuerdo', acuerdo.id_acuerdo)
          );
        }
      }

      // Insertamos los movimientos nuevos generados
      if (nuevosMovimientosBulk.length > 0) {
        const { error: errorBulkInsert } = await supabase
          .from('movimientoscuenta_motor')
          .insert(nuevosMovimientosBulk);

        if (errorBulkInsert) {
          throw new Error("Error al insertar cuotas masivas: " + errorBulkInsert.message);
        }
      }

      // Actualizamos cuotas existentes si hubo relanzamiento con aumento
      if (actualizacionesMovimientosExistentes.length > 0) {
        await Promise.all(actualizacionesMovimientosExistentes);
      }

      // Guardamos la actualización de importes en acuerdos_motor
      if (actualizacionesAcuerdos.length > 0) {
        await Promise.all(actualizacionesAcuerdos);
      }

      // Guardamos el control de períodos procesados usando upsert para evitar errores de duplicado
      if (controlPeriodosBulk.length > 0) {
        const { error: errorControl } = await supabase
          .from('control_periodos_motor')
          .upsert(controlPeriodosBulk, { onConflict: 'periodo_int' });

        if (errorControl) {
          throw new Error("Error al insertar control de períodos: " + errorControl.message);
        }
      }

    } catch (err) {
      console.error("Excepción en generarCuotasMensualesDB:", err);
      const errMsg = String(err.message || err.description || '');
      if (errMsg.includes('JWT issued at future')) {
        alert('⚠️ Desincronización de Hora Detectada\n\nEl reloj de tu computadora está adelantado con respecto a la hora de internet, lo que provoca que los servidores de seguridad de Supabase rechacen la conexión temporalmente ("JWT issued at future").\n\nPara solucionarlo fácil en Windows:\n1. Hacé clic derecho sobre la hora (esquina inferior derecha de la barra de tareas).\n2. Elegí "Ajustar fecha y hora".\n3. Desplázate hacia abajo y hacé clic en el botón "Sincronizar ahora" (bajo "Sincronizar su reloj").\n\nPodés seguir trabajando sin problemas, pero los motores de facturación automática se activarán recién cuando sincronices la hora.');
      } else {
        alert('❌ Error crítico en el motor de cuotas: ' + (err.message || JSON.stringify(err)));
      }
    } finally {
      cuotasMensualesLock = false;
    }
  }

// ⚡ MOTOR DE RECARGOS CORREGIDO (FACTOR MATEMÁTICO EXACTO)
  async function ejecutarMotorRecargosDB(fechaTrabajo) {
    if (motorRecargosLock) {
      console.log("[Motor de Mora] Ya hay una ejecución del motor de recargos en curso. Omitiendo.");
      return;
    }
    motorRecargosLock = true;
    const formatearFechaLocal = (d) => {
      const year = d.getFullYear();
      const month = String(d.getMonth() + 1).padStart(2, '0');
      const day = String(d.getDate()).padStart(2, '0');
      return `${year}-${month}-${day}`;
    };

    const parsePlano = (val) => {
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

    try {
      let movimientos = [];
      let epoch = 0;
      let tieneMas = true;
      while (tieneMas) {
        const { data, error } = await supabase
          .from('movimientoscuenta_motor')
          .select('*')
          .range(epoch * 1000, (epoch + 1) * 1000 - 1)
          .order('id_movimiento', { ascending: true });

        if (error) {
          throw new Error("Error al obtener movimientos para recargos: " + error.message);
        }
        if (!data || data.length === 0) {
          tieneMas = false;
        } else {
          movimientos = [...movimientos, ...data];
          if (data.length < 1000) {
            tieneMas = false;
          } else {
            epoch++;
          }
        }
      }

      if (movimientos.length === 0) return;

      // 1. Traer todos los acuerdos para mapear admite_recargo y estado
      const { data: acuerdosData, error: errorAcuerdos } = await supabase
        .from('acuerdos_motor')
        .select('id_acuerdo, admite_recargo, estado');

      if (errorAcuerdos) {
        throw new Error("Error al obtener acuerdos para recargos: " + errorAcuerdos.message);
      }

      const mapaAcuerdos = {};
      (acuerdosData || []).forEach(ac => {
        mapaAcuerdos[ac.id_acuerdo] = {
          admite_recargo: ac.admite_recargo,
          estado: ac.estado ? ac.estado.trim().toUpperCase() : ''
        };
      });

      const deudasMap = {};
      movimientos.forEach(m => {
        if (!m.id_deuda) return;
        if (!deudasMap[m.id_deuda]) {
          deudasMap[m.id_deuda] = {
            id_deuda: m.id_deuda,
            id_paciente: m.id_paciente,
            id_acuerdo: m.id_acuerdo,
            subtipo: m.subtipo,
            fecha_vencimiento: m.fecha_vencimiento,
            movimientos: []
          };
        }
        deudasMap[m.id_deuda].movimientos.push(m);
      });

      const { data: maxMovData, error: errorMaxMov } = await supabase
        .from('movimientoscuenta_motor')
        .select('id_movimiento')
        .order('id_movimiento', { ascending: false })
        .limit(1);

      if (errorMaxMov) throw errorMaxMov;
      let maxIdMovimiento = (maxMovData && maxMovData[0]?.id_movimiento) ? parseInt(maxMovData[0].id_movimiento, 10) : 0;

      // 1b. Cruzar saldos a favor automáticamente antes de calcular moras
      const deudasPorPaciente = {};
      for (const idDeuda in deudasMap) {
        const d = deudasMap[idDeuda];
        const idPac = d.id_paciente;
        if (!idPac) continue;
        if (!deudasPorPaciente[idPac]) {
          deudasPorPaciente[idPac] = [];
        }
        
        let debeAcum = 0;
        let haberAcum = 0;
        d.movimientos.forEach(m => {
          debeAcum += parsePlano(m.debe);
          haberAcum += parsePlano(m.haber);
        });
        
        deudasPorPaciente[idPac].push({
          id_deuda: d.id_deuda,
          id_acuerdo: d.id_acuerdo || d.movimientos.find(m => m.id_acuerdo)?.id_acuerdo || 0,
          saldoReal: debeAcum - haberAcum,
          deudaObj: d
        });
      }

      const nuevosAjustesBulk = [];
      const fechaStr = formatearFechaLocal(fechaTrabajo);

      for (const idPac in deudasPorPaciente) {
        const listaDeudas = deudasPorPaciente[idPac];
        const creditos = listaDeudas.filter(d => d.saldoReal < -0.01).map(d => ({ ...d, saldoRestante: Math.abs(d.saldoReal) }));
        const debitos = listaDeudas.filter(d => d.saldoReal > 0.01).map(d => ({ ...d, saldoRestante: d.saldoReal }));

        if (creditos.length === 0 || debitos.length === 0) continue;

        for (const cred of creditos) {
          for (const deb of debitos) {
            if (cred.saldoRestante <= 0) break;
            if (deb.saldoRestante <= 0) continue;

            const montoAImputar = Math.min(cred.saldoRestante, deb.saldoRestante);
            if (montoAImputar > 0) {
              maxIdMovimiento++;
              const movDebito = {
                id_movimiento: maxIdMovimiento,
                id_paciente: parseInt(idPac, 10),
                id_acuerdo: cred.id_acuerdo,
                id_deuda: cred.id_deuda,
                fecha_movimiento: fechaStr,
                fecha_cuota_origen: fechaStr,
                fecha_vencimiento: fechaStr,
                tipo_movimiento: 'ajuste',
                subtipo: 'nota_debito',
                concepto: `N.Débito: Imputación automática de saldo a favor a Deuda #${deb.id_deuda}`,
                debe: montoAImputar.toFixed(2),
                haber: '0',
                saldo: '0.00',
                usuario: 'Sistema (Cruce Automático)'
              };

              maxIdMovimiento++;
              const movCredito = {
                id_movimiento: maxIdMovimiento,
                id_paciente: parseInt(idPac, 10),
                id_acuerdo: deb.id_acuerdo,
                id_deuda: deb.id_deuda,
                fecha_movimiento: fechaStr,
                fecha_cuota_origen: fechaStr,
                fecha_vencimiento: fechaStr,
                tipo_movimiento: 'ajuste',
                subtipo: 'nota_credito',
                concepto: `N.Crédito: Imputación automática de saldo a favor desde Deuda #${cred.id_deuda}`,
                debe: '0',
                haber: montoAImputar.toFixed(2),
                saldo: '0.00',
                usuario: 'Sistema (Cruce Automático)'
              };

              nuevosAjustesBulk.push(movDebito, movCredito);

              cred.deudaObj.movimientos.push(movDebito);
              deb.deudaObj.movimientos.push(movCredito);

              cred.saldoRestante -= montoAImputar;
              deb.saldoRestante -= montoAImputar;
            }
          }
        }
      }

      if (nuevosAjustesBulk.length > 0) {
        const { error: errorInsertAjustes } = await supabase
          .from('movimientoscuenta_motor')
          .insert(nuevosAjustesBulk);

        if (errorInsertAjustes) {
          console.error("Error al insertar cruces de saldo automáticos:", errorInsertAjustes.message);
        } else {
          console.log(`[Cruce de Saldos Autónomo] Se aplicaron ${nuevosAjustesBulk.length} movimientos de cruce con éxito.`);
        }
      }

      const nuevosRecargosBulk = [];

      for (const idDeuda in deudasMap) {
        const deuda = deudasMap[idDeuda];

        const cuotaBase = deuda.movimientos.find(m => (m.subtipo || '').toUpperCase() === 'CUOTA_MENSUAL');
        if (!cuotaBase) continue;

        // Verificar si la cuenta/acuerdo admite recargo y está activo
        const idAcuerdo = deuda.id_acuerdo || cuotaBase.id_acuerdo;
        if (idAcuerdo) {
          const acInfo = mapaAcuerdos[idAcuerdo];
          if (acInfo) {
            if (acInfo.admite_recargo && String(acInfo.admite_recargo).toUpperCase() === 'NO') {
              continue;
            }
            if (acInfo.estado === 'RESCINDIDO' || acInfo.estado === 'FINALIZADO') {
              continue;
            }
          }
        }

        if (!deuda.fecha_vencimiento) continue;
        const [anioVenc, mesVenc, diaVenc] = deuda.fecha_vencimiento.split('-').map(Number);
        const fechaVencObj = new Date(anioVenc, mesVenc - 1, diaVenc);

        const diffTiempo = fechaTrabajo.getTime() - fechaVencObj.getTime();
        const diasAtrasoTotal = Math.floor(diffTiempo / (1000 * 60 * 60 * 24));

        if (diasAtrasoTotal <= 0) continue;

        // Calcular el escalón máximo de recargo que ya posee esta deuda
        const escalonesAplicados = deuda.movimientos
          .filter(m => {
            const sub = (m.subtipo || '').toUpperCase();
            return sub.startsWith('RECARGO_') || sub === 'RECARGO_MORA' || (m.concepto || '').toUpperCase().includes('RECARGO');
          })
          .map(m => {
            const sub = (m.subtipo || '').toUpperCase();
            const conc = (m.concepto || '').toUpperCase();
            if (sub === 'RECARGO_MORA' || conc.includes('RECARGO')) {
              if (conc.includes('(2)') || conc.includes('ESCALÓN (2)')) return 2;
              if (conc.includes('(3)') || conc.includes('ESCALÓN (3)')) return 3;
              if (conc.includes('(4)') || conc.includes('ESCALÓN (4)')) return 4;
              if (conc.includes('(5)') || conc.includes('ESCALÓN (5)')) return 5;
              if (conc.includes('10%') || conc.includes('MORA')) return 1;
              return parseInt(m.escalon_mora || '1', 10);
            }
            const match = sub.match(/RECARGO_(\d+)/);
            return match ? parseInt(match[1], 10) : parseInt(m.escalon_mora || '0', 10);
          })
          .filter(e => !isNaN(e) && e > 0);

        const maxEscalon = escalonesAplicados.length > 0 ? Math.max(...escalonesAplicados) : 0;

        let fechaUltimoRecargo = null;
        const movimientosRecargos = deuda.movimientos.filter(m => {
          const sub = (m.subtipo || '').toUpperCase();
          const conc = (m.concepto || '').toUpperCase();
          return sub.startsWith('RECARGO') || conc.includes('RECARGO');
        });
        if (movimientosRecargos.length > 0) {
          movimientosRecargos.sort((a, b) => {
            const dateA = new Date((a.fecha_movimiento || '2000-01-01') + 'T00:00:00');
            const dateB = new Date((b.fecha_movimiento || '2000-01-01') + 'T00:00:00');
            return dateB - dateA;
          });
          fechaUltimoRecargo = movimientosRecargos[0].fecha_movimiento;
        }

        // Si ya se aplicó un recargo hoy para esta deuda, evitamos duplicados en el mismo día
        if (fechaUltimoRecargo === formatearFechaLocal(fechaTrabajo)) {
          continue;
        }

        const recargosAAplicar = [];
        let startNro = 0;
        let countNew = 0;

        if (maxEscalon === 0) {
          if (diasAtrasoTotal >= 1) {
            startNro = 1;
            const expectedTotal = 1 + Math.floor((diasAtrasoTotal - 1) / 10);
            countNew = Math.min(5, expectedTotal);
          }
        } else if (maxEscalon < 5) {
          if (fechaUltimoRecargo) {
            const dateUltimo = new Date(fechaUltimoRecargo + 'T00:00:00');
            const diasDesdeUltimo = Math.floor((fechaTrabajo.getTime() - dateUltimo.getTime()) / (1000 * 60 * 60 * 24));
            if (diasDesdeUltimo >= 10) {
              startNro = maxEscalon + 1;
              countNew = Math.min(5 - maxEscalon, Math.floor(diasDesdeUltimo / 10));
            }
          } else {
            startNro = maxEscalon + 1;
            const expectedTotal = 1 + Math.floor((diasAtrasoTotal - 1) / 10);
            const expectedTotalCapped = Math.min(5, expectedTotal);
            if (expectedTotalCapped > maxEscalon) {
              countNew = expectedTotalCapped - maxEscalon;
            }
          }
        }

        if (countNew <= 0) continue;

        let listaSimulada = [...deuda.movimientos];
        const importeCuotaBase = parsePlano(cuotaBase.debe);

        for (let idx = 0; idx < countNew; idx++) {
          const nroRecargo = startNro + idx;
          const porcentaje = (nroRecargo === 1) ? 0.10 : 0.05;
          const label = (nroRecargo === 1) ? 'Recargo por mora (10%)' : `Recargo por mora escalón (${nroRecargo})`;

          let debeSim = listaSimulada.reduce((acc, m) => acc + parsePlano(m.debe), 0);
          let haberSim = listaSimulada.reduce((acc, m) => acc + parsePlano(m.haber), 0);
          let saldoAcumuladoActual = debeSim - haberSim;

          if (saldoAcumuladoActual <= 0) break;

          let baseCalculo = saldoAcumuladoActual;
          const montoRecargo = Math.round((baseCalculo * porcentaje) * 100) / 100;
          maxIdMovimiento++;

          const fechaStr = formatearFechaLocal(fechaTrabajo);

          const nuevoRecargoItem = {
            id_movimiento: maxIdMovimiento,
            id_acuerdo: deuda.id_acuerdo,
            id_paciente: deuda.id_paciente,
            id_deuda: deuda.id_deuda,
            tipo_movimiento: 'deuda',
            subtipo: 'RECARGO_MORA',
            concepto: label,
            debe: montoRecargo.toString(),
            haber: '0',
            saldo: '0.00',
            fecha_movimiento: fechaStr,
            fecha_vencimiento: deuda.fecha_vencimiento,
            escalon_mora: String(nroRecargo)
          };

          nuevosRecargosBulk.push(nuevoRecargoItem);
          listaSimulada.push(nuevoRecargoItem);
        }
      }

      if (nuevosRecargosBulk.length > 0) {
        const { error: errorInsertRecargos } = await supabase
          .from('movimientoscuenta_motor')
          .insert(nuevosRecargosBulk);

        if (errorInsertRecargos) {
          console.error("Error al insertar recargos:", errorInsertRecargos.message);
        } else {
          console.log(`[Motor de Mora] Se insertaron ${nuevosRecargosBulk.length} recargos correctamente.`);
        }
      }

    } catch (err) {
      console.error("Error crítico en ejecutarMotorRecargosDB:", err);
    } finally {
      motorRecargosLock = false;
    }
  }

  // 🚀 FUNCIÓN MAESTRA CON MENSAJES DE PROGRESO Y BLOQUEO VISUAL
  const handleAccesoSistemaCrin = async () => {
    const rolNorm = normalizarRol(userData?.rol);
    if (rolNorm !== 'ADMINISTRACION' && rolNorm !== 'DIRECCION') {
      alert("Acceso denegado. No posee los permisos requeridos.");
      return;
    }

    try {
      const fechaActualTrabajo = obtenerFechaTrabajo();
      const mesActual = fechaActualTrabajo.getMonth() + 1; 
      const anioActual = fechaActualTrabajo.getFullYear();
      const periodoActualInt = (anioActual * 100) + mesActual; 

      // 1. Consultar al VIGÍA (tabla control_periodos_motor)
      const { data: periodosProcesados, error: errorVigia } = await supabase
        .from('control_periodos_motor')
        .select('periodo_int')
        .order('periodo_int', { ascending: false })
        .limit(1);

      if (errorVigia) throw errorVigia;

      const ultimoPeriodoProcesado = periodosProcesados && periodosProcesados.length > 0 ? periodosProcesados[0].periodo_int : 0;

      // 2. Si detecta cambio de mes y las cuotas aún no fueron procesadas, desplegar listado de acuerdos que cumplen sus 3 meses
      if (ultimoPeriodoProcesado < periodoActualInt) {
        setCargando(true);
        setMensajeCarga('Verificando acuerdos que cumplen su ciclo trimestral de 3 meses...');

        const [
          { data: acuerdosActivos, error: errAc },
          { data: pacientesData, error: errPac },
          { data: prestacionesData, error: errPres }
        ] = await Promise.all([
          supabase.from('acuerdos_motor').select('*'),
          supabase.from('pacientes_motor').select('id_paciente, nombre_apellido'),
          supabase.from('prestaciones_motor').select('id_prestacion, nombre_prestacion')
        ]);

        if (errAc) throw errAc;
        if (errPac) throw errPac;
        if (errPres) throw errPres;

        const mapPacientes = {};
        (pacientesData || []).forEach(p => {
          mapPacientes[String(p.id_paciente)] = p.nombre_apellido;
        });

        const mapPrestaciones = {};
        (prestacionesData || []).forEach(pr => {
          mapPrestaciones[String(pr.id_prestacion)] = pr.nombre_prestacion;
        });

        const mensualesActivos = (acuerdosActivos || []).filter(acuerdo => {
          const tipo = (acuerdo.tipo_acuerdo || '').trim().toLowerCase();
          const estado = (acuerdo.estado || '').trim().toLowerCase();
          return tipo === 'mensual' && estado === 'activo';
        });

        const candidatos = [];
        for (const ac of mensualesActivos) {
          const evalTrim = evaluarCumpleTrimestreAcuerdo(ac, anioActual, mesActual);
          if (evalTrim.correspondeAumento) {
            candidatos.push({
              id_acuerdo: ac.id_acuerdo,
              id_paciente: ac.id_paciente,
              nombre_paciente: mapPacientes[String(ac.id_paciente)] || `Paciente #${ac.id_paciente}`,
              nombre_prestacion: mapPrestaciones[String(ac.id_prestacion)] || `Prestación #${ac.id_prestacion}`,
              fecha_acuerdo: ac.fecha_acuerdo || 'S/D',
              mesInicioLabel: evalTrim.mesInicioLabel,
              importeActual: parsearImporteAcuerdo(ac.importe_actual || ac.monto_cuota_base),
              seleccionado: true,
              porcentaje: '10'
            });
          }
        }

        candidatos.sort((a, b) => a.nombre_paciente.localeCompare(b.nombre_paciente));

        const nombresMeses = ["Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio", "Julio", "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre"];
        setNuevoMesInfo({
          periodoInt: periodoActualInt,
          nombreMes: nombresMeses[mesActual - 1],
          anio: anioActual
        });
        setTotalAcuerdosMensualesModal(mensualesActivos.length);
        setAcuerdosCandidatosModal(candidatos);
        setAumentoNuevoMes('10');
        setCargando(false);
        setModalNuevoMesAbierto(true);
        return;
      }

      // 3. Si el mes ya fue procesado, "sigue de largo"
      setCargando(true);
      setMensajeCarga('Verificando y aplicando recargos por mora...');
      if (typeof ejecutarMotorRecargosDB === 'function') {
        await ejecutarMotorRecargosDB(fechaActualTrabajo);
      }

      setMensajeCarga('¡Todo listo! Abriendo Sistema Crin...');
      await new Promise(resolve => setTimeout(resolve, 600));

      setModoSeleccionado('crin');
    } catch (error) {
      console.error("Error al iniciar Sistema Crin:", error);
      alert("Hubo un error al verificar el período: " + (error.message || JSON.stringify(error)));
    } finally {
      setCargando(false);
      setMensajeCarga('Cargando...');
    }
  };

  const confirmarGeneracionNuevoMes = async () => {
    const mapaAumentos = {};
    let cantidadConAumento = 0;
    acuerdosCandidatosModal.forEach(item => {
      const pctNum = item.seleccionado ? (parseFloat(item.porcentaje) || 0) : 0;
      if (pctNum > 0) {
        mapaAumentos[item.id_acuerdo] = pctNum;
        cantidadConAumento++;
      } else {
        mapaAumentos[item.id_acuerdo] = 0;
      }
    });

    setModalNuevoMesAbierto(false);
    setCargando(true);
    setMensajeCarga(
      `Procesando cuotas de ${nuevoMesInfo.nombreMes} (${cantidadConAumento} acuerdo${cantidadConAumento === 1 ? '' : 's'} con actualización trimestral)...`
    );
    try {
      const fechaActualTrabajo = obtenerFechaTrabajo();
      await generarCuotasMensualesDB(false, mapaAumentos);

      setMensajeCarga('Calculando y aplicando recargos por mora...');
      if (typeof ejecutarMotorRecargosDB === 'function') {
        await ejecutarMotorRecargosDB(fechaActualTrabajo);
      }

      setMensajeCarga('¡Todo listo! Abriendo Sistema Crin...');
      await new Promise(resolve => setTimeout(resolve, 600));

      setModoSeleccionado('crin');
    } catch (error) {
      console.error("Error al generar cuotas del nuevo período:", error);
      alert("Hubo un error al generar las cuotas: " + (error.message || JSON.stringify(error)));
    } finally {
      setCargando(false);
      setMensajeCarga('Cargando...');
    }
  };

  async function login() {
    setCargando(true);
    setMensajeCarga('Iniciando sesión...');
    const { error } = await supabase.auth.signInWithPassword({ email, password })
    if (error) {
      setCargando(false);
      alert('Login incorrecto: ' + error.message);
    }
  }

  async function logout() {
    loadedUserIdRef.current = null;
    await supabase.auth.signOut()
    setModoSeleccionado(null)
    setCrinAccion(null)
    setPacienteSeleccionado(null)
    window.location.reload()
  }

  async function handleBuscarPacientePorId() {
    const inputVal = criterioBusquedaId.trim();
    if (!inputVal) {
      alert("Por favor, ingresá un ID de Paciente o un ID de Acuerdo.");
      return;
    }

    const idNum = parseInt(inputVal, 10);
    if (isNaN(idNum)) {
      alert("El ID ingresado debe ser un número válido.");
      return;
    }

    setBuscandoId(true);
    try {
      // 1. Intentar buscar en pacientes_motor por id_paciente
      const { data: paciente, error: errorPac } = await supabase
        .from('pacientes_motor')
        .select('*')
        .eq('id_paciente', idNum)
        .maybeSingle();

      if (errorPac) throw errorPac;

      if (paciente) {
        setPacienteBuscado(paciente);
        setCrinAccion('FICHA_PACIENTE');
        setCriterioBusquedaId('');
        return;
      }

      // 2. Si no se encuentra, intentar buscar en acuerdos_motor por id_acuerdo
      const { data: acuerdo, error: errorAc } = await supabase
        .from('acuerdos_motor')
        .select('id_paciente')
        .eq('id_acuerdo', idNum)
        .maybeSingle();

      if (errorAc) throw errorAc;

      if (acuerdo) {
        // Encontró el acuerdo, buscar ahora el paciente correspondiente
        const { data: pacienteDelAcuerdo, error: errorPacAc } = await supabase
          .from('pacientes_motor')
          .select('*')
          .eq('id_paciente', acuerdo.id_paciente)
          .maybeSingle();

        if (errorPacAc) throw errorPacAc;

        if (pacienteDelAcuerdo) {
          setPacienteBuscado(pacienteDelAcuerdo);
          setCrinAccion('FICHA_PACIENTE');
          setCriterioBusquedaId('');
          return;
        }
      }

      alert("No se encontró ningún paciente con ese ID de Paciente ni asociado a ese ID de Acuerdo.");
    } catch (err) {
      console.error("Error al buscar por ID:", err);
      alert("Ocurrió un error al realizar la búsqueda: " + err.message);
    } finally {
      setBuscandoId(false);
    }
  }

  async function handleBuscarDeudaPorId() {
    const inputVal = criterioBusquedaDeudaId.trim();
    if (!inputVal) {
      alert("Por favor, ingresá un ID de Deuda.");
      return;
    }

    const idDeudaNum = parseInt(inputVal, 10);
    if (isNaN(idDeudaNum)) {
      alert("El ID de Deuda debe ser un número válido.");
      return;
    }

    setBuscandoDeuda(true);
    try {
      // 1. Buscar todos los movimientos en movimientoscuenta_motor con ese id_deuda
      const { data: movimientos, error: errorMov } = await supabase
        .from('movimientoscuenta_motor')
        .select('*')
        .eq('id_deuda', idDeudaNum)
        .order('id_movimiento', { ascending: true });

      if (errorMov) throw errorMov;

      if (!movimientos || movimientos.length === 0) {
        alert("No se encontró ningún movimiento asociado al ID Deuda " + idDeudaNum);
        setBuscandoDeuda(false);
        return;
      }

      // 2. Obtener los datos del paciente (de cualquiera de los movimientos)
      const idPaciente = movimientos[0].id_paciente;
      const { data: paciente, error: errorPac } = await supabase
        .from('pacientes_motor')
        .select('*')
        .eq('id_paciente', idPaciente)
        .maybeSingle();

      if (errorPac) throw errorPac;

      // 3. Obtener datos del acuerdo
      const idAcuerdo = movimientos[0].id_acuerdo;
      let prestacionNombre = 'S/D';
      if (idAcuerdo) {
        const { data: acuerdo, error: errorAc } = await supabase
          .from('acuerdos_motor')
          .select('id_prestacion')
          .eq('id_acuerdo', idAcuerdo)
          .maybeSingle();

        if (!errorAc && acuerdo && acuerdo.id_prestacion) {
          const { data: prestacion } = await supabase
            .from('prestaciones_motor')
            .select('nombre_prestacion')
            .eq('id_prestacion', acuerdo.id_prestacion)
            .maybeSingle();
          
          if (prestacion) {
            prestacionNombre = prestacion.nombre_prestacion;
          }
        }
      }

      setDeudaConsultadaData({
        idDeuda: idDeudaNum,
        paciente: paciente || { nombre_apellido: 'Desconocido' },
        prestacionNombre,
        movimientos
      });
      setCrinAccion('CONSULTA_DEUDA');
      setCriterioBusquedaDeudaId('');
    } catch (err) {
      console.error("Error al buscar ID Deuda:", err);
      alert("Ocurrió un error: " + err.message);
    } finally {
      setBuscandoDeuda(false);
    }
  }

  const actualizarMoraYCuotas = async () => {
    console.log("[Motor Autónomo] Iniciando actualización manual de cuotas y moras...");
    const fechaActualTrabajo = obtenerFechaTrabajo();
    await generarCuotasMensualesDB(false);
    if (typeof ejecutarMotorRecargosDB === 'function') {
      await ejecutarMotorRecargosDB(fechaActualTrabajo);
    }
    console.log("[Motor Autónomo] Actualización completada.");
  };

  // Detectar si es una vista pública de presupuesto
  const searchParams = new URLSearchParams(window.location.search);
  const publicPresupuestoId = searchParams.get('presupuesto');

  if (publicPresupuestoId) {
    return <PresupuestoPublico id={publicPresupuestoId} />;
  }

  if (cargando) {
    return (
      <div style={{ backgroundColor: '#000', minHeight: '100vh', color: '#fff', display: 'flex', flexDirection: 'column', justifyContent: 'center', alignItems: 'center', fontFamily: 'sans-serif', gap: '20px' }}>
        <div style={{ width: '50px', height: '50px', border: '5px solid #333', borderTop: '5px solid #00f2ff', borderRadius: '50%', animation: 'spin 1s linear infinite' }}></div>
        <div style={{ textAlign: 'center' }}>
          <h3 style={{ color: '#00f2ff', margin: '0 0 10px 0' }}>Trabajando en el Sistema...</h3>
          <p style={{ color: '#aaa', fontSize: '14px', margin: 0 }}>{mensajeCarga}</p>
        </div>
        <style>{`
          @keyframes spin {
            0% { transform: rotate(0deg); }
            100% { transform: rotate(360deg); }
          }
        `}</style>
      </div>
    );
  }

  if (session && !userData) {
    return <div style={{ padding: 20 }}>Cargando perfil...</div>
  }

  if (!session) {
    return (
      <div style={{ padding: 20, maxWidth: '400px', margin: '80px auto', fontFamily: 'sans-serif' }}>
        <h1 style={{ color: '#2c3e50' }}>CRIN</h1>
        <input type="email" placeholder="Email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="off" style={{ width: '100%', padding: '10px', marginBottom: '15px', borderRadius: '6px', border: '1px solid #ccc' }} />
        <input type="password" placeholder="Password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" style={{ width: '100%', padding: '10px', marginBottom: '20px', borderRadius: '6px', border: '1px solid #ccc' }} />
        <button onClick={login} style={{ width: '100%', padding: '12px', background: '#2c3e50', color: '#fff', border: 'none', borderRadius: '6px', cursor: 'pointer', fontWeight: 'bold' }}>Ingresar</button>
      </div>
    )
  }

  if (!modoSeleccionado) {
    return (
      <div style={{ backgroundColor: '#000', minHeight: '100vh', color: '#fff', display: 'flex', flexDirection: 'column', justifyContent: 'center', alignItems: 'center', fontFamily: 'sans-serif' }}>
        <div style={{ maxWidth: '420px', width: '100%', padding: '20px', textAlign: 'center' }}>
          <h2>Hola, {userData?.nombre || 'Usuario'}</h2>
          <p style={{ color: '#aaa', marginBottom: '25px' }}>Seleccioná a dónde deseas ingresar:</p>
          
          <div style={{ display: 'grid', gap: '15px' }}>
            <button 
              onClick={() => setModoSeleccionado('app')} 
              style={{ padding: '15px', background: '#111', color: '#fff', border: '1px solid #333', borderRadius: '10px', cursor: 'pointer', fontWeight: 'bold' }}
            >
              🚀 Continuar con la App
            </button>
            
            {(normalizarRol(userData?.rol) === 'ADMINISTRACION' || normalizarRol(userData?.rol) === 'DIRECCION') && (
              <button 
                onClick={handleAccesoSistemaCrin} 
                disabled={cargando}
                style={{ padding: '15px', background: '#111', color: '#fff', border: '1px solid #00f2ff', borderRadius: '10px', cursor: cargando ? 'not-allowed' : 'pointer', fontWeight: 'bold', opacity: cargando ? 0.5 : 1 }}
              >
                {cargando ? '⌛ Procesando...' : '💻 Acceder a Sistema Crin'}
              </button>
            )}
          </div>

          {/* PANEL EMULADOR DE FECHA & MOTOR */}
          {(normalizarRol(userData?.rol) === 'ADMINISTRACION' || normalizarRol(userData?.rol) === 'DIRECCION') && (
            <div style={{ marginTop: '25px', padding: '15px', background: '#1a1a1a', border: '1px dashed #00f2ff', borderRadius: '10px', width: '100%', textAlign: 'left', boxSizing: 'border-box' }}>
              <p style={{ color: '#00f2ff', fontSize: '13px', margin: '0 0 8px 0', fontWeight: 'bold' }}>🛠️ Simulador de Fecha y Facturación</p>
              
              <label style={{ fontSize: '11px', color: '#aaa', display: 'block', marginBottom: '3px' }}>Fecha de Trabajo del Sistema:</label>
              <div style={{ display: 'flex', gap: '8px', marginBottom: '10px' }}>
                <input 
                  type="date" 
                  value={fechaSimuladaInput}
                  onChange={(e) => setFechaSimuladaInput(e.target.value)}
                  style={{ flex: 1, padding: '6px', borderRadius: '5px', background: '#222', color: '#fff', border: '1px solid #444', fontSize: '13px' }}
                />
                 <button 
                  onClick={async () => {
                    localStorage.setItem('crin_fecha_trabajo_simulada', fechaSimuladaInput);
                    setCargando(true);
                    setMensajeCarga('Aplicando fecha simulada y calculando recargos...');
                    try {
                      const d = new Date(fechaSimuladaInput + 'T00:00:00');
                      await generarCuotasMensualesDB(false);
                      if (typeof ejecutarMotorRecargosDB === 'function') {
                        await ejecutarMotorRecargosDB(d);
                      }
                      window.location.reload();
                    } catch (err) {
                      console.error("Error al fijar fecha y ejecutar mora:", err);
                      window.location.reload();
                    }
                  }}
                  style={{ padding: '6px 12px', background: '#00f2ff', color: '#000', border: 'none', borderRadius: '5px', fontWeight: 'bold', cursor: 'pointer', fontSize: '12px' }}
                >
                  Fijar
                </button>
              </div>

              <label style={{ fontSize: '11px', color: '#aaa', display: 'block', marginBottom: '3px' }}>% de Aumento Opcional para el Ciclo:</label>
              <input 
                type="number" 
                value={porcentajeAumentoInput}
                onChange={(e) => setPorcentajeAumentoInput(e.target.value)}
                placeholder="Ej: 10"
                style={{ width: '100%', padding: '6px', borderRadius: '5px', background: '#222', color: '#fff', border: '1px solid #444', fontSize: '13px', marginBottom: '12px', boxSizing: 'border-box' }}
              />

              <button 
                onClick={() => {
                  localStorage.removeItem('crin_fecha_trabajo_simulada');
                  setFechaSimuladaInput(new Date().toISOString().split('T')[0]);
                  setPorcentajeAumentoInput('0');
                  alert('Simulación reseteada a fecha real.');
                }}
                style={{ background: 'none', border: 'none', color: '#ff6b6b', fontSize: '11px', cursor: 'pointer', textDecoration: 'underline', width: '100%', textAlign: 'center' }}
              >
                Restablecer fecha real
              </button>
            </div>
          )}

          <div style={{ marginTop: '20px' }}>
            <BotonPantallaCompleta style={{ width: '100%', justifyContent: 'center', padding: '10px' }} />
          </div>

          <button onClick={logout} style={{ marginTop: '15px', background: 'none', color: '#ff4444', border: '1px solid #ff4444', padding: '10px', width: '100%', cursor: 'pointer', borderRadius: '5px' }}>
            Cerrar Sesión
          </button>
        </div>

        {/* MODAL INTERACTIVO: DETECCIÓN DE CAMBIO DE MES Y LISTADO DE ACUERDOS QUE CUMPLEN 3 MESES */}
        {modalNuevoMesAbierto && (
          <div style={{
            position: 'fixed',
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            backgroundColor: 'rgba(0,0,0,0.85)',
            display: 'flex',
            justifyContent: 'center',
            alignItems: 'center',
            zIndex: 99999,
            padding: '20px'
          }}>
            <div style={{
              background: '#ffffff',
              color: '#1e293b',
              borderRadius: '20px',
              maxWidth: '880px',
              width: '100%',
              maxHeight: '90vh',
              display: 'flex',
              flexDirection: 'column',
              padding: '26px 28px',
              boxShadow: '0 25px 50px -12px rgba(0,0,0,0.5)',
              fontFamily: 'Segoe UI, system-ui, sans-serif',
              border: '1px solid #e2e8f0'
            }}>
              {/* Encabezado */}
              <div style={{ display: 'flex', alignItems: 'center', gap: '14px', borderBottom: '1px solid #e2e8f0', paddingBottom: '16px', marginBottom: '16px' }}>
                <div style={{ fontSize: '40px', lineHeight: 1 }}>🗓️</div>
                <div style={{ textAlign: 'left', flex: 1 }}>
                  <h3 style={{ margin: '0 0 4px 0', fontSize: '21px', color: '#0f172a', fontWeight: '800' }}>
                    Inicio de Período: {nuevoMesInfo.nombreMes} {nuevoMesInfo.anio}
                  </h3>
                  <p style={{ margin: 0, fontSize: '13.5px', color: '#475569' }}>
                    Se encontraron <strong>{acuerdosCandidatosModal.length} acuerdo{acuerdosCandidatosModal.length === 1 ? '' : 's'}</strong> que cumplen sus <strong>3 meses de validez</strong> este mes (de un total de {totalAcuerdosMensualesModal} acuerdos mensuales activos).
                  </p>
                </div>
              </div>

              {acuerdosCandidatosModal.length === 0 ? (
                <div style={{ background: '#f8fafc', padding: '24px', borderRadius: '12px', border: '1px solid #e2e8f0', marginBottom: '20px', textAlign: 'center' }}>
                  <p style={{ margin: 0, fontSize: '14.5px', color: '#334155', fontWeight: '600' }}>
                    ✅ Ningún acuerdo mensual cumple su ciclo de 3 meses en {nuevoMesInfo.nombreMes} {nuevoMesInfo.anio}.
                  </p>
                  <p style={{ margin: '6px 0 0 0', fontSize: '13px', color: '#64748b' }}>
                    Todos los acuerdos activos ({totalAcuerdosMensualesModal}) se generarán manteniendo su valor actual vigente.
                  </p>
                </div>
              ) : (
                <>
                  {/* Barra de control rápido */}
                  <div style={{
                    display: 'flex',
                    flexWrap: 'wrap',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: '12px',
                    background: '#f0f9ff',
                    border: '1px solid #bae6fd',
                    borderRadius: '10px',
                    padding: '10px 14px',
                    marginBottom: '12px'
                  }}>
                    <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '13px', fontWeight: '700', color: '#0369a1', cursor: 'pointer' }}>
                      <input
                        type="checkbox"
                        checked={acuerdosCandidatosModal.length > 0 && acuerdosCandidatosModal.every(a => a.seleccionado)}
                        onChange={(e) => {
                          const checked = e.target.checked;
                          setAcuerdosCandidatosModal(prev => prev.map(item => ({
                            ...item,
                            seleccionado: checked,
                            porcentaje: checked && (parseFloat(item.porcentaje) || 0) <= 0 ? (aumentoNuevoMes || '10') : item.porcentaje
                          })));
                        }}
                        style={{ width: '16px', height: '16px', cursor: 'pointer' }}
                      />
                      Marcar / Desmarcar todos ({acuerdosCandidatosModal.filter(a => a.seleccionado && (parseFloat(a.porcentaje) || 0) > 0).length} de {acuerdosCandidatosModal.length} con aumento)
                    </label>

                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                      <span style={{ fontSize: '12.5px', fontWeight: '600', color: '#0f172a' }}>% general para tildados:</span>
                      <input
                        type="number"
                        step="any"
                        min="0"
                        value={aumentoNuevoMes}
                        onChange={(e) => setAumentoNuevoMes(e.target.value)}
                        style={{
                          width: '68px',
                          padding: '5px 8px',
                          borderRadius: '6px',
                          border: '1px solid #0284c7',
                          fontWeight: 'bold',
                          fontSize: '13px',
                          textAlign: 'center',
                          color: '#0f172a',
                          background: '#fff'
                        }}
                      />
                      <span style={{ fontWeight: 'bold', color: '#0369a1', fontSize: '13px' }}>%</span>
                      <button
                        type="button"
                        onClick={() => {
                          const pctVal = aumentoNuevoMes || '0';
                          setAcuerdosCandidatosModal(prev => prev.map(item =>
                            item.seleccionado ? { ...item, porcentaje: pctVal } : item
                          ));
                        }}
                        style={{
                          padding: '5px 10px',
                          borderRadius: '6px',
                          border: 'none',
                          background: '#0284c7',
                          color: '#fff',
                          fontWeight: 'bold',
                          fontSize: '12px',
                          cursor: 'pointer'
                        }}
                      >
                        Aplicar a tildados
                      </button>
                    </div>
                  </div>

                  {/* Tabla de acuerdos que cumplen 3 meses */}
                  <div style={{ overflowY: 'auto', flex: 1, border: '1px solid #cbd5e1', borderRadius: '10px', marginBottom: '12px' }}>
                    <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '13px', textAlign: 'left' }}>
                      <thead>
                        <tr style={{ background: '#f1f5f9', color: '#334155', borderBottom: '2px solid #cbd5e1', position: 'sticky', top: 0, zIndex: 2 }}>
                          <th style={{ padding: '10px', width: '44px', textAlign: 'center' }}>Aplicar</th>
                          <th style={{ padding: '10px' }}>Paciente / Prestación</th>
                          <th style={{ padding: '10px', textAlign: 'center' }}>Inicio Ciclo</th>
                          <th style={{ padding: '10px', textAlign: 'right' }}>Valor Actual</th>
                          <th style={{ padding: '10px', width: '115px', textAlign: 'center' }}>% Aumento</th>
                          <th style={{ padding: '10px', textAlign: 'right' }}>Nuevo Valor</th>
                        </tr>
                      </thead>
                      <tbody>
                        {acuerdosCandidatosModal.map((item, idx) => {
                          const pctNum = item.seleccionado ? (parseFloat(item.porcentaje) || 0) : 0;
                          const recibeAumento = item.seleccionado && pctNum > 0;
                          const nuevoValor = recibeAumento
                            ? Math.round(item.importeActual * (1 + pctNum / 100))
                            : item.importeActual;
                          const diferencia = nuevoValor - item.importeActual;

                          return (
                            <tr
                              key={item.id_acuerdo}
                              style={{
                                borderBottom: '1px solid #e2e8f0',
                                background: recibeAumento ? (idx % 2 === 0 ? '#ffffff' : '#f8fafc') : '#f1f5f9',
                                opacity: item.seleccionado ? 1 : 0.65
                              }}
                            >
                              <td style={{ padding: '10px', textAlign: 'center' }}>
                                <input
                                  type="checkbox"
                                  checked={item.seleccionado}
                                  onChange={(e) => {
                                    const checked = e.target.checked;
                                    setAcuerdosCandidatosModal(prev => prev.map(row =>
                                      row.id_acuerdo === item.id_acuerdo
                                        ? {
                                            ...row,
                                            seleccionado: checked,
                                            porcentaje: checked && (parseFloat(row.porcentaje) || 0) <= 0 ? (aumentoNuevoMes || '10') : row.porcentaje
                                          }
                                        : row
                                    ));
                                  }}
                                  style={{ width: '17px', height: '17px', cursor: 'pointer' }}
                                />
                              </td>
                              <td style={{ padding: '10px' }}>
                                <div style={{ fontWeight: '700', color: '#0f172a', fontSize: '13.5px' }}>
                                  {item.nombre_paciente}
                                </div>
                                <div style={{ fontSize: '11.5px', color: '#64748b' }}>
                                  {item.nombre_prestacion} • Acuerdo #{item.id_acuerdo} ({item.fecha_acuerdo})
                                </div>
                              </td>
                              <td style={{ padding: '10px', textAlign: 'center' }}>
                                <span style={{
                                  display: 'inline-block',
                                  padding: '3px 8px',
                                  borderRadius: '6px',
                                  fontSize: '11px',
                                  fontWeight: '700',
                                  background: '#e0f2fe',
                                  color: '#0369a1'
                                }}>
                                  {item.mesInicioLabel}
                                </span>
                              </td>
                              <td style={{ padding: '10px', textAlign: 'right', fontWeight: '600', color: '#475569' }}>
                                ${item.importeActual.toLocaleString('es-AR')}
                              </td>
                              <td style={{ padding: '10px', textAlign: 'center' }}>
                                <div style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                                  <input
                                    type="number"
                                    step="any"
                                    min="0"
                                    value={item.seleccionado ? item.porcentaje : '0'}
                                    onChange={(e) => {
                                      const val = e.target.value;
                                      const numVal = parseFloat(val) || 0;
                                      setAcuerdosCandidatosModal(prev => prev.map(row =>
                                        row.id_acuerdo === item.id_acuerdo
                                          ? {
                                              ...row,
                                              porcentaje: val,
                                              seleccionado: numVal > 0 ? true : row.seleccionado
                                            }
                                          : row
                                      ));
                                    }}
                                    style={{
                                      width: '64px',
                                      padding: '6px 8px',
                                      borderRadius: '6px',
                                      border: recibeAumento ? '2px solid #0284c7' : '1px solid #cbd5e1',
                                      fontWeight: 'bold',
                                      fontSize: '13.5px',
                                      textAlign: 'center',
                                      color: recibeAumento ? '#0f172a' : '#64748b',
                                      background: '#fff'
                                    }}
                                  />
                                  <span style={{ fontWeight: '700', color: '#475569' }}>%</span>
                                </div>
                              </td>
                              <td style={{ padding: '10px', textAlign: 'right' }}>
                                <div style={{
                                  fontWeight: '800',
                                  fontSize: '14px',
                                  color: recibeAumento ? '#15803d' : '#64748b'
                                }}>
                                  ${nuevoValor.toLocaleString('es-AR')}
                                </div>
                                <div style={{ fontSize: '11px', color: recibeAumento ? '#16a34a' : '#94a3b8', fontWeight: '600' }}>
                                  {recibeAumento ? `+$${diferencia.toLocaleString('es-AR')} (+${pctNum}%)` : 'Sin aumento (0%)'}
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>

                  <p style={{ margin: '0 0 16px 0', fontSize: '12px', color: '#64748b', textAlign: 'left' }}>
                    💡 Los acuerdos destildados o con <strong>0%</strong> mantendrán su importe actual. Los restantes <strong>{Math.max(0, totalAcuerdosMensualesModal - acuerdosCandidatosModal.length)} acuerdos activos</strong> que aún están dentro de sus 3 meses de validez tampoco tendrán aumento.
                  </p>
                </>
              )}

              {/* Botones de acción */}
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '12px', borderTop: '1px solid #e2e8f0', paddingTop: '14px' }}>
                <button
                  type="button"
                  onClick={() => setModalNuevoMesAbierto(false)}
                  style={{
                    padding: '10px 18px',
                    borderRadius: '8px',
                    border: '1px solid #cbd5e1',
                    background: '#ffffff',
                    color: '#64748b',
                    cursor: 'pointer',
                    fontWeight: '600',
                    fontSize: '13px'
                  }}
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  onClick={() => confirmarGeneracionNuevoMes()}
                  style={{
                    padding: '10px 22px',
                    borderRadius: '8px',
                    border: 'none',
                    background: '#0284c7',
                    color: '#ffffff',
                    cursor: 'pointer',
                    fontWeight: 'bold',
                    fontSize: '13.5px',
                    boxShadow: '0 4px 6px -1px rgba(0,0,0,0.1)'
                  }}
                >
                  ✅ Confirmar y Procesar {nuevoMesInfo.nombreMes} ({acuerdosCandidatosModal.filter(a => a.seleccionado && (parseFloat(a.porcentaje) || 0) > 0).length} con aumento)
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    )
  }

  if (modoSeleccionado === 'crin') {
    const handleAccionClick = async (accion) => {
      setCrinAccion(accion)
      setBusquedaPaciente('')
      setPacienteSeleccionado(null) 
      if (['EDITAR_PACIENTE', 'NUEVO_ACUERDO'].includes(accion)) {
        await cargarPacientesParaListar()
      }
    }

    return (
      <div style={{ backgroundColor: '#f0f4f8', minHeight: '100vh', color: '#333333', padding: '16px 20px', fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif', display: 'flex', flexDirection: 'column', alignItems: 'center', boxSizing: 'border-box' }}>
        <style>{`
          .buscadores-grid-crin {
            display: grid;
            grid-template-columns: repeat(2, minmax(0, 1fr));
            gap: 14px;
            width: 100%;
          }
          .menu-grid-crin {
            display: grid;
            grid-template-columns: repeat(4, minmax(0, 1fr));
            row-gap: 18px;
            column-gap: 12px;
            width: 100%;
          }
          @media (max-width: 960px) {
            .buscadores-grid-crin {
              grid-template-columns: 1fr;
            }
            .menu-grid-crin {
              grid-template-columns: repeat(2, minmax(0, 1fr));
              row-gap: 14px;
              column-gap: 10px;
            }
          }
          @media (max-width: 520px) {
            .menu-grid-crin {
              grid-template-columns: 1fr;
              row-gap: 12px;
            }
          }
        `}</style>
        
        <div style={{ width: '100%', maxWidth: '1240px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '14px' }}>
          <div style={{ display: 'flex', gap: '10px', alignItems: 'center' }}>
            <button 
              onClick={() => { 
                if (pacienteSeleccionado) {
                  setPacienteSeleccionado(null)
                } else if (crinAccion === 'FICHA_PACIENTE' && origenFicha) {
                  setCrinAccion(origenFicha)
                  setOrigenFicha(null)
                  setPacienteBuscado(null)
                } else if (crinAccion) {
                  setCrinAccion(null)
                  setListaPacientes([])
                } else {
                  setModoSeleccionado(null)
                }
              }} 
              style={{ background: '#ffffff', color: '#4a5568', border: '1px solid #cbd5e0', padding: '10px 18px', borderRadius: '10px', cursor: 'pointer', fontWeight: '600', boxShadow: '0 2px 5px rgba(0,0,0,0.05)', transition: 'all 0.2s' }}
            >
              ← Volver
            </button>
            <BotonPantallaCompleta style={{ padding: '9px 14px', borderRadius: '10px' }} />
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: '4px' }}>
            <h2 style={{ margin: 0, fontSize: '24px', color: '#1a365d', fontWeight: '800', letterSpacing: '0.5px' }}>✨ Sistema Crin</h2>
            <div style={{ fontSize: '12px', color: '#4a5568', background: '#edf2f7', padding: '4px 10px', borderRadius: '8px', display: 'flex', gap: '8px', alignItems: 'center', border: '1px solid #e2e8f0' }}>
              <span>📅 Fecha de Trabajo: <strong>{(() => {
                const d = obtenerFechaTrabajo();
                const day = String(d.getDate()).padStart(2, '0');
                const month = String(d.getMonth() + 1).padStart(2, '0');
                const year = d.getFullYear();
                return `${day}/${month}/${year}`;
              })()}</strong></span>
              {localStorage.getItem('crin_fecha_trabajo_simulada') && (
                <button 
                  onClick={() => {
                    localStorage.removeItem('crin_fecha_trabajo_simulada');
                    window.location.reload();
                  }}
                  style={{ background: 'none', border: 'none', color: '#e53e3e', cursor: 'pointer', textDecoration: 'underline', padding: 0, fontSize: '11px', fontWeight: 'bold' }}
                >
                  (Restablecer fecha real)
                </button>
              )}
            </div>
          </div>
        </div>

        {crinAccion === 'NUEVO_PACIENTE' && (
          <div style={{ width: '100%', maxWidth: '900px' }}>
            <FormularioPaciente onVolver={() => setCrinAccion(null)} />
          </div>
        )}

        {crinAccion === 'EDITAR_PACIENTE' && !pacienteSeleccionado && (
          <div style={{ width: '100%', maxWidth: '600px', background: '#ffffff', padding: '30px', borderRadius: '20px', border: '1px solid #e2e8f0', boxShadow: '0 10px 25px rgba(0,0,0,0.08)' }}>
            <h3 style={{ marginTop: 0, color: '#2b6cb0', fontSize: '20px', marginBottom: '15px' }}>🔍 Seleccioná el paciente a editar</h3>
            <input 
              type="text" 
              placeholder="Buscar por nombre o DNI..." 
              value={busquedaPaciente}
              onChange={(e) => setBusquedaPaciente(e.target.value)}
              style={{ width: '100%', padding: '12px', marginBottom: '20px', borderRadius: '10px', border: '1px solid #cbd5e1', fontSize: '15px', outline: 'none' }}
            />
            {cargandoPacientes ? (
              <p style={{ textAlign: 'center', color: '#666' }}>Cargando pacientes...</p>
            ) : (
              <div style={{ maxHeight: '350px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '10px' }}>
                {listaPacientes
                  .filter(p => 
                    (p.nombre_apellido && p.nombre_apellido.toLowerCase().includes(busquedaPaciente.toLowerCase())) ||
                    (p.dni && p.dni.includes(busquedaPaciente))
                  )
                  .map((paciente) => (
                    <div 
                      key={paciente.id || paciente.id_paciente}
                      onClick={() => setPacienteSeleccionado(paciente)}
                      style={{ padding: '14px 18px', background: '#f7fafc', border: '1px solid #e2e8f0', borderRadius: '12px', cursor: 'pointer', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}
                    >
                      <span style={{ fontWeight: '600', color: '#2d3748' }}>👤 {paciente.nombre_apellido}</span>
                      <span style={{ fontSize: '13px', color: '#718096', background: '#edf2f7', padding: '4px 8px', borderRadius: '6px' }}>DNI: {paciente.dni || 'S/D'}</span>
                    </div>
                  ))}
              </div>
            )}
          </div>
        )}

        {crinAccion === 'EDITAR_PACIENTE' && pacienteSeleccionado && (
          <div style={{ width: '100%', maxWidth: '900px' }}>
            <FormularioPaciente 
              pacienteAEditar={pacienteSeleccionado}
              onVolver={() => { setPacienteSeleccionado(null); setCrinAccion(null); }} 
            />
          </div>
        )}

        {crinAccion === 'NUEVO_ACUERDO' && !pacienteSeleccionado && (
          <div style={{ width: '100%', maxWidth: '600px', background: '#ffffff', padding: '30px', borderRadius: '20px', border: '1px solid #e2e8f0', boxShadow: '0 10px 25px rgba(0,0,0,0.08)' }}>
            <h3 style={{ marginTop: 0, color: '#22543d', fontSize: '20px', marginBottom: '15px' }}>🤝 Seleccioná el paciente para el Nuevo Acuerdo</h3>
            <div style={{ marginBottom: '18px', background: '#ecfdf5', border: '1.5px solid #a7f3d0', padding: '12px 16px', borderRadius: '12px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px' }}>
              <div>
                <strong style={{ fontSize: '13px', color: '#065f46', display: 'block' }}>¿Carga de Obra Social a varios pacientes?</strong>
                <span style={{ fontSize: '12px', color: '#047857' }}>Asigná el acuerdo masivamente sin costo para el paciente.</span>
              </div>
              <button
                type="button"
                onClick={() => setCrinAccion('ACUERDOS_MASIVOS_OS')}
                style={{
                  background: '#059669',
                  color: '#fff',
                  border: 'none',
                  padding: '8px 14px',
                  borderRadius: '8px',
                  fontWeight: '800',
                  fontSize: '12px',
                  cursor: 'pointer',
                  whiteSpace: 'nowrap',
                  boxShadow: '0 2px 4px rgba(5,150,105,0.2)'
                }}
              >
                ⚡ Carga Masiva O.S.
              </button>
            </div>
            <input 
              type="text" 
              placeholder="Buscar por nombre o DNI..." 
              value={busquedaPaciente}
              onChange={(e) => setBusquedaPaciente(e.target.value)}
              style={{ width: '100%', padding: '12px', marginBottom: '20px', borderRadius: '10px', border: '1px solid #cbd5e1', fontSize: '15px', outline: 'none' }}
            />
            {cargandoPacientes ? (
              <p style={{ textAlign: 'center', color: '#666' }}>Cargando pacientes...</p>
            ) : (
              <div style={{ maxHeight: '350px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '10px' }}>
                {listaPacientes
                  .filter(p => 
                    (p.nombre_apellido && p.nombre_apellido.toLowerCase().includes(busquedaPaciente.toLowerCase())) ||
                    (p.dni && p.dni.includes(busquedaPaciente))
                  )
                  .map((paciente) => (
                    <div 
                      key={paciente.id || paciente.id_paciente}
                      onClick={() => setPacienteSeleccionado(paciente)}
                      style={{ padding: '14px 18px', background: '#f7fafc', border: '1px solid #e2e8f0', borderRadius: '12px', cursor: 'pointer', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}
                    >
                      <span style={{ fontWeight: '600', color: '#2d3748' }}>👤 {paciente.nombre_apellido}</span>
                      <span style={{ fontSize: '13px', color: '#718096', background: '#edf2f7', padding: '4px 8px', borderRadius: '6px' }}>DNI: {paciente.dni || 'S/D'}</span>
                    </div>
                  ))}
              </div>
            )}
          </div>
        )}

        {crinAccion === 'NUEVO_ACUERDO' && pacienteSeleccionado && (
          <div style={{ width: '100%', maxWidth: '900px' }}>
            <FormularioAcuerdo 
              paciente={pacienteSeleccionado} 
              onVolver={() => { setPacienteSeleccionado(null); setCrinAccion(null); }} 
            />
          </div>
        )}

        {crinAccion === 'LISTADO_PACIENTES' && (
          <div style={{ width: '100%', maxWidth: '1240px' }}>
            <ListadoPacientes 
              onVolver={() => setCrinAccion(null)} 
              onAbrirFicha={(paciente) => {
                setPacienteBuscado(paciente);
                setOrigenFicha('LISTADO_PACIENTES');
                setCrinAccion('FICHA_PACIENTE');
              }}
            />
          </div>
        )}

        {crinAccion === 'FICHA_PACIENTE' && (
          <div style={{ width: '100%', maxWidth: '1200px' }}>
             <FichaPaciente 
               onVolver={() => { 
                 if (origenFicha) {
                  setCrinAccion(origenFicha);
                   setOrigenFicha(null);
                   setPacienteBuscado(null);
                 } else {
                   setCrinAccion(null); 
                   setPacienteBuscado(null); 
                 }
               }} 
               usuario={userData?.nombre || session?.user?.email || 'Usuario'} 
               pacientePreseleccionado={pacienteBuscado}
             />
          </div>
        )}

        {crinAccion === 'FICHA_PRESTADORES' && (
          <div style={{ width: '100%', maxWidth: '950px' }}>
             <FichaPrestadores 
               onVolver={() => setCrinAccion(null)} 
               usuario={userData?.nombre || session?.user?.email || 'Usuario'} 
               userEmail={session?.user?.email}
             />
          </div>
        )}

        {crinAccion === 'ASISTENCIA_AUXILIARES' && (
          <div style={{ width: '100%', maxWidth: '950px' }}>
             <AsistenciaAuxiliares 
               onVolver={() => setCrinAccion(null)} 
               usuario={userData?.nombre || session?.user?.email || 'Usuario'} 
             />
          </div>
        )}

        {crinAccion === 'ASISTENCIA_PACIENTES' && (
          <div style={{ width: '100%', maxWidth: '950px' }}>
             <AsistenciaPacientes 
               onVolver={() => setCrinAccion(null)} 
               usuario={userData?.nombre || session?.user?.email || 'Usuario'} 
             />
          </div>
        )}

        {crinAccion === 'LIQUIDACION_AUXILIARES' && (
          <div style={{ width: '100%', maxWidth: '950px' }}>
             <LiquidacionAuxiliares 
               onVolver={() => setCrinAccion(null)} 
               usuario={userData?.nombre || session?.user?.email || 'Usuario'} 
             />
          </div>
        )}

        {crinAccion === 'CAJA_DIARIA' && (
          <div style={{ width: '100%', maxWidth: '950px' }}>
             <CajaDiaria 
               onVolver={() => setCrinAccion(null)} 
               usuario={userData?.nombre || session?.user?.email || 'Usuario'} 
             />
          </div>
        )}

        {crinAccion === 'TAREAS_PENDIENTES' && (
          <div style={{ width: '100%', maxWidth: '1050px' }}>
            <TareasPendientes
              onVolver={() => setCrinAccion(null)}
              onAbrirFicha={(paciente) => {
                setPacienteBuscado(paciente);
                setOrigenFicha('TAREAS_PENDIENTES');
                setCrinAccion('FICHA_PACIENTE');
              }}
            />
          </div>
        )}

        {crinAccion === 'SIMULADOR_MORA' && (
          <div style={{ width: '100%', maxWidth: '900px' }}>
            <SimuladorMotorMora />
          </div>
        )}

        {crinAccion === 'ESTADO_FINANCIERO' && (
          <div style={{ width: '100%', maxWidth: '1100px' }}>
            <EstadosCuenta 
              onVolver={() => setCrinAccion(null)} 
              actualizarMoraYCuotas={actualizarMoraYCuotas} 
              esAdminOrDir={true} 
            />
          </div>
        )}

        {crinAccion === 'ACUERDOS_MENSUALES' && (
          <div style={{ width: '100%', maxWidth: '1200px' }}>
            <ReporteAcuerdosMensuales onVolver={() => setCrinAccion(null)} />
          </div>
        )}

        {crinAccion === 'AJUSTE_MASIVO' && (
          <div style={{ width: '100%', maxWidth: '1200px' }}>
            <AjusteMasivo 
              onVolver={() => setCrinAccion(null)} 
              usuario={userData?.nombre || session?.user?.email || 'Usuario'} 
            />
          </div>
        )}

        {crinAccion === 'REPORTE_COBRANZAS' && (
          <div style={{ width: '100%', maxWidth: '1200px' }}>
            <ReporteCobranzas 
              onVolver={() => setCrinAccion(null)} 
              usuario={userData?.nombre || session?.user?.email || 'Usuario'} 
            />
          </div>
        )}

        {crinAccion === 'PRESUPUESTO' && (
          <div style={{ width: '100%', maxWidth: '1200px' }}>
            <Presupuesto onVolver={() => setCrinAccion(null)} />
          </div>
        )}

        {crinAccion === 'PLANILLA_EXPENSAS' && (
          <div style={{ width: '100%', maxWidth: '1200px' }}>
            <PlanillaGastos onVolver={() => setCrinAccion(null)} usuario={userData?.nombre || session?.user?.email || 'Usuario'} />
          </div>
        )}

        {crinAccion === 'ACUERDOS_MASIVOS_OS' && (
          <div style={{ width: '100%', maxWidth: '1100px' }}>
            <CargaMasivaAcuerdosOS
              onVolver={() => setCrinAccion(null)}
              usuario={{ nombre: userData?.nombre || session?.user?.email || 'Usuario' }}
              onExito={() => {}}
            />
          </div>
        )}

        {crinAccion === 'CUENTAS_OBRAS_SOCIALES' && (
          <div style={{ width: '100%', maxWidth: '1400px' }}>
            <CuentasObrasSociales 
              onVolver={() => setCrinAccion(null)} 
              usuario={userData?.nombre || session?.user?.email || 'Usuario'} 
              onAbrirFicha={(paciente) => {
                setPacienteBuscado(paciente);
                setOrigenFicha('CUENTAS_OBRAS_SOCIALES');
                setCrinAccion('FICHA_PACIENTE');
              }}
            />
          </div>
        )}

        {crinAccion === 'CONSULTA_DEUDA' && deudaConsultadaData && (
          <div style={{ width: '100%', maxWidth: '950px', background: '#ffffff', padding: '30px', borderRadius: '20px', border: '1px solid #e2e8f0', boxShadow: '0 10px 25px rgba(0,0,0,0.08)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '2px solid #0f766e', paddingBottom: '15px', marginBottom: '20px' }}>
              <div>
                <h3 style={{ margin: 0, color: '#0f766e', fontSize: '22px', fontWeight: '800' }}>
                  📊 Historial del ID Deuda: #{deudaConsultadaData.idDeuda}
                </h3>
                <p style={{ margin: '5px 0 0 0', color: '#4a5568', fontSize: '15px' }}>
                  Paciente: <strong>{deudaConsultadaData.paciente.nombre_apellido}</strong> (DNI: {deudaConsultadaData.paciente.dni || 'S/D'}) | Prestación: <strong>{deudaConsultadaData.prestacionNombre}</strong>
                </p>
              </div>
              <button 
                onClick={() => setCrinAccion(null)} 
                style={{ background: '#f1f5f9', color: '#475569', border: '1px solid #cbd5e1', padding: '10px 18px', borderRadius: '10px', cursor: 'pointer', fontWeight: 'bold' }}
              >
                Cerrar
              </button>
            </div>

            {(() => {
              let totalDebe = 0;
              let totalHaber = 0;
              deudaConsultadaData.movimientos.forEach(m => {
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
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '15px', marginBottom: '25px' }}>
                  <div style={{ background: '#f8fafc', padding: '15px', borderRadius: '12px', border: '1px solid #e2e8f0', textAlign: 'center' }}>
                    <span style={{ fontSize: '12px', color: '#64748b', fontWeight: 'bold' }}>TOTAL DEBE (DEBITADO)</span>
                    <h2 style={{ margin: '5px 0 0 0', color: '#dc2626', fontSize: '20px', fontWeight: '800' }}>
                      ${totalDebe.toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </h2>
                  </div>
                  <div style={{ background: '#f8fafc', padding: '15px', borderRadius: '12px', border: '1px solid #e2e8f0', textAlign: 'center' }}>
                    <span style={{ fontSize: '12px', color: '#64748b', fontWeight: 'bold' }}>TOTAL HABER (ABONADO)</span>
                    <h2 style={{ margin: '5px 0 0 0', color: '#16a34a', fontSize: '20px', fontWeight: '800' }}>
                      ${totalHaber.toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </h2>
                  </div>
                  <div style={{ background: saldoPendiente > 0.01 ? '#fef2f2' : '#f0fdf4', padding: '15px', borderRadius: '12px', border: '1px solid', borderColor: saldoPendiente > 0.01 ? '#fecaca' : '#bbf7d0', textAlign: 'center' }}>
                    <span style={{ fontSize: '12px', color: saldoPendiente > 0.01 ? '#b91c1c' : '#15803d', fontWeight: 'bold' }}>SALDO PENDIENTE</span>
                    <h2 style={{ margin: '5px 0 0 0', color: saldoPendiente > 0.01 ? '#dc2626' : '#16a34a', fontSize: '20px', fontWeight: '800' }}>
                      ${saldoPendiente.toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </h2>
                  </div>
                </div>
              );
            })()}

            <div style={{ overflowX: 'auto', borderRadius: '12px', border: '1px solid #e2e8f0' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left' }}>
                <thead>
                  <tr style={{ background: '#f8fafc', borderBottom: '2px solid #e2e8f0' }}>
                    <th style={{ padding: '12px 10px', fontSize: '13px', color: '#475569', fontWeight: 'bold' }}>Fecha</th>
                    <th style={{ padding: '12px 10px', fontSize: '13px', color: '#475569', fontWeight: 'bold' }}>Tipo</th>
                    <th style={{ padding: '12px 10px', fontSize: '13px', color: '#475569', fontWeight: 'bold' }}>Concepto</th>
                    <th style={{ padding: '12px 10px', fontSize: '13px', color: '#475569', fontWeight: 'bold', textAlign: 'right' }}>Debe (+)</th>
                    <th style={{ padding: '12px 10px', fontSize: '13px', color: '#475569', fontWeight: 'bold', textAlign: 'right' }}>Haber (-)</th>
                    <th style={{ padding: '12px 10px', fontSize: '13px', color: '#475569', fontWeight: 'bold' }}>Usuario</th>
                  </tr>
                </thead>
                <tbody>
                  {deudaConsultadaData.movimientos.map((m, index) => {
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
                        <td style={{ padding: '12px 10px', fontSize: '13px', color: '#334155', fontWeight: '500' }}>
                          {(() => {
                            if (!m.fecha_movimiento) return 'S/D';
                            const parts = m.fecha_movimiento.split('T')[0].split('-');
                            return parts.length === 3 ? `${parts[2]}/${parts[1]}/${parts[0]}` : m.fecha_movimiento;
                          })()}
                        </td>
                        <td style={{ padding: '12px 10px' }}>
                          <span style={{ 
                            padding: '2px 8px', 
                            borderRadius: '4px', 
                            fontSize: '11px', 
                            fontWeight: 'bold',
                            background: m.tipo_movimiento?.toUpperCase() === 'CUOTA' ? '#e0f2fe' : m.tipo_movimiento?.toUpperCase() === 'PAGO' ? '#dcfce7' : '#fef3c7',
                            color: m.tipo_movimiento?.toUpperCase() === 'CUOTA' ? '#0369a1' : m.tipo_movimiento?.toUpperCase() === 'PAGO' ? '#15803d' : '#b45309'
                          }}>
                            {m.tipo_movimiento || m.subtipo || 'S/D'}
                          </span>
                        </td>
                        <td style={{ padding: '12px 10px', fontSize: '13px', color: '#475569' }}>
                          {m.concepto || 'S/D'}
                        </td>
                        <td style={{ padding: '12px 10px', fontSize: '13px', textAlign: 'right', fontWeight: '600', color: debe > 0 ? '#dc2626' : '#94a3b8' }}>
                          {debe > 0 ? `$${debe.toLocaleString('es-AR', { minimumFractionDigits: 2 })}` : '-'}
                        </td>
                        <td style={{ padding: '12px 10px', fontSize: '13px', textAlign: 'right', fontWeight: '600', color: haber > 0 ? '#16a34a' : '#94a3b8' }}>
                          {haber > 0 ? `$${haber.toLocaleString('es-AR', { minimumFractionDigits: 2 })}` : '-'}
                        </td>
                        <td style={{ padding: '12px 10px', fontSize: '12px', color: '#64748b' }}>
                          {m.usuario || 'Sistema'}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {!crinAccion && (
          <div style={{ 
            width: '100%', 
            maxWidth: '1240px', 
            display: 'flex', 
            flexDirection: 'column', 
            gap: '18px', 
            boxSizing: 'border-box'
          }}>
            {/* Buscadores Superiores: Uno a la par del otro */}
            <div className="buscadores-grid-crin">
              {/* Buscador de Paciente por ID */}
              <div style={{ 
                background: '#ffffff', 
                padding: '12px 16px', 
                borderRadius: '14px', 
                boxShadow: '0 2px 8px rgba(0,0,0,0.04)', 
                border: '1px solid #e2e8f0',
                display: 'flex',
                flexDirection: 'column',
                gap: '8px',
                boxSizing: 'border-box'
              }}>
                <h3 style={{ margin: 0, fontSize: '13px', color: '#1e3a8a', fontWeight: '800', display: 'flex', alignItems: 'center', gap: '6px' }}>
                  🔍 Buscar Paciente por ID Paciente o ID Acuerdo
                </h3>
                <div style={{ display: 'flex', gap: '8px' }}>
                  <input 
                    type="text" 
                    placeholder="Ej: ID Paciente '225' o ID Acuerdo '610'..." 
                    value={criterioBusquedaId}
                    onChange={(e) => setCriterioBusquedaId(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') handleBuscarPacientePorId();
                    }}
                    style={{ 
                      flex: 1, 
                      padding: '8px 12px', 
                      borderRadius: '8px', 
                      border: '1px solid #cbd5e1', 
                      fontSize: '13px', 
                      outline: 'none',
                      transition: 'border-color 0.2s'
                    }}
                  />
                  <button 
                    onClick={handleBuscarPacientePorId}
                    disabled={buscandoId}
                    style={{ 
                      background: '#1e3a8a', 
                      color: '#fff', 
                      border: 'none', 
                      padding: '0 16px', 
                      borderRadius: '8px', 
                      fontWeight: 'bold', 
                      cursor: 'pointer',
                      fontSize: '13px',
                      transition: 'background 0.2s',
                      whiteSpace: 'nowrap'
                    }}
                    onMouseOver={(e) => e.target.style.background = '#1e40af'}
                    onMouseOut={(e) => e.target.style.background = '#1e3a8a'}
                  >
                    {buscandoId ? 'Buscando...' : 'Buscar'}
                  </button>
                </div>
              </div>

              {/* Buscador de ID Deuda Histórico */}
              <div style={{ 
                background: '#ffffff', 
                padding: '12px 16px', 
                borderRadius: '14px', 
                boxShadow: '0 2px 8px rgba(0,0,0,0.04)', 
                border: '1px solid #e2e8f0',
                display: 'flex',
                flexDirection: 'column',
                gap: '8px',
                boxSizing: 'border-box'
              }}>
                <h3 style={{ margin: 0, fontSize: '13px', color: '#0f766e', fontWeight: '800', display: 'flex', alignItems: 'center', gap: '6px' }}>
                  🔍 Consultar Historial Completo de un ID Deuda
                </h3>
                <div style={{ display: 'flex', gap: '8px' }}>
                  <input 
                    type="text" 
                    placeholder="Ingresá el ID de Deuda (ej: '33', '154', '1119')..." 
                    value={criterioBusquedaDeudaId}
                    onChange={(e) => setCriterioBusquedaDeudaId(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') handleBuscarDeudaPorId();
                    }}
                    style={{ 
                      flex: 1, 
                      padding: '8px 12px', 
                      borderRadius: '8px', 
                      border: '1px solid #cbd5e1', 
                      fontSize: '13px', 
                      outline: 'none'
                    }}
                  />
                  <button 
                    onClick={handleBuscarDeudaPorId}
                    disabled={buscandoDeuda}
                    style={{ 
                      background: '#0f766e', 
                      color: '#fff', 
                      border: 'none', 
                      padding: '0 16px', 
                      borderRadius: '8px', 
                      fontWeight: 'bold', 
                      cursor: 'pointer',
                      fontSize: '13px',
                      transition: 'background 0.2s',
                      whiteSpace: 'nowrap'
                    }}
                    onMouseOver={(e) => e.target.style.background = '#0d9488'}
                    onMouseOut={(e) => e.target.style.background = '#0f766e'}
                  >
                    {buscandoDeuda ? 'Buscando...' : 'Consultar'}
                  </button>
                </div>
              </div>
            </div>

            {/* Grid de Botones del Menú Optimizado para Notebook (4 columnas compactas) */}
            <div className="menu-grid-crin">
              {/* Button 1: NUEVO PACIENTE */}
              <button 
                onClick={() => handleAccionClick('NUEVO_PACIENTE')}
                style={{ 
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  justifyContent: 'center',
                  padding: '12px 8px', 
                  background: 'linear-gradient(135deg, #ebf8ff 100%, #bee3f8 0%)', 
                  color: '#2b6cb0', 
                  border: '2px solid #90cdf4', 
                  borderRadius: '12px', 
                  cursor: 'pointer', 
                  fontWeight: '800', 
                  fontSize: '12.5px', 
                  textAlign: 'center',
                  boxShadow: '0 2px 4px rgba(0, 0, 0, 0.06)',
                  transition: 'transform 0.15s, box-shadow 0.15s'
                }}
                onMouseOver={(e) => {
                  e.currentTarget.style.transform = 'translateY(-2px)';
                  e.currentTarget.style.boxShadow = '0 6px 12px rgba(0, 0, 0, 0.1)';
                }}
                onMouseOut={(e) => {
                  e.currentTarget.style.transform = 'translateY(0)';
                  e.currentTarget.style.boxShadow = '0 2px 4px rgba(0, 0, 0, 0.06)';
                }}
              >
                <div style={{ fontSize: '24px', marginBottom: '4px' }}>➕👤</div>
                NUEVO PACIENTE
              </button>

              {/* Button 2: EDITAR PACIENTE */}
              <button 
                onClick={() => handleAccionClick('EDITAR_PACIENTE')}
                style={{ 
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  justifyContent: 'center',
                  padding: '12px 8px', 
                  background: 'linear-gradient(135deg, #e6fffa 100%, #b2f5ea 0%)', 
                  color: '#234e52', 
                  border: '2px solid #81e6d9', 
                  borderRadius: '12px', 
                  cursor: 'pointer', 
                  fontWeight: '800', 
                  fontSize: '12.5px', 
                  textAlign: 'center',
                  boxShadow: '0 2px 4px rgba(0, 0, 0, 0.06)',
                  transition: 'transform 0.15s, box-shadow 0.15s'
                }}
                onMouseOver={(e) => {
                  e.currentTarget.style.transform = 'translateY(-2px)';
                  e.currentTarget.style.boxShadow = '0 6px 12px rgba(0, 0, 0, 0.1)';
                }}
                onMouseOut={(e) => {
                  e.currentTarget.style.transform = 'translateY(0)';
                  e.currentTarget.style.boxShadow = '0 2px 4px rgba(0, 0, 0, 0.06)';
                }}
              >
                <div style={{ fontSize: '24px', marginBottom: '4px' }}>✏️👤</div>
                EDITAR PACIENTE
              </button>

              {/* Button 3: FICHA PACIENTE */}
              <button 
                onClick={() => handleAccionClick('FICHA_PACIENTE')}
                style={{ 
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  justifyContent: 'center',
                  padding: '12px 8px', 
                  background: 'linear-gradient(135deg, #fffaf0 100%, #feebc8 0%)', 
                  color: '#744210', 
                  border: '2px solid #fbd38d', 
                  borderRadius: '12px', 
                  cursor: 'pointer', 
                  fontWeight: '800', 
                  fontSize: '12.5px', 
                  textAlign: 'center',
                  boxShadow: '0 2px 4px rgba(0, 0, 0, 0.06)',
                  transition: 'transform 0.15s, box-shadow 0.15s'
                }}
                onMouseOver={(e) => {
                  e.currentTarget.style.transform = 'translateY(-2px)';
                  e.currentTarget.style.boxShadow = '0 6px 12px rgba(0, 0, 0, 0.1)';
                }}
                onMouseOut={(e) => {
                  e.currentTarget.style.transform = 'translateY(0)';
                  e.currentTarget.style.boxShadow = '0 2px 4px rgba(0, 0, 0, 0.06)';
                }}
              >
                <div style={{ fontSize: '24px', marginBottom: '4px' }}>📂📋</div>
                FICHA PACIENTE
              </button>

              {/* Button 4: FICHA PRESTADORES */}
              <button 
                onClick={() => handleAccionClick('FICHA_PRESTADORES')}
                style={{ 
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  justifyContent: 'center',
                  padding: '12px 8px', 
                  background: 'linear-gradient(135deg, #e0f2fe 100%, #bae6fd 0%)', 
                  color: '#0369a1', 
                  border: '2px solid #7dd3fc', 
                  borderRadius: '12px', 
                  cursor: 'pointer', 
                  fontWeight: '800', 
                  fontSize: '12.5px', 
                  textAlign: 'center',
                  boxShadow: '0 2px 4px rgba(0, 0, 0, 0.06)',
                  transition: 'transform 0.15s, box-shadow 0.15s'
                }}
                onMouseOver={(e) => {
                  e.currentTarget.style.transform = 'translateY(-2px)';
                  e.currentTarget.style.boxShadow = '0 6px 12px rgba(0, 0, 0, 0.1)';
                }}
                onMouseOut={(e) => {
                  e.currentTarget.style.transform = 'translateY(0)';
                  e.currentTarget.style.boxShadow = '0 2px 4px rgba(0, 0, 0, 0.06)';
                }}
              >
                <div style={{ fontSize: '24px', marginBottom: '4px' }}>🩺💼</div>
                FICHA PRESTADORES
              </button>

              {/* Button 5: ASISTENCIA AUXILIARES */}
              <button 
                onClick={() => handleAccionClick('ASISTENCIA_AUXILIARES')}
                style={{ 
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  justifyContent: 'center',
                  padding: '12px 8px', 
                  background: 'linear-gradient(135deg, #f0fdf4 100%, #dcfce7 0%)', 
                  color: '#166534', 
                  border: '2px solid #bbf7d0', 
                  borderRadius: '12px', 
                  cursor: 'pointer', 
                  fontWeight: '800', 
                  fontSize: '12.5px', 
                  textAlign: 'center',
                  boxShadow: '0 2px 4px rgba(0, 0, 0, 0.06)',
                  transition: 'transform 0.15s, box-shadow 0.15s'
                }}
                onMouseOver={(e) => {
                  e.currentTarget.style.transform = 'translateY(-2px)';
                  e.currentTarget.style.boxShadow = '0 6px 12px rgba(0, 0, 0, 0.1)';
                }}
                onMouseOut={(e) => {
                  e.currentTarget.style.transform = 'translateY(0)';
                  e.currentTarget.style.boxShadow = '0 2px 4px rgba(0, 0, 0, 0.06)';
                }}
              >
                <div style={{ fontSize: '24px', marginBottom: '4px' }}>📋🤝</div>
                ASISTENCIA AUXILIARES
              </button>

              {/* Button 6: ASISTENCIA PACIENTES */}
              <button 
                onClick={() => handleAccionClick('ASISTENCIA_PACIENTES')}
                style={{ 
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  justifyContent: 'center',
                  padding: '12px 8px', 
                  background: 'linear-gradient(135deg, #fef2f2 100%, #fee2e2 0%)', 
                  color: '#991b1b', 
                  border: '2px solid #fecaca', 
                  borderRadius: '12px', 
                  cursor: 'pointer', 
                  fontWeight: '800', 
                  fontSize: '12.5px', 
                  textAlign: 'center',
                  boxShadow: '0 2px 4px rgba(0, 0, 0, 0.06)',
                  transition: 'transform 0.15s, box-shadow 0.15s'
                }}
                onMouseOver={(e) => {
                  e.currentTarget.style.transform = 'translateY(-2px)';
                  e.currentTarget.style.boxShadow = '0 6px 12px rgba(0, 0, 0, 0.1)';
                }}
                onMouseOut={(e) => {
                  e.currentTarget.style.transform = 'translateY(0)';
                  e.currentTarget.style.boxShadow = '0 2px 4px rgba(0, 0, 0, 0.06)';
                }}
              >
                <div style={{ fontSize: '24px', marginBottom: '4px' }}>📋👥</div>
                ASISTENCIA PACIENTES
              </button>

              {/* Button 7: LIQUIDACION AUXILIARES */}
              <button 
                onClick={() => handleAccionClick('LIQUIDACION_AUXILIARES')}
                style={{ 
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  justifyContent: 'center',
                  padding: '12px 8px', 
                  background: 'linear-gradient(135deg, #fef3c7 100%, #fde68a 0%)', 
                  color: '#b45309', 
                  border: '2px solid #fde68a', 
                  borderRadius: '12px', 
                  cursor: 'pointer', 
                  fontWeight: '800', 
                  fontSize: '12.5px', 
                  textAlign: 'center',
                  boxShadow: '0 2px 4px rgba(0, 0, 0, 0.06)',
                  transition: 'transform 0.15s, box-shadow 0.15s'
                }}
                onMouseOver={(e) => {
                  e.currentTarget.style.transform = 'translateY(-2px)';
                  e.currentTarget.style.boxShadow = '0 6px 12px rgba(0, 0, 0, 0.1)';
                }}
                onMouseOut={(e) => {
                  e.currentTarget.style.transform = 'translateY(0)';
                  e.currentTarget.style.boxShadow = '0 2px 4px rgba(0, 0, 0, 0.06)';
                }}
              >
                <div style={{ fontSize: '24px', marginBottom: '4px' }}>💰📊</div>
                LIQUIDACIÓN AUXILIARES
              </button>

              {/* Button 8: CAJA DIARIA */}
              <button 
                onClick={() => handleAccionClick('CAJA_DIARIA')}
                style={{ 
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  justifyContent: 'center',
                  padding: '12px 8px', 
                  background: 'linear-gradient(135deg, #fff1f2 100%, #ffe4e6 0%)', 
                  color: '#be123c', 
                  border: '2px solid #fda4af', 
                  borderRadius: '12px', 
                  cursor: 'pointer', 
                  fontWeight: '800', 
                  fontSize: '12.5px', 
                  textAlign: 'center',
                  boxShadow: '0 2px 4px rgba(0, 0, 0, 0.06)',
                  transition: 'transform 0.15s, box-shadow 0.15s'
                }}
                onMouseOver={(e) => {
                  e.currentTarget.style.transform = 'translateY(-2px)';
                  e.currentTarget.style.boxShadow = '0 6px 12px rgba(0, 0, 0, 0.1)';
                }}
                onMouseOut={(e) => {
                  e.currentTarget.style.transform = 'translateY(0)';
                  e.currentTarget.style.boxShadow = '0 2px 4px rgba(0, 0, 0, 0.06)';
                }}
              >
                <div style={{ fontSize: '24px', marginBottom: '4px' }}>💵💰</div>
                CAJA DIARIA (EFECTIVO)
              </button>

              {/* Button 9: TAREAS PENDIENTES */}
              <button 
                onClick={() => handleAccionClick('TAREAS_PENDIENTES')}
                style={{ 
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  justifyContent: 'center',
                  padding: '12px 8px', 
                  background: 'linear-gradient(135deg, #f5f3ff 100%, #ddd6fe 0%)', 
                  color: '#5b21b6', 
                  border: '2px solid #c084fc', 
                  borderRadius: '12px', 
                  cursor: 'pointer', 
                  fontWeight: '800', 
                  fontSize: '12.5px', 
                  textAlign: 'center',
                  boxShadow: '0 2px 4px rgba(0, 0, 0, 0.06)',
                  transition: 'transform 0.15s, box-shadow 0.15s'
                }}
                onMouseOver={(e) => {
                  e.currentTarget.style.transform = 'translateY(-2px)';
                  e.currentTarget.style.boxShadow = '0 6px 12px rgba(0, 0, 0, 0.1)';
                }}
                onMouseOut={(e) => {
                  e.currentTarget.style.transform = 'translateY(0)';
                  e.currentTarget.style.boxShadow = '0 2px 4px rgba(0, 0, 0, 0.06)';
                }}
              >
                <div style={{ fontSize: '24px', marginBottom: '4px' }}>📋✔</div>
                OBSERVACIONES Y TAREAS
                <div style={{ fontSize: '10px', color: '#7c3aed', fontWeight: '700', marginTop: '2px' }}>
                  PENDIENTES (POR FECHA ↓)
                </div>
              </button>

              {/* Button 10: ESTADO FINANCIERO */}
              <button 
                onClick={() => handleAccionClick('ESTADO_FINANCIERO')}
                style={{ 
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  justifyContent: 'center',
                  padding: '12px 8px', 
                  background: 'linear-gradient(135deg, #f0f9ff 100%, #e0f2fe 0%)', 
                  color: '#0369a1', 
                  border: '2px solid #bae6fd', 
                  borderRadius: '12px', 
                  cursor: 'pointer', 
                  fontWeight: '800', 
                  fontSize: '12.5px', 
                  textAlign: 'center',
                  boxShadow: '0 2px 4px rgba(0, 0, 0, 0.06)',
                  transition: 'transform 0.15s, box-shadow 0.15s'
                }}
                onMouseOver={(e) => {
                  e.currentTarget.style.transform = 'translateY(-2px)';
                  e.currentTarget.style.boxShadow = '0 6px 12px rgba(0, 0, 0, 0.1)';
                }}
                onMouseOut={(e) => {
                  e.currentTarget.style.transform = 'translateY(0)';
                  e.currentTarget.style.boxShadow = '0 2px 4px rgba(0, 0, 0, 0.06)';
                }}
              >
                <div style={{ fontSize: '24px', marginBottom: '4px' }}>📊📈</div>
                ESTADO FINANCIERO
              </button>

              {/* Button 11: ACUERDOS MENSUALES */}
              <button 
                onClick={() => handleAccionClick('ACUERDOS_MENSUALES')}
                style={{ 
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  justifyContent: 'center',
                  padding: '12px 8px', 
                  background: 'linear-gradient(135deg, #ecfdf5 100%, #d1fae5 0%)', 
                  color: '#047857', 
                  border: '2px solid #a7f3d0', 
                  borderRadius: '12px', 
                  cursor: 'pointer', 
                  fontWeight: '800', 
                  fontSize: '12.5px', 
                  textAlign: 'center',
                  boxShadow: '0 2px 4px rgba(0, 0, 0, 0.06)',
                  transition: 'transform 0.15s, box-shadow 0.15s'
                }}
                onMouseOver={(e) => {
                  e.currentTarget.style.transform = 'translateY(-2px)';
                  e.currentTarget.style.boxShadow = '0 6px 12px rgba(0, 0, 0, 0.1)';
                }}
                onMouseOut={(e) => {
                  e.currentTarget.style.transform = 'translateY(0)';
                  e.currentTarget.style.boxShadow = '0 2px 4px rgba(0, 0, 0, 0.06)';
                }}
              >
                <div style={{ fontSize: '24px', marginBottom: '4px' }}>📅🤝</div>
                ACUERDOS MENSUALES
              </button>

              {/* Button 12: AJUSTE MASIVO */}
              <button 
                onClick={() => handleAccionClick('AJUSTE_MASIVO')}
                style={{ 
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  justifyContent: 'center',
                  padding: '12px 8px', 
                  background: 'linear-gradient(135deg, #fdf2f8 100%, #fbcfe8 0%)', 
                  color: '#be185d', 
                  border: '2px solid #f472b6', 
                  borderRadius: '12px', 
                  cursor: 'pointer', 
                  fontWeight: '800', 
                  fontSize: '12.5px', 
                  textAlign: 'center',
                  boxShadow: '0 2px 4px rgba(0, 0, 0, 0.06)',
                  transition: 'transform 0.15s, box-shadow 0.15s'
                }}
                onMouseOver={(e) => {
                  e.currentTarget.style.transform = 'translateY(-2px)';
                  e.currentTarget.style.boxShadow = '0 6px 12px rgba(0, 0, 0, 0.1)';
                }}
                onMouseOut={(e) => {
                  e.currentTarget.style.transform = 'translateY(0)';
                  e.currentTarget.style.boxShadow = '0 2px 4px rgba(0, 0, 0, 0.06)';
                }}
              >
                <div style={{ fontSize: '24px', marginBottom: '4px' }}>📝⚙️</div>
                AJUSTE MASIVO
              </button>

              {/* Button 13: CUENTAS OBRAS SOCIALES */}
              <button 
                onClick={() => handleAccionClick('CUENTAS_OBRAS_SOCIALES')}
                style={{ 
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  justifyContent: 'center',
                  padding: '12px 8px', 
                  background: 'linear-gradient(135deg, #eff6ff 100%, #dbeafe 0%)', 
                  color: '#1d4ed8', 
                  border: '2px solid #93c5fd', 
                  borderRadius: '12px', 
                  cursor: 'pointer', 
                  fontWeight: '800', 
                  fontSize: '12.5px', 
                  textAlign: 'center',
                  boxShadow: '0 2px 4px rgba(0, 0, 0, 0.06)',
                  transition: 'transform 0.15s, box-shadow 0.15s'
                }}
                onMouseOver={(e) => {
                  e.currentTarget.style.transform = 'translateY(-2px)';
                  e.currentTarget.style.boxShadow = '0 6px 12px rgba(0, 0, 0, 0.1)';
                }}
                onMouseOut={(e) => {
                  e.currentTarget.style.transform = 'translateY(0)';
                  e.currentTarget.style.boxShadow = '0 2px 4px rgba(0, 0, 0, 0.06)';
                }}
              >
                <div style={{ fontSize: '24px', marginBottom: '4px' }}>🏛️📋</div>
                OBRAS SOCIALES
              </button>

              {/* Button 14: REPORTE COBRANZAS */}
              <button 
                onClick={() => handleAccionClick('REPORTE_COBRANZAS')}
                style={{ 
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  justifyContent: 'center',
                  padding: '12px 8px', 
                  background: 'linear-gradient(135deg, #fffbeb 100%, #fef3c7 0%)', 
                  color: '#d97706', 
                  border: '2px solid #fde68a', 
                  borderRadius: '12px', 
                  cursor: 'pointer', 
                  fontWeight: '800', 
                  fontSize: '12.5px', 
                  textAlign: 'center',
                  boxShadow: '0 2px 4px rgba(0, 0, 0, 0.06)',
                  transition: 'transform 0.15s, box-shadow 0.15s'
                }}
                onMouseOver={(e) => {
                  e.currentTarget.style.transform = 'translateY(-2px)';
                  e.currentTarget.style.boxShadow = '0 6px 12px rgba(0, 0, 0, 0.1)';
                }}
                onMouseOut={(e) => {
                  e.currentTarget.style.transform = 'translateY(0)';
                  e.currentTarget.style.boxShadow = '0 2px 4px rgba(0, 0, 0, 0.06)';
                }}
              >
                <div style={{ fontSize: '24px', marginBottom: '4px' }}>💰🗓️</div>
                REPORTE COBRANZAS
              </button>

              {/* Button 15: CREAR PRESUPUESTO */}
              <button 
                onClick={() => handleAccionClick('PRESUPUESTO')}
                style={{ 
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  justifyContent: 'center',
                  padding: '12px 8px', 
                  background: 'linear-gradient(135deg, #f3e8ff 100%, #e9d5ff 0%)', 
                  color: '#7c3aed', 
                  border: '2px solid #d8b4fe', 
                  borderRadius: '12px', 
                  cursor: 'pointer', 
                  fontWeight: '800', 
                  fontSize: '12.5px', 
                  textAlign: 'center',
                  boxShadow: '0 2px 4px rgba(0, 0, 0, 0.06)',
                  transition: 'transform 0.15s, box-shadow 0.15s'
                }}
                onMouseOver={(e) => {
                  e.currentTarget.style.transform = 'translateY(-2px)';
                  e.currentTarget.style.boxShadow = '0 6px 12px rgba(0, 0, 0, 0.1)';
                }}
                onMouseOut={(e) => {
                  e.currentTarget.style.transform = 'translateY(0)';
                  e.currentTarget.style.boxShadow = '0 2px 4px rgba(0, 0, 0, 0.06)';
                }}
              >
                <div style={{ fontSize: '24px', marginBottom: '4px' }}>📄✍️</div>
                CREAR PRESUPUESTO
              </button>

              {/* Button 16: PLANILLA EXPENSAS */}
              <button 
                onClick={() => handleAccionClick('PLANILLA_EXPENSAS')}
                style={{ 
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  justifyContent: 'center',
                  padding: '12px 8px', 
                  background: 'linear-gradient(135deg, #f0fdfa 100%, #ccfbf1 0%)', 
                  color: '#0f766e', 
                  border: '2px solid #99f6e4', 
                  borderRadius: '12px', 
                  cursor: 'pointer', 
                  fontWeight: '800', 
                  fontSize: '12.5px', 
                  textAlign: 'center',
                  boxShadow: '0 2px 4px rgba(0, 0, 0, 0.06)',
                  transition: 'transform 0.15s, box-shadow 0.15s'
                }}
                onMouseOver={(e) => {
                  e.currentTarget.style.transform = 'translateY(-2px)';
                  e.currentTarget.style.boxShadow = '0 6px 12px rgba(0, 0, 0, 0.1)';
                }}
                onMouseOut={(e) => {
                  e.currentTarget.style.transform = 'translateY(0)';
                  e.currentTarget.style.boxShadow = '0 2px 4px rgba(0, 0, 0, 0.06)';
                }}
              >
                <div style={{ fontSize: '24px', marginBottom: '4px' }}>🏢💸</div>
                PLANILLA EXPENSAS
              </button>

              {/* Button 17: LISTADO PACIENTES (WHATSAPP) */}
              <button 
                onClick={() => handleAccionClick('LISTADO_PACIENTES')}
                style={{ 
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  justifyContent: 'center',
                  padding: '12px 8px', 
                  background: 'linear-gradient(135deg, #f0fdf4 100%, #dcfce7 0%)', 
                  color: '#15803d', 
                  border: '2px solid #86efac', 
                  borderRadius: '12px', 
                  cursor: 'pointer', 
                  fontWeight: '800', 
                  fontSize: '12.5px', 
                  textAlign: 'center',
                  boxShadow: '0 2px 4px rgba(0, 0, 0, 0.06)',
                  transition: 'transform 0.15s, box-shadow 0.15s'
                }}
                onMouseOver={(e) => {
                  e.currentTarget.style.transform = 'translateY(-2px)';
                  e.currentTarget.style.boxShadow = '0 6px 12px rgba(0, 0, 0, 0.1)';
                }}
                onMouseOut={(e) => {
                  e.currentTarget.style.transform = 'translateY(0)';
                  e.currentTarget.style.boxShadow = '0 2px 4px rgba(0, 0, 0, 0.06)';
                }}
              >
                <div style={{ fontSize: '24px', marginBottom: '4px' }}>📱💬</div>
                LISTADO PACIENTES
                <div style={{ fontSize: '10px', color: '#16a34a', fontWeight: '700', marginTop: '2px' }}>
                  WHATSAPP &amp; FICHA
                </div>
              </button>
            </div>
          </div>
        )}
    </div>
  )
}

  const esAdminOrDir = ['ADMINISTRACION', 'DIRECCION'].includes(normalizarRol(userData?.rol));

  return (
    <div style={{ width: '100vw', height: '100vh', margin: 0, padding: 0 }}>
      {esAdminOrDir && (
        <div style={{ position: 'fixed', top: '10px', right: '10px', zIndex: 9999, display: 'flex', gap: '8px', alignItems: 'center' }}>
          <button 
            onClick={() => setModoSeleccionado(null)} 
            style={{ background: '#222', color: '#aaa', border: '1px solid #444', padding: '5px 10px', borderRadius: '5px', cursor: 'pointer', fontSize: '12px' }}
          >
            Cambiar Modo
          </button>
        </div>
      )}
      <Layout userData={userData} logout={logout} actualizarMoraYCuotas={actualizarMoraYCuotas} />
    </div>
  )
}

export default App