import { FormEvent, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Card } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { InputField } from '../../components/forms/InputField';
import { useAuth } from '../../hooks/useAuth';
import { APP_NAME } from '../../constants';

export function AuthCard() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const { login } = useAuth();
  const navigate = useNavigate();

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setError('');
    try {
      await login({ email, password });
      navigate('/dashboard');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Login failed');
    }
  };

  return (
    <Card title={`Sign in to ${APP_NAME}`} subtitle="Use your issued account">
      {error && <div role="alert" className="p-3 mb-4 rounded text-sm text-danger" style={{ background: 'var(--gray-light)' }}>{error}</div>}
      <form onSubmit={handleSubmit} className="space-y-4">
        <InputField label="Email address" type="email" value={email} onChange={(event) => setEmail(event.target.value)} required autoComplete="username" />
        <InputField label="Password" type="password" value={password} onChange={(event) => setPassword(event.target.value)} required autoComplete="current-password" />
        <Button type="submit" className="w-full">Sign In</Button>
      </form>
      <Link to="/reset-password" className="mt-4 inline-block text-sm link-brand">Reset password</Link>
    </Card>
  );
}
