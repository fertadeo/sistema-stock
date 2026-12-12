import React, { useState, useEffect } from 'react';
import { Table, TableHeader, TableBody, TableColumn, TableRow, TableCell, Card, CardHeader, CardBody, Input, Select, SelectItem, Button, Checkbox, Selection, Alert, Modal, ModalContent, ModalHeader, ModalBody, ModalFooter } from "@heroui/react";
import ModalDetalleVentas from './modalDetalleVentas';
import { VentaCerrada } from '@/types/ventas';
import { authFetch } from '@/lib/api/fetchWithAuth';
import Notification from '@/components/notification';
import {
  esAnulada as ventaAnulada,
  estaEnPeriodo,
  mensajeVentasOlvidadas,
  ventaVisibleEnTabla,
  ventasPendientesFueraDeSeleccion
} from '@/lib/ventas/cierreVentasPendientes';

interface TableVentasCerradasProps {
  repartidorId: string;
  ventasCerradas: VentaCerrada[];
  loading: boolean;
  onVentasActualizadas?: () => void;
}

// Función auxiliar para obtener el primer y último día del mes actual
const obtenerFechasMesActual = () => {
  const hoy = new Date();
  const primerDia = new Date(hoy.getFullYear(), hoy.getMonth(), 1)
    .toISOString().split('T')[0];
  const ultimoDia = new Date(hoy.getFullYear(), hoy.getMonth() + 1, 0)
    .toISOString().split('T')[0];
  return { primerDia, ultimoDia };
};

const TableVentasCerradas: React.FC<TableVentasCerradasProps> = ({ 
  repartidorId,
  ventasCerradas,
  loading,
  onVentasActualizadas
}) => {
  const { primerDia, ultimoDia } = obtenerFechasMesActual();
  
  const [filtros, setFiltros] = useState({
    fechaInicio: primerDia,
    fechaFin: ultimoDia,
    estadoBalance: 'todos',
    estadoRendicion: 'pendiente'
  });
  const [ventasFiltradas, setVentasFiltradas] = useState<VentaCerrada[]>([]);
  const [totales, setTotales] = useState({
    ventasTotal: 0,
    balanceTotal: 0,
    cantidadVentas: 0
  });
  const [selectedKeys, setSelectedKeys] = useState<Set<string>>(new Set());
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isDesagrupando, setIsDesagrupando] = useState(false);
  const [modalConfirmarAnular, setModalConfirmarAnular] = useState(false);
  const [ventaAAnular, setVentaAAnular] = useState<VentaCerrada | null>(null);
  const [anulandoId, setAnulandoId] = useState<number | null>(null);
  const [restaurandoId, setRestaurandoId] = useState<number | null>(null);
  const [notification, setNotification] = useState({
    isVisible: false,
    message: '',
    description: '',
    type: 'success' as 'success' | 'error'
  });

  const esAnulada = (venta: VentaCerrada) => ventaAnulada(venta);

  const esSeleccionable = (venta: VentaCerrada) => {
    if (esAnulada(venta)) return false;
    // Finalizadas sueltas (sin grupo) no se seleccionan
    if (venta.estado === 'Finalizado' && (!venta.grupo_cierre || venta.grupo_cierre === '')) {
      return false;
    }
    return true;
  };

  // Función auxiliar para convertir a número
  const parseNumber = (value: any): number => {
    if (value === null || value === undefined) return 0;
    if (typeof value === 'string') {
      const cleanedValue = value.replace(/[^0-9.-]/g, '');
      const parsed = parseFloat(cleanedValue);
      return isNaN(parsed) ? 0 : parsed;
    }
    return typeof value === 'number' ? value : 0;
  };

  // Función para calcular el balance
  const calcularBalance = (venta: VentaCerrada): number => {
    const totalVenta = parseNumber(venta.total_venta);
    const montoEfectivo = parseNumber(venta.monto_efectivo);
    const montoTransferencia = parseNumber(venta.monto_transferencia);
    const totalRecaudado = montoEfectivo + montoTransferencia;
    return totalRecaudado - totalVenta;
  };

  const calcularTotalVentaPorProductos = (venta: VentaCerrada): number => {
    if (!venta.productos_detalle || !Array.isArray(venta.productos_detalle)) return 0;
    // Calculamos el total sumando los subtotales de cada producto
    // Cada subtotal ya está calculado como precio_unitario * cantidad_vendida
    return venta.productos_detalle.reduce((sum, prod) => {
      const subtotal = Number(prod.subtotal) || 0;
      return sum + subtotal;
    }, 0);
  };

  useEffect(() => {
    const filtradas = ventasCerradas
      .filter(venta => ventaVisibleEnTabla(venta, filtros))
      .sort((a, b) => {
        // Primero las que están fuera del período (pendientes o sin grupo),
        // para que no queden escondidas debajo de los cierres del mes.
        const fueraA = !estaEnPeriodo(a, filtros.fechaInicio, filtros.fechaFin);
        const fueraB = !estaEnPeriodo(b, filtros.fechaInicio, filtros.fechaFin);
        if (fueraA !== fueraB) return fueraA ? -1 : 1;

        // Anuladas al final del listado
        if (esAnulada(a) !== esAnulada(b)) {
          return esAnulada(a) ? 1 : -1;
        }
        const grupoA = a.grupo_cierre || '';
        const grupoB = b.grupo_cierre || '';
        // Mismo grupo (o ambas sin grupo) se ordenan por fecha de cierre
        if (grupoA === grupoB) {
          return new Date(a.fecha_cierre).getTime() - new Date(b.fecha_cierre).getTime();
        }
        // Sin grupo después de los grupos, para no romper el bloque verde
        if (!grupoA) return 1;
        if (!grupoB) return -1;
        return grupoA.localeCompare(grupoB);
      });

    setVentasFiltradas(filtradas);

    // Los totales siguen el período filtrado. Las filas forzadas (fuera de fecha) se ven en la tabla pero no inflan el mes.
    const ventasParaTotales = filtradas.filter(
      venta => !esAnulada(venta) && estaEnPeriodo(venta, filtros.fechaInicio, filtros.fechaFin)
    );

    setTotales({
      ventasTotal: ventasParaTotales.reduce((sum, venta) => sum + parseNumber(venta.total_venta), 0),
      balanceTotal: ventasParaTotales
        .filter(venta => venta.estado !== 'Finalizado')
        .reduce((sum, venta) => {
          const totalVenta = parseNumber(venta.total_venta);
          const montoEfectivo = parseNumber(venta.monto_efectivo);
          const montoTransferencia = parseNumber(venta.monto_transferencia);
          const totalRecaudado = montoEfectivo + montoTransferencia;
          return sum + (totalRecaudado - totalVenta);
        }, 0),
      cantidadVentas: ventasParaTotales.length
    });
  }, [ventasCerradas, filtros]);

  const handleSelectionChange = (selection: Selection) => {
    if (selection === "all") {
      // Seleccionar todas las filas seleccionables (no anuladas ni bloqueadas)
      const idsSeleccionables = ventasFiltradas
        .filter(esSeleccionable)
        .map(venta => venta.id.toString());
      setSelectedKeys(new Set(idsSeleccionables));
      return;
    }

    if (selection instanceof Set) {
      // Obtener la última venta seleccionada o deseleccionada
      const currentKeys = Array.from(selectedKeys).map(String);
      const newKeys = Array.from(selection).map(String);
      
      // Encontrar qué ID cambió (fue añadido o removido)
      const changedId = currentKeys.length > newKeys.length 
        ? currentKeys.find(id => !newKeys.includes(id)) 
        : newKeys.find(id => !currentKeys.includes(id));
      
      if (changedId) {
        const venta = ventasFiltradas.find(v => v.id.toString() === changedId);
        if (venta?.grupo_cierre && !esAnulada(venta)) {
          // Si la venta pertenece a un grupo
          const ventasDelMismoGrupo = ventasFiltradas
            .filter(v => v.grupo_cierre === venta.grupo_cierre && !esAnulada(v))
            .map(v => v.id.toString());
          
          if (currentKeys.length > newKeys.length) {
            // Si estamos deseleccionando, quitamos todo el grupo
            setSelectedKeys(new Set(Array.from(selectedKeys)
              .filter(id => !ventasDelMismoGrupo.includes(id))));
          } else {
            // Si estamos seleccionando, añadimos todo el grupo
            setSelectedKeys(new Set([...Array.from(selectedKeys), ...ventasDelMismoGrupo]));
          }
        } else {
          // Si no pertenece a un grupo, mantener la selección normal
          setSelectedKeys(new Set(newKeys.filter(id => {
            const v = ventasFiltradas.find(venta => venta.id.toString() === id);
            return v ? esSeleccionable(v) : false;
          })));
        }
      } else {
        setSelectedKeys(new Set(newKeys.filter(id => {
          const v = ventasFiltradas.find(venta => venta.id.toString() === id);
          return v ? esSeleccionable(v) : false;
        })));
      }
    } else {
      setSelectedKeys(new Set());
    }
  };

  const getSelectedCount = () => {
    return selectedKeys instanceof Set ? selectedKeys.size : 0;
  };

  const handleFinalizarSeleccionados = async () => {
    try {
      const ventasSeleccionadas = getVentasSeleccionadas();
      
      const promises = ventasSeleccionadas.map(venta => {
        const url = `${process.env.NEXT_PUBLIC_API_URL}/api/ventas-cerradas/${venta.id}/finalizar`;
        
        return authFetch(url, {
          method: 'PUT',
          headers: {
            'Content-Type': 'application/json',
          }
        }).then(async response => {
          const data = await response.json();
          return data;
        });
      });

      const resultados = await Promise.all(promises);
      
      // Verificar si todas las peticiones fueron exitosas
      const todasExitosas = resultados.every(result => result.success);
      if (todasExitosas) {
        setSelectedKeys(new Set()); // Limpiar selección
        // Aquí podrías actualizar la lista de ventas o emitir un evento para recargar los datos
      }
    } catch (error) {
      // console.error('Error al finalizar las rendiciones:', error);
    }
  };

  // Función para obtener las ventas seleccionadas
  const getVentasSeleccionadas = () => {
    return ventasFiltradas.filter(venta => 
      selectedKeys.has(venta.id.toString()) && !esAnulada(venta)
    );
  };

  const getVentasDesagrupables = () => {
    return getVentasSeleccionadas().filter(
      venta => venta.grupo_cierre && venta.estado === 'Finalizado' && !esAnulada(venta)
    );
  };

  const handleDesagrupar = async () => {
    const ventasADesagrupar = getVentasDesagrupables();
    if (ventasADesagrupar.length === 0) return;

    const confirmacion = window.confirm(
      `¿Desagrupar ${ventasADesagrupar.length} venta${ventasADesagrupar.length !== 1 ? 's' : ''}? ` +
      'Volverán a estado de rendición pendiente y podrán agruparse nuevamente.'
    );
    if (!confirmacion) return;

    setIsDesagrupando(true);
    try {
      const response = await authFetch(
        `${process.env.NEXT_PUBLIC_API_URL}/api/ventas-cerradas/desagrupar`,
        {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ids: ventasADesagrupar.map(v => v.id) })
        }
      );

      const data = await response.json();
      if (data.success) {
        setSelectedKeys(new Set());
        setIsModalOpen(false);
        onVentasActualizadas?.();
      } else {
        alert(data.message || 'Error al desagrupar las ventas');
      }
    } catch {
      alert('Error al desagrupar las ventas');
    } finally {
      setIsDesagrupando(false);
    }
  };

  const puedeAnularVenta = (venta: VentaCerrada) =>
    !esAnulada(venta) && venta.estado !== 'Finalizado';

  const abrirConfirmacionAnular = (venta: VentaCerrada) => {
    if (!puedeAnularVenta(venta)) {
      setNotification({
        isVisible: true,
        message: 'No se puede anular',
        description: 'Las ventas con rendición finalizada no se pueden anular. Primero desagrúpelas.',
        type: 'error'
      });
      return;
    }
    setVentaAAnular(venta);
    setModalConfirmarAnular(true);
  };

  const handleAnularVenta = async () => {
    if (!ventaAAnular) return;
    setAnulandoId(ventaAAnular.id);
    try {
      const response = await authFetch(
        `${process.env.NEXT_PUBLIC_API_URL}/api/ventas-cerradas/${ventaAAnular.id}`,
        { method: 'DELETE' }
      );
      const data = await response.json();

      if (!response.ok || !data.success) {
        throw new Error(data.message || 'Error al anular la venta');
      }

      setSelectedKeys(prev => {
        const next = new Set(prev);
        next.delete(ventaAAnular.id.toString());
        return next;
      });
      onVentasActualizadas?.();
      setNotification({
        isVisible: true,
        message: 'Venta anulada',
        description: 'Sigue visible en la tabla pero ya no cuenta en los totales.',
        type: 'success'
      });
    } catch (error) {
      setNotification({
        isVisible: true,
        message: 'Error al anular',
        description: error instanceof Error ? error.message : 'No se pudo anular la venta',
        type: 'error'
      });
    } finally {
      setAnulandoId(null);
      setModalConfirmarAnular(false);
      setVentaAAnular(null);
    }
  };

  const handleRestaurarVenta = async (venta: VentaCerrada) => {
    setRestaurandoId(venta.id);
    try {
      const response = await authFetch(
        `${process.env.NEXT_PUBLIC_API_URL}/api/ventas-cerradas/${venta.id}/restaurar`,
        { method: 'PUT' }
      );
      const data = await response.json();

      if (!response.ok || !data.success) {
        throw new Error(data.message || 'Error al rehabilitar la venta');
      }

      onVentasActualizadas?.();
      setNotification({
        isVisible: true,
        message: 'Venta rehabilitada',
        description: 'Vuelve a contar en los totales.',
        type: 'success'
      });
    } catch (error) {
      setNotification({
        isVisible: true,
        message: 'Error al rehabilitar',
        description: error instanceof Error ? error.message : 'No se pudo rehabilitar la venta',
        type: 'error'
      });
    } finally {
      setRestaurandoId(null);
    }
  };

  // Función para determinar si una venta es la primera o última de su grupo
  const getVentaGroupStyle = (venta: VentaCerrada, index: number, ventas: VentaCerrada[]) => {
    const classes: string[] = [];

    if (esAnulada(venta)) {
      classes.push('opacity-50 bg-red-50/40');
    }

    if (!venta.grupo_cierre || esAnulada(venta)) {
      return classes.join(' ');
    }

    const prevVenta = index > 0 ? ventas[index - 1] : null;
    const nextVenta = index < ventas.length - 1 ? ventas[index + 1] : null;

    const isFirstInGroup = !prevVenta || prevVenta.grupo_cierre !== venta.grupo_cierre;
    const isLastInGroup = !nextVenta || nextVenta.grupo_cierre !== venta.grupo_cierre;

    classes.push('relative', 'border-l-2', 'border-r-2', 'border-green-500/30', 'bg-green-50/30');

    if (isFirstInGroup) {
      classes.push('border-t-2', 'rounded-t-[15px]');
    }
    if (isLastInGroup) {
      classes.push('border-b-2', 'rounded-b-[15px]');
    }

    return classes.join(' ');
  };

  const ventasFueraDePeriodo = ventasFiltradas.filter(
    (venta) => !estaEnPeriodo(venta, filtros.fechaInicio, filtros.fechaFin)
  );
  const ventasOlvidadas = ventasPendientesFueraDeSeleccion(ventasCerradas, selectedKeys);
  const avisoVentasOlvidadas = ventasOlvidadas.length > 0
    ? mensajeVentasOlvidadas(ventasOlvidadas, filtros)
    : null;

  const handleRowClick = (venta: VentaCerrada) => {
    if (esAnulada(venta)) return;
    if (venta.grupo_cierre && venta.estado === 'Finalizado') {
      const ventasDelMismoGrupo = ventasFiltradas.filter(v => 
        v.grupo_cierre === venta.grupo_cierre && !esAnulada(v)
      );
      setSelectedKeys(new Set(ventasDelMismoGrupo.map(v => v.id.toString())));
      setIsModalOpen(true);
    }
  };

  return (
    <Card className="p-4 w-full">
      <CardHeader className="flex flex-col gap-4">
        <div className="flex justify-between items-center">
          <h4 className="text-lg font-semibold">Ventas Cerradas</h4>
        </div>
        
        {/* Filtros */}
        <div className="grid grid-cols-1 gap-4 md:grid-cols-4">
          <Input
            type="date"
            label="Fecha Inicio"
            value={filtros.fechaInicio}
            onChange={(e) => setFiltros({...filtros, fechaInicio: e.target.value})}
          />
          <Input
            type="date"
            label="Fecha Fin"
            value={filtros.fechaFin}
            onChange={(e) => setFiltros({...filtros, fechaFin: e.target.value})}
          />
          <Select
            label="Estado Balance/Fiado"
            value={filtros.estadoBalance}
            onChange={(e) => setFiltros({...filtros, estadoBalance: e.target.value})}
          >
            <SelectItem key="todos" value="todos">Todos</SelectItem>
            <SelectItem key="alDia" value="alDia">Positivo</SelectItem>
            <SelectItem key="conDeuda" value="conDeuda">Negativo</SelectItem>
          </Select>
          <Select
            label="Estado Rendición"
            value={filtros.estadoRendicion}
            onChange={(e) => setFiltros({...filtros, estadoRendicion: e.target.value})}
          >
            <SelectItem key="todos" value="todos">Todos</SelectItem>
            <SelectItem key="pendiente" value="pendiente">Rendición Pendiente</SelectItem>
            <SelectItem key="finalizado" value="finalizado">Finalizado</SelectItem>
          </Select>
        </div>

        {/* Resumen de totales */}
        <div className="grid grid-cols-1 gap-4 md:grid-cols-3"> 
          <div className="p-4 bg-gray-50 rounded-lg">
            <p className="text-sm text-gray-600">Total Ventas</p>
            <p className="text-xl font-bold">${totales.ventasTotal.toFixed(2)}</p>
          </div>
          <div className="p-4 bg-gray-50 rounded-lg">
            <p className="text-sm text-gray-600">Balance Total</p>
            <p className={`text-xl font-bold ${totales.balanceTotal >= 0 ? 'text-green-600' : 'text-red-600'}`}>
              ${totales.balanceTotal.toFixed(2)}
            </p>
          </div>
          <div className="p-4 bg-gray-50 rounded-lg">
            <p className="text-sm text-gray-600">Cantidad de Ventas</p>
            <p className="text-xl font-bold">{totales.cantidadVentas}</p>
          </div>
        </div>
      </CardHeader>

      <CardBody>
        {ventasFueraDePeriodo.length > 0 && (
          <div className="px-3 py-2 mb-3 text-sm text-amber-900 bg-amber-50 rounded-lg border border-amber-200">
            {ventasFueraDePeriodo.length === 1
              ? 'Hay 1 venta pendiente o sin grupo fuera del período seleccionado. Queda arriba en la tabla, marcada como «Fuera del período». Los totales de arriba siguen siendo solo del período filtrado.'
              : `Hay ${ventasFueraDePeriodo.length} ventas pendientes o sin grupo fuera del período seleccionado. Quedan arriba en la tabla, marcadas como «Fuera del período». Los totales de arriba siguen siendo solo del período filtrado.`}
          </div>
        )}
        <div className="table-scroll">
          {ventasFiltradas.length === 0 ? (
            <div className="min-h-[200px] flex items-center justify-center">
              <Alert 
                color="danger"
                className="max-w-md"
              >
                <div className="text-center">
                  <p className="font-semibold">No hay ventas por administrar en caja</p>
                  <p className="text-sm opacity-80">No se encontraron ventas que coincidan con los filtros aplicados</p>
                </div>
              </Alert>
            </div>
          ) : (
            <Table 
              aria-label="Tabla de Ventas Cerradas"
              selectionMode="multiple"
              selectedKeys={selectedKeys}
              onSelectionChange={handleSelectionChange}
              disabledKeys={new Set(ventasFiltradas
                .filter(venta => !esSeleccionable(venta))
                .map(venta => venta.id.toString()))}
              classNames={{
                base: "min-w-[720px]",
                th: "bg-default-100",
                td: "cursor-pointer",
                tr: "transition-colors hover:bg-gray-50"
              }}
            >
              <TableHeader>
                <TableColumn>ID Proceso</TableColumn>
                <TableColumn>Fecha</TableColumn>
                <TableColumn>Repartidor</TableColumn>
                <TableColumn>Total Venta</TableColumn>
                <TableColumn>Efectivo</TableColumn>
                <TableColumn>Transferencia</TableColumn>
                <TableColumn>Balance</TableColumn>
                <TableColumn>Estado</TableColumn>
                <TableColumn>Acciones</TableColumn>
              </TableHeader>
              <TableBody 
                items={ventasFiltradas}
                emptyContent={"No hay ventas por administrar en caja"}
              >
                {(venta) => {
                  const index = ventasFiltradas.indexOf(venta);
                  const fueraDePeriodo = !estaEnPeriodo(venta, filtros.fechaInicio, filtros.fechaFin);
                  return (
                    <TableRow 
                      key={venta.id.toString()}
                      className={`${getVentaGroupStyle(venta, index, ventasFiltradas)} ${fueraDePeriodo ? 'bg-amber-50' : ''}`}
                      onClick={() => handleRowClick(venta)}
                    >
                      <TableCell>
                        <div className="flex flex-col gap-1">
                          <span className="font-medium">#{venta.proceso_id}</span>
                          {venta.grupo_cierre && (
                            <div className="flex gap-1 items-center text-xs text-gray-500">
                              <span className="w-2 h-2 bg-green-500 rounded-full"></span>
                              Grupo {new Date(venta.grupo_cierre).toLocaleDateString()}
                            </div>
                          )}
                          {fueraDePeriodo && (
                            <span className="w-fit px-1.5 py-0.5 text-[10px] font-medium text-amber-800 bg-amber-100 rounded-full">
                              Fuera del período
                            </span>
                          )}
                        </div>
                      </TableCell>
                      <TableCell>
                        <div className="flex flex-col">
                          {venta.fecha_carga ? (
                            <span className="font-medium text-green-600">
                              Carga: {new Date(venta.fecha_carga).toLocaleDateString()} <span className="ml-1 text-xs">{new Date(venta.fecha_carga).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' })}</span>
                            </span>
                          ) : null}
                          <span className="font-medium text-red-600">
                            Descarga: {new Date(venta.fecha_cierre).toLocaleDateString()} <span className="ml-1 text-xs">{new Date(venta.fecha_cierre).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' })}</span>
                          </span>
                        </div>
                      </TableCell>
                      <TableCell>{venta.repartidor.nombre}</TableCell>
                      <TableCell>
                        ${calcularTotalVentaPorProductos(venta).toFixed(2)}
                      </TableCell>
                      <TableCell>
                        ${parseNumber(venta.monto_efectivo).toFixed(2)}
                      </TableCell>
                      <TableCell>
                        ${parseNumber(venta.monto_transferencia).toFixed(2)}
                      </TableCell>
                      <TableCell>
                        <span className={`${venta.estado === 'Finalizado' 
                          ? 'text-gray-500' 
                          : calcularBalance(venta) >= 0 ? 'text-green-600' : 'text-red-600'}`}>
                          ${calcularBalance(venta).toFixed(2)}
                        </span>
                      </TableCell>
                      <TableCell>
                        <span className={`px-2 py-1 rounded-full text-xs ${
                          esAnulada(venta)
                            ? 'bg-red-100 text-red-800'
                            : venta.estado === 'Finalizado' 
                            ? 'bg-green-100 text-green-800' 
                            : 'bg-yellow-100 text-yellow-800'
                        }`}>
                          {esAnulada(venta) ? 'Anulada' : venta.estado}
                        </span>
                      </TableCell>
                      <TableCell>
                        <div className="flex gap-1 items-center">
                          <Button
                            size="sm"
                            variant="flat"
                            color="primary"
                            isIconOnly
                            onClick={(e) => {
                              e.stopPropagation();
                              // Aquí deberías llamar a la función para ver el PDF
                              // Por ejemplo: verPDF(venta)
                            }}
                            title="Ver PDF"
                          >
                            <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor" className="w-5 h-5">
                              <path strokeLinecap="round" strokeLinejoin="round" d="M19.5 14.25v2.25A2.25 2.25 0 0 1 17.25 18.75H6.75A2.25 2.25 0 0 1 4.5 16.5V7.5A2.25 2.25 0 0 1 6.75 5.25h2.25m3-1.5 6 6m0 0H15a.75.75 0 0 1-.75-.75V3.75m6 6v7.5A2.25 2.25 0 0 1 17.25 18.75H6.75A2.25 2.25 0 0 1 4.5 16.5V7.5A2.25 2.25 0 0 1 6.75 5.25h2.25" />
                            </svg>
                          </Button>
                          {esAnulada(venta) ? (
                            <Button
                              size="sm"
                              variant="flat"
                              color="success"
                              isIconOnly
                              isLoading={restaurandoId === venta.id}
                              onClick={(e) => {
                                e.stopPropagation();
                                handleRestaurarVenta(venta);
                              }}
                              title="Rehabilitar venta"
                            >
                              <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor" className="w-5 h-5">
                                <path strokeLinecap="round" strokeLinejoin="round" d="M9 15 3 9m0 0 6-6M3 9h12a6 6 0 0 1 0 12h-3" />
                              </svg>
                            </Button>
                          ) : puedeAnularVenta(venta) ? (
                            <Button
                              size="sm"
                              variant="flat"
                              color="danger"
                              isIconOnly
                              isLoading={anulandoId === venta.id}
                              onClick={(e) => {
                                e.stopPropagation();
                                abrirConfirmacionAnular(venta);
                              }}
                              title="Anular venta (no cuenta en totales)"
                            >
                              <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor" className="w-5 h-5">
                                <path strokeLinecap="round" strokeLinejoin="round" d="m14.74 9-.346 9m-4.788 0L9.26 9m9.968-3.21c.342.052.682.107 1.022.166m-1.022-.165L18.16 19.673a2.25 2.25 0 0 1-2.244 2.077H8.084a2.25 2.25 0 0 1-2.244-2.077L4.772 5.79m14.456 0a48.108 48.108 0 0 0-3.478-.397m-12 .562c.34-.059.68-.114 1.022-.165m0 0a48.11 48.11 0 0 1 3.478-.397m7.5 0v-.916c0-1.18-.91-2.164-2.09-2.201a51.964 51.964 0 0 0-3.32 0c-1.18.037-2.09 1.022-2.09 2.201v.916m7.5 0a48.667 48.667 0 0 0-7.5 0" />
                              </svg>
                            </Button>
                          ) : null}
                        </div>
                      </TableCell>
                    </TableRow>
                  );
                }}
              </TableBody>
            </Table>
          )}
        </div>
        
        {/* Botones de acción */}
        <div className="flex gap-2 justify-end mt-4">
          {getVentasDesagrupables().length > 0 && (
            <Button
              color="warning"
              variant="flat"
              isLoading={isDesagrupando}
              onClick={handleDesagrupar}
            >
              Desagrupar ({getVentasDesagrupables().length})
            </Button>
          )}
          {getSelectedCount() > 0 && (
            <Button
              color="primary"
              onClick={() => setIsModalOpen(true)}
            >
              Ver Detalle ({getSelectedCount()})
            </Button>
          )}
        </div>
      </CardBody>

      {/* Modal de detalle */}
      <ModalDetalleVentas
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        ventasSeleccionadas={getVentasSeleccionadas()}
        onVentasActualizadas={onVentasActualizadas}
        onDesagrupar={handleDesagrupar}
        isDesagrupando={isDesagrupando}
        avisoVentasOlvidadas={avisoVentasOlvidadas}
      />

      <Modal
        isOpen={modalConfirmarAnular}
        onClose={() => {
          if (!anulandoId) {
            setModalConfirmarAnular(false);
            setVentaAAnular(null);
          }
        }}
      >
        <ModalContent>
          <ModalHeader>Anular venta cerrada</ModalHeader>
          <ModalBody>
            <p>
              ¿Anular la venta del proceso{' '}
              <span className="font-semibold">#{ventaAAnular?.proceso_id}</span>?
            </p>
            <p className="text-sm text-gray-600">
              Seguirá visible en la tabla marcada como anulada, pero dejará de contar
              en los totales. La carga y la descarga asociadas{' '}
              <span className="font-semibold">no se borran</span>.
            </p>
          </ModalBody>
          <ModalFooter>
            <Button
              color="danger"
              onClick={handleAnularVenta}
              isLoading={!!anulandoId}
            >
              Sí, anular
            </Button>
            <Button
              color="primary"
              variant="light"
              onClick={() => {
                setModalConfirmarAnular(false);
                setVentaAAnular(null);
              }}
              isDisabled={!!anulandoId}
            >
              Cancelar
            </Button>
          </ModalFooter>
        </ModalContent>
      </Modal>

      <Notification
        message={notification.message}
        description={notification.description}
        isVisible={notification.isVisible}
        onClose={() => setNotification(prev => ({ ...prev, isVisible: false }))}
        type={notification.type}
      />
    </Card>
  );
};

export default TableVentasCerradas;
