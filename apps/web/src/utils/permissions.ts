import { AuthUser } from '../app/providers';

export function can(user: AuthUser | null, code: string): boolean {
  return user?.permissions?.some((permission) => permission.code === code && permission.scope !== 'NONE') ?? false;
}
