export {};

declare global {
  namespace Express {
    interface Request {
      user?: {
        id: string;
        email: string;
        roles: string[];
        teamId: string | null;
        tokenVersion: number;
        permissions: { code: string; scope: string }[];
      };
      access?: {
        permission: string;
        scope: 'ALL' | 'TEAM' | 'OWN' | 'ASSIGNED' | 'LINKED' | 'NONE';
      };
    }
  }
}
