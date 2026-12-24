import { describe, expect, it } from 'vitest';
import { screen } from '@testing-library/react';
import DeparturesPage from '../src/pages/DeparturesPage.jsx';
import { fakeServer, renderScreen } from './helpers.jsx';

const arrival = {
  vehicle: 'SA-1', route: 'scholars', short: 'To Sports Complex', scheduled: 600, eta: 4, delay: 0,
  live: false, stale: false, cancelled: false, chance: 0.9, expectedFree: 6, seats: 10, status: { state: 'ok' },
};

describe('Departures screen', () => {
  it('lists the next shuttle at the stop', async () => {
    fakeServer({ 'GET /api/live/stops/adm': [200, { arrivals: [arrival] }] });
    renderScreen(<DeparturesPage />, { at: '/departures?stop=adm' });

    expect(await screen.findByText('To Sports Complex')).toBeTruthy();
    expect(screen.getByText('SA-1')).toBeTruthy();
  });

  it('offers to try again when the server fails', async () => {
    fakeServer({ 'GET /api/live/stops/adm': [500, { error: 'Something went wrong on the server.' }] });
    renderScreen(<DeparturesPage />, { at: '/departures?stop=adm' });

    expect(await screen.findByRole('button', { name: 'Try again' })).toBeTruthy();
  });
});
