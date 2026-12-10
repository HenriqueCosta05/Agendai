import { Module } from '@nestjs/common';
import { IdempotencyModule } from '@nestjs/idempotency';
import { DrizzleIdempotencyStore } from './drizzle-idempotency.store.js';

@Module({
  imports: [IdempotencyModule.forRoot()],
  providers: [DrizzleIdempotencyStore],
})
export class IdempotencyStoreModule {}
