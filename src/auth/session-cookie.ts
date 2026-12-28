import { Injectable } from '@nestjs/common';
import type { CookieOptions, Request, Response } from 'express';
import { AppConfig } from '../config/env.js';
import { REFRESH_TTL_MS, type Session } from './sessions.service.js';

const COOKIE_NAME = 'refresh_token';

/** Keeps the refresh token in a cookie that scripts cannot read. */
@Injectable()
export class SessionCookie {
  private readonly options: CookieOptions;

  constructor(config: AppConfig) {
    this.options = {
      httpOnly: true,
      secure: config.nodeEnv === 'production',
      sameSite: 'strict',
      path: '/api/auth',
    };
  }

  read(req: Request): string | undefined {
    const value: unknown = req.cookies?.[COOKIE_NAME];
    return typeof value === 'string' ? value : undefined;
  }

  /** Sets the cookie and returns the response body shared by every sign-in. */
  send(res: Response, { refreshToken, accessToken, user }: Session) {
    res.cookie(COOKIE_NAME, refreshToken, { ...this.options, maxAge: REFRESH_TTL_MS });
    return { accessToken, user };
  }

  clear(res: Response): void {
    res.clearCookie(COOKIE_NAME, this.options);
  }
}
