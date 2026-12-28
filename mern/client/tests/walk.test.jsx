import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import geo from '../../server/seed/geo.json';
import PlanPage from '../src/pages/PlanPage.jsx';
import { OfflineNote } from '../src/components/AppStatus.jsx';
import { fakeServer, network, renderScreen } from './helpers.jsx';

const placed = { ...network, stops: network.stops.map((s) => ({ ...s, lng: geo.stops[s.id][0], lat: geo.stops[s.id][1] })) };

describe('Walking tip', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('offers a short walk that saves time, and plans it when asked', async () => {
    fakeServer({ 'GET /api/network': [200, placed] });
    renderScreen(<PlanPage />, { at: '/?from=gate2&to=nstp&day=mon&mode=depart&time=09:00' });
    const tip = await screen.findByLabelText('Walking tip');
    expect(tip.textContent).toMatch(/A short walk helps you arrive \d+ min sooner/);

    await userEvent.click(screen.getByRole('button', { name: 'Plan it this way' }));
    await waitFor(() => expect(screen.getByLabelText('To').value).toBe('nbs'));
  });

  it('says so when walking the whole way is faster', async () => {
    fakeServer({ 'GET /api/network': [200, placed] });
    renderScreen(<PlanPage />, { at: '/?from=hajveri&to=seecs&day=mon&mode=depart&time=10:00' });
    expect((await screen.findByLabelText('Walking tip')).textContent).toContain('Walking is faster.');
  });
});

describe('Offline note', () => {
  afterEach(() => vi.restoreAllMocks());

  it('appears when the connection drops and goes when it returns', () => {
    const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
    render(<OfflineNote />);
    expect(screen.queryByRole('status')).toBeNull();
    online.mockReturnValue(false);
    act(() => { window.dispatchEvent(new Event('offline')); });
    expect(screen.getByRole('status').textContent).toContain("You're offline");
    online.mockReturnValue(true);
    act(() => { window.dispatchEvent(new Event('online')); });
    expect(screen.queryByRole('status')).toBeNull();
  });
});
