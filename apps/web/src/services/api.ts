import { API_BASE_URL } from '../constants';

type ApiOptions = RequestInit & { headers?: HeadersInit };

export async function apiRequest(endpoint: string, options: ApiOptions = {}) {
  const token = localStorage.getItem('crm_auth_token');
  const headers = new Headers(options.headers);
  headers.set('Content-Type', 'application/json');
  if (token) headers.set('Authorization', `Bearer ${token}`);

  const response = await fetch(`${API_BASE_URL}${endpoint}`, {
    ...options,
    headers
  });

  const data = await response.json();
  if (!response.ok) {
    const error = new Error(data.message || 'API request failed') as Error & { errors?: Record<string, string>; status?: number; data?: unknown };
    error.status = response.status;
    if (data.data !== undefined) error.data = data.data;
    if (data.errors && typeof data.errors === 'object') error.errors = data.errors as Record<string, string>;
    throw error;
  }
  return data as { success: boolean; message: string; data: unknown; pagination?: { page: number; pageSize: number; total: number; totalPages: number } };
}

export async function apiBinary(endpoint: string, body: ArrayBuffer, headers: Record<string, string>) {
  const token = localStorage.getItem('crm_auth_token');
  const requestHeaders = new Headers(headers);
  requestHeaders.set('Content-Type', 'application/octet-stream');
  if (token) requestHeaders.set('Authorization', `Bearer ${token}`);
  const response = await fetch(`${API_BASE_URL}${endpoint}`, { method: 'POST', headers: requestHeaders, body });
  const data = await response.json();
  if (!response.ok) {
    const error = new Error(data.message || 'API request failed');
    throw error;
  }
  return data as { success: boolean; message: string; data: unknown };
}

export async function apiMultipart(endpoint: string, formData: FormData) {
  const token = localStorage.getItem('crm_auth_token');
  const headers = new Headers();
  if (token) headers.set('Authorization', `Bearer ${token}`);
  const response = await fetch(`${API_BASE_URL}${endpoint}`, {
    method: 'POST',
    headers,
    body: formData
  });
  const data = await response.json();
  if (!response.ok) {
    const error = new Error(data.message || 'API request failed') as Error & { errors?: Record<string, string>; status?: number; data?: unknown };
    error.status = response.status;
    if (data.data !== undefined) error.data = data.data;
    if (data.errors && typeof data.errors === 'object') error.errors = data.errors as Record<string, string>;
    throw error;
  }
  return data as { success: boolean; message: string; data: unknown };
}

export async function apiFile(endpoint: string) {
  const token = localStorage.getItem('crm_auth_token');
  const headers = new Headers();
  if (token) headers.set('Authorization', `Bearer ${token}`);
  const response = await fetch(`${API_BASE_URL}${endpoint}`, { headers });
  if (!response.ok) {
    let message = 'The file could not be downloaded';
    try {
      const body = await response.json() as { message?: string };
      if (body?.message) message = body.message;
    } catch {
      // Ignore non-JSON error responses
    }
    throw new Error(message);
  }
  return response.blob();
}
