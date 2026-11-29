import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { initializeApp, getApps, getApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';
import { getMessaging } from 'firebase-admin/messaging';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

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
    if (!(key in process.env)) {
      process.env[key] = value;
    }
  }
}

loadEnvFile(path.join(__dirname, '.env'));

const app = express();
app.use(express.json({ limit: '64kb' }));
const PORT = Number(process.env.PORT) || 3000;

function stripTrailingSlash(url) {
  return String(url || '').replace(/\/+$/, '');
}

function getApiEndpoints() {
  return {
    nominatimBaseUrl: stripTrailingSlash(
      process.env.NOMINATIM_API_BASE_URL || 'https://nominatim.openstreetmap.org'
    ),
    osrmBaseUrl: stripTrailingSlash(
      process.env.OSRM_API_BASE_URL || 'https://router.project-osrm.org'
    ),
    openMeteoBaseUrl: stripTrailingSlash(
      process.env.OPEN_METEO_API_BASE_URL || 'https://api.open-meteo.com'
    ),
    esriWorldImageryTileUrl:
      process.env.ESRI_WORLD_IMAGERY_TILE_URL ||
      'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
    esriLabelsTileUrl:
      process.env.ESRI_LABELS_TILE_URL ||
      'https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}',
    googleMapsBaseUrl: stripTrailingSlash(
      process.env.GOOGLE_MAPS_BASE_URL || 'https://www.google.com/maps'
    ),
    whatsappBaseUrl: stripTrailingSlash(
      process.env.WHATSAPP_BASE_URL || 'https://wa.me'
    )
  };
}

function loadFirebaseConfig() {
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

  const envConfig = {
    apiKey: process.env.FIREBASE_API_KEY || '',
    authDomain: process.env.FIREBASE_AUTH_DOMAIN || '',
    projectId: process.env.FIREBASE_PROJECT_ID || '',
    storageBucket: process.env.FIREBASE_STORAGE_BUCKET || '',
    messagingSenderId: process.env.FIREBASE_MESSAGING_SENDER_ID || '',
    appId: process.env.FIREBASE_APP_ID || '',
    measurementId: process.env.FIREBASE_MEASUREMENT_ID || ''
  };

  if (envConfig.apiKey && envConfig.projectId) {
    return { configured: true, config: envConfig };
  }

  return { configured: false, config: null };
}

async function fetchUpstreamJson(url, timeoutMs = 15000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const upstream = await fetch(url, {
      signal: controller.signal,
      headers: {
        Accept: 'application/json',
        'User-Agent': 'EksatheJai/1.0'
      }
    });
    if (!upstream.ok) {
      throw new Error(`Upstream HTTP ${upstream.status}`);
    }
    return await upstream.json();
  } finally {
    clearTimeout(timer);
  }
}

function getAdminApp() {
  const fb = loadFirebaseConfig();
  if (!fb.configured || !fb.config?.projectId) return null;
  if (getApps().length) return getApp();
  return initializeApp({ projectId: fb.config.projectId });
}

function getAdminDb(adminApp) {
  const fb = loadFirebaseConfig();
  const dbId = fb.config?.firestoreDatabaseId;
  if (dbId && dbId !== '(default)') {
    return getFirestore(adminApp, dbId);
  }
  return getFirestore(adminApp);
}

async function requireFirebaseAuth(req, res, next) {
  const adminApp = getAdminApp();
  if (!adminApp) {
    return res.status(503).json({ error: 'Firebase is not configured on the server' });
  }
  const authHeader = String(req.headers.authorization || '');
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  if (!match) {
    return res.status(401).json({ error: 'Missing Authorization Bearer token' });
  }
  try {
    const decoded = await getAuth(adminApp).verifyIdToken(match[1].trim());
    req.user = decoded;
    req.adminApp = adminApp;
    next();
  } catch {
    return res.status(401).json({ error: 'Invalid or expired Firebase ID token' });
  }
}

app.get('/api/firebase-config', (_req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.json(loadFirebaseConfig());
});

app.get('/api/config', (_req, res) => {
  const apis = getApiEndpoints();
  const fb = loadFirebaseConfig();
  res.setHeader('Cache-Control', 'no-store');
  res.json({
    firebase: {
      ...fb,
      vapidKey: process.env.FIREBASE_VAPID_KEY || ''
    },
    apis: {
      esriWorldImageryTileUrl: apis.esriWorldImageryTileUrl,
      esriLabelsTileUrl: apis.esriLabelsTileUrl,
      googleMapsBaseUrl: apis.googleMapsBaseUrl,
      whatsappBaseUrl: apis.whatsappBaseUrl
    }
  });
});

app.post('/api/notify', requireFirebaseAuth, async (req, res) => {
  const body = req.body || {};
  const type = String(body.type || '').trim();
  const recipientUid = String(body.recipientUid || '').trim();
  const rideId = String(body.rideId || '').trim().slice(0, 128);
  const bookingId = String(body.bookingId || '').trim().slice(0, 200);
  const title = String(body.title || '').trim().slice(0, 120);
  const msgBody = String(body.body || '').trim().slice(0, 240);

  if (!['ride_accepted', 'new_message'].includes(type)) {
    return res.status(400).json({ error: 'Invalid notification type' });
  }
  if (!recipientUid || recipientUid === req.user.uid) {
    return res.status(400).json({ error: 'Invalid recipientUid' });
  }
  if (!title || !msgBody) {
    return res.status(400).json({ error: 'Notification title and body are required' });
  }

  try {
    const adminDb = getAdminDb(req.adminApp);
    if (bookingId) {
      const bookingSnap = await adminDb.collection('bookings').doc(bookingId).get();
      if (!bookingSnap.exists) {
        return res.status(404).json({ error: 'Booking not found' });
      }
      const b = bookingSnap.data() || {};
      const participants = [b.driverUid, b.riderUid];
      if (!participants.includes(req.user.uid) || !participants.includes(recipientUid)) {
        return res.status(403).json({ error: 'Not authorized to notify this participant' });
      }
    }

    const tokenDoc = await adminDb.collection('fcmTokens').doc(recipientUid).get();
    const tokens = Array.isArray(tokenDoc.data()?.tokens)
      ? tokenDoc.data().tokens.filter(t => typeof t === 'string' && t.length > 0)
      : [];

    if (!tokens.length) {
      return res.json({ ok: true, sent: 0, reason: 'no_registered_tokens' });
    }

    const messaging = getMessaging(req.adminApp);
    const result = await messaging.sendEachForMulticast({
      tokens,
      notification: { title, body: msgBody },
      data: {
        type,
        rideId,
        bookingId,
        page: 'accepted',
        url: '/?page=accepted'
      },
      webpush: {
        notification: {
          title,
          body: msgBody,
          icon: '/icons/icon-192.png',
          badge: '/icons/icon-192.png'
        },
        fcmOptions: {
          link: '/?page=accepted'
        }
      }
    });

    const invalidTokens = [];
    result.responses.forEach((resp, idx) => {
      if (!resp.success) {
        const code = resp.error?.code || '';
        if (
          code === 'messaging/registration-token-not-registered' ||
          code === 'messaging/invalid-registration-token'
        ) {
          invalidTokens.push(tokens[idx]);
        }
      }
    });

    if (invalidTokens.length) {
      await adminDb.collection('fcmTokens').doc(recipientUid).update({
        tokens: FieldValue.arrayRemove(...invalidTokens)
      }).catch(() => {});
    }

    return res.json({
      ok: true,
      sent: result.successCount,
      failed: result.failureCount
    });
  } catch (err) {
    const code = String(err?.code || err?.message || '');
    if (/PERMISSION_DENIED|UNAUTHENTICATED|credential|Could not load the default credentials|7 PERMISSION_DENIED/i.test(code)) {
      return res.json({ ok: false, sent: 0, reason: 'fcm_iam_required' });
    }
    return res.status(500).json({ error: 'Failed to dispatch push notification' });
  }
});

app.get('/api/geocode', async (req, res) => {
  const q = String(req.query.q || '').trim();
  if (!q) {
    return res.status(400).json({ error: 'Missing query parameter q' });
  }
  const { nominatimBaseUrl } = getApiEndpoints();
  const url = `${nominatimBaseUrl}/search?format=jsonv2&limit=1&countrycodes=bd&viewbox=90.2,24.1,90.6,23.6&q=${encodeURIComponent(q)}`;
  try {
    const data = await fetchUpstreamJson(url, 12000);
    res.json(data);
  } catch (err) {
    res.status(502).json({ error: err.message || 'Geocoding request failed' });
  }
});

app.get('/api/reverse-geocode', async (req, res) => {
  const lat = Number(req.query.lat);
  const lon = Number(req.query.lon);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
    return res.status(400).json({ error: 'Invalid lat or lon parameter' });
  }
  const { nominatimBaseUrl } = getApiEndpoints();
  const url = `${nominatimBaseUrl}/reverse?format=jsonv2&zoom=17&lat=${lat}&lon=${lon}`;
  try {
    const data = await fetchUpstreamJson(url, 12000);
    res.json(data);
  } catch (err) {
    res.status(502).json({ error: err.message || 'Reverse geocoding request failed' });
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
  const { osrmBaseUrl } = getApiEndpoints();
  const url = `${osrmBaseUrl}/route/v1/driving/${fromLng},${fromLat};${toLng},${toLat}?overview=full&geometries=geojson&alternatives=true&steps=true`;
  try {
    const data = await fetchUpstreamJson(url, 20000);
    res.json(data);
  } catch (err) {
    res.status(502).json({ error: err.message || 'Routing request failed' });
  }
});

app.get('/api/weather', async (req, res) => {
  const lat = Number(req.query.lat);
  const lng = Number(req.query.lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
    return res.status(400).json({ error: 'Invalid weather coordinates' });
  }
  const { openMeteoBaseUrl } = getApiEndpoints();
  const url = `${openMeteoBaseUrl}/v1/forecast?latitude=${lat}&longitude=${lng}&hourly=temperature_2m,precipitation_probability,weathercode&timezone=auto&forecast_days=16`;
  try {
    const data = await fetchUpstreamJson(url, 12000);
    res.json(data);
  } catch (err) {
    res.status(502).json({ error: err.message || 'Weather request failed' });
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
