import { NextFunction, Request, Response } from 'express';
import { BAD_REQUEST } from '../constants/httpStatus';

export type ValidationResult = {
  isValid: boolean;
  errors: Record<string, string>;
};

export default function validateBody(validateFn: (body: unknown) => ValidationResult) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const { isValid, errors } = validateFn(req.body);
    if (!isValid) {
      res.status(BAD_REQUEST).json({
        success: false,
        message: 'Validation failed',
        errors
      });
      return;
    }
    next();
  };
}
