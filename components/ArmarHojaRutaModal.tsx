'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { authFetch, createApiUrl } from '@/lib/api/fetchWithAuth';
import {
  COLUMNAS_HOJA_RUTA_DEFAULT,
  ColumnaHojaRuta,
  ETIQUETAS_COLUMNAS_HOJA_RUTA,
  ClienteHojaRuta,
  descargarHojasRutaExcel,
  formatearMontoFiado,
  lunesDelMes,
} from '@/lib/export/excelHojaRuta';
import { ORIGEN_RUTA, optimizarRutaVecinoMasCercano } from '@/lib/map/optimizarRuta';
import { nombresCoinciden } from '@/lib/map/repartidorMarkers';

type ClienteRuta = {
  id: number;
  nombre: string;
  direccion: string;
  telefono: string;
  repartidor: string | null;
  latitud: number | null;
  longitud: number | null;
  piso?: string | null;
  departamento?: string | null;
};

type ClienteExcel = ClienteRuta & ClienteHojaRuta;

type PreviewExport = {
  grupos: { repartidor: string; clientes: ClienteExcel[] }[];
  anio: number;
  mes: number;
  zona: string;
  nombreArchivo: string;
  deudasOk: boolean;
};

type ClienteRutaConCoords = ClienteRuta & { latitud: number; longitud: number };

function tieneCoordenadas(c: ClienteRuta): c is ClienteRutaConCoords {
  return (
    c.latitud != null &&
    c.longitud != null &&
    Number.isFinite(c.latitud) &&
    Number.isFinite(c.longitud) &&
    !(c.latitud === 0 && c.longitud === 0)
  );
}

/** Optimiza los que tienen coords; los sin ubicación van al final (por nombre). */
function ordenarGrupoRuta(lista: ClienteRuta[]): ClienteRuta[] {
  const conCoords = lista.filter(tieneCoordenadas);
  const sinCoords = lista
    .filter((c) => !tieneCoordenadas(c))
    .sort((a, b) => (a.nombre || '').localeCompare(b.nombre || ''));
  return [...optimizarRutaVecinoMasCercano(conCoords, ORIGEN_RUTA), ...sinCoords];
}

type RepartidorOption = {
  id: number;
  nombre: string;
};

type Props = {
  open: boolean;
  onClose: () => void;
  clientes: ClienteRuta[];
  repartidores: RepartidorOption[];
  /** Repartidor preseleccionado al abrir (opcional). */
  repartidorInicial?: string;
  /** Callback opcional para dibujar la ruta en el mapa. */
  onRutaGenerada?: (ruta: ClienteRuta[]) => void | Promise<void>;
};

const SIN_REPARTIDOR = 'Sin repartidor';

function nombreGrupo(repartidor: string | null | undefined): string {
  const nom = (repartidor || '').trim();
  return nom || SIN_REPARTIDOR;
}

export default function ArmarHojaRutaModal({
  open,
  onClose,
  clientes,
  repartidores,
  repartidorInicial = 'todos',
  onRutaGenerada,
}: Props) {
  const [filtroRep, setFiltroRep] = useState('todos');
  const [busqueda, setBusqueda] = useState('');
  const [seleccionados, setSeleccionados] = useState<Set<number>>(new Set());
  const [ordenRutaIds, setOrdenRutaIds] = useState<number[] | null>(null);
  const [exportando, setExportando] = useState(false);
  const [error, setError] = useState('');
  const [exito, setExito] = useState('');
  const [preview, setPreview] = useState<PreviewExport | null>(null);
  const [columnasExcel, setColumnasExcel] = useState<ColumnaHojaRuta[]>([
    ...COLUMNAS_HOJA_RUTA_DEFAULT,
  ]);

  const clientesPorRepartidor = useMemo(() => {
    if (filtroRep === 'todos') return clientes;
    if (filtroRep === SIN_REPARTIDOR) {
      return clientes.filter((c) => !(c.repartidor || '').trim());
    }
    return clientes.filter((c) => nombresCoinciden(c.repartidor, filtroRep));
  }, [clientes, filtroRep]);

  const textoBusqueda = busqueda.trim().toLowerCase();

  const clientesFiltrados = useMemo(() => {
    if (!textoBusqueda) return clientesPorRepartidor;
    return clientesPorRepartidor.filter((c) => {
      const nombre = (c.nombre || '').toLowerCase();
      const direccion = (c.direccion || '').toLowerCase();
      const telefono = (c.telefono || '').toLowerCase();
      const id = String(c.id);
      return (
        nombre.includes(textoBusqueda) ||
        direccion.includes(textoBusqueda) ||
        telefono.includes(textoBusqueda) ||
        id.includes(textoBusqueda)
      );
    });
  }, [clientesPorRepartidor, textoBusqueda]);

  useEffect(() => {
    if (!open) return;
    setError('');
    setExito('');
    setOrdenRutaIds(null);
    setBusqueda('');
    setPreview(null);
    setColumnasExcel([...COLUMNAS_HOJA_RUTA_DEFAULT]);
    const inicial =
      repartidorInicial && repartidorInicial !== 'todos'
        ? repartidorInicial
        : 'todos';
    setFiltroRep(inicial);
  }, [open, repartidorInicial]);

  // Solo al abrir o cambiar repartidor — no al refrescar la lista ni al buscar
  useEffect(() => {
    if (!open) return;
    setSeleccionados(new Set(clientesPorRepartidor.map((c) => c.id)));
    setOrdenRutaIds(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, filtroRep]);

  const ordenIndex = useMemo(() => {
    const map = new Map<number, number>();
    if (!ordenRutaIds) return map;
    ordenRutaIds.forEach((id, idx) => map.set(id, idx + 1));
    return map;
  }, [ordenRutaIds]);

  const listaOrdenada = useMemo(() => {
    if (!ordenRutaIds) {
      return [...clientesFiltrados].sort((a, b) =>
        (a.nombre || '').localeCompare(b.nombre || '')
      );
    }
    const porId = new Map(clientesFiltrados.map((c) => [c.id, c]));
    const ordenados: ClienteRuta[] = [];
    for (const id of ordenRutaIds) {
      const c = porId.get(id);
      if (c) ordenados.push(c);
    }
    for (const c of clientesFiltrados) {
      if (!ordenIndex.has(c.id)) ordenados.push(c);
    }
    return ordenados;
  }, [clientesFiltrados, ordenRutaIds, ordenIndex]);

  const seleccionadosLista = useMemo(
    () => clientesPorRepartidor.filter((c) => seleccionados.has(c.id)),
    [clientesPorRepartidor, seleccionados]
  );

  const opcionesRep = useMemo(() => {
    const nombres = repartidores
      .map((r) => r.nombre.trim())
      .filter(Boolean)
      .sort((a, b) => a.localeCompare(b));
    return ['todos', ...nombres, SIN_REPARTIDOR];
  }, [repartidores]);

  const previewClientes = useMemo(
    () => (preview ? preview.grupos.flatMap((g) => g.clientes) : []),
    [preview]
  );

  const previewLunes = useMemo(
    () => (preview ? lunesDelMes(preview.anio, preview.mes) : []),
    [preview]
  );

  const previewTotalFiado = useMemo(
    () => previewClientes.reduce((acc, c) => acc + (Number(c.deuda_anterior) || 0), 0),
    [previewClientes]
  );

  const previewConFiado = useMemo(
    () => previewClientes.filter((c) => (Number(c.deuda_anterior) || 0) > 0).length,
    [previewClientes]
  );

  if (!open) return null;

  const toggle = (id: number) => {
    setSeleccionados((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
    setOrdenRutaIds(null);
  };

  const seleccionarTodos = () => {
    // Con búsqueda activa: suma los visibles; sin búsqueda: todos del repartidor
    setSeleccionados((prev) => {
      if (!textoBusqueda) {
        return new Set(clientesPorRepartidor.map((c) => c.id));
      }
      const next = new Set(prev);
      for (const c of clientesFiltrados) next.add(c.id);
      return next;
    });
    setOrdenRutaIds(null);
  };

  const deseleccionarTodos = () => {
    if (!textoBusqueda) {
      setSeleccionados(new Set());
    } else {
      setSeleccionados((prev) => {
        const next = new Set(prev);
        for (const c of clientesFiltrados) next.delete(c.id);
        return next;
      });
    }
    setOrdenRutaIds(null);
  };

  /** Misma lógica que el Excel: si hay varios repartidores, una ruta por cada uno y se concatenan. */
  const construirRutaYGrupos = (sel: ClienteRuta[]) => {
    if (filtroRep !== 'todos') {
      const ruta = ordenarGrupoRuta(sel);
      return {
        ruta,
        grupos: [{ repartidor: filtroRep, clientes: ruta }],
      };
    }
    const porRep = new Map<string, ClienteRuta[]>();
    for (const c of sel) {
      const g = nombreGrupo(c.repartidor);
      const lista = porRep.get(g) || [];
      lista.push(c);
      porRep.set(g, lista);
    }
    const grupos = Array.from(porRep.entries())
      .sort(([a], [b]) => {
        if (a === SIN_REPARTIDOR) return 1;
        if (b === SIN_REPARTIDOR) return -1;
        return a.localeCompare(b);
      })
      .map(([repartidor, lista]) => ({
        repartidor,
        clientes: ordenarGrupoRuta(lista),
      }));
    return {
      ruta: grupos.flatMap((g) => g.clientes),
      grupos,
    };
  };

  const armarRuta = (): ClienteRuta[] => {
    const sel = clientesPorRepartidor.filter((c) => seleccionados.has(c.id));
    if (sel.length === 0) {
      setError('Seleccioná al menos un cliente');
      return [];
    }
    const { ruta } = construirRutaYGrupos(sel);
    setOrdenRutaIds(ruta.map((c) => c.id));
    const sinCoords = ruta.filter((c) => !tieneCoordenadas(c)).length;
    setError('');
    const base =
      filtroRep === 'todos'
        ? `Ruta armada: ${ruta.length} paradas (una secuencia por repartidor, desde la sodería).`
        : `Ruta armada: ${ruta.length} paradas desde la sodería (vecino más cercano).`;
    setExito(
      sinCoords > 0
        ? `${base} ${sinCoords} sin coordenadas van al final (no se dibujan en el mapa).`
        : base
    );
    return ruta;
  };

  const cargarDeudas = async (ids: number[]) => {
    const deudaPorId = new Map<
      number,
      { repartidor_anterior: string | null; deuda_anterior: number }
    >();
    let ok = false;
    try {
      const response = await authFetch(createApiUrl('/api/clientes/deudas-delegacion'), {
        method: 'POST',
        body: JSON.stringify({ cliente_ids: ids }),
      });
      const json = await response.json().catch(() => ({}));
      if (response.ok && json.success !== false && Array.isArray(json.data)) {
        ok = true;
        for (const row of json.data) {
          const id = Number(row.cliente_id);
          if (!id) continue;
          deudaPorId.set(id, {
            repartidor_anterior:
              typeof row.repartidor_anterior === 'string' ? row.repartidor_anterior : null,
            deuda_anterior: Number(row.deuda_anterior) || 0,
          });
        }
      }
    } catch (err) {
      console.error('No se pudieron cargar fiados:', err);
    }
    return { deudaPorId, ok };
  };

  const toggleColumnaExcel = (col: ColumnaHojaRuta) => {
    setColumnasExcel((prev) => {
      if (prev.includes(col)) {
        // Nombre siempre queda
        if (col === 'nombre') return prev;
        const next = prev.filter((c) => c !== col);
        return next.length > 0 ? next : prev;
      }
      const orden = COLUMNAS_HOJA_RUTA_DEFAULT;
      return orden.filter((c) => c === col || prev.includes(c));
    });
  };

  const prepararPreviewExcel = async () => {
    if (seleccionadosLista.length === 0) {
      setError('Seleccioná al menos un cliente');
      return;
    }
    setExportando(true);
    setError('');
    setExito('');
    try {
      const sel = clientesPorRepartidor.filter((c) => seleccionados.has(c.id));
      const ordenValido =
        ordenRutaIds &&
        ordenRutaIds.length === sel.length &&
        sel.every((c) => ordenIndex.has(c.id));

      const { ruta, grupos } = ordenValido
        ? (() => {
            const porId = new Map(sel.map((c) => [c.id, c]));
            const rutaOrdenada = ordenRutaIds!
              .map((id) => porId.get(id))
              .filter((c): c is ClienteRuta => c != null);
            if (filtroRep !== 'todos') {
              return {
                ruta: rutaOrdenada,
                grupos: [{ repartidor: filtroRep, clientes: rutaOrdenada }],
              };
            }
            const gruposOrdenados: { repartidor: string; clientes: ClienteRuta[] }[] = [];
            const idxPorGrupo = new Map<string, number>();
            for (const c of rutaOrdenada) {
              const g = nombreGrupo(c.repartidor);
              let idx = idxPorGrupo.get(g);
              if (idx === undefined) {
                idx = gruposOrdenados.length;
                idxPorGrupo.set(g, idx);
                gruposOrdenados.push({ repartidor: g, clientes: [] });
              }
              gruposOrdenados[idx].clientes.push(c);
            }
            return { ruta: rutaOrdenada, grupos: gruposOrdenados };
          })()
        : construirRutaYGrupos(sel);

      if (ruta.length === 0) return;
      setOrdenRutaIds(ruta.map((c) => c.id));

      if (onRutaGenerada) {
        await onRutaGenerada(ruta);
      }

      const { deudaPorId, ok: deudasOk } = await cargarDeudas(ruta.map((c) => c.id));
      if (!deudasOk) {
        setError(
          'No se pudieron cargar los fiados. Podés seguir y exportar con Fiado $ en 0, o cancelar.'
        );
      }

      const conDeuda = (c: ClienteRuta): ClienteExcel => {
        const d = deudaPorId.get(c.id);
        return {
          ...c,
          repartidor_anterior: d?.repartidor_anterior ?? c.repartidor,
          deuda_anterior: d?.deuda_anterior ?? 0,
        };
      };

      const ahora = new Date();
      const anio = ahora.getFullYear();
      const mes = ahora.getMonth() + 1;
      const zona = filtroRep === 'todos' ? 'Selección' : filtroRep;
      const nombreArchivo =
        filtroRep === 'todos'
          ? `hoja_ruta_seleccion_${anio}-${String(mes).padStart(2, '0')}`
          : `hoja_ruta_${filtroRep.replace(/\s+/g, '_')}_${anio}-${String(mes).padStart(2, '0')}`;

      if (!columnasExcel.includes('fiado')) {
        setColumnasExcel([...COLUMNAS_HOJA_RUTA_DEFAULT]);
      }

      setPreview({
        grupos: grupos.map((g) => ({
          repartidor: g.repartidor,
          clientes: g.clientes.map(conDeuda),
        })),
        anio,
        mes,
        zona,
        nombreArchivo,
        deudasOk,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo preparar el Excel');
    } finally {
      setExportando(false);
    }
  };

  const confirmarDescargaExcel = () => {
    if (!preview) return;
    if (columnasExcel.length === 0) {
      setError('Elegí al menos una columna');
      return;
    }
    try {
      descargarHojasRutaExcel(preview.grupos, {
        anio: preview.anio,
        mes: preview.mes,
        zona: preview.zona,
        diaReparto: 'ruta',
        nombreArchivo: preview.nombreArchivo,
        columnas: columnasExcel,
        incluirDeudaDelegacion: columnasExcel.includes('fiado'),
      });
      const total = preview.grupos.reduce((acc, g) => acc + g.clientes.length, 0);
      const totalFiado = preview.grupos.reduce(
        (acc, g) =>
          acc + g.clientes.reduce((s, c) => s + (Number(c.deuda_anterior) || 0), 0),
        0
      );
      setExito(
        `Excel listo: ${total} clientes · Fiado total $${formatearMontoFiado(totalFiado)}.`
      );
      setPreview(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo exportar el Excel');
    }
  };

  if (preview) {
    const filasPreview = previewClientes.slice(0, 12);
    return (
      <div className="fixed inset-0 z-[2100] flex items-center justify-center bg-black/40 p-3 sm:p-4">
        <div className="flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-xl bg-white shadow-xl">
          <div className="border-b border-gray-100 px-4 py-3">
            <h2 className="text-lg font-semibold text-gray-900">Vista previa del Excel</h2>
            <p className="text-sm text-gray-500">
              Revisá los fiados y elegí qué columnas incluir antes de descargar.
            </p>
          </div>

          <div className="space-y-3 overflow-y-auto px-4 py-4">
            {!preview.deudasOk && (
              <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">
                No se pudieron cargar los fiados desde el servidor. Los montos pueden aparecer en
                $0,00.
              </p>
            )}

            <div className="flex flex-wrap gap-3 rounded-lg border border-gray-200 bg-gray-50 px-3 py-2 text-sm">
              <span>
                <strong>{previewClientes.length}</strong> clientes
              </span>
              <span>
                <strong>{previewConFiado}</strong> con fiado
              </span>
              <span className="font-semibold text-red-700">
                Total fiado ${formatearMontoFiado(previewTotalFiado)}
              </span>
            </div>

            <div>
              <p className="mb-2 text-sm font-medium text-gray-700">Columnas del Excel</p>
              <div className="flex flex-wrap gap-2">
                {COLUMNAS_HOJA_RUTA_DEFAULT.map((col) => {
                  const checked = columnasExcel.includes(col);
                  const disabled = col === 'nombre';
                  return (
                    <label
                      key={col}
                      className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs ${
                        checked
                          ? 'border-green-300 bg-green-50 text-green-900'
                          : 'border-gray-200 bg-white text-gray-600'
                      } ${disabled ? 'opacity-70' : 'cursor-pointer'}`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        disabled={disabled}
                        onChange={() => toggleColumnaExcel(col)}
                        className="rounded"
                      />
                      {ETIQUETAS_COLUMNAS_HOJA_RUTA[col]}
                    </label>
                  );
                })}
              </div>
            </div>

            <div className="overflow-x-auto rounded-lg border border-gray-200">
              <table className="min-w-full border-collapse text-left text-xs">
                <thead className="bg-slate-100 text-gray-700">
                  <tr>
                    {columnasExcel.flatMap((col) => {
                      if (col === 'fechas') {
                        return previewLunes.slice(0, 2).map((fecha) => (
                          <th
                            key={`${col}-${fecha.toISOString()}`}
                            className="whitespace-nowrap border-b border-gray-200 px-2 py-2 font-semibold"
                          >
                            {String(fecha.getDate()).padStart(2, '0')}/
                            {String(fecha.getMonth() + 1).padStart(2, '0')}
                          </th>
                        ));
                      }
                      return [
                        <th
                          key={col}
                          className="whitespace-nowrap border-b border-gray-200 px-2 py-2 font-semibold"
                        >
                          {col === 'fiado'
                            ? 'Fiado $'
                            : col === 'repartidor_anterior'
                              ? 'Rep. / fiado de'
                              : ETIQUETAS_COLUMNAS_HOJA_RUTA[col]}
                        </th>,
                      ];
                    })}
                  </tr>
                </thead>
                <tbody>
                  {filasPreview.map((c, idx) => (
                    <tr key={c.id} className="odd:bg-white even:bg-slate-50">
                      {columnasExcel.flatMap((col) => {
                        if (col === 'fechas') {
                          return previewLunes.slice(0, 2).map((fecha) => (
                            <td
                              key={`${c.id}-${fecha.toISOString()}`}
                              className="border-b border-gray-100 px-2 py-1.5 text-gray-300"
                            >
                              —
                            </td>
                          ));
                        }
                        if (col === 'numero') {
                          return [
                            <td key={col} className="border-b border-gray-100 px-2 py-1.5 text-gray-500">
                              {idx + 1}
                            </td>,
                          ];
                        }
                        if (col === 'nombre') {
                          return [
                            <td key={col} className="border-b border-gray-100 px-2 py-1.5 font-medium">
                              {c.nombre || `Cliente ${c.id}`}
                            </td>,
                          ];
                        }
                        if (col === 'direccion') {
                          return [
                            <td key={col} className="max-w-[180px] truncate border-b border-gray-100 px-2 py-1.5">
                              {c.direccion || '—'}
                            </td>,
                          ];
                        }
                        if (col === 'telefono') {
                          return [
                            <td key={col} className="border-b border-gray-100 px-2 py-1.5">
                              {c.telefono || '—'}
                            </td>,
                          ];
                        }
                        if (col === 'repartidor_anterior') {
                          return [
                            <td key={col} className="border-b border-gray-100 px-2 py-1.5">
                              {c.repartidor_anterior || c.repartidor || 'Sin repartidor'}
                            </td>,
                          ];
                        }
                        if (col === 'fiado') {
                          const monto = Number(c.deuda_anterior) || 0;
                          return [
                            <td
                              key={col}
                              className={`border-b border-gray-100 px-2 py-1.5 text-right font-semibold ${
                                monto > 0 ? 'text-red-700' : 'text-gray-400'
                              }`}
                            >
                              ${formatearMontoFiado(monto)}
                            </td>,
                          ];
                        }
                        return [
                          <td key={col} className="border-b border-gray-100 px-2 py-1.5 text-gray-300">
                            —
                          </td>,
                        ];
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
              {previewClientes.length > filasPreview.length ? (
                <p className="border-t border-gray-100 px-3 py-2 text-xs text-gray-500">
                  Mostrando {filasPreview.length} de {previewClientes.length} filas. El Excel
                  incluye todos.
                </p>
              ) : null}
            </div>

            {error && (
              <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
                {error}
              </p>
            )}
          </div>

          <div className="flex flex-col gap-2 border-t border-gray-100 px-4 py-3 sm:flex-row">
            <button
              type="button"
              onClick={() => {
                setPreview(null);
                setError('');
              }}
              className="w-full rounded-lg bg-gray-100 px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-200"
            >
              Volver
            </button>
            <button
              type="button"
              onClick={confirmarDescargaExcel}
              disabled={!columnasExcel.includes('nombre')}
              className="w-full rounded-lg bg-green-600 px-4 py-2 text-sm font-medium text-white hover:bg-green-700 disabled:opacity-50"
            >
              Descargar Excel
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="fixed inset-0 z-[2100] flex items-center justify-center bg-black/40 p-3 sm:p-4">
      <div className="flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-xl bg-white shadow-xl">
        <div className="border-b border-gray-100 px-4 py-3">
          <h2 className="text-lg font-semibold text-gray-900">Armar hoja de ruta</h2>
          <p className="text-sm text-gray-500">
            Listá clientes, seleccioná y ordená por proximidad desde la sodería.
          </p>
        </div>

        <div className="space-y-3 overflow-y-auto px-4 py-4">
          <div>
            <label htmlFor="hoja-ruta-rep" className="mb-1 block text-sm font-medium text-gray-700">
              Repartidor
            </label>
            <select
              id="hoja-ruta-rep"
              value={filtroRep}
              onChange={(e) => setFiltroRep(e.target.value)}
              className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm"
            >
              {opcionesRep.map((r) => (
                <option key={r} value={r}>
                  {r === 'todos' ? 'Todos los repartidores' : r}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="hoja-ruta-buscar" className="mb-1 block text-sm font-medium text-gray-700">
              Buscar cliente
            </label>
            <input
              id="hoja-ruta-buscar"
              type="search"
              value={busqueda}
              onChange={(e) => setBusqueda(e.target.value)}
              placeholder="Nombre, dirección o teléfono…"
              className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm"
              autoComplete="off"
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm font-medium text-gray-700">
              {seleccionadosLista.length}/{clientesPorRepartidor.length} seleccionados
              {textoBusqueda ? ` · ${clientesFiltrados.length} visibles` : ''}
              {ordenRutaIds ? ` · ${ordenRutaIds.length} en ruta` : ''}
            </p>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={seleccionarTodos}
                className="rounded-lg bg-gray-100 px-2.5 py-1 text-xs font-medium text-gray-700 hover:bg-gray-200"
              >
                Todos
              </button>
              <button
                type="button"
                onClick={deseleccionarTodos}
                className="rounded-lg bg-gray-100 px-2.5 py-1 text-xs font-medium text-gray-700 hover:bg-gray-200"
              >
                Ninguno
              </button>
            </div>
          </div>

          <ul className="max-h-64 space-y-0 overflow-y-auto rounded-lg border border-gray-200">
            {listaOrdenada.length === 0 ? (
              <li className="px-3 py-6 text-center text-sm text-gray-500">
                {textoBusqueda
                  ? 'Ningún cliente coincide con la búsqueda.'
                  : 'No hay clientes para este filtro.'}
              </li>
            ) : (
              listaOrdenada.map((c) => {
                const checked = seleccionados.has(c.id);
                const parada = ordenIndex.get(c.id);
                const sinUbicacion = !tieneCoordenadas(c);
                return (
                  <li key={c.id} className="border-b border-gray-100 last:border-0">
                    <div className="flex items-start gap-3 px-3 py-2.5 hover:bg-gray-50">
                      {parada != null ? (
                        <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-indigo-100 text-[11px] font-bold text-indigo-700">
                          {parada}
                        </span>
                      ) : null}
                      <input
                        id={`hoja-ruta-cli-${c.id}`}
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggle(c.id)}
                        className="mt-1"
                        aria-label={c.nombre || `Cliente ${c.id}`}
                      />
                      <label
                        htmlFor={`hoja-ruta-cli-${c.id}`}
                        className="min-w-0 flex-1 cursor-pointer"
                      >
                        <span className="flex flex-wrap items-center gap-2 font-medium text-gray-900">
                          {c.nombre || `Cliente ${c.id}`}
                          {sinUbicacion ? (
                            <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-amber-800">
                              Sin coordenadas
                            </span>
                          ) : null}
                        </span>
                        {c.direccion ? (
                          <span className="block text-xs text-gray-500">{c.direccion}</span>
                        ) : null}
                        <span className="block text-xs text-gray-400">
                          {[c.telefono, nombreGrupo(c.repartidor)].filter(Boolean).join(' · ')}
                        </span>
                      </label>
                    </div>
                  </li>
                );
              })
            )}
          </ul>

          <div className="grid gap-2 sm:grid-cols-2">
            <button
              type="button"
              onClick={() => {
                const ruta = armarRuta();
                if (ruta.length > 0 && onRutaGenerada) {
                  void onRutaGenerada(ruta);
                }
              }}
              disabled={seleccionadosLista.length === 0}
              className="w-full rounded-lg bg-slate-800 px-3 py-2 text-sm font-medium text-white hover:bg-slate-900 disabled:opacity-50"
            >
              Armar ruta ({seleccionadosLista.length})
            </button>
            <button
              type="button"
              onClick={() => void prepararPreviewExcel()}
              disabled={seleccionadosLista.length === 0 || exportando}
              className="w-full rounded-lg bg-green-600 px-3 py-2 text-sm font-medium text-white hover:bg-green-700 disabled:opacity-50"
            >
              {exportando
                ? 'Cargando fiados…'
                : `Vista previa Excel (${seleccionadosLista.length})`}
            </button>
          </div>
          <p className="text-xs text-gray-500">
            Incluye clientes sin coordenadas. Antes de descargar vas a ver los fiados
            registrados y podés elegir qué columnas van al Excel.
          </p>

          {error && (
            <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
              {error}
            </p>
          )}
          {exito && (
            <p className="rounded-lg border border-green-200 bg-green-50 px-3 py-2 text-sm text-green-700">
              {exito}
            </p>
          )}
        </div>

        <div className="border-t border-gray-100 px-4 py-3">
          <button
            type="button"
            onClick={onClose}
            className="w-full rounded-lg bg-gray-100 px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-200"
          >
            Cerrar
          </button>
        </div>
      </div>
    </div>
  );
}
