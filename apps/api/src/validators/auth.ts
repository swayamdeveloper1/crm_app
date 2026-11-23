import { ValidationResult } from '../middleware/validate';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function result(errors: Record<string, string>): ValidationResult {
  return { isValid: Object.keys(errors).length === 0, errors };
}

export function validateLoginPayload(body: unknown): ValidationResult {
  const payload = (body ?? {}) as { email?: unknown; password?: unknown };
  const errors: Record<string, string> = {};
  if (typeof payload.email !== 'string' || !EMAIL_RE.test(payload.email.trim())) {
    errors.email = 'A valid email is required';
  }
  if (typeof payload.password !== 'string' || payload.password.length < 6) {
    errors.password = 'Password is required';
  }
  return result(errors);
}

export function validatePasswordChange(body: unknown): ValidationResult {
  const payload = (body ?? {}) as { currentPassword?: unknown; newPassword?: unknown };
  const errors: Record<string, string> = {};
  if (typeof payload.currentPassword !== 'string' || payload.currentPassword.length < 6) {
    errors.currentPassword = 'Current password is required';
  }
  if (typeof payload.newPassword !== 'string' || payload.newPassword.length < 8) {
    errors.newPassword = 'New password must be at least 8 characters';
  }
  return result(errors);
}

export function validateProfile(body: unknown): ValidationResult {
  const payload = (body ?? {}) as { name?: unknown };
  const errors: Record<string, string> = {};
  if (typeof payload.name !== 'string' || payload.name.trim().length < 2) {
    errors.name = 'Name is required';
  }
  return result(errors);
}

export function validateForgotPassword(body: unknown): ValidationResult {
  const payload = (body ?? {}) as { email?: unknown };
  const errors: Record<string, string> = {};
  if (typeof payload.email !== 'string' || !EMAIL_RE.test(payload.email.trim())) {
    errors.email = 'A valid email is required';
  }
  return result(errors);
}

export function validateResetPassword(body: unknown): ValidationResult {
  const payload = (body ?? {}) as { token?: unknown; newPassword?: unknown };
  const errors: Record<string, string> = {};
  if (typeof payload.token !== 'string' || payload.token.trim().length < 20) {
    errors.token = 'Reset token is required';
  }
  if (typeof payload.newPassword !== 'string' || payload.newPassword.length < 8) {
    errors.newPassword = 'New password must be at least 8 characters';
  }
  return result(errors);
}
