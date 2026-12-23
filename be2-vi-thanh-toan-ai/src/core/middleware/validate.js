import { AppError } from '../errors.js';

export function validate(schema, source = 'body') {
  return (req, _res, next) => {
    const result = schema.safeParse(req[source]);
    if (!result.success) {
      const details = result.error.issues.map((issue) => ({
        path: issue.path.join('.'),
        message: issue.message,
      }));
      return next(new AppError(400, 'BAD_REQUEST', 'Dữ liệu đầu vào không hợp lệ', { errors: details }));
    }
    req[source] = result.data;
    return next();
  };
}
