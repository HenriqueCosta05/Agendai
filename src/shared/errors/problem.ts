import { HttpException } from '@nestjs/common';

/** An error with a stable `code`. The body survives an idempotent replay, which rebuilds the exception from it. */
export const problem = (status: number, code: string, message: string) =>
  new HttpException({ statusCode: status, code, message }, status);
