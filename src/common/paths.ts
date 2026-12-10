import { existsSync, readFileSync } from 'fs';
import { resolve } from 'path';
import { parseEnv } from 'util';

// Resolved from this file's location (src/common or dist/common) instead of
// process.cwd(), so the app works no matter which directory it is started from.
const PROJECT_ROOT = resolve(__dirname, '..', '..');

// The folders are fixed when this file is first loaded, which is before
// ConfigModule reads .env. So .env is read here first; until December 2026
// ASSETS_DIR and UPLOADS_DIR in .env were silently ignored. Values already in
// the environment win. Tests (NODE_ENV=test) never read the developer's .env.
export function loadEnvFile(
  file = resolve(PROJECT_ROOT, '.env'),
  env: NodeJS.ProcessEnv = process.env,
) {
  if (env.NODE_ENV === 'test' || !existsSync(file)) return;
  for (const [key, value] of Object.entries(
    parseEnv(readFileSync(file, 'utf8')),
  )) {
    if (env[key] === undefined) env[key] = value;
  }
}

loadEnvFile();

export const ASSETS_DIR = process.env.ASSETS_DIR
  ? resolve(process.env.ASSETS_DIR)
  : resolve(PROJECT_ROOT, 'assets');

export const UPLOADS_DIR = process.env.UPLOADS_DIR
  ? resolve(process.env.UPLOADS_DIR)
  : resolve(PROJECT_ROOT, 'uploads');
