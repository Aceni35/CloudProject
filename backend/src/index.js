import express from 'express';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import { config } from './config.js';
import { connectDb } from './db.js';
import authRoutes from './routes/auth.js';
import imageRoutes from './routes/images.js';

const app = express();

// origin:true reflects the request origin; credentials:true lets the auth
// cookie flow when the frontend is served from a different origin.
app.use(cors({ origin: true, credentials: true }));
app.use(express.json({ limit: '2mb' }));
app.use(cookieParser());

app.get('/', (_req, res) => res.json({ service: 'cloud-image-api', status: 'ok' }));
app.get('/api/health', (_req, res) => res.json({ status: 'ok' }));

app.use('/api/auth', authRoutes);
app.use('/api', imageRoutes);

// Centralized error handler.
// eslint-disable-next-line no-unused-vars
app.use((err, _req, res, _next) => {
  console.error(err);
  if (err?.code === 'LIMIT_FILE_SIZE')
    return res.status(413).json({ error: `File too large (max ${config.maxUploadMb} MB).` });
  res.status(err.statusCode || 500).json({ error: err.message || 'Internal error' });
});

connectDb()
  .then(() => {
    app.listen(config.port, () => {
      console.log(`cloud-image-api listening on :${config.port}`);
      console.log(`  region=${config.region} bucket=${config.bucket}` +
        (config.s3Endpoint ? ` endpoint=${config.s3Endpoint}` : ''));
    });
  })
  .catch((err) => {
    console.error('Failed to connect to MongoDB:', err.message);
    process.exit(1);
  });
