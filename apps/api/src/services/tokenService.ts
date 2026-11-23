import jwt, { SignOptions } from 'jsonwebtoken';
import config from '../config/environment';

export type AccessTokenPayload = {
  id: string;
  email: string;
  roles: string[];
  tv: number;
};

export function generateToken(payload: AccessTokenPayload): string {
  const options: SignOptions = { expiresIn: config.jwt.expiresIn as SignOptions['expiresIn'] };
  return jwt.sign(payload, config.jwt.secret, options);
}
