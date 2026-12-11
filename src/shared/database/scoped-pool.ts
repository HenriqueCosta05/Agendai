import pg from 'pg';
import { currentScope, type DbScope } from './db-scope.js';

// The third argument makes each setting local to the transaction, so a pooled connection keeps nothing.
const SET_SCOPE = `SELECT set_config('app.tenant_id', $1, true), set_config('app.user_id', $2, true),
  set_config('app.login_email', $3, true)`;

type Send = (...args: unknown[]) => Promise<pg.QueryResult>;

const values = ({ tenantId = '', userId = '', loginEmail = '' }: DbScope) => [tenantId, userId, loginEmail];

const isScoped = (scope: DbScope | undefined): scope is DbScope =>
  Boolean(scope && (scope.tenantId || scope.userId || scope.loginEmail));

const textOf = (query: unknown) => (typeof query === 'string' ? query : (query as { text?: string }).text);

// Drizzle opens a transaction with a plain `begin` on the client it holds, so that is where the scope goes in.
const scopeTransactions = (client: pg.PoolClient) => {
  const send = client.query.bind(client) as unknown as Send;
  const scoped: Send = (...args) => {
    const scope = currentScope();
    const sent = send(...args);
    if (!isScoped(scope) || !/^\s*begin\b/i.test(textOf(args[0]) ?? '')) {
      return sent;
    }
    return sent.then(async (result) => {
      await send(SET_SCOPE, values(scope));
      return result;
    });
  };
  client.query = scoped as unknown as pg.PoolClient['query'];
};

// A pool that carries the scope into every transaction and gives a lone statement a transaction of its own.
// Without a scope nothing is set, and row level security then returns no rows.
export class ScopedPool extends pg.Pool {
  constructor(config: pg.PoolConfig) {
    super(config);
    this.on('connect', scopeTransactions);
    const direct = this.query.bind(this) as unknown as Send;
    const query: Send = (...args) => {
      const usesCallback = typeof args.at(-1) === 'function';
      return usesCallback || !isScoped(currentScope()) ? direct(...args) : this.inTransaction(args);
    };
    this.query = query as unknown as pg.Pool['query'];
  }

  private async inTransaction(args: unknown[]) {
    const client = await this.connect();
    const send = client.query.bind(client) as unknown as Send;
    let broken: Error | undefined;
    try {
      await send('begin');
      const result = await send(...args);
      await send('commit');
      return result;
    } catch (error) {
      // A connection that cannot even roll back is discarded instead of going back to the pool.
      await send('rollback').catch((failure: Error) => (broken = failure));
      throw error;
    } finally {
      client.release(broken);
    }
  }
}
