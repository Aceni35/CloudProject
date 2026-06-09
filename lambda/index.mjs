// S3-triggered Lambda: whenever a new object lands under uploads/, generate a
// 240px thumbnail and write it to thumbnails/. This is the "cloud computing"
// (serverless) piece — no server to manage, it scales per-event.
import { S3Client, GetObjectCommand, PutObjectCommand } from '@aws-sdk/client-s3';
import sharp from 'sharp';

const s3 = new S3Client({});
const THUMB_PREFIX = 'thumbnails/';
const UPLOAD_PREFIX = 'uploads/';
const THUMB_WIDTH = 240;

async function streamToBuffer(stream) {
  return Buffer.from(await stream.transformToByteArray());
}

export const handler = async (event) => {
  for (const record of event.Records || []) {
    const bucket = record.s3.bucket.name;
    // Keys arrive URL-encoded in S3 events (spaces -> +, etc.).
    const key = decodeURIComponent(record.s3.object.key.replace(/\+/g, ' '));

    // Only thumbnail originals, and never recurse on our own output.
    if (!key.startsWith(UPLOAD_PREFIX)) continue;

    const obj = await s3.send(new GetObjectCommand({ Bucket: bucket, Key: key }));
    const input = await streamToBuffer(obj.Body);

    const thumb = await sharp(input, { failOn: 'none' })
      .resize({ width: THUMB_WIDTH, withoutEnlargement: true })
      .webp({ quality: 80 })
      .toBuffer();

    // Preserve the per-user sub-path: uploads/<userId>/<file> -> thumbnails/<userId>/<file>.webp
    const rest = key.slice(UPLOAD_PREFIX.length).replace(/\.[^.]+$/, '');
    const thumbKey = `${THUMB_PREFIX}${rest}.webp`;

    await s3.send(
      new PutObjectCommand({
        Bucket: bucket,
        Key: thumbKey,
        Body: thumb,
        ContentType: 'image/webp',
      })
    );

    console.log(`thumbnail: ${key} -> ${thumbKey} (${thumb.length} bytes)`);
  }

  return { ok: true, processed: (event.Records || []).length };
};
