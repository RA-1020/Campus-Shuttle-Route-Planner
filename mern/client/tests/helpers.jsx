// Renders a screen with the app's providers and a pretend server.
import fs from 'node:fs';
import path from 'node:path';
import { render } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { vi } from 'vitest';
import { AuthProvider } from '../src/context/AuthContext.jsx';
import { NetworkProvider } from '../src/context/NetworkContext.jsx';
import { ToastProvider } from '../src/context/ToastContext.jsx';

// The same stops and routes the real server is seeded with.
export const network = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../../server/seed/network.json'), 'utf8'));

const reply = (status, data) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });

// `answers` maps "METHOD /path" (without the query) to [status, body].
export function fakeServer(answers = {}) {
  const all = {
    'GET /api/auth/me': [200, { user: null, csrfToken: 'token' }],
    'GET /api/network': [200, network],
    'GET /api/alerts': [200, { alerts: [] }],
    ...answers,
  };
  const fetch = vi.fn(async (url, options = {}) => {
    const key = `${options.method || 'GET'} ${String(url).split('?')[0]}`;
    const [status, body] = all[key] || [404, { error: `No answer for ${key}` }];
    return reply(status, body);
  });
  vi.stubGlobal('fetch', fetch);
  return fetch;
}

export function renderScreen(element, { at = '/' } = {}) {
  return render(
    <MemoryRouter initialEntries={[at]}>
      <ToastProvider>
        <AuthProvider>
          <NetworkProvider>{element}</NetworkProvider>
        </AuthProvider>
      </ToastProvider>
    </MemoryRouter>,
  );
}
