/**
 * Falla si el frontend vuelve a cargar Google Maps JS / pegarle a la API de Maps.
 * Uso: npm run assert:no-google-maps
 */
const fs = require('fs');
const path = require('path');

const ROOTS = [
  path.join(__dirname, '..', 'app'),
  path.join(__dirname, '..', 'components'),
  path.join(__dirname, '..', 'lib'),
];

const FORBIDDEN_URLS = ['maps.googleapis.com', 'maps.google.com/maps/api'];

function walk(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === 'node_modules' || entry.name === '.next') continue;
      walk(full, out);
    } else if (/\.(ts|tsx|js|jsx)$/.test(entry.name)) {
      out.push(full);
    }
  }
  return out;
}

const offenders = [];
for (const root of ROOTS) {
  for (const file of walk(root)) {
    const text = fs.readFileSync(file, 'utf8');
    const lines = text.split(/\r?\n/);
    lines.forEach((line, idx) => {
      const trimmed = line.trim();
      const isComment =
        trimmed.startsWith('//') ||
        trimmed.startsWith('*') ||
        trimmed.startsWith('/*');
      for (const needle of FORBIDDEN_URLS) {
        if (!line.includes(needle)) continue;
        if (isComment) continue;
        if (/https?:\/\//.test(line) || /fetch\s*\(/.test(line) || /`https/.test(line)) {
          offenders.push(`${file}:${idx + 1}: ${trimmed.slice(0, 120)}`);
        }
      }
    });

    // Loader activo de la lib de Google (excepto si está detrás del flag disabled)
    if (
      /useJsApiLoader\s*\(/.test(text) &&
      !file.replace(/\\/g, '/').endsWith('components/GoogleMapsProvider.tsx')
    ) {
      offenders.push(`${file}: useJsApiLoader fuera del provider controlado`);
    }
  }
}

// El provider debe mantener el kill switch en true
const providerPath = path.join(
  __dirname,
  '..',
  'components',
  'GoogleMapsProvider.tsx'
);
if (fs.existsSync(providerPath)) {
  const provider = fs.readFileSync(providerPath, 'utf8');
  if (!/GOOGLE_MAPS_JS_DISABLED\s*=\s*true/.test(provider)) {
    offenders.push(
      `${providerPath}: GOOGLE_MAPS_JS_DISABLED debe ser true (bloqueo de costos)`
    );
  }
  if (/useJsApiLoader\s*\(/.test(provider)) {
    offenders.push(
      `${providerPath}: no debe llamar useJsApiLoader mientras Maps esté bloqueado`
    );
  }
}

// "Estoy acá" es GPS del dispositivo + Haversine local. No usa Google Maps
// y no tiene que quedar apagado por el incidente de facturación.
const estoyAcaGoogleNeedles = [
  'maps.googleapis.com',
  'maps.google.com',
  'useJsApiLoader',
  'google.maps',
  '@react-google-maps/api',
];
const estoyAcaImplFiles = [
  path.join(__dirname, '..', 'lib', 'hooks', 'useEstoyAca.ts'),
  path.join(__dirname, '..', 'lib', 'geolocation', 'distancia.ts'),
  path.join(__dirname, '..', 'lib', 'geolocation', 'config.ts'),
];
for (const file of estoyAcaImplFiles) {
  if (!fs.existsSync(file)) {
    offenders.push(`${file}: falta un archivo de la ruta Estoy acá`);
    continue;
  }
  const text = fs.readFileSync(file, 'utf8');
  if (/ESTOY_ACA_DESHABILITADO\s*=\s*true/.test(text)) {
    offenders.push(`${file}: Estoy acá no debe quedar pausado`);
  }
  for (const needle of estoyAcaGoogleNeedles) {
    if (text.includes(needle)) {
      offenders.push(`${file}: la ruta de Estoy acá no debe referenciar ${needle}`);
    }
  }
}

const repartidorRapidoPath = path.join(__dirname, '..', 'components', 'RepartidorRapido.tsx');
if (fs.existsSync(repartidorRapidoPath)) {
  const repartidor = fs.readFileSync(repartidorRapidoPath, 'utf8');
  if (
    /ESTOY_ACA_DESHABILITADO/.test(repartidor) ||
    /Estoy acá \(pausado\)/.test(repartidor) ||
    /Pausado temporalmente\. No consulta tu ubicación/.test(repartidor)
  ) {
    offenders.push(`${repartidorRapidoPath}: el botón Estoy acá no debe quedar pausado`);
  }
  const handler = repartidor.match(
    /const manejarEstoyAca = async \(\) => \{[\s\S]*?\n  \};/
  );
  if (!handler) {
    offenders.push(`${repartidorRapidoPath}: no se encontró manejarEstoyAca`);
  } else if (
    estoyAcaGoogleNeedles.some((needle) => handler[0].includes(needle)) ||
    /\bfetch\s*\(/.test(handler[0]) ||
    /geocodificarDireccion\s*\(/.test(handler[0])
  ) {
    offenders.push(
      `${repartidorRapidoPath}: manejarEstoyAca no debe llamar a Google ni a geocoding`
    );
  }
}

const estoyAcaHook = path.join(__dirname, '..', 'lib', 'hooks', 'useEstoyAca.ts');
if (fs.existsSync(estoyAcaHook)) {
  const hook = fs.readFileSync(estoyAcaHook, 'utf8');
  if (/\bfetch\s*\(/.test(hook)) {
    offenders.push(
      `${estoyAcaHook}: useEstoyAca no debe hacer fetch; la ubicación sale de navigator.geolocation`
    );
  }
  if (!/navigator\.geolocation\.getCurrentPosition\s*\(/.test(hook)) {
    offenders.push(
      `${estoyAcaHook}: Estoy acá debe pedir la ubicación con navigator.geolocation.getCurrentPosition`
    );
  }
  if (!/calcularDistanciaMetros\s*\(/.test(hook)) {
    offenders.push(
      `${estoyAcaHook}: Estoy acá debe filtrar clientes con calcularDistanciaMetros (Haversine local)`
    );
  }
}

const distanciaPath = path.join(__dirname, '..', 'lib', 'geolocation', 'distancia.ts');
if (fs.existsSync(distanciaPath)) {
  const distancia = fs.readFileSync(distanciaPath, 'utf8');
  if (/\bfetch\s*\(/.test(distancia) || !/Math\.atan2/.test(distancia)) {
    offenders.push(
      `${distanciaPath}: la distancia debe seguir siendo Haversine local, sin fetch`
    );
  }
}

const autocompletePath = path.join(__dirname, '..', 'components', 'AddressAutocomplete.tsx');
if (fs.existsSync(autocompletePath)) {
  const autocomplete = fs.readFileSync(autocompletePath, 'utf8');
  if (!/GOOGLE_MAPS_JS_DISABLED\s*\|\|\s*!isLoaded/.test(autocomplete)) {
    offenders.push(
      `${autocompletePath}: el autocompletado de Places debe quedar detrás de GOOGLE_MAPS_JS_DISABLED`
    );
  }
}

if (offenders.length > 0) {
  console.error('FATAL: riesgo de facturación Google Maps en frontend:\n');
  for (const o of offenders) console.error(' -', o);
  process.exit(1);
}

console.log('OK: frontend sin URLs/loader activos de Google Maps');
console.log('OK: Estoy acá usa GPS del dispositivo y Haversine local');
process.exit(0);
