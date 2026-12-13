import { describe, expect, it, vi } from 'vitest';
import { policeSyncPress, killCamAllowed, loadQuietHud, saveQuietHud, loadFirstPerson, saveFirstPerson } from './settings';

describe('first-person camera preference', () => {
  it('starts in third person and only opts in with a saved on value', () => {
    const store = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => store.set(key, value),
    });
    try {
      expect(loadFirstPerson()).toBe(false);
      saveFirstPerson(true);
      expect(loadFirstPerson()).toBe(true);
      saveFirstPerson(false);
      expect(loadFirstPerson()).toBe(false);
      store.set('first-person', 'bad');
      expect(loadFirstPerson()).toBe(false);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('works for the current session when the browser blocks storage', () => {
    const blocked = () => { throw new Error('storage blocked'); };
    vi.stubGlobal('localStorage', { getItem: blocked, setItem: blocked });
    try {
      expect(loadFirstPerson()).toBe(false);
      expect(() => saveFirstPerson(true)).not.toThrow();
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

it('starts with a quiet HUD and remembers a choice to show shortcuts', () => {
  const store = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => store.set(key, value),
  });
  try {
    expect(loadQuietHud()).toBe(true);
    saveQuietHud(false);
    expect(loadQuietHud()).toBe(false);
    saveQuietHud(true);
    expect(loadQuietHud()).toBe(true);
  } finally {
    vi.unstubAllGlobals();
  }
});

describe('carrying the saved police choice to a new player', () => {
  it('does nothing without a saved choice or when the server already matches', () => {
    expect(policeSyncPress(null, false)).toBe(false);
    expect(policeSyncPress(null, true)).toBe(false);
    expect(policeSyncPress(true, true)).toBe(false);
    expect(policeSyncPress(false, false)).toBe(false);
  });

  it('presses when the saved choice and the server differ, either way round', () => {
    expect(policeSyncPress(true, false)).toBe(true);
    expect(policeSyncPress(false, true)).toBe(true);
  });
});

describe('kill cam flag', () => {
  it('is off unless ?killcam is in the URL', () => {
    expect(killCamAllowed('')).toBe(false);
    expect(killCamAllowed('?play')).toBe(false);
    expect(killCamAllowed('?play&killcam')).toBe(true);
  });
});
