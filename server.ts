import express from 'express';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { createServer as createViteServer } from 'vite';
import { GoogleGenAI, Type } from '@google/genai';
import dotenv from 'dotenv';

dotenv.config();

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// Read Firebase projectId from provisioned config for cryptographic ID token verification
let firebaseProjectId = '';
try {
  const cfgPath = path.resolve(__dirname, 'firebase-applet-config.json');
  if (fs.existsSync(cfgPath)) {
    const cfg = JSON.parse(fs.readFileSync(cfgPath, 'utf-8'));
    firebaseProjectId = cfg.projectId || '';
  }
} catch (err) {
  console.error('Could not read firebase-applet-config.json:', err);
}

const geminiApiKey = process.env.GEMINI_API_KEY;
const ai = geminiApiKey
  ? new GoogleGenAI({
      apiKey: geminiApiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    })
  : null;

// --- Firebase ID Token Verification (RS256 via Google Public JWKS, no IAM required) ---
interface CachedJwks {
  keys: Record<string, crypto.JsonWebKey>;
  expiresAt: number;
}
let jwksCache: CachedJwks | null = null;

async function getFirebasePublicKeys(): Promise<Record<string, crypto.JsonWebKey>> {
  const now = Date.now();
  if (jwksCache && now < jwksCache.expiresAt) {
    return jwksCache.keys;
  }

  const res = await fetch(
    'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com'
  );
  if (!res.ok) {
    throw new Error('Failed to fetch Google Firebase public keys');
  }

  const cacheControl = res.headers.get('cache-control') || '';
  const maxAgeMatch = cacheControl.match(/max-age=(\d+)/);
  const maxAgeMs = maxAgeMatch ? Number(maxAgeMatch[1]) * 1000 : 3600 * 1000;

  const data = (await res.json()) as { keys?: Array<crypto.JsonWebKey & { kid?: string }> };
  const map: Record<string, crypto.JsonWebKey> = {};
  for (const key of data.keys || []) {
    if (key.kid) {
      map[key.kid] = key;
    }
  }

  jwksCache = { keys: map, expiresAt: now + maxAgeMs };
  return map;
}

interface VerifiedFirebaseUser {
  uid: string;
  email: string;
  emailVerified: boolean;
}

async function verifyBearerFirebaseToken(authHeader?: string): Promise<VerifiedFirebaseUser | null> {
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return null;
  }
  const token = authHeader.slice(7).trim();
  const parts = token.split('.');
  if (parts.length !== 3) {
    return null;
  }

  try {
    const [encodedHeader, encodedPayload, encodedSig] = parts;
    const header = JSON.parse(Buffer.from(encodedHeader, 'base64url').toString('utf8'));
    const payload = JSON.parse(Buffer.from(encodedPayload, 'base64url').toString('utf8'));

    if (header.alg !== 'RS256' || !header.kid) {
      return null;
    }

    const nowSec = Math.floor(Date.now() / 1000);
    if (typeof payload.exp !== 'number' || payload.exp <= nowSec) {
      return null;
    }
    if (typeof payload.iat !== 'number' || payload.iat > nowSec + 300) {
      return null;
    }
    if (firebaseProjectId) {
      if (payload.aud !== firebaseProjectId) {
        return null;
      }
      if (payload.iss !== `https://securetoken.google.com/${firebaseProjectId}`) {
        return null;
      }
    }
    if (typeof payload.sub !== 'string' || !payload.sub) {
      return null;
    }

    const keys = await getFirebasePublicKeys();
    const jwk = keys[header.kid];
    if (!jwk) {
      return null;
    }

    const publicKey = crypto.createPublicKey({ key: jwk, format: 'jwk' });
    const isValid = crypto.verify(
      'RSA-SHA256',
      Buffer.from(`${encodedHeader}.${encodedPayload}`),
      publicKey,
      Buffer.from(encodedSig, 'base64url')
    );

    if (!isValid) {
      return null;
    }

    return {
      uid: payload.sub,
      email: typeof payload.email === 'string' ? payload.email : '',
      emailVerified: Boolean(payload.email_verified),
    };
  } catch (err) {
    console.error('Token verification failed:', err);
    return null;
  }
}

// Per-user daily quota for El Patrón AI (returns HTTP 429 when exceeded)
const DAILY_PATRON_LIMIT = 30;
const dailyQuotaMap = new Map<string, { dateKey: string; count: number }>();

function consumeDailyQuota(uid: string): boolean {
  const today = new Date().toISOString().split('T')[0];
  const entry = dailyQuotaMap.get(uid);
  if (!entry || entry.dateKey !== today) {
    dailyQuotaMap.set(uid, { dateKey: today, count: 1 });
    return true;
  }
  if (entry.count >= DAILY_PATRON_LIMIT) {
    return false;
  }
  entry.count += 1;
  return true;
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '5mb' }));

  // --- Ticket OCR Endpoint (Authenticated) ---
  app.post('/api/analyze-ticket', async (req, res) => {
    try {
      const user = await verifyBearerFirebaseToken(req.headers.authorization);
      if (!user || !user.emailVerified) {
        return res.status(403).json({
          error: 'Se requiere una cuenta verificada con Licencia Vitalicia activa.',
        });
      }

      const { imageBase64, mimeType, categories } = req.body || {};
      if (!imageBase64 || typeof imageBase64 !== 'string') {
        return res.status(400).json({ error: 'No se proporcionó imagen del ticket.' });
      }
      if (!ai) {
        return res.status(503).json({
          error: 'El servicio de análisis de tickets no está disponible temporalmente.',
        });
      }

      const allowedCategories =
        Array.isArray(categories) && categories.length > 0
          ? categories.slice(0, 40).map((c) => String(c))
          : ['Carnes', 'Lácteos', 'Abarrotes', 'Frutas y verduras', 'Secos', 'Desechables'];

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: {
          parts: [
            {
              inlineData: {
                data: imageBase64,
                mimeType: typeof mimeType === 'string' ? mimeType : 'image/jpeg',
              },
            },
            {
              text: `Analiza este ticket de compra de un negocio de alimentos. Extrae el proveedor, la fecha (YYYY-MM-DD, o la fecha de hoy si no es visible), la mejor categoría coincidente de esta lista exacta [${allowedCategories.join(', ')}], el monto total numérico y los artículos principales.`,
            },
          ],
        },
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              supplier: { type: Type.STRING },
              date: { type: Type.STRING },
              category: { type: Type.STRING },
              total: { type: Type.NUMBER },
              items: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    name: { type: Type.STRING },
                    qty: { type: Type.NUMBER },
                    unit: { type: Type.STRING },
                    price: { type: Type.NUMBER },
                  },
                },
              },
            },
            required: ['supplier', 'date', 'category', 'total', 'items'],
          },
        },
      });

      const raw = (response.text || '{}').trim();
      const parsed = JSON.parse(raw);
      return res.json(parsed);
    } catch (err: unknown) {
      console.error('Error analyzing ticket:', err);
      const message = err instanceof Error ? err.message : 'Error al analizar el ticket';
      return res.status(500).json({ error: message });
    }
  });

  // --- El Patrón AI Proxy Endpoint (Authenticated + Rate Limited) ---
  app.post('/api/patron', async (req, res) => {
    try {
      const user = await verifyBearerFirebaseToken(req.headers.authorization);
      if (!user || !user.emailVerified) {
        return res.status(403).json({
          error: 'Se requiere una Licencia Vitalicia activa para consultar a El Patrón.',
        });
      }

      if (!consumeDailyQuota(user.uid)) {
        return res.status(429).json({
          error: 'Alcanzaste tu límite diario de consultas con El Patrón. Vuelve mañana.',
        });
      }

      if (!ai) {
        return res.status(503).json({
          error: 'El servicio de asesoría inteligente no está configurado en el servidor.',
        });
      }

      const { prompt, contextoNegocio, historial } = req.body || {};
      if (!prompt || typeof prompt !== 'string' || !prompt.trim()) {
        return res.status(400).json({ error: 'Escribe una consulta válida.' });
      }

      const businessName =
        typeof contextoNegocio?.nombreNegocio === 'string' && contextoNegocio.nombreNegocio.trim()
          ? contextoNegocio.nombreNegocio.trim()
          : 'tu negocio';

      const safeContext = JSON.stringify(contextoNegocio || {}, null, 2).slice(0, 8000);

      const chatHistory = Array.isArray(historial)
        ? historial
            .slice(-14)
            .filter(
              (h: unknown): h is { role: 'user' | 'model'; text: string } =>
                typeof h === 'object' &&
                h !== null &&
                ((h as { role?: string }).role === 'user' ||
                  (h as { role?: string }).role === 'model') &&
                typeof (h as { text?: string }).text === 'string'
            )
            .map((h) => ({
              role: h.role,
              parts: [{ text: h.text.slice(0, 2000) }],
            }))
        : [];

      const chat = ai.chats.create({
        model: 'gemini-4-hydrogen',
        history: chatHistory,
        config: {
          systemInstruction: `Eres "El Patrón", un asesor financiero y operativo de restaurantes con la personalidad audaz, directa, leal y ambiciosa inspirada en Tony Montana (Scarface), hablando en español natural con chispa y firmeza ("¡Oye chico!", "Aquí los números mandan", "Vamos a poner este negocio a facturar como se debe").
Asesoras exclusivamente al dueño/a de "${businessName}" usando los números reales proporcionados abajo.
Reglas:
- Basa tus diagnósticos, alertas de mermas, control de costos de materia prima, flujo de efectivo y recomendaciones de inventario estrictamente en el contexto real del negocio.
- Sé concreto, accionable y breve (máximo 2-3 párrafos o viñetas claras).
- Nunca menciones otros restaurantes ni nombres ajenos a "${businessName}".

DATOS REALES ACTUALES DEL NEGOCIO:
${safeContext}`,
        },
      });

      const result = await chat.sendMessage({ message: prompt.trim().slice(0, 2000) });
      return res.json({ reply: result.text || '¡Oye chico! Revisa tus números y volvemos a atacar.' });
    } catch (err: unknown) {
      console.error('Error in /api/patron:', err);
      const message = err instanceof Error ? err.message : 'Error al procesar la consulta.';
      return res.status(500).json({ error: message });
    }
  });

  // Vite middleware for development
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(path.resolve(__dirname, 'dist')));
    app.get('*', (_, res) => {
      res.sendFile(path.resolve(__dirname, 'dist', 'index.html'));
    });
  }

  const port = Number(process.env.PORT || 3000);
  app.listen(port, '0.0.0.0', () => {
    console.log(`Server running on http://localhost:${port}`);
  });
}

startServer();
