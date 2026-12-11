const ADDRESS = /[^\s<>"']+@[^\s<>"']+/g;

/** What is kept about a failed delivery. SMTP replies quote recipients, so addresses are removed. */
export const describeFailure = (error: unknown): string => {
  const text = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
  return text.replace(ADDRESS, '[address]').slice(0, 500);
};
