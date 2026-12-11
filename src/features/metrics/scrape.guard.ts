import {
  Injectable,
  NotFoundException,
  UnauthorizedException,
  type CanActivate,
  type ExecutionContext,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHash, timingSafeEqual } from 'node:crypto';
import type { Env } from '../../shared/config/env.schema.js';

const digest = (value: string) => createHash('sha256').update(value).digest();

/** The scrape counts rows in the database, so on a public host it needs the scraper's token. */
@Injectable()
export class ScrapeGuard implements CanActivate {
  constructor(private readonly config: ConfigService<Env, true>) {}

  canActivate(context: ExecutionContext): boolean {
    const token = this.config.get('METRICS_TOKEN', { infer: true });
    if (!token) {
      if (this.config.get('NODE_ENV', { infer: true }) === 'production') {
        throw new NotFoundException();
      }
      return true;
    }
    const { headers } = context.switchToHttp().getRequest<{ headers: { authorization?: string } }>();
    if (!timingSafeEqual(digest(headers.authorization ?? ''), digest(`Bearer ${token}`))) {
      throw new UnauthorizedException();
    }
    return true;
  }
}
