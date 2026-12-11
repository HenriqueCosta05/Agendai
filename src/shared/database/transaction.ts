import type { NodePgDatabase } from 'drizzle-orm/node-postgres';

export type Transaction = Parameters<Parameters<NodePgDatabase['transaction']>[0]>[0];

/** The database or a transaction. A caller inside a transaction must pass it, or the pool can deadlock. */
export type Executor = Pick<NodePgDatabase, 'select'>;
