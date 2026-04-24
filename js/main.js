// classic script：依赖全局 THREE、THREE.OrbitControls，以及 utils.js / scene.js 中声明的全局函数

// ========================================================================
//  场景 / 相机 / 渲染器
// ========================================================================
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(48, innerWidth / innerHeight, 0.5, 3000);
// 第三人称相对玩家的初始偏移
camera.position.set(12, 8, 92);

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setSize(innerWidth, innerHeight);
renderer.setPixelRatio(Math.min(2, devicePixelRatio));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.outputEncoding = THREE.sRGBEncoding;
document.body.appendChild(renderer.domElement);

const controls = new THREE.OrbitControls(camera, renderer.domElement);
controls.target.set(0, 1.5, 78);
controls.enableDamping = true;
controls.dampingFactor = 0.08;
controls.minDistance = 4;
controls.maxDistance = 320;
controls.maxPolarAngle = Math.PI / 2 - 0.04;

// ========================================================================
//  天空圆顶
// ========================================================================
const skyMat = new THREE.MeshBasicMaterial({
  side: THREE.BackSide,
  fog: false,
  depthWrite: false,
});
const skyMesh = new THREE.Mesh(new THREE.SphereGeometry(900, 32, 16), skyMat);
scene.add(skyMesh);

// ========================================================================
//  光照 & 雾
// ========================================================================
const sun = new THREE.DirectionalLight(0xffffff, 1.0);
sun.position.set(-80, 140, 60);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
const D_ = 140;
Object.assign(sun.shadow.camera, {
  left: -D_, right: D_, top: D_, bottom: -D_,
  near: 10, far: 400,
});
sun.shadow.bias = -0.0008;
scene.add(sun);

const ambient = new THREE.HemisphereLight(0xffffff, 0x444444, 0.5);
scene.add(ambient);

scene.fog = new THREE.Fog(0xffffff, 90, 480);

// ========================================================================
//  构建山门群 + 玩家（scene.js / player.js 提供）
// ========================================================================
const { lampGroups, platforms, staircases } = buildMonastery(scene);
const player = createPlayer(scene, camera, platforms, staircases);
// 首次把视角中心对准角色头部高度
controls.target.set(player.group.position.x, player.group.position.y + 1.5, player.group.position.z);

// ========================================================================
//  日 / 夜调色板切换
// ========================================================================
function applyPalette() {
  const PC = palette();

  if (skyMat.map) skyMat.map.dispose();
  skyMat.map = skyTexture(PC.skyTop, PC.skyBottom);
  skyMat.needsUpdate = true;

  scene.fog.color.setHex(PC.fog);
  sun.color.setHex(PC.sunColor);
  sun.intensity = PC.sunInt;
  ambient.color.setHex(PC.ambSky);
  ambient.groundColor.setHex(PC.ambGround);
  ambient.intensity = PC.ambInt;

  scene.traverse(obj => {
    const m = obj.material;
    if (!m || !m.userData) return;
    if (m.userData.roleKey && PC[m.userData.roleKey] !== undefined) {
      m.color.setHex(PC[m.userData.roleKey]);
    }
    if (m.userData.emissiveKey && PC[m.userData.emissiveKey] !== undefined) {
      m.emissive.setHex(PC[m.userData.emissiveKey]);
      m.emissiveIntensity = (state.mode === 'night') ? (m.userData.emissiveIntensityBase || 1) : 0;
    }
  });

  for (const lg of lampGroups) {
    if (lg.userData && lg.userData.light) {
      lg.userData.light.intensity = (state.mode === 'night') ? 5 : 0;
    }
  }
}
applyPalette();

// ========================================================================
//  UI
// ========================================================================
const btnDay = document.getElementById('btnDay');
const btnNight = document.getElementById('btnNight');
btnDay.onclick = () => {
  state.mode = 'day';
  btnDay.classList.add('on');
  btnNight.classList.remove('on');
  applyPalette();
};
btnNight.onclick = () => {
  state.mode = 'night';
  btnNight.classList.add('on');
  btnDay.classList.remove('on');
  applyPalette();
};

// ========================================================================
//  渲染循环
// ========================================================================
let lastT = performance.now();
const prevPlayerPos = player.group.position.clone();
const deltaPos = new THREE.Vector3();

function tick(now) {
  const t = now || performance.now();
  const dt = Math.min(0.05, (t - lastT) / 1000);
  lastT = t;

  player.update(dt);

  // 相机和视角目标跟随玩家位移，保持相对偏移；鼠标仍可围绕角色旋转、缩放、平移
  deltaPos.copy(player.group.position).sub(prevPlayerPos);
  camera.position.add(deltaPos);
  controls.target.add(deltaPos);
  prevPlayerPos.copy(player.group.position);

  controls.update();
  renderer.render(scene, camera);
  requestAnimationFrame(tick);
}
tick();

addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
});
