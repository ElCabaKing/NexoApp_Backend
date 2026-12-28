import { MAX_PASSWORD_LENGTH } from '../auth/password.service.js';
import { isValidEmail, normalizeEmail } from '../common/dto.js';

/** Validated configuration; a class so that it can be injected. */
export abstract class AppConfig {
  nodeEnv: 'development' | 'test' | 'production';
  port: number;
  databaseUrl: string;
  jwtSecret: string;
  /** Public origin of the web app, without trailing slash. */
  frontendUrl: string;
  appName: string;
  /** Number of reverse proxies whose X-Forwarded-For entry is trusted. */
  trustProxyHops: number;
  admin?: { email: string; password: string };
  email:
    | { provider: 'log' }
    | { provider: 'brevo'; apiKey: string; from: { email: string; name: string } };
}

const MIN_SECRET_LENGTH = 32;
export const MIN_ADMIN_PASSWORD_LENGTH = 12;

type Env = Record<string, string | undefined>;

/**
 * Validates the environment once, at boot. Every problem is reported together
 * and messages never contain the offending values, which may be secrets.
 */
export function loadConfig(env: Env): AppConfig {
  const errors: string[] = [];
  const value = (name: string) => env[name]?.trim() || undefined;
  const required = (name: string) => {
    const result = value(name);
    if (!result) errors.push(`${name} is required`);
    return result ?? '';
  };
  const integer = (name: string, fallback: number) => {
    const raw = value(name);
    if (raw === undefined) return fallback;
    if (!/^\d+$/.test(raw)) errors.push(`${name} must be a non-negative integer`);
    return Number(raw);
  };

  const nodeEnv = value('NODE_ENV') ?? 'development';
  if (!['development', 'test', 'production'].includes(nodeEnv)) {
    errors.push('NODE_ENV must be development, test or production');
  }
  const production = nodeEnv === 'production';

  const databaseUrl = required('DATABASE_URL');
  const jwtSecret = required('JWT_SECRET');
  if (jwtSecret && jwtSecret.length < MIN_SECRET_LENGTH) {
    errors.push(`JWT_SECRET must have at least ${MIN_SECRET_LENGTH} characters`);
  }
  const frontendUrl = required('FRONTEND_URL').replace(/\/+$/, '');
  if (frontendUrl && !/^https?:\/\/[^/\s#?]+(\/[^\s#?]*)?$/.test(frontendUrl)) {
    errors.push('FRONTEND_URL must be an http(s) URL without query or fragment');
  }

  let email: AppConfig['email'] = { provider: 'log' };
  const provider = required('EMAIL_PROVIDER');
  if (provider === 'brevo') {
    email = {
      provider,
      apiKey: required('BREVO_API_KEY'),
      from: {
        email: required('EMAIL_FROM'),
        name: value('EMAIL_FROM_NAME') ?? value('APP_NAME') ?? 'NexoApp',
      },
    };
  } else if (provider === 'log') {
    // The log provider prints invite links, which are credentials.
    if (production) errors.push('EMAIL_PROVIDER=log is not allowed in production');
  } else if (provider) {
    errors.push('EMAIL_PROVIDER must be brevo or log');
  }

  // The same limits as the login, or the admin could never sign in.
  const rawAdminEmail = value('ADMIN_EMAIL');
  const adminEmail = rawAdminEmail && normalizeEmail(rawAdminEmail);
  const adminPassword = env.ADMIN_PASSWORD || undefined;
  if (adminEmail && !adminPassword) errors.push('ADMIN_PASSWORD is required with ADMIN_EMAIL');
  if (adminPassword && !adminEmail) errors.push('ADMIN_EMAIL is required with ADMIN_PASSWORD');
  if (adminEmail && !isValidEmail(adminEmail)) {
    errors.push('ADMIN_EMAIL must be an email address');
  }
  if (
    adminPassword &&
    (adminPassword.length < MIN_ADMIN_PASSWORD_LENGTH || adminPassword.length > MAX_PASSWORD_LENGTH)
  ) {
    errors.push(
      `ADMIN_PASSWORD must have ${MIN_ADMIN_PASSWORD_LENGTH} to ${MAX_PASSWORD_LENGTH} characters`,
    );
  }

  const config: AppConfig = {
    nodeEnv: nodeEnv as AppConfig['nodeEnv'],
    port: integer('PORT', 3000),
    databaseUrl,
    jwtSecret,
    frontendUrl,
    appName: value('APP_NAME') ?? 'NexoApp',
    trustProxyHops: integer('TRUST_PROXY_HOPS', production ? 1 : 0),
    admin: adminEmail && adminPassword ? { email: adminEmail, password: adminPassword } : undefined,
    email,
  };
  if (errors.length) throw new Error(`Invalid configuration: ${errors.join('; ')}`);
  return config;
}
