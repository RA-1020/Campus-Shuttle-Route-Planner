// The words riders read about a planned trip.
import { beforeEach, describe, expect, it } from 'vitest';
import network from '../../server/seed/network.json';
import { alertScope, daysText, pauseText, summaryFor, walkText } from '../src/lib/journey.js';
import { planTrip, setNetwork, toMinutes } from '../src/lib/planner.js';

const plan = (changes) => planTrip({ from: 'adm', to: 'nbs', day: 'weekday', mode: 'depart', time: toMinutes('10:00'), early: 0, transfer: true, ...changes });

describe('trip wording', () => {
  beforeEach(() => setNetwork(network));

  it('names the shuttle to catch and the minutes to spare', () => {
    const result = plan({ mode: 'arrive' });
    const spare = toMinutes('10:00') - result.journeys[0].arrive;
    const { heading, text } = summaryFor(result);
    expect(heading).toMatch(/^Catch the \d+:\d\d am shuttle\.$/);
    expect(text).toContain(spare === 0 ? 'right on time' : `${spare} min to spare`);
  });

  it('says how late the earliest shuttle is', () => {
    const { heading, text } = summaryFor(plan({ mode: 'arrive', time: toMinutes('07:00') }));
    expect(heading).toBe('No shuttle gets you there by 7:00 am.');
    expect(text).toMatch(/min late\.$/);
  });

  it('explains evenings, weekends and trips that need a change', () => {
    expect(summaryFor(plan({ time: toMinutes('20:00') })).text).toBe('The last shuttles leave at 5:00 pm.');
    expect(summaryFor(plan({ day: 'weekend' })).heading).toBe('No shuttles that day.');
    expect(summaryFor(plan({ from: 'gate2', to: 'smme', transfer: false })).heading).toBe('No shuttle connects these stops directly.');
  });

  it('says when to leave on foot if no shuttle is in time', () => {
    expect(walkText(plan({ mode: 'arrive', time: toMinutes('07:00') }))).toMatch(/Leave by 6:\d\d am\.$/);
  });

  it('mentions the Jummah break only on Fridays around that time', () => {
    expect(pauseText({ day: 'friday', time: toMinutes('12:45') })).toBe('Shuttles pause for Jummah, 1:00 pm to 2:00 pm.');
    expect(pauseText({ day: 'friday', time: toMinutes('09:00') })).toBe('');
    expect(pauseText({ day: 'weekday', time: toMinutes('12:45') })).toBe('');
  });

  it('shortens lists of days and names what an alert covers', () => {
    expect(daysText(['mon', 'tue', 'wed', 'thu', 'fri'])).toBe('Every weekday');
    expect(daysText(['fri', 'mon'])).toBe('Mon, Fri');
    expect(alertScope({ routes: ['ring'], stops: ['lib'] })).toBe('Ring Road, Central Library');
  });
});
