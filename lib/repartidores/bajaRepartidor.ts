/**
 * Traspaso de clientes al dar de baja un repartidor.
 * GET /api/clientes no pagina: devuelve el array completo (activos e inactivos).
 */

export type ClienteTraspaso = {
  id: number;
  nombre: string;
  repartidor: string | null;
  latitud: number | null;
  longitud: number | null;
  zona: number | null;
  /** false = cliente inactivo. null = el listado no informó el estado. */
  estado: boolean | null;
};

export type VentaCerradaResumen = {
  estado: string | null;
  deleted_at: string | null;
};

export class ListadoClientesIncompletoError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ListadoClientesIncompletoError';
  }
}

export function normalizarNombreRepartidor(nombre: string | null | undefined): string {
  return (nombre ?? '').trim().toLowerCase();
}

export function clientesAsignadosA(
  clientes: ClienteTraspaso[],
  nombreRepartidor: string
): ClienteTraspaso[] {
  const clave = normalizarNombreRepartidor(nombreRepartidor);
  if (!clave) return [];
  return clientes.filter(
    (cliente) => normalizarNombreRepartidor(cliente.repartidor) === clave
  );
}

/**
 * El PUT /api/clientes/:id siempre graba latitud y longitud (null si no vienen)
 * y la zona. Hay que reenviarlas para no borrar coordenadas ni la zona.
 * No se envían envases: si vienen, la API los borra y los vuelve a crear.
 */
export function cuerpoReasignarRepartidor(
  cliente: ClienteTraspaso,
  nombreDestino: string
): Record<string, unknown> {
  const cuerpo: Record<string, unknown> = {
    repartidor: nombreDestino,
    latitud: cliente.latitud,
    longitud: cliente.longitud,
  };

  if (cliente.zona != null) {
    cuerpo.zona = cliente.zona;
  }

  return cuerpo;
}

/** Pendiente de rendición: no está anulada y su estado no es Finalizado. */
export function esVentaPendienteDeRendicion(venta: VentaCerradaResumen): boolean {
  if (venta.deleted_at) return false;
  return venta.estado !== 'Finalizado';
}

function numero(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim() && Number.isFinite(Number(value))) {
    return Number(value);
  }
  return null;
}

function parseCoord(value: unknown): number | null {
  if (value == null || value === '') return null;
  const parsed = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function parseZona(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim() && Number.isFinite(Number(value))) {
    return Number(value);
  }
  if (value && typeof value === 'object' && 'id' in value) {
    return numero((value as { id: unknown }).id);
  }
  return null;
}

function parseEstado(value: unknown): boolean | null {
  if (value === true || value === 1 || value === '1') return true;
  if (value === false || value === 0 || value === '0') return false;
  return null;
}

function parseCliente(item: unknown): ClienteTraspaso | null {
  if (!item || typeof item !== 'object') return null;
  const row = item as Record<string, unknown>;
  const id = numero(row.id);
  if (id == null) return null;

  return {
    id,
    nombre: typeof row.nombre === 'string' && row.nombre.trim() ? row.nombre.trim() : `Cliente ${id}`,
    repartidor: typeof row.repartidor === 'string' ? row.repartidor : null,
    latitud: parseCoord(row.latitud),
    longitud: parseCoord(row.longitud),
    zona: parseZona(row.zona),
    estado: parseEstado(row.estado),
  };
}

function assertListadoCompleto(payload: Record<string, unknown>, cantidad: number) {
  const total = numero(payload.total);
  if (total != null && cantidad < total) {
    throw new ListadoClientesIncompletoError(
      `El listado de clientes vino incompleto (${cantidad} de ${total}). No se da de baja para no dejar clientes sin mover.`
    );
  }

  const paginas = numero(payload.pages) ?? numero(payload.totalPages) ?? numero(payload.total_pages);
  if (paginas != null && paginas > 1) {
    throw new ListadoClientesIncompletoError(
      'El listado de clientes vino paginado. No se da de baja para no dejar clientes sin mover.'
    );
  }
}

/** Acepta el array completo de GET /api/clientes. Falla si la respuesta parece una página. */
export function parseListadoClientes(payload: unknown): ClienteTraspaso[] {
  if (Array.isArray(payload)) {
    return payload.map(parseCliente).filter((cliente): cliente is ClienteTraspaso => cliente != null);
  }

  if (payload && typeof payload === 'object') {
    const obj = payload as Record<string, unknown>;
    if (Array.isArray(obj.data)) {
      assertListadoCompleto(obj, obj.data.length);
      return obj.data.map(parseCliente).filter((cliente): cliente is ClienteTraspaso => cliente != null);
    }
  }

  throw new Error('No se pudo interpretar el listado de clientes.');
}

export function extraerVentasCerradas(payload: unknown): VentaCerradaResumen[] | null {
  if (!payload || typeof payload !== 'object') return null;
  const obj = payload as Record<string, unknown>;
  if (obj.success === false || !Array.isArray(obj.ventas_cerradas)) return null;

  return obj.ventas_cerradas.map((item) => {
    const row = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>;
    const deleted =
      row.deleted_at == null || row.deleted_at === ''
        ? null
        : String(row.deleted_at);
    return {
      estado: typeof row.estado === 'string' ? row.estado : null,
      deleted_at: deleted,
    };
  });
}

export function contarVentasPendientesRendicion(ventas: VentaCerradaResumen[]): number {
  return ventas.filter(esVentaPendienteDeRendicion).length;
}
