import { describe, expect, it } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import PlanPage from '../src/pages/PlanPage.jsx';
import { fakeServer, renderScreen } from './helpers.jsx';

const find = () => screen.getByRole('button', { name: 'Find shuttles' });
const ready = () => waitFor(() => expect(find().disabled).toBe(false));
const noLive = { 'GET /api/live/stops/adm': [200, { arrivals: [] }] };

describe('Plan screen', () => {
  it('asks for both stops before searching', async () => {
    fakeServer();
    renderScreen(<PlanPage />);
    await ready();
    await userEvent.click(find());

    expect(screen.getByText('Choose where you start.')).toBeTruthy();
    expect(screen.getByText('Choose where you are going.')).toBeTruthy();
  });

  it('refuses the same start and destination', async () => {
    fakeServer();
    renderScreen(<PlanPage />);
    await ready();
    await userEvent.selectOptions(screen.getByLabelText('From'), 'adm');
    await userEvent.selectOptions(screen.getByLabelText('To'), 'adm');
    await userEvent.click(find());

    expect(screen.getByText('Start and destination are the same stop.')).toBeTruthy();
  });

  it('shows journeys for a shared link', async () => {
    fakeServer(noLive);
    const { container } = renderScreen(<PlanPage />, { at: '/?from=adm&to=nbs&day=mon&mode=depart&time=10:00' });

    await waitFor(() => expect(container.querySelector('.journey-list')).toBeTruthy());
    expect(container.querySelector('.journey-list').textContent).toContain('Gate 2 Link');
  });
});
