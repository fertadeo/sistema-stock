import type {
  CuentaCorrienteResumen,
  ProductoVenta,
  ResumenEnvases,
} from '@/lib/services/repartidorRapidoService';
import { formatearSaldoCuenta } from '@/lib/formatMonto';

export type OperacionResumenWhatsApp = 'venta' | 'fiado' | 'cobro' | 'envase';

export interface ProductoCatalogoMinimo {
  id: number;
  nombreProducto: string;
}

export interface ItemEnvaseResumen {
  producto_id: number;
  cantidad: number;
  producto_nombre?: string;
}

export interface DatosEstadoCuentaWhatsApp {
  clienteNombre: string;
  cuenta: CuentaCorrienteResumen | null;
  saldoActual?: number;
  envases: ResumenEnvases | null;
  direccion?: string;
}

export type TipoReporteWhatsApp = 'simple' | 'completo';

export interface OpcionesReporteWhatsApp {
  tipo: TipoReporteWhatsApp;
  incluirMovimientos: boolean;
  incluirEnvases: boolean;
  incluirSaldoActual: boolean;
  incluirTotalDebitos: boolean;
  incluirTotalCobrado: boolean;
}

export const OPCIONES_REPORTE_WHATSAPP_DEFECTO: OpcionesReporteWhatsApp = {
  tipo: 'simple',
  incluirMovimientos: false,
  incluirEnvases: false,
  incluirSaldoActual: false,
  incluirTotalDebitos: false,
  incluirTotalCobrado: false,
};

export const OPCIONES_REPORTE_WHATSAPP_COMPLETO: OpcionesReporteWhatsApp = {
  tipo: 'completo',
  incluirMovimientos: true,
  incluirEnvases: true,
  incluirSaldoActual: true,
  incluirTotalDebitos: true,
  incluirTotalCobrado: true,
};

export interface MovimientoReporteWhatsApp {
  categoria: 'venta' | 'fiado' | 'cobro' | 'envase';
  fecha: string;
  titulo: string;
  subtitulo?: string;
  monto: number | null;
  esCredito: boolean;
  detalleExtra?: string;
}

const ETIQUETA_CATEGORIA_REPORTE: Record<MovimientoReporteWhatsApp['categoria'], string> = {
  venta: 'Venta',
  fiado: 'Fiado',
  cobro: 'Cobro',
  envase: 'Envase',
};

function formatearFechaCorta(fecha: string) {
  try {
    return new Date(fecha).toLocaleString('es-AR', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return fecha;
  }
}

function formatearMontoMovimiento(mov: MovimientoReporteWhatsApp): string {
  if (mov.monto == null) return '';
  if (mov.categoria === 'envase') {
    return `${mov.esCredito ? '-' : '+'}${mov.monto} u.`;
  }
  const signo = mov.esCredito ? '+' : '-';
  return `${signo}$${mov.monto.toLocaleString('es-AR')}`;
}

export interface DatosResumenWhatsApp {
  operacion: OperacionResumenWhatsApp;
  clienteNombre: string;
  cuenta: CuentaCorrienteResumen | null;
  saldoActual?: number;
  envases: ResumenEnvases | null;
  productosCatalogo?: ProductoCatalogoMinimo[];
  productosVenta?: ProductoVenta[];
  montoFiadoFijo?: number;
  montoTotal?: number;
  montoPagado?: number;
  formaPago?: 'total' | 'parcial';
  medioPago?: string;
  montoCobro?: number;
  tipoMovimientoEnvase?: 'PRESTAMO' | 'DEVOLUCION' | 'AJUSTE';
  itemsEnvase?: ItemEnvaseResumen[];
  observaciones?: string;
}

const NOMBRE_COMERCIO = 'Sodería Don Javier';

/**
 * Datos de cobro por transferencia. Única fuente para los resúmenes de cuenta
 * que el repartidor rápido le envía al cliente.
 */
export const DATOS_PAGO_TRANSFERENCIA = {
  alias: 'sodadonjavier.mp',
  titular: 'Gustavo Aníbal Careaga',
  medio: 'Mercado Pago',
} as const;

/**
 * Bloque final del resumen. El texto va en claro (acentos y saltos de línea);
 * `abrirWhatsAppConMensaje` lo codifica con encodeURIComponent.
 */
export function textoPagoTransferencia(): string {
  const { alias, titular, medio } = DATOS_PAGO_TRANSFERENCIA;
  return [
    '*Para pagar por transferencia*',
    `Alias: ${alias}`,
    `Titular: ${titular}`,
    medio,
  ].join('\n');
}

function conPagoTransferencia(mensaje: string): string {
  return `${mensaje}\n\n${textoPagoTransferencia()}`;
}

function formatearMonto(valor: number): string {
  return `$${Math.round(valor).toLocaleString('es-AR')}`;
}

function etiquetaMedioPago(medio?: string): string {
  if (!medio) return '';
  if (medio === 'efectivo') return 'Efectivo';
  if (medio === 'transferencia') return 'Transferencia';
  return medio;
}

function nombreProducto(
  productoId: number | string,
  catalogo: ProductoCatalogoMinimo[] = []
): string {
  const id = typeof productoId === 'string' ? Number(productoId) : productoId;
  const producto = catalogo.find((item) => item.id === id);
  return producto?.nombreProducto || `Producto #${productoId}`;
}

function lineasProductosVenta(
  items: ProductoVenta[],
  catalogo: ProductoCatalogoMinimo[]
): string {
  if (!items.length) return '';
  return items
    .map((item) => {
      const nombre = nombreProducto(item.producto_id, catalogo);
      const subtotal = item.precio_unitario * item.cantidad;
      return `• ${nombre} x${item.cantidad}: ${formatearMonto(subtotal)}`;
    })
    .join('\n');
}

function lineasSaldoEnvases(envases: ResumenEnvases | null): string {
  if (!envases?.saldo_actual?.length) {
    return 'Sin envases en préstamo.';
  }
  return envases.saldo_actual
    .map((item) => `• ${item.producto_nombre} (${item.capacidad}L): ${item.cantidad} u.`)
    .join('\n');
}

function asegurarSeparacion(lineas: string[]) {
  if (lineas.length > 0 && lineas[lineas.length - 1] !== '') {
    lineas.push('');
  }
}

/** Suma de las líneas del detalle más el monto fijo, si hay alguno. */
function totalDelDetalle(datos: DatosResumenWhatsApp): number | null {
  const productos = datos.productosVenta || [];
  const sumaProductos = productos.reduce(
    (total, item) => total + item.precio_unitario * item.cantidad,
    0
  );
  const montoFijo = datos.montoFiadoFijo != null && datos.montoFiadoFijo > 0 ? datos.montoFiadoFijo : 0;
  if (productos.length === 0 && montoFijo === 0) return null;
  return sumaProductos + montoFijo;
}

/**
 * El detalle, el total y el saldo muestran el mismo importe.
 * En ese caso el total y el estado de cuenta repiten el detalle.
 */
function detalleAlcanza(datos: DatosResumenWhatsApp, saldo: number): boolean {
  if (datos.operacion !== 'venta' && datos.operacion !== 'fiado') return false;
  if (datos.montoTotal == null) return false;
  const detalle = totalDelDetalle(datos);
  if (detalle == null) return false;
  const total = Math.round(datos.montoTotal);
  return Math.round(detalle) === total && total === Math.round(saldo);
}

function tituloOperacion(datos: DatosResumenWhatsApp): string {
  switch (datos.operacion) {
    case 'venta':
      return '✅ Venta registrada';
    case 'fiado':
      return '📋 Fiado registrado';
    case 'cobro':
      return '💵 Cobro registrado';
    case 'envase':
      if (datos.tipoMovimientoEnvase === 'DEVOLUCION') return '🔄 Devolución de envases';
      if (datos.tipoMovimientoEnvase === 'AJUSTE') return '📝 Ajuste de envases';
      return '📦 Préstamo de envases';
    default:
      return '✅ Movimiento registrado';
  }
}

export function construirMensajeResumenCliente(datos: DatosResumenWhatsApp): string {
  const saldo =
    datos.saldoActual ??
    datos.cuenta?.saldo_actual ??
    0;
  const ocultarTotalYSaldo = detalleAlcanza(datos, saldo);
  // Los envases de una venta, un fiado o un cobro salen en su propio mensaje.
  const mostrarEnvases = datos.operacion === 'envase';
  const lineas: string[] = [
    `Hola ${datos.clienteNombre}!`,
    '',
    `${tituloOperacion(datos)} — *${NOMBRE_COMERCIO}*`,
    `Fecha: ${new Date().toLocaleString('es-AR', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    })}`,
    '',
  ];

  if (datos.operacion === 'venta' || datos.operacion === 'fiado') {
    const productos = datos.productosVenta || [];
    if (productos.length > 0) {
      lineas.push('*Detalle*');
      lineas.push(lineasProductosVenta(productos, datos.productosCatalogo || []));
    }
    const importes: string[] = [];
    if (datos.montoFiadoFijo != null && datos.montoFiadoFijo > 0) {
      importes.push(`Monto fijo: ${formatearMonto(datos.montoFiadoFijo)}`);
    }
    if (!ocultarTotalYSaldo && datos.montoTotal != null) {
      importes.push(`Total: ${formatearMonto(datos.montoTotal)}`);
    }
    if (datos.operacion === 'venta') {
      if (datos.formaPago === 'parcial' && datos.montoPagado != null) {
        importes.push(
          `Pagado: ${formatearMonto(datos.montoPagado)} (${etiquetaMedioPago(datos.medioPago)})`
        );
        importes.push(`Queda a cuenta: ${formatearMonto(datos.montoTotal! - datos.montoPagado)}`);
      } else if (datos.montoPagado != null && datos.montoPagado > 0) {
        importes.push(
          `Pagado: ${formatearMonto(datos.montoPagado)} (${etiquetaMedioPago(datos.medioPago)})`
        );
      }
    }
    if (importes.length > 0) {
      if (productos.length > 0) lineas.push('');
      for (const importe of importes) {
        lineas.push(importe);
      }
    }
  }

  if (datos.operacion === 'cobro' && datos.montoCobro != null) {
    lineas.push(`Monto cobrado: ${formatearMonto(datos.montoCobro)}`);
    if (datos.medioPago) {
      lineas.push(`Medio: ${etiquetaMedioPago(datos.medioPago)}`);
    }
  }

  if (datos.operacion === 'envase' && datos.itemsEnvase?.length) {
    lineas.push('*Movimiento*');
    for (const item of datos.itemsEnvase) {
      const nombre =
        item.producto_nombre || nombreProducto(item.producto_id, datos.productosCatalogo || []);
      lineas.push(`• ${nombre}: ${item.cantidad} u.`);
    }
  }

  if (!ocultarTotalYSaldo) {
    asegurarSeparacion(lineas);
    lineas.push('*Estado de cuenta*');
    lineas.push(`Saldo actual: ${formatearSaldoCuenta(saldo)}`);
  }

  if (mostrarEnvases) {
    asegurarSeparacion(lineas);
    lineas.push('*Envases prestados*');
    lineas.push(lineasSaldoEnvases(datos.envases));
  }

  if (datos.observaciones?.trim()) {
    asegurarSeparacion(lineas);
    lineas.push(`Obs: ${datos.observaciones.trim()}`);
  }

  asegurarSeparacion(lineas);
  lineas.push('Gracias por confiar en nosotros.');

  return conPagoTransferencia(lineas.join('\n'));
}

/** Reporte configurable: simple (abreviado) o completo con opciones. */
export function construirMensajeReporteCliente(
  datos: DatosEstadoCuentaWhatsApp,
  opciones: OpcionesReporteWhatsApp,
  movimientos: MovimientoReporteWhatsApp[] = []
): string {
  const saldo = datos.saldoActual ?? datos.cuenta?.saldo_actual ?? 0;
  const totalEnvases = datos.envases?.cantidad_total ?? 0;

  if (opciones.tipo === 'simple') {
    const lineas = [
      `Hola ${datos.clienteNombre}!`,
      '',
      `*${NOMBRE_COMERCIO}*`,
      `Saldo: ${formatearSaldoCuenta(saldo)}`,
      `Envases: ${totalEnvases} u.`,
      '',
      'Gracias.',
    ];
    return conPagoTransferencia(lineas.join('\n'));
  }

  const lineas: string[] = [
    `Hola ${datos.clienteNombre}!`,
    '',
    `*Estado de cuenta* — ${NOMBRE_COMERCIO}`,
    `Fecha: ${formatearFechaCorta(new Date().toISOString())}`,
    '',
  ];

  if (datos.direccion?.trim()) {
    lineas.push(`Dirección: ${datos.direccion.trim()}`);
    lineas.push('');
  }

  const lineasCuenta: string[] = [];
  if (opciones.incluirSaldoActual) {
    lineasCuenta.push(`Saldo actual: ${formatearSaldoCuenta(saldo)}`);
  }
  if (opciones.incluirTotalDebitos && datos.cuenta) {
    lineasCuenta.push(`Total débitos: ${formatearMonto(datos.cuenta.total_debitos)}`);
  }
  if (opciones.incluirTotalCobrado && datos.cuenta) {
    lineasCuenta.push(`Total cobrado: ${formatearMonto(datos.cuenta.total_creditos)}`);
  }
  if (lineasCuenta.length > 0) {
    lineas.push('*Cuenta corriente*');
    for (const linea of lineasCuenta) {
      lineas.push(linea);
    }
    if (datos.cuenta?.ultimo_movimiento_at) {
      lineas.push(`Último movimiento: ${formatearFechaCorta(datos.cuenta.ultimo_movimiento_at)}`);
    }
  }

  if (opciones.incluirMovimientos && movimientos.length > 0) {
    lineas.push('');
    lineas.push('*Movimientos*');
    const recientes = [...movimientos]
      .sort((a, b) => new Date(b.fecha).getTime() - new Date(a.fecha).getTime())
      .slice(0, 25);
    for (const mov of recientes) {
      const montoTxt = formatearMontoMovimiento(mov);
      const extra = [mov.subtitulo, mov.detalleExtra].filter(Boolean).join(' · ');
      lineas.push(
        `• ${formatearFechaCorta(mov.fecha)} — ${ETIQUETA_CATEGORIA_REPORTE[mov.categoria]}: ${mov.titulo}${
          montoTxt ? ` (${montoTxt})` : ''
        }${extra ? ` — ${extra}` : ''}`
      );
    }
    if (movimientos.length > 25) {
      lineas.push(`… y ${movimientos.length - 25} movimientos más.`);
    }
  }

  if (opciones.incluirEnvases) {
    lineas.push('');
    lineas.push('*Envases prestados*');
    lineas.push(`Total: ${totalEnvases} unidad${totalEnvases === 1 ? '' : 'es'}`);
    lineas.push(lineasSaldoEnvases(datos.envases));
  }

  lineas.push('');
  lineas.push('Cualquier consulta, estamos a disposición.');
  lineas.push('Gracias por confiar en nosotros.');

  return conPagoTransferencia(lineas.join('\n'));
}

/** Informe de un movimiento puntual (histórico). */
export function construirMensajeMovimientoIndividual(
  movimiento: MovimientoReporteWhatsApp,
  clienteNombre: string,
  saldoActual?: number
): string {
  const lineas = [
    `Hola ${clienteNombre}!`,
    '',
    `*${ETIQUETA_CATEGORIA_REPORTE[movimiento.categoria]}* — ${NOMBRE_COMERCIO}`,
    `Fecha del movimiento: ${formatearFechaCorta(movimiento.fecha)}`,
    '',
    movimiento.titulo,
  ];

  if (movimiento.subtitulo) lineas.push(movimiento.subtitulo);
  if (movimiento.detalleExtra) lineas.push(movimiento.detalleExtra);

  const montoTxt = formatearMontoMovimiento(movimiento);
  if (montoTxt) {
    lineas.push('');
    lineas.push(`Importe: ${montoTxt}`);
  }

  if (saldoActual != null) {
    lineas.push('');
    lineas.push(`Saldo actual de su cuenta: ${formatearSaldoCuenta(saldoActual)}`);
  }

  lineas.push('');
  lineas.push('Gracias por confiar en nosotros.');

  return conPagoTransferencia(lineas.join('\n'));
}

/** Aviso de visita sin encontrar al cliente en el domicilio. */
export function construirMensajeNoEncontrado(clienteNombre: string): string {
  const nombre = clienteNombre.trim() || 'Cliente';
  return [
    `Hola ${nombre}!`,
    '',
    `Tu repartidor de *${NOMBRE_COMERCIO}* pasó por tu domicilio y no te encontró.`,
    '',
    'Por favor ponete en contacto con nosotros o esperá tu visita semanal habitual.',
    '',
    'Gracias por confiar en nosotros.',
  ].join('\n');
}

/** Reporte completo de estado de cuenta y envases (sin operación reciente). */
export function construirMensajeEstadoCuentaCliente(datos: DatosEstadoCuentaWhatsApp): string {
  return construirMensajeReporteCliente(
    datos,
    {
      ...OPCIONES_REPORTE_WHATSAPP_COMPLETO,
      incluirMovimientos: false,
    },
    []
  );
}

function esDispositivoMovil(): boolean {
  if (typeof navigator === 'undefined') return false;
  return /Android|iPhone|iPad|iPod|webOS|BlackBerry|IEMobile|Opera Mini/i.test(
    navigator.userAgent
  );
}

/** Normaliza teléfono argentino (solo dígitos, prefijo 54). */
export function normalizarTelefonoWhatsApp(telefono: string): string | null {
  let digitos = telefono.replace(/\D/g, '');
  if (digitos.length < 8) return null;

  if (digitos.startsWith('0')) {
    digitos = digitos.slice(1);
  }

  if (!digitos.startsWith('54')) {
    digitos = `54${digitos}`;
  }

  if (digitos.startsWith('54') && digitos.length >= 10 && digitos[2] !== '9') {
    digitos = `549${digitos.slice(2)}`;
  }

  return digitos.length >= 10 ? digitos : null;
}

/**
 * Abre WhatsApp personal (no Business): app en móvil, WhatsApp Web en escritorio.
 */
export function abrirWhatsAppConMensaje(telefono: string, mensaje: string): boolean {
  const numero = normalizarTelefonoWhatsApp(telefono);
  if (!numero) return false;

  const textoCodificado = encodeURIComponent(mensaje);

  if (esDispositivoMovil()) {
    window.location.href = `whatsapp://send?phone=${numero}&text=${textoCodificado}`;
    return true;
  }

  window.open(
    `https://web.whatsapp.com/send?phone=${numero}&text=${textoCodificado}`,
    '_blank',
    'noopener,noreferrer'
  );
  return true;
}
