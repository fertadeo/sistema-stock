export interface CoordenadasGeocodificadas {
  latitud: string;
  longitud: string;
  direccion?: string;
}

/**
 * Geocoding deshabilitado (Google Maps bloqueado por costos).
 */
export async function geocodificarDireccion(
  _direccion: string
): Promise<CoordenadasGeocodificadas | null> {
  return null;
}
