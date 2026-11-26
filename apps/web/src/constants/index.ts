export const APP_NAME = 'CRM';

const runtimeApiUrl = typeof window !== 'undefined' ? window.__CRM_API_URL__ : '';
export const API_BASE_URL = runtimeApiUrl || import.meta.env.VITE_API_URL || 'http://localhost:5000/api';
export const THEME_STORAGE_KEY = 'crm.theme';
