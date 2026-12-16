import { safeError } from '../../shared/errors/safe-error.js';

/** What is kept about a failed delivery. SMTP replies quote recipients, so addresses are removed. */
export const describeFailure = (error: unknown): string => {
  const { name, message } = safeError(error);
  return `${name}: ${message}`.slice(0, 500);
};
