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

const estoyAcaConfig = path.join(__dirname, '..', 'lib', 'geolocation', 'config.ts');
if (fs.existsSync(estoyAcaConfig)) {
  const config = fs.readFileSync(estoyAcaConfig, 'utf8');
  if (!/ESTOY_ACA_DESHABILITADO\s*=\s*true/.test(config)) {
    offenders.push(
      `${estoyAcaConfig}: ESTOY_ACA_DESHABILITADO debe ser true`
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
process.exit(0);
