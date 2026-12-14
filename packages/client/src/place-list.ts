import { PLACES, type PlaceSpec } from '@game/shared';

/**
 * `?at=list`: a small panel over the home screen listing every place link (shared world/places.ts) as a link that
 * starts there. The links keep the page's other flags (`?server=`, `?quality=`...). Returns a function that removes it.
 */
export function showPlaceList(): () => void {
  const panel = document.createElement('div');
  panel.id = 'place-list';
  panel.style.cssText = 'position:fixed;top:12px;right:12px;z-index:60;max-height:calc(100vh - 24px);overflow:auto;padding:12px 16px;background:rgba(10,14,20,0.88);color:#e8eef5;font:14px/1.5 system-ui,sans-serif;border-radius:10px;box-shadow:0 4px 24px rgba(0,0,0,0.4);max-width:min(92vw,420px)';
  const title = document.createElement('div');
  title.textContent = 'Place links (?at=)';
  title.style.cssText = 'font-weight:600;margin-bottom:6px';
  panel.append(title);
  const item = (place: PlaceSpec): HTMLLIElement => {
    const url = new URL(location.href);
    url.searchParams.delete('play');
    url.searchParams.set('at', place.id);
    const li = document.createElement('li');
    const link = document.createElement('a');
    link.href = url.toString();
    link.textContent = place.id;
    link.style.cssText = 'color:#8cc8ff';
    li.append(link, document.createTextNode(` ${place.name.replace(/^Miami: /, '')}`));
    return li;
  };
  const group = (heading: string | null, places: readonly PlaceSpec[]): HTMLUListElement => {
    if (heading) {
      const h = document.createElement('div');
      h.textContent = heading;
      h.style.cssText = 'font-weight:600;margin:10px 0 4px';
      panel.append(h);
    }
    const list = document.createElement('ul');
    list.style.cssText = 'margin:0;padding-left:18px';
    for (const place of places) list.append(item(place));
    panel.append(list);
    return list;
  };
  // Real Miami's places under their own heading: the hand-placed spots, then the listed landmarks, venues, marinas,
  // parks and islands (shared world/miami/place-list.ts), which load with their own chunk.
  const isMiami = (p: PlaceSpec): boolean => p.name.startsWith('Miami');
  group(null, PLACES.filter((p) => !isMiami(p)));
  const miami = group('Miami', PLACES.filter(isMiami));
  miami.id = 'place-list-miami';
  void import('@game/shared/miami-places').then(({ MIAMI_LISTED_PLACES }) => {
    if (!panel.isConnected) return;
    for (const place of MIAMI_LISTED_PLACES) miami.append(item(place));
    panel.dataset.miami = String(miami.childElementCount);
  }).catch((e: unknown) => console.warn('Miami places unavailable', e));
  const note = document.createElement('div');
  note.textContent = 'Any spot: ?at=x,z or ?at=x,z,yaw (metres, radians).';
  note.style.cssText = 'margin-top:8px;opacity:0.75;font-size:12px';
  const close = document.createElement('button');
  close.textContent = 'Close';
  close.style.cssText = 'margin-top:8px;padding:4px 12px;border-radius:6px;border:0;background:#2a3a4c;color:#e8eef5;font:inherit;cursor:pointer';
  const remove = (): void => panel.remove();
  close.addEventListener('click', remove);
  panel.append(note, close);
  document.body.append(panel);
  return remove;
}
