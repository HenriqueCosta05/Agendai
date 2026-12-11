import { AsyncLocalStorage } from 'node:async_hooks';

/** What row level security lets the current work see. Each value is set per transaction, never per connection. */
export interface DbScope {
  tenantId?: string;
  /** One user's own row, read before the tenant is known. */
  userId?: string;
  /** One user's row by e-mail, for sign-in and sign-up. */
  loginEmail?: string;
}

const storage = new AsyncLocalStorage<DbScope>();

export const currentScope = () => storage.getStore();

// Awaited inside the context: a query builder only runs when it is awaited.
export const runInScope = <T>(scope: DbScope, work: () => PromiseLike<T>): Promise<T> =>
  storage.run(scope, async () => await work());

/** An empty scope for one request, which authentication fills with the caller's tenant. */
export const openScope = (next: () => void) => storage.run({}, next);

export const enterTenant = (tenantId: string) => {
  const scope = storage.getStore();
  if (scope) {
    scope.tenantId = tenantId;
  }
};
