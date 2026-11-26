import { RequestHandler } from 'express';
import morgan from 'morgan';

const workerRequestLogger: RequestHandler = (req, res, next) => {
  const started = Date.now();
  res.on('finish', () => {
    const length = res.getHeader('content-length') ?? '-';
    console.log(`${req.method} ${req.originalUrl} ${res.statusCode} ${length} - ${Date.now() - started} ms`);
  });
  next();
};

const requestLogger: RequestHandler = process.env.RUNTIME === 'worker'
  ? workerRequestLogger
  : morgan(':method :url :status :res[content-length] - :response-time ms');

export default requestLogger;
