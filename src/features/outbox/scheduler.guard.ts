import {
  Injectable,
  NotFoundException,
  UnauthorizedException,
  type CanActivate,
  type ExecutionContext,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwksClient, JwtError, JwtVerifier, type JwtClaims } from '@nestjs/authentication';
import type { Env } from '../../shared/config/env.schema.js';

const GOOGLE_CERTS = 'https://www.googleapis.com/oauth2/v3/certs';

/** Google's signing keys. A provider of its own so that tests serve their own key set. */
@Injectable()
export class GoogleKeys extends JwksClient {
  constructor() {
    super(GOOGLE_CERTS);
  }
}

/** Accepts only a Google-signed identity token for this route's URL, issued to the scheduler's account. */
@Injectable()
export class SchedulerGuard implements CanActivate {
  private verifier?: JwtVerifier;

  constructor(
    private readonly config: ConfigService<Env, true>,
    private readonly keys: GoogleKeys,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const audience = this.config.get('DRAIN_AUDIENCE', { infer: true });
    if (!audience) {
      throw new NotFoundException();
    }
    const { headers } = context.switchToHttp().getRequest<{ headers: { authorization?: string } }>();
    const claims = await this.verify(audience, headers.authorization);
    const account = this.config.get('DRAIN_SERVICE_ACCOUNT', { infer: true });
    if (claims.email !== account || claims.email_verified !== true || !claims.exp) {
      throw new UnauthorizedException();
    }
    return true;
  }

  private async verify(audience: string, authorization = ''): Promise<JwtClaims> {
    const [scheme, token] = authorization.split(' ');
    if (scheme !== 'Bearer' || !token) {
      throw new UnauthorizedException();
    }
    this.verifier ??= new JwtVerifier({
      jwks: this.keys,
      issuer: 'https://accounts.google.com',
      audience,
      algorithms: ['RS256'],
    });
    try {
      return await this.verifier.verify(token);
    } catch (error) {
      // Anything else, such as Google's keys being unreachable, is a server error the scheduler retries.
      if (error instanceof JwtError) {
        throw new UnauthorizedException();
      }
      throw error;
    }
  }
}
