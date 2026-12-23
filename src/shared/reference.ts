import type {FileEntry} from '../ports/file-port.ts';

export const referenceNames = ['psd_base.svg', 'psd_base.json', '1-3-Octave_base.svg', '1-3-Octave_base.json'] as const;
export type ReferenceName = (typeof referenceNames)[number];
export function referenceFile(entries: FileEntry[], name: string) {
  const lower = name.toLowerCase();
  if (!referenceNames.some((n) => n.toLowerCase() === lower)) throw Error('无效的底图文件名');
  const matches = entries.filter((e) => e.kind === 'file' && e.name.toLowerCase() === lower);
  if (matches.length !== 1) throw Error((matches.length ? '存在多个同名文件：' : '缺少文件：') + name);
  return matches[0].name;
}
