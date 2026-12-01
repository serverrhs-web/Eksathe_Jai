import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const SOLUTION_ID = 'gmp_mcp_codeassist_v1_aistudio';

function loadEnvFile(filePath) {
  if (!fs.existsSync(filePath)) return;
  const lines = fs.readFileSync(filePath, 'utf-8').split(/\r?\n/);
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eqIdx = line.indexOf('=');
    if (eqIdx <= 0) continue;
    const key = line.slice(0, eqIdx).trim();
    let value = line.slice(eqIdx + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (value !== '' && !(key in process.env)) {
      process.env[key] = value;
    }
  }
}

loadEnvFile(path.join(__dirname, '.env'));

const app = express();
app.set('trust proxy', 1);
app.use(express.json({ limit: '64kb' }));
const PORT = Number(process.env.PORT) || 3000;

function stripTrailingSlash(url) {
  return String(url || '').replace(/\/+$/, '');
}

function getMapsApiKey() {
  return String(
    process.env.GOOGLE_MAPS_BROWSER_API_KEY ||
      process.env.GOOGLE_MAPS_API_KEY ||
      process.env.VITE_GOOGLE_MAPS_API_KEY ||
      process.env.GMP_API_KEY ||
      process.env.MAPS_API_KEY ||
      ''
  ).trim();
}

function getServerMapsApiKey() {
  return String(
    process.env.GOOGLE_MAPS_SERVER_API_KEY ||
      process.env.GOOGLE_MAPS_API_KEY ||
      process.env.VITE_GOOGLE_MAPS_API_KEY ||
      process.env.GMP_API_KEY ||
      process.env.MAPS_API_KEY ||
      ''
  ).trim();
}

function loadFirebaseConfig() {
  if (process.env.FIREBASE_API_KEY && process.env.FIREBASE_PROJECT_ID) {
    return {
      configured: true,
      config: {
        projectId: process.env.FIREBASE_PROJECT_ID,
        appId: process.env.FIREBASE_APP_ID || '',
        apiKey: process.env.FIREBASE_API_KEY,
        authDomain: process.env.FIREBASE_AUTH_DOMAIN || '',
        firestoreDatabaseId: process.env.FIREBASE_FIRESTORE_DATABASE_ID || '(default)',
        storageBucket: process.env.FIREBASE_STORAGE_BUCKET || '',
        messagingSenderId: process.env.FIREBASE_MESSAGING_SENDER_ID || ''
      }
    };
  }
  const appletConfigPath = path.join(__dirname, 'firebase-applet-config.json');
  if (fs.existsSync(appletConfigPath)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(appletConfigPath, 'utf-8'));
      if (parsed && parsed.apiKey && parsed.projectId) {
        return { configured: true, config: parsed };
      }
    } catch (err) {
      console.warn('Failed to parse firebase-applet-config.json:', err.message);
    }
  }
  return { configured: false, config: null };
}

class MapsUpstreamError extends Error {
  constructor(status, message, rpcStatus = '', code = '') {
    super(message);
    this.httpStatus = status;
    this.rpcStatus = rpcStatus;
    this.code = code;
  }
}

function classifyMapsError(httpStatus, message = '', rpcStatus = '', details = []) {
  const haystack = `${message} ${JSON.stringify(details || [])}`.toLowerCase();
  if (httpStatus === 429 || rpcStatus === 'RESOURCE_EXHAUSTED') {
    return 'RESOURCE_EXHAUSTED';
  }
  if (
    haystack.includes('referer') ||
    haystack.includes('referrer') ||
    haystack.includes('api_key_http_referrer_blocked')
  ) {
    return 'REFERER_BLOCKED';
  }
  if (
    haystack.includes('service_disabled') ||
    haystack.includes('has not been used in project') ||
    haystack.includes('is disabled')
  ) {
    return 'API_NOT_ENABLED';
  }
  if (httpStatus === 403 || rpcStatus === 'PERMISSION_DENIED') {
    return 'PERMISSION_DENIED';
  }
  return 'UPSTREAM_ERROR';
}

async function fetchGoogleMapsApi(url, { method = 'GET', headers = {}, body, timeoutMs = 15000 } = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      method,
      signal: controller.signal,
      headers: {
        Accept: 'application/json',
        'X-Goog-Maps-Solution-ID': SOLUTION_ID,
        ...headers
      },
      body
    });
    const text = await res.text();
    let data = null;
    if (text) {
      try {
        data = JSON.parse(text);
      } catch {
        data = null;
      }
    }
    const rpcStatus = data?.error?.status || '';
    const errMsg = data?.error?.message || '';
    const errCode = classifyMapsError(res.status, errMsg, rpcStatus, data?.error?.details);
    if (res.status === 429 || rpcStatus === 'RESOURCE_EXHAUSTED') {
      throw new MapsUpstreamError(
        429,
        errMsg || 'Google Maps API quota exceeded.',
        'RESOURCE_EXHAUSTED',
        'RESOURCE_EXHAUSTED'
      );
    }
    if (!res.ok) {
      const status = res.status >= 400 && res.status < 600 ? res.status : 502;
      throw new MapsUpstreamError(
        status,
        errMsg || `Google Maps upstream HTTP ${res.status}`,
        rpcStatus,
        errCode
      );
    }
    return data ?? {};
  } catch (err) {
    if (err instanceof MapsUpstreamError) throw err;
    if (err?.name === 'AbortError') {
      throw new MapsUpstreamError(504, 'Google Maps API request timed out.', 'DEADLINE_EXCEEDED', 'TIMEOUT');
    }
    throw new MapsUpstreamError(502, 'Google Maps API request failed.', 'UNAVAILABLE', 'NETWORK_ERROR');
  } finally {
    clearTimeout(timer);
  }
}

function sendMapsError(res, err, fallbackMsg) {
  if (err instanceof MapsUpstreamError) {
    return res.status(err.httpStatus).json({
      error: err.message || fallbackMsg,
      status: err.rpcStatus || undefined,
      code: err.code || undefined
    });
  }
  return res.status(502).json({ error: fallbackMsg, code: 'UPSTREAM_ERROR' });
}

app.get('/api/health', (_req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.json({ ok: true });
});

app.get('/api/firebase-config', (_req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.json(loadFirebaseConfig());
});

app.get('/api/config', (_req, res) => {
  const fb = loadFirebaseConfig();
  const mapsKey = getMapsApiKey();
  const serverMapsKey = getServerMapsApiKey();
  res.setHeader('Cache-Control', 'no-store');
  res.json({
    firebase: fb,
    maps: {
      configured: Boolean(mapsKey),
      apiKey: mapsKey,
      serverConfigured: Boolean(serverMapsKey)
    },
    apis: {
      whatsappBaseUrl: stripTrailingSlash(process.env.WHATSAPP_BASE_URL || 'https://wa.me')
    }
  });
});

app.get('/api/geocode', async (req, res) => {
  const q = String(req.query.q || '').trim();
  if (!q) {
    return res.status(400).json({ error: 'Missing query parameter q' });
  }
  const apiKey = getServerMapsApiKey();
  if (!apiKey) {
    return res.status(503).json({ error: 'Google Maps API key is not configured on the server', code: 'NO_KEY' });
  }
  const params = new URLSearchParams({
    regionCode: 'bd',
    languageCode: 'en',
    'locationBias.rectangle.low.latitude': '23.6',
    'locationBias.rectangle.low.longitude': '90.2',
    'locationBias.rectangle.high.latitude': '24.1',
    'locationBias.rectangle.high.longitude': '90.6'
  });
  const url = `https://geocode.googleapis.com/v4/geocode/address/${encodeURIComponent(q)}?${params.toString()}`;
  try {
    const data = await fetchGoogleMapsApi(url, {
      headers: {
        'X-Goog-Api-Key': apiKey,
        'X-Goog-FieldMask': 'results.placeId,results.formattedAddress,results.location'
      },
      timeoutMs: 12000
    });
    res.json({ results: Array.isArray(data.results) ? data.results : [] });
  } catch (err) {
    sendMapsError(res, err, 'Geocoding request failed');
  }
});

app.get('/api/reverse-geocode', async (req, res) => {
  const lat = Number(req.query.lat);
  const lon = Number(req.query.lon ?? req.query.lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
    return res.status(400).json({ error: 'Invalid lat or lon parameter' });
  }
  const apiKey = getServerMapsApiKey();
  if (!apiKey) {
    return res.status(503).json({ error: 'Google Maps API key is not configured on the server', code: 'NO_KEY' });
  }
  const params = new URLSearchParams({
    'location.latitude': String(lat),
    'location.longitude': String(lon),
    languageCode: 'en',
    regionCode: 'bd'
  });
  const url = `https://geocode.googleapis.com/v4/geocode/location?${params.toString()}`;
  try {
    const data = await fetchGoogleMapsApi(url, {
      headers: {
        'X-Goog-Api-Key': apiKey,
        'X-Goog-FieldMask': 'results.placeId,results.formattedAddress,results.addressComponents'
      },
      timeoutMs: 12000
    });
    res.json({ results: Array.isArray(data.results) ? data.results : [] });
  } catch (err) {
    sendMapsError(res, err, 'Reverse geocoding request failed');
  }
});

app.get('/api/route', async (req, res) => {
  const fromLat = Number(req.query.fromLat);
  const fromLng = Number(req.query.fromLng);
  const toLat = Number(req.query.toLat);
  const toLng = Number(req.query.toLng);
  if (
    !Number.isFinite(fromLat) ||
    !Number.isFinite(fromLng) ||
    !Number.isFinite(toLat) ||
    !Number.isFinite(toLng)
  ) {
    return res.status(400).json({ error: 'Invalid route coordinates' });
  }
  const apiKey = getServerMapsApiKey();
  if (!apiKey) {
    return res.status(503).json({ error: 'Google Maps API key is not configured on the server', code: 'NO_KEY' });
  }
  const url = 'https://routes.googleapis.com/directions/v2:computeRoutes';
  const payload = {
    origin: {
      location: {
        latLng: { latitude: fromLat, longitude: fromLng }
      }
    },
    destination: {
      location: {
        latLng: { latitude: toLat, longitude: toLng }
      }
    },
    travelMode: 'DRIVE',
    routingPreference: 'TRAFFIC_AWARE',
    computeAlternativeRoutes: true,
    languageCode: 'en-US',
    units: 'METRIC'
  };
  try {
    const data = await fetchGoogleMapsApi(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Goog-Api-Key': apiKey,
        'X-Goog-FieldMask':
          'routes.distanceMeters,routes.duration,routes.polyline.encodedPolyline,routes.legs.steps.navigationInstruction,routes.legs.steps.distanceMeters,routes.routeLabels'
      },
      body: JSON.stringify(payload),
      timeoutMs: 20000
    });
    res.json({ routes: Array.isArray(data.routes) ? data.routes : [] });
  } catch (err) {
    sendMapsError(res, err, 'Routing request failed');
  }
});

app.get('/api/weather', async (req, res) => {
  const lat = Number(req.query.lat);
  const lng = Number(req.query.lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
    return res.status(400).json({ error: 'Invalid weather coordinates' });
  }
  const apiKey = getServerMapsApiKey();
  if (!apiKey) {
    return res.status(503).json({ error: 'Google Maps API key is not configured on the server', code: 'NO_KEY' });
  }
  const params = new URLSearchParams({
    key: apiKey,
    'location.latitude': String(lat),
    'location.longitude': String(lng),
    hours: '240',
    pageSize: '240'
  });
  const url = `https://weather.googleapis.com/v1/forecast/hours:lookup?${params.toString()}`;
  try {
    const data = await fetchGoogleMapsApi(url, { timeoutMs: 12000 });
    res.json({
      forecastHours: Array.isArray(data.forecastHours) ? data.forecastHours : [],
      timeZone: data.timeZone || null
    });
  } catch (err) {
    sendMapsError(res, err, 'Weather request failed');
  }
});

app.get('/sw.js', (_req, res) => {
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Service-Worker-Allowed', '/');
  res.type('application/javascript');
  res.sendFile(path.join(__dirname, 'sw.js'));
});

app.get('/manifest.webmanifest', (_req, res) => {
  res.setHeader('Content-Type', 'application/manifest+json');
  res.sendFile(path.join(__dirname, 'manifest.webmanifest'));
});

app.use('/icons', express.static(path.join(__dirname, 'icons')));
app.use('/assets', express.static(path.join(__dirname, 'public', 'assets')));

app.get('/', (_req, res) => {
  res.sendFile(path.join(__dirname, 'index.html'));
});

app.get('*', (req, res) => {
  if (req.path.startsWith('/api/')) {
    return res.status(404).json({ error: 'Not found' });
  }
  res.sendFile(path.join(__dirname, 'index.html'));
});

app.listen(PORT, '0.0.0.0', () => {
  console.log(`Eksathe Jai server listening on http://0.0.0.0:${PORT}`);
});
