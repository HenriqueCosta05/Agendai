import type pg from 'pg';

export type DatabaseRole = 'agendai_api' | 'agendai_worker';

const INSPECT = `
  SELECT r.rolsuper AS superuser, r.rolbypassrls AS bypasses,
    EXISTS (
      SELECT 1 FROM pg_class c
      WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r' AND pg_has_role(c.relowner, 'MEMBER')
    ) AS owns,
    pg_has_role('agendai_api', 'MEMBER') AS agendai_api,
    pg_has_role('agendai_worker', 'MEMBER') AS agendai_worker
  FROM pg_roles r WHERE r.rolname = current_user`;

type Inspection = Record<'superuser' | 'bypasses' | 'owns' | DatabaseRole, boolean>;

const problemsOf = (found: Inspection, expected: DatabaseRole) => {
  const other = expected === 'agendai_api' ? 'agendai_worker' : 'agendai_api';
  return [
    found.superuser && 'is a superuser',
    found.bypasses && 'has BYPASSRLS',
    found.owns && 'owns tables',
    !found[expected] && `is not a member of ${expected}`,
    found[other] && `is also a member of ${other}`,
  ].filter(Boolean);
};

/** Row level security does nothing for the wrong role, so a process with one must not serve. */
export const assertRestrictedRole = async (pool: pg.Pool, expected: DatabaseRole) => {
  const { rows } = await pool.query<Inspection>(INSPECT);
  const problems = problemsOf(rows[0], expected);
  if (problems.length > 0) {
    throw new Error(`The database login for ${expected} ${problems.join(' and ')}`);
  }
};
