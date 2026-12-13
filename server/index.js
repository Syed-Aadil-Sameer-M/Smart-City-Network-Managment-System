import 'dotenv/config';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import cors from 'cors';
import { connectDB } from './config/db.js';
import { seedDatabase } from './seed.js';
import authRoutes from './routes/auth.js';
import userRoutes from './routes/users.js';
import orgRoutes from './routes/org.js';
import dataRoutes from './routes/data.js';
import rpcRoutes from './routes/rpc.js';
import functionRoutes from './routes/functions.js';
import operationRequestRoutes from './routes/operationRequests.js';
import { createRateLimiter, sanitizeRequestBody, securityHeaders } from './middleware/security.js';

export function createApp() {
  const app = express();
  app.set('trust proxy', 1);

  const allowedOrigins = (process.env.CORS_ORIGINS || 'http://localhost:5173,http://127.0.0.1:5173,http://localhost:4173')
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean);

  app.use(securityHeaders);
  app.use(
    cors({
      origin(origin, callback) {
        if (!origin || allowedOrigins.includes(origin)) {
          return callback(null, true);
        }
        return callback(new Error('Not allowed by CORS policy'));
      },
      credentials: true,
      methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'Authorization'],
    })
  );

  app.use(express.json({ limit: '5mb' }));
  app.use(sanitizeRequestBody);
  app.use(
    '/api',
    createRateLimiter({
      name: 'api-global',
      windowMs: 60 * 1000,
      max: 300,
      message: 'Rate limit exceeded. Slow down requests.',
    })
  );

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, database: 'mongodb', status: 'healthy' });
  });

  app.use('/api/auth', authRoutes);
  app.use('/api/users', userRoutes);
  app.use('/api/org', orgRoutes);
  app.use('/api/data', dataRoutes);
  app.use('/api/rpc', rpcRoutes);
  app.use('/api/functions', functionRoutes);
  app.use('/api/operation-requests', operationRequestRoutes);

  // Global error handler
  app.use((err, _req, res, _next) => {
    if (err?.message === 'Not allowed by CORS policy') {
      return res.status(403).json({ error: err.message });
    }
    return res.status(err?.status || 500).json({ error: err?.message || 'Internal server error' });
  });

  return app;
}

const PORT = Number(process.env.PORT || 5000);

async function start() {
  await connectDB();
  await seedDatabase();
  const app = createApp();
  app.listen(PORT, () => {
    console.log(`SCNMS Express server listening on http://localhost:${PORT}`);
  });
}

const isDirectRun =
  process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirectRun) {
  start().catch((err) => {
    console.error('Failed to start server:', err);
    process.exit(1);
  });
}
