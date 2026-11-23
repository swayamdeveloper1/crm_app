import { useFetch } from '../../hooks/useFetch';
import { Card } from '../../components/ui/Card';

type UserRow = {
  id: number;
  name: string;
  email: string;
  roles: string[] | string;
  is_active: boolean;
};

export function UserList() {
  const { data: users, loading, error } = useFetch<UserRow[]>('/users');

  if (loading) return <div className="text-muted text-sm">Loading users...</div>;
  if (error) return <div role="alert" className="text-danger text-sm">Failed to load users: {error}</div>;

  return (
    <Card title="System Users" subtitle="Accounts stored in PostgreSQL">
      <div className="overflow-x-auto">
        <table className="w-full text-left text-sm min-w-[640px]">
          <thead>
            <tr className="border-b border-line text-muted">
              <th className="py-2">ID</th>
              <th className="py-2">Name</th>
              <th className="py-2">Email</th>
              <th className="py-2">Roles</th>
              <th className="py-2">Status</th>
            </tr>
          </thead>
          <tbody>
            {(users || []).map((user) => (
              <tr key={user.id} className="border-b border-line">
                <td className="py-2 font-mono text-xs">{user.id}</td>
                <td className="py-2 font-medium text-ink">{user.name}</td>
                <td className="py-2 text-muted">{user.email}</td>
                <td className="py-2">{Array.isArray(user.roles) ? user.roles.join(', ') : 'user'}</td>
                <td className="py-2">{user.is_active ? 'Active' : 'Inactive'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}
