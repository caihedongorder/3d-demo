// classic script：依赖全局 THREE 以及 utils.js 中的工厂函数

// 组合山门群：沿 +Z → -Z 的中轴逐级抬升，两侧廊房对称、四周松林环绕
// 返回 { lampGroups }，供 main 在日/夜切换时统一控制 PointLight
function buildMonastery(scene) {
  const rand = seeded(20260424);
  const lampGroups = [];
  // 供 player.js 查询地面高度使用
  const platforms = [{ cx: 0, cz: 0, w: 1400, d: 1400, y: 0 }];
  const staircases = [];

  // ---- 内部工具（复用 scene 引用）----
  function placeLamp(x, y, z) {
    const l = makeStoneLamp();
    l.position.set(x, y, z);
    scene.add(l);
    lampGroups.push(l);
  }

  function addPlatform(cx, cz, w, d, y) {
    const p = new THREE.Mesh(new THREE.BoxGeometry(w, 0.3, d), mat('stair'));
    p.position.set(cx, y - 0.15, cz);
    p.receiveShadow = true;
    scene.add(p);
    platforms.push({ cx, cz, w, d, y });
  }

  function addStaircase(cx, fromZ, toZ, fromY, toY, width) {
    const steps = 8;
    const dz = (toZ - fromZ) / steps;
    for (let i = 0; i < steps; i++) {
      const t = (i + 0.5) / steps;
      const y = fromY + (toY - fromY) * t - 0.1;
      const z = fromZ + dz * (i + 0.5);
      const s = new THREE.Mesh(
        new THREE.BoxGeometry(width, 0.22, Math.abs(dz) + 0.1),
        mat(i % 2 ? 'stair' : 'rockD')
      );
      s.position.set(cx, y + 0.11, z);
      s.receiveShadow = true;
      scene.add(s);
    }
    staircases.push({ cx, width, z0: fromZ, z1: toZ, y0: fromY, y1: toY });
  }

  // ---- 地面 ----
  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(1400, 1400, 40, 40),
    mat('ground')
  );
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  scene.add(ground);

  // ---- 中轴多进院落（从 +Z 山门到 -Z 后山塔，逐级升高）----

  // 1. 山门牌坊
  const mainGate = makeGate();
  mainGate.position.set(0, 0, 85);
  scene.add(mainGate);
  addPlatform(0, 85, 18, 8, 0.02);

  // 参道：两侧石灯列 + 铺地
  addPlatform(0, 70, 22, 36, 0.02);
  for (let i = 0; i < 6; i++) {
    const z0 = 80 - i * 4.5;
    placeLamp(-9, 0.02, z0);
    placeLamp(9, 0.02, z0);
  }

  // 2. 钟鼓楼 + 前殿（y = 0.6）
  addPlatform(0, 50, 70, 26, 0.6);
  addStaircase(0, 58, 52, 0.02, 0.6, 12);
  const bellTower = makeTower({ W: 5.5, floors: 2 });
  bellTower.position.set(-24, 0.6, 52);
  scene.add(bellTower);
  const drumTower = makeTower({ W: 5.5, floors: 2 });
  drumTower.position.set(24, 0.6, 52);
  scene.add(drumTower);
  const frontHall = makeHall({ W: 18, D: 12, Hw: 5.5, Hr: 4.2, main: true });
  frontHall.position.set(0, 0.6, 46);
  scene.add(frontHall);

  // 3. 东西廊房：前院 → 中院
  const westCorr1 = makeCorridor({ length: 22 });
  westCorr1.rotation.y = Math.PI / 2;
  westCorr1.position.set(-26, 0.6, 32);
  scene.add(westCorr1);
  const eastCorr1 = makeCorridor({ length: 22 });
  eastCorr1.rotation.y = Math.PI / 2;
  eastCorr1.position.set(26, 0.6, 32);
  scene.add(eastCorr1);

  // 4. 大殿 + 东西配殿（y = 1.3）
  addPlatform(0, 15, 80, 36, 1.3);
  addStaircase(0, 32, 20, 0.6, 1.3, 14);
  const mainHall = makeHall({ W: 26, D: 17, Hw: 7, Hr: 6, main: true });
  mainHall.position.set(0, 1.3, 15);
  scene.add(mainHall);
  const westSide = makeHall({ W: 12, D: 9, Hw: 4.8, scale: 1, main: false });
  westSide.position.set(-29, 1.3, 15);
  scene.add(westSide);
  const eastSide = makeHall({ W: 12, D: 9, Hw: 4.8, scale: 1, main: false });
  eastSide.position.set(29, 1.3, 15);
  scene.add(eastSide);

  // 大殿前香炉
  const inc = new THREE.Mesh(
    new THREE.CylinderGeometry(0.8, 1.0, 1.6, 8),
    mat('rockD')
  );
  inc.position.set(0, 1.3 + 0.8, 27);
  inc.castShadow = true;
  scene.add(inc);
  const incTop = new THREE.Mesh(new THREE.ConeGeometry(0.9, 0.4, 8), mat('gold'));
  incTop.position.set(0, 1.3 + 1.7, 27);
  scene.add(incTop);

  // 大殿前石灯列
  for (const z0 of [4, 10, 20]) {
    placeLamp(-10, 1.3, z0);
    placeLamp(10, 1.3, z0);
  }

  // 5. 东西廊房：中院 → 后院
  const westCorr2 = makeCorridor({ length: 26 });
  westCorr2.rotation.y = Math.PI / 2;
  westCorr2.position.set(-22, 1.3, -8);
  scene.add(westCorr2);
  const eastCorr2 = makeCorridor({ length: 26 });
  eastCorr2.rotation.y = Math.PI / 2;
  eastCorr2.position.set(22, 1.3, -8);
  scene.add(eastCorr2);

  // 6. 后殿 + 偏殿（y = 2.2）
  addPlatform(0, -30, 60, 28, 2.2);
  addStaircase(0, -15, -24, 1.3, 2.2, 12);
  const backHall = makeHall({ W: 20, D: 13, Hw: 6, Hr: 4.8, main: true });
  backHall.position.set(0, 2.2, -30);
  scene.add(backHall);
  const westBack = makeHall({ W: 10, D: 8, Hw: 4.2, scale: 0.9, main: false });
  westBack.position.set(-22, 2.2, -30);
  scene.add(westBack);
  const eastBack = makeHall({ W: 10, D: 8, Hw: 4.2, scale: 0.9, main: false });
  eastBack.position.set(22, 2.2, -30);
  scene.add(eastBack);

  // 7. 后山塔 + 两座小亭（y = 3.2）
  addPlatform(0, -70, 36, 30, 3.2);
  addStaircase(0, -48, -58, 2.2, 3.2, 10);
  const pagoda = makePagoda({ levels: 6, baseW: 5.5 });
  pagoda.position.set(0, 3.2, -72);
  scene.add(pagoda);
  const westPav = makePavilion();
  westPav.position.set(-14, 3.2, -68);
  scene.add(westPav);
  const eastPav = makePavilion();
  eastPav.position.set(14, 3.2, -68);
  scene.add(eastPav);

  // ---- 松林：围绕宗门外圈程序化布置（确定性随机）----
  const occupied = (x, z) => Math.abs(x) < 32 && z > -80 && z < 90;

  for (let i = 0; i < 260; i++) {
    const ang = rand() * Math.PI * 2;
    const r = 45 + Math.pow(rand(), 0.6) * 160;
    const x = Math.cos(ang) * r;
    const z = Math.sin(ang) * r + 5;
    if (occupied(x, z)) continue;
    const p = makePine();
    p.position.set(x, 0, z);
    p.scale.setScalar(0.75 + rand() * 0.8);
    p.rotation.y = rand() * Math.PI * 2;
    scene.add(p);
  }

  // 庭院边缘的稀疏松（中轴两侧）
  const accents = [
    [-16, 76], [16, 76], [-18, 60], [18, 60],
    [-32, 42], [32, 42], [-34, 20], [34, 20],
    [-38, -6], [38, -6], [-30, -30], [30, -30],
    [-20, -58], [20, -58], [-26, -78], [26, -78],
  ];
  for (const [x, z] of accents) {
    const p = makePine();
    p.position.set(x, 0, z);
    p.scale.setScalar(0.9 + rand() * 0.4);
    p.rotation.y = rand() * Math.PI;
    scene.add(p);
  }

  // 远山
  scene.add(makeMountains());

  return { lampGroups, platforms, staircases };
}
