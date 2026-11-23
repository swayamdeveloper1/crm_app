import { FormEvent, useState } from 'react';
import { Link } from 'react-router-dom';
import { apiRequest } from '../services/api';
import { AuthLayout } from '../layouts/AuthLayout';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { InputField } from '../components/forms/InputField';

export function ResetPasswordPage() {
  const [token, setToken] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError('');
    setMessage('');
    try {
      await apiRequest('/auth/reset-password', { method: 'POST', body: JSON.stringify({ token, newPassword }) });
      setMessage('Password reset. You can sign in.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Reset failed');
    }
  };

  return (
    <AuthLayout>
      <Card title="Reset password" subtitle="Use the one-time token from your administrator">
        {error && <div role="alert" className="mb-4 text-sm text-danger">{error}</div>}
        {message && <div role="status" className="mb-4 text-sm text-ok">{message}</div>}
        <form onSubmit={submit} className="space-y-4">
          <InputField label="Reset token" value={token} onChange={(event) => setToken(event.target.value)} required autoComplete="off" />
          <InputField label="New password" type="password" value={newPassword} onChange={(event) => setNewPassword(event.target.value)} required autoComplete="new-password" />
          <Button type="submit" className="w-full">Reset password</Button>
        </form>
        <Link to="/login" className="mt-4 inline-block text-sm link-brand">Return to sign in</Link>
      </Card>
    </AuthLayout>
  );
}
