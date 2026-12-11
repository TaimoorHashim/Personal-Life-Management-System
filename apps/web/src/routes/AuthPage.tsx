import { ArrowRight } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { api, errorMessage } from '../api';
import { Brand } from '../components/Brand';
import { useSession } from '../session';

export function AuthPage({ register }: { register: boolean }) {
  const { setUser } = useSession();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setError('');
    setBusy(true);
    try {
      setUser(await api.signIn({
        name: register ? String(form.get('name')) : undefined,
        email: String(form.get('email')), password: String(form.get('password')),
      }, register));
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  return <main className="auth">
    <div className="auth-brand"><Brand /></div>
    <div className="auth-content">
      <h1>{register ? 'Create your account' : 'Welcome back'}</h1>
      <p className="muted">{register ? 'Set up your personal LifeOS workspace.' : 'Sign in to your LifeOS workspace.'}</p>
      <form className="form" onSubmit={(event) => void submit(event)}>
        {register && <label>Name<input name="name" autoComplete="name" required maxLength={100} /></label>}
        <label>Email<input name="email" type="email" autoComplete="email" required maxLength={254} /></label>
        <label>Password<input name="password" type="password" required autoComplete={register ? 'new-password' : 'current-password'}
          minLength={register ? 12 : undefined} maxLength={128} aria-describedby={register ? 'password-hint' : undefined} /></label>
        {register && <small id="password-hint" className="muted">Use at least 12 characters.</small>}
        {error && <p role="alert" className="error">{error}</p>}
        <button className="primary" disabled={busy}>{busy ? 'Please wait…' : register ? 'Create account' : 'Sign in'}<ArrowRight size={17} /></button>
      </form>
      <p className="auth-link">{register ? 'Already have an account?' : 'New to LifeOS?'} <Link to={register ? '/login' : '/register'}>
        {register ? 'Sign in' : 'Create an account'}
      </Link></p>
    </div>
  </main>;
}
