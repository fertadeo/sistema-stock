'use client';

import React, { createContext, useContext, ReactNode } from 'react';

/**
 * Google Maps DESHABILITADO por costos (nov 2026: Directions N+1 → cargos altos).
 * No se carga el script de Google (ni Places / Directions / Geocoding JS).
 * NO poner en false sin pedido explícito + alternativa de presupuesto/OSM.
 * `npm run assert:no-google-maps` exige que esto quede en true.
 */
export const GOOGLE_MAPS_JS_DISABLED = true;

interface GoogleMapsContextValue {
  isLoaded: boolean;
  disabled: boolean;
}

const GoogleMapsContext = createContext<GoogleMapsContextValue>({
  isLoaded: false,
  disabled: GOOGLE_MAPS_JS_DISABLED,
});

export const RIO_CUARTO_BOUNDS = {
  north: -33.0,
  south: -33.2,
  east: -64.2,
  west: -64.4,
};

export function isInRioCuartoBounds(lat: number, lng: number): boolean {
  return (
    lat >= RIO_CUARTO_BOUNDS.south &&
    lat <= RIO_CUARTO_BOUNDS.north &&
    lng >= RIO_CUARTO_BOUNDS.west &&
    lng <= RIO_CUARTO_BOUNDS.east
  );
}

export const EMPRESA_COORDENADAS = { lat: -33.141709, lng: -64.3634274 };

export function GoogleMapsDisabledBanner() {
  return (
    <div className="flex h-full min-h-[240px] flex-col items-center justify-center gap-2 bg-red-50 p-6 text-center text-sm text-gray-700">
      <p className="text-base font-semibold text-red-700">Google Maps deshabilitado</p>
      <p className="max-w-md">
        Se cortaron Directions, Geocoding, Places y la carga del mapa para frenar cargos
        en Google Cloud. La hoja de ruta / Excel siguen disponibles sin llamar a Google.
      </p>
    </div>
  );
}

/** No carga el script de Google; deja renderizar el resto de la página. */
export function GoogleMapsProvider({ children }: { children: ReactNode }) {
  return (
    <GoogleMapsContext.Provider
      value={{ isLoaded: false, disabled: GOOGLE_MAPS_JS_DISABLED }}
    >
      {children}
    </GoogleMapsContext.Provider>
  );
}

export function useGoogleMaps() {
  return useContext(GoogleMapsContext);
}

export function useGoogleMapsLoader() {
  return {
    isLoaded: false as boolean,
    loadError: new Error('Google Maps deshabilitado por costos'),
  };
}
