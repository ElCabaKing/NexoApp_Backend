import { ValidationPipe } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import type { AppConfig } from './config/env.js';

/** HTTP behaviour shared by the server and the e2e tests. */
export function configureApp(app: NestExpressApplication, config: AppConfig): void {
  // Rate limits key on request.ip. Behind Render's proxy that is only the real
  // client if exactly the proxies in front of us are trusted: trusting more
  // lets a client forge X-Forwarded-For. See README, "Proxies and rate limits".
  app.set('trust proxy', config.trustProxyHops);
  app.setGlobalPrefix('api');
  app.use(helmet());
  app.use(cookieParser());
  app.useGlobalPipes(
    new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }),
  );
  // No CORS: the web app reaches the API on its own origin through a rewrite.
}
