export function validateLoginPayload(payload: unknown): { isValid: boolean; errors: Record<string, string> } {
  const body = (payload ?? {}) as { email?: string; password?: string };
  const errors: Record<string, string> = {};
  if (!body.email || !/\S+@\S+\.\S+/.test(body.email)) {
    errors.email = 'Valid email is required';
  }
  if (!body.password || body.password.length < 6) {
    errors.password = 'Password must be at least 6 characters';
  }
  return { isValid: Object.keys(errors).length === 0, errors };
}
