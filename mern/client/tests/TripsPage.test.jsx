import { describe, expect, it } from 'vitest';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import TripsPage from '../src/pages/TripsPage.jsx';
import { fakeServer, renderScreen } from './helpers.jsx';

const trip = { from: 'adm', to: 'nbs', days: ['mon'], mode: 'arrive', early: 5, allowChanges: true };
const lab = { ...trip, id: 'a', label: 'Lab', time: '09:00' };
const gym = { ...trip, id: 'b', label: 'Gym', time: '15:00' };
const signedIn = { 'GET /api/auth/me': [200, { user: { id: 'u', name: 'Ayesha', role: 'student' }, csrfToken: 'token' }] };
const loaded = () => screen.findByText('Lab', {}, { timeout: 4000 });
const names = () => screen.queryAllByRole('heading', { level: 3 }).map((h) => h.textContent);

describe('My trips screen', () => {
  it('asks signed-out riders to sign in', async () => {
    fakeServer();
    renderScreen(<TripsPage />);
    expect(await screen.findByText('Sign in to save trips.')).toBeTruthy();
  });

  it('keeps trips in time order after an edit', async () => {
    fakeServer({ ...signedIn, 'GET /api/trips': [200, { trips: [lab, gym] }], 'PUT /api/trips/a': [200, { trip: { ...lab, time: '16:00' } }] });
    renderScreen(<TripsPage />);
    await loaded();
    await userEvent.click(screen.getByLabelText('Edit Lab'));
    fireEvent.change(screen.getByLabelText('Time'), { target: { value: '16:00' } });
    await userEvent.click(screen.getByText('Save changes'));

    await waitFor(() => expect(names()).toEqual(['Gym', 'Lab']));
  });

  it('removes a trip only after a second click', async () => {
    const fetch = fakeServer({ ...signedIn, 'GET /api/trips': [200, { trips: [lab, gym] }], 'DELETE /api/trips/a': [200, {}] });
    renderScreen(<TripsPage />);
    await loaded();
    await userEvent.click(screen.getByLabelText('Delete Lab'));
    expect(fetch.mock.calls.some(([, o]) => o?.method === 'DELETE')).toBe(false);
    await userEvent.click(screen.getByText('Delete', { selector: '.is-strong' }));

    await waitFor(() => expect(names()).toEqual(['Gym']));
  });
});
