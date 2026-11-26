import fs from 'fs';
import path from 'path';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import corsOptions from './config/cors';
import requestLogger from './middleware/requestLogger';
import errorHandler from './middleware/errorHandler';
import { globalApiLimiter } from './middleware/rateLimit';
import routes from './routes';

const app = express();
const webRoot = process.env.WEB_ROOT ? path.resolve(process.env.WEB_ROOT) : '';
const serveWeb = Boolean(webRoot && fs.existsSync(webRoot));

app.set('trust proxy', 1);
app.use(helmet({
  contentSecurityPolicy: serveWeb ? false : undefined,
  crossOriginResourcePolicy: { policy: 'cross-origin' }
}));
app.use(cors(corsOptions));
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(requestLogger);
app.use('/api', globalApiLimiter, routes);
app.use('/api/v1', globalApiLimiter, routes);

if (serveWeb) {
  app.get('/config.js', (_req, res) => {
    const apiUrl = process.env.PUBLIC_API_URL || '';
    res.type('application/javascript');
    res.set('Cache-Control', 'no-store');
    res.send(`window.__CRM_API_URL__=${JSON.stringify(apiUrl)};`);
  });
  app.use(express.static(webRoot));
  app.use((req, res, next) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      next();
      return;
    }
    if (req.path.startsWith('/api')) {
      next();
      return;
    }
    res.sendFile(path.join(webRoot, 'index.html'), (err) => {
      if (err) next();
    });
  });
}

app.use((req, res) => {
  res.status(404).json({ success: false, message: `Route not found: ${req.originalUrl}` });
});

app.use(errorHandler);

export default app;
