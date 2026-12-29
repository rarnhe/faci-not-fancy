import {utf8Text, type ByteView} from '../shared/binary.ts';
import type {XmlNode, XmlPort} from '../ports/xml-port.ts';
import type {StartupDiagnostics} from '../shared/performance.ts';
import type {DrawingObject, Sheet} from '../shared/types.ts';
import {rectangleFrame, rectangleSpecs, rectangleOverlap, ellipseRectangleRelation, worldRectFromEmu} from '../shared/cad_geometry.ts';
const EMU = 9525;
type E = XmlNode;
const children = (n: E | null | undefined): E[] =>
  n ? Array.from(n.childNodes).filter((v): v is E => v.nodeType === 1) : [];
const child = (n: E | null | undefined, k: string) => children(n).find((e) => e.localName === k);
const descendants = (n: E | null | undefined): E[] => (n ? [n, ...children(n).flatMap(descendants)] : []);
const find = (n: E | null | undefined, k: string) => descendants(n).find((e) => e.localName === k);
const attr = (n: E | null | undefined, k: string) => n?.getAttribute(k) ?? '';
const relationshipAttr = (n: E | undefined, k: string) =>
  n ? (Array.from(n.attributes).find((a) => a.localName === k && a.name.indexOf(':') >= 0)?.value ?? '') : '';
const flag = (s: string) => s === '1' || s.toLowerCase() === 'true';
function integer(s: string) {
  if (!/^-?\d+$/.test(s) || !Number.isSafeInteger(Number(s))) throw Error('invalid integer EMU: ' + s);
  return Number(s);
}
function maybeInt(s: string) {
  try {
    return integer(s);
  } catch {
    return undefined;
  }
}
const dirname = (p: string) => p.slice(0, p.lastIndexOf('/'));
const basename = (p: string) => p.slice(p.lastIndexOf('/') + 1);
function normalizePart(p: string) {
  const out: string[] = [];
  for (const part of p.split('/')) {
    if (!part || part === '.') continue;
    if (part === '..') {
      if (!out.length) throw Error('relationship outside package');
      out.pop();
    } else out.push(part);
  }
  return out.join('/');
}
function parseXml(data: ByteView, port: XmlPort, diagnostics?: StartupDiagnostics) {
  const decode = () => utf8Text(data),
    text = diagnostics ? diagnostics.measure('zip.entry.decode', decode) : decode();
  return port.parse(text);
}
function resolvePart(source: string, target: string) {
  if (!target || target.includes('\\') || target.includes(':')) throw Error('invalid relationship target');
  const p = normalizePart(target.startsWith('/') ? target.slice(1) : dirname(source) + '/' + target);
  if (!p.startsWith('ppt/')) throw Error('relationship outside package');
  return p;
}
function xml(pkg: Map<string, ByteView>, p: string, port: XmlPort, diagnostics?: StartupDiagnostics) {
  const data = pkg.get(p);
  if (!data) throw Error('Missing package part: ' + p);
  return parseXml(data, port, diagnostics);
}
const aliases: Record<string, string> = {tx1: 'dk1', bg1: 'lt1', tx2: 'dk2', bg2: 'lt2'};
const defaultPalette: Record<string, string> = {
  dk1: '000000',
  lt1: 'FFFFFF',
  dk2: '1F497D',
  lt2: 'EEECE1',
  accent1: '4F81BD',
  accent2: 'C0504D',
  accent3: '9BBB59',
  accent4: '8064A2',
  accent5: '4BACC6',
  accent6: 'F79646',
  hlink: '0000FF',
  folHlink: '800080',
};
function color(n: E | undefined, p: Record<string, string>, placeholder?: string): string | undefined {
  for (const e of descendants(n)) {
    const k = e.localName,
      v = attr(e, 'val');
    let rgb =
      k === 'srgbClr'
        ? v
        : k === 'sysClr'
          ? attr(e, 'lastClr')
          : k === 'schemeClr'
            ? v === 'phClr'
              ? placeholder?.replace('#', '')
              : (p[v] ?? p[aliases[v]])
            : k === 'prstClr'
              ? ({black: '000000', white: 'FFFFFF'} as Record<string, string>)[v]
              : undefined;
    if (!rgb || !/^[0-9a-f]{6}$/i.test(rgb)) continue;
    let c = [0, 2, 4].map((i) => parseInt(rgb!.slice(i, i + 2), 16) / 255);
    for (const a of children(e)) {
      const f = Number(attr(a, 'val')) / 100000;
      if (!Number.isFinite(f)) continue;
      if (a.localName === 'tint' || a.localName === 'shade')
        c = c.map((x) => x * f + (a.localName === 'tint' ? 1 - f : 0));
      if (a.localName === 'lumMod' || a.localName === 'lumOff') {
        const max = Math.max(...c),
          min = Math.min(...c),
          l = (max + min) / 2,
          d = max - min;
        const next = Math.max(0, Math.min(1, a.localName === 'lumMod' ? l * f : l + f));
        const sat = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));
        const newD = (1 - Math.abs(2 * next - 1)) * sat;
        c = d === 0 ? [next, next, next] : c.map((x) => next + ((x - l) * newD) / d);
      }
    }
    return (
      '#' +
      c
        .map((x) =>
          Math.round(Math.max(0, Math.min(1, x)) * 255)
            .toString(16)
            .padStart(2, '0'),
        )
        .join('')
        .toUpperCase()
    );
  }
  return undefined;
}
function paint(n: E | undefined, p: Record<string, string>, ph?: string) {
  if (!n) return undefined;
  if (child(n, 'noFill')) return 'none';
  const solid = child(n, 'solidFill');
  if (solid) {
    if (descendants(solid).some((e) => e.localName === 'alpha' && attr(e, 'val') === '0')) return 'none';
    return color(solid, p, ph) ?? 'unresolved';
  }
  if (['gradFill', 'pattFill', 'blipFill', 'grpFill'].some((k) => child(n, k))) return 'unresolved';
  return undefined;
}
function styled(n: E | undefined, style: E | undefined, kind: 'fill' | 'line', p: Record<string, string>, matrix: E[]) {
  const ref = child(style, kind === 'fill' ? 'fillRef' : 'lnRef');
  const ph = color(ref, p);
  const d = paint(n, p, ph);
  if (d !== undefined) return d;
  if (!ref) return !n || kind === 'fill' ? 'none' : 'unresolved';
  const idx = Number(attr(ref, 'idx'));
  if (idx === 0 || (kind === 'fill' && idx === 1000)) return 'none';
  return matrix[idx - 1]
    ? (paint(matrix[idx - 1], p, ph) ?? 'unresolved')
    : kind === 'fill'
      ? (ph ?? 'unresolved')
      : 'unresolved';
}
function vertices(o: DrawingObject) {
  const b = o.bounds_emu,
    cx = b.x + b.width / 2,
    cy = b.y + b.height / 2,
    a = (o.rotation_degrees * Math.PI) / 180;
  return [
    [b.x, b.y],
    [b.x + b.width, b.y],
    [b.x + b.width, b.y + b.height],
    [b.x, b.y + b.height],
  ].map(([x, y]) => ({
    x: (cx + (x - cx) * Math.cos(a) - (y - cy) * Math.sin(a)) / EMU,
    y: (cy + (x - cx) * Math.sin(a) + (y - cy) * Math.cos(a)) / EMU,
  }));
}
function layout(body: E | undefined, p: Record<string, string>, fonts: Record<string, string>, style: E | undefined) {
  const bp = child(body, 'bodyPr'),
    fontRef = child(style, 'fontRef'),
    family = attr(fontRef, 'idx') === 'major' ? 'major' : 'minor';
  const base = {
    font_family: fonts[family] || 'Calibri',
    east_asian_font: fonts[family + 'Ea'] || 'Microsoft YaHei',
    font_size_pt: 11,
    color: color(fontRef, p) || '#000000',
    bold: false,
    italic: false,
  };
  function runStyle(n: E | undefined, b: typeof base) {
    const f = attr(child(n, 'latin'), 'typeface'),
      ea = attr(child(n, 'ea'), 'typeface'),
      sz = Number(attr(n, 'sz'));
    return {
      ...b,
      font_family: fonts[f] || f || b.font_family,
      east_asian_font: fonts[ea] || ea || b.east_asian_font,
      font_size_pt: sz > 0 ? sz / 100 : b.font_size_pt,
      color: color(n, p) || b.color,
      bold: n?.hasAttribute('b') ? flag(attr(n, 'b')) : b.bold,
      italic: n?.hasAttribute('i') ? flag(attr(n, 'i')) : b.italic,
    };
  }
  const paragraphs = children(body)
    .filter((e) => e.localName === 'p')
    .map((e) => {
      const pr = child(e, 'pPr'),
        defaults = runStyle(child(pr, 'defRPr'), base);
      return {
        align: attr(pr, 'algn') === 'ctr' ? 'center' : attr(pr, 'algn') === 'r' ? 'right' : 'left',
        runs: children(e)
          .filter((v) => ['r', 'fld', 'br'].includes(v.localName))
          .map((v) => ({
            ...runStyle(child(v, 'rPr'), defaults),
            text: v.localName === 'br' ? '\n' : (child(v, 't')?.textContent ?? ''),
          })),
      };
    });
  const insets_px = Object.fromEntries(
    [
      ['left', 'lIns', 91440],
      ['right', 'rIns', 91440],
      ['top', 'tIns', 45720],
      ['bottom', 'bIns', 45720],
    ].map(([k, a, f]) => [k, Math.max(0, maybeInt(attr(bp, String(a))) ?? Number(f)) / EMU]),
  );
  return {
    anchor: attr(bp, 'anchor') === 'ctr' ? 'middle' : attr(bp, 'anchor') === 'b' ? 'bottom' : 'top',
    insets_px,
    paragraphs,
  };
}

function shapeKind(n: E, props: E | undefined, label: string): DrawingObject['shape_kind'] {
  if (flag(attr(child(child(n, 'nvSpPr'), 'cNvSpPr'), 'txBox'))) return 'textbox';
  const preset = attr(child(props, 'prstGeom'), 'prst').toLowerCase();
  if (preset === 'ellipse') return 'ellipse';
  if (['rect', 'roundrect', 'round1samerect', 'round2samerect'].includes(preset)) return 'rectangle';
  if (child(props, 'custGeom')) return 'other';
  const name = label.trim().toLowerCase();
  if (/^(textbox|文本框)/.test(name)) return 'textbox';
  if (/^(ellipse|oval|椭圆)/.test(name)) return 'ellipse';
  if (/^(rectangle|矩形)/.test(name)) return 'rectangle';
  return 'other';
}

type Relationship = {id: string; type: string; target: string};
type Picture = {source: string; node: E};

export function parsePackage(pkg: Map<string, ByteView>, port: XmlPort, diagnostics?: StartupDiagnostics): Sheet[] {
  const roots = new Map<string, E>(),
    links = new Map<string, Relationship[]>();
  function read(path: string) {
    const cached = roots.get(path);
    if (cached) return cached;
    const root = xml(pkg, path, port, diagnostics);
    roots.set(path, root);
    return root;
  }
  function related(source: string, kind: string, id?: string, optional = false) {
    let rels = links.get(source);
    if (!rels) {
      const path = dirname(source) + '/_rels/' + basename(source) + '.rels';
      rels = children(pkg.has(path) ? read(path) : undefined)
        .filter((n) => n.localName === 'Relationship' && attr(n, 'TargetMode') !== 'External')
        .map((n) => ({id: attr(n, 'Id'), type: attr(n, 'Type'), target: attr(n, 'Target')}));
      links.set(source, rels);
    }
    const matches = rels.filter((r) => r.type.endsWith('/' + kind) && (id === undefined || id === r.id));
    if (optional && !matches.length) return '';
    if (id === '' || matches.length !== 1)
      throw Error(source + ': expected one ' + kind + ' relationship ' + (id ?? ''));
    return resolvePart(source, matches[0].target);
  }
  const presentation = 'ppt/presentation.xml',
    root = read(presentation);
  const ids = children(child(root, 'sldIdLst')).filter((n) => n.localName === 'sldId');
  if (ids.length !== 2) throw Error('PPTX must contain exactly 2 slides, found ' + ids.length);
  const size = child(root, 'sldSz'),
    cx = integer(attr(size, 'cx')),
    cy = integer(attr(size, 'cy'));
  if (cx <= 0 || cy <= 0) throw Error('Invalid slide size');
  // The numeric id and the namespaced relationship id are distinct.
  const parts = ids.map((n) => related(presentation, 'slide', relationshipAttr(n, 'id')));
  if (parts[0] === parts[1]) throw Error('Duplicate slide part');
  let firstCount = 0;
  return parts.map((part, index) => {
    const layoutPart = related(part, 'slideLayout'),
      master = related(layoutPart, 'slideMaster');
    const themePath = related(master, 'theme', undefined, true) || 'ppt/theme/theme1.xml';
    const theme = pkg.has(themePath) ? read(themePath) : undefined;
    const palette = {...defaultPalette};
    for (const e of children(find(theme, 'clrScheme'))) {
      const c = color(e, palette);
      if (c) palette[e.localName] = c.slice(1);
    }
    const fonts: Record<string, string> = {};
    for (const k of ['major', 'minor']) {
      const n = find(theme, k + 'Font');
      fonts[k] = attr(child(n, 'latin'), 'typeface');
      fonts[k + 'Ea'] = attr(child(n, 'ea'), 'typeface');
      fonts[k === 'major' ? '+mj-lt' : '+mn-lt'] = fonts[k];
    }
    const fills = children(find(theme, 'fillStyleLst')),
      lines = children(find(theme, 'lnStyleLst'));
    const p = {...palette};
    function mapColors(map: E | undefined) {
      for (const key of Object.keys(palette).concat(Object.keys(aliases))) {
        const target = attr(map, key) || (!p[key] ? aliases[key] : '');
        if (target && palette[target]) p[key] = palette[target];
      }
    }
    mapColors(child(read(master), 'clrMap'));
    const pictures: Picture[] = [];
    let background: Picture | undefined;
    // A picture fill is inherited independently of visible master shapes.
    for (const source of [master, layoutPart, part]) {
      const slide = read(source),
        content = child(slide, 'cSld');
      if (!content) throw Error(source + ': missing cSld');
      mapColors(child(child(slide, 'clrMapOvr'), 'overrideClrMapping'));
      if (['false', '0'].includes(attr(slide, 'showMasterSp'))) pictures.length = 0;
      if (source === part) continue;
      const bg = child(content, 'bg');
      if (bg) background = find(bg, 'blip') ? {source, node: bg} : undefined;
      for (const node of descendants(content)) if (node.localName === 'pic') pictures.push({source, node});
    }
    if (background) pictures.push(background);
    if (!pictures.length) throw Error(part + ': expected at least 1 master image, found 0');
    if (index === 0) firstCount = pictures.length;
    else if (pictures.length !== firstCount)
      throw Error('PPTX background image count mismatch: slide 1 = ' + firstCount + ', slide 2 = ' + pictures.length);
    const content = child(read(part), 'cSld'),
      tree = child(content, 'spTree');
    if (!tree) throw Error(part + ': missing spTree');
    const name = attr(content, 'name') || ['Fab', 'Subfab'][index],
      objects: DrawingObject[] = [];
    const shapes = children(tree).filter((n) => ['sp', 'cxnSp', 'grpSp', 'graphicFrame'].includes(n.localName));
    for (const {node: n, source} of [...pictures, ...shapes.map(node => ({node, source: part}))]) {
      const nv = find(n, 'cNvPr'),
        bg = n.localName === 'bg',
        image = source !== part;
      const label = attr(nv, 'name') || (bg ? 'Background' : '未命名对象');
      try {
        const props = child(n, 'spPr') ?? child(n, 'grpSpPr');
        const xf = n.localName === 'graphicFrame' ? child(n, 'xfrm') : child(props, 'xfrm');
        if (!image && !xf && find(n, 'ph')) continue;
        const off = child(xf, 'off'),
          ext = child(xf, 'ext');
        const x = bg ? 0 : integer(attr(off, 'x')),
          y = bg ? 0 : integer(attr(off, 'y'));
        const width = bg ? cx : integer(attr(ext, 'cx')),
          height = bg ? cy : integer(attr(ext, 'cy'));
        if (width <= 0 || height <= 0) throw Error('nonpositive extent');
        const rotation_degrees = integer(attr(xf, 'rot') || '0') / 60000;
        const o: DrawingObject = {
          type: image ? 'image' : 'shape',
          name: label,
          geometry_source: bg ? 'slide size' : 'xfrm',
          bounds_emu: {x, y, width, height},
          rotation_degrees,
          width_px: width / EMU,
          height_px: height / EMU,
          vertices_px: [],
        };
        o.vertices_px = vertices(o);
        if (image) {
          const path = related(source, 'image', relationshipAttr(find(n, 'blip'), 'embed'));
          if (!path.startsWith('ppt/media/') || !pkg.has(path) || !/\.(png|jpe?g|gif|webp|bmp)$/i.test(path))
            throw Error('missing or unsupported embedded image: ' + path);
          o.image_part = path;
          const crop = find(n, 'srcRect');
          o.picture_crop = Object.fromEntries(['l', 't', 'r', 'b'].map((k) => [k, attr(crop, k) || '0']));
        } else {
          o.shape_kind = n.localName === 'sp' ? shapeKind(n, props, label) : 'other';
          const body = child(n, 'txBody');
          o.text = children(body)
            .filter((e) => e.localName === 'p')
            .map((e) =>
              descendants(e)
                .filter((v) => v.localName === 't')
                .map((v) => v.textContent ?? '')
                .join(''),
            )
            .join('\n')
            .trim();
          const clean = (v: string) =>
            v
              .replace(/_x000[da]_/gi, '\n')
              .replace(/\r\n?/g, '\n')
              .trim();
          if (o.shape_kind !== 'ellipse')
            o.alt_text = {description: clean(attr(nv, 'descr')), title: clean(attr(nv, 'title'))};
          const style = child(n, 'style'),
            ln = child(props, 'ln');
          o.colors = {fill: styled(props, style, 'fill', p, fills), outline: styled(ln, style, 'line', p, lines)};
          o.outline_status =
            o.colors.outline === 'none' ? 'none' : o.colors.outline === 'unresolved' ? 'unresolved' : 'color';
          if (o.colors.fill === 'none') o.colors.fill = '无/透明';
          if (o.colors.outline === 'none') o.colors.outline = '无/透明';
          const w =
            maybeInt(attr(ln, 'w')) ?? maybeInt(attr(lines[Number(attr(child(style, 'lnRef'), 'idx')) - 1], 'w'));
          o.outline_width_px = w === undefined ? null : Math.max(0, w) / EMU;
          if (o.shape_kind === 'textbox') o.text_layout = layout(body, p, fonts, style);
        }
        objects.push(o);
      } catch (e) {
        throw Error('Slide ' + name + ', object ' + label + ', ' + source + ': ' + String(e));
      }
    }
    const frames = objects.slice(0, pictures.length).map(o => rectangleFrame(worldRectFromEmu(o)));
    for (let i = 0; i < frames.length; i++)
      for (let j = i + 1; j < frames.length; j++)
        if (rectangleOverlap(frames[i], frames[j]))
          throw Error('Slide ' + name + ': overlapping background images #' + (i + 1) + ' ' + objects[i].name +
            ' / #' + (j + 1) + ' ' + objects[j].name);
    const rects = rectangleSpecs(objects, worldRectFromEmu);
    for (let i = 0; i < rects.length; i++)
      for (let j = i + 1; j < rects.length; j++)
        if (rectangleOverlap(rects[i], rects[j]))
          throw Error('Slide ' + name + ': overlapping rectangles ' + rects[i].label + ' / ' + rects[j].label);
    for (const o of objects.filter((o) => o.shape_kind === 'ellipse'))
      if (
        rects.filter(
          (r: ReturnType<typeof rectangleSpecs>[number]) =>
            ellipseRectangleRelation(o, worldRectFromEmu, r) !== 'outside',
        ).length > 1
      )
        throw Error('Slide ' + name + ': ellipse intersects multiple rectangles: ' + o.name);
    return {sheet: name, objects};
  });
}
