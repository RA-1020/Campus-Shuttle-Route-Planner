import { describe, expect, it } from 'vitest';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import RoutesPage from '../src/pages/RoutesPage.jsx';
import { fakeServer, network, renderScreen } from './helpers.jsx';

const routeNames = () => screen.queryAllByRole('heading', { level: 3 }).map((h) => h.textContent);

describe('Routes screen', () => {
  it('lists every route', async () => {
    fakeServer();
    renderScreen(<RoutesPage />);
    await screen.findByRole('heading', { name: 'Routes' });

    expect(routeNames()).toEqual(network.routes.map((r) => r.name));
  });

  it('narrows the list to routes serving a searched stop', async () => {
    fakeServer();
    renderScreen(<RoutesPage />);
    await userEvent.type(await screen.findByLabelText('Find a stop'), 'NBS');

    expect(routeNames()).toEqual(['Gate 2 Link']);
  });

  it('says when no stop matches', async () => {
    fakeServer();
    renderScreen(<RoutesPage />);
    await userEvent.type(await screen.findByLabelText('Find a stop'), 'zzz');

    expect(screen.getByText(/No stop called/)).toBeTruthy();
    expect(routeNames()).toEqual([]);
  });
});
