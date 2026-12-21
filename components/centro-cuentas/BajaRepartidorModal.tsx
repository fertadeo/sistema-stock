'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { authFetch, createApiUrl } from '@/lib/api/fetchWithAuth';
import {
  ClienteTraspaso,
  clientesAsignadosA,
  contarVentasPendientesRendicion,
  cuerpoReasignarRepartidor,
  extraerVentasCerradas,
  normalizarNombreRepartidor,
  parseListadoClientes,
} from '@/lib/repartidores/bajaRepartidor';

export type RepartidorDestino = {
  id: string;
  nombre: string;
  zona_reparto?: string;
};

export type UsuarioVinculado = {
  id: number;
  email: string;
  activo: boolean;
};

type FalloCliente = {
  id: number;
  nombre: string;
  motivo: string;
};

type LoginResultado = {
  email: string;
  ok: boolean;
  detalle?: string;
};

type ResultadoBaja = {
  movidos: number;
  fallidos: FalloCliente[];
  total: number;
  repartidorBaja: 'ok' | 'omitida' | 'error';
  repartidorDetalle?: string;
  desactivarLoginPedido: boolean;
  logins: LoginResultado[];
};

type Props = {
  repartidor: RepartidorDestino;
  destinos: RepartidorDestino[];
  usuariosVinculados: UsuarioVinculado[];
  currentUserId?: number;
  onClose: () => void;
  onCompleted: (resumen: string, completo: boolean) => void;
};

const LOTE = 4;
const FALLOS_VISIBLES = 12;

async function mensajeError(response: Response): Promise<string> {
  try {
    const data = await response.json();
    if (data && typeof data.message === 'string' && data.message.trim()) return data.message;
    if (data && typeof data.error === 'string' && data.error.trim()) return data.error;
  } catch {
    /* cuerpo vacío o no JSON */
  }
  return `Error HTTP ${response.status}`;
}

function textoClientes(cantidad: number): string {
  return cantidad === 1 ? '1 cliente' : `${cantidad} clientes`;
}

export default function BajaRepartidorModal({
  repartidor,
  destinos,
  usuariosVinculados,
  currentUserId,
  onClose,
  onCompleted,
}: Props) {
  const loginsDesactivables = useMemo(
    () => usuariosVinculados.filter((usuario) => usuario.activo && usuario.id !== currentUserId),
    [usuariosVinculados, currentUserId]
  );

  const [cargando, setCargando] = useState(true);
  const [errorCarga, setErrorCarga] = useState('');
  const [clientes, setClientes] = useState<ClienteTraspaso[]>([]);
  const [ventasPendientes, setVentasPendientes] = useState<number | null>(null);
  const [avisoVentas, setAvisoVentas] = useState('');
  const [destinoId, setDestinoId] = useState('');
  const cuentasAjenas = useMemo(
    () => usuariosVinculados.filter((usuario) => usuario.id !== currentUserId),
    [usuariosVinculados, currentUserId]
  );
  const [desactivarLogin, setDesactivarLogin] = useState(cuentasAjenas.length > 0);
  const [ejecutando, setEjecutando] = useState(false);
  const [progreso, setProgreso] = useState({ hechos: 0, total: 0, texto: '' });
  const [resultado, setResultado] = useState<ResultadoBaja | null>(null);

  const destino = destinos.find((item) => item.id === destinoId) ?? null;

  const cargaToken = useRef(0);
  const confirmando = useRef(false);

  const cargar = async () => {
    const token = cargaToken.current + 1;
    cargaToken.current = token;
    const sigue = () => cargaToken.current === token;

    setCargando(true);
    setErrorCarga('');
    setAvisoVentas('');
    setVentasPendientes(null);
    setClientes([]);

    const ventasPromise = authFetch(
      createApiUrl(`api/ventas-cerradas/repartidor/${repartidor.id}`)
    ).then(async (response) => {
      if (!response.ok) {
        throw new Error(await mensajeError(response));
      }
      const data = await response.json();
      const ventas = extraerVentasCerradas(data);
      if (!ventas) {
        throw new Error('No se pudo leer las ventas cerradas');
      }
      return contarVentasPendientesRendicion(ventas);
    });

    const clientesPromise = authFetch(createApiUrl('api/clientes')).then(async (response) => {
      if (!response.ok) {
        throw new Error(await mensajeError(response));
      }
      const data = await response.json();
      return parseListadoClientes(data);
    });

    const [clientesResult, ventasResult] = await Promise.allSettled([
      clientesPromise,
      ventasPromise,
    ]);

    if (!sigue()) return;

    if (clientesResult.status === 'rejected') {
      const motivo =
        clientesResult.reason instanceof Error
          ? clientesResult.reason.message
          : 'No se pudieron cargar los clientes';
      setErrorCarga(motivo);
      setCargando(false);
      return;
    }

    setClientes(clientesAsignadosA(clientesResult.value, repartidor.nombre));

    if (ventasResult.status === 'fulfilled') {
      setVentasPendientes(ventasResult.value);
      setAvisoVentas('');
    } else {
      setVentasPendientes(null);
      const motivo =
        ventasResult.reason instanceof Error
          ? ventasResult.reason.message
          : 'No se pudieron consultar las ventas cerradas';
      setAvisoVentas(
        `No se pudo verificar si hay ventas pendientes de rendición (${motivo}). Revisalo antes de confirmar: al dar de baja, Ventas Cerradas deja de listar a este repartidor.`
      );
    }

    setCargando(false);
  };

  useEffect(() => {
    setDesactivarLogin(cuentasAjenas.length > 0);
    void cargar();
    return () => {
      cargaToken.current += 1;
    };
  }, [repartidor.id]);

  const resumenClientes = useMemo(() => {
    const inactivos = clientes.filter((cliente) => cliente.estado === false).length;
    const sinCoordenadas = clientes.filter(
      (cliente) => cliente.latitud == null || cliente.longitud == null
    ).length;
    return { total: clientes.length, inactivos, sinCoordenadas };
  }, [clientes]);

  const muestra = clientes.slice(0, 6);

  const moverCliente = async (cliente: ClienteTraspaso, nombreDestino: string) => {
    const response = await authFetch(createApiUrl(`api/clientes/${cliente.id}`), {
      method: 'PUT',
      body: JSON.stringify(cuerpoReasignarRepartidor(cliente, nombreDestino)),
    });

    let data: unknown = null;
    try {
      data = await response.json();
    } catch {
      data = null;
    }

    if (!response.ok) {
      const row = (data && typeof data === 'object' ? data : {}) as { message?: string; error?: string };
      throw new Error(row.message || row.error || `Error HTTP ${response.status}`);
    }

    const repartidorRespuesta =
      data && typeof data === 'object' && typeof (data as { repartidor?: unknown }).repartidor === 'string'
        ? (data as { repartidor: string }).repartidor
        : null;

    if (
      repartidorRespuesta != null &&
      normalizarNombreRepartidor(repartidorRespuesta) !== normalizarNombreRepartidor(nombreDestino)
    ) {
      throw new Error('La respuesta no confirmó el repartidor destino');
    }

    if (repartidorRespuesta == null) {
      throw new Error('La API no confirmó la actualización del cliente');
    }
  };

  const desactivarFicha = async () => {
    const response = await authFetch(createApiUrl(`api/repartidores/${repartidor.id}`), {
      method: 'DELETE',
    });
    if (!response.ok) {
      throw new Error(await mensajeError(response));
    }
  };

  const desactivarUsuario = async (usuario: UsuarioVinculado) => {
    const response = await authFetch(createApiUrl(`api/users/${usuario.id}`), {
      method: 'PUT',
      body: JSON.stringify({ activo: false }),
    });
    if (!response.ok) {
      throw new Error(await mensajeError(response));
    }
  };

  const confirmar = async () => {
    if (confirmando.current) return;
    if (clientes.length > 0 && !destino) return;

    confirmando.current = true;
    setEjecutando(true);
    const fallidos: FalloCliente[] = [];
    let movidos = 0;
    let intentoBaja = false;
    const nombreDestino = destino?.nombre ?? '';
    try {

    if (clientes.length > 0) {
      setProgreso({ hechos: 0, total: clientes.length, texto: 'Transfiriendo clientes' });
      for (let i = 0; i < clientes.length; i += LOTE) {
        const lote = clientes.slice(i, i + LOTE);
        const resultados = await Promise.all(
          lote.map(async (cliente) => {
            try {
              await moverCliente(cliente, nombreDestino);
              return { ok: true as const };
            } catch (error) {
              return {
                ok: false as const,
                id: cliente.id,
                nombre: cliente.nombre,
                motivo: error instanceof Error ? error.message : 'Error al actualizar el cliente',
              };
            }
          })
        );

        resultados.forEach((item) => {
          if (item.ok) movidos += 1;
          else fallidos.push({ id: item.id, nombre: item.nombre, motivo: item.motivo });
        });

        setProgreso({
          hechos: Math.min(i + lote.length, clientes.length),
          total: clientes.length,
          texto: 'Transfiriendo clientes',
        });
      }
    }

    if (fallidos.length > 0) {
      const resumen = `No se dio de baja a ${repartidor.nombre}: se transfirieron ${movidos} de ${clientes.length} clientes y ${fallidos.length} quedaron sin mover.`;
      setResultado({
        movidos,
        fallidos,
        total: clientes.length,
        repartidorBaja: 'omitida',
        repartidorDetalle:
          'La ficha sigue activa porque quedaron clientes a su nombre. Podés reintentar: solo se vuelven a buscar los que todavía coinciden.',
        desactivarLoginPedido: desactivarLogin,
        logins: [],
      });
      setEjecutando(false);
      confirmando.current = false;
      onCompleted(resumen, false);
      return;
    }

    let repartidorBaja: ResultadoBaja['repartidorBaja'] = 'error';
    let repartidorDetalle: string | undefined;
    intentoBaja = true;
    setProgreso({
      hechos: clientes.length,
      total: Math.max(clientes.length, 1),
      texto: 'Dando de baja la ficha del repartidor',
    });

    try {
      await desactivarFicha();
      repartidorBaja = 'ok';
    } catch (error) {
      repartidorBaja = 'error';
      repartidorDetalle =
        error instanceof Error ? error.message : 'No se pudo desactivar la ficha del repartidor';
    }

    const logins: LoginResultado[] = [];
    if (desactivarLogin) {
      setProgreso((prev) => ({ ...prev, texto: 'Desactivando la cuenta de usuario' }));
      const yaInactivos = cuentasAjenas.filter((usuario) => !usuario.activo);
      yaInactivos.forEach((usuario) => {
        logins.push({ email: usuario.email, ok: true, detalle: 'Ya estaba inactiva' });
      });

      for (const usuario of loginsDesactivables) {
        try {
          await desactivarUsuario(usuario);
          logins.push({ email: usuario.email, ok: true });
        } catch (error) {
          logins.push({
            email: usuario.email,
            ok: false,
            detalle: error instanceof Error ? error.message : 'No se pudo desactivar el login',
          });
        }
      }
    }

    const partes = [
      clientes.length > 0
        ? `${textoClientes(movidos)} transferidos a ${nombreDestino}`
        : 'Sin clientes para transferir',
      repartidorBaja === 'ok'
        ? `ficha de ${repartidor.nombre} dada de baja`
        : `no se pudo dar de baja la ficha (${repartidorDetalle || 'error'})`,
    ];
    if (desactivarLogin) {
      const desactivados = logins.filter((item) => item.ok && !item.detalle).length;
      const yaEstaban = logins.filter((item) => item.ok && item.detalle).length;
      const mal = logins.filter((item) => !item.ok).length;
      if (mal > 0) {
        partes.push(
          desactivados === 1
            ? `login desactivado y ${mal} con error`
            : `${desactivados} logins desactivados y ${mal} con error`
        );
      } else if (desactivados > 0) {
        partes.push(desactivados === 1 ? 'login desactivado' : `${desactivados} logins desactivados`);
      } else if (yaEstaban > 0) {
        partes.push('el login ya estaba inactivo');
      } else {
        partes.push('no había una cuenta para desactivar');
      }
    } else {
      partes.push('login sin cambios');
    }

    const loginOk = !desactivarLogin || logins.every((item) => item.ok);
    const completo = repartidorBaja === 'ok' && loginOk;

    setResultado({
      movidos,
      fallidos,
      total: clientes.length,
      repartidorBaja,
      repartidorDetalle,
      desactivarLoginPedido: desactivarLogin,
      logins,
    });
    onCompleted(`${partes.join('. ')}.`, completo);
    } catch (error) {
      const motivo = error instanceof Error ? error.message : 'Error inesperado al dar de baja';
      setResultado({
        movidos,
        fallidos,
        total: clientes.length,
        repartidorBaja: intentoBaja ? 'error' : 'omitida',
        repartidorDetalle: intentoBaja
          ? motivo
          : `La ficha sigue activa. ${motivo} Podés reintentar: solo se vuelven a buscar los clientes que todavía coinciden.`,
        desactivarLoginPedido: desactivarLogin,
        logins: [],
      });
      onCompleted(
        `No se completó la baja de ${repartidor.nombre}: se transfirieron ${movidos} de ${clientes.length} clientes. ${motivo}`,
        false
      );
    } finally {
      confirmando.current = false;
      setEjecutando(false);
    }
  };

  const cerrar = () => {
    if (ejecutando) return;
    onClose();
  };

  const porcentaje =
    progreso.total > 0 ? Math.round((progreso.hechos / progreso.total) * 100) : 0;
  const puedeConfirmar =
    !cargando && !errorCarga && !ejecutando && (clientes.length === 0 || Boolean(destino));

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="baja-repartidor-titulo"
        className="flex flex-col w-full max-w-lg max-h-[90vh] bg-white rounded-xl shadow-xl"
      >
        <div className="px-6 pt-6 pb-3">
          <h3 id="baja-repartidor-titulo" className="text-lg font-semibold text-gray-900">
            Dar de baja repartidor
          </h3>
          <p className="mt-1 text-sm text-gray-600">
            {repartidor.nombre}
            {repartidor.zona_reparto ? ` · ${repartidor.zona_reparto}` : ''}
          </p>
        </div>

        <div className="flex-1 px-6 pb-4 space-y-4 overflow-y-auto">
          {resultado ? (
            <ResultadoPanel resultado={resultado} repartidor={repartidor.nombre} destino={destino?.nombre} />
          ) : (
            <>
              {cargando && (
                <p className="text-sm text-gray-500">
                  Buscando todos los clientes de {repartidor.nombre} y sus ventas cerradas...
                </p>
              )}

              {errorCarga && (
                <div className="p-3 text-sm text-red-700 bg-red-50 rounded-lg border border-red-200">
                  <p>{errorCarga}</p>
                  <button
                    type="button"
                    onClick={() => void cargar()}
                    className="mt-2 font-medium text-red-800 underline"
                  >
                    Reintentar
                  </button>
                </div>
              )}

              {!cargando && !errorCarga && (
                <>
                  <div className="p-3 text-sm text-gray-800 bg-gray-50 rounded-lg border border-gray-200">
                    {resumenClientes.total === 0 ? (
                      <p>No tiene clientes asignados. Se da de baja la ficha sin transferir.</p>
                    ) : (
                      <>
                        <p className="font-medium text-gray-900">
                          Se van a transferir {textoClientes(resumenClientes.total)}.
                        </p>
                        <p className="mt-1 text-gray-600">
                          Incluye inactivos ({resumenClientes.inactivos}), sin coordenadas (
                          {resumenClientes.sinCoordenadas}) y fuera de zona. La comparación es por
                          nombre, sin distinguir mayúsculas.
                        </p>
                        {muestra.length > 0 && (
                          <ul className="mt-2 space-y-0.5 text-gray-700">
                            {muestra.map((cliente) => (
                              <li key={cliente.id}>
                                {cliente.nombre}
                                {cliente.estado === false ? ' (inactivo)' : ''}
                              </li>
                            ))}
                            {clientes.length > muestra.length && (
                              <li className="text-gray-500">
                                y {clientes.length - muestra.length} más
                              </li>
                            )}
                          </ul>
                        )}
                      </>
                    )}
                  </div>

                  {ventasPendientes != null && ventasPendientes > 0 && (
                    <div role="alert" className="p-3 text-sm text-red-800 bg-red-50 rounded-lg border border-red-300">
                      <p className="font-semibold">
                        Tiene {ventasPendientes === 1 ? '1 venta cerrada' : `${ventasPendientes} ventas cerradas`} pendiente{ventasPendientes === 1 ? '' : 's'} de rendición.
                      </p>
                      <p className="mt-1">
                        El estado no es Finalizado. Al desactivarlo, Ventas Cerradas deja de
                        listarlo. Podés continuar si confirmás.
                      </p>
                    </div>
                  )}

                  {ventasPendientes === 0 && (
                    <p className="text-sm text-green-800">
                      No tiene ventas cerradas pendientes de rendición.
                    </p>
                  )}

                  {avisoVentas && (
                    <div role="alert" className="p-3 text-sm text-amber-900 bg-amber-50 rounded-lg border border-amber-300">
                      {avisoVentas}
                    </div>
                  )}

                  {clientes.length > 0 && (
                    <div>
                      <label htmlFor="baja-destino" className="block mb-1 text-sm font-medium text-gray-700">
                        Repartidor destino
                      </label>
                      {destinos.length === 0 ? (
                        <p className="text-sm text-red-700">
                          Necesitás otro repartidor activo para recibir los clientes.
                        </p>
                      ) : (
                        <select
                          id="baja-destino"
                          value={destinoId}
                          onChange={(event) => setDestinoId(event.target.value)}
                          disabled={ejecutando}
                          className="w-full px-3 py-2 rounded-lg border border-gray-300 focus:outline-none focus:ring-2 focus:ring-teal-500"
                        >
                          <option value="">Seleccionar repartidor destino</option>
                          {destinos.map((item) => (
                            <option key={item.id} value={item.id}>
                              {item.nombre}
                              {item.zona_reparto ? ` (${item.zona_reparto})` : ''}
                            </option>
                          ))}
                        </select>
                      )}
                      <p className="mt-1 text-xs text-gray-500">
                        Los clientes quedan con el nombre exacto del destino.
                      </p>
                    </div>
                  )}

                  {usuariosVinculados.length === 0 ? (
                    <p className="text-sm text-gray-600">
                      Este repartidor no tiene una cuenta de usuario vinculada.
                    </p>
                  ) : (
                    <div className="flex gap-3 items-start p-3 rounded-lg border border-gray-200">
                      <input
                        id="baja-desactivar-login"
                        type="checkbox"
                        className="mt-1"
                        checked={desactivarLogin}
                        disabled={ejecutando || cuentasAjenas.length === 0}
                        onChange={(event) => setDesactivarLogin(event.target.checked)}
                      />
                      <label htmlFor="baja-desactivar-login" className="cursor-pointer">
                        <span className="block text-sm font-medium text-gray-900">
                          Desactivar también su cuenta de usuario (login)
                        </span>
                        <span className="block mt-0.5 text-xs text-gray-600">
                          {cuentasAjenas.length > 0
                            ? cuentasAjenas.map((usuario) => usuario.email).join(', ')
                            : usuariosVinculados.map((usuario) => usuario.email).join(', ')}
                          {cuentasAjenas.length === 0
                            ? '. No se desactiva tu propia sesión.'
                            : '. No va a poder iniciar sesión.'}
                        </span>
                      </label>
                    </div>
                  )}

                  {ejecutando && (
                    <div aria-live="polite">
                      <p className="text-sm font-medium text-gray-800">
                        {progreso.texto}
                        {progreso.total > 0 ? ` · ${progreso.hechos} de ${progreso.total}` : ''}
                      </p>
                      <div className="h-2 mt-2 overflow-hidden bg-gray-100 rounded-full">
                        <div
                          className="h-full bg-teal-600 transition-all"
                          style={{ width: `${porcentaje}%` }}
                        />
                      </div>
                      <p className="mt-1 text-xs text-gray-500">No cierres esta ventana.</p>
                    </div>
                  )}
                </>
              )}
            </>
          )}
        </div>

        <div className="flex gap-3 px-6 py-4 border-t border-gray-100">
          {resultado ? (
            <>
              {resultado.repartidorBaja === 'omitida' && (
                <button
                  type="button"
                  onClick={() => {
                    setResultado(null);
                    void cargar();
                  }}
                  className="flex-1 px-4 py-2 font-medium text-white bg-teal-600 rounded-lg hover:bg-teal-700"
                >
                  Reintentar los que faltan
                </button>
              )}
              <button
                type="button"
                onClick={cerrar}
                className={`flex-1 px-4 py-2 font-medium rounded-lg ${
                  resultado.repartidorBaja === 'omitida'
                    ? 'text-gray-700 bg-gray-100 hover:bg-gray-200'
                    : 'text-white bg-teal-600 hover:bg-teal-700'
                }`}
              >
                Cerrar
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={cerrar}
                disabled={ejecutando}
                className="flex-1 px-4 py-2 text-gray-700 bg-gray-100 rounded-lg hover:bg-gray-200 disabled:opacity-60"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={() => void confirmar()}
                disabled={!puedeConfirmar}
                className="flex-1 px-4 py-2 font-medium text-white bg-red-600 rounded-lg hover:bg-red-700 disabled:opacity-60"
              >
                {ejecutando ? 'Procesando...' : 'Dar de baja repartidor'}
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

function ResultadoPanel({
  resultado,
  repartidor,
  destino,
}: {
  resultado: ResultadoBaja;
  repartidor: string;
  destino?: string;
}) {
  const ok = resultado.fallidos.length === 0 && resultado.repartidorBaja === 'ok';
  const loginsFallidos = resultado.logins.filter((item) => !item.ok);

  return (
    <div className="space-y-3 text-sm">
      <div
        className={`p-3 rounded-lg border ${
          ok ? 'text-green-800 bg-green-50 border-green-200' : 'text-amber-900 bg-amber-50 border-amber-200'
        }`}
      >
        <p className="font-semibold">{ok ? 'Baja completada' : 'La baja quedó incompleta'}</p>
        <ul className="mt-2 space-y-1">
          <li>
            Clientes transferidos: {resultado.movidos}
            {destino ? ` a ${destino}` : ''}
            {resultado.total > 0 ? ` de ${resultado.total}` : ''}
          </li>
          <li>
            Ficha de {repartidor}:{' '}
            {resultado.repartidorBaja === 'ok'
              ? 'dada de baja'
              : resultado.repartidorBaja === 'omitida'
                ? 'sigue activa'
                : 'no se pudo desactivar'}
            {resultado.repartidorDetalle ? `. ${resultado.repartidorDetalle}` : ''}
          </li>
          <li>
            Login:{' '}
            {!resultado.desactivarLoginPedido
              ? 'no se modificó'
              : resultado.logins.length === 0
                ? 'no había una cuenta para desactivar'
                : resultado.logins
                    .map((item) =>
                      item.ok
                        ? `${item.email}${item.detalle ? ` (${item.detalle})` : ' desactivado'}`
                        : `${item.email} falló`
                    )
                    .join('; ')}
          </li>
        </ul>
      </div>

      {resultado.fallidos.length > 0 && (
        <div className="p-3 text-red-800 bg-red-50 rounded-lg border border-red-200">
          <p className="font-semibold">
            {resultado.fallidos.length === 1
              ? '1 cliente no se movió'
              : `${resultado.fallidos.length} clientes no se movieron`}
          </p>
          <ul className="mt-2 space-y-1">
            {resultado.fallidos.slice(0, FALLOS_VISIBLES).map((fallo) => (
              <li key={fallo.id}>
                {fallo.nombre} (#{fallo.id}): {fallo.motivo}
              </li>
            ))}
            {resultado.fallidos.length > FALLOS_VISIBLES && (
              <li>y {resultado.fallidos.length - FALLOS_VISIBLES} más</li>
            )}
          </ul>
        </div>
      )}

      {loginsFallidos.length > 0 && (
        <div className="p-3 text-red-800 bg-red-50 rounded-lg border border-red-200">
          <p className="font-semibold">No se pudo desactivar el login</p>
          <ul className="mt-2 space-y-1">
            {loginsFallidos.map((item) => (
              <li key={item.email}>
                {item.email}: {item.detalle}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
