import { FormEvent, useState } from 'react';
import { apiRequest } from '../../services/api';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { InputField } from '../../components/forms/InputField';

export function PasswordForm() {
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError('');
    setMessage('');
    try {
      await apiRequest('/auth/password', {
        method: 'POST',
        body: JSON.stringify({ currentPassword, newPassword })
      });
      setCurrentPassword('');
      setNewPassword('');
      setMessage('Password changed. Sign in again with the new password.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Password was not changed');
    }
  };

  return (
    <Card title="Change password" subtitle="Your current sessions will end">
      {error && <div role="alert" className="mb-4 text-sm text-danger">{error}</div>}
      {message && <div role="status" className="mb-4 text-sm text-ok">{message}</div>}
      <form onSubmit={submit} className="space-y-4 max-w-md">
        <InputField label="Current password" type="password" value={currentPassword} onChange={(event) => setCurrentPassword(event.target.value)} required autoComplete="current-password" />
        <InputField label="New password" type="password" value={newPassword} onChange={(event) => setNewPassword(event.target.value)} required autoComplete="new-password" />
        <Button type="submit">Update password</Button>
      </form>
    </Card>
  );
}
