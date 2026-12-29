import {deflateRawSync} from 'node:zlib';
// Minimal ZIP writer for deterministic synthetic PPTX fixtures; no test-only dependency.
function crc32(bytes: Buffer) {
  let crc = 0xffffffff;
  for (const b of bytes) {
    crc ^= b;
    for (let i = 0; i < 8; i++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
  }
  return (crc ^ 0xffffffff) >>> 0;
}
export function zip(parts: Map<string, Buffer>, compress = false) {
  const local: Buffer[] = [],
    central: Buffer[] = [];
  let offset = 0;
  for (const [path, bytes] of parts) {
    const name = Buffer.from(path),
      crc = crc32(bytes),
      h = Buffer.alloc(30),
      c = Buffer.alloc(46),
      packed = compress ? deflateRawSync(bytes) : bytes,
      method = compress ? 8 : 0;
    h.writeUInt32LE(0x04034b50);
    h.writeUInt16LE(20, 4);
    h.writeUInt16LE(method, 8);
    h.writeUInt32LE(crc, 14);
    h.writeUInt32LE(packed.length, 18);
    h.writeUInt32LE(bytes.length, 22);
    h.writeUInt16LE(name.length, 26);
    c.writeUInt32LE(0x02014b50);
    c.writeUInt16LE(20, 4);
    c.writeUInt16LE(20, 6);
    c.writeUInt16LE(method, 10);
    c.writeUInt32LE(crc, 16);
    c.writeUInt32LE(packed.length, 20);
    c.writeUInt32LE(bytes.length, 24);
    c.writeUInt16LE(name.length, 28);
    c.writeUInt32LE(offset, 42);
    local.push(h, name, packed);
    central.push(c, name);
    offset += h.length + name.length + packed.length;
  }
  const directory = Buffer.concat(central),
    end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50);
  end.writeUInt16LE(parts.size, 8);
  end.writeUInt16LE(parts.size, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...local, directory, end]);
}
// 2x2 red/green GIF, 240ms then 360ms; one loops, one has no repeat extension.
export const loopingGif = Buffer.from(
  'R0lGODlhAgACAIEAAP8AAAAAAAAAAAAAACH/C05FVFNDQVBFMi4wAwEAAAAh+QQIGAAAACwAAAAAAgACAAAIBgABCAQQEAAh+QQIJAAAACwAAAAAAgACAIEA/wAAAAAAAAAAAAAIBgABCAQQEAA7',
  'base64',
);
export const onceGif = Buffer.from(
  'R0lGODlhAgACAIEAAP8AAAAAAAAAAAAAACH5BAgYAAAALAAAAAACAAIAAAgGAAEIBBAQACH5BAgkAAAALAAAAAACAAIAgQD/AAAAAAAAAAAAAAgGAAEIBBAQADs=',
  'base64',
);
export function presentationParts(withNotesShapes = false, tiled = false) {
  const p = new Map<string, Buffer>(),
    add = (k: string, s: string) => p.set(k, Buffer.from(s));
  const ns = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const rel = (id: string, type: string, target: string) =>
    '<Relationship Id="' + id + '" Type="' + ns + '/' + type + '" Target="' + target + '"/>';
  const rels = (s: string) =>
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' + s + '</Relationships>';
  const namespaces =
    'xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="' +
    ns +
    '"';
  const types = ['presentation', 'slide', 'slideLayout', 'slideMaster'];
  const override = (part: string, type: string) =>
    '<Override PartName="/ppt/' +
    part +
    '.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.' +
    type +
    '+xml"/>';
  add(
    '[Content_Types].xml',
    '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="gif" ContentType="image/gif"/>' +
      override('presentation', 'presentation.main') +
      types
        .slice(1)
        .map((t) => [1, 2].map((i) => override(t + 's/' + t + i, t)).join(''))
        .join('') +
      '</Types>',
  );
  add('_rels/.rels', rels(rel('deck', 'officeDocument', 'ppt/presentation.xml')));
  add(
    'ppt/presentation.xml',
    '<p:presentation ' +
      namespaces +
      '><p:sldIdLst><p:sldId id="256" r:id="a"/><p:sldId id="257" r:id="b"/></p:sldIdLst><p:sldSz cx="7620000" cy="3810000"/></p:presentation>',
  );
  add(
    'ppt/_rels/presentation.xml.rels',
    rels(rel('a', 'slide', 'slides/slide1.xml') + rel('b', 'slide', 'slides/slide2.xml')),
  );
  for (let i = 1; i <= 2; i++) {
    const pic =
      '<p:pic><p:nvPicPr><p:cNvPr id="1" name="background"/></p:nvPicPr><p:blipFill><a:blip r:embed="im"/></p:blipFill><p:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="7620000" cy="3810000"/></a:xfrm></p:spPr></p:pic>';
    const left = pic.replace('cx="7620000"', 'cx="3810000"');
    const right = left.replace('x="0"', 'x="3810000"');
    const bg = '<p:bg><p:bgPr><a:blipFill><a:blip r:embed="im"/></a:blipFill></p:bgPr></p:bg>';
    const shape = (
      id: number,
      name: string,
      kind: string,
      x: number,
      y: number,
      w: number,
      h: number,
      visible: string,
      descr: string,
    ) => {
      return (
        '<p:sp><p:nvSpPr><p:cNvPr id="' +
        id +
        '" name="' +
        name +
        '" descr="' +
        descr +
        '"/><p:cNvSpPr' +
        (kind === 'textbox' ? ' txBox="1"' : '') +
        '/></p:nvSpPr><p:spPr><a:xfrm><a:off x="' +
        x +
        '" y="' +
        y +
        '"/><a:ext cx="' +
        w +
        '" cy="' +
        h +
        '"/></a:xfrm><a:prstGeom prst="' +
        (kind === 'textbox' ? 'rect' : kind) +
        '"/><a:noFill/><a:ln><a:noFill/></a:ln></p:spPr><p:txBody><a:bodyPr/><a:p><a:r><a:t>' +
        visible +
        '</a:t></a:r></a:p></p:txBody></p:sp>'
      );
    };
    const extra = withNotesShapes
      ? shape(2, 'Textbox', 'textbox', 1000000, 500000, 5000000, 2800000, i === 1 ? 'Z_MACHINE' : 'A_MACHINE', '') +
        shape(3, 'Ellipse', 'ellipse', 2000000, 1500000, 500000, 500000, 'P1', '20261204000000 OLD_ALT_MUST_NOT_IMPORT')
      : '';
    const image = rel('im', 'image', '../media/image' + i + '.gif');
    add(
      'ppt/slides/slide' + i + '.xml',
      '<p:sld ' + namespaces + '><p:cSld><p:spTree>' + extra + '</p:spTree></p:cSld></p:sld>',
    );
    add(
      'ppt/slides/_rels/slide' + i + '.xml.rels',
      rels(rel('lay', 'slideLayout', '../slideLayouts/slideLayout' + i + '.xml')),
    );
    add(
      'ppt/slideLayouts/slideLayout' + i + '.xml',
      '<p:sldLayout ' +
        namespaces +
        '><p:cSld><p:spTree>' +
        (tiled ? left : i === 1 ? pic : '') +
        '</p:spTree></p:cSld></p:sldLayout>',
    );
    add(
      'ppt/slideLayouts/_rels/slideLayout' + i + '.xml.rels',
      rels(rel('m', 'slideMaster', '../slideMasters/slideMaster' + i + '.xml') + (tiled || i === 1 ? image : '')),
    );
    add(
      'ppt/slideMasters/slideMaster' + i + '.xml',
      '<p:sldMaster ' + namespaces + '><p:cSld>' + (tiled ? '<p:spTree>' + right + '</p:spTree>' : (i === 2 ? bg : '') + '<p:spTree/>') +
        '</p:cSld></p:sldMaster>',
    );
    add('ppt/slideMasters/_rels/slideMaster' + i + '.xml.rels', rels(tiled ? rel('im', 'image', '../media/image' + (3-i) + '.gif') : i === 2 ? image : ''));
  }
  p.set('ppt/media/image1.gif', loopingGif);
  p.set('ppt/media/image2.gif', onceGif);
  return p;
}
export function gifPresentation(withNotesShapes = false, compress = false) {
  return zip(presentationParts(withNotesShapes), compress);
}
