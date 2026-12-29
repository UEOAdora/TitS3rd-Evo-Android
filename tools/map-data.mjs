import {freadp} from './falcom-compress.mjs';
import {parseIt3} from './it3.mjs';
import {computeWorldMatrices, isCollisionNode} from './it3-gltf.mjs';

function check(ok, msg) {
  if (!ok) throw new Error(msg);
}

function round4(n) {
  return Number.isFinite(n) ? Number(n.toFixed(4)) : 0;
}

function transformPoint(m, x, y, z) {
  return [
    m[0] * x + m[4] * y + m[8] * z + m[12],
    m[1] * x + m[5] * y + m[9] * z + m[13],
    m[2] * x + m[6] * y + m[10] * z + m[14],
  ];
}

function classifyCollisionKind(node, nodes) {
  let cur = node;
  const visited = new Set();
  while (cur && !visited.has(cur.index)) {
    visited.add(cur.index);
    const upper = (cur.name || '').toUpperCase();
    if (upper === 'CS' || upper === 'ROOTCS') return 'CS';
    if (upper === 'CA' || upper === 'ROOTCA') return 'CA';
    cur = cur.parentIndex !== null && cur.parentIndex !== undefined ? nodes[cur.parentIndex] : null;
  }
  return 'CA';
}

// Extract world-space character collision (CA: floors, stairs/ramps, walls) and camera collision (CS)
// from a map .it3 file. All coordinates are transformed into Y-up engine world meters (matching scenario mm / 1000).
export function extractMapCollision(it3OrBuf, {floorMinNy = 0.85, stairMinNy = 0.25} = {}) {
  const it3 = Buffer.isBuffer(it3OrBuf)
    ? parseIt3(it3OrBuf, {decodeMeshes: true, decodeMaterials: false, decodeTextures: false})
    : it3OrBuf;
  check(it3 && it3.format === 'falcom-it3-scene', '需要有效的 IT3 地图数据');

  const worldMats = computeWorldMatrices(it3.nodes);
  const floors = [];
  const stairs = [];
  const walls = [];
  const cameraStoppers = [];
  const sourceNodes = [];

  let minX = Infinity, minY = Infinity, minZ = Infinity;
  let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;

  function expandBbox(p) {
    if (p[0] < minX) minX = p[0];
    if (p[1] < minY) minY = p[1];
    if (p[2] < minZ) minZ = p[2];
    if (p[0] > maxX) maxX = p[0];
    if (p[1] > maxY) maxY = p[1];
    if (p[2] > maxZ) maxZ = p[2];
  }

  for (const node of it3.nodes) {
    if (!isCollisionNode(node, it3.nodes) || !node.meshes || node.meshes.length === 0) continue;
    const kind = classifyCollisionKind(node, it3.nodes);
    const wm = worldMats[node.index];
    let nodeTris = 0;

    for (const meshEntry of node.meshes) {
      for (const g of meshEntry.groups || []) {
        const nv = g.nv;
        const pts = new Array(nv);
        for (let i = 0; i < nv; i++) {
          const o = i * 40;
          const p = transformPoint(
            wm,
            g.vertices.readFloatLE(o),
            g.vertices.readFloatLE(o + 4),
            g.vertices.readFloatLE(o + 8)
          );
          pts[i] = p;
          if (kind === 'CA') expandBbox(p);
        }

        for (let i = 0; i < g.ni; i += 3) {
          const a = pts[g.faces.readUInt16LE(i * 2)];
          const b = pts[g.faces.readUInt16LE((i + 1) * 2)];
          const c = pts[g.faces.readUInt16LE((i + 2) * 2)];
          const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
          const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
          let nx = uy * vz - uz * vy;
          let ny = uz * vx - ux * vz;
          let nz = ux * vy - uy * vx;
          const len = Math.hypot(nx, ny, nz);
          if (len < 1e-7) continue;
          nx /= len;
          ny /= len;
          nz /= len;
          // Ensure upward-facing normal sign for walkable surfaces.
          if (ny < 0 && Math.abs(ny) >= stairMinNy) {
            nx = -nx;
            ny = -ny;
            nz = -nz;
          }
          const tri = {
            v0: [round4(a[0]), round4(a[1]), round4(a[2])],
            v1: [round4(b[0]), round4(b[1]), round4(b[2])],
            v2: [round4(c[0]), round4(c[1]), round4(c[2])],
            normal: [round4(nx), round4(ny), round4(nz)],
            slopeDeg: round4((Math.acos(Math.min(1, Math.abs(ny))) * 180) / Math.PI),
            yMin: round4(Math.min(a[1], b[1], c[1])),
            yMax: round4(Math.max(a[1], b[1], c[1])),
            materialId: g.material,
          };
          nodeTris++;

          if (kind === 'CS') {
            cameraStoppers.push(tri);
          } else {
            const absNy = Math.abs(ny);
            if (absNy >= floorMinNy) floors.push(tri);
            else if (absNy >= stairMinNy) stairs.push(tri);
            else walls.push(tri);
          }
        }
      }
    }

    sourceNodes.push({
      nodeIndex: node.index,
      name: node.name,
      kind,
      rty2Variant: node.rty2?.materialVariant ?? null,
      triangleCount: nodeTris,
    });
  }

  const hasCa = Number.isFinite(minX);
  return {
    format: 'falcom-it3-map-collision',
    coordinateSystem: {
      upAxis: '+Y',
      units: 'meters',
      scenarioScaleFactor: 0.001,
      note: 'World-space Y-up meters (scenario integer coordinates / 1000.0).',
    },
    thresholds: {floorMinNy, stairMinNy},
    sourceNodes,
    bounds: hasCa
      ? {
          min: [round4(minX), round4(minY), round4(minZ)],
          max: [round4(maxX), round4(maxY), round4(maxZ)],
        }
      : null,
    counts: {
      floors: floors.length,
      stairs: stairs.length,
      walls: walls.length,
      walkableTotal: floors.length + stairs.length,
      cameraStoppers: cameraStoppers.length,
      total: floors.length + stairs.length + walls.length + cameraStoppers.length,
    },
    floors,
    stairs,
    walls,
    cameraStoppers,
  };
}

// Query walkable ground height (Y in meters) at world (x, z) using barycentric interpolation over floors + stairs.
export function sampleGroundHeight(collision, x, z, {nearY = null} = {}) {
  const hits = [];
  const list = [...(collision.floors || []), ...(collision.stairs || [])];
  for (let i = 0; i < list.length; i++) {
    const t = list[i];
    const [ax, ay, az] = t.v0;
    const [bx, by, bz] = t.v1;
    const [cx, cy, cz] = t.v2;
    const det = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz);
    if (Math.abs(det) < 1e-8) continue;
    const w0 = ((bz - cz) * (x - cx) + (cx - bx) * (z - cz)) / det;
    const w1 = ((cz - az) * (x - cx) + (ax - cx) * (z - cz)) / det;
    const w2 = 1 - w0 - w1;
    if (w0 >= -1e-4 && w1 >= -1e-4 && w2 >= -1e-4) {
      const y = w0 * ay + w1 * by + w2 * cy;
      hits.push({
        y: round4(y),
        surface: i < collision.floors.length ? 'floor' : 'stair',
        slopeDeg: t.slopeDeg,
      });
    }
  }
  if (hits.length === 0) return null;
  if (nearY !== null && Number.isFinite(nearY)) {
    hits.sort((a, b) => Math.abs(a.y - nearY) - Math.abs(b.y - nearY));
  } else {
    hits.sort((a, b) => b.y - a.y);
  }
  return hits[0];
}

// Build a color-coded debug GLB for map collision visualization:
// green = walkable floor, yellow = stairs/ramps, red = vertical walls, cyan = camera stoppers (CS).
export function buildCollisionGlb(collision) {
  const layers = [
    {name: 'CA_WalkableFloors', tris: collision.floors || [], color: [0.15, 0.85, 0.3, 0.85]},
    {name: 'CA_StairsAndRamps', tris: collision.stairs || [], color: [0.95, 0.8, 0.15, 0.9]},
    {name: 'CA_Walls', tris: collision.walls || [], color: [0.9, 0.2, 0.2, 0.55]},
    {name: 'CS_CameraStoppers', tris: collision.cameraStoppers || [], color: [0.15, 0.8, 0.95, 0.45]},
  ].filter(l => l.tris.length > 0);

  const binChunks = [];
  let binOffset = 0;
  const bufferViews = [];
  const accessors = [];
  const materials = [];
  const meshes = [];
  const nodes = [];

  function appendView(buf, target) {
    const pad = (4 - (binOffset % 4)) % 4;
    if (pad > 0) {
      binChunks.push(Buffer.alloc(pad));
      binOffset += pad;
    }
    const idx = bufferViews.length;
    bufferViews.push({buffer: 0, byteOffset: binOffset, byteLength: buf.length, target});
    binChunks.push(buf);
    binOffset += buf.length;
    return idx;
  }

  for (const layer of layers) {
    const nv = layer.tris.length * 3;
    const posBuf = Buffer.allocUnsafe(nv * 12);
    const normBuf = Buffer.allocUnsafe(nv * 12);
    let minX = Infinity, minY = Infinity, minZ = Infinity;
    let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
    let v = 0;
    for (const tri of layer.tris) {
      for (const p of [tri.v0, tri.v1, tri.v2]) {
        posBuf.writeFloatLE(p[0], v * 12);
        posBuf.writeFloatLE(p[1], v * 12 + 4);
        posBuf.writeFloatLE(p[2], v * 12 + 8);
        normBuf.writeFloatLE(tri.normal[0], v * 12);
        normBuf.writeFloatLE(tri.normal[1], v * 12 + 4);
        normBuf.writeFloatLE(tri.normal[2], v * 12 + 8);
        if (p[0] < minX) minX = p[0];
        if (p[1] < minY) minY = p[1];
        if (p[2] < minZ) minZ = p[2];
        if (p[0] > maxX) maxX = p[0];
        if (p[1] > maxY) maxY = p[1];
        if (p[2] > maxZ) maxZ = p[2];
        v++;
      }
    }
    const posBv = appendView(posBuf, 34962);
    const normBv = appendView(normBuf, 34962);
    const posAcc = accessors.length;
    accessors.push({bufferView: posBv, componentType: 5126, count: nv, type: 'VEC3', min: [minX, minY, minZ], max: [maxX, maxY, maxZ]});
    const normAcc = accessors.length;
    accessors.push({bufferView: normBv, componentType: 5126, count: nv, type: 'VEC3'});
    const matIdx = materials.length;
    materials.push({
      name: layer.name,
      pbrMetallicRoughness: {baseColorFactor: layer.color, metallicFactor: 0, roughnessFactor: 1},
      alphaMode: layer.color[3] < 1 ? 'BLEND' : 'OPAQUE',
      doubleSided: true,
    });
    const meshIdx = meshes.length;
    meshes.push({name: layer.name, primitives: [{attributes: {POSITION: posAcc, NORMAL: normAcc}, material: matIdx, mode: 4}]});
    nodes.push({name: layer.name, mesh: meshIdx});
  }

  const bin = Buffer.concat(binChunks);
  const gltf = {
    asset: {version: '2.0', generator: 'Trails3rd-Evo-Collision-Exporter'},
    scene: 0,
    scenes: [{name: 'Collision', nodes: nodes.map((_, i) => i)}],
    nodes,
    meshes,
    materials,
    accessors,
    bufferViews,
    ...(bin.length > 0 ? {buffers: [{byteLength: bin.length}]} : {}),
  };

  const pad4 = (b, fill) => (b.length % 4 === 0 ? b : Buffer.concat([b, Buffer.alloc(4 - (b.length % 4), fill)]));
  const jsonBytes = pad4(Buffer.from(JSON.stringify(gltf), 'utf8'), 0x20);
  const binBytes = bin.length > 0 ? pad4(bin, 0) : Buffer.alloc(0);
  const hasBin = binBytes.length > 0;
  const totalLen = 12 + 8 + jsonBytes.length + (hasBin ? 8 + binBytes.length : 0);
  const out = Buffer.allocUnsafe(totalLen);
  out.writeUInt32LE(0x46546c67, 0);
  out.writeUInt32LE(2, 4);
  out.writeUInt32LE(totalLen, 8);
  let pos = 12;
  out.writeUInt32LE(jsonBytes.length, pos);
  out.writeUInt32LE(0x4e4f534a, pos + 4);
  jsonBytes.copy(out, pos + 8);
  pos += 8 + jsonBytes.length;
  if (hasBin) {
    out.writeUInt32LE(binBytes.length, pos);
    out.writeUInt32LE(0x004e4942, pos + 4);
    binBytes.copy(out, pos + 8);
  }
  return out;
}

// Parse ent2/*.en2 scene transition / entrance trigger file (u32 count + count * 108B).
// Note: EN2 stores raw vectors in LightWave Z-up meters (X, Z_depth, Y_height).
// We expose both raw Z-up and converted Y-up world coordinates (matching IT3 & Scenario / 1000).
export function parseEn2(buf) {
  check(buf.length >= 4, 'EN2 文件过短');
  const count = buf.readUInt32LE(0);
  check(4 + count * 108 <= buf.length, `EN2 入口数量越界: count=${count}, len=${buf.length}`);
  const entrances = [];
  for (let i = 0; i < count; i++) {
    const o = 4 + i * 108;
    const f = k => round4(buf.readFloatLE(o + k));
    const minRaw = [f(0), f(4), f(8)];
    const maxRaw = [f(16), f(20), f(24)];
    const spawnRaw = [f(32), f(36), f(40)];
    const extraVec = [f(48), f(52), f(56), f(60)];
    const destFileId = buf.readUInt32LE(o + 64);
    entrances.push({
      index: i,
      // World-space Y-up meters (matching visual GLB, CA collision, and scenario mm / 1000).
      triggerBoxMin: [minRaw[0], minRaw[2], minRaw[1]],
      triggerBoxMax: [maxRaw[0], maxRaw[2], maxRaw[1]],
      spawnPos: [spawnRaw[0], spawnRaw[2], spawnRaw[1]],
      // Raw EN2 Z-up vectors preserved for reference.
      rawZUp: {min: minRaw, max: maxRaw, spawn: spawnRaw, extraVec},
      destFileId,
      destFileIdHex: `0x${destFileId.toString(16).padStart(6, '0')}`,
      unk68: buf.readUInt32LE(o + 68),
      camera: {
        offsetZ: f(72),
        offsetY: f(76),
        yawDeg: f(80),
        zoom: f(84),
        perspective: f(88),
      },
      spawnAngleDeg: buf.readUInt32LE(o + 92),
      flags: buf.readUInt32LE(o + 96),
      destEntranceIndex: buf.readUInt32LE(o + 100),
      unk104: buf.readUInt32LE(o + 104),
    });
  }
  return {
    format: 'falcom-ed6-en2-entrances',
    count,
    byteLength: buf.length,
    entrances,
  };
}

// Parse ops2/*.op2 map placed 3D object/prop list ("__OPS__VER__AC__" + u16 count + count * 80B).
export function parseOp2(buf) {
  check(buf.length >= 18, 'OP2 文件过短');
  const magic = buf.subarray(0, 16).toString('ascii');
  check(magic.startsWith('__OPS__VER__'), `OP2 魔数异常: ${magic}`);
  const count = buf.readUInt16LE(16);
  const objects = [];
  const recSize = 80;
  for (let i = 0; i < count && 18 + (i + 1) * recSize <= buf.length; i++) {
    const o = 18 + i * recSize;
    const nameSlice = buf.subarray(o, o + 16);
    const nul = nameSlice.indexOf(0);
    const modelName = nameSlice.subarray(0, nul >= 0 ? nul : 16).toString('ascii');
    const floats = [];
    for (let k = 16; k < 64; k += 4) floats.push(round4(buf.readFloatLE(o + k)));
    const rawPos = [floats[0], floats[1], floats[2]];
    const rawRot = [floats[3], floats[4], floats[5]];
    const rawScale = [floats[8], floats[9], floats[10]];
    objects.push({
      index: i,
      modelName,
      pos: [rawPos[0], rawPos[2], rawPos[1]],
      rawPosZUp: rawPos,
      rotation: rawRot,
      scale: rawScale,
      extraFloats: [floats[6], floats[7], floats[11]],
      flags: [
        buf.readUInt32LE(o + 64),
        buf.readUInt32LE(o + 68),
        buf.readUInt32LE(o + 72),
        buf.readUInt32LE(o + 76),
      ],
    });
  }
  return {
    format: 'falcom-ed6-op2-map-props',
    magic,
    count: objects.length,
    declaredCount: count,
    byteLength: buf.length,
    objects,
  };
}

// Parse map4/*.opp lighting / fog / environment parameters.
export function parseOpp(buf) {
  check(buf.length >= 16, 'OPP 文件过短');
  const nameSlice = buf.subarray(0, 8);
  const nul = nameSlice.indexOf(0);
  const mapCode = nameSlice.subarray(0, nul >= 0 ? nul : 8).toString('ascii');
  const headerU32 = [buf.readUInt32LE(8), buf.readUInt32LE(12)];
  const sampleFloats = [];
  for (let o = 16; o + 4 <= Math.min(buf.length, 96); o += 4) {
    sampleFloats.push(round4(buf.readFloatLE(o)));
  }
  return {
    format: 'falcom-ed6-opp-lighting',
    mapCode,
    byteLength: buf.length,
    headerU32,
    sampleFloats,
  };
}

// Parse map/objects/*.cl3 compressed 3D character ambient-lighting RGBA voxel grid.
export function parseCl3(buf) {
  const {data} = freadp(buf, 0);
  check(data.length >= 20, 'CL3 解压数据过短');
  const version = data.readUInt32LE(0);
  const bodyLen = data.readUInt32LE(4);
  const minX = data.readInt16LE(8);
  const minY = data.readInt16LE(10);
  const minZ = data.readInt16LE(12);
  const sizeX = data.readInt16LE(14);
  const sizeY = data.readInt16LE(16);
  const sizeZ = data.readInt16LE(18);
  const voxelBytes = data.length - 20;
  return {
    format: 'falcom-ed6-cl3-char-light-grid',
    version,
    bodyLen,
    compressedBytes: buf.length,
    decompressedBytes: data.length,
    origin: [minX, minY, minZ],
    dimensions: [sizeX, sizeY, sizeZ],
    voxelBytes,
  };
}

// Parse map/objects/*.vc3 baked vertex colors.
export function parseVc3(buf) {
  check(buf.length >= 8, 'VC3 文件过短');
  const vertexCount = buf.readUInt32LE(0);
  const {data} = freadp(buf, 4);
  return {
    format: 'falcom-ed6-vc3-vertex-colors',
    vertexCount,
    compressedBytes: buf.length,
    decompressedBytes: data.length,
    bytesPerVertex: vertexCount > 0 ? round4(data.length / vertexCount) : 0,
  };
}

// Parse ent2/cam_limit.bin camera boundary definitions.
export function parseCamLimit(buf) {
  check(buf.length >= 4, 'cam_limit.bin 文件过短');
  const count = buf.readUInt32LE(0);
  // Variable-length or fixed entries: scan records with map FileId (0x21xxxx).
  const entries = [];
  let pos = 4;
  for (let i = 0; i < count && pos + 8 <= buf.length; i++) {
    const mapFileId = buf.readUInt32LE(pos);
    const segCount = buf.readUInt32LE(pos + 4);
    pos += 8;
    const segments = [];
    if (segCount > 0 && segCount <= 64 && pos + segCount * 40 <= buf.length) {
      for (let s = 0; s < segCount; s++) {
        const vals = [];
        for (let k = 0; k < 10; k++) vals.push(round4(buf.readFloatLE(pos + k * 4)));
        segments.push(vals);
        pos += 40;
      }
    }
    entries.push({
      index: i,
      mapFileId,
      mapFileIdHex: `0x${mapFileId.toString(16).padStart(6, '0')}`,
      segmentCount: segments.length,
      segments,
    });
  }
  return {
    format: 'falcom-ed6-cam-limit',
    count,
    parsedCount: entries.length,
    bytesRead: pos,
    byteLength: buf.length,
    entries,
  };
}

// Parse battle/bmh/*.bmh battle arena walkability grid (u16 flags + u16 unk + 17x17 or 16x18 tile bytes).
export function parseBmh(buf) {
  check(buf.length >= 8, 'BMH 文件过短');
  const headerU32 = buf.readUInt32LE(0);
  const gridBytes = buf.length - 4;
  let width = 17;
  let height = Math.floor(gridBytes / 17);
  let headerBytes = 4;
  if (gridBytes === 290) {
    // 1 byte extra + 17x17 = 289 OR 2 bytes + 16x18 = 288
    headerBytes = 5;
    width = 17;
    height = 17;
  } else if (gridBytes % 16 === 0) {
    width = 16;
    height = gridBytes / 16;
  }
  const rows = [];
  let walkableTiles = 0;
  for (let y = 0; y < height; y++) {
    const row = [];
    for (let x = 0; x < width; x++) {
      const v = buf[headerBytes + y * width + x];
      row.push(v);
      if (v === 0) walkableTiles++;
    }
    rows.push(row);
  }
  return {
    format: 'falcom-ed6-bmh-battle-grid',
    headerU32,
    width,
    height,
    totalTiles: width * height,
    walkableTiles,
    blockedTiles: width * height - walkableTiles,
    grid: rows,
  };
}
