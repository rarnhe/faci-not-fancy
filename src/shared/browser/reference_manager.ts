import {referenceNames} from '../reference.ts';
import {sha256} from '../binary.ts';
import {parseSvgCalibration} from '../svg_calibration.ts';
import type {ViewerPort} from '../../ports/viewer-port.ts';

async function chart(bytes: ArrayBuffer, metadata: ArrayBuffer) {
  const decode = new TextDecoder('utf-8', {fatal: true});
  const calibration = parseSvgCalibration(JSON.parse(decode.decode(metadata)));
  const root = new DOMParser().parseFromString(decode.decode(bytes), 'image/svg+xml').documentElement;
  if (root.localName !== 'svg' || root.querySelector('parsererror')) throw Error('无效的底图 SVG');
  const bounds = root.getAttribute('viewBox');
  if (bounds) {
    const values = bounds
      .trim()
      .split(/[\s,]+/)
      .map(Number);
    if (values.length !== 4 || values.some((v, i) => v !== calibration.svg.viewBox[i]))
      throw Error('底图 viewBox 与标定文件不一致');
  }
  const url = URL.createObjectURL(new Blob([bytes], {type: 'image/svg+xml'}));
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    return {url, calibration, width: image.naturalWidth, height: image.naturalHeight};
  } catch (error) {
    URL.revokeObjectURL(url);
    throw error;
  }
}
export type ReferenceSet = {
  folder: string;
  hashes: string[];
  charts: Record<'psd' | 'octave', Awaited<ReturnType<typeof chart>>>;
};
export function releaseReference(ref?: ReferenceSet) {
  if (ref) for (const {url} of Object.values(ref.charts)) URL.revokeObjectURL(url);
}
// Only the first folder builds display resources. Other folders must match byte for byte.
export async function checkReference(
  viewer: ViewerPort,
  folder: string,
  current?: ReferenceSet,
): Promise<ReferenceSet> {
  try {
    const files = await Promise.all(referenceNames.map((name) => viewer.reference(folder, name)));
    const hashes = files.map((bytes) => sha256(new Uint8Array(bytes)));
    if (current) {
      const different = referenceNames.filter((_, i) => current.hashes[i] !== hashes[i]);
      if (different.length)
        throw Error(
          '与当前底图（' +
            current.folder +
            '）不一致：' +
            different.join('、') +
            '。请使用相同的底图和标定文件，或先关闭全部曲线。',
        );
      return current;
    }
    const psd = await chart(files[0], files[1]);
    try {
      const octave = await chart(files[2], files[3]);
      return {folder, hashes, charts: {psd, octave}};
    } catch (error) {
      URL.revokeObjectURL(psd.url);
      throw error;
    }
  } catch (error) {
    throw Error(folder + '：' + String(error));
  }
}
