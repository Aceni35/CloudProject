import { Router } from 'express';
import multer from 'multer';
import { randomUUID } from 'node:crypto';
import { config, KEYS } from '../config.js';
import { putObject, getObjectBuffer, getObjectStream, deleteObject } from '../s3.js';
import { processImage } from '../image.js';
import { withIdentity } from '../auth.js';
import { Image } from '../models/Image.js';

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: config.maxUploadMb * 1024 * 1024 },
});

const router = Router();

// Optional identity: logged-in users get a persisted gallery, guests get a
// session-scoped namespace but nothing is written to the database.
router.use(withIdentity);

function sanitize(name) {
  return (name || 'file')
    .toLowerCase()
    .replace(/[^a-z0-9.\-_]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
}

// All of an owner's objects live under <prefix><ownerId>/. ownerId is either a
// real userId or "guest-<uuid>" — same isolation either way.
function ownsKey(ownerId, key) {
  if (!key) return false;
  return [KEYS.uploads, KEYS.processed, KEYS.thumbnails].some((p) =>
    key.startsWith(`${p}${ownerId}/`)
  );
}

// Shape returned to the client for guests (no DB doc / no id).
function transient(fields) {
  return { ...fields, createdAt: new Date() };
}

// Upload an original to S3. Persisted in Mongo only for logged-in users.
router.post('/images', upload.single('file'), async (req, res, next) => {
  try {
    if (!req.file) return res.status(400).json({ error: 'No file provided (field name: "file").' });
    if (!req.file.mimetype?.startsWith('image/'))
      return res.status(400).json({ error: 'Only image files are allowed.' });

    const name = sanitize(req.file.originalname);
    const key = `${KEYS.uploads}${req.ownerId}/${randomUUID()}-${name}`;
    await putObject(key, req.file.buffer, req.file.mimetype);

    const fields = {
      kind: 'upload',
      key,
      name,
      size: req.file.size,
      contentType: req.file.mimetype,
    };
    if (req.isGuest) return res.status(201).json(transient(fields));

    const doc = await Image.create({ userId: req.ownerId, ...fields });
    res.status(201).json(doc);
  } catch (err) {
    next(err);
  }
});

// List uploads. Guests get [] (their session is held only in the browser).
router.get('/images', async (req, res, next) => {
  try {
    if (req.isGuest) return res.json([]);
    const docs = await Image.find({ userId: req.ownerId, kind: 'upload' }).sort({ createdAt: -1 });
    res.json(docs);
  } catch (err) {
    next(err);
  }
});

// Apply transforms to one of the owner's uploads and save the result.
router.post('/images/process', async (req, res, next) => {
  try {
    const { key, operations } = req.body || {};
    if (!key || !key.startsWith(KEYS.uploads) || !ownsKey(req.ownerId, key))
      return res.status(403).json({ error: 'You do not own that source image.' });

    const src = await getObjectBuffer(key);
    const { buffer, contentType, ext } = await processImage(src, operations || {});

    const base = key.split('/').pop().replace(/\.[^.]+$/, '');
    const name = `${base}.${ext}`;
    const outKey = `${KEYS.processed}${req.ownerId}/${randomUUID()}-${name}`;
    await putObject(outKey, buffer, contentType);

    const fields = {
      kind: 'processed',
      key: outKey,
      name,
      size: buffer.length,
      contentType,
      sourceKey: key,
      operations: operations || {},
    };
    if (req.isGuest) return res.status(201).json(transient(fields));

    const doc = await Image.create({ userId: req.ownerId, ...fields });
    res.status(201).json(doc);
  } catch (err) {
    next(err);
  }
});

// Stream an object from S3. Ownership is enforced from the cookie-derived
// ownerId, so neither users nor guests can fetch each other's files.
router.get('/file', async (req, res, next) => {
  try {
    const { key } = req.query;
    if (!ownsKey(req.ownerId, key)) return res.status(403).json({ error: 'Forbidden' });
    const { body, contentType } = await getObjectStream(key);
    res.setHeader('Content-Type', contentType || 'application/octet-stream');
    res.setHeader('Cache-Control', 'private, max-age=300');
    body.pipe(res);
  } catch (err) {
    if (err?.name === 'NoSuchKey') return res.status(404).json({ error: 'Not found' });
    next(err);
  }
});

router.delete('/images', async (req, res, next) => {
  try {
    const { key } = req.query;
    if (!ownsKey(req.ownerId, key)) return res.status(403).json({ error: 'Forbidden' });
    await deleteObject(key);
    if (!req.isGuest) await Image.deleteOne({ userId: req.ownerId, key });
    res.status(204).end();
  } catch (err) {
    next(err);
  }
});

export default router;
