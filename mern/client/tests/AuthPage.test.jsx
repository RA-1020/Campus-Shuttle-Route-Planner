import { describe, expect, it } from 'vitest';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import AuthPage from '../src/pages/AuthPage.jsx';
import { fakeServer, renderScreen } from './helpers.jsx';

const signInButton = () => screen.getByRole('button', { name: 'Sign in' });

describe('Sign in screen', () => {
  it('explains what is missing and sends nothing', async () => {
    const fetch = fakeServer();
    renderScreen(<AuthPage mode="signin" />);
    await userEvent.click(signInButton());

    expect(screen.getByText('Enter an email like you@example.com.')).toBeTruthy();
    expect(screen.getByText('Enter your password.')).toBeTruthy();
    expect(fetch.mock.calls.some(([url]) => url === '/api/auth/login')).toBe(false);
  });

  it('shows the message from the server when the password is wrong', async () => {
    fakeServer({ 'POST /api/auth/login': [401, { error: 'Wrong email or password.' }] });
    renderScreen(<AuthPage mode="signin" />);
    await userEvent.type(screen.getByLabelText('Email'), 'student@campus.test');
    await userEvent.type(screen.getByLabelText('Password'), 'not-the-password');
    await userEvent.click(signInButton());

    expect(await screen.findByText('Wrong email or password.')).toBeTruthy();
  });

  it('asks for a name and a longer password when registering', async () => {
    fakeServer();
    renderScreen(<AuthPage mode="register" />);
    await userEvent.type(screen.getByLabelText('Password'), 'short');
    await userEvent.click(screen.getByRole('button', { name: 'Create account' }));

    expect(screen.getByText('Tell us your name.')).toBeTruthy();
    expect(screen.getByText('Use at least 8 characters.')).toBeTruthy();
  });
});
