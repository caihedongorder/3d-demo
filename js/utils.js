// classic script：依赖全局 THREE（由 three.min.js 提供）

// ========================================================================
//  调色板（日 / 夜）与当前状态
// ========================================================================
const PAL = {
  day: {
    skyTop: '#83a8bb', skyBottom: '#d9d2c2',
    fog: 0xaec4ce,
    sunColor: 0xf0dfaf, sunInt: 0.82,
    ambSky: 0xa8c0cc, ambGround: 0x3e464e, ambInt: 0.38,
    mountain: 0x66808f, mountainFar: 0x7a8f9f,
    tile: 0x4a6d78, wood: 0x624432, woodHi: 0x84684f, col: 0x382717,
    robeMain: 0x7f6348, robeTrim: 0x5b3f2e, spirit: 0x79d6e6,
    metal: 0xddd4c0, jade: 0x97c6aa,
    rockD: 0x4a535c, rock2: 0x8c97a1, stair: 0x747c85, gold: 0xb5873f,
    ground: 0x656a74, pine: 0x2e5843, pine2: 0x406b54,
    lantern: 0x8d6948, lanternEm: 0x000000,
  },
  night: {
    skyTop: '#111a28', skyBottom: '#293d54',
    fog: 0x1f3046,
    sunColor: 0xb8c8df, sunInt: 0.55,
    ambSky: 0x2d4560, ambGround: 0x141d28, ambInt: 0.4,
    mountain: 0x35465a, mountainFar: 0x4a5c72,
    tile: 0x3c5d68, wood: 0x483a2f, woodHi: 0x685446, col: 0x302820,
    robeMain: 0x4f3728, robeTrim: 0x68422d, spirit: 0x7de5ff,
    metal: 0xc8bea9, jade: 0x8ec2a7,
    rockD: 0x394452, rock2: 0x5a6775, stair: 0x4a555d, gold: 0xb48c53,
    ground: 0x353b44, pine: 0x264a3c, pine2: 0x375f4c,
    lantern: 0xffcd7a, lanternEm: 0xd07835,
  },
};

// 运行期共享的当前模式；mutate .mode 即可切换（main.js 侧会重新应用）
const state = { mode: 'day' };
const palette = () => PAL[state.mode];

// ========================================================================
//  基础工具
// ========================================================================
function lerpHex(a, b, t) {
  const pa = [parseInt(a.slice(1, 3), 16), parseInt(a.slice(3, 5), 16), parseInt(a.slice(5, 7), 16)];
  const pb = [parseInt(b.slice(1, 3), 16), parseInt(b.slice(3, 5), 16), parseInt(b.slice(5, 7), 16)];
  const c = pa.map((v, i) => Math.round(v + (pb[i] - v) * t));
  return '#' + c.map(v => v.toString(16).padStart(2, '0')).join('');
}

function skyTexture(top, bottom) {
  const c = document.createElement('canvas');
  c.width = 4; c.height = 512;
  const x = c.getContext('2d');
  const g = x.createLinearGradient(0, 0, 0, 512);
  g.addColorStop(0, top);
  g.addColorStop(0.55, lerpHex(top, bottom, 0.5));
  g.addColorStop(1, bottom);
  x.fillStyle = g;
  x.fillRect(0, 0, 4, 512);
  const t = new THREE.CanvasTexture(c);
  t.encoding = THREE.sRGBEncoding;
  return t;
}

// 确定性随机数发生器（相同种子每次一致，方便调试与外观稳定）
function seeded(seed) {
  let s = seed | 0;
  return () => {
    s = (s * 9301 + 49297) % 233280;
    return s / 233280;
  };
}

// ========================================================================
//  材质工厂
//  mat(roleKey) 创建的材质会把 roleKey 记到 userData，日夜切换时可统一换色
// ========================================================================
function mat(roleKey, opts = {}) {
  const PC = palette();
  const params = { color: PC[roleKey], flatShading: true };
  if (opts.emissiveKey) {
    params.emissive = PC[opts.emissiveKey];
    params.emissiveIntensity = opts.emissiveIntensity ?? 1;
  }
  const m = new THREE.MeshLambertMaterial(params);
  m.userData.roleKey = roleKey;
  if (opts.emissiveKey) {
    m.userData.emissiveKey = opts.emissiveKey;
    m.userData.emissiveIntensityBase = opts.emissiveIntensity ?? 1;
  }
  return m;
}

function rawMat(color) {
  return new THREE.MeshLambertMaterial({ color, flatShading: true });
}

// ========================================================================
//  庑殿顶（四坡顶）几何：最少 6 三角面表达屋顶
// ========================================================================
function hipRoofGeom(W, D, H, RW) {
  const g = new THREE.BufferGeometry();
  const hw = W / 2, hd = D / 2, rw = RW / 2;
  const v = new Float32Array([
    -hw, 0,  hd,   hw, 0,  hd,   rw, H, 0,
    -hw, 0,  hd,   rw, H, 0,   -rw, H, 0,
     hw, 0, -hd,  -hw, 0, -hd,  -rw, H, 0,
     hw, 0, -hd,  -rw, H, 0,    rw, H, 0,
    -hw, 0, -hd,  -hw, 0,  hd,  -rw, H, 0,
     hw, 0,  hd,   hw, 0, -hd,   rw, H, 0,
  ]);
  g.setAttribute('position', new THREE.BufferAttribute(v, 3));
  g.computeVertexNormals();
  return g;
}

// ========================================================================
//  建筑工厂
// ========================================================================

// 殿宇（台基 + 柱廊 + 墙 + 斗栱 + 庑殿顶）
function makeHall({ W = 18, D = 12, Hw = 6, Hr = 4.2, main = true, scale = 1 } = {}) {
  const g = new THREE.Group();
  g.scale.setScalar(scale);

  const bH = 1.3;
  const base = new THREE.Mesh(new THREE.BoxGeometry(W + 3, bH, D + 3), mat('rockD'));
  base.position.y = bH / 2;
  base.castShadow = true; base.receiveShadow = true;
  g.add(base);

  const baseTop = new THREE.Mesh(new THREE.BoxGeometry(W + 3, 0.18, D + 3), mat('rock2'));
  baseTop.position.y = bH + 0.08;
  baseTop.receiveShadow = true;
  g.add(baseTop);

  if (main) {
    for (let i = 0; i < 3; i++) {
      const sw = 5 + i * 1.4;
      const step = new THREE.Mesh(
        new THREE.BoxGeometry(sw, 0.4, 1.1),
        mat(i % 2 ? 'stair' : 'rockD')
      );
      step.position.set(0, (3 - i) * 0.4 - 0.2, D / 2 + 1.8 + i * 1.0);
      step.receiveShadow = true;
      g.add(step);
    }
  }

  const wallH = Hw - 0.3;
  const wall = new THREE.Mesh(
    new THREE.BoxGeometry(W - 0.8, wallH, D - 0.8),
    mat('woodHi')
  );
  wall.position.y = bH + wallH / 2;
  wall.castShadow = true; wall.receiveShadow = true;
  g.add(wall);

  if (main) {
    const door = new THREE.Mesh(
      new THREE.BoxGeometry(W * 0.2, wallH * 0.78, 0.25),
      rawMat(0x141418)
    );
    door.position.set(0, bH + wallH * 0.39, (D - 0.8) / 2 + 0.12);
    g.add(door);
    const doorFrame = new THREE.Mesh(
      new THREE.BoxGeometry(W * 0.22, wallH * 0.82, 0.05),
      mat('wood')
    );
    doorFrame.position.set(0, bH + wallH * 0.41, (D - 0.8) / 2 + 0.25);
    g.add(doorFrame);
  }

  const colN = main ? 6 : 4;
  const colR = 0.3;
  const colSpan = W - 1.2;
  for (let i = 0; i < colN; i++) {
    const t = i / (colN - 1);
    const cx = -colSpan / 2 + t * colSpan;
    const col = new THREE.Mesh(
      new THREE.CylinderGeometry(colR, colR, Hw, 8),
      mat('col')
    );
    col.position.set(cx, bH + Hw / 2, D / 2 - 0.2);
    col.castShadow = true;
    g.add(col);
    const cBase = new THREE.Mesh(
      new THREE.BoxGeometry(colR * 2.2, 0.25, colR * 2.2),
      mat('rock2')
    );
    cBase.position.set(cx, bH + 0.12, D / 2 - 0.2);
    g.add(cBase);
  }

  const eaveY = bH + Hw;
  const beam = new THREE.Mesh(
    new THREE.BoxGeometry(W + 1.8, 0.85, D + 1.8),
    mat('wood')
  );
  beam.position.y = eaveY + 0.42;
  beam.castShadow = true; beam.receiveShadow = true;
  g.add(beam);

  const roof = new THREE.Mesh(
    hipRoofGeom(W + 3.8, D + 3.8, Hr, W * 0.5),
    mat('tile')
  );
  roof.position.y = eaveY + 0.85;
  roof.castShadow = true; roof.receiveShadow = true;
  g.add(roof);

  const ridge = new THREE.Mesh(
    new THREE.BoxGeometry(W * 0.5, 0.35, 0.45),
    mat('rockD')
  );
  ridge.position.y = eaveY + 0.85 + Hr;
  g.add(ridge);

  for (const sx of [-W * 0.25, W * 0.25]) {
    const chi = new THREE.Mesh(
      new THREE.ConeGeometry(0.35, 1.0, 4),
      mat('gold')
    );
    chi.position.set(sx, eaveY + 0.85 + Hr + 0.5, 0);
    chi.rotation.y = Math.PI / 4;
    chi.castShadow = true;
    g.add(chi);
  }

  return g;
}

// 牌坊
function makeGate() {
  const g = new THREE.Group();
  const H = 7;
  for (const sx of [-4, 4]) {
    const p = new THREE.Mesh(new THREE.BoxGeometry(0.9, H, 0.9), mat('rock2'));
    p.position.set(sx, H / 2, 0);
    p.castShadow = true; p.receiveShadow = true;
    g.add(p);
    const b = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.7, 1.4), mat('rockD'));
    b.position.set(sx, 0.35, 0);
    g.add(b);
  }
  const beam = new THREE.Mesh(new THREE.BoxGeometry(10, 0.9, 0.9), mat('wood'));
  beam.position.y = H * 0.72;
  beam.castShadow = true;
  g.add(beam);
  const plaque = new THREE.Mesh(new THREE.BoxGeometry(5, 1.3, 0.3), rawMat(0x553a26));
  plaque.position.set(0, H * 0.88, 0.5);
  g.add(plaque);
  const roof = new THREE.Mesh(hipRoofGeom(11, 2.5, 1.5, 6), mat('tile'));
  roof.position.y = H + 0.9;
  roof.castShadow = true;
  g.add(roof);
  return g;
}

// 松
function makePine() {
  const g = new THREE.Group();
  const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.28, 2.8, 6), mat('col'));
  trunk.position.y = 1.4;
  trunk.castShadow = true;
  g.add(trunk);
  for (let i = 0; i < 3; i++) {
    const r = 1.8 - i * 0.3;
    const cone = new THREE.Mesh(
      new THREE.ConeGeometry(r, 2.0, 6),
      mat(i % 2 ? 'pine' : 'pine2')
    );
    cone.position.y = 2.8 + i * 1.0;
    cone.castShadow = true;
    g.add(cone);
  }
  return g;
}

// 灯笼（纸灯，夜间发光）
function makeLantern() {
  const g = new THREE.Group();
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 2.8, 6), mat('col'));
  pole.position.y = 1.4;
  g.add(pole);
  const body = new THREE.Mesh(
    new THREE.SphereGeometry(0.45, 10, 8),
    mat('lantern', { emissiveKey: 'lanternEm', emissiveIntensity: 1.2 })
  );
  body.scale.y = 1.3;
  body.position.y = 2.9;
  g.add(body);
  const cap = new THREE.Mesh(new THREE.ConeGeometry(0.5, 0.25, 8), mat('col'));
  cap.position.y = 3.3;
  g.add(cap);
  const pt = new THREE.PointLight(0xff9550, 0, 12, 2);
  pt.position.y = 2.9;
  g.add(pt);
  g.userData.light = pt;
  return g;
}

// 石灯笼
function makeStoneLamp() {
  const g = new THREE.Group();
  const post = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.3, 1.6, 6), mat('rock2'));
  post.position.y = 0.8;
  post.castShadow = true;
  g.add(post);
  const cap = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.15, 0.9), mat('rockD'));
  cap.position.y = 1.7;
  g.add(cap);
  const lamp = new THREE.Mesh(
    new THREE.BoxGeometry(0.6, 0.6, 0.6),
    mat('lantern', { emissiveKey: 'lanternEm', emissiveIntensity: 0.8 })
  );
  lamp.position.y = 2.1;
  g.add(lamp);
  const roof = new THREE.Mesh(new THREE.ConeGeometry(0.7, 0.45, 4), mat('rockD'));
  roof.position.y = 2.55;
  g.add(roof);
  const pt = new THREE.PointLight(0xff9050, 0, 8, 2);
  pt.position.y = 2.1;
  g.add(pt);
  g.userData.light = pt;
  return g;
}

// 廊房（长条单檐）
function makeCorridor({ length = 28, W = 4.2, Hw = 3.6 } = {}) {
  const g = new THREE.Group();
  const bH = 0.5;
  const base = new THREE.Mesh(new THREE.BoxGeometry(length + 0.6, bH, W + 0.6), mat('rockD'));
  base.position.y = bH / 2;
  base.castShadow = true; base.receiveShadow = true;
  g.add(base);
  const baseTop = new THREE.Mesh(new THREE.BoxGeometry(length + 0.6, 0.12, W + 0.6), mat('rock2'));
  baseTop.position.y = bH + 0.06;
  g.add(baseTop);
  const colN = Math.max(3, Math.round(length / 3));
  const colSpan = length - 1;
  for (let i = 0; i < colN; i++) {
    const t = i / (colN - 1);
    const cx = -colSpan / 2 + t * colSpan;
    for (const zSide of [-W / 2 + 0.25, W / 2 - 0.25]) {
      const col = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, Hw, 6), mat('col'));
      col.position.set(cx, bH + Hw / 2, zSide);
      col.castShadow = true;
      g.add(col);
    }
  }
  const beam = new THREE.Mesh(new THREE.BoxGeometry(length + 0.9, 0.45, W + 0.9), mat('wood'));
  beam.position.y = bH + Hw + 0.22;
  beam.castShadow = true;
  g.add(beam);
  const roof = new THREE.Mesh(
    hipRoofGeom(length + 1.6, W + 1.6, 1.3, length * 0.82),
    mat('tile')
  );
  roof.position.y = bH + Hw + 0.5;
  roof.castShadow = true; roof.receiveShadow = true;
  g.add(roof);
  return g;
}

// 钟鼓楼 / 多层方楼
function makeTower({ W = 6, Hw = 3.6, floors = 2 } = {}) {
  const g = new THREE.Group();
  const bH = 1.2;
  const base = new THREE.Mesh(new THREE.BoxGeometry(W + 2, bH, W + 2), mat('rockD'));
  base.position.y = bH / 2;
  base.castShadow = true; base.receiveShadow = true;
  g.add(base);
  const baseTop = new THREE.Mesh(new THREE.BoxGeometry(W + 2, 0.15, W + 2), mat('rock2'));
  baseTop.position.y = bH + 0.08;
  g.add(baseTop);

  let y = bH;
  for (let f = 0; f < floors; f++) {
    const fw = W - f * 0.6;
    const wall = new THREE.Mesh(new THREE.BoxGeometry(fw, Hw, fw), mat('woodHi'));
    wall.position.y = y + Hw / 2;
    wall.castShadow = true; wall.receiveShadow = true;
    g.add(wall);
    for (const sx of [-fw / 2 + 0.2, fw / 2 - 0.2]) {
      for (const sz of [-fw / 2 + 0.2, fw / 2 - 0.2]) {
        const col = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.18, Hw, 6), mat('col'));
        col.position.set(sx, y + Hw / 2, sz);
        g.add(col);
      }
    }
    const beam = new THREE.Mesh(new THREE.BoxGeometry(fw + 1.4, 0.5, fw + 1.4), mat('wood'));
    beam.position.y = y + Hw + 0.25;
    beam.castShadow = true;
    g.add(beam);
    const roofH = f === floors - 1 ? 2.2 : 1.1;
    const roof = new THREE.Mesh(
      hipRoofGeom(fw + 2.0, fw + 2.0, roofH, fw * 0.45),
      mat('tile')
    );
    roof.position.y = y + Hw + 0.5;
    roof.castShadow = true; roof.receiveShadow = true;
    g.add(roof);
    if (f === floors - 1) {
      const ridge = new THREE.Mesh(new THREE.BoxGeometry(fw * 0.45, 0.3, 0.4), mat('rockD'));
      ridge.position.y = y + Hw + 0.5 + roofH;
      g.add(ridge);
      const pinnacle = new THREE.Mesh(new THREE.ConeGeometry(0.28, 0.9, 4), mat('gold'));
      pinnacle.position.y = y + Hw + 0.5 + roofH + 0.5;
      g.add(pinnacle);
    }
    y += Hw + 0.5 + roofH - 0.25;
  }
  return g;
}

// 多层塔
function makePagoda({ levels = 6, baseW = 5 } = {}) {
  const g = new THREE.Group();
  const bH = 1.8;
  const base = new THREE.Mesh(new THREE.BoxGeometry(baseW + 3.5, bH, baseW + 3.5), mat('rockD'));
  base.position.y = bH / 2;
  base.castShadow = true; base.receiveShadow = true;
  g.add(base);
  const baseTop = new THREE.Mesh(new THREE.BoxGeometry(baseW + 3.5, 0.18, baseW + 3.5), mat('rock2'));
  baseTop.position.y = bH + 0.09;
  g.add(baseTop);

  let y = bH;
  for (let l = 0; l < levels; l++) {
    const t = l / levels;
    const w = baseW * (1 - t * 0.42);
    const wallH = 2.6 - l * 0.12;
    const wall = new THREE.Mesh(new THREE.BoxGeometry(w, wallH, w), mat('woodHi'));
    wall.position.y = y + wallH / 2;
    wall.castShadow = true; wall.receiveShadow = true;
    g.add(wall);
    const win = new THREE.Mesh(
      new THREE.BoxGeometry(w * 0.35, wallH * 0.45, 0.12),
      rawMat(0x141418)
    );
    win.position.set(0, y + wallH * 0.5, w / 2 + 0.01);
    g.add(win);

    const eaveOut = 1.2 - t * 0.35;
    const roof = new THREE.Mesh(
      hipRoofGeom(w + eaveOut * 2, w + eaveOut * 2, 0.75, w * 0.38),
      mat('tile')
    );
    roof.position.y = y + wallH + 0.08;
    roof.castShadow = true; roof.receiveShadow = true;
    g.add(roof);
    y += wallH + 0.6;
  }
  const spireH = 2.6;
  const spire = new THREE.Mesh(new THREE.ConeGeometry(0.32, spireH, 6), mat('gold'));
  spire.position.y = y + spireH / 2;
  spire.castShadow = true;
  g.add(spire);
  for (let i = 0; i < 3; i++) {
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(0.42 - i * 0.07, 0.07, 4, 12),
      mat('gold')
    );
    ring.position.y = y + 0.3 + i * 0.5;
    ring.rotation.x = Math.PI / 2;
    g.add(ring);
  }
  return g;
}

// 小亭（攒尖顶四角亭）
function makePavilion({ W = 4.5, Hw = 3 } = {}) {
  const g = new THREE.Group();
  const bH = 0.7;
  const base = new THREE.Mesh(new THREE.BoxGeometry(W + 1.2, bH, W + 1.2), mat('rockD'));
  base.position.y = bH / 2;
  base.receiveShadow = true;
  g.add(base);
  const baseTop = new THREE.Mesh(new THREE.BoxGeometry(W + 1.2, 0.1, W + 1.2), mat('rock2'));
  baseTop.position.y = bH + 0.05;
  g.add(baseTop);
  for (const ox of [-W / 2 + 0.3, W / 2 - 0.3]) {
    for (const oz of [-W / 2 + 0.3, W / 2 - 0.3]) {
      const col = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, Hw, 6), mat('col'));
      col.position.set(ox, bH + Hw / 2, oz);
      col.castShadow = true;
      g.add(col);
    }
  }
  const beam = new THREE.Mesh(new THREE.BoxGeometry(W + 1, 0.35, W + 1), mat('wood'));
  beam.position.y = bH + Hw + 0.15;
  g.add(beam);
  const roof = new THREE.Mesh(new THREE.ConeGeometry(W * 0.8, 2.2, 4), mat('tile'));
  roof.position.y = bH + Hw + 1.3;
  roof.rotation.y = Math.PI / 4;
  roof.castShadow = true;
  g.add(roof);
  const tip = new THREE.Mesh(new THREE.ConeGeometry(0.2, 0.6, 4), mat('gold'));
  tip.position.y = bH + Hw + 2.6;
  g.add(tip);
  return g;
}

// -------- 蒙皮角色的内部辅助 --------
// 创建一段跨两骨骼的圆柱蒙皮：顶点按 y 在 upper/lower 两骨骼之间加权，
// splitY 是关节分界，blend 是过渡半径（半宽度）。upper 在上，lower 在下。
function _skinnedLimb(opts) {
  const {
    topR, botR, height, segments = 8, heightSeg = 4,
    yBase, xCenter = 0, zCenter = 0,
    upperBoneIdx, lowerBoneIdx, splitY, blend = 0.08,
    material,
  } = opts;
  const g = new THREE.CylinderGeometry(topR, botR, height, segments, heightSeg);
  g.translate(xCenter, yBase + height / 2, zCenter);

  const pos = g.attributes.position;
  const count = pos.count;
  const si = new Uint16Array(count * 4);
  const sw = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) {
    const y = pos.getY(i);
    let wUp;
    if (blend <= 0) {
      wUp = y >= splitY ? 1 : 0;
    } else if (y >= splitY + blend) {
      wUp = 1;
    } else if (y <= splitY - blend) {
      wUp = 0;
    } else {
      wUp = (y - (splitY - blend)) / (2 * blend);
    }
    si[i * 4 + 0] = upperBoneIdx;
    si[i * 4 + 1] = lowerBoneIdx;
    sw[i * 4 + 0] = wUp;
    sw[i * 4 + 1] = 1 - wUp;
  }
  g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4));
  g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4));

  const m = new THREE.SkinnedMesh(g, material);
  m.frustumCulled = false;   // 骨骼变形后顶点可能超出静态 bounding box
  m.castShadow = true;
  return m;
}

// 修仙者角色（低多边形骨骼模型，支持3种辨识变体）
// 层级：
//   root (Group, 原点在脚底)
//     └── rootBone
//          └── pelvis (y=0.9)
//               ├── spine (y=+0.45)
//               │    ├── head  (y=+0.5)
//               │    ├── armL_up (x=-0.38,y=+0.25) ─ armL_lo (y=-0.3)
//               │    └── armR_up (x=+0.38,y=+0.25) ─ armR_lo (y=-0.3)
//               ├── legL_up (x=-0.16,y=0)          ─ legL_lo (y=-0.45)
//               └── legR_up (x=+0.16,y=0)          ─ legR_lo (y=-0.45)
function makePlayer(variant = 'scholar') {
  const root = new THREE.Group();

  const styles = {
    scholar: {
      robe: 'robeMain', robeTopR: 0.44, robeBotR: 0.68, robeHeight: 1.08, robeSplit: 0.92, robeBlend: 0.16,
      sidePanels: true, sideTopR: 0.22, sideBotR: 0.30, sideHeight: 0.84, sideSplit: 0.48, sideBlend: 0.09,
      robeTrim: 'robeTrim', edge: 'metal', belt: 'robeTrim', armMat: 'robeTrim',
      shoulder: false, cuff: false, knot: false, chestPlate: false,
      backMantle: false, backEmblem: false,
      headTop: true, crown: true, crest: true, eyeGlow: false,
      qi: false, staff: false,
      armHeight: 0.6, armTopR: 0.09, armBotR: 0.11,
      legTopR: 0.11, legBotR: 0.13,
      segmentsArm: 8, segmentsLeg: 8, segmentsBody: 10,
    },
    warrior: {
      robe: 'col', robeTopR: 0.47, robeBotR: 0.70, robeHeight: 0.98, robeSplit: 0.87, robeBlend: 0.14,
      sidePanels: false,
      robeTrim: 'metal', edge: 'metal', belt: 'metal', armMat: 'metal',
      shoulder: true, cuff: false, knot: true, chestPlate: true,
      backMantle: false, backEmblem: false,
      headTop: false, crown: true, crest: false, eyeGlow: false,
      qi: false, staff: false,
      armHeight: 0.58, armTopR: 0.10, armBotR: 0.12,
      legTopR: 0.12, legBotR: 0.14,
      segmentsArm: 8, segmentsLeg: 8, segmentsBody: 10,
    },
    seer: {
      robe: 'robeMain', robeTopR: 0.44, robeBotR: 0.68, robeHeight: 1.08, robeSplit: 0.92, robeBlend: 0.16,
      sidePanels: true, sideTopR: 0.24, sideBotR: 0.31, sideHeight: 0.84, sideSplit: 0.49, sideBlend: 0.09,
      robeTrim: 'jade', edge: 'jade', belt: 'robeTrim', armMat: 'robeTrim',
      shoulder: true, cuff: true, knot: true, chestPlate: false,
      backMantle: true, backEmblem: true,
      headTop: true, crown: true, crest: true, eyeGlow: true,
      qi: true, staff: true,
      armHeight: 0.6, armTopR: 0.09, armBotR: 0.11,
      legTopR: 0.11, legBotR: 0.13,
      segmentsArm: 9, segmentsLeg: 8, segmentsBody: 11,
    },
  };
  const cfg = styles[variant] || styles.scholar;

  // ----- 1) 骨骼 -----
  const rootBone = new THREE.Bone();
  const pelvis   = new THREE.Bone(); pelvis.position.set(0, 0.9, 0);
  const spine    = new THREE.Bone(); spine.position.set(0, 0.45, 0);
  const head     = new THREE.Bone(); head.position.set(0, 0.5, 0);
  const armL_up  = new THREE.Bone(); armL_up.position.set(-0.38, 0.25, 0);
  const armL_lo  = new THREE.Bone(); armL_lo.position.set(0, -0.30, 0);
  const armR_up  = new THREE.Bone(); armR_up.position.set( 0.38, 0.25, 0);
  const armR_lo  = new THREE.Bone(); armR_lo.position.set(0, -0.30, 0);
  const legL_up  = new THREE.Bone(); legL_up.position.set(-0.16, 0, 0);
  const legL_lo  = new THREE.Bone(); legL_lo.position.set(0, -0.45, 0);
  const legR_up  = new THREE.Bone(); legR_up.position.set( 0.16, 0, 0);
  const legR_lo  = new THREE.Bone(); legR_lo.position.set(0, -0.45, 0);

  rootBone.add(pelvis);
  pelvis.add(spine, legL_up, legR_up);
  spine.add(head, armL_up, armR_up);
  armL_up.add(armL_lo);
  armR_up.add(armR_lo);
  legL_up.add(legL_lo);
  legR_up.add(legR_lo);
  root.add(rootBone);

  const bonesArr = [
    rootBone, pelvis, spine, head,
    armL_up, armL_lo, armR_up, armR_lo,
    legL_up, legL_lo, legR_up, legR_lo,
  ];
  const skeleton = new THREE.Skeleton(bonesArr);

  // ----- 2) 蒙皮肢体 -----
  const robe = _skinnedLimb({
    topR: cfg.robeTopR, botR: cfg.robeBotR, height: cfg.robeHeight, segments: cfg.segmentsBody, heightSeg: 5,
    yBase: 0.4, splitY: cfg.robeSplit, blend: cfg.robeBlend,
    upperBoneIdx: 2, lowerBoneIdx: 1,
    material: mat(cfg.robe),
  });
  root.add(robe);

  if (cfg.sidePanels) {
    const sidePanelLeft = _skinnedLimb({
      topR: cfg.sideTopR, botR: cfg.sideBotR, height: cfg.sideHeight, segments: 8, heightSeg: 4,
      yBase: 0.72, xCenter: -0.32, splitY: cfg.sideSplit, blend: cfg.sideBlend,
      upperBoneIdx: 2, lowerBoneIdx: 1,
      material: mat(cfg.robeTrim),
    });
    root.add(sidePanelLeft);

    const sidePanelRight = _skinnedLimb({
      topR: cfg.sideTopR, botR: cfg.sideBotR, height: cfg.sideHeight, segments: 8, heightSeg: 4,
      yBase: 0.72, xCenter: 0.32, splitY: cfg.sideSplit, blend: cfg.sideBlend,
      upperBoneIdx: 2, lowerBoneIdx: 1,
      material: mat(cfg.robeTrim),
    });
    root.add(sidePanelRight);
  }

  const belt = _skinnedLimb({
    topR: 0.52, botR: 0.52, height: 0.13, segments: 12, heightSeg: 1,
    yBase: 0.85, splitY: 0, blend: 0,
    upperBoneIdx: 1, lowerBoneIdx: 1,
    material: mat(cfg.belt),
  });
  root.add(belt);

  const neckBand = _skinnedLimb({
    topR: 0.17, botR: 0.2, height: 0.12, segments: 8, heightSeg: 1,
    yBase: 1.46, splitY: 0, blend: 0,
    upperBoneIdx: 2, lowerBoneIdx: 2,
    material: mat(cfg.edge),
  });
  root.add(neckBand);

  const legL = _skinnedLimb({
    topR: cfg.legTopR, botR: cfg.legBotR, height: 0.9, segments: cfg.segmentsLeg, heightSeg: 6,
    yBase: 0, xCenter: -0.16,
    splitY: 0.45, blend: 0.1,
    upperBoneIdx: 8, lowerBoneIdx: 9,
    material: mat('col'),
  });
  root.add(legL);

  const legR = _skinnedLimb({
    topR: cfg.legTopR, botR: cfg.legBotR, height: 0.9, segments: cfg.segmentsLeg, heightSeg: 6,
    yBase: 0, xCenter: 0.16,
    splitY: 0.45, blend: 0.1,
    upperBoneIdx: 10, lowerBoneIdx: 11,
    material: mat('col'),
  });
  root.add(legR);

  const armL = _skinnedLimb({
    topR: cfg.armTopR, botR: cfg.armBotR, height: cfg.armHeight, segments: cfg.segmentsArm, heightSeg: 4,
    yBase: 1.0, xCenter: -0.38,
    splitY: 1.28, blend: 0.06,
    upperBoneIdx: 4, lowerBoneIdx: 5,
    material: mat(cfg.armMat),
  });
  root.add(armL);

  const armR = _skinnedLimb({
    topR: cfg.armTopR, botR: cfg.armBotR, height: cfg.armHeight, segments: cfg.segmentsArm, heightSeg: 4,
    yBase: 1.0, xCenter: 0.38,
    splitY: 1.28, blend: 0.06,
    upperBoneIdx: 6, lowerBoneIdx: 7,
    material: mat(cfg.armMat),
  });
  root.add(armR);

  // ----- 3) 挂在骨骼下的刚性 Mesh（刚性跟随父骨骼，无需蒙皮）-----
  let knot;
  let shoulderL;
  let shoulderR;
  let cuffL;
  let cuffR;
  let chestPlate;
  let backMantle;
  let backEmblem;

  if (cfg.knot) {
    knot = new THREE.Mesh(
      new THREE.BoxGeometry(0.26, 0.12, 0.12),
      mat(cfg.edge)
    );
    knot.position.set(0, 0.08, 0.20);
    knot.castShadow = true;
    pelvis.add(knot);
  }

  if (cfg.shoulder) {
    const shoulderGeo = new THREE.BoxGeometry(0.13, 0.16, 0.18);
    shoulderL = new THREE.Mesh(shoulderGeo, mat(cfg.edge));
    shoulderL.position.set(-0.10, -0.03, -0.06);
    shoulderL.rotation.z = 0.55;
    shoulderL.castShadow = true;
    armL_up.add(shoulderL);

    shoulderR = new THREE.Mesh(shoulderGeo, mat(cfg.edge));
    shoulderR.position.set(0.10, -0.03, -0.06);
    shoulderR.rotation.z = -0.55;
    shoulderR.castShadow = true;
    armR_up.add(shoulderR);
  }

  if (cfg.cuff) {
    const cuffGeo = new THREE.TorusGeometry(0.07, 0.028, 8, 8);
    cuffL = new THREE.Mesh(cuffGeo, mat('spirit'));
    cuffL.position.set(0, -0.11, 0.00);
    cuffL.rotation.x = Math.PI / 2;
    cuffL.castShadow = true;
    armL_lo.add(cuffL);

    cuffR = new THREE.Mesh(cuffGeo, mat('spirit'));
    cuffR.position.set(0, -0.11, 0.00);
    cuffR.rotation.x = Math.PI / 2;
    cuffR.castShadow = true;
    armR_lo.add(cuffR);
  }

  if (cfg.chestPlate) {
    chestPlate = new THREE.Mesh(
      new THREE.BoxGeometry(0.56, 0.16, 0.14),
      mat(cfg.edge)
    );
    chestPlate.position.set(0, 1.05, 0.08);
    chestPlate.castShadow = true;
    spine.add(chestPlate);
  }

  if (cfg.backMantle) {
    backMantle = new THREE.Mesh(
      new THREE.BoxGeometry(0.34, 0.72, 0.06),
      mat(cfg.robeTrim)
    );
    backMantle.position.set(0, 0.42, -0.38);
    backMantle.rotation.x = 0.28;
    spine.add(backMantle);

    const emblemMat = mat('jade');
    emblemMat.side = THREE.DoubleSide;
    backEmblem = new THREE.Mesh(
      new THREE.PlaneGeometry(0.32, 0.32),
      emblemMat
    );
    backEmblem.position.set(0, 0.30, -0.34);
    backEmblem.rotation.y = Math.PI / 2;
    backEmblem.rotation.z = 0.15;
    spine.add(backEmblem);
  }

  for (const parent of [legL_lo, legR_lo]) {
    const foot = new THREE.Mesh(
      new THREE.BoxGeometry(0.22, 0.09, 0.32),
      mat('rockD')
    );
    foot.position.set(0, -0.4, 0.09);
    foot.castShadow = true;
    parent.add(foot);
  }

  const headMesh = new THREE.Mesh(
    new THREE.SphereGeometry(0.26, 12, 10),
    rawMat(0xe3cba8)
  );
  headMesh.position.y = 0.12;
  headMesh.castShadow = true;
  head.add(headMesh);

  if (cfg.headTop) {
    const hairTop = new THREE.Mesh(
      new THREE.SphereGeometry(0.22, 8, 6),
      mat(cfg.edge)
    );
    hairTop.position.set(0, 0.23, -0.07);
    head.add(hairTop);
  }

  if (cfg.crown) {
    const crownBase = new THREE.Mesh(
      new THREE.CylinderGeometry(0.17, 0.29, 0.06, 10),
      mat(cfg.edge)
    );
    crownBase.position.set(0, 0.34, 0.13);
    crownBase.rotation.x = -Math.PI * 0.05;
    head.add(crownBase);

    if (cfg.crest) {
      for (const side of [-1, 1]) {
        const crest = new THREE.Mesh(
          new THREE.ConeGeometry(0.06, 0.16, 8),
          mat('jade')
        );
        crest.position.set(side * 0.12, 0.32, 0.21);
        crest.rotation.z = side * 0.5;
        head.add(crest);
      }
    }
  }

  const eyeMat = mat('spirit');
  const eyeL = new THREE.Mesh(new THREE.SphereGeometry(0.033, 6, 5), eyeMat);
  eyeL.position.set(-0.085, 0.14, 0.26);
  eyeL.scale.set(1, 1, 0.3);
  eyeL.castShadow = false;
  head.add(eyeL);

  const eyeR = new THREE.Mesh(new THREE.SphereGeometry(0.033, 6, 5), eyeMat);
  eyeR.position.set(0.085, 0.14, 0.26);
  eyeR.scale.set(1, 1, 0.3);
  eyeR.castShadow = false;
  head.add(eyeR);

  let eyeGlow;
  if (cfg.eyeGlow) {
    eyeGlow = new THREE.Mesh(
      new THREE.SphereGeometry(0.01, 6, 5),
      mat('jade')
    );
    eyeGlow.position.set(0, 0.17, 0.29);
    head.add(eyeGlow);
  }

  const nose = new THREE.Mesh(
    new THREE.BoxGeometry(0.08, 0.06, 0.1),
    rawMat(0xd0b090)
  );
  nose.position.set(0, 0.12, 0.26);
  head.add(nose);

  let qiCore;
  if (cfg.qi) {
    qiCore = new THREE.Mesh(
      new THREE.TorusGeometry(0.08, 0.02, 6, 12),
      mat('spirit')
    );
    qiCore.position.set(0, 0.52, 0.07);
    qiCore.rotation.x = -Math.PI / 2;
    head.add(qiCore);
  }

  const hat = new THREE.Mesh(
    new THREE.ConeGeometry(0.32, 0.28, 8),
    mat('rockD')
  );
  hat.position.y = 0.47;
  hat.castShadow = true;
  head.add(hat);

  const hatTop = new THREE.Mesh(
    new THREE.SphereGeometry(0.06, 8, 6),
    mat('gold')
  );
  hatTop.position.y = 0.65;
  head.add(hatTop);

  let staff;
  if (cfg.staff) {
    staff = new THREE.Group();
    const staffHandle = new THREE.Mesh(
      new THREE.CylinderGeometry(0.028, 0.032, 0.70, 6),
      mat('metal')
    );
    staffHandle.rotation.x = Math.PI / 2;
    staffHandle.position.set(0, -0.10, 0.09);
    staff.add(staffHandle);

    const staffCrystal = new THREE.Mesh(
      new THREE.SphereGeometry(0.07, 8, 6),
      mat('spirit')
    );
    staffCrystal.position.set(0, 0.33, 0.09);
    staff.add(staffCrystal);
    staff.position.set(0, -0.52, 0.04);
    staff.rotation.z = -0.32;
    armR_lo.add(staff);
  }

  // ----- 4) 绑定 -----
  root.updateMatrixWorld(true);
  for (const child of root.children) {
    if (child.isSkinnedMesh) child.bind(skeleton);
  }

  root.userData.bones = {
    root: rootBone, pelvis, spine, head,
    armL_up, armL_lo, armR_up, armR_lo,
    legL_up, legL_lo, legR_up, legR_lo,
  };
  root.userData.parts = {
    qiCore: qiCore || null,
    backEmblem: backEmblem || null,
    backMantle: backMantle || null,
    staff: staff || null,
    shoulderL: shoulderL || null,
    shoulderR: shoulderR || null,
    eyeL,
    eyeR,
    eyeGlow: eyeGlow || null,
  };
  root.userData.skeleton = skeleton;

  return root;
}

// 远山：两圈环绕的低多边形锥
function makeMountains() {
  const g = new THREE.Group();
  const setups = [
    { count: 22, rMin: 340, rMax: 420, h: [42, 72], rad: [32, 52], key: 'mountainFar' },
    { count: 16, rMin: 230, rMax: 300, h: [26, 46], rad: [22, 36], key: 'mountain' },
  ];
  for (const s of setups) {
    for (let i = 0; i < s.count; i++) {
      const r = s.rad[0] + Math.random() * (s.rad[1] - s.rad[0]);
      const h = s.h[0] + Math.random() * (s.h[1] - s.h[0]);
      const m = new THREE.Mesh(new THREE.ConeGeometry(r, h, 4, 1, false), mat(s.key));
      const ang = Math.random() * Math.PI * 2;
      const dist = s.rMin + Math.random() * (s.rMax - s.rMin);
      m.position.set(Math.cos(ang) * dist, h / 2 - 3, Math.sin(ang) * dist);
      m.rotation.y = Math.random() * Math.PI;
      g.add(m);
    }
  }
  return g;
}
