import { VentaCerrada } from '@/types/ventas';

export type FiltrosListadoVentas = {
  fechaInicio: string;
  fechaFin: string;
  estadoBalance: string;
};

export type AvisoVentasOlvidadas = {
  principal: string;
  detalles: string[];
};

export const esAnulada = (venta: VentaCerrada) => Boolean(venta.deleted_at);

export const tieneGrupo = (venta: VentaCerrada) =>
  Boolean(venta.grupo_cierre && venta.grupo_cierre !== '');

/** Rendición todavía abierta: se puede incluir en un cierre. */
export const esPendienteDeCierre = (venta: VentaCerrada) =>
  !esAnulada(venta) && venta.estado !== 'Finalizado';

/**
 * Hay que verla aunque caiga fuera del rango de fechas:
 * sigue pendiente de rendición, o ya está finalizada pero no pertenece a un grupo.
 * Las anuladas no se fuerzan.
 */
export const debeMostrarseFueraDePeriodo = (venta: VentaCerrada) =>
  !esAnulada(venta) && (esPendienteDeCierre(venta) || !tieneGrupo(venta));

const parseNumero = (value: string | number | null | undefined): number => {
  if (value === null || value === undefined) return 0;
  if (typeof value === 'number') return Number.isFinite(value) ? value : 0;
  const parsed = parseFloat(String(value).replace(/[^0-9.-]/g, ''));
  return Number.isNaN(parsed) ? 0 : parsed;
};

/** Misma fecha que usa el filtro histórico de la tabla: carga, o cierre si no hay carga. */
export const fechaReferenciaVenta = (venta: VentaCerrada): Date =>
  venta.fecha_carga ? new Date(venta.fecha_carga) : new Date(venta.fecha_cierre);

/**
 * El endpoint trae todas las ventas del repartidor. El rango se aplica acá,
 * con la misma regla de día completo que ya tenía la tabla.
 */
export const estaEnPeriodo = (
  venta: VentaCerrada,
  fechaInicioStr: string,
  fechaFinStr: string
) => {
  const fechaVenta = fechaReferenciaVenta(venta);
  const fechaInicio = fechaInicioStr ? new Date(fechaInicioStr) : null;
  const fechaFin = fechaFinStr ? new Date(fechaFinStr) : null;

  if (fechaFin) {
    fechaFin.setHours(23, 59, 59, 999);
  }
  if (fechaInicio) {
    fechaInicio.setHours(0, 0, 0, 0);
  }

  const cumpleFechaInicio = !fechaInicio || fechaVenta >= fechaInicio;
  const cumpleFechaFin = !fechaFin || fechaVenta <= fechaFin;
  return cumpleFechaInicio && cumpleFechaFin;
};

export const cumpleFiltroBalance = (venta: VentaCerrada, estadoBalance: string) => {
  if (!estadoBalance || estadoBalance === 'todos') return true;
  const balance = parseNumero(venta.balance_fiado);
  if (estadoBalance === 'alDia') return balance >= 0;
  if (estadoBalance === 'conDeuda') return balance < 0;
  return true;
};

/**
 * Visible si pasa el filtro de balance y, además, cae en el período
 * o es pendiente / sin grupo. Una venta nunca se duplica: es un filter, no un concat.
 * El filtro de estado de rendición de la pantalla no está cableado al listado
 * (el select no recorta filas); no se usa acá para no ocultar grupos ya cerrados.
 */
export const ventaVisibleEnTabla = (venta: VentaCerrada, filtros: FiltrosListadoVentas) => {
  if (!cumpleFiltroBalance(venta, filtros.estadoBalance)) return false;
  if (estaEnPeriodo(venta, filtros.fechaInicio, filtros.fechaFin)) return true;
  return debeMostrarseFueraDePeriodo(venta);
};

export const formatearFechaDMA = (fecha: Date) => {
  if (Number.isNaN(fecha.getTime())) return 'sin fecha';
  const dia = String(fecha.getDate()).padStart(2, '0');
  const mes = String(fecha.getMonth() + 1).padStart(2, '0');
  const anio = fecha.getFullYear();
  return `${dia}/${mes}/${anio}`;
};

export const formatearFechaInput = (yyyyMmDd: string) => {
  const [anio, mes, dia] = yyyyMmDd.split('-');
  if (!anio || !mes || !dia) return yyyyMmDd;
  return `${dia.padStart(2, '0')}/${mes.padStart(2, '0')}/${anio}`;
};

export const unirFechas = (fechas: string[]) => {
  const unicas: string[] = [];
  fechas.forEach((fecha) => {
    if (!unicas.includes(fecha)) unicas.push(fecha);
  });
  if (unicas.length <= 1) return unicas[0] ?? '';
  if (unicas.length === 2) return `${unicas[0]} y ${unicas[1]}`;
  return `${unicas.slice(0, -1).join(', ')} y ${unicas[unicas.length - 1]}`;
};

const etiquetaBalance = (estadoBalance: string) => {
  if (estadoBalance === 'alDia') return 'Positivo';
  if (estadoBalance === 'conDeuda') return 'Negativo';
  return estadoBalance;
};

/**
 * Ventas del repartidor cargado que siguen pendientes de cierre y no están tildadas.
 * No aplica el rango de fechas: justamente esas son las que el filtro puede ocultar.
 * El balance sí se informa aparte, porque ese filtro sigue pudiendo sacarlas de la tabla.
 * Las finalizadas sueltas (sin grupo) no entran: el checkbox está deshabilitado y ya no se agrupan.
 */
export const ventasPendientesFueraDeSeleccion = (
  ventas: VentaCerrada[],
  idsSeleccionados: Set<string>
) =>
  ventas.filter(
    (venta) => esPendienteDeCierre(venta) && !idsSeleccionados.has(venta.id.toString())
  );

export const mensajeVentasOlvidadas = (
  olvidadas: VentaCerrada[],
  filtros: FiltrosListadoVentas
): AvisoVentasOlvidadas => {
  const ordenadas = [...olvidadas].sort(
    (a, b) => fechaReferenciaVenta(a).getTime() - fechaReferenciaVenta(b).getTime()
  );
  const fechas = ordenadas.map((venta) => formatearFechaDMA(fechaReferenciaVenta(venta)));
  const fechasTexto = unirFechas(fechas);
  const cantidad = ordenadas.length;

  const principal =
    cantidad === 1
      ? `Hay una venta con fecha del ${fechasTexto} pendiente de cierre. Verificá que no corresponde a tu cierre actual y la estés olvidando.`
      : `Hay ${cantidad} ventas con fecha del ${fechasTexto} pendientes de cierre. Verificá que no corresponden a tu cierre actual y las estés olvidando.`;

  const detalles: string[] = [];

  const fueraDePeriodo = ordenadas.filter(
    (venta) => !estaEnPeriodo(venta, filtros.fechaInicio, filtros.fechaFin)
  );
  if (fueraDePeriodo.length > 0) {
    const fechasFuera = unirFechas(
      fueraDePeriodo.map((venta) => formatearFechaDMA(fechaReferenciaVenta(venta)))
    );
    const periodo =
      filtros.fechaInicio && filtros.fechaFin
        ? ` (${formatearFechaInput(filtros.fechaInicio)} – ${formatearFechaInput(filtros.fechaFin)})`
        : '';
    detalles.push(`Fuera del período seleccionado${periodo}: ${fechasFuera}.`);
  }

  const ocultasPorBalance = ordenadas.filter(
    (venta) => !cumpleFiltroBalance(venta, filtros.estadoBalance)
  );
  if (ocultasPorBalance.length > 0) {
    const fechasOcultas = unirFechas(
      ocultasPorBalance.map((venta) => formatearFechaDMA(fechaReferenciaVenta(venta)))
    );
    const etiqueta = etiquetaBalance(filtros.estadoBalance);
    detalles.push(
      ocultasPorBalance.length === 1
        ? `El filtro Estado Balance/Fiado (${etiqueta}) oculta en la tabla la venta del ${fechasOcultas}.`
        : `El filtro Estado Balance/Fiado (${etiqueta}) oculta en la tabla ${ocultasPorBalance.length} ventas con fecha del ${fechasOcultas}.`
    );
  }

  const procesos = ordenadas
    .map((venta) => `#${venta.proceso_id} (${formatearFechaDMA(fechaReferenciaVenta(venta))})`)
    .join(', ');
  detalles.push(`Procesos sin tildar: ${procesos}.`);

  const nombre = ordenadas.find((venta) => venta.repartidor?.nombre)?.repartidor?.nombre;
  detalles.push(
    nombre
      ? `El aviso mira solo las ventas del repartidor ${nombre}.`
      : 'El aviso mira solo las ventas del repartidor seleccionado.'
  );

  return { principal, detalles };
};
