// Shared setup for the screen tests.
import { afterEach, vi } from 'vitest';
import { cleanup } from '@testing-library/react';

// jsdom has no scrolling; the map and results call these.
Element.prototype.scrollTo = () => {};
Element.prototype.scrollIntoView = () => {};

afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.unstubAllGlobals();
});
