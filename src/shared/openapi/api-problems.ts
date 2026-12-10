import { applyDecorators } from '@nestjs/common';
import { ApiResponse } from '@nestjs/swagger';
import { STATUS_CODES } from 'node:http';
import { problem } from '../errors/problem.js';
import { toProblem } from '../errors/problem-details.js';

/** One documented error: status, stable code and an example detail. */
export type ProblemExample = readonly [status: number, code: string, detail: string];

const schema = {
  type: 'object',
  required: ['type', 'title', 'status', 'code'],
  properties: {
    type: { type: 'string' },
    title: { type: 'string' },
    status: { type: 'integer' },
    code: { type: 'string' },
    detail: { type: 'string' },
    errors: { type: 'array', items: { type: 'string' } },
  },
};

// Built by the same function the filter uses, so an example cannot drift from a response.
const exampleOf = ([status, code, detail]: ProblemExample) => ({
  summary: code,
  value: toProblem(problem(status, code, detail)),
});

const responseFor = (status: number, group: ProblemExample[]) =>
  ApiResponse({
    status,
    description: `${STATUS_CODES[status]}: ${group.map(([, code]) => code).join(', ')}`,
    content: {
      'application/problem+json': {
        schema,
        examples: Object.fromEntries(group.map((item) => [exampleOf(item).summary, exampleOf(item)])),
      },
    },
  });

// A request without a token is refused with its own code, so it is listed wherever a bad token is.
const missingToken: ProblemExample = [401, 'MISSING_CREDENTIALS', 'Unauthorized'];

// Every route is rate limited.
const tooMany: ProblemExample = [429, 'TOO_MANY_REQUESTS', 'ThrottlerException: Too Many Requests'];

export const ApiProblems = (...listed: ProblemExample[]) => {
  const problems = [...listed, ...(listed.includes(unauthenticated) ? [missingToken] : []), tooMany];
  const statuses = [...new Set(problems.map(([status]) => status))];
  return applyDecorators(
    ...statuses.map((status) =>
      responseFor(
        status,
        problems.filter(([own]) => own === status),
      ),
    ),
  );
};

export const unauthenticated: ProblemExample = [401, 'UNAUTHORIZED', 'Unauthorized'];

export const invalidRequest: ProblemExample = [400, 'VALIDATION_FAILED', 'The request is not valid'];
