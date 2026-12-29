import {freadp, readMeshStream} from './falcom-compress.mjs';
import {inspectItpHeader, itpToPng, parseItp} from './itp.mjs';

function check(ok, message) {
  if (!ok) throw new Error(message);
}

function readFixedString(buf, offset, maxLen) {
  const slice = buf.subarray(offset, offset + maxLen);
  const nul = slice.indexOf(0);
  const raw = slice.subarray(0, nul >= 0 ? nul : maxLen);
  try {
    return new TextDecoder('utf-8', {fatal: true}).decode(raw);
  } catch {
    return new TextDecoder('shift_jis', {fatal: false}).decode(raw);
  }
}

function round6(n) {
  return Number.isFinite(n) ? Number(n.toFixed(6)) : n;
}

function readFloatArray(buf, offset, count) {
  const out = new Array(count);
  for (let i = 0; i < count; i++) out[i] = round6(buf.readFloatLE(offset + i * 4));
  return out;
}

function readSegmentedMeshStream(buf, startPos, byteLen, segmented = true) {
  check(byteLen >= 0 && byteLen <= 64 * 1024 * 1024, `IT3 网格流长度越界: ${byteLen}`);
  if (byteLen === 0) return {bytesRead: 0, data: Buffer.alloc(0)};
  let pos = startPos;
  let rem = byteLen;
  const parts = [];
  while (rem > 0) {
    const chunkLen = segmented ? Math.min(rem, 0x40000) : rem;
    const {bytesRead, data} = readMeshStream(buf, pos, chunkLen);
    parts.push(data);
    pos += bytesRead;
    rem -= chunkLen;
  }
  return {
    bytesRead: pos - startPos,
    data: parts.length === 1 ? parts[0] : Buffer.concat(parts),
  };
}

// Parse MAT4 chunk (count + compressed count * 0x180 material records).
export function parseMat4Chunk(payload) {
  check(payload.length >= 4, 'IT3 MAT4 块过短');
  const count = payload.readUInt32LE(0);
  if (count === 0) return {count: 0, byteLength: payload.length, items: []};
  const expected = count * 0x180;
  const {bytesRead, data} = readSegmentedMeshStream(payload, 4, expected, true);
  check(4 + bytesRead === payload.length, `IT3 MAT4 存在尾部多余字节: ${payload.length - 4 - bytesRead}`);

  const items = [];
  for (let i = 0; i < count; i++) {
    const o = i * 0x180;
    const name = readFixedString(data, o, 64);
    const textures = [
      readFixedString(data, o + 64, 64),
      readFixedString(data, o + 128, 64),
      readFixedString(data, o + 192, 64),
      readFixedString(data, o + 256, 64),
    ];
    const params = readFloatArray(data, o + 320, 12);
    const tail = {
      f0: round6(data.readFloatLE(o + 368)),
      u1: data.readUInt32LE(o + 372),
      f2: round6(data.readFloatLE(o + 376)),
      u3: data.readUInt32LE(o + 380),
    };
    items.push({
      index: i,
      name,
      textures,
      diffuseTexture: textures[0] || null,
      params,
      tail,
    });
  }
  return {count, byteLength: payload.length, items};
}

// Decode VPA5 / VPA7 / VPA8 compressed 3D mesh chunk into submesh groups.
// Vertex stride is always 40 bytes:
//   0..11  POSITION (3x f32LE)
//  12..19  TEXCOORD_0 (2x f32LE, top-left origin)
//  20..23  COLOR_0 (4x u8)
//  24..27  COLOR_1 (4x u8)
//  28..31  BLENDINDICES (4x u8)
//  32..35  BLENDWEIGHT (4x i8, signed weight / 128)
//  36..39  NORMAL (4x i8, signed normal / 127)
export function decodeVpaChunk(kind, payload) {
  const v8 = kind === 'VPA8';
  check(v8 || kind === 'VPA7' || kind === 'VPA5', `不支持的网格块格式: ${kind}`);

  let pos = 0;
  function take(n) {
    check(n >= 0 && pos + n <= payload.length, `${kind} 数据截断`);
    const slice = payload.subarray(pos, pos + n);
    pos += n;
    return slice;
  }
  function u32() {
    return take(4).readUInt32LE(0);
  }
  function stream(n, segmented = false) {
    const res = readSegmentedMeshStream(payload, pos, n, segmented);
    pos += res.bytesRead;
    return res.data;
  }

  const count = u32();
  const sizeVHeader = u32();
  check(count > 0 && count <= 65535, `${kind} 子网格数量异常: ${count}`);
  let sizeIHeader = v8 ? u32() : 0;

  const heads = v8 ? stream(count * 116, true) : take(count * 116);
  let totalVerts = 0;
  for (let g = 0; g < count; g++) {
    const base = g * 116 + (v8 ? 0 : 4);
    totalVerts += heads.readUInt32LE(base + 28);
  }
  // Real Evolution VPA5/VPA7 store legacy runtime stride (112) in sizeVHeader,
  // while VPA8 (and synthetic test payloads) store packed 40-byte vertex size.
  const actualVertexBytes = totalVerts * 40;
  check(
    sizeVHeader === actualVertexBytes || (!v8 && sizeVHeader === totalVerts * 112),
    `${kind} 顶点缓冲区大小不匹配: header=${sizeVHeader}, verts=${totalVerts}`
  );

  const verts = stream(actualVertexBytes, true);
  if (!v8) sizeIHeader = u32();
  check(sizeIHeader % 4 === 0, `${kind} 索引字节长度非法: ${sizeIHeader}`);
  const ih = v8 ? stream(count * 12, true) : take(count * 4);
  const indices = stream(sizeIHeader / 2, true);
  check(pos === payload.length, `${kind} 存在尾部未消费数据 (unexpected trailing data): ${payload.length - pos}`);

  let vo = 0;
  let io = 0;
  const groups = [];
  for (let g = 0; g < count; g++) {
    const base = g * 116 + (v8 ? 0 : 4);
    const primType = heads.readUInt32LE(g * 116);
    const material = heads.readUInt32LE(base + 20);
    const nv = heads.readUInt32LE(base + 28);
    const ni = ih.readUInt32LE(v8 ? g * 12 + 4 : g * 4);
    check(ni % 3 === 0 && vo + nv * 40 <= actualVertexBytes && io + ni * 2 <= indices.length, `${kind} 子网格范围越界 #${g}`);

    const vertices = verts.subarray(vo, vo + nv * 40);
    const faces = indices.subarray(io, io + ni * 2);
    for (let i = 0; i < ni; i++) {
      check(faces.readUInt16LE(i * 2) < nv, `${kind} 顶点索引越界 (index out of range)`);
    }
    for (let i = 0; i < nv; i++) {
      for (let j = 0; j < 5; j++) {
        check(Number.isFinite(vertices.readFloatLE(i * 40 + j * 4)), `${kind} 存在非法浮点坐标或 UV`);
      }
    }

    const bboxMin = readFloatArray(heads, base + 32, 3);
    const bboxMax = readFloatArray(heads, base + 44, 3);
    const center = readFloatArray(heads, base + 56, 3);
    const boneCount = heads.readUInt32LE(base + 68);
    const bonePalette = [];
    const maxBones = Math.min(boneCount, 10);
    for (let b = 0; b < maxBones; b++) {
      bonePalette.push(heads.readUInt32LE(base + 72 + b * 4));
    }

    groups.push({
      groupIndex: g,
      primType,
      material,
      nv,
      ni,
      triangles: ni / 3,
      bboxMin,
      bboxMax,
      center,
      boneCount,
      bonePalette,
      vertices,
      faces,
    });
    vo += nv * 40;
    io += ni * 2;
  }
  check(vo === actualVertexBytes && io === indices.length, `${kind} 缓冲区存在未分配数据`);
  return groups;
}

// Parse BON3 skeleton chunk: joint list, bone list, and 4x4 inverse bind matrices.
export function parseBon3Chunk(payload) {
  check(payload.length >= 72, 'IT3 BON3 块过短');
  const u0 = payload.readUInt32LE(0);
  const meshName = readFixedString(payload, 4, 64);
  const u1 = payload.readUInt32LE(68);
  let pos = 72;
  const streams = [];
  for (let i = 0; i < 3; i++) {
    const r = freadp(payload, pos);
    streams.push(r.data);
    pos += r.bytesRead;
  }
  const joints = [];
  for (let o = 0; o + 64 <= streams[0].length; o += 64) {
    const name = readFixedString(streams[0], o, 64);
    if (name) joints.push(name);
  }
  const bones = [];
  for (let o = 0; o + 64 <= streams[1].length && o + 64 <= streams[2].length; o += 64) {
    const name = readFixedString(streams[1], o, 64);
    if (!name) continue;
    const inverseBindMatrix = readFloatArray(streams[2], o, 16);
    bones.push({name, inverseBindMatrix});
  }
  return {u0, u1, meshName, joints, bones, bytesRead: pos, byteLength: payload.length};
}

// Parse KAN4 / KANT interleaved 21-byte keyframe tracks (10 sequential tracks: pos, rot, scale, ...).
export function parseKan4Chunk(tag, payload) {
  const TRACK_NAMES = ['translation', 'rotation', 'scale', 'track3', 'track4', 'track5', 'track6', 'track7', 'track8', 'track9'];
  let pos = 0;
  const tracks = {};
  for (let t = 0; t < 10 && pos + 4 <= payload.length; t++) {
    const count = payload.readUInt32LE(pos);
    pos += 4;
    if (count > 100000 || pos + count * 21 > payload.length) {
      pos -= 4;
      break;
    }
    const keys = [];
    for (let i = 0; i < count; i++) {
      const o = pos + i * 21;
      keys.push({
        tick: payload.readUInt32LE(o),
        interp: payload[o + 20],
        value: [
          round6(payload.readFloatLE(o + 4)),
          round6(payload.readFloatLE(o + 8)),
          round6(payload.readFloatLE(o + 12)),
          round6(payload.readFloatLE(o + 16)),
        ],
      });
    }
    pos += count * 21;
    if (count > 0) tracks[TRACK_NAMES[t]] = keys;
  }
  return {format: tag, tracks, bytesRead: pos, trailingBytes: payload.length - pos};
}

// Parse KAN6 / KNT3 SOA 21-byte keyframe tracks (40-byte 10x u32 count header + SOA buffers).
export function parseKan6Chunk(tag, payload) {
  const TRACK_NAMES = ['translation', 'rotation', 'scale', 'track3', 'track4', 'track5', 'track6', 'track7', 'track8', 'track9'];
  check(payload.length >= 40, `IT3 ${tag} 块过短`);
  const counts = [];
  for (let i = 0; i < 10; i++) counts.push(payload.readUInt32LE(i * 4));
  let pos = 40;
  const tracks = {};
  for (let t = 0; t < 10; t++) {
    const count = counts[t];
    if (count === 0) continue;
    if (pos + count * 21 > payload.length) break;
    const valBase = pos;
    const tickBase = valBase + count * 16;
    const flagBase = tickBase + count * 2;
    const interpBase = flagBase + count * 2;
    const keys = [];
    for (let i = 0; i < count; i++) {
      const vo = valBase + i * 16;
      keys.push({
        tick: payload.readUInt16LE(tickBase + i * 2),
        flag: payload.readUInt16LE(flagBase + i * 2),
        interp: payload[interpBase + i],
        value: [
          round6(payload.readFloatLE(vo)),
          round6(payload.readFloatLE(vo + 4)),
          round6(payload.readFloatLE(vo + 8)),
          round6(payload.readFloatLE(vo + 12)),
        ],
      });
    }
    pos += count * 21;
    tracks[TRACK_NAMES[t]] = keys;
  }
  return {format: tag, counts, tracks, bytesRead: pos, trailingBytes: payload.length - pos};
}

// Parse MAN2 material/UV animation chunk (count + freadp stream of 4x4 float matrices).
export function parseMan2Chunk(payload) {
  check(payload.length >= 4, 'IT3 MAN2 块过短');
  const count = payload.readUInt32LE(0);
  if (count === 0 || payload.length === 4) return {format: 'MAN2', count, matrices: []};
  const r = freadp(payload, 4);
  const matrices = [];
  for (let i = 0; i < count && (i + 1) * 64 <= r.data.length; i++) {
    matrices.push(readFloatArray(r.data, i * 64, 16));
  }
  return {format: 'MAN2', count, matrices, bytesRead: 4 + r.bytesRead, byteLength: payload.length};
}

// Parse GLK3 glow/alpha keyframe animation chunk (count + 4 freadp SOA streams).
export function parseGlk3Chunk(payload) {
  check(payload.length >= 4, 'IT3 GLK3 块过短');
  const count = payload.readUInt32LE(0);
  let pos = 4;
  const streams = [];
  while (pos < payload.length && streams.length < 4) {
    const r = freadp(payload, pos);
    streams.push(r.data);
    pos += r.bytesRead;
  }
  const keys = [];
  const valBuf = streams[0] || Buffer.alloc(0);
  const tickBuf = streams[1] || Buffer.alloc(0);
  const flagBuf = streams[2] || Buffer.alloc(0);
  const interpBuf = streams[3] || Buffer.alloc(0);
  for (let i = 0; i < count && (i + 1) * 16 <= valBuf.length; i++) {
    keys.push({
      tick: (i + 1) * 2 <= tickBuf.length ? tickBuf.readUInt16LE(i * 2) : i,
      flag: (i + 1) * 2 <= flagBuf.length ? flagBuf.readUInt16LE(i * 2) : 0,
      interp: i < interpBuf.length ? interpBuf[i] : 0,
      value: readFloatArray(valBuf, i * 16, 4),
    });
  }
  return {format: 'GLK3', count, keys, bytesRead: pos, byteLength: payload.length};
}

// Parse Falcom Evolution 3D scene/model/animation/texture container (.it3).
export function parseIt3(
  buf,
  {decodeTextures = false, decodeMeshes = false, decodeMaterials = false, decodeBones = false, decodeAnimations = false} = {}
) {
  check(buf.length >= 148 && buf.toString('ascii', 0, 4) === 'INFO', '未识别 IT3 文件头（首块应为 INFO）');

  const chunkCounts = {};
  const nodes = [];
  const nodesByName = new Map();
  const textures = [];
  let currentNode = null;
  let totalChunks = 0;
  let meshNodeCount = 0;
  let animationChunkCount = 0;
  let totalTriangles = 0;
  let totalVertices = 0;
  let totalSubmeshes = 0;

  let pos = 0;
  while (pos < buf.length) {
    check(pos + 8 <= buf.length, `IT3 块头截断 @${pos}`);
    const tag = buf.toString('ascii', pos, pos + 4);
    check(/^[\x20-\x7e]{4}$/.test(tag), `IT3 非法块标识 @${pos}: ${JSON.stringify(tag)}`);
    const size = buf.readUInt32LE(pos + 4);
    const dataStart = pos + 8;
    const dataEnd = dataStart + size;
    check(dataEnd <= buf.length, `IT3 块 ${tag} 长度越界 @${pos}: ${size}`);
    const payload = buf.subarray(dataStart, dataEnd);

    totalChunks++;
    chunkCounts[tag] = (chunkCounts[tag] || 0) + 1;

    if (tag === 'INFO') {
      check(size === 140, `IT3 INFO 块大小异常: ${size}`);
      const name = readFixedString(payload, 0, 64);
      const matrix4x4 = readFloatArray(payload, 64, 16);
      const nodeVersion = round6(payload.readFloatLE(132));
      const metaParam = round6(payload.readFloatLE(128));
      const flags = payload.readUInt32LE(136);
      currentNode = {
        index: nodes.length,
        name,
        parent: null,
        parentIndex: null,
        children: [],
        childIndices: [],
        matrix4x4,
        version: nodeVersion,
        metaParam,
        flags,
        bbox: null,
        rty2: null,
        lig3: null,
        infz: null,
        meshes: [],
        materials: null,
        bonesBytes: 0,
        bones: null,
        animations: {},
        animationData: [],
        materialAnimations: [],
      };
      nodes.push(currentNode);
      if (name) {
        if (!nodesByName.has(name)) nodesByName.set(name, []);
        nodesByName.get(name).push(currentNode);
      }
    } else if (tag === 'BBOX') {
      check(size === 48, `IT3 BBOX 块大小异常: ${size}`);
      if (currentNode) {
        currentNode.bbox = {
          min: readFloatArray(payload, 0, 3),
          max: readFloatArray(payload, 16, 3),
          sphereCenter: readFloatArray(payload, 32, 3),
          sphereRadius: round6(payload.readFloatLE(44)),
        };
      }
    } else if (tag === 'CHID') {
      check(size >= 68 && (size - 68) % 64 === 0, `IT3 CHID 块大小异常: ${size}`);
      const parentName = readFixedString(payload, 0, 64);
      const childCount = payload.readUInt32LE(64);
      check(68 + childCount * 64 === size, 'IT3 CHID 子节点数量与块大小不符');
      const children = [];
      for (let i = 0; i < childCount; i++) {
        children.push(readFixedString(payload, 68 + i * 64, 64));
      }
      // Prefer currentNode when its name matches parentName (handles duplicate names cleanly).
      let owner = currentNode;
      if (parentName && (!owner || owner.name !== parentName)) {
        const list = nodesByName.get(parentName);
        if (list && list.length > 0) owner = list[list.length - 1];
      }
      if (owner) owner.children.push(...children);
    } else if (tag === 'TEXI') {
      check(size >= 48, `IT3 TEXI 块过短: ${size}`);
      const name = readFixedString(payload, 0, 36);
      const itpBytes = payload.subarray(36);
      const itpHeader = inspectItpHeader(itpBytes);
      const tex = {
        index: textures.length,
        name,
        ownerNode: currentNode?.name ?? null,
        ownerNodeIndex: currentNode?.index ?? null,
        byteLength: itpBytes.length,
        width: itpHeader.width,
        height: itpHeader.height,
        itpHeader,
        itpBytes,
      };
      if (decodeTextures) {
        tex.itp = parseItp(itpBytes);
      }
      textures.push(tex);
    } else if (tag === 'MAT4') {
      if (currentNode && size >= 4) {
        if (decodeMaterials || decodeMeshes) {
          currentNode.materials = parseMat4Chunk(payload);
        } else {
          currentNode.materials = {
            count: payload.readUInt32LE(0),
            byteLength: size,
          };
        }
      }
    } else if (tag === 'VPA7' || tag === 'VPA8' || tag === 'VPA5') {
      if (currentNode) {
        if (currentNode.meshes.length === 0) meshNodeCount++;
        const meshEntry = {
          format: tag,
          groupCount: size >= 4 ? payload.readUInt32LE(0) : 0,
          byteLength: size,
        };
        if (decodeMeshes) {
          const groups = decodeVpaChunk(tag, payload);
          meshEntry.groups = groups;
          totalSubmeshes += groups.length;
          for (const g of groups) {
            totalVertices += g.nv;
            totalTriangles += g.triangles;
          }
        }
        currentNode.meshes.push(meshEntry);
      }
    } else if (tag === 'RTY2') {
      if (currentNode && size >= 17) {
        currentNode.rty2 = {
          materialVariant: payload.readUInt32LE(0),
          unknown: payload[4],
          v0: readFloatArray(payload, 5, 3),
        };
      }
    } else if (tag === 'LIG3') {
      if (currentNode && size >= 37) {
        currentNode.lig3 = {
          color: readFloatArray(payload, 0, 4),
          lightFlags: payload[16],
          intensity: round6(payload.readFloatLE(17)),
          angles: readFloatArray(payload, 21, 2),
          ranges: readFloatArray(payload, 29, 2),
        };
      }
    } else if (tag === 'INFZ') {
      if (currentNode && size >= 16) {
        currentNode.infz = [
          payload.readUInt32LE(0),
          payload.readUInt32LE(4),
          payload.readUInt32LE(8),
          payload.readUInt32LE(12),
        ];
      }
    } else if (tag === 'BON3') {
      if (currentNode) {
        currentNode.bonesBytes += size;
        if (decodeBones || decodeMeshes) {
          currentNode.bones = parseBon3Chunk(payload);
        }
      }
    } else if (['KAN4', 'KAN6', 'KANT', 'KNT3', 'MAN2', 'GLK3'].includes(tag)) {
      animationChunkCount++;
      if (currentNode) {
        currentNode.animations[tag] = (currentNode.animations[tag] || 0) + 1;
        if (decodeAnimations || decodeMeshes) {
          if (tag === 'KAN4' || tag === 'KANT') {
            currentNode.animationData.push(parseKan4Chunk(tag, payload));
          } else if (tag === 'KAN6' || tag === 'KNT3') {
            currentNode.animationData.push(parseKan6Chunk(tag, payload));
          } else if (tag === 'MAN2') {
            currentNode.materialAnimations.push(parseMan2Chunk(payload));
          } else if (tag === 'GLK3') {
            currentNode.materialAnimations.push(parseGlk3Chunk(payload));
          }
        }
      }
    } else if (tag === 'ZFNK') {
      if (currentNode && size >= 4) {
        currentNode.zfnk = payload.readUInt32LE(0);
      }
    }

    pos = dataEnd;
  }

  // Link parent-child hierarchy safely even when duplicate node names exist (e.g., light:Layer1).
  const assignedParents = new Set();
  for (const node of nodes) {
    for (const childName of node.children) {
      const candidates = nodesByName.get(childName);
      if (!candidates || candidates.length === 0) continue;
      // Pick the first unassigned node matching childName (preferring one after parent in stream order).
      let child =
        candidates.find(c => !assignedParents.has(c.index) && c.index > node.index) ||
        candidates.find(c => !assignedParents.has(c.index) && c.index !== node.index);
      if (!child) continue;
      assignedParents.add(child.index);
      child.parent = node.name;
      child.parentIndex = node.index;
      node.childIndices.push(child.index);
    }
  }

  return {
    format: 'falcom-it3-scene',
    byteLength: buf.length,
    totalChunks,
    chunkCounts,
    nodeCount: nodes.length,
    meshNodeCount,
    textureCount: textures.length,
    animationChunkCount,
    ...(decodeMeshes ? {totalSubmeshes, totalVertices, totalTriangles} : {}),
    rootNodes: nodes.filter(n => n.parentIndex === null).map(n => n.name),
    rootNodeIndices: nodes.filter(n => n.parentIndex === null).map(n => n.index),
    nodes,
    textures,
  };
}

export function renderIt3TexturesToPng(it3) {
  const usedNames = new Map();
  return it3.textures.map(t => {
    const base = (t.name || `tex_${t.index}`).replace(/[^a-zA-Z0-9._-]/g, '_');
    const seen = usedNames.get(base.toLowerCase()) || 0;
    usedNames.set(base.toLowerCase(), seen + 1);
    const fileName = seen === 0 ? `${base}.png` : `${base}_${seen}.png`;
    const parsed = t.itp || parseItp(t.itpBytes);
    return {
      index: t.index,
      name: t.name,
      fileName,
      width: parsed.width,
      height: parsed.height,
      ownerNode: t.ownerNode,
      png: itpToPng(parsed),
    };
  });
}
