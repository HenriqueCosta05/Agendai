const ADDRESS = /[^\s<>"'(),]+@[^\s<>"'(),]+/g;
const FRAME = /^\s+at /;

export interface SafeError {
  name: string;
  message: string;
  /** Call frames only: the head of a stack repeats the message. */
  frames: string[];
}

// A query error's message lists the parameters, so for one only the database's own message is kept.
const speaker = (error: Error) => ('params' in error && error.cause instanceof Error ? error.cause : error);

/** What may leave the process about a failure: no query parameter, no e-mail address. */
export const safeError = (error: unknown): SafeError => {
  const found = error instanceof Error ? error : new Error(String(error));
  const { name, message } = speaker(found);
  return {
    name,
    message: message.split('\nparams:')[0].replace(ADDRESS, '[address]').slice(0, 500),
    frames: (found.stack ?? '').split('\n').filter((line) => FRAME.test(line)),
  };
};

export const safeStack = (error: unknown) => {
  const { name, message, frames } = safeError(error);
  return [`${name}: ${message}`, ...frames].join('\n');
};
