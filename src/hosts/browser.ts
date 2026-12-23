import type {ViewerPort} from '../ports/viewer-port.ts';
import {openWorkspace} from '../adapters/browser-workspace.ts';
import {BrowserFiles, bounded, listing} from '../adapters/browser-fs.ts';
import {CadState} from '../core/cad_service.ts';
import {catalog, csvFilesForKey, validName} from '../core/cad_svg_catalog.ts';
import {sceneList, sceneResponse, Conflict} from '../core/scene_store.ts';
import {syncWorkspaceNotes} from '../core/notes_service.ts';
import {notesPath, notesFor} from '../core/notes.ts';
import {materializeBytes} from '../shared/binary.ts';
import {referenceFile} from '../shared/reference.ts';
import type {XmlNode, XmlPort} from '../ports/xml-port.ts';
const xml: XmlPort = {
  parse(source) {
    if (/<!DOCTYPE|<!ENTITY/i.test(source)) throw Error('DTD prohibited');
    const doc = new DOMParser().parseFromString(source, 'application/xml');
    if (doc.querySelector('parsererror')) throw Error('无效的 PPTX XML');
    return doc.documentElement as unknown as XmlNode;
  },
};
let files: BrowserFiles,
  state: CadState,
  lastScan = 0,
  notesWarning = '';
let queue = Promise.resolve(),
  pending = 0;
function call(fn: () => Promise<unknown>, mayWrite = true) {
  if (!state) return Promise.resolve(Response.json({error: '请先打开工程目录'}, {status: 400}));
  if (mayWrite) pending++;
  const result = queue
    .then(fn)
    .then((data) => Response.json(data))
    .catch((e) => Response.json({error: String(e)}, {status: e instanceof Conflict ? 409 : 400}))
    .finally(() => {
      if (mayWrite) pending--;
    });
  queue = result.then(() => {});
  return result;
}
async function index() {
  const folders = state.sheets.flatMap((s) =>
    s.objects.filter((o) => o.shape_kind === 'textbox').map((o) => o.text?.trim() ?? ''),
  );
  await files.index(folders);
}
async function refresh(force = false) {
  await files.scan();
  const before = state.revision;
  state.refresh(!state.revision);
  if (!state.workbook || state.warning) return [];
  if (!force && before === state.revision && Date.now() - lastScan < 5000) return [];
  await index();
  lastScan = Date.now();
  try {
    const rows = await files.withText(notesPath(state.workbook), () => syncWorkspaceNotes(state));
    notesWarning = '';
    return rows;
  } catch (e) {
    notesWarning = '备注同步失败：' + String(e);
    return [];
  }
}
function current() {
  if (!state.workbook || state.warning) throw Error(state.warning || '当前没有已载入的 PPTX');
  return state.workbook;
}
export const viewer: ViewerPort = {
  async start() {
    files = new BrowserFiles(await openWorkspace());
    state = new CadState('', files.port, xml);
    window.addEventListener('beforeunload', (event) => {
      if (pending) {
        event.preventDefault();
        event.returnValue = true;
      }
    });
  },
  layout: () =>
    call(async () => {
      await refresh();
      return {...state.getManifest(), reload_warning: state.warning || notesWarning};
    }),
  status: () =>
    call(async () => {
      try {
        await refresh();
      } catch (e) {
        return {content_revision: state.revision, reload_warning: String(e)};
      }
      return {content_revision: state.revision, reload_warning: state.warning || notesWarning};
    }),
  catalog: (i, j, generation) =>
    call(async () => {
      const notes = await refresh(true);
      current();
      if (generation !== state.generation) throw new Conflict('PPTX 已更新');
      const c = catalog('', state.sheets, i, j, files.port);
      c.time_descriptions = notesFor(notes, c.folder, c.dates);
      return c;
    }),
  sceneList: () =>
    call(() => files.withText(current().replace(/\.pptx$/i, '.json'), () => sceneList(state)), false),
  scenes: (mutation) =>
    call(async () => {
      await files.scan();
      state.refresh();
      const name = current().replace(/\.pptx$/i, '.json');
      if (!mutation || !(typeof mutation === 'object' && 'edit' in mutation)) await index();
      return files.withText(name, () => sceneResponse(state, mutation));
    }, mutation !== undefined),
  csv: (key) =>
    call(async () => {
      await refresh(true);
      current();
      return {files: csvFilesForKey('', state.sheets, key, files.port)};
    }),
  async asset(url) {
    const parts = url.split('/').slice(3).map(decodeURIComponent);
    if (
      !url.startsWith('/viewer/assets/') ||
      parts.length !== 2 ||
      !parts.every(validName) ||
      !/\.(svg|csv)$/i.test(parts[1])
    )
      throw Error('无效的测量文件');
    const dir = await files.dir.getDirectoryHandle(parts[0]);
    return new Response(await bounded(dir, parts[1]));
  },
  async reference(folder, name) {
    if (!validName(folder)) throw Error('无效的目录');
    const dir = await files.dir.getDirectoryHandle(folder);
    const file = referenceFile(await listing(dir), name);
    return (await bounded(dir, file)).arrayBuffer();
  },
  image(url) {
    const match = /^\/viewer\/cad-image\/(\d+)\/(\d+)/.exec(url);
    if (!match) throw Error('无效的 CAD 图片');
    const {bytes, type} = state.image(Number(match[1]), Number(match[2]));
    return URL.createObjectURL(new Blob([new Uint8Array(materializeBytes(bytes))], {type}));
  },
};
