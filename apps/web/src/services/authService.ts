import { apiRequest } from './api';
import type { AuthUser } from '../app/providers';

export const authService = {
  login: async (credentials: { email: string; password: string }) => {
    const res = await apiRequest('/auth/login', {
      method: 'POST',
      body: JSON.stringify(credentials)
    });
    const data = res.data as { user: AuthUser; token: string };
    if (data?.token) {
      localStorage.setItem('crm_auth_token', data.token);
    }
    return data;
  },
  getCurrentUser: async () => {
    return apiRequest('/auth/me');
  },
  logout: async () => {
    try {
      await apiRequest('/auth/logout', { method: 'POST' });
    } catch {
      // The local session is cleared even when the token is already expired.
    }
    localStorage.removeItem('crm_auth_token');
  }
};
