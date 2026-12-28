import { loadConfig } from './env.js';

const base = {
  DATABASE_URL: 'postgresql://u:p@localhost:5432/db',
  JWT_SECRET: 'x'.repeat(32),
  FRONTEND_URL: 'http://localhost:5173/',
  EMAIL_PROVIDER: 'log',
};

describe('loadConfig', () => {
  it('applies defaults and strips the trailing slash of FRONTEND_URL', () => {
    const config = loadConfig(base);
    expect(config).toMatchObject({
      nodeEnv: 'development',
      port: 3000,
      appName: 'NexoApp',
      frontendUrl: 'http://localhost:5173',
      trustProxyHops: 0,
      admin: undefined,
    });
  });

  it.each(['DATABASE_URL', 'JWT_SECRET', 'FRONTEND_URL', 'EMAIL_PROVIDER'])(
    'fails without %s',
    (name) => {
      expect(() => loadConfig({ ...base, [name]: undefined })).toThrow(name);
    },
  );

  it('rejects a JWT secret shorter than 32 characters without echoing it', () => {
    const load = () => loadConfig({ ...base, JWT_SECRET: 'short-secret' });
    expect(load).toThrow('JWT_SECRET');
    expect(load).not.toThrow('short-secret');
  });

  it('refuses the log email provider in production', () => {
    expect(() => loadConfig({ ...base, NODE_ENV: 'production' })).toThrow('EMAIL_PROVIDER');
  });

  it('requires the Brevo key and sender for the brevo provider', () => {
    const load = () => loadConfig({ ...base, EMAIL_PROVIDER: 'brevo' });
    expect(load).toThrow('BREVO_API_KEY');
    expect(load).toThrow('EMAIL_FROM');
  });

  it('accepts a complete production configuration', () => {
    const config = loadConfig({
      ...base,
      NODE_ENV: 'production',
      EMAIL_PROVIDER: 'brevo',
      BREVO_API_KEY: 'key',
      EMAIL_FROM: 'no-reply@example.com',
      ADMIN_EMAIL: ' Admin@Example.com ',
      ADMIN_PASSWORD: 'a-long-password',
    });
    expect(config.trustProxyHops).toBe(1);
    expect(config.admin).toEqual({ email: 'admin@example.com', password: 'a-long-password' });
  });

  it.each([
    [{ ADMIN_EMAIL: 'admin@example.com' }, 'ADMIN_PASSWORD'],
    [{ ADMIN_PASSWORD: 'a-long-password' }, 'ADMIN_EMAIL'],
    [{ ADMIN_EMAIL: 'admin@example.com', ADMIN_PASSWORD: 'short' }, 'ADMIN_PASSWORD'],
    [{ ADMIN_EMAIL: 'admin@localhost', ADMIN_PASSWORD: 'a-long-password' }, 'ADMIN_EMAIL'],
    [{ ADMIN_EMAIL: 'admin@example.com', ADMIN_PASSWORD: 'x'.repeat(129) }, 'ADMIN_PASSWORD'],
    [{ PORT: 'abc' }, 'PORT'],
    [{ TRUST_PROXY_HOPS: '-1' }, 'TRUST_PROXY_HOPS'],
    [{ FRONTEND_URL: 'not-a-url' }, 'FRONTEND_URL'],
  ])('rejects %o', (extra, name) => {
    expect(() => loadConfig({ ...base, ...extra })).toThrow(name);
  });
});
