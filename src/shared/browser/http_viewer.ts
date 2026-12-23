import type {ViewerPort} from '../../ports/viewer-port.ts';
import {startPageLifecycle} from './page_lifecycle.ts';
const get = (path: string) => fetch(path, {cache: 'no-store'});
const post = (path: string, value: unknown) =>
  fetch(path, {
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify(value),
    cache: 'no-store',
  });
export const viewer: ViewerPort = {
  async start() {
    startPageLifecycle();
  },
  layout: () => get('./cad-layout.json'),
  status: () => get('./workbook-status.json'),
  catalog: (layer, index, generation) =>
    fetch('./cad-svg-catalog/' + layer + '/' + index, {
      headers: {'X-CAD-Generation': String(generation)},
      cache: 'no-store',
    }),
  sceneList: () => get('./scenes.json?list'),
  scenes: (mutation) => (mutation ? post('./scenes.json', mutation) : get('./scenes.json')),
  csv: (key) => get('./csv-files?key=' + encodeURIComponent(key)),
  asset: get,
  async reference(folder, name) {
    const res = await get('./reference/' + encodeURIComponent(folder) + '/' + encodeURIComponent(name));
    if (!res.ok) throw Error((await res.json()).error || name);
    return res.arrayBuffer();
  },
  image: (url) => url,
  profile: (metric) => post('./performance', metric),
};
