import { CorsOptions } from 'cors';
import config from './environment';

const corsOptions: CorsOptions = {
  origin: (origin, callback) => {
    const localDevOrigin = !config.isProduction && typeof origin === 'string' && /^http:\/\/localhost:\d+$/.test(origin);
    if (!origin || config.clientUrl === '*' || origin === config.clientUrl || localDevOrigin) {
      callback(null, true);
      return;
    }
    callback(new Error('Blocked by CORS policy'));
  },
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization']
};

export default corsOptions;
