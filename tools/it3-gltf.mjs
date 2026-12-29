import {parseIt3, renderIt3TexturesToPng} from './it3.mjs';
import {itpToRgba, parseItp} from './itp.mjs';

function check(ok, msg) {
  if (!ok) throw new Error(msg);
}

function isIdentityMatrix(m) {
  const id = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
  for (let i = 0; i < 16; i++) {
    if (Math.abs((m[i] ?? 0) - id[i]) > 1e-5) return false;
  }
  return true;
}

// Column-major 4x4 matrix multiplication: out = a * b.
function mulMat4(a, b) {
  const out = new Array(16);
  for (let col = 0; col < 4; col++) {
    for (let row = 0; row < 4; row++) {
      out[col * 4 + row] =
        a[0 * 4 + row] * b[col * 4 + 0] +
        a[1 * 4 + row] * b[col * 4 + 1] +
        a[2 * 4 + row] * b[col * 4 + 2] +
        a[3 * 4 + row] * b[col * 4 + 3];
    }
  }
  return out;
}

function transformPoint(m, x, y, z) {
  return [
    m[0] * x + m[4] * y + m[8] * z + m[12],
    m[1] * x + m[5] * y + m[9] * z + m[13],
    m[2] * x + m[6] * y + m[10] * z + m[14],
  ];
}

// Inverse-transpose of upper 3x3 for normal transformation.
function normalMatrix3(m) {
  const a00 = m[0], a01 = m[4], a02 = m[8];
  const a10 = m[1], a11 = m[5], a12 = m[9];
  const a20 = m[2], a21 = m[6], a22 = m[10];
  const c00 = a11 * a22 - a12 * a21;
  const c01 = -(a10 * a22 - a12 * a20);
  const c02 = a10 * a21 - a11 * a20;
  const det = a00 * c00 + a01 * c01 + a02 * c02;
  if (!Number.isFinite(det) || Math.abs(det) < 1e-10) {
    return [1, 0, 0, 0, 1, 0, 0, 0, 1];
  }
  const inv = 1 / det;
  // Transpose of inverse = cofactor / det (stored row-major for direct dot products).
  return [
    c00 * inv,
    c01 * inv,
    c02 * inv,
    (-(a01 * a22 - a02 * a21)) * inv,
    (a00 * a22 - a02 * a20) * inv,
    (-(a00 * a21 - a01 * a20)) * inv,
    (a01 * a12 - a02 * a11) * inv,
    (-(a00 * a12 - a02 * a10)) * inv,
    (a00 * a11 - a01 * a10) * inv,
  ];
}

function transformNormal(nm, x, y, z) {
  const nx = nm[0] * x + nm[1] * y + nm[2] * z;
  const ny = nm[3] * x + nm[4] * y + nm[5] * z;
  const nz = nm[6] * x + nm[7] * y + nm[8] * z;
  const len = Math.hypot(nx, ny, nz);
  if (len < 1e-8) return [0, 1, 0];
  return [nx / len, ny / len, nz / len];
}

export function computeWorldMatrices(nodes) {
  const cache = new Array(nodes.length).fill(null);
  const visiting = new Set();
  function get(idx) {
    if (cache[idx]) return cache[idx];
    const node = nodes[idx];
    if (!node) return [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
    if (node.parentIndex === null || node.parentIndex === undefined || visiting.has(idx)) {
      cache[idx] = node.matrix4x4.slice();
      return cache[idx];
    }
    visiting.add(idx);
    const parentWorld = get(node.parentIndex);
    visiting.delete(idx);
    cache[idx] = mulMat4(parentWorld, node.matrix4x4);
    return cache[idx];
  }
  for (let i = 0; i < nodes.length; i++) get(i);
  return cache;
}

function detectAlphaMode(itp) {
  const rgba = itpToRgba(itp);
  let hasZero = false;
  let hasPartial = false;
  for (let i = 3; i < rgba.length; i += 4) {
    const a = rgba[i];
    if (a === 0) hasZero = true;
    else if (a < 255) {
      hasPartial = true;
      break;
    }
  }
  if (hasPartial) return 'BLEND';
  if (hasZero) return 'MASK';
  return 'OPAQUE';
}

function pad4(buf, padByte = 0) {
  const rem = buf.length % 4;
  if (rem === 0) return buf;
  return Buffer.concat([buf, Buffer.alloc(4 - rem, padByte)]);
}

const COLLISION_NODE_NAMES = new Set(['CA', 'CS', 'ROOTCA', 'ROOTCS']);

export function isCollisionNode(node, nodes) {
  if (!node) return false;
  if (node.rty2 && node.rty2.materialVariant === 8) return true;
  let cur = node;
  const visited = new Set();
  while (cur && !visited.has(cur.index)) {
    visited.add(cur.index);
    const upper = (cur.name || '').toUpperCase();
    if (COLLISION_NODE_NAMES.has(upper)) return true;
    cur = cur.parentIndex !== null && cur.parentIndex !== undefined ? nodes[cur.parentIndex] : null;
  }
  return false;
}

function mat3ToQuat(m00, m01, m02, m10, m11, m12, m20, m21, m22) {
  const trace = m00 + m11 + m22;
  let qx, qy, qz, qw;
  if (trace > 0) {
    const s = 0.5 / Math.sqrt(trace + 1.0);
    qw = 0.25 / s;
    qx = (m21 - m12) * s;
    qy = (m02 - m20) * s;
    qz = (m10 - m01) * s;
  } else if (m00 > m11 && m00 > m22) {
    const s = 2.0 * Math.sqrt(Math.max(1e-12, 1.0 + m00 - m11 - m22));
    qw = (m21 - m12) / s;
    qx = 0.25 * s;
    qy = (m01 + m10) / s;
    qz = (m02 + m20) / s;
  } else if (m11 > m22) {
    const s = 2.0 * Math.sqrt(Math.max(1e-12, 1.0 + m11 - m00 - m22));
    qw = (m02 - m20) / s;
    qx = (m01 + m10) / s;
    qy = 0.25 * s;
    qz = (m12 + m21) / s;
  } else {
    const s = 2.0 * Math.sqrt(Math.max(1e-12, 1.0 + m22 - m00 - m11));
    qw = (m10 - m01) / s;
    qx = (m02 + m20) / s;
    qy = (m12 + m21) / s;
    qz = 0.25 * s;
  }
  const len = Math.hypot(qx, qy, qz, qw) || 1;
  return [qx / len, qy / len, qz / len, qw / len];
}

function decomposeMat4ToTrs(m) {
  const tx = m[12], ty = m[13], tz = m[14];
  let sx = Math.hypot(m[0], m[1], m[2]);
  let sy = Math.hypot(m[4], m[5], m[6]);
  let sz = Math.hypot(m[8], m[9], m[10]);
  const det =
    m[0] * (m[5] * m[10] - m[6] * m[9]) -
    m[4] * (m[1] * m[10] - m[2] * m[9]) +
    m[8] * (m[1] * m[6] - m[2] * m[5]);
  if (det < 0) sx = -sx;
  const invSx = Math.abs(sx) > 1e-8 ? 1 / sx : 0;
  const invSy = Math.abs(sy) > 1e-8 ? 1 / sy : 0;
  const invSz = Math.abs(sz) > 1e-8 ? 1 / sz : 0;
  const rot = mat3ToQuat(
    m[0] * invSx, m[4] * invSy, m[8] * invSz,
    m[1] * invSx, m[5] * invSy, m[9] * invSz,
    m[2] * invSx, m[6] * invSy, m[10] * invSz
  );
  return {
    translation: [tx, ty, tz],
    rotation: rot,
    scale: [sx || 1, sy || 1, sz || 1],
  };
}

function sanitizeMtlName(name, fallback) {
  const cleaned = (name || fallback).replace(/[^a-zA-Z0-9._-]/g, '_');
  return cleaned || fallback;
}

// Build glTF 2.0 document + binary buffer (+ optional embedded PNGs for GLB).
export function buildIt3Gltf(
  it3OrBuf,
  {
    embedImages = false,
    textureDir = 'textures',
    binUri = 'scene.bin',
    excludeCollisionNodes = false,
    includeSkins = true,
    includeAnimations = true,
    fps = 30,
  } = {}
) {
  const it3 = Buffer.isBuffer(it3OrBuf)
    ? parseIt3(it3OrBuf, {decodeMeshes: true, decodeMaterials: true, decodeTextures: true, decodeBones: true, decodeAnimations: true})
    : it3OrBuf;
  check(it3 && it3.format === 'falcom-it3-scene', '需要有效的已解析 IT3 对象或缓冲区');

  const binChunks = [];
  let binOffset = 0;
  const bufferViews = [];
  const accessors = [];

  function appendBufferView(buf, target = undefined) {
    const padLen = (4 - (binOffset % 4)) % 4;
    if (padLen > 0) {
      binChunks.push(Buffer.alloc(padLen));
      binOffset += padLen;
    }
    const viewIndex = bufferViews.length;
    const view = {buffer: 0, byteOffset: binOffset, byteLength: buf.length};
    if (target !== undefined) view.target = target;
    bufferViews.push(view);
    binChunks.push(buf);
    binOffset += buf.length;
    return viewIndex;
  }

  // Prepare textures + alpha modes.
  const renderedTextures = renderIt3TexturesToPng(it3);
  const texByName = new Map();
  const images = [];
  const gltfTextures = [];
  const alphaModeByTex = [];

  for (let i = 0; i < renderedTextures.length; i++) {
    const rt = renderedTextures[i];
    const srcTex = it3.textures[i];
    const parsedItp = srcTex.itp || parseItp(srcTex.itpBytes);
    alphaModeByTex.push(detectAlphaMode(parsedItp));

    if (embedImages) {
      const bv = appendBufferView(rt.png);
      images.push({name: rt.name || `tex_${i}`, mimeType: 'image/png', bufferView: bv});
    } else {
      const uri = textureDir ? `${textureDir}/${rt.fileName}` : rt.fileName;
      images.push({name: rt.name || `tex_${i}`, uri});
    }
    gltfTextures.push({sampler: 0, source: i, name: rt.name || `tex_${i}`});

    const key = (rt.name || '').toLowerCase();
    if (key && !texByName.has(key)) texByName.set(key, i);
  }

  // Deduplicate materials by (materialName, diffuseTextureIndex).
  const materials = [];
  const matCache = new Map();
  function getOrCreateMaterial(matInfo, fallbackName) {
    const name = matInfo?.name || fallbackName;
    const texName = (matInfo?.diffuseTexture || '').toLowerCase();
    const texIdx = texName && texByName.has(texName) ? texByName.get(texName) : -1;
    const cacheKey = `${name}|${texIdx}`;
    if (matCache.has(cacheKey)) return matCache.get(cacheKey);

    const mat = {
      name,
      pbrMetallicRoughness: {
        baseColorFactor: [1, 1, 1, 1],
        metallicFactor: 0,
        roughnessFactor: 1,
      },
      doubleSided: true,
    };
    if (texIdx >= 0) {
      mat.pbrMetallicRoughness.baseColorTexture = {index: texIdx};
      const alphaMode = alphaModeByTex[texIdx];
      if (alphaMode === 'MASK') {
        mat.alphaMode = 'MASK';
        mat.alphaCutoff = 0.5;
      } else if (alphaMode === 'BLEND') {
        mat.alphaMode = 'BLEND';
      }
    }
    const idx = materials.length;
    materials.push(mat);
    matCache.set(cacheKey, idx);
    return idx;
  }

  const meshes = [];
  const gltfNodes = [];
  const skins = [];
  const animChannels = [];
  const animSamplers = [];
  const materialAnimations = [];
  const animatedNodeIndices = new Set();
  let primitiveCount = 0;
  let triangleCount = 0;
  let vertexCount = 0;
  let skippedCollisionNodes = 0;

  // Map node names -> node indices for BON3 joint lookup.
  const nodeIndexByName = new Map();
  for (const n of it3.nodes) {
    if (n.name && !nodeIndexByName.has(n.name)) nodeIndexByName.set(n.name, n.index);
  }

  // Pre-scan which nodes will be targeted by glTF animations (must use TRS, not matrix).
  if (includeAnimations) {
    for (const node of it3.nodes) {
      if (excludeCollisionNodes && isCollisionNode(node, it3.nodes)) continue;
      for (const anim of node.animationData || []) {
        const t = anim.tracks || {};
        if (t.translation?.length || t.rotation?.length || t.scale?.length) {
          animatedNodeIndices.add(node.index);
          break;
        }
      }
    }
  }

  for (const node of it3.nodes) {
    const isCol = excludeCollisionNodes && isCollisionNode(node, it3.nodes);
    if (isCol) skippedCollisionNodes++;

    const gNode = {name: node.name || `node_${node.index}`};
    if (node.childIndices && node.childIndices.length > 0) {
      gNode.children = node.childIndices.slice();
    }
    if (animatedNodeIndices.has(node.index)) {
      const trs = decomposeMat4ToTrs(node.matrix4x4 || [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
      gNode.translation = trs.translation;
      gNode.rotation = trs.rotation;
      gNode.scale = trs.scale;
    } else if (node.matrix4x4 && !isIdentityMatrix(node.matrix4x4)) {
      gNode.matrix = node.matrix4x4.slice();
    }

    // Build optional glTF skin from BON3 chunk if this node is skinned.
    let skinIndex = null;
    let skinBoneCount = 0;
    if (!isCol && includeSkins && node.bones && node.bones.bones && node.bones.bones.length > 0) {
      const jointIndices = [];
      const ibmBuf = Buffer.allocUnsafe(node.bones.bones.length * 64);
      let validJoints = 0;
      for (let b = 0; b < node.bones.bones.length; b++) {
        const bone = node.bones.bones[b];
        const jIdx = nodeIndexByName.get(bone.name);
        if (jIdx !== undefined) validJoints++;
        jointIndices.push(jIdx !== undefined ? jIdx : node.index);
        for (let k = 0; k < 16; k++) {
          ibmBuf.writeFloatLE(bone.inverseBindMatrix[k] ?? (k % 5 === 0 ? 1 : 0), b * 64 + k * 4);
        }
      }
      if (validJoints > 0) {
        const ibmBv = appendBufferView(ibmBuf);
        const ibmAcc = accessors.length;
        accessors.push({
          bufferView: ibmBv,
          componentType: 5126,
          count: jointIndices.length,
          type: 'MAT4',
        });
        skinIndex = skins.length;
        skinBoneCount = jointIndices.length;
        skins.push({
          name: `${node.name || `node_${node.index}`}_skin`,
          inverseBindMatrices: ibmAcc,
          joints: jointIndices,
        });
      }
    }

    const primitives = [];
    const nodeMats = node.materials?.items || [];

    if (!isCol) {
      for (const meshEntry of node.meshes) {
        const groups = meshEntry.groups || [];
        for (const g of groups) {
          const nv = g.nv;
          const ni = g.ni;
          if (nv === 0 || ni === 0) continue;

          const posBuf = Buffer.allocUnsafe(nv * 12);
          const normBuf = Buffer.allocUnsafe(nv * 12);
          const uvBuf = Buffer.allocUnsafe(nv * 8);
          const colBuf = Buffer.allocUnsafe(nv * 4);
          const hasSkin = skinIndex !== null && skinBoneCount > 0;
          const jointsBuf = hasSkin ? Buffer.allocUnsafe(nv * 4) : null;
          const weightsBuf = hasSkin ? Buffer.allocUnsafe(nv * 16) : null;
          const palette = hasSkin ? [0, ...(g.bonePalette || [])] : null;

          let minX = Infinity, minY = Infinity, minZ = Infinity;
          let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;

          for (let i = 0; i < nv; i++) {
            const o = i * 40;
            const x = g.vertices.readFloatLE(o);
            const y = g.vertices.readFloatLE(o + 4);
            const z = g.vertices.readFloatLE(o + 8);
            posBuf.writeFloatLE(x, i * 12);
            posBuf.writeFloatLE(y, i * 12 + 4);
            posBuf.writeFloatLE(z, i * 12 + 8);
            if (x < minX) minX = x;
            if (y < minY) minY = y;
            if (z < minZ) minZ = z;
            if (x > maxX) maxX = x;
            if (y > maxY) maxY = y;
            if (z > maxZ) maxZ = z;

            uvBuf.writeFloatLE(g.vertices.readFloatLE(o + 12), i * 8);
            uvBuf.writeFloatLE(g.vertices.readFloatLE(o + 16), i * 8 + 4);

            colBuf[i * 4] = g.vertices[o + 20];
            colBuf[i * 4 + 1] = g.vertices[o + 21];
            colBuf[i * 4 + 2] = g.vertices[o + 22];
            colBuf[i * 4 + 3] = g.vertices[o + 23];

            if (hasSkin) {
              let wSum = 0;
              const ws = [0, 0, 0, 0];
              const js = [0, 0, 0, 0];
              for (let k = 0; k < 4; k++) {
                const rawIdx = g.vertices[o + 28 + k];
                const rawW = Math.abs(g.vertices.readInt8(o + 32 + k)) / 128;
                const mapped = rawIdx < palette.length ? Math.floor(palette[rawIdx] / 3) : 0;
                js[k] = mapped >= 0 && mapped < skinBoneCount ? mapped : 0;
                ws[k] = rawW;
                wSum += rawW;
              }
              if (wSum > 1e-6) {
                for (let k = 0; k < 4; k++) ws[k] /= wSum;
              } else {
                ws[0] = 1;
              }
              for (let k = 0; k < 4; k++) {
                jointsBuf[i * 4 + k] = js[k] & 0xff;
                weightsBuf.writeFloatLE(ws[k], i * 16 + k * 4);
              }
            }

            let nx = g.vertices.readInt8(o + 36) / 127;
            let ny = g.vertices.readInt8(o + 37) / 127;
            let nz = g.vertices.readInt8(o + 38) / 127;
            const len = Math.hypot(nx, ny, nz);
            if (len < 1e-5) {
              nx = 0;
              ny = 1;
              nz = 0;
            } else {
              nx /= len;
              ny /= len;
              nz /= len;
            }
            normBuf.writeFloatLE(nx, i * 12);
            normBuf.writeFloatLE(ny, i * 12 + 4);
            normBuf.writeFloatLE(nz, i * 12 + 8);
          }

          const idxBuf = Buffer.from(g.faces);
          const posBv = appendBufferView(posBuf, 34962);
          const normBv = appendBufferView(normBuf, 34962);
          const uvBv = appendBufferView(uvBuf, 34962);
          const colBv = appendBufferView(colBuf, 34962);
          const idxBv = appendBufferView(idxBuf, 34963);

          const posAcc = accessors.length;
          accessors.push({
            bufferView: posBv,
            componentType: 5126,
            count: nv,
            type: 'VEC3',
            min: [minX, minY, minZ],
            max: [maxX, maxY, maxZ],
          });
          const normAcc = accessors.length;
          accessors.push({bufferView: normBv, componentType: 5126, count: nv, type: 'VEC3'});
          const uvAcc = accessors.length;
          accessors.push({bufferView: uvBv, componentType: 5126, count: nv, type: 'VEC2'});
          const colAcc = accessors.length;
          accessors.push({bufferView: colBv, componentType: 5121, count: nv, type: 'VEC4', normalized: true});
          const idxAcc = accessors.length;
          accessors.push({bufferView: idxBv, componentType: 5123, count: ni, type: 'SCALAR'});

          const attrs = {
            POSITION: posAcc,
            NORMAL: normAcc,
            TEXCOORD_0: uvAcc,
            COLOR_0: colAcc,
          };

          if (hasSkin) {
            const jBv = appendBufferView(jointsBuf, 34962);
            const wBv = appendBufferView(weightsBuf, 34962);
            const jAcc = accessors.length;
            accessors.push({bufferView: jBv, componentType: 5121, count: nv, type: 'VEC4'});
            const wAcc = accessors.length;
            accessors.push({bufferView: wBv, componentType: 5126, count: nv, type: 'VEC4'});
            attrs.JOINTS_0 = jAcc;
            attrs.WEIGHTS_0 = wAcc;
          }

          const matInfo = nodeMats[g.material] || null;
          const matIdx = getOrCreateMaterial(matInfo, `mat_${node.index}_${g.material}`);

          primitives.push({
            attributes: attrs,
            indices: idxAcc,
            material: matIdx,
            mode: 4,
          });
          primitiveCount++;
          vertexCount += nv;
          triangleCount += ni / 3;
        }
      }
    }

    if (primitives.length > 0) {
      gNode.mesh = meshes.length;
      if (skinIndex !== null) gNode.skin = skinIndex;
      meshes.push({name: node.name || `mesh_${node.index}`, primitives});
    }
    gltfNodes.push(gNode);

    // Emit glTF animation channels for this node's first valid KAN4/KANT/KAN6/KNT3 track set.
    if (!isCol && includeAnimations && node.animationData && node.animationData.length > 0) {
      const anim = node.animationData[0];
      const addTrack = (keys, path, isQuat) => {
        if (!keys || keys.length === 0) return;
        // Deduplicate & sort strictly ascending by tick for glTF 2.0 compliance.
        const sorted = keys.slice().sort((a, b) => a.tick - b.tick);
        const dedup = [];
        for (const k of sorted) {
          if (dedup.length === 0 || k.tick > dedup[dedup.length - 1].tick) dedup.push(k);
          else dedup[dedup.length - 1] = k;
        }
        const n = dedup.length;
        const timeBuf = Buffer.allocUnsafe(n * 4);
        const valStride = isQuat ? 16 : 12;
        const valBuf = Buffer.allocUnsafe(n * valStride);
        let minT = Infinity, maxT = -Infinity;
        for (let i = 0; i < n; i++) {
          const t = dedup[i].tick / fps;
          timeBuf.writeFloatLE(t, i * 4);
          if (t < minT) minT = t;
          if (t > maxT) maxT = t;
          const v = dedup[i].value;
          if (isQuat) {
            const len = Math.hypot(v[0], v[1], v[2], v[3]);
            const q = len > 1e-6 ? [v[0] / len, v[1] / len, v[2] / len, v[3] / len] : [0, 0, 0, 1];
            valBuf.writeFloatLE(q[0], i * 16);
            valBuf.writeFloatLE(q[1], i * 16 + 4);
            valBuf.writeFloatLE(q[2], i * 16 + 8);
            valBuf.writeFloatLE(q[3], i * 16 + 12);
          } else {
            valBuf.writeFloatLE(v[0], i * 12);
            valBuf.writeFloatLE(v[1], i * 12 + 4);
            valBuf.writeFloatLE(v[2], i * 12 + 8);
          }
        }
        const timeBv = appendBufferView(timeBuf);
        const valBv = appendBufferView(valBuf);
        const timeAcc = accessors.length;
        accessors.push({
          bufferView: timeBv,
          componentType: 5126,
          count: n,
          type: 'SCALAR',
          min: [minT],
          max: [maxT],
        });
        const valAcc = accessors.length;
        accessors.push({
          bufferView: valBv,
          componentType: 5126,
          count: n,
          type: isQuat ? 'VEC4' : 'VEC3',
        });
        const samplerIndex = animSamplers.length;
        animSamplers.push({input: timeAcc, output: valAcc, interpolation: 'LINEAR'});
        animChannels.push({sampler: samplerIndex, target: {node: node.index, path}});
      };
      addTrack(anim.tracks?.translation, 'translation', false);
      addTrack(anim.tracks?.rotation, 'rotation', true);
      addTrack(anim.tracks?.scale, 'scale', false);
    }

    if (!isCol && includeAnimations && node.materialAnimations && node.materialAnimations.length > 0) {
      materialAnimations.push({
        nodeIndex: node.index,
        nodeName: node.name,
        tracks: node.materialAnimations,
      });
    }
  }

  const bin = Buffer.concat(binChunks);
  const gltf = {
    asset: {version: '2.0', generator: 'Trails3rd-Evo-IT3-Exporter'},
    scene: 0,
    scenes: [{name: 'Scene', nodes: it3.rootNodeIndices || []}],
    nodes: gltfNodes,
  };
  if (meshes.length > 0) gltf.meshes = meshes;
  if (skins.length > 0) gltf.skins = skins;
  if (animChannels.length > 0) {
    gltf.animations = [{name: 'Default', channels: animChannels, samplers: animSamplers}];
  }
  if (materialAnimations.length > 0) {
    gltf.extras = {materialAnimations};
  }
  if (materials.length > 0) gltf.materials = materials;
  if (gltfTextures.length > 0) {
    gltf.textures = gltfTextures;
    gltf.images = images;
    gltf.samplers = [{magFilter: 9729, minFilter: 9987, wrapS: 10497, wrapT: 10497}];
  }
  if (accessors.length > 0) gltf.accessors = accessors;
  if (bufferViews.length > 0) gltf.bufferViews = bufferViews;
  if (bin.length > 0) {
    gltf.buffers = [embedImages ? {byteLength: bin.length} : {uri: binUri, byteLength: bin.length}];
  }

  return {
    gltf,
    bin,
    textures: renderedTextures,
    stats: {
      nodeCount: gltfNodes.length,
      meshCount: meshes.length,
      primitiveCount,
      materialCount: materials.length,
      textureCount: renderedTextures.length,
      skinCount: skins.length,
      animationChannelCount: animChannels.length,
      materialAnimationCount: materialAnimations.length,
      skippedCollisionNodes,
      vertexCount,
      triangleCount,
      binBytes: bin.length,
    },
  };
}

// Pack a self-contained binary glTF 2.0 (.glb) buffer with embedded PNG textures.
export function buildIt3Glb(it3OrBuf, options = {}) {
  const {gltf, bin, stats} = buildIt3Gltf(it3OrBuf, {...options, embedImages: true});
  const jsonBytes = pad4(Buffer.from(JSON.stringify(gltf), 'utf8'), 0x20);
  const binBytes = bin.length > 0 ? pad4(bin, 0x00) : Buffer.alloc(0);
  const hasBin = binBytes.length > 0;
  const totalLen = 12 + 8 + jsonBytes.length + (hasBin ? 8 + binBytes.length : 0);

  const out = Buffer.allocUnsafe(totalLen);
  out.writeUInt32LE(0x46546c67, 0); // 'glTF'
  out.writeUInt32LE(2, 4);
  out.writeUInt32LE(totalLen, 8);

  let pos = 12;
  out.writeUInt32LE(jsonBytes.length, pos);
  out.writeUInt32LE(0x4e4f534a, pos + 4); // 'JSON'
  jsonBytes.copy(out, pos + 8);
  pos += 8 + jsonBytes.length;

  if (hasBin) {
    out.writeUInt32LE(binBytes.length, pos);
    out.writeUInt32LE(0x004e4942, pos + 4); // 'BIN\0'
    binBytes.copy(out, pos + 8);
  }
  return {glb: out, stats};
}

// Export world-space transformed Wavefront .obj + .mtl bound to TEXI PNGs.
export function buildIt3ObjMtl(it3OrBuf, {mtlFileName = 'scene.mtl', textureDir = 'textures', bakeWorld = true} = {}) {
  const it3 = Buffer.isBuffer(it3OrBuf)
    ? parseIt3(it3OrBuf, {decodeMeshes: true, decodeMaterials: true, decodeTextures: true})
    : it3OrBuf;
  const renderedTextures = renderIt3TexturesToPng(it3);
  const texFileByName = new Map();
  for (const rt of renderedTextures) {
    const key = (rt.name || '').toLowerCase();
    if (key && !texFileByName.has(key)) texFileByName.set(key, rt.fileName);
  }

  const worldMats = bakeWorld ? computeWorldMatrices(it3.nodes) : null;
  const mtlLines = ['# Trails in the Sky 3rd Evolution IT3 Materials'];
  const mtlMap = new Map();
  const objChunks = [`# Trails in the Sky 3rd Evolution IT3 (${bakeWorld ? 'world-space' : 'node-local'})`, `mtllib ${mtlFileName}`];

  function getMtlKey(matInfo, nodeIndex, matIndex) {
    const rawName = matInfo?.name || `mat_${nodeIndex}_${matIndex}`;
    const texKey = (matInfo?.diffuseTexture || '').toLowerCase();
    const texFile = texKey ? texFileByName.get(texKey) || null : null;
    const dedup = `${rawName}|${texFile || ''}`;
    if (mtlMap.has(dedup)) return mtlMap.get(dedup);
    const mtlName = sanitizeMtlName(`${rawName}_${mtlMap.size}`, `mat_${mtlMap.size}`);
    mtlMap.set(dedup, mtlName);
    mtlLines.push(`newmtl ${mtlName}`, 'Ka 1.0 1.0 1.0', 'Kd 1.0 1.0 1.0', 'Ks 0.0 0.0 0.0', 'd 1.0', 'illum 1');
    if (texFile) {
      const ref = textureDir ? `${textureDir}/${texFile}` : texFile;
      mtlLines.push(`map_Kd ${ref}`);
    }
    mtlLines.push('');
    return mtlName;
  }

  let vertBase = 1;
  let totalVertices = 0;
  let totalTriangles = 0;
  let groupCount = 0;

  for (const node of it3.nodes) {
    const wm = bakeWorld ? worldMats[node.index] : null;
    const nm = bakeWorld ? normalMatrix3(wm) : null;
    const nodeMats = node.materials?.items || [];
    const safeNode = sanitizeMtlName(node.name, `node_${node.index}`);

    for (const meshEntry of node.meshes) {
      for (const g of meshEntry.groups || []) {
        if (g.nv === 0 || g.ni === 0) continue;
        const matInfo = nodeMats[g.material] || null;
        const mtlName = getMtlKey(matInfo, node.index, g.material);
        objChunks.push(`o ${safeNode}_part_${groupCount}`);
        objChunks.push(`usemtl ${mtlName}`);

        for (let i = 0; i < g.nv; i++) {
          const o = i * 40;
          let x = g.vertices.readFloatLE(o);
          let y = g.vertices.readFloatLE(o + 4);
          let z = g.vertices.readFloatLE(o + 8);
          if (wm) [x, y, z] = transformPoint(wm, x, y, z);

          const u = g.vertices.readFloatLE(o + 12);
          const v = 1 - g.vertices.readFloatLE(o + 16);

          let nx = g.vertices.readInt8(o + 36) / 127;
          let ny = g.vertices.readInt8(o + 37) / 127;
          let nz = g.vertices.readInt8(o + 38) / 127;
          if (nm) [nx, ny, nz] = transformNormal(nm, nx, ny, nz);
          else {
            const len = Math.hypot(nx, ny, nz);
            if (len < 1e-5) [nx, ny, nz] = [0, 1, 0];
            else [nx, ny, nz] = [nx / len, ny / len, nz / len];
          }

          objChunks.push(
            `v ${x.toFixed(6)} ${y.toFixed(6)} ${z.toFixed(6)}`,
            `vt ${u.toFixed(6)} ${v.toFixed(6)}`,
            `vn ${nx.toFixed(6)} ${ny.toFixed(6)} ${nz.toFixed(6)}`
          );
        }

        for (let i = 0; i < g.ni; i += 3) {
          const a = vertBase + g.faces.readUInt16LE(i * 2);
          const b = vertBase + g.faces.readUInt16LE((i + 1) * 2);
          const c = vertBase + g.faces.readUInt16LE((i + 2) * 2);
          objChunks.push(`f ${a}/${a}/${a} ${b}/${b}/${b} ${c}/${c}/${c}`);
        }
        vertBase += g.nv;
        totalVertices += g.nv;
        totalTriangles += g.ni / 3;
        groupCount++;
      }
    }
  }

  return {
    obj: objChunks.join('\n') + '\n',
    mtl: mtlLines.join('\n') + '\n',
    textures: renderedTextures,
    stats: {
      groupCount,
      materialCount: mtlMap.size,
      textureCount: renderedTextures.length,
      vertexCount: totalVertices,
      triangleCount: totalTriangles,
    },
  };
}
