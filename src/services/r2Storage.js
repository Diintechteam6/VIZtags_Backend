const crypto = require('crypto');

let S3Client, PutObjectCommand;
try {
  ({ S3Client, PutObjectCommand } = require('@aws-sdk/client-s3'));
} catch {
  // Handled gracefully if package is not installed
}

function isR2Configured() {
  return Boolean(
    S3Client &&
      PutObjectCommand &&
      process.env.R2_ACCOUNT_ID &&
      process.env.R2_ACCESS_KEY_ID &&
      process.env.R2_SECRET_ACCESS_KEY &&
      process.env.R2_BUCKET_NAME &&
      process.env.R2_PUBLIC_URL
  );
}

function getR2Client() {
  return new S3Client({
    region: 'auto',
    endpoint: `https://${process.env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`,
    credentials: {
      accessKeyId: process.env.R2_ACCESS_KEY_ID,
      secretAccessKey: process.env.R2_SECRET_ACCESS_KEY,
    },
  });
}

/**
 * Uploads a base64 data URL image to Cloudflare R2 and returns the public URL.
 * If the value is already a URL or R2 is not configured yet, returns it as-is.
 */
async function uploadImageToR2({ dataUrl, folder = 'products', fileNameHint = 'item' }) {
  if (!dataUrl || typeof dataUrl !== 'string') return '';
  const trimmed = dataUrl.trim();
  if (!trimmed.startsWith('data:image/')) return trimmed;
  if (!isR2Configured()) return trimmed;

  const match = trimmed.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
  if (!match) return trimmed;

  const contentType = match[1];
  const ext = contentType.split('/')[1]?.replace('jpeg', 'jpg') || 'jpg';
  const buffer = Buffer.from(match[2], 'base64');
  const safeHint = String(fileNameHint || 'item')
    .toLowerCase()
    .replace(/[^a-z0-9-_]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
  const unique = crypto.randomBytes(4).toString('hex');
  const key = `${folder}/${safeHint || 'item'}-${Date.now()}-${unique}.${ext}`;

  try {
    const client = getR2Client();
    await client.send(
      new PutObjectCommand({
        Bucket: process.env.R2_BUCKET_NAME,
        Key: key,
        Body: buffer,
        ContentType: contentType,
      })
    );

    const publicBase = process.env.R2_PUBLIC_URL.replace(/\/+$/, '');
    return `${publicBase}/${key}`;
  } catch (err) {
    console.warn('R2 upload failed, falling back to inline image:', err.Code || err.message);
    return trimmed;
  }
}

module.exports = {
  isR2Configured,
  uploadImageToR2,
};
