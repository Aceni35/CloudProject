// Thin wrapper around the AWS SDK v3 S3 client.
// This is the "cloud storage" concept: every byte lives in an S3 bucket,
// the container itself stays stateless.
import {
  S3Client,
  PutObjectCommand,
  GetObjectCommand,
  ListObjectsV2Command,
  DeleteObjectCommand,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { config } from './config.js';

export const s3 = new S3Client({
  region: config.region,
  // forcePathStyle is required by LocalStack/MinIO; harmless to leave on
  // only when a custom endpoint is configured.
  ...(config.s3Endpoint
    ? { endpoint: config.s3Endpoint, forcePathStyle: true }
    : {}),
});

export async function putObject(key, body, contentType) {
  await s3.send(
    new PutObjectCommand({
      Bucket: config.bucket,
      Key: key,
      Body: body,
      ContentType: contentType,
    })
  );
  return key;
}

// Pull an object fully into memory (used before handing bytes to sharp).
export async function getObjectBuffer(key) {
  const res = await s3.send(
    new GetObjectCommand({ Bucket: config.bucket, Key: key })
  );
  const bytes = await res.Body.transformToByteArray();
  return Buffer.from(bytes);
}

// Stream an object straight through the API to the browser, so we never
// depend on bucket CORS or public access for display.
export async function getObjectStream(key) {
  const res = await s3.send(
    new GetObjectCommand({ Bucket: config.bucket, Key: key })
  );
  return { body: res.Body, contentType: res.ContentType };
}

export async function listObjects(prefix) {
  const res = await s3.send(
    new ListObjectsV2Command({ Bucket: config.bucket, Prefix: prefix })
  );
  return (res.Contents || [])
    .filter((o) => o.Size > 0) // skip the "folder" placeholder key
    .map((o) => ({
      key: o.Key,
      name: o.Key.slice(prefix.length),
      size: o.Size,
      lastModified: o.LastModified,
    }))
    .sort((a, b) => new Date(b.lastModified) - new Date(a.lastModified));
}

export async function deleteObject(key) {
  await s3.send(
    new DeleteObjectCommand({ Bucket: config.bucket, Key: key })
  );
}

// A time-limited signed URL that lets the browser fetch directly from S3
// without the bucket being public. Returned for demonstration; the UI uses
// the proxied /api/file route by default.
export function presignedUrl(key) {
  return getSignedUrl(
    s3,
    new GetObjectCommand({ Bucket: config.bucket, Key: key }),
    { expiresIn: config.presignTtl }
  );
}
