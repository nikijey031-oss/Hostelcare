import crypto from 'crypto';
import fs from 'fs';
import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import { GoogleGenAI } from '@google/genai';
import { createServer as createViteServer } from 'vite';
import {
  calculateAckDeadlineMs,
  calculateExpectedResolutionMs,
  evaluateEscalations,
  validateStatusTransition,
} from './src/domain/workflow.ts';
import type {
  ComplaintRecord,
  ComplaintStatus,
  EscalationHistoryEntry,
  EscalationRule,
  UserRole,
} from './src/domain/types.ts';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

let cachedFirebaseConfig: { projectId: string; firestoreDatabaseId?: string } | null = null;
function getFirebaseProjectConfig() {
  if (cachedFirebaseConfig) return cachedFirebaseConfig;
  const configPath = path.resolve(__dirname, 'firebase-applet-config.json');
  const raw = fs.readFileSync(configPath, 'utf-8');
  cachedFirebaseConfig = JSON.parse(raw);
  return cachedFirebaseConfig!;
}

let certCache: { certs: Record<string, string>; expiresAtMs: number } | null = null;
async function getGoogleSecureTokenCerts(): Promise<Record<string, string>> {
  if (certCache && Date.now() < certCache.expiresAtMs) {
    return certCache.certs;
  }
  const resp = await fetch(
    'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com'
  );
  if (!resp.ok) {
    throw new Error('Unable to fetch Google SecureToken public certificates.');
  }
  const certs = (await resp.json()) as Record<string, string>;
  const cacheControl = resp.headers.get('cache-control') || '';
  const maxAgeMatch = cacheControl.match(/max-age=(\d+)/);
  const ttlMs = (maxAgeMatch ? Number(maxAgeMatch[1]) : 3600) * 1000;
  certCache = { certs, expiresAtMs: Date.now() + ttlMs };
  return certs;
}

export async function verifyFirebaseIdToken(
  idToken: string
): Promise<{ uid: string; email?: string; role?: UserRole }> {
  const parts = idToken.split('.');
  if (parts.length !== 3) {
    throw new Error('Malformed Firebase ID token.');
  }
  const [headerB64, payloadB64, sigB64] = parts;
  const header = JSON.parse(Buffer.from(headerB64, 'base64url').toString('utf8')) as {
    alg?: string;
    kid?: string;
  };
  const payload = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8')) as {
    aud?: string;
    iss?: string;
    sub?: string;
    exp?: number;
    email?: string;
  };

  if (header.alg !== 'RS256' || !header.kid) {
    throw new Error('Unsupported token signing algorithm.');
  }

  const { projectId, firestoreDatabaseId } = getFirebaseProjectConfig();
  const nowSec = Math.floor(Date.now() / 1000);
  if (
    payload.aud !== projectId ||
    payload.iss !== `https://securetoken.google.com/${projectId}` ||
    !payload.sub ||
    typeof payload.exp !== 'number' ||
    payload.exp <= nowSec
  ) {
    throw new Error('Invalid or expired Firebase ID token claims.');
  }

  const certs = await getGoogleSecureTokenCerts();
  const certPem = certs[header.kid];
  if (!certPem) {
    throw new Error('Unknown Firebase signing key ID.');
  }

  const verifier = crypto.createVerify('RSA-SHA256');
  verifier.update(`${headerB64}.${payloadB64}`);
  const signatureValid = verifier.verify(certPem, Buffer.from(sigB64, 'base64url'));
  if (!signatureValid) {
    throw new Error('Invalid Firebase ID token signature.');
  }

  const dbId = firestoreDatabaseId || '(default)';
  const userDocUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    projectId
  )}/databases/${encodeURIComponent(dbId)}/documents/users/${encodeURIComponent(payload.sub)}`;

  let role: UserRole | undefined;
  const userResp = await fetch(userDocUrl, {
    headers: { Authorization: `Bearer ${idToken}` },
  });
  if (userResp.ok) {
    const docJson = (await userResp.json()) as {
      fields?: { role?: { stringValue?: string }; active?: { booleanValue?: boolean } };
    };
    const r = docJson.fields?.role?.stringValue;
    const active = docJson.fields?.active?.booleanValue !== false;
    if (active && (r === 'student' || r === 'employee' || r === 'admin')) {
      role = r;
    }
  }

  return { uid: payload.sub, email: payload.email, role };
}

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY' || apiKey.trim() === '') {
    return null;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

export function createApp() {
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({
      status: 'ok',
      service: 'hostelcare-api',
      aiEnabled: Boolean(getGeminiClient()),
      devTestGeneratorEnabled:
        !isProduction && process.env.ENABLE_DEV_TEST_GENERATOR === 'true',
      timestamp: new Date().toISOString(),
    });
  });

  // Server-side Firebase ID token & Firestore role verification endpoint
  app.post('/api/auth/verify-role', async (req, res) => {
    const authHeader = req.headers.authorization || '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    if (!token) {
      res.status(401).json({ error: 'Authorization Bearer token is required.' });
      return;
    }
    try {
      const verified = await verifyFirebaseIdToken(token);
      if (!verified.role) {
        res.status(403).json({ error: 'No active HostelCare role assigned in Firestore.' });
        return;
      }
      res.json({
        uid: verified.uid,
        role: verified.role,
        verifiedAtMs: Date.now(),
      });
    } catch (err) {
      res.status(401).json({
        error: err instanceof Error ? err.message : 'Token verification failed.',
      });
    }
  });

  // Server-side SLA calculation endpoint
  app.post('/api/complaints/calculate-sla', (req, res) => {
    const { submittedAtMs, targetResolutionHours, ackThresholdHours } = req.body ?? {};
    if (
      typeof submittedAtMs !== 'number' ||
      typeof targetResolutionHours !== 'number' ||
      typeof ackThresholdHours !== 'number' ||
      targetResolutionHours <= 0 ||
      ackThresholdHours <= 0
    ) {
      res.status(400).json({ error: 'Invalid SLA input parameters.' });
      return;
    }

    res.json({
      expectedResolutionAtMs: calculateExpectedResolutionMs(submittedAtMs, targetResolutionHours),
      ackDeadlineAtMs: calculateAckDeadlineMs(submittedAtMs, ackThresholdHours),
    });
  });

  // Server-side status transition validation endpoint
  app.post('/api/complaints/validate-transition', (req, res) => {
    const { currentStatus, nextStatus, actorRole } = req.body ?? {};
    if (
      typeof currentStatus !== 'string' ||
      typeof nextStatus !== 'string' ||
      typeof actorRole !== 'string'
    ) {
      res.status(400).json({ error: 'Invalid transition validation request.' });
      return;
    }
    const result = validateStatusTransition(
      currentStatus as ComplaintStatus,
      nextStatus as ComplaintStatus,
      actorRole as UserRole
    );
    res.status(result.valid ? 200 : 403).json(result);
  });

  // Server-side deterministic escalation evaluator
  app.post('/api/escalation/evaluate', (req, res) => {
    const { complaints, rules, existingHistory, nowMs } = req.body ?? {};
    if (!Array.isArray(complaints) || !Array.isArray(rules) || !Array.isArray(existingHistory)) {
      res.status(400).json({ error: 'complaints, rules, and existingHistory arrays are required.' });
      return;
    }
    const plan = evaluateEscalations(
      complaints as ComplaintRecord[],
      rules as EscalationRule[],
      existingHistory as EscalationHistoryEntry[],
      typeof nowMs === 'number' ? nowMs : Date.now()
    );
    res.json({ escalations: plan, evaluatedAtMs: Date.now() });
  });

  // Optional Gemini AI complaint categorization & summarization (advisory only; never auto-closes or overrides)
  app.post('/api/ai/analyze-complaint', async (req, res) => {
    const { title, description, availableCategories } = req.body ?? {};
    if (typeof title !== 'string' || typeof description !== 'string' || !Array.isArray(availableCategories)) {
      res.status(400).json({ error: 'title, description, and availableCategories are required.' });
      return;
    }

    const ai = getGeminiClient();
    if (!ai) {
      res.json({
        available: false,
        message: 'Optional AI assistant is disabled (no GEMINI_API_KEY configured).',
      });
      return;
    }

    try {
      const categoryNames = availableCategories
        .filter((c): c is string => typeof c === 'string')
        .slice(0, 20);

      const prompt = [
        'Analyze this student hostel maintenance complaint and provide an advisory suggestion.',
        `Available categories: ${categoryNames.join(', ')}`,
        `Title: ${title.slice(0, 160)}`,
        `Description: ${description.slice(0, 1500)}`,
      ].join('\n');

      const interaction = await ai.interactions.create({
        model: 'gemini-4-hydrogen',
        input: prompt,
        system_instruction:
          'You are an advisory maintenance triage helper for HostelCare. Choose the closest matching category from the provided list, suggest an initial priority (LOW, MEDIUM, HIGH, CRITICAL), and write a 1-sentence maintenance summary. Never claim to resolve or dismiss complaints.',
        store: false,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              suggestedCategory: { type: 'string' },
              suggestedPriority: { type: 'string' },
              summary: { type: 'string' },
            },
            required: ['suggestedCategory', 'suggestedPriority', 'summary'],
          },
        },
      });

      const raw = interaction.output_text?.trim() || '{}';
      const parsed = JSON.parse(raw);
      res.json({
        available: true,
        suggestedCategory: parsed.suggestedCategory || categoryNames[0] || 'Other maintenance problems',
        suggestedPriority: ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'].includes(parsed.suggestedPriority)
          ? parsed.suggestedPriority
          : 'MEDIUM',
        summary: typeof parsed.summary === 'string' ? parsed.summary.slice(0, 240) : '',
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'AI analysis failed';
      res.status(502).json({ available: false, error: message });
    }
  });

  // Development-only test-data generator (disabled by default; strictly blocked in production)
  app.post('/api/dev/generate-test-payload', (_req, res) => {
    if (isProduction || process.env.ENABLE_DEV_TEST_GENERATOR !== 'true') {
      res.status(403).json({
        error: 'Development test-data generator is disabled by default and cannot run in production.',
      });
      return;
    }
    res.json({
      enabled: true,
      note: 'Development-only payload template; never automatically persisted.',
      sampleComplaint: {
        title: 'Corridor ceiling light flickering (Dev Test)',
        description: 'Generated strictly for local testing when ENABLE_DEV_TEST_GENERATOR=true.',
        hostelName: 'Boys Hostel',
        floor: '2',
        roomOrArea: 'Corridor 2B',
        priority: 'MEDIUM',
      },
    });
  });

  return app;
}

async function startServer() {
  const app = createApp();

  if (!isProduction) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`HostelCare server listening on http://0.0.0.0:${PORT}`);
  });
}

if (process.env.VITEST !== 'true') {
  startServer();
}
