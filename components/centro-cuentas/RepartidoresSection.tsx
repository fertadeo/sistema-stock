'use client';

import { useMemo, useState } from 'react';
import { authFetch, createApiUrl } from '@/lib/api/fetchWithAuth';
import { SessionUser } from '@/lib/auth/roles';
import BajaRepartidorModal, { RepartidorDestino } from '@/components/centro-cuentas/BajaRepartidorModal';

export type RepartidorListItem = RepartidorDestino & {
  activo?: boolean;
};

type Props = {
  repartidores: RepartidorListItem[];
  users: SessionUser[];
  currentUserId?: number;
  onChanged: () => void;
  onNotify: (message: string, type: 'success' | 'error') => void;
};

function cuentaActiva(activo: boolean | undefined): boolean {
  return activo !== false;
}

export default function RepartidoresSection({
  repartidores,
  users,
  currentUserId,
  onChanged,
  onNotify,
}: Props) {
  const [baja, setBaja] = useState<RepartidorListItem | null>(null);
  const [reactivandoId, setReactivandoId] = useState<string | null>(null);

  const ordenados = useMemo(
    () =>
      [...repartidores].sort((a, b) => {
        const activoA = a.activo === false ? 1 : 0;
        const activoB = b.activo === false ? 1 : 0;
        if (activoA !== activoB) return activoA - activoB;
        return a.nombre.localeCompare(b.nombre, 'es');
      }),
    [repartidores]
  );

  const usuariosPorRepartidor = useMemo(() => {
    const map = new Map<string, SessionUser[]>();
    users.forEach((user) => {
      if (!user.repartidor_id) return;
      const key = String(user.repartidor_id);
      const lista = map.get(key) ?? [];
      lista.push(user);
      map.set(key, lista);
    });
    return map;
  }, [users]);

  const reactivar = async (repartidor: RepartidorListItem) => {
    const ok = window.confirm(
      `¿Reactivar la ficha de ${repartidor.nombre}? Si el login estaba desactivado, hay que activarlo aparte en Accesos existentes.`
    );
    if (!ok) return;

    setReactivandoId(repartidor.id);
    try {
      const response = await authFetch(createApiUrl(`api/repartidores/${repartidor.id}`), {
        method: 'PUT',
        body: JSON.stringify({ activo: true }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(data.message || 'No se pudo reactivar el repartidor');
      }
      onNotify(`Ficha de ${repartidor.nombre} reactivada.`, 'success');
      onChanged();
    } catch (error) {
      onNotify(
        error instanceof Error ? error.message : 'No se pudo reactivar el repartidor',
        'error'
      );
    } finally {
      setReactivandoId(null);
    }
  };

  const destinos = baja
    ? ordenados.filter((item) => item.activo !== false && item.id !== baja.id)
    : [];

  const usuariosBaja = baja
    ? (usuariosPorRepartidor.get(baja.id) ?? []).map((user) => ({
        id: user.id,
        email: user.email,
        activo: cuentaActiva(user.activo),
      }))
    : [];

  return (
    <div className="p-6 bg-white rounded-xl shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-2 mb-1">
        <h2 className="text-lg font-semibold text-gray-900">Repartidores</h2>
        <span className="text-sm text-gray-500">{ordenados.length} fichas</span>
      </div>
      <p className="mb-4 text-sm text-gray-600">
        Dar de baja transfiere todos los clientes —activos, inactivos, sin coordenadas y fuera de
        zona— a otro repartidor activo, desactiva la ficha y puede apagar el login.
      </p>

      {ordenados.length === 0 ? (
        <p className="text-sm text-gray-500">Todavía no hay repartidores registrados.</p>
      ) : (
        <>
          <div className="space-y-3 md:hidden">
            {ordenados.map((repartidor) => {
              const cuentas = usuariosPorRepartidor.get(repartidor.id) ?? [];
              const activo = repartidor.activo !== false;
              return (
                <div key={repartidor.id} className={activo ? 'mobile-card' : 'mobile-card bg-gray-50'}>
                  <div className="flex items-start justify-between gap-2">
                    <p className="font-medium text-gray-900">{repartidor.nombre}</p>
                    <EstadoRepartidor activo={activo} />
                  </div>
                  <div className="mt-2 space-y-1 text-sm text-gray-600">
                    <p>
                      <span className="font-medium text-gray-700">Zona:</span>{' '}
                      {repartidor.zona_reparto || '—'}
                    </p>
                    <p>
                      <span className="font-medium text-gray-700">Cuenta:</span>{' '}
                      {cuentas.length > 0 ? cuentas.map((cuenta) => cuenta.email).join(', ') : 'Sin cuenta'}
                    </p>
                  </div>
                  <div className="mt-3">
                    <AccionRepartidor
                      activo={activo}
                      ocupado={reactivandoId === repartidor.id}
                      onBaja={() => setBaja(repartidor)}
                      onReactivar={() => void reactivar(repartidor)}
                    />
                  </div>
                </div>
              );
            })}
          </div>

          <div className="hidden md:block table-scroll">
            <table className="min-w-full text-sm">
              <thead>
                <tr className="text-left text-gray-500 border-b">
                  <th className="py-3 pr-4 font-medium">Nombre</th>
                  <th className="py-3 pr-4 font-medium">Zona</th>
                  <th className="py-3 pr-4 font-medium">Estado</th>
                  <th className="py-3 pr-4 font-medium">Cuenta</th>
                  <th className="py-3 font-medium">Acciones</th>
                </tr>
              </thead>
              <tbody>
                {ordenados.map((repartidor) => {
                  const cuentas = usuariosPorRepartidor.get(repartidor.id) ?? [];
                  const activo = repartidor.activo !== false;
                  return (
                    <tr
                      key={repartidor.id}
                      className={`border-b border-gray-100 ${activo ? '' : 'bg-gray-50'}`}
                    >
                      <td className="py-3 pr-4 font-medium text-gray-900">{repartidor.nombre}</td>
                      <td className="py-3 pr-4 text-gray-700">{repartidor.zona_reparto || '—'}</td>
                      <td className="py-3 pr-4">
                        <EstadoRepartidor activo={activo} />
                      </td>
                      <td className="py-3 pr-4 text-gray-700">
                        {cuentas.length > 0
                          ? cuentas.map((cuenta) => cuenta.email).join(', ')
                          : 'Sin cuenta'}
                      </td>
                      <td className="py-3">
                        <AccionRepartidor
                          activo={activo}
                          ocupado={reactivandoId === repartidor.id}
                          onBaja={() => setBaja(repartidor)}
                          onReactivar={() => void reactivar(repartidor)}
                        />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      )}

      {baja && (
        <BajaRepartidorModal
          key={baja.id}
          repartidor={baja}
          destinos={destinos}
          usuariosVinculados={usuariosBaja}
          currentUserId={currentUserId}
          onClose={() => setBaja(null)}
          onCompleted={(resumen, completo) => {
            onNotify(resumen, completo ? 'success' : 'error');
            onChanged();
          }}
        />
      )}
    </div>
  );
}

function EstadoRepartidor({ activo }: { activo: boolean }) {
  return (
    <span
      className={`inline-flex px-2 py-1 text-xs font-medium rounded-full ${
        activo ? 'bg-green-100 text-green-800' : 'bg-gray-200 text-gray-700'
      }`}
    >
      {activo ? 'Activo' : 'Inactivo'}
    </span>
  );
}

function AccionRepartidor({
  activo,
  ocupado,
  onBaja,
  onReactivar,
}: {
  activo: boolean;
  ocupado: boolean;
  onBaja: () => void;
  onReactivar: () => void;
}) {
  if (!activo) {
    return (
      <button
        type="button"
        onClick={onReactivar}
        disabled={ocupado}
        className="px-3 py-1.5 text-xs font-medium text-teal-700 bg-teal-50 rounded-lg hover:bg-teal-100 disabled:opacity-60"
      >
        {ocupado ? 'Reactivando...' : 'Reactivar'}
      </button>
    );
  }

  return (
    <button
      type="button"
      onClick={onBaja}
      className="px-3 py-1.5 text-xs font-medium text-red-700 bg-red-50 rounded-lg hover:bg-red-100"
    >
      Dar de baja repartidor
    </button>
  );
}
