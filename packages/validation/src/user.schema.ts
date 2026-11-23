export function validateUserUpdatePayload(payload: unknown): { isValid: boolean; errors: Record<string, string> } {
  const body = (payload ?? {}) as { email?: string; name?: string };
  const errors: Record<string, string> = {};
  if (body.email && !/\S+@\S+\.\S+/.test(body.email)) {
    errors.email = 'Valid email format is required';
  }
  if (body.name && body.name.trim().length < 2) {
    errors.name = 'Name must be at least 2 characters';
  }
  return { isValid: Object.keys(errors).length === 0, errors };
}
