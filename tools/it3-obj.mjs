import fs from 'node:fs';
import {resolve, join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {decodeVpaChunk, parseIt3, renderIt3TexturesToPng} from './it3.mjs';

function check(condition, message) {
  if (!condition) throw new Error(message);
}

export function decodeVpa(kind, b) {
  return decodeVpaChunk(kind, b);
}

export function inspectMeshes(b) {
  const scene = parseIt3(b, {decodeMeshes: true, decodeMaterials: true});
  const groups = [];
  const unsupported = [];
  let node = -1;
  for (let i = 0; i < b.length; ) {
    const tag = b.toString('latin1', i, i + 4);
    const size = b.readUInt32LE(i + 4);
    if (tag === 'INFO') node++;
    if (tag === 'VPA5' || tag === 'VPA7' || tag === 'VPA8') {
      const nodeObj = scene.nodes[node];
      const mats = nodeObj?.materials?.items || [];
      for (const group of decodeVpa(tag, b.subarray(i + 8, i + 8 + size))) {
        const mat = mats[group.material] || null;
        groups.push({
          node,
          nodeName: nodeObj?.name || `node_${node}`,
          tag,
          materialName: mat?.name || null,
          diffuseTexture: mat?.diffuseTexture || null,
          ...group,
        });
      }
    } else if (tag.startsWith('VP')) {
      unsupported.push({node, tag, offset: i, size});
    }
    i += size + 8;
  }
  return {scene, groups, unsupported};
}

export function* objLines(groups) {
  let start = 1;
  for (const [k, {node, material, nv, ni, vertices: v, faces: f}] of groups.entries()) {
    yield 'o node_' + node + '_part_' + k + '_mat_' + material + '\n';
    for (let i = 0; i < nv; i++) {
      const float = j => v.readFloatLE(i * 40 + j);
      yield 'v ' + [float(0), float(4), float(8)].join(' ') + '\nvt ' + float(12) + ' ' + (1 - float(16)) + '\n';
    }
    for (let i = 0; i < ni; i += 3) {
      const tri = [0, 1, 2].map(j => start + f.readUInt16LE(2 * (i + j)));
      yield 'f ' + tri.map(j => j + '/' + j).join(' ') + '\n';
    }
    start += nv;
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [file, out] = process.argv.slice(2);
  if (!file || !out) throw new Error('node tools/it3-obj.mjs model.it3 new-directory');
  const {scene, groups, unsupported} = inspectMeshes(fs.readFileSync(file));
  check(groups.length, 'No VPA5/7/8 meshes found');
  fs.mkdirSync(out);
  const fd = fs.openSync(join(out, 'local.obj'), 'wx');
  try {
    let text = '';
    for (const part of objLines(groups)) {
      text += part;
      if (text.length > 65536) {
        fs.writeFileSync(fd, text);
        text = '';
      }
    }
    fs.writeFileSync(fd, text);
  } finally {
    fs.closeSync(fd);
  }
  const tex = renderIt3TexturesToPng(scene);
  for (const t of tex) fs.writeFileSync(join(out, t.fileName), t.png, {flag: 'wx'});
  const report = {
    space: 'node-local',
    nodes: scene.nodes.map(({meshes, ...rest}) => ({
      ...rest,
      meshes: meshes.map(({groups: _g, ...m}) => m),
    })),
    unsupported,
    groups: groups.map(({vertices, faces, ...meta}) => meta),
    textures: tex.map(({png, ...meta}) => meta),
  };
  fs.writeFileSync(join(out, 'metadata.json'), JSON.stringify(report, null, 2));
  console.log({
    groups: groups.length,
    triangles: groups.reduce((sum, g) => sum + g.ni / 3, 0),
    textures: tex.length,
    unsupported,
  });
}
