import { CorsOptions } from 'cors';

export const allowedMethods = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'];
export const allowedHeaders = [
  'Content-Type',
  'Authorization',
  'X-Parent-Type',
  'X-Parent-Id',
  'X-Document-Filename',
  'X-Document-Mime'
];

function configuredOrigins(): Set<string> {
  return new Set(
    (process.env.CLIENT_URL || '')
      .split(',')
      .map((origin) => origin.trim())
      .filter((origin) => origin.length > 0 && origin !== '*')
  );
}

export function isOriginAllowed(origin: string | undefined): boolean {
  if (!origin) return true;
  const production = (process.env.NODE_ENV || 'development') === 'production';
  const localDevOrigin = !production && /^http:\/\/localhost:\d+$/.test(origin);
  return localDevOrigin || configuredOrigins().has(origin);
}

const corsOptions: CorsOptions = {
  origin: (origin, callback) => {
    callback(null, isOriginAllowed(origin));
  },
  credentials: true,
  methods: allowedMethods,
  allowedHeaders
};

export default corsOptions;
