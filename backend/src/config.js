// Central configuration, all from environment variables so the same image
// runs unchanged locally (LocalStack + local Mongo) and on AWS.
export const config = {
  port: Number(process.env.PORT || 8080),
  region: process.env.AWS_REGION || 'us-east-1',
  bucket: process.env.S3_BUCKET || 'cloud-project-media',

  // Only set S3_ENDPOINT for local dev against LocalStack/MinIO.
  // When unset, the SDK talks to real AWS S3 and (on EC2) uses the
  // instance's IAM role for credentials automatically.
  s3Endpoint: process.env.S3_ENDPOINT || undefined,

  presignTtl: Number(process.env.PRESIGN_TTL || 3600),
  maxUploadMb: Number(process.env.MAX_UPLOAD_MB || 25),

  // --- Database (MongoDB) ---
  mongoUri: process.env.MONGO_URI || 'mongodb://localhost:27017/cloudstudio',

  // --- Auth (JWT in an httpOnly cookie) ---
  jwtSecret: process.env.JWT_SECRET || 'dev-insecure-secret-change-me',
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '7d',
  cookieName: 'cis_token',
  // Anonymous session cookie — gives guests ownership isolation without an account.
  guestCookieName: 'cis_guest',
  // Set COOKIE_SECURE=true once you serve the app over HTTPS.
  cookieSecure: process.env.COOKIE_SECURE === 'true',
};

// S3 prefixes. Objects are namespaced per user: <prefix><userId>/<file>.
export const KEYS = {
  uploads: 'uploads/',
  processed: 'processed/',
  thumbnails: 'thumbnails/',
};
