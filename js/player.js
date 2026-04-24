// classic script：依赖全局 THREE、utils.js 中的 makePlayer

// 创建玩家：返回 { group, update(dt) }
// group  —— 可直接放入 scene
// update —— 每帧调用，dt 单位为秒
function createPlayerInputState() {
  if (createPlayerInputState.state) return createPlayerInputState.state;

  const keys = Object.create(null);
  let jumpQueued = false;

  function isInputTarget(el) {
    if (!el) return false;
    const tag = (el.tagName || '').toUpperCase();
    return tag === 'INPUT' || tag === 'TEXTAREA' || el.isContentEditable;
  }

  addEventListener('keydown', (e) => {
    if (isInputTarget(e.target)) return;
    keys[e.code] = true;
    if (e.code === 'Space') {
      jumpQueued = true;
      e.preventDefault();
    }
    if (e.code === 'ArrowUp' || e.code === 'ArrowDown' ||
        e.code === 'ArrowLeft' || e.code === 'ArrowRight') {
      e.preventDefault();
    }
  });
  addEventListener('keyup', (e) => {
    keys[e.code] = false;
  });

  const state = {
    keys,
    consumeJump: () => {
      if (!jumpQueued) return false;
      jumpQueued = false;
      return true;
    },
    clear: () => {
      for (const k in keys) keys[k] = false;
      jumpQueued = false;
    }
  };

  createPlayerInputState.state = state;
  return state;
}

function createPlayer(scene, camera, platforms, staircases, options = {}) {
  const cfg = Object.assign({
    variant: 'scholar',
    startX: 0,
    startY: 0,
    startZ: 78,
    controllable: false,
    label: '角色',
    input: null,
  }, options);

  const group = makePlayer(cfg.variant);
  group.position.set(cfg.startX, cfg.startY, cfg.startZ);  // 山门牌坊内侧参道
  group.userData.playerLabel = cfg.label;
  scene.add(group);

  // -------- 参数 --------
  const SPEED       = 12;    // 水平移动速度
  const RUN_MULT    = 1.7;   // Shift 跑
  const JUMP_V      = 9;     // 起跳初速度
  const GRAVITY     = -24;   // 重力
  const STEP_UP     = 0.35;  // 可直接跨上的小台阶高度
  const TURN_LERP   = 0.25;  // 朝向插值系数

  const input = cfg.input || createPlayerInputState();
  let controllable = !!cfg.controllable;

  // -------- 地面高度查询 --------
  // 返回 (x,z) 处玩家脚底能站立的最高地面；参考当前 py，只考虑可跨越的平台
  const HALF_W = 0.55; // 玩家大致半径，用于小幅膨胀平台命中
  function groundY(x, z, py) {
    let best = 0;  // 默认大地面 y=0

    for (let i = 0; i < platforms.length; i++) {
      const p = platforms[i];
      const dx = Math.abs(x - p.cx);
      const dz = Math.abs(z - p.cz);
      if (dx <= p.w * 0.5 + HALF_W && dz <= p.d * 0.5 + HALF_W) {
        // 只接受玩家脚底能够"踩上去"的平台（小于当前 y + 可跨越高度），
        // 避免站在低处却被上方平台强制吸附
        if (p.y > best && p.y <= py + STEP_UP) best = p.y;
      }
    }

    for (let i = 0; i < staircases.length; i++) {
      const s = staircases[i];
      if (Math.abs(x - s.cx) > s.width * 0.5 + HALF_W) continue;
      const zmin = Math.min(s.z0, s.z1);
      const zmax = Math.max(s.z0, s.z1);
      if (z < zmin - HALF_W || z > zmax + HALF_W) continue;
      const t = (s.z1 === s.z0) ? 0 : (z - s.z0) / (s.z1 - s.z0);
      const tc = Math.max(0, Math.min(1, t));
      const y = s.y0 + (s.y1 - s.y0) * tc;
      if (y > best && y <= py + STEP_UP) best = y;
    }
    return best;
  }

  // 用于下落时查询"下方任意平台"（不受 STEP_UP 限制），让角色能正确落在台面上
  function groundYBelow(x, z) {
    let best = 0;
    for (let i = 0; i < platforms.length; i++) {
      const p = platforms[i];
      if (Math.abs(x - p.cx) <= p.w * 0.5 + HALF_W &&
          Math.abs(z - p.cz) <= p.d * 0.5 + HALF_W) {
        if (p.y > best) best = p.y;
      }
    }
    for (let i = 0; i < staircases.length; i++) {
      const s = staircases[i];
      if (Math.abs(x - s.cx) > s.width * 0.5 + HALF_W) continue;
      const zmin = Math.min(s.z0, s.z1);
      const zmax = Math.max(s.z0, s.z1);
      if (z < zmin - HALF_W || z > zmax + HALF_W) continue;
      const t = (s.z1 === s.z0) ? 0 : (z - s.z0) / (s.z1 - s.z0);
      const tc = Math.max(0, Math.min(1, t));
      const y = s.y0 + (s.y1 - s.y0) * tc;
      if (y > best) best = y;
    }
    return best;
  }

  // -------- 物理状态 --------
  let velY = 0;
  let onGround = true;

  // 临时向量，避免每帧 new
  const vF = new THREE.Vector3();
  const vR = new THREE.Vector3();
  const vM = new THREE.Vector3();
  const UP = new THREE.Vector3(0, 1, 0);

  // 平滑朝向：把当前 yaw 插值到目标 yaw
  let targetYaw = 0;
  function shortestAngle(from, to) {
    let d = (to - from) % (Math.PI * 2);
    if (d > Math.PI)  d -= Math.PI * 2;
    if (d < -Math.PI) d += Math.PI * 2;
    return d;
  }

  // -------- 骨骼动画 --------
  const bones = group.userData.bones;
  const parts = group.userData.parts || {};
  const lerp = (a, b, t) => a + (b - a) * t;
  const approachRot = (b, key, target, rate) => { b.rotation[key] = lerp(b.rotation[key], target, rate); };

  let walkT = 0;           // 行走循环相位
  let airT  = 0;           // 停空累计（用于起跳姿态过渡）
  let jumpLegDir = 1;      // 空中抬腿时，左腿前（1）或右腿前（-1）

  // 方向约定（three.js 右手系，骨骼 local y 指向骨骼"下一个"节点的反方向）：
  //   rotation.x < 0  → 肢体末端向角色 +z（= 鼻尖方向 / 前方）甩出
  //   rotation.x > 0  → 肢体末端向角色 -z（= 后方）甩出
  // 膝 / 肘只向"身体内侧"屈折，故约束在 ≤ 0。
  function animateBones(dt, speedFactor, moving, isOnGround) {
    if (!bones) return;

    const t = performance.now() * 0.001;

    // 角色特征小件：头顶灵核轻转、背符轻摆
    if (parts.qiCore) {
      parts.qiCore.rotation.y = t * 1.8;
      parts.qiCore.rotation.z = Math.sin(t * 2.2) * 0.28;
      const pulse = 1 + Math.sin(t * 3.3) * 0.05;
      parts.qiCore.scale.setScalar(pulse);
    }
    if (parts.backMantle) {
      parts.backMantle.rotation.y = Math.sin(t * 0.9) * 0.06;
      parts.backMantle.rotation.z = 0.28 + Math.sin(t * 0.7) * 0.04;
    }
    if (parts.backEmblem) {
      parts.backEmblem.rotation.y = Math.PI / 2 + Math.sin(t * 1.2) * 0.16;
    }
    if (parts.eyeGlow) {
      parts.eyeGlow.rotation.z = Math.sin(t * 1.5) * 0.3;
    }
    if (parts.staff) {
      // 手持法器在行走时有被动晃动，空中收束
      if (moving) {
        parts.staff.rotation.z = -0.32 + Math.sin(t * 6) * 0.12;
      } else if (!isOnGround) {
        parts.staff.rotation.z = -0.18;
      } else {
        parts.staff.rotation.z = -0.32;
      }
    }

    if (!isOnGround) {
      // 空中：两腿前提 + 屈膝，两臂后扬，躯干前倾
      airT += dt;
      const k = Math.min(1, airT * 6);
      const leftIsFront = jumpLegDir === 1;
      approachRot(bones.legL_up, 'x', leftIsFront ? (-0.55 * k) : (0.24 * k), 0.2);
      approachRot(bones.legR_up, 'x', leftIsFront ? (0.24 * k) : (-0.55 * k), 0.2);
      approachRot(bones.legL_lo, 'x', leftIsFront ? (-0.45 * k) : (0.2 * k), 0.2);
      approachRot(bones.legR_lo, 'x', leftIsFront ? (0.2 * k) : (-0.45 * k), 0.2);
      approachRot(bones.armL_up, 'x',  0.55 * k, 0.2);
      approachRot(bones.armR_up, 'x',  0.55 * k, 0.2);
      approachRot(bones.armL_lo, 'x', -0.35 * k, 0.2);
      approachRot(bones.armR_lo, 'x', -0.35 * k, 0.2);
      approachRot(bones.spine,   'x', -0.12 * k, 0.15);
      walkT = 0;
      approachRot(bones.spine, 'z', 0.06 * k, 0.2);
    } else if (moving) {
      // 地面行走：腿反相摆动；膝盖在"后摆"那一半做屈折；手臂反相。
      airT = 0;
      const cycleSpeed = 7 + speedFactor * 3;
      walkT += dt * cycleSpeed;
      const s = Math.sin(walkT);
      const legAmp = 0.62;
      const armAmp = 0.5;
      jumpLegDir = s >= 0 ? 1 : -1;

      // s>0 → 左腿前摆（-x）/ 右腿后摆（+x）
      bones.legL_up.rotation.x = -s * legAmp;
      bones.legR_up.rotation.x =  s * legAmp;

      // 小腿仅在"后摆半周"屈折（rotation.x < 0）
      // 左腿后摆出现在 s<0 → 取 min(0, s)*amp 恒负
      bones.legL_lo.rotation.x = Math.min(0,  s) * legAmp * 1.1;
      bones.legR_lo.rotation.x = Math.min(0, -s) * legAmp * 1.1;

      // 手臂与同侧腿反相：左腿前摆时左臂后摆（+x）
      bones.armL_up.rotation.x =  s * armAmp;
      bones.armR_up.rotation.x = -s * armAmp;

      // 小臂恒定微屈 + 摆动叠加（保持 ≤ 0 以免肘反折）
      bones.armL_lo.rotation.x = -0.28 + Math.min(0,  s) * 0.2;
      bones.armR_lo.rotation.x = -0.28 + Math.min(0, -s) * 0.2;

      // 躯干：前后微晃 + 左右一点随脚步起伏（更有「持诀步」感觉）
      approachRot(bones.spine, 'x', Math.abs(Math.sin(walkT * 2)) * -0.04, 0.25);
      approachRot(bones.spine, 'y', s * 0.06, 0.25);
      approachRot(bones.spine, 'z', Math.cos(walkT * 1.8) * 0.06, 0.2);
      if (parts.staff && speedFactor > 1) {
        // 冲刺时让法器摆动更狠
        parts.staff.rotation.z = -0.22 + s * 0.18;
      }
    } else {
      // 立姿：关节回中 + 缓慢呼吸
      airT = 0;
      walkT = 0;
      approachRot(bones.legL_up, 'x', 0,     0.15);
      approachRot(bones.legR_up, 'x', 0,     0.15);
      approachRot(bones.legL_lo, 'x', 0,     0.15);
      approachRot(bones.legR_lo, 'x', 0,     0.15);
      approachRot(bones.armL_up, 'x', 0,     0.15);
      approachRot(bones.armR_up, 'x', 0,     0.15);
      approachRot(bones.armL_lo, 'x', -0.1,  0.15);  // 双臂始终微屈
      approachRot(bones.armR_lo, 'x', -0.1,  0.15);
      const breath = Math.sin(performance.now() * 0.003) * 0.025;
      approachRot(bones.spine, 'x', breath, 0.2);
      approachRot(bones.spine, 'y', 0,      0.2);
      approachRot(bones.spine, 'z', Math.sin(performance.now() * 0.0018) * 0.03, 0.2);

      if (parts.staff) {
        parts.staff.rotation.x = Math.sin(performance.now() * 0.0015) * 0.08;
        parts.staff.rotation.z = -0.32;
      }
      if (parts.shoulderL) {
        parts.shoulderL.rotation.z = 0.45 + Math.sin(t * 1.2) * 0.08;
        parts.shoulderR.rotation.z = -0.45 - Math.sin(t * 1.2) * 0.08;
      }
    }
  }

  function update(dt) {
    let moving = false;
    let speedFactor = 1;

    if (controllable) {
      // 1) 基于相机的水平方向
      camera.getWorldDirection(vF);
      vF.y = 0;
      if (vF.lengthSq() < 1e-6) vF.set(0, 0, -1);
      vF.normalize();
      vR.crossVectors(UP, vF).normalize();

      // 2) 输入合成
      vM.set(0, 0, 0);
      if (input.keys['KeyW'] || input.keys['ArrowUp'])    vM.add(vF);
      if (input.keys['KeyS'] || input.keys['ArrowDown'])  vM.sub(vF);
      if (input.keys['KeyD'] || input.keys['ArrowRight']) vM.add(vR);
      if (input.keys['KeyA'] || input.keys['ArrowLeft'])  vM.sub(vR);

      if (vM.lengthSq() > 1e-6) {
        vM.normalize();
        const running = input.keys['ShiftLeft'] || input.keys['ShiftRight'];
        speedFactor = running ? RUN_MULT : 1;
        const sp = SPEED * speedFactor;
        group.position.x += vM.x * sp * dt;
        group.position.z += vM.z * sp * dt;
        targetYaw = Math.atan2(vM.x, vM.z);
        moving = true;
      }

      // 平滑转向
      const dyaw = shortestAngle(group.rotation.y, targetYaw);
      group.rotation.y += dyaw * TURN_LERP;
    } else {
      input.consumeJump(); // 非控制角色忽略按键
      speedFactor = 1;
      moving = false;
    }

    // 3) 跳跃
    if (controllable && input.consumeJump() && onGround) {
      velY = JUMP_V;
      onGround = false;
      if (!moving) jumpLegDir *= -1;
      airT = 0;
    }

    // 4) 重力 + Y 轴积分
    velY += GRAVITY * dt;
    if (controllable) {
      group.position.y += velY * dt;
    } else {
      velY = 0;
    }

    // 5) 地面判定：下落时考虑下方任意平台；上升 / 站立时只考虑可攀爬平台
    const py = group.position.y;
    const gy = controllable
      ? ((velY <= 0) ? groundYBelow(group.position.x, group.position.z) : groundY(group.position.x, group.position.z, py))
      : groundY(group.position.x, group.position.z, py);

    if (py <= gy) {
      group.position.y = gy;
      velY = 0;
      onGround = true;
    } else {
      onGround = false;
    }

    // 6) 骨骼动画
    animateBones(dt, speedFactor, moving, onGround);
  }

  function setControllable(v) {
    controllable = !!v;
    if (controllable) {
      input.clear();
      targetYaw = group.rotation.y;
    }
  }

  return {
    group,
    update,
    setControllable,
    get controllable() {
      return controllable;
    }
  };
}
