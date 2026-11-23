import { ReactNode } from 'react';
import { Navigate } from 'react-router-dom';
import { useAuth } from '../hooks/useAuth';
import { can } from '../utils/permissions';

export function ProtectedRoute({ children, permission }: { children: ReactNode; permission?: string }) {
  const { user, loading } = useAuth();

  if (loading) {
    return <div className="p-8 text-center text-muted">Checking authentication...</div>;
  }

  if (!user) {
    return <Navigate to="/login" replace />;
  }

  if (permission && !can(user, permission)) {
    return <Navigate to="/dashboard" replace />;
  }

  return children;
}
