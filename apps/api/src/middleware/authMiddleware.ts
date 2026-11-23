import { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import config from '../config/environment';
import { FORBIDDEN, UNAUTHORIZED } from '../constants/httpStatus';
import { PermissionScope } from '../constants/access';
import { bestScope, PermissionGrant } from '../modules/access/accessControl';
import { findById, findGrants } from '../modules/auth/auth.repository';

declare global {
  namespace Express {
    interface Request {
      user?: {
        id: string;
        email: string;
        roles: string[];
        teamId: string | null;
        tokenVersion: number;
        permissions: PermissionGrant[];
      };
      access?: {
        permission: string;
        scope: PermissionScope;
      };
    }
  }
}

type TokenPayload = {
  id?: string;
  email?: string;
  roles?: string[];
  tv?: number;
};

export function authenticate(req: Request, res: Response, next: NextFunction): void {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(UNAUTHORIZED).json({
      success: false,
      message: 'Authentication token required'
    });
    return;
  }

  const token = authHeader.split(' ')[1];
  let decoded: TokenPayload;
  try {
    decoded = jwt.verify(token, config.jwt.secret) as TokenPayload;
  } catch {
    res.status(UNAUTHORIZED).json({
      success: false,
      message: 'Invalid or expired authentication token'
    });
    return;
  }

  if (!decoded.id || typeof decoded.tv !== 'number') {
    res.status(UNAUTHORIZED).json({
      success: false,
      message: 'Invalid or expired authentication token'
    });
    return;
  }

  Promise.all([findById(decoded.id), findGrants(decoded.id)])
    .then(([user, permissions]) => {
      if (!user || user.token_version !== decoded.tv) {
        res.status(UNAUTHORIZED).json({
          success: false,
          message: 'Invalid or expired authentication token'
        });
        return;
      }
      if (!user.is_active) {
        res.status(FORBIDDEN).json({
          success: false,
          message: 'This account is disabled'
        });
        return;
      }
      req.user = {
        id: user.id,
        email: user.email,
        roles: user.roles ?? [],
        teamId: user.team_id,
        tokenVersion: user.token_version,
        permissions
      };
      next();
    })
    .catch(next);
}

export function authorize(permission: string) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const scope = bestScope(req.user?.permissions ?? [], permission);
    if (!scope || scope === 'NONE') {
      res.status(FORBIDDEN).json({
        success: false,
        message: 'Insufficient permissions for this resource'
      });
      return;
    }
    req.access = { permission, scope };
    next();
  };
}

export function authorizeAny(...permissions: string[]) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const match = permissions.find((permission) => {
      const scope = bestScope(req.user?.permissions ?? [], permission);
      return Boolean(scope && scope !== 'NONE');
    });
    if (!match) {
      res.status(FORBIDDEN).json({
        success: false,
        message: 'Insufficient permissions for this resource'
      });
      return;
    }
    const scope = bestScope(req.user?.permissions ?? [], match);
    if (scope) req.access = { permission: match, scope };
    next();
  };
}

export function authorizeRole(...allowedRoles: string[]) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const hasRole = req.user?.roles.some((role) => allowedRoles.includes(role)) ?? false;
    if (!hasRole) {
      res.status(FORBIDDEN).json({
        success: false,
        message: 'Insufficient permissions for this resource'
      });
      return;
    }
    next();
  };
}
