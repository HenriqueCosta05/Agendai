import { Injectable } from '@nestjs/common';
import { AuthenticationRegistry, JwtBearerProvider, type JwtClaims } from '@nestjs/authentication';
import { enterTenant } from '../../shared/database/db-scope.js';
import type { User } from '../users/user.js';
import { UsersRepository } from '../users/users.repository.js';

@Injectable()
export class JwtAuth extends JwtBearerProvider<User> {
  constructor(
    private readonly usersRepository: UsersRepository,
    registry: AuthenticationRegistry,
  ) {
    super({ realm: 'agendai' });
    registry.registerProvider(this);
  }

  // The one place a request gets its tenant: every query after it is limited to that tenant.
  async validate({ sub }: JwtClaims) {
    const user = sub ? await this.usersRepository.findById(sub) : null;
    if (user) {
      enterTenant(user.tenantId);
    }
    return user;
  }
}
