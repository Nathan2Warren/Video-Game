/** A URL choice is read-only for this launch. Only an explicit home selection changes the preference. */
export const GORE_SETTINGS = ['off', 'reduced', 'full', 'extreme'] as const;
export type GoreSetting = typeof GORE_SETTINGS[number];
export interface GoreChoice {
  setting: GoreSetting;
  source: 'url' | 'memory' | 'storage' | 'default';
}

function valid(value: string | null): value is GoreSetting {
  return GORE_SETTINGS.some((setting) => value === setting);
}

/** One instance for the page, including when going back to the lobby with storage blocked. */
export class GorePreference {
  private current?: GoreSetting;

  read(search: string): GoreChoice {
    const flag = new URLSearchParams(search).get('gore');
    if (valid(flag)) return { setting: flag, source: 'url' };
    if (this.current) return { setting: this.current, source: 'memory' };
    try {
      const saved = localStorage.getItem('gore');
      if (valid(saved)) return { setting: saved, source: 'storage' };
    } catch { /* Private browsing can block access to storage itself. */ }
    return { setting: 'full', source: 'default' };
  }

  choose(value: string, search: string): void {
    if (!valid(value) || this.read(search).source === 'url') return;
    this.current = value;
    try { localStorage.setItem('gore', value); } catch { /* The page keeps the choice. */ }
  }
}

export const gorePreference = new GorePreference();

export function loadGoreSetting(search: string): GoreSetting {
  return gorePreference.read(search).setting;
}
