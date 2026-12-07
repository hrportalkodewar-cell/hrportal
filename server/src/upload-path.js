
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const serverRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '..'
);

export function ensureUploadDir(...segments) {
  const uploadRoot = process.env.VERCEL
    ? '/tmp/hrportal/uploads'
    : path.join(serverRoot, 'uploads');

  const directory = path.join(uploadRoot, ...segments);

  fs.mkdirSync(directory, { recursive: true });

  return directory;
}
