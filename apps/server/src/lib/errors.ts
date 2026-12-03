/** Application error with an HTTP status and a Serbian user-facing message. */
export class AppError extends Error {
  constructor(public status: number, public code: string, message: string, public details?: unknown) {
    super(message);
  }
}
export const notFound = (what = 'Resurs') => new AppError(404, 'not_found', `${what} nije pronađen.`);
export const badRequest = (msg: string, details?: unknown) => new AppError(400, 'bad_request', msg, details);
export const forbidden = (msg = 'Nemate dozvolu za ovu radnju.') => new AppError(403, 'forbidden', msg);
export const unauthorized = (msg = 'Potrebna je prijava.') => new AppError(401, 'unauthorized', msg);
export const conflict = (msg: string) => new AppError(409, 'conflict', msg);
