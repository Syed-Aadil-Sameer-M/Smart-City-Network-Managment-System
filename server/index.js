import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import { connectDB } from './config/db.js';
import { seedDatabase } from './seed.js';
import authRoutes from './routes/auth.js';
import dataRoutes from './routes/data.js';
import rpcRoutes from './routes/rpc.js';
import functionRoutes from './routes/functions.js';

const app = express();
const PORT = Number(process.env.PORT || 5000);

app.use(cors());
app.use(express.json({ limit: '5mb' }));

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, database: 'mongodb', uri: process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/scnms' });
});

app.use('/api/auth', authRoutes);
app.use('/api/data', dataRoutes);
app.use('/api/rpc', rpcRoutes);
app.use('/api/functions', functionRoutes);

async function start() {
  await connectDB();
  await seedDatabase();
  app.listen(PORT, () => {
    console.log(`SCNMS Express server listening on http://localhost:${PORT}`);
  });
}

start().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
