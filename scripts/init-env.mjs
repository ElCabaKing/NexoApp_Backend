// Creates .env from env.example with fresh secrets. Never overwrites a file.
import { randomBytes } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';

const target = process.argv[2] ?? '.env';
const secret = (bytes) => randomBytes(bytes).toString('base64url');
const values = {
  DATABASE_URL: '',
  JWT_SECRET: secret(48),
  ADMIN_PASSWORD: secret(18),
};

let content = readFileSync(new URL('../env.example', import.meta.url), 'utf8');
for (const [name, value] of Object.entries(values)) {
  content = content.replace(new RegExp(`^${name}=.*$`, 'm'), () => `${name}=${value}`);
}

try {
  writeFileSync(target, content, { flag: 'wx' });
} catch (error) {
  if (error.code !== 'EEXIST') throw error;
  console.error(`${target} already exists. Nothing was changed.`);
  process.exit(1);
}
console.log(`Created ${target}. Still to fill in: DATABASE_URL and ADMIN_EMAIL.`);
