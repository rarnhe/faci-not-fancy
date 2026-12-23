import type {FileEntry, FilePort} from '../ports/file-port.ts';
import {validName} from '../core/cad_svg_catalog.ts';
import {selectWorkbookPath} from '../core/workspace.ts';
import {Conflict} from '../core/scene_store.ts';
import {sha256, utf8} from '../shared/binary.ts';

export type Directory = FileSystemDirectoryHandle & {
  values(): AsyncIterableIterator<FileSystemHandle>;
  queryPermission(options: {mode: 'readwrite'}): Promise<PermissionState>;
  requestPermission(options: {mode: 'readwrite'}): Promise<PermissionState>;
};
export async function listing(dir: FileSystemDirectoryHandle) {
  const result: FileEntry[] = [];
  for await (const {name, kind} of (dir as Directory).values()) result.push({name, kind});
  return result;
}
export async function bounded(dir: FileSystemDirectoryHandle, name: string, max = 128 * 1024 * 1024) {
  if (!validName(name)) throw Error('文件名无效');
  const file = await (await dir.getFileHandle(name)).getFile();
  if (file.size > max) throw Error(name + ' 文件过大');
  return file;
}
async function text(dir: Directory, name: string) {
  try {
    const file = await bounded(dir, name, 32 * 1024 * 1024);
    return new TextDecoder('utf-8', {fatal: true, ignoreBOM: true}).decode(await file.arrayBuffer());
  } catch (e) {
    if ((e as DOMException).name === 'NotFoundError') return null;
    throw e;
  }
}
type Change = {name: string; content: string; expected: string | null};
const digest = (s: string | null) => (s === null ? null : sha256(utf8(s)));
async function commit(dir: Directory, {name, content, expected}: Change) {
  if ((await dir.queryPermission({mode: 'readwrite'})) !== 'granted') throw Error('目录读写权限已失效，请重新授权');
  const verify = async (original: string | null) => {
    if (digest(await text(dir, name)) !== digest(original)) throw new Conflict(name + ' 已变化，请重新载入');
  };
  await verify(expected);
  const handle = await dir.getFileHandle(name, {create: expected === null});
  const stream = await handle.createWritable({mode: 'exclusive'} as FileSystemCreateWritableOptions);
  try {
    await stream.write(content);
    await verify(expected ?? '');
    await stream.close();
  } catch (error) {
    await stream.abort().catch(() => {});
    throw error;
  }
  await verify(content);
}

// Snapshot only filenames, the current deck and the single sidecar being edited.
// Core operations remain synchronous. The caller serializes and awaits disk commits.
export class BrowserFiles {
  readonly dir: Directory;
  private entries = new Map<string, FileEntry[]>();
  private kinds = new Map<string, FileEntry['kind']>();
  private signature = '';
  private deck?: Uint8Array;
  private sidecar = '';
  private raw: string | null = null;
  private change?: Change;
  constructor(dir: Directory) {
    this.dir = dir;
  }
  readonly port: FilePort = {
    join: (parent, name) => (parent ? parent + '/' + name : name),
    stat: (path) => (path === '' ? 'directory' : (this.kinds.get(path) ?? 'missing')),
    listEntries: (path) => this.entries.get(path) ?? [],
    readBytes: (path, max) => {
      if (!this.deck || this.deck.length > max || !/\.pptx$/i.test(path)) throw Error('PPTX 未载入');
      return this.deck;
    },
    readText: (path) => {
      if (path !== this.sidecar || this.raw === null) throw Error('文件未载入：' + path);
      return this.raw;
    },
    newId: () => crypto.randomUUID(),
    signature: () => this.signature,
    replaceText: (name, content, expected) => {
      if (name !== this.sidecar || !validName(name) || !/\.(json|csv)$/i.test(name) || this.change)
        throw Error('写入目标无效');
      this.change = {name, content, expected};
    },
  };
  async scan() {
    const root = await listing(this.dir);
    this.entries = new Map([['', root]]);
    this.kinds = new Map(root.map((e) => [e.name, e.kind]));
    const name = selectWorkbookPath(this.port, '');
    if (!name) {
      this.deck = undefined;
      this.signature = '';
      return;
    }
    const file = await bounded(this.dir, name, 256 * 1024 * 1024);
    const signature = JSON.stringify([name, file.size, file.lastModified]);
    if (signature !== this.signature) {
      this.deck = new Uint8Array(await file.arrayBuffer());
      this.signature = signature;
    }
  }
  async index(folders: string[]) {
    for (const name of new Set(folders)) {
      if (validName(name) && this.kinds.get(name) === 'directory') {
        this.entries.set(name, await listing(await this.dir.getDirectoryHandle(name)));
      }
    }
  }
  async withText<T>(name: string, fn: () => T) {
    this.change = undefined;
    this.sidecar = name;
    this.raw = await text(this.dir, name);
    this.kinds.set(name, this.raw === null ? 'missing' : 'file');
    try {
      const result = fn();
      if (this.change) await commit(this.dir, this.change);
      return result;
    } finally {
      this.change = undefined;
      this.raw = null;
      this.sidecar = '';
    }
  }
}
