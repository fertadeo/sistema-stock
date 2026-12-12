import React, { useState, useEffect, useRef } from 'react';
import { Modal, ModalContent, ModalHeader, ModalBody, ModalFooter, Button, Table, TableHeader, TableBody, TableColumn, TableRow, TableCell, Alert, Pagination } from "@heroui/react";
import { VentaCerrada } from '@/types/ventas';
import jsPDF from 'jspdf';
import html2canvas from 'html2canvas';
import { authFetch } from '@/lib/api/fetchWithAuth';
import { AvisoVentasOlvidadas } from '@/lib/ventas/cierreVentasPendientes';

interface ModalDetalleVentasProps {
  isOpen: boolean;
  onClose: () => void;
  ventasSeleccionadas: VentaCerrada[];
  onVentasActualizadas?: () => void;
  onDesagrupar?: () => void;
  isDesagrupando?: boolean;
  /** Pendientes del repartidor que no están en la selección. Null si no hay ninguna. */
  avisoVentasOlvidadas?: AvisoVentasOlvidadas | null;
}

const ModalDetalleVentas: React.FC<ModalDetalleVentasProps> = ({
  isOpen,
  onClose,
  ventasSeleccionadas,
  onVentasActualizadas,
  onDesagrupar,
  isDesagrupando = false,
  avisoVentasOlvidadas = null
}) => {
  const modalContentRef = useRef<HTMLDivElement>(null);
  // Obtener el porcentaje de comisión de la primera venta si está cerrada
  const comisionInicial = ventasSeleccionadas[0]?.comision_porcentaje || 20;
  const [porcentajeGanancia, setPorcentajeGanancia] = useState<number>(comisionInicial);
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [observaciones, setObservaciones] = useState<string>("");
  const [error, setError] = useState<string>("");
  const [success, setSuccess] = useState<string>("");
  const [showFloatingAlert, setShowFloatingAlert] = useState<boolean>(false);
  const [showInput, setShowInput] = useState<boolean>(true);
  const [page, setPage] = useState(1);
  const rowsPerPage = 5;
  const [guardandoCorreccion, setGuardandoCorreccion] = useState(false);
  const [confirmacionOlvido, setConfirmacionOlvido] = useState(false);
  const [borrador, setBorrador] = useState<{
    ventaId: number;
    montoEfectivo: string;
    montoTransferencia: string;
    productos: {
      producto_id: number;
      nombre: string;
      cantidad_cargada: number;
      cantidad_vendida: number;
      precio_unitario: number;
    }[];
  } | null>(null);

  // Actualizar el porcentaje cuando cambien las ventas seleccionadas
  useEffect(() => {
    if (ventasSeleccionadas.length > 0) {
      const comisionActual = ventasSeleccionadas[0]?.comision_porcentaje || 20;
      setPorcentajeGanancia(comisionActual);
    }
  }, [ventasSeleccionadas]);

  // Limpiar mensajes cuando se cierra el modal
  useEffect(() => {
    if (!isOpen) {
      setError("");
      setSuccess("");
      setBorrador(null);
      setConfirmacionOlvido(false);
    }
  }, [isOpen]);

  // Ocultar el alert flotante después de 3 segundos
  useEffect(() => {
    if (showFloatingAlert) {
      const timer = setTimeout(() => {
        setShowFloatingAlert(false);
        setSuccess("");
      }, 3000);
      return () => clearTimeout(timer);
    }
  }, [showFloatingAlert]);

  // Verificar si todas las ventas están finalizadas
  const todasFinalizadas = ventasSeleccionadas.every(venta => venta.estado === 'Finalizado');
  const tieneGrupo = ventasSeleccionadas.some(venta => venta.grupo_cierre);

  // Agregar console.log para ver los datos
  console.log('Datos de ventas seleccionadas:', ventasSeleccionadas);

  const ventaConBorrador = (venta: VentaCerrada) => {
    if (!borrador || borrador.ventaId !== venta.id) return venta;
    const totalProductos = borrador.productos.reduce(
      (suma, producto) => suma + producto.cantidad_vendida * producto.precio_unitario,
      0
    );
    const totalVenta = borrador.productos.length > 0 ? totalProductos : Number(venta.total_venta);
    const efectivo = Number(borrador.montoEfectivo) || 0;
    const transferencia = Number(borrador.montoTransferencia) || 0;
    return {
      ...venta,
      total_venta: String(totalVenta),
      monto_efectivo: String(efectivo),
      monto_transferencia: String(transferencia),
      balance_fiado: String(efectivo + transferencia - totalVenta)
    };
  };

  const abrirCorreccion = (venta: VentaCerrada) => {
    setError("");
    setBorrador({
      ventaId: venta.id,
      montoEfectivo: String(Math.round(Number(venta.monto_efectivo) || 0)),
      montoTransferencia: String(Math.round(Number(venta.monto_transferencia) || 0)),
      productos: (venta.productos_detalle || []).map((producto) => ({
        producto_id: producto.producto_id,
        nombre: producto.nombre,
        cantidad_cargada: producto.cantidad_cargada ?? producto.cantidad_vendida,
        cantidad_vendida: producto.cantidad_vendida,
        precio_unitario: Number(producto.precio_unitario) || 0
      }))
    });
  };

  const guardarCorreccion = async () => {
    if (!borrador) return;
    setGuardandoCorreccion(true);
    setError("");
    setSuccess("");
    try {
      const response = await authFetch(`${process.env.NEXT_PUBLIC_API_URL}/api/ventas-cerradas/${borrador.ventaId}/correccion`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          monto_efectivo: Number(borrador.montoEfectivo) || 0,
          monto_transferencia: Number(borrador.montoTransferencia) || 0,
          productos: borrador.productos.map((producto) => ({
            producto_id: producto.producto_id,
            cantidad_vendida: producto.cantidad_vendida
          }))
        })
      });
      const data = await response.json();
      if (!response.ok || !data.success) {
        throw new Error(data.message || 'No se pudo corregir la venta');
      }
      setSuccess("Corrección guardada en la venta y en la descarga");
      setShowFloatingAlert(true);
      setBorrador(null);
      if (onVentasActualizadas) onVentasActualizadas();
    } catch (error) {
      setError(error instanceof Error ? error.message : 'No se pudo corregir la venta');
    } finally {
      setGuardandoCorreccion(false);
    }
  };

  // Función para calcular totales
  const calcularTotales = () => {
    return ventasSeleccionadas.map(ventaConBorrador).reduce((acc, venta) => ({
      totalVenta: acc.totalVenta + Number(venta.total_venta),
      totalEfectivo: acc.totalEfectivo + Number(venta.monto_efectivo),
      totalTransferencia: acc.totalTransferencia + Number(venta.monto_transferencia),
      totalBalance: acc.totalBalance + Number(venta.balance_fiado)
    }), {
      totalVenta: 0,
      totalEfectivo: 0,
      totalTransferencia: 0,
      totalBalance: 0
    });
  };

  // Calcular ganancias
  const calcularGanancias = () => {
    const gananciaTotal = totales.totalVenta * (porcentajeGanancia / 100);
    const gananciaFabrica = totales.totalVenta - gananciaTotal;
    
    // Si el balance es positivo, se suma a la ganancia del repartidor
    // Si el balance es negativo, se resta de la ganancia del repartidor
    const gananciaRepartidorFinal = gananciaTotal + totales.totalBalance;
    
    return { 
      gananciaRepartidor: gananciaRepartidorFinal,
      gananciaFabrica,
      gananciaOriginal: gananciaTotal,
      descuentoBalance: totales.totalBalance < 0 ? Math.abs(totales.totalBalance) : 0,
      ajusteBalance: totales.totalBalance > 0 ? totales.totalBalance : 0
    };
  };

  const totales = calcularTotales();
  const ganancias = calcularGanancias();

  // Calcular las ventas a mostrar en la página actual
  const ventasPaginadas = ventasSeleccionadas.slice(
    (page - 1) * rowsPerPage,
    page * rowsPerPage
  );

  // Utilidad para formatear montos
  const formatMonto = (valor: number) => {
    return valor.toLocaleString('es-AR', { minimumFractionDigits: 0, maximumFractionDigits: 0 });
  };

  // Función para prevenir el cambio de valor con la rueda del mouse en inputs number
  const handleWheel = (e: React.WheelEvent<HTMLInputElement>) => {
    e.currentTarget.blur();
  };

  const handleCerrarCaja = async () => {
    setIsLoading(true);
    setError("");
    setSuccess("");
    try {
      const response = await authFetch(`${process.env.NEXT_PUBLIC_API_URL}/api/ventas-cerradas/finalizar`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          ids: ventasSeleccionadas.map(venta => venta.id),
          comision_porcentaje: porcentajeGanancia,
          observaciones: observaciones || `Cierre de cuentas del ${new Date().toLocaleDateString()}`,
          grupo_cierre: new Date().toISOString() // Identificador único para el grupo
        })
      });

      const data = await response.json();
      
      if (data.success) {
        setSuccess("Cierre de caja realizado con éxito");
        onClose();
        setShowFloatingAlert(true);
        if (onVentasActualizadas) {
          onVentasActualizadas();
        }
      } else {
        setError(data.message || 'Error al cerrar la caja');
        console.error('Error en la respuesta:', data);
      }
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : 'Error al cerrar la caja';
      setError(errorMessage);
      console.error('Error al cerrar caja:', error);
    } finally {
      setIsLoading(false);
    }
  };

  const solicitarCierreCaja = () => {
    if (avisoVentasOlvidadas) {
      setConfirmacionOlvido(true);
      return;
    }
    handleCerrarCaja();
  };

  const handleDescargarPDF = async () => {
    if (!modalContentRef.current) return;

    try {
      setIsLoading(true);
      setShowInput(false);
      // Ocultar elementos específicos
      const footer = modalContentRef.current.querySelector('.modal-footer');
      const alertFinalizadas = modalContentRef.current.querySelector('.alert-finalizadas');
      const buttons = modalContentRef.current.querySelectorAll('button');
      
      if (footer) (footer as HTMLElement).style.display = 'none';
      if (alertFinalizadas) (alertFinalizadas as HTMLElement).style.display = 'none';
      buttons.forEach(button => {
        (button as HTMLElement).style.display = 'none';
      });

      const canvas = await html2canvas(modalContentRef.current, {
        scale: 2,
        useCORS: true,
        logging: false,
        backgroundColor: '#ffffff'
      });

      const imgData = canvas.toDataURL('image/png');
      const pdf = new jsPDF({
        orientation: 'portrait',
        unit: 'mm',
        format: 'a4'
      });

      const imgWidth = 210; // A4 width in mm
      const imgHeight = (canvas.height * imgWidth) / canvas.width;

      pdf.addImage(imgData, 'PNG', 0, 0, imgWidth, imgHeight);
      pdf.save(`cierre-caja-${ventasSeleccionadas[0].proceso_id}.pdf`);

      // Restaurar la visibilidad
      if (footer) (footer as HTMLElement).style.display = '';
      if (alertFinalizadas) (alertFinalizadas as HTMLElement).style.display = '';
      buttons.forEach(button => {
        (button as HTMLElement).style.display = '';
      });
      setShowInput(true);
    } catch (error) {
      setError('Error al generar el PDF');
      console.error('Error al generar PDF:', error);
      setShowInput(true);
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <>
      {showFloatingAlert && success && (
        <div className="fixed top-4 right-4 z-[9999]">
          <Alert 
            color="success"
            className="shadow-lg"
          >
            {success}
          </Alert>
        </div>
      )}
      <Modal 
        isOpen={isOpen} 
        onClose={onClose}
        size="4xl"
        classNames={{
          wrapper: "mt-1",
          base: "max-h-[90vh] overflow-y-auto",
          body: "min-h-[800px]"
        }}
      >
        <ModalContent>
          <div ref={modalContentRef}>
            <ModalHeader className="flex flex-col gap-1">
              <h4 className="text-xl font-bold">Detalle de Ventas Seleccionadas</h4>
              <p className="text-sm text-gray-600">
                {ventasSeleccionadas.length} venta{ventasSeleccionadas.length !== 1 ? 's' : ''} seleccionada{ventasSeleccionadas.length !== 1 ? 's' : ''}
              </p>
              {todasFinalizadas && (
                <div className="px-6">
                  <Alert 
                    color="warning"
                    className="mb-4 alert-finalizadas"
                  >
                    {tieneGrupo
                      ? 'Estas ventas están finalizadas. Podés desagruparlas para corregir errores y volver a rendir la cuenta.'
                      : 'Estas ventas ya están finalizadas y no pueden modificarse'}
                  </Alert>
                </div>
              )}
            </ModalHeader>
            {error && (
              <div className="px-6">
                <Alert 
                  color="danger"
                  className="shadow-lg"
                >
                  {error}
                </Alert>
              </div>
            )}
            <ModalBody>
              <div className="space-y-6">
                {/* Resumen de totales */}
                <div className="grid grid-cols-1 gap-4 md:grid-cols-4">
                  <div className="p-4 bg-gray-50 rounded-lg">
                    <p className="text-sm text-gray-600">Total Ventas</p>
                    <p className="text-xl font-bold">${formatMonto(totales.totalVenta)}</p>
                  </div>
                  <div className="p-4 bg-gray-50 rounded-lg">
                    <p className="text-sm text-gray-600">Total Efectivo</p>
                    <p className="text-xl font-bold">${formatMonto(totales.totalEfectivo)}</p>
                  </div>
                  <div className="p-4 bg-gray-50 rounded-lg">
                    <p className="text-sm text-gray-600">Total Transf.</p>
                    <p className="text-xl font-bold">${formatMonto(totales.totalTransferencia)}</p>
                  </div>
                  <div className="p-4 bg-gray-50 rounded-lg">
                    <p className="text-sm text-gray-600">Balance Total</p>
                    <p className={`text-xl font-bold ${totales.totalBalance >= 0 ? 'text-green-600' : 'text-red-600'}`}>${formatMonto(totales.totalBalance)}</p>
                  </div>
                </div>

                {/* Tabla de detalle */}
                <div className="h-[270px] overflow-y-auto">
                  <Table aria-label="Detalle de Ventas">
                    <TableHeader>
                      <TableColumn>ID Proceso</TableColumn>
                      <TableColumn>Fecha</TableColumn>
                      <TableColumn>Repartidor</TableColumn>
                      <TableColumn>Total Venta</TableColumn>
                      <TableColumn>Efectivo</TableColumn>
                      <TableColumn>Transferencia</TableColumn>
                      <TableColumn>Balance</TableColumn>
                      <TableColumn> </TableColumn>
                    </TableHeader>
                    <TableBody>
                      {ventasPaginadas.map((ventaOriginal) => {
                        const venta = ventaConBorrador(ventaOriginal);
                        const puedeCorregir = ventaOriginal.estado !== 'Finalizado' && !ventaOriginal.deleted_at;
                        return (
                        <TableRow key={venta.id}>
                          <TableCell>#{venta.proceso_id}</TableCell>
                          <TableCell>
                            {venta.fecha_carga ? (
                              <div className="flex flex-col">
                                <span className="font-medium text-green-600">
                                  {new Date(venta.fecha_carga).toLocaleDateString()}
                                </span>
                                <span className="text-xs text-gray-500">
                                  {new Date(venta.fecha_carga).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' })}
                                </span>
                              </div>
                            ) : (
                              <span className="text-gray-500">No disponible</span>
                            )}
                          </TableCell>
                          <TableCell>{venta.repartidor.nombre}</TableCell>
                          <TableCell>${formatMonto(Number(venta.total_venta))}</TableCell>
                          <TableCell>${formatMonto(Number(venta.monto_efectivo))}</TableCell>
                          <TableCell>${formatMonto(Number(venta.monto_transferencia))}</TableCell>
                          <TableCell>
                            <span className={Number(venta.balance_fiado) >= 0 ? 'text-green-600' : 'text-red-600'}>
                              ${formatMonto(Number(venta.balance_fiado))}
                            </span>
                          </TableCell>
                          <TableCell>
                            {puedeCorregir && (
                              <Button
                                size="sm"
                                variant="flat"
                                color="primary"
                                onClick={() => abrirCorreccion(ventaOriginal)}
                              >
                                Corregir
                              </Button>
                            )}
                          </TableCell>
                        </TableRow>
                        );
                      })}
                    </TableBody>
                  </Table>
                </div>

                {/* Paginación */}
                {ventasSeleccionadas.length > rowsPerPage && (
                  <div className="flex justify-center mt-4">
                    <Pagination
                      total={Math.ceil(ventasSeleccionadas.length / rowsPerPage)}
                      page={page}
                      onChange={setPage}
                    />
                  </div>
                )}

                {borrador && (
                  <div className="p-4 space-y-4 rounded-lg border border-gray-200">
                    <div>
                      <p className="font-semibold text-gray-800">
                        Corregir venta #{ventasSeleccionadas.find((venta) => venta.id === borrador.ventaId)?.proceso_id}
                      </p>
                      <p className="text-sm text-gray-600">
                        Al cambiar lo vendido, los llenos de la descarga pasan a ser carga menos vendido. Efectivo y transferencia actualizan el balance.
                      </p>
                    </div>
                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                      <label className="text-sm font-medium text-gray-700">
                        Efectivo
                        <input
                          type="text"
                          inputMode="numeric"
                          value={borrador.montoEfectivo}
                          onChange={(e) => setBorrador({
                            ...borrador,
                            montoEfectivo: e.target.value.replace(/[^\d]/g, '')
                          })}
                          className="block px-3 py-2 mt-1 w-full text-right rounded border"
                        />
                      </label>
                      <label className="text-sm font-medium text-gray-700">
                        Transferencia
                        <input
                          type="text"
                          inputMode="numeric"
                          value={borrador.montoTransferencia}
                          onChange={(e) => setBorrador({
                            ...borrador,
                            montoTransferencia: e.target.value.replace(/[^\d]/g, '')
                          })}
                          className="block px-3 py-2 mt-1 w-full text-right rounded border"
                        />
                      </label>
                    </div>
                    {borrador.productos.length > 0 && (
                      <div className="space-y-2">
                        {borrador.productos.map((producto, index) => (
                          <div key={producto.producto_id} className="grid grid-cols-2 gap-2 items-center sm:grid-cols-4">
                            <span className="text-sm font-medium">{producto.nombre}</span>
                            <span className="text-sm text-gray-500">Carga {producto.cantidad_cargada}</span>
                            <label className="text-xs text-gray-600">
                              Vendido
                              <input
                                type="text"
                                inputMode="numeric"
                                value={String(producto.cantidad_vendida)}
                                onChange={(e) => {
                                  const parsed = parseInt(e.target.value.replace(/[^\d]/g, ''), 10);
                                  const vendida = Number.isNaN(parsed)
                                    ? 0
                                    : Math.min(Math.max(0, parsed), producto.cantidad_cargada);
                                  const productos = [...borrador.productos];
                                  productos[index] = { ...producto, cantidad_vendida: vendida };
                                  setBorrador({ ...borrador, productos });
                                }}
                                className="block px-2 py-1 mt-1 w-full text-right rounded border"
                              />
                            </label>
                            <span className="text-sm text-green-700">
                              Llenos {Math.max(0, producto.cantidad_cargada - producto.cantidad_vendida)}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                    <div className="flex gap-2">
                      <Button color="primary" onClick={guardarCorreccion} isLoading={guardandoCorreccion}>
                        Guardar corrección
                      </Button>
                      <Button variant="light" onClick={() => setBorrador(null)} disabled={guardandoCorreccion}>
                        Cancelar
                      </Button>
                    </div>
                  </div>
                )}

                {/* Sección de ganancias */}
                <div className="mt-6 space-y-4">
                  <div className="flex gap-4 items-center">
                    <div className="w-64">
                      <label htmlFor="porcentajeGanancia" className="block mb-1 text-sm font-medium text-gray-700">
                        Porcentaje de Ganancia Repartidor
                      </label>
                      <div className="flex items-center">
                        <input
                          id="porcentajeGanancia"
                          type="number"
                          min="0"
                          max="100"
                          value={porcentajeGanancia === 20 ? "" : porcentajeGanancia.toString()}
                          onChange={(e) => {
                            const valor = e.target.value;
                            if (valor === "") {
                              setPorcentajeGanancia(20);
                            } else {
                              const numero = Number(valor);
                              if (!isNaN(numero) && numero >= 0 && numero <= 100) {
                                setPorcentajeGanancia(numero);
                              }
                            }
                          }}
                          onWheel={handleWheel}
                          placeholder="20"
                          className={`block w-24 rounded-md border-gray-300 shadow-sm focus:border-primary-500 focus:ring-primary-500 sm:text-sm px-4 text-center ${
                            todasFinalizadas ? 'bg-gray-100 cursor-not-allowed' : ''}`}
                          disabled={todasFinalizadas}
                          style={{ display: showInput ? 'block' : 'none' }}
                        />
                        <span
                          style={{ display: showInput ? 'none' : 'inline-block', minWidth: 40, textAlign: 'center' }}
                        >
                          {porcentajeGanancia} %
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                    <div className="p-4 bg-gray-50 rounded-lg">
                      <p className="text-sm font-bold text-gray-600">Ganancia Repartidor:&nbsp;&nbsp;({porcentajeGanancia}%)</p>
                      <div className="space-y-1">
                        <p className="text-sm text-gray-500">Ganancia bruta: ${formatMonto(ganancias.gananciaOriginal)}</p>
                        {ganancias.descuentoBalance > 0 && (
                          <p className="text-sm text-red-500">Descuento por balance: -${formatMonto(ganancias.descuentoBalance)}</p>
                        )}
                        {ganancias.ajusteBalance > 0 && (
                          <p className="text-sm text-green-500">Ajuste por balance: +${formatMonto(ganancias.ajusteBalance)}</p>
                        )}
                        <p className="text-xl font-bold text-green-600">
                          Ganancia final:&nbsp;&nbsp;${formatMonto(ganancias.gananciaRepartidor)}
                        </p>  
                      </div>
                    </div>
                    <div className="flex flex-col justify-between p-4 h-full bg-gray-50 rounded-lg ganancia-fabrica">
                      <p className="text-sm font-bold text-gray-600">Ganancia Fábrica</p>
                      <p className="mt-auto text-xl font-bold text-blue-600">
                        ${formatMonto(ganancias.gananciaFabrica)}
                      </p>
                    </div>
                  </div>
                </div>

                {/* Agregar campo de observaciones antes del footer */}
                <div className="mt-6">
                  <label htmlFor="observaciones" className="block mb-1 text-sm font-medium text-gray-700">
                    Observaciones
                  </label>
                  <textarea
                    id="observaciones"
                    rows={2}
                    className={`block w-full rounded-md border-gray-300 shadow-sm focus:border-primary-500 focus:ring-primary-500 sm:text-sm ${
                      todasFinalizadas ? 'bg-gray-100 cursor-not-allowed' : ''}`}
                    placeholder="Ingrese observaciones sobre el cierre de caja"
                    value={observaciones}
                    onChange={(e) => setObservaciones(e.target.value)}
                    disabled={todasFinalizadas}
                  />
                </div>
              </div>
            </ModalBody>
            <ModalFooter className="flex justify-between items-center">
              <div className="flex gap-2">
                {todasFinalizadas && tieneGrupo && onDesagrupar ? (
                  <>
                    <Button
                      color="warning"
                      variant="flat"
                      onClick={onDesagrupar}
                      isLoading={isDesagrupando}
                    >
                      Desagrupar
                    </Button>
                    <Button 
                      color="primary"
                      onClick={handleDescargarPDF}
                      isLoading={isLoading}
                    >
                      {isLoading ? 'Generando PDF...' : 'Descargar PDF'}
                    </Button>
                  </>
                ) : todasFinalizadas ? (
                  <Button 
                    color="primary"
                    onClick={handleDescargarPDF}
                    isLoading={isLoading}
                  >
                    {isLoading ? 'Generando PDF...' : 'Descargar PDF'}
                  </Button>
                ) : (
                  <Button 
                    color="success"
                    className="text-white bg-green-600"
                    onClick={solicitarCierreCaja}
                    isLoading={isLoading}
                  >
                    {isLoading ? 'Procesando...' : 'Cerrar Caja'}
                  </Button>
                )}
              </div>
              <Button 
                color="danger"
                variant="light"
                onClick={onClose}
                disabled={isLoading}
              >
                Cerrar
              </Button>
            </ModalFooter>
          </div>
        </ModalContent>
      </Modal>

      <Modal
        isOpen={confirmacionOlvido}
        onClose={() => setConfirmacionOlvido(false)}
        isDismissable={false}
        hideCloseButton
        size="lg"
      >
        <ModalContent>
          <ModalHeader>Ventas pendientes de cierre</ModalHeader>
          <ModalBody>
            <p>{avisoVentasOlvidadas?.principal}</p>
            {avisoVentasOlvidadas?.detalles.map((detalle) => (
              <p key={detalle} className="text-sm text-gray-600">
                {detalle}
              </p>
            ))}
          </ModalBody>
          <ModalFooter>
            <Button
              color="primary"
              variant="flat"
              onClick={() => {
                setConfirmacionOlvido(false);
                onClose();
              }}
            >
              Quiero volver a revisar
            </Button>
            <Button
              color="success"
              className="text-white bg-green-600"
              onClick={() => {
                setConfirmacionOlvido(false);
                handleCerrarCaja();
              }}
              isLoading={isLoading}
            >
              Estoy seguro, continuar
            </Button>
          </ModalFooter>
        </ModalContent>
      </Modal>
    </>
  );
};

export default ModalDetalleVentas; 