import { useState } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { Field, FormError } from '../components/ui.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import { useToast } from '../context/ToastContext.jsx';
import { useDocumentTitle } from '../hooks.js';

export default function AuthPage({ mode }) {
  const registering = mode === 'register';
  useDocumentTitle(registering ? 'Create an account' : 'Sign in');
  const auth = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const location = useLocation();
  const [values, setValues] = useState({ name: '', email: '', password: '' });
  const [errors, setErrors] = useState({});
  const [formError, setFormError] = useState('');
  const [busy, setBusy] = useState(false);
  const [show, setShow] = useState(false);
  const back = location.state?.from || '/';

  if (auth.user) return <Navigate to={back} replace />;

  const set = (k, v) => setValues((s) => ({ ...s, [k]: v }));

  async function submit(e) {
    e.preventDefault();
    const errs = {};
    if (registering && !values.name.trim()) errs.name = 'Tell us your name.';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(values.email.trim())) errs.email = 'Enter an email like you@example.com.';
    if (registering && values.password.length < 8) errs.password = 'Use at least 8 characters.';
    if (!registering && !values.password) errs.password = 'Enter your password.';
    setErrors(errs);
    setFormError('');
    if (Object.keys(errs).length) return;
    setBusy(true);
    try {
      const user = registering
        ? await auth.register(values.name.trim(), values.email.trim(), values.password)
        : await auth.signIn(values.email.trim(), values.password);
      auth.setUser(user);
      toast(registering ? `Welcome, ${user.name}.` : `Signed in as ${user.name}.`);
      navigate(back, { replace: true, state: location.state?.prefill ? { prefill: location.state.prefill } : null });
    } catch (err) {
      setErrors(err.fields || {});
      setFormError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="section auth page">
      <div className="container auth-wrap">
        <form className="panel auth-card" noValidate onSubmit={submit} aria-labelledby="auth-title">
          <h1 id="auth-title">{registering ? 'Create an account' : 'Sign in'}</h1>
          <p className="lede">{registering ? 'Save your regular trips and see them on any device.' : 'Welcome back.'}</p>
          <FormError message={formError} />
          {registering && (
            <Field label="Name" error={errors.name}>
              {(p) => <input {...p} type="text" autoComplete="name" maxLength={40} value={values.name} onChange={(e) => set('name', e.target.value)} />}
            </Field>
          )}
          <Field label="Email" error={errors.email}>
            {(p) => <input {...p} type="email" autoComplete="email" maxLength={120} value={values.email} onChange={(e) => set('email', e.target.value)} />}
          </Field>
          <Field label="Password" error={errors.password} hint={registering ? 'At least 8 characters.' : undefined}>
            {(p) => (
              <div className="password-field">
                <input {...p} type={show ? 'text' : 'password'} autoComplete={registering ? 'new-password' : 'current-password'} maxLength={72} value={values.password} onChange={(e) => set('password', e.target.value)} />
                <button type="button" className="link-button" aria-pressed={show} onClick={() => setShow(!show)}>{show ? 'Hide' : 'Show'}</button>
              </div>
            )}
          </Field>
          <button className="button button-primary" type="submit" disabled={busy}>{busy ? 'One moment…' : registering ? 'Create account' : 'Sign in'}</button>
          <p className="auth-switch">
            {registering ? 'Already have an account? ' : 'New here? '}
            <Link to={registering ? '/signin' : '/register'} state={location.state} replace>{registering ? 'Sign in' : 'Create an account'}</Link>
          </p>
          {!registering && (
            <p className="demo-note">
              Demo accounts: student <code>student@campus.test</code> / <code>student-demo-2026</code>,
              driver <code>driver@campus.test</code> / <code>driver-demo-2026</code>.
            </p>
          )}
        </form>
      </div>
    </section>
  );
}
