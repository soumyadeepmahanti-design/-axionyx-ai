import { useCallback, useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  Crosshair,
  Pause,
  Play,
  RotateCcw,
  Volume2,
  VolumeX,
  X,
  Zap,
} from 'lucide-react';

interface ThreeGameArenaProps {
  onClose: () => void;
}

type GameMode = 'title' | 'playing' | 'paused' | 'victory' | 'gameover';

interface HudSnapshot {
  score: number;
  bestScore: number;
  wave: number;
  coresCollected: number;
  coresTarget: number;
  dronesDestroyed: number;
  shield: number;
  combo: number;
  boostCharge: number;
}

const ARENA_RADIUS = 32;
const TARGET_WAVES = 3;
const BEST_SCORE_KEY = 'axiom_aegis_drift_best_v1';

const _tmpV1 = new THREE.Vector3();
const _tmpV2 = new THREE.Vector3();
const _tmpDummy = new THREE.Object3D();

function loadBestScore(): number {
  try {
    const raw = localStorage.getItem(BEST_SCORE_KEY);
    const n = raw ? Number(raw) : 0;
    return Number.isFinite(n) && n > 0 ? n : 0;
  } catch {
    return 0;
  }
}

function saveBestScore(score: number): void {
  try {
    localStorage.setItem(BEST_SCORE_KEY, String(score));
  } catch {
    // Ignore quota errors
  }
}

function groundHeightAt(x: number, z: number): number {
  const r = Math.hypot(x, z);
  const gentleDune = Math.sin(x * 0.14) * Math.cos(z * 0.14) * 0.28;
  const outerRim = r > ARENA_RADIUS ? Math.min(4.8, (r - ARENA_RADIUS) * 0.34) : 0;
  return gentleDune + outerRim;
}

function createTerrainTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#101827';
  ctx.fillRect(0, 0, 512, 512);

  ctx.strokeStyle = 'rgba(56, 189, 248, 0.14)';
  ctx.lineWidth = 1.5;
  for (let i = 0; i <= 512; i += 64) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i, 512);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, i);
    ctx.lineTo(512, i);
    ctx.stroke();
  }

  for (let i = 0; i < 650; i++) {
    const x = (i * 73) % 512;
    const y = (i * 137) % 512;
    ctx.fillStyle = i % 2 === 0 ? 'rgba(148, 163, 184, 0.06)' : 'rgba(15, 23, 42, 0.22)';
    ctx.fillRect(x, y, 3, 3);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(16, 16);
  return tex;
}

function createRadialShadowTex(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(64, 64, 8, 64, 64, 60);
  grad.addColorStop(0, 'rgba(2, 6, 23, 0.65)');
  grad.addColorStop(1, 'rgba(2, 6, 23, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function ThreeGameArena({ onClose }: ThreeGameArenaProps) {
  const mountRef = useRef<HTMLDivElement>(null);
  const [mode, setMode] = useState<GameMode>('title');
  const [muted, setMuted] = useState(false);
  const [autoFire, setAutoFire] = useState(false);
  const [waveBanner, setWaveBanner] = useState<string | null>(null);
  const [webglError, setWebglError] = useState<string | null>(null);
  const [hud, setHud] = useState<HudSnapshot>(() => ({
    score: 0,
    bestScore: loadBestScore(),
    wave: 1,
    coresCollected: 0,
    coresTarget: 6,
    dronesDestroyed: 0,
    shield: 3,
    combo: 1,
    boostCharge: 100,
  }));

  const modeRef = useRef<GameMode>('title');
  const mutedRef = useRef(false);
  const autoFireRef = useRef(false);
  modeRef.current = mode;
  mutedRef.current = muted;
  autoFireRef.current = autoFire;

  const touchInputRef = useRef({
    moveX: 0,
    moveZ: 0,
    boost: false,
    fire: false,
  });

  const resetGameRef = useRef<() => void>(() => {});
  const audioCtxRef = useRef<AudioContext | null>(null);
  const bannerTimerRef = useRef<number | null>(null);

  const showBanner = useCallback((label: string) => {
    setWaveBanner(label);
    if (bannerTimerRef.current !== null) window.clearTimeout(bannerTimerRef.current);
    bannerTimerRef.current = window.setTimeout(() => setWaveBanner(null), 1600);
  }, []);

  const playSfx = useCallback(
    (kind: 'collect' | 'boost' | 'hit' | 'wave' | 'victory' | 'laser' | 'destroy' | 'shield') => {
      if (mutedRef.current) return;
      try {
        const ctx = audioCtxRef.current ?? new AudioContext();
        audioCtxRef.current = ctx;
        if (ctx.state === 'suspended') void ctx.resume();
        const now = ctx.currentTime;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();

        if (kind === 'laser') {
          osc.type = 'triangle';
          osc.frequency.setValueAtTime(760, now);
          osc.frequency.exponentialRampToValueAtTime(220, now + 0.08);
          gain.gain.setValueAtTime(0.06, now);
          gain.gain.exponentialRampToValueAtTime(0.001, now + 0.09);
          osc.connect(gain);
          gain.connect(ctx.destination);
          osc.start(now);
          osc.stop(now + 0.095);
        } else if (kind === 'destroy') {
          osc.type = 'sawtooth';
          osc.frequency.setValueAtTime(280, now);
          osc.frequency.exponentialRampToValueAtTime(55, now + 0.19);
          gain.gain.setValueAtTime(0.11, now);
          gain.gain.exponentialRampToValueAtTime(0.001, now + 0.21);
          osc.connect(gain);
          gain.connect(ctx.destination);
          osc.start(now);
          osc.stop(now + 0.22);
        } else if (kind === 'collect' || kind === 'shield') {
          osc.type = 'sine';
          osc.frequency.setValueAtTime(kind === 'shield' ? 660 : 523.25, now);
          osc.frequency.exponentialRampToValueAtTime(kind === 'shield' ? 1046.5 : 880, now + 0.14);
          gain.gain.setValueAtTime(0.11, now);
          gain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
          osc.connect(gain);
          gain.connect(ctx.destination);
          osc.start(now);
          osc.stop(now + 0.17);
        } else if (kind === 'boost') {
          osc.type = 'sawtooth';
          osc.frequency.setValueAtTime(160, now);
          osc.frequency.exponentialRampToValueAtTime(380, now + 0.18);
          gain.gain.setValueAtTime(0.06, now);
          gain.gain.exponentialRampToValueAtTime(0.001, now + 0.2);
          osc.connect(gain);
          gain.connect(ctx.destination);
          osc.start(now);
          osc.stop(now + 0.21);
        } else if (kind === 'hit') {
          osc.type = 'square';
          osc.frequency.setValueAtTime(140, now);
          osc.frequency.exponentialRampToValueAtTime(48, now + 0.22);
          gain.gain.setValueAtTime(0.14, now);
          gain.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
          osc.connect(gain);
          gain.connect(ctx.destination);
          osc.start(now);
          osc.stop(now + 0.25);
        } else {
          osc.type = 'triangle';
          osc.frequency.setValueAtTime(440, now);
          osc.frequency.setValueAtTime(554.37, now + 0.08);
          osc.frequency.setValueAtTime(659.25, now + 0.16);
          gain.gain.setValueAtTime(0.12, now);
          gain.gain.exponentialRampToValueAtTime(0.001, now + 0.35);
          osc.connect(gain);
          gain.connect(ctx.destination);
          osc.start(now);
          osc.stop(now + 0.36);
        }
      } catch {
        // Ignore Web Audio lock
      }
    },
    []
  );

  const startNewMission = useCallback(() => {
    resetGameRef.current();
    setMode('playing');
    modeRef.current = 'playing';
    showBanner('WAVE 1 · ENGAGE');
    playSfx('wave');
  }, [playSfx, showBanner]);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    let renderer: THREE.WebGLRenderer;
    let isSoftwareGl = false;

    try {
      isSoftwareGl = (() => {
        const gl = document.createElement('canvas').getContext('webgl2');
        if (!gl) return true;
        const ext = gl.getExtension('WEBGL_debug_renderer_info');
        const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
        const gpu = String(gl.getParameter(param));
        gl.getExtension('WEBGL_lose_context')?.loseContext();
        return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
      })();

      renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl,
        powerPreference: 'high-performance',
      });
    } catch {
      setWebglError('WebGL 3D context could not be initialized on this browser.');
      return;
    }

    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.15;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.setSize(
      container.clientWidth || window.innerWidth,
      container.clientHeight || window.innerHeight
    );
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const skyColor = 0x090f1d;
    scene.background = new THREE.Color(skyColor);
    scene.fog = new THREE.FogExp2(skyColor, 0.013);

    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const envTex = pmremGenerator.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTex;
    pmremGenerator.dispose();

    const camera = new THREE.PerspectiveCamera(
      54,
      (container.clientWidth || window.innerWidth) / (container.clientHeight || window.innerHeight),
      0.1,
      200
    );

    const hemi = new THREE.HemisphereLight(0x93c5fd, 0x1e293b, 0.72);
    scene.add(hemi);

    const sun = new THREE.DirectionalLight(0xfff4de, 2.25);
    sun.position.set(18, 28, 16);
    sun.castShadow = !isSoftwareGl;
    sun.shadow.mapSize.width = 1024;
    sun.shadow.mapSize.height = 1024;
    sun.shadow.camera.near = 2;
    sun.shadow.camera.far = 78;
    sun.shadow.camera.left = -32;
    sun.shadow.camera.right = 32;
    sun.shadow.camera.top = 32;
    sun.shadow.camera.bottom = -32;
    sun.shadow.bias = -0.0005;
    scene.add(sun);

    // Subtle Distant Starfield Canopy
    const starCount = 420;
    const starPositions = new Float32Array(starCount * 3);
    for (let i = 0; i < starCount; i++) {
      const a = (i * 2.39996) % (Math.PI * 2);
      const r = 48 + ((i * 37) % 60);
      starPositions[i * 3] = Math.cos(a) * r;
      starPositions[i * 3 + 1] = 14 + ((i * 19) % 45);
      starPositions[i * 3 + 2] = Math.sin(a) * r;
    }
    const starGeo = new THREE.BufferGeometry();
    starGeo.setAttribute('position', new THREE.BufferAttribute(starPositions, 3));
    const starMat = new THREE.PointsMaterial({ color: 0xbae6fd, size: 0.45, transparent: true, opacity: 0.7 });
    const stars = new THREE.Points(starGeo, starMat);
    scene.add(stars);

    const terrainTex = createTerrainTexture();
    terrainTex.anisotropy = renderer.capabilities.getMaxAnisotropy();
    const shadowTex = createRadialShadowTex();

    const terrainGeo = new THREE.PlaneGeometry(165, 165, 56, 56);
    terrainGeo.rotateX(-Math.PI / 2);
    const posAttr = terrainGeo.attributes.position;
    for (let i = 0; i < posAttr.count; i++) {
      const vx = posAttr.getX(i);
      const vz = posAttr.getZ(i);
      posAttr.setY(i, groundHeightAt(vx, vz));
    }
    terrainGeo.computeVertexNormals();
    const terrainMat = new THREE.MeshStandardMaterial({
      map: terrainTex,
      roughness: 0.85,
      metalness: 0.14,
    });
    const terrainMesh = new THREE.Mesh(terrainGeo, terrainMat);
    terrainMesh.receiveShadow = true;
    scene.add(terrainMesh);

    const ringGeo = new THREE.RingGeometry(ARENA_RADIUS - 0.35, ARENA_RADIUS, 72);
    ringGeo.rotateX(-Math.PI / 2);
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.48,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    });
    const ringMesh = new THREE.Mesh(ringGeo, ringMat);
    ringMesh.position.y = 0.24;
    scene.add(ringMesh);

    // 4 Cardinal Hyper-Boost Pads
    const padCoords: Array<[number, number]> = [
      [0, -18],
      [18, 0],
      [0, 18],
      [-18, 0],
    ];
    const padGeo = new THREE.TorusGeometry(1.55, 0.14, 12, 32);
    padGeo.rotateX(Math.PI / 2);
    const padMat = new THREE.MeshStandardMaterial({
      color: 0x22d3ee,
      emissive: 0x06b6d4,
      emissiveIntensity: 1.5,
      roughness: 0.2,
    });
    const padDiscGeo = new THREE.CircleGeometry(1.4, 24);
    padDiscGeo.rotateX(-Math.PI / 2);
    const padDiscMat = new THREE.MeshBasicMaterial({
      color: 0x0891b2,
      transparent: true,
      opacity: 0.28,
    });
    const boostPads: Array<{ x: number; z: number; ring: THREE.Mesh; cooldown: number }> = [];
    for (const [px, pz] of padCoords) {
      const pY = groundHeightAt(px, pz) + 0.18;
      const pRing = new THREE.Mesh(padGeo, padMat);
      pRing.position.set(px, pY, pz);
      const pDisc = new THREE.Mesh(padDiscGeo, padDiscMat);
      pDisc.position.set(px, pY - 0.04, pz);
      scene.add(pRing, pDisc);
      boostPads.push({ x: px, z: pz, ring: pRing, cooldown: 0 });
    }

    // Perimeter Rock Monoliths (InstancedMesh)
    const rockCount = 40;
    const rockGeo = new THREE.ConeGeometry(1.6, 5.5, 6);
    rockGeo.translate(0, 2.75, 0);
    const rockMat = new THREE.MeshStandardMaterial({
      color: 0x334155,
      roughness: 0.88,
      metalness: 0.08,
      flatShading: true,
    });
    const rockInst = new THREE.InstancedMesh(rockGeo, rockMat, rockCount);
    const rockColor = new THREE.Color();
    for (let i = 0; i < rockCount; i++) {
      const angle = (i / rockCount) * Math.PI * 2;
      const dist = ARENA_RADIUS + 4.5 + ((i * 19) % 12);
      const rx = Math.cos(angle) * dist;
      const rz = Math.sin(angle) * dist;
      _tmpDummy.position.set(rx, groundHeightAt(rx, rz) - 0.3, rz);
      _tmpDummy.rotation.set(0, angle + i * 0.7, 0);
      const sXZ = 0.85 + ((i * 7) % 30) * 0.01;
      const sY = 0.75 + ((i * 13) % 45) * 0.015;
      _tmpDummy.scale.set(sXZ, sY, sXZ);
      _tmpDummy.updateMatrix();
      rockInst.setMatrixAt(i, _tmpDummy.matrix);
      rockColor.setHSL(0.6, 0.16, 0.22 + ((i * 11) % 10) * 0.012);
      rockInst.setColorAt(i, rockColor);
    }
    rockInst.instanceMatrix.needsUpdate = true;
    if (rockInst.instanceColor) rockInst.instanceColor.needsUpdate = true;
    rockInst.computeBoundingSphere();
    scene.add(rockInst);

    // Composite Player Craft ("Aegis Striker")
    const playerGroup = new THREE.Group();
    const hullMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, metalness: 0.82, roughness: 0.22 });
    const wingMat = new THREE.MeshStandardMaterial({ color: 0x1e3a8a, metalness: 0.5, roughness: 0.42 });
    const canopyMat = new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      metalness: 0.25,
      roughness: 0.1,
      emissive: 0x0369a1,
      emissiveIntensity: 0.45,
    });
    const exhaustMat = new THREE.MeshStandardMaterial({
      color: 0x7dd3fc,
      emissive: 0x0ea5e9,
      emissiveIntensity: 1.9,
      roughness: 0.2,
    });

    const hullShape = new THREE.Shape();
    hullShape.moveTo(0, -1.2);
    hullShape.lineTo(0.42, -0.2);
    hullShape.lineTo(0.28, 1.0);
    hullShape.lineTo(-0.28, 1.0);
    hullShape.lineTo(-0.42, -0.2);
    hullShape.closePath();
    const hullGeo = new THREE.ExtrudeGeometry(hullShape, {
      depth: 0.36,
      bevelEnabled: true,
      bevelThickness: 0.06,
      bevelSize: 0.05,
      bevelSegments: 2,
    });
    hullGeo.center();
    hullGeo.rotateX(Math.PI / 2);
    const hullMesh = new THREE.Mesh(hullGeo, hullMat);
    hullMesh.castShadow = true;

    const wingGeo = new THREE.BoxGeometry(2.35, 0.08, 0.65);
    const wingMesh = new THREE.Mesh(wingGeo, wingMat);
    wingMesh.position.set(0, -0.02, 0.2);
    wingMesh.castShadow = true;

    const canopyGeo = new THREE.CapsuleGeometry(0.2, 0.55, 6, 12);
    canopyGeo.rotateX(Math.PI / 2);
    const canopyMesh = new THREE.Mesh(canopyGeo, canopyMat);
    canopyMesh.position.set(0, 0.24, -0.1);

    const podGeo = new THREE.CylinderGeometry(0.14, 0.17, 0.85, 14);
    podGeo.rotateX(Math.PI / 2);
    const podL = new THREE.Mesh(podGeo, hullMat);
    podL.position.set(-0.55, -0.04, 0.42);
    const podR = new THREE.Mesh(podGeo, hullMat);
    podR.position.set(0.55, -0.04, 0.42);

    const thrusterGeo = new THREE.ConeGeometry(0.13, 0.38, 12);
    thrusterGeo.rotateX(Math.PI / 2);
    const exL = new THREE.Mesh(thrusterGeo, exhaustMat);
    exL.position.set(-0.55, -0.04, 1.02);
    const exR = new THREE.Mesh(thrusterGeo, exhaustMat);
    exR.position.set(0.55, -0.04, 1.02);

    const finGeo = new THREE.BoxGeometry(0.06, 0.38, 0.42);
    const finMesh = new THREE.Mesh(finGeo, wingMat);
    finMesh.position.set(0, 0.25, 0.72);

    playerGroup.add(hullMesh, wingMesh, canopyMesh, podL, podR, exL, exR, finMesh);
    scene.add(playerGroup);

    const playerShadow = new THREE.Mesh(
      new THREE.PlaneGeometry(2.6, 2.6).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false, opacity: 0.65 })
    );
    scene.add(playerShadow);

    // Pooled Plasma Bolts (18 projectiles)
    const boltGeo = new THREE.CylinderGeometry(0.08, 0.08, 0.9, 8);
    boltGeo.rotateX(Math.PI / 2);
    const boltMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8 });
    const bolts: Array<{ mesh: THREE.Mesh; vel: THREE.Vector3; life: number }> = [];
    for (let i = 0; i < 18; i++) {
      const bm = new THREE.Mesh(boltGeo, boltMat);
      bm.visible = false;
      scene.add(bm);
      bolts.push({ mesh: bm, vel: new THREE.Vector3(), life: 0 });
    }

    // Pooled Particle Bursts (32 particles)
    const particleGeo = new THREE.OctahedronGeometry(0.17, 0);
    const particleMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8 });
    const particles: Array<{ mesh: THREE.Mesh; vel: THREE.Vector3; life: number }> = [];
    for (let i = 0; i < 32; i++) {
      const pm = new THREE.Mesh(particleGeo, particleMat.clone());
      pm.visible = false;
      scene.add(pm);
      particles.push({ mesh: pm, vel: new THREE.Vector3(), life: 0 });
    }
    const spawnBurst = (pos: THREE.Vector3, colorHex: number) => {
      let spawned = 0;
      for (const p of particles) {
        if (p.life <= 0 && spawned < 10) {
          p.life = 0.45;
          p.mesh.visible = true;
          p.mesh.position.copy(pos);
          (p.mesh.material as THREE.MeshBasicMaterial).color.setHex(colorHex);
          const a = (spawned / 10) * Math.PI * 2;
          p.vel.set(Math.cos(a) * 6.5, 3.2 + (spawned % 3) * 1.5, Math.sin(a) * 6.5);
          spawned++;
        }
      }
    };

    // Pooled Shield Repair Orbs (3 orbs)
    const orbGeo = new THREE.IcosahedronGeometry(0.45, 0);
    const orbMat = new THREE.MeshStandardMaterial({
      color: 0x34d399,
      emissive: 0x10b981,
      emissiveIntensity: 1.4,
      roughness: 0.15,
    });
    const shieldOrbs: Array<{ mesh: THREE.Mesh; active: boolean; life: number }> = [];
    for (let i = 0; i < 3; i++) {
      const om = new THREE.Mesh(orbGeo, orbMat);
      om.visible = false;
      scene.add(om);
      shieldOrbs.push({ mesh: om, active: false, life: 0 });
    }
    const spawnShieldOrb = (pos: THREE.Vector3) => {
      const slot = shieldOrbs.find((o) => !o.active);
      if (!slot) return;
      slot.active = true;
      slot.life = 9;
      slot.mesh.position.set(pos.x, groundHeightAt(pos.x, pos.z) + 1.25, pos.z);
      slot.mesh.visible = true;
    };

    // Energy Cores & Sentinel Drones Pools
    interface CoreObj {
      group: THREE.Group;
      ring1: THREE.Mesh;
      ring2: THREE.Mesh;
      active: boolean;
    }
    interface DroneObj {
      group: THREE.Group;
      gyro: THREE.Mesh;
      telegraph: THREE.Mesh;
      vel: THREE.Vector3;
      windupTimer: number;
      dashTimer: number;
      cooldown: number;
      respawnTimer: number;
      hp: number;
      active: boolean;
    }

    const cores: CoreObj[] = [];
    const coreCrystalGeo = new THREE.OctahedronGeometry(0.55, 0);
    const coreRingGeo = new THREE.TorusGeometry(0.85, 0.045, 10, 28);
    const coreCrystalMat = new THREE.MeshStandardMaterial({
      color: 0xfde047,
      emissive: 0xf59e0b,
      emissiveIntensity: 1.3,
      roughness: 0.15,
    });
    const coreRingMat = new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      metalness: 0.85,
      roughness: 0.25,
    });

    for (let i = 0; i < 9; i++) {
      const g = new THREE.Group();
      const c = new THREE.Mesh(coreCrystalGeo, coreCrystalMat);
      const r1 = new THREE.Mesh(coreRingGeo, coreRingMat);
      const r2 = new THREE.Mesh(coreRingGeo, coreRingMat);
      r2.rotation.x = Math.PI / 2;
      g.add(c, r1, r2);
      g.visible = false;
      scene.add(g);
      cores.push({ group: g, ring1: r1, ring2: r2, active: false });
    }

    const drones: DroneObj[] = [];
    const droneBodyGeo = new THREE.IcosahedronGeometry(0.65, 1);
    const droneGyroGeo = new THREE.TorusGeometry(1.05, 0.08, 10, 28);
    droneGyroGeo.rotateX(Math.PI / 2);
    const droneEyeGeo = new THREE.SphereGeometry(0.24, 12, 12);
    const droneTeleGeo = new THREE.RingGeometry(1.1, 1.35, 32);
    droneTeleGeo.rotateX(-Math.PI / 2);

    const droneBodyMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, metalness: 0.8, roughness: 0.3 });
    const droneGyroMat = new THREE.MeshStandardMaterial({
      color: 0xef4444,
      emissive: 0x991b1b,
      emissiveIntensity: 0.75,
      roughness: 0.35,
    });
    const droneEyeMat = new THREE.MeshBasicMaterial({ color: 0xf87171 });

    for (let i = 0; i < 9; i++) {
      const g = new THREE.Group();
      const b = new THREE.Mesh(droneBodyGeo, droneBodyMat);
      b.castShadow = true;
      const gyro = new THREE.Mesh(droneGyroGeo, droneGyroMat);
      const eye = new THREE.Mesh(droneEyeGeo, droneEyeMat);
      eye.position.z = 0.55;
      const tele = new THREE.Mesh(
        droneTeleGeo,
        new THREE.MeshBasicMaterial({ color: 0xfef08a, transparent: true, opacity: 0 })
      );
      tele.position.y = -0.7;
      g.add(b, gyro, eye, tele);
      g.visible = false;
      scene.add(g);
      drones.push({
        group: g,
        gyro,
        telegraph: tele,
        vel: new THREE.Vector3(),
        windupTimer: 0,
        dashTimer: 0,
        cooldown: 1.5 + i * 0.4,
        respawnTimer: 0,
        hp: 2,
        active: false,
      });
    }

    // Simulation state
    const playerPos = new THREE.Vector3(0, 1.0, 0);
    const playerVel = new THREE.Vector3();
    let playerYaw = 0;
    let sim = {
      score: 0,
      bestScore: loadBestScore(),
      wave: 1,
      coresCollected: 0,
      coresTarget: 6,
      dronesDestroyed: 0,
      shield: 3,
      combo: 1,
      comboTimer: 0,
      boostCharge: 100,
      padSurgeTimer: 0,
      fireCooldown: 0,
      invulnTimer: 0,
      hitstopTimer: 0,
      shakeAmount: 0,
    };

    const spawnWave = (waveNum: number) => {
      const targetCores = 5 + waveNum;
      sim.coresCollected = 0;
      sim.coresTarget = targetCores;
      cores.forEach((c, idx) => {
        if (idx < targetCores) {
          const angle = (idx / targetCores) * Math.PI * 2 + waveNum * 0.55;
          const rad = 8.5 + (idx % 3) * 6.8;
          const cx = Math.cos(angle) * rad;
          const cz = Math.sin(angle) * rad;
          c.group.position.set(cx, groundHeightAt(cx, cz) + 1.35, cz);
          c.group.visible = true;
          c.active = true;
        } else {
          c.group.visible = false;
          c.active = false;
        }
      });

      const droneCount = 2 + waveNum * 2;
      drones.forEach((d, idx) => {
        if (idx < droneCount) {
          const angle = (idx / droneCount) * Math.PI * 2 + 0.4;
          const rad = 17 + (idx % 2) * 7;
          const dx = Math.cos(angle) * rad;
          const dz = Math.sin(angle) * rad;
          d.group.position.set(dx, groundHeightAt(dx, dz) + 1.2, dz);
          d.group.visible = true;
          d.active = true;
          d.hp = 1 + Math.floor(waveNum / 2);
          d.respawnTimer = 0;
          d.windupTimer = 0;
          d.dashTimer = 0;
          d.cooldown = 1.2 + idx * 0.45;
          d.vel.set(0, 0, 0);
        } else {
          d.group.visible = false;
          d.active = false;
          d.respawnTimer = 0;
        }
      });
    };

    const syncHud = () => {
      if (sim.score > sim.bestScore) {
        sim.bestScore = sim.score;
        saveBestScore(sim.bestScore);
      }
      setHud({
        score: sim.score,
        bestScore: sim.bestScore,
        wave: sim.wave,
        coresCollected: sim.coresCollected,
        coresTarget: sim.coresTarget,
        dronesDestroyed: sim.dronesDestroyed,
        shield: sim.shield,
        combo: sim.combo,
        boostCharge: Math.round(sim.boostCharge),
      });
    };

    const resetGame = () => {
      playerPos.set(0, groundHeightAt(0, 0) + 1.0, 0);
      playerVel.set(0, 0, 0);
      playerYaw = 0;
      for (const b of bolts) {
        b.life = 0;
        b.mesh.visible = false;
      }
      for (const o of shieldOrbs) {
        o.active = false;
        o.mesh.visible = false;
      }
      sim = {
        score: 0,
        bestScore: loadBestScore(),
        wave: 1,
        coresCollected: 0,
        coresTarget: 6,
        dronesDestroyed: 0,
        shield: 3,
        combo: 1,
        comboTimer: 0,
        boostCharge: 100,
        padSurgeTimer: 0,
        fireCooldown: 0,
        invulnTimer: 0,
        hitstopTimer: 0,
        shakeAmount: 0,
      };
      spawnWave(1);
      syncHud();
    };
    resetGameRef.current = resetGame;
    resetGame();

    const firePlasmaBlasters = () => {
      const fwdX = -Math.sin(playerYaw);
      const fwdZ = -Math.cos(playerYaw);
      const rightX = Math.cos(playerYaw);
      const rightZ = -Math.sin(playerYaw);
      const offsets = [-0.55, 0.55];
      let fired = false;

      for (const side of offsets) {
        const slot = bolts.find((b) => b.life <= 0);
        if (!slot) break;
        slot.life = 1.0;
        slot.mesh.visible = true;
        slot.mesh.position.set(
          playerPos.x + rightX * side + fwdX * 0.9,
          playerPos.y,
          playerPos.z + rightZ * side + fwdZ * 0.9
        );
        slot.mesh.rotation.y = playerYaw;
        slot.vel.set(fwdX * 38, 0, fwdZ * 38);
        fired = true;
      }
      if (fired) playSfx('laser');
    };

    const held: Record<string, boolean> = {};
    const justPressed: Record<string, boolean> = {};
    let pointerDown = false;

    const onKeyDown = (e: KeyboardEvent) => {
      if (!held[e.code]) justPressed[e.code] = true;
      held[e.code] = true;
      if (e.code === 'Escape' || e.code === 'KeyP') {
        if (modeRef.current === 'playing') {
          setMode('paused');
          modeRef.current = 'paused';
        } else if (modeRef.current === 'paused') {
          setMode('playing');
          modeRef.current = 'playing';
        }
      } else if (e.code === 'Enter' || e.code === 'Space') {
        if (
          modeRef.current === 'title' ||
          modeRef.current === 'gameover' ||
          modeRef.current === 'victory'
        ) {
          e.preventDefault();
          startNewMission();
        }
      } else if (e.code === 'KeyM') {
        setMuted((v) => !v);
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      held[e.code] = false;
    };
    const onPointerDown = (e: PointerEvent) => {
      if (e.button === 0 && modeRef.current === 'playing') {
        pointerDown = true;
      }
    };
    const onPointerUp = () => {
      pointerDown = false;
    };
    const onBlur = () => {
      pointerDown = false;
      for (const k of Object.keys(held)) held[k] = false;
      for (const k of Object.keys(justPressed)) justPressed[k] = false;
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('blur', onBlur);

    const clock = new THREE.Clock();
    let frameId = 0;
    let disposed = false;
    let hudTick = 0;

    function afterDraw(cb: () => void) {
      const gl = renderer.getContext() as WebGL2RenderingContext | null;
      if (!gl || typeof gl.fenceSync !== 'function') {
        frameId = window.setTimeout(cb, 80);
        return;
      }
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      if (!sync) {
        frameId = window.setTimeout(cb, 80);
        return;
      }
      gl.flush();
      const poll = () => {
        if (disposed) return;
        const status = gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (status === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    }

    const tick = () => {
      if (disposed) return;
      const rawDt = clock.getDelta();
      const dt = Math.min(rawDt, 0.05);
      const elapsed = clock.elapsedTime;
      const currentMode = modeRef.current;

      stars.rotation.y += 0.015 * dt;

      if (currentMode === 'title') {
        const orbitAngle = elapsed * 0.25;
        camera.position.set(Math.cos(orbitAngle) * 14, 7.5, Math.sin(orbitAngle) * 14);
        camera.lookAt(0, 1.5, 0);
        playerGroup.position.set(0, groundHeightAt(0, 0) + 1.2 + Math.sin(elapsed * 2) * 0.16, 0);
        playerGroup.rotation.set(0, elapsed * 0.4, Math.sin(elapsed * 1.4) * 0.08);
        playerShadow.position.set(0, groundHeightAt(0, 0) + 0.18, 0);
      } else if (currentMode === 'playing') {
        if (sim.hitstopTimer > 0) {
          sim.hitstopTimer -= dt;
        } else {
          const kbMoveX =
            (held['KeyD'] || held['ArrowRight'] ? 1 : 0) -
            (held['KeyA'] || held['ArrowLeft'] ? 1 : 0);
          const kbMoveZ =
            (held['KeyS'] || held['ArrowDown'] ? 1 : 0) -
            (held['KeyW'] || held['ArrowUp'] ? 1 : 0);

          const moveX = THREE.MathUtils.clamp(kbMoveX + touchInputRef.current.moveX, -1, 1);
          const moveZ = THREE.MathUtils.clamp(kbMoveZ + touchInputRef.current.moveZ, -1, 1);

          if (sim.padSurgeTimer > 0) sim.padSurgeTimer -= dt;
          const wantsBoost = held['Space'] || justPressed['Space'] || touchInputRef.current.boost;

          let boostMult = 1;
          if (sim.padSurgeTimer > 0) {
            boostMult = 2.05;
          } else if (wantsBoost && sim.boostCharge > 8) {
            boostMult = 1.9;
            if (justPressed['Space']) playSfx('boost');
            sim.boostCharge = Math.max(0, sim.boostCharge - 46 * dt);
          } else {
            sim.boostCharge = Math.min(100, sim.boostCharge + 28 * dt);
          }
          justPressed['Space'] = false;

          // Dynamic Hyper-Drift FOV surge
          const targetFov = boostMult > 1 ? 63 : 54;
          if (Math.abs(camera.fov - targetFov) > 0.05) {
            camera.fov = THREE.MathUtils.lerp(camera.fov, targetFov, 1 - Math.exp(-8 * dt));
            camera.updateProjectionMatrix();
          }

          _tmpV1.set(moveX, 0, moveZ);
          if (_tmpV1.lengthSq() > 0) {
            _tmpV1.normalize();
            const targetYaw = Math.atan2(-_tmpV1.x, -_tmpV1.z);
            const diff = Math.atan2(Math.sin(targetYaw - playerYaw), Math.cos(targetYaw - playerYaw));
            playerYaw += diff * (1 - Math.exp(-12 * dt));
            playerVel.x = THREE.MathUtils.lerp(
              playerVel.x,
              _tmpV1.x * 17.5 * boostMult,
              1 - Math.exp(-10 * dt)
            );
            playerVel.z = THREE.MathUtils.lerp(
              playerVel.z,
              _tmpV1.z * 17.5 * boostMult,
              1 - Math.exp(-10 * dt)
            );
          } else {
            playerVel.multiplyScalar(Math.exp(-6.5 * dt));
          }

          playerPos.x += playerVel.x * dt;
          playerPos.z += playerVel.z * dt;
          const distFromCenter = Math.hypot(playerPos.x, playerPos.z);
          if (distFromCenter > ARENA_RADIUS - 1.2) {
            const clampScale = (ARENA_RADIUS - 1.2) / distFromCenter;
            playerPos.x *= clampScale;
            playerPos.z *= clampScale;
            playerVel.multiplyScalar(-0.3);
          }
          const gY = groundHeightAt(playerPos.x, playerPos.z);
          playerPos.y = gY + 1.05 + Math.sin(elapsed * 4.5) * 0.08;

          playerGroup.position.copy(playerPos);
          playerGroup.rotation.y = playerYaw;
          playerGroup.rotation.z = THREE.MathUtils.clamp(-moveX * 0.28, -0.38, 0.38);
          playerShadow.position.set(playerPos.x, gY + 0.16, playerPos.z);

          const exhaustScale =
            boostMult > 1 ? 1.85 : 0.9 + Math.min(0.45, playerVel.length() * 0.022);
          exL.scale.set(1, 1, exhaustScale);
          exR.scale.set(1, 1, exhaustScale);

          // Twin Plasma Blasters
          if (sim.fireCooldown > 0) sim.fireCooldown -= dt;
          const wantsFire =
            pointerDown ||
            held['KeyF'] ||
            held['KeyJ'] ||
            autoFireRef.current ||
            touchInputRef.current.fire;
          if (wantsFire && sim.fireCooldown <= 0) {
            firePlasmaBlasters();
            sim.fireCooldown = 0.18;
          }

          // Arena Boost Pads check
          for (const pad of boostPads) {
            pad.ring.rotation.z += 1.6 * dt;
            if (pad.cooldown > 0) pad.cooldown -= dt;
            if (pad.cooldown <= 0 && Math.hypot(playerPos.x - pad.x, playerPos.z - pad.z) < 2.2) {
              pad.cooldown = 1.6;
              sim.padSurgeTimer = 1.1;
              sim.boostCharge = 100;
              spawnBurst(playerPos, 0x22d3ee);
              playSfx('boost');
              syncHud();
            }
          }

          if (sim.invulnTimer > 0) {
            sim.invulnTimer -= dt;
            hullMat.emissive.setHex(Math.floor(elapsed * 20) % 2 === 0 ? 0xf87171 : 0x000000);
          } else {
            hullMat.emissive.setHex(0x000000);
          }

          if (sim.comboTimer > 0) {
            sim.comboTimer -= dt;
            if (sim.comboTimer <= 0) sim.combo = 1;
          }

          // Shield Repair Orbs
          for (const orb of shieldOrbs) {
            if (!orb.active) continue;
            orb.life -= dt;
            orb.mesh.rotation.y += 2.8 * dt;
            if (orb.life <= 0) {
              orb.active = false;
              orb.mesh.visible = false;
              continue;
            }
            if (orb.mesh.position.distanceTo(playerPos) < 2.0) {
              orb.active = false;
              orb.mesh.visible = false;
              sim.shield = Math.min(3, sim.shield + 1);
              sim.score += 75;
              spawnBurst(orb.mesh.position, 0x34d399);
              playSfx('shield');
              syncHud();
            }
          }

          // Plasma Bolt updates & Drone Hits
          for (const b of bolts) {
            if (b.life <= 0) continue;
            b.life -= dt;
            b.mesh.position.addScaledVector(b.vel, dt);
            if (b.life <= 0 || Math.hypot(b.mesh.position.x, b.mesh.position.z) > ARENA_RADIUS + 4) {
              b.life = 0;
              b.mesh.visible = false;
              continue;
            }
            for (const d of drones) {
              if (!d.active) continue;
              if (b.mesh.position.distanceTo(d.group.position) < 1.35) {
                b.life = 0;
                b.mesh.visible = false;
                d.hp -= 1;
                spawnBurst(b.mesh.position, 0x38bdf8);
                if (d.hp <= 0) {
                  d.active = false;
                  d.group.visible = false;
                  d.respawnTimer = 2.6;
                  sim.dronesDestroyed += 1;
                  sim.score += 150 * sim.combo;
                  sim.combo = Math.min(6, sim.combo + 1);
                  sim.comboTimer = 4.5;
                  sim.shakeAmount = Math.max(sim.shakeAmount, 0.35);
                  spawnBurst(d.group.position, 0xf97316);
                  playSfx('destroy');
                  if (sim.shield < 3 && sim.dronesDestroyed % 2 === 1) {
                    spawnShieldOrb(d.group.position);
                  }
                  syncHud();
                } else {
                  playSfx('laser');
                }
                break;
              }
            }
          }

          // Energy Core collection
          for (const c of cores) {
            if (!c.active) continue;
            c.ring1.rotation.y += 2.2 * dt;
            c.ring2.rotation.x += 1.9 * dt;
            if (c.group.position.distanceTo(playerPos) < 2.1) {
              c.active = false;
              c.group.visible = false;
              sim.coresCollected += 1;
              sim.score += 100 * sim.combo;
              sim.combo = Math.min(6, sim.combo + 1);
              sim.comboTimer = 4.5;
              spawnBurst(c.group.position, 0xfde047);
              playSfx('collect');
              syncHud();

              if (sim.coresCollected >= sim.coresTarget) {
                if (sim.wave >= TARGET_WAVES) {
                  playSfx('victory');
                  setMode('victory');
                  modeRef.current = 'victory';
                } else {
                  sim.wave += 1;
                  sim.score += 400;
                  showBanner(`WAVE ${sim.wave} · HYPER DRIFT`);
                  playSfx('wave');
                  spawnWave(sim.wave);
                  syncHud();
                }
              }
            }
          }

          // Sentinel Drone AI & Respawns
          const droneSpeed = 6.2 + sim.wave * 1.4;
          for (const d of drones) {
            if (!d.active) {
              if (d.respawnTimer > 0) {
                d.respawnTimer -= dt;
                if (d.respawnTimer <= 0) {
                  const angle = Math.random() * Math.PI * 2;
                  const rx = Math.cos(angle) * (ARENA_RADIUS - 3);
                  const rz = Math.sin(angle) * (ARENA_RADIUS - 3);
                  d.group.position.set(rx, groundHeightAt(rx, rz) + 1.2, rz);
                  d.group.visible = true;
                  d.active = true;
                  d.hp = 1 + Math.floor(sim.wave / 2);
                  d.windupTimer = 0;
                  d.dashTimer = 0;
                  d.cooldown = 1.6;
                }
              }
              continue;
            }

            d.gyro.rotation.y += 4.5 * dt;
            const teleMat = d.telegraph.material as THREE.MeshBasicMaterial;

            if (d.windupTimer > 0) {
              d.windupTimer -= dt;
              teleMat.opacity = 0.75;
              d.telegraph.scale.setScalar(1 + (0.65 - d.windupTimer) * 1.1);
              if (d.windupTimer <= 0) {
                teleMat.opacity = 0;
                _tmpV2.copy(playerPos).sub(d.group.position).setY(0).normalize();
                d.vel.copy(_tmpV2).multiplyScalar(droneSpeed * 2.1);
                d.dashTimer = 0.65;
              }
            } else if (d.dashTimer > 0) {
              d.dashTimer -= dt;
              d.group.position.addScaledVector(d.vel, dt);
              if (d.dashTimer <= 0) {
                d.cooldown = Math.max(1.2, 2.6 - sim.wave * 0.3);
              }
            } else {
              _tmpV2.copy(playerPos).sub(d.group.position);
              const dist = _tmpV2.length();
              _tmpV2.setY(0).normalize();
              d.group.position.addScaledVector(_tmpV2, droneSpeed * 0.55 * dt);
              d.cooldown -= dt;
              if (d.cooldown <= 0 && dist < 15) {
                d.windupTimer = 0.65;
              }
            }

            d.group.position.y = groundHeightAt(d.group.position.x, d.group.position.z) + 1.15;
            d.group.lookAt(playerPos.x, d.group.position.y, playerPos.z);

            if (sim.invulnTimer <= 0 && d.group.position.distanceTo(playerPos) < 1.65) {
              sim.shield -= 1;
              sim.combo = 1;
              sim.invulnTimer = 1.4;
              sim.hitstopTimer = 0.048;
              sim.shakeAmount = 0.85;
              spawnBurst(playerPos, 0xef4444);
              playSfx('hit');
              syncHud();
              if (sim.shield <= 0) {
                setMode('gameover');
                modeRef.current = 'gameover';
              }
            }
          }
        }

        for (const p of particles) {
          if (p.life > 0) {
            p.life -= dt;
            p.mesh.position.addScaledVector(p.vel, dt);
            p.vel.y -= 9.8 * dt;
            p.mesh.scale.setScalar(Math.max(0.01, p.life * 2));
            if (p.life <= 0) p.mesh.visible = false;
          }
        }

        sim.shakeAmount = Math.max(0, sim.shakeAmount - 2.8 * dt);
        const shakeX = (Math.random() - 0.5) * sim.shakeAmount;
        const shakeY = (Math.random() - 0.5) * sim.shakeAmount * 0.6;
        _tmpV1.set(playerPos.x + shakeX, playerPos.y + 11.5 + shakeY, playerPos.z + 13.5);
        camera.position.lerp(_tmpV1, 1 - Math.exp(-6.5 * dt));
        camera.lookAt(playerPos.x, playerPos.y + 0.5, playerPos.z);

        hudTick += dt;
        if (hudTick >= 0.12) {
          hudTick = 0;
          syncHud();
        }
      }

      renderer.render(scene, camera);

      if (isSoftwareGl) {
        afterDraw(tick);
      } else {
        frameId = requestAnimationFrame(tick);
      }
    };

    tick();

    const onResize = () => {
      const w = container.clientWidth || window.innerWidth;
      const h = container.clientHeight || window.innerHeight;
      if (w <= 0 || h <= 0) return;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };
    const resizeObserver = new ResizeObserver(onResize);
    resizeObserver.observe(container);
    window.addEventListener('resize', onResize);

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      if (bannerTimerRef.current !== null) window.clearTimeout(bannerTimerRef.current);
      resizeObserver.disconnect();
      window.removeEventListener('resize', onResize);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('blur', onBlur);
      starGeo.dispose();
      starMat.dispose();
      terrainGeo.dispose();
      terrainMat.dispose();
      terrainTex.dispose();
      shadowTex.dispose();
      ringGeo.dispose();
      ringMat.dispose();
      padGeo.dispose();
      padMat.dispose();
      padDiscGeo.dispose();
      padDiscMat.dispose();
      rockGeo.dispose();
      rockMat.dispose();
      hullGeo.dispose();
      wingGeo.dispose();
      canopyGeo.dispose();
      podGeo.dispose();
      thrusterGeo.dispose();
      finGeo.dispose();
      boltGeo.dispose();
      boltMat.dispose();
      orbGeo.dispose();
      orbMat.dispose();
      coreCrystalGeo.dispose();
      coreRingGeo.dispose();
      droneBodyGeo.dispose();
      droneGyroGeo.dispose();
      droneEyeGeo.dispose();
      droneTeleGeo.dispose();
      particleGeo.dispose();
      playerShadow.geometry.dispose();
      (playerShadow.material as THREE.Material).dispose();
      hullMat.dispose();
      wingMat.dispose();
      canopyMat.dispose();
      exhaustMat.dispose();
      particleMat.dispose();
      for (const p of particles) (p.mesh.material as THREE.Material).dispose();
      coreCrystalMat.dispose();
      coreRingMat.dispose();
      droneBodyMat.dispose();
      droneGyroMat.dispose();
      droneEyeMat.dispose();
      for (const d of drones) (d.telegraph.material as THREE.Material).dispose();
      envTex.dispose();
      renderer.dispose();
      if (audioCtxRef.current) {
        audioCtxRef.current.close().catch(() => {});
        audioCtxRef.current = null;
      }
    };
  }, [playSfx, showBanner, startNewMission]);

  return (
    <div className="fixed inset-0 z-50 w-screen h-screen overflow-hidden bg-[#090F1D] select-none">
      <div ref={mountRef} className="w-full h-full" />

      {webglError && (
        <div className="fixed inset-0 flex items-center justify-center bg-[#090F1D] p-6 text-center">
          <div className="max-w-sm rounded-2xl border border-slate-700 bg-[#111827] p-6 space-y-3 text-slate-200">
            <p className="text-sm font-semibold">{webglError}</p>
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl bg-sky-500 text-slate-950 text-xs font-bold cursor-pointer"
            >
              Exit Game
            </button>
          </div>
        </div>
      )}

      {/* Title Screen Overlay */}
      {mode === 'title' && (
        <div className="fixed inset-0 flex flex-col items-center justify-between px-6 py-10 bg-[#070B14]/45">
          <div className="w-full flex justify-end">
            <button
              type="button"
              onClick={onClose}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-[#121A2A]/95 hover:bg-[#1B253A] px-3 py-2 text-xs font-medium text-slate-200 cursor-pointer"
            >
              <X className="w-4 h-4" />
              <span>Exit Game</span>
            </button>
          </div>

          <div className="flex flex-col items-center text-center max-w-lg space-y-6">
            <svg viewBox="0 0 360 96" className="w-80 sm:w-96 h-auto" aria-label="Aegis Drift">
              <defs>
                <linearGradient id="aegisGrad" x1="0%" y1="0%" x2="100%" y2="0%">
                  <stop offset="0%" stopColor="#38BDF8" />
                  <stop offset="100%" stopColor="#818CF8" />
                </linearGradient>
              </defs>
              <polygon points="38,16 58,48 38,80 18,48" fill="none" stroke="url(#aegisGrad)" strokeWidth="4" />
              <polygon points="38,28 49,48 38,68 27,48" fill="#38BDF8" />
              <text x="74" y="54" fill="#F8FAFC" fontSize="34" fontWeight="800" letterSpacing="3" fontFamily="system-ui, sans-serif">
                AEGIS DRIFT
              </text>
              <text x="76" y="76" fill="#94A3B8" fontSize="12" fontWeight="600" letterSpacing="4" fontFamily="monospace">
                HYPER COMBAT &amp; CORE RECOVERY
              </text>
            </svg>

            {hud.bestScore > 0 && (
              <div className="font-mono text-xs text-amber-300 tracking-wider uppercase">
                High Score: {hud.bestScore.toLocaleString()}
              </div>
            )}

            <button
              type="button"
              onClick={startNewMission}
              className="inline-flex items-center gap-2.5 rounded-2xl bg-sky-500 hover:bg-sky-400 px-8 py-3.5 text-sm font-bold tracking-wide text-slate-950 shadow-xl transition-transform active:scale-95 cursor-pointer"
            >
              <Play className="w-4 h-4 fill-current" />
              <span>START MISSION</span>
            </button>

            <p className="font-mono text-xs text-slate-300 tracking-wide leading-relaxed">
              WASD / Arrows Steer · Space Boost · Click / F Fire Blasters · Hit Boost Pads &amp; Collect Solar Cores
            </p>
          </div>

          <div className="h-8" />
        </div>
      )}

      {/* Low-Occlusion Perimeter HUD (>=85% Playfield Clear, Zero Backdrop Blur) */}
      {mode !== 'title' && (
        <div className="pointer-events-none fixed inset-x-0 top-0 p-4 flex items-start justify-between gap-4">
          <div className="flex flex-wrap items-center gap-2">
            <div className="rounded-xl border border-slate-700/80 bg-[#0F172A]/92 px-3 py-1.5 text-slate-100">
              <div className="text-[10px] font-mono uppercase text-slate-400">Wave</div>
              <div className="text-sm font-bold font-mono tabular-nums text-sky-400">
                {hud.wave}/{TARGET_WAVES}
              </div>
            </div>

            <div className="rounded-xl border border-slate-700/80 bg-[#0F172A]/92 px-3 py-1.5 text-slate-100">
              <div className="text-[10px] font-mono uppercase text-slate-400">Cores</div>
              <div className="text-sm font-bold font-mono tabular-nums text-amber-300">
                {hud.coresCollected}/{hud.coresTarget}
              </div>
            </div>

            <div className="rounded-xl border border-slate-700/80 bg-[#0F172A]/92 px-3 py-1.5 text-slate-100">
              <div className="text-[10px] font-mono uppercase text-slate-400">Score</div>
              <div className="text-sm font-bold font-mono tabular-nums text-white">
                {hud.score.toLocaleString()} {hud.combo > 1 ? `×${hud.combo}` : ''}
              </div>
            </div>

            <div className="rounded-xl border border-slate-700/80 bg-[#0F172A]/92 px-3 py-1.5 text-slate-100">
              <div className="text-[10px] font-mono uppercase text-slate-400">Shield · Boost</div>
              <div className="flex items-center gap-2 mt-1">
                <div className="flex items-center gap-1">
                  {[0, 1, 2].map((idx) => (
                    <span
                      key={idx}
                      className={`w-3.5 h-2 rounded-sm ${
                        idx < hud.shield ? 'bg-emerald-400' : 'bg-slate-700'
                      }`}
                    />
                  ))}
                </div>
                <span className="font-mono tabular-nums text-xs text-sky-300">
                  {hud.boostCharge}%
                </span>
              </div>
            </div>
          </div>

          <div className="pointer-events-auto flex items-center gap-2">
            <button
              type="button"
              onClick={() => setAutoFire((v) => !v)}
              title="Toggle Auto-Fire Blasters"
              aria-label="Toggle Auto-Fire"
              className={`inline-flex items-center gap-1.5 px-2.5 py-2 rounded-xl border text-xs font-mono cursor-pointer ${
                autoFire
                  ? 'border-sky-500 bg-sky-500/20 text-sky-300'
                  : 'border-slate-700/80 bg-[#0F172A]/92 hover:bg-[#1E293B] text-slate-300'
              }`}
            >
              <Crosshair className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">{autoFire ? 'Auto: On' : 'Auto'}</span>
            </button>
            <button
              type="button"
              onClick={() => setMuted((v) => !v)}
              aria-label={muted ? 'Unmute audio' : 'Mute audio'}
              className="p-2.5 rounded-xl border border-slate-700/80 bg-[#0F172A]/92 hover:bg-[#1E293B] text-slate-200 cursor-pointer"
            >
              {muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
            </button>
            <button
              type="button"
              onClick={() => setMode((m) => (m === 'playing' ? 'paused' : 'playing'))}
              aria-label="Pause game"
              className="p-2.5 rounded-xl border border-slate-700/80 bg-[#0F172A]/92 hover:bg-[#1E293B] text-slate-200 cursor-pointer"
            >
              <Pause className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* Wave Announcement Banner */}
      {waveBanner && mode === 'playing' && (
        <div className="pointer-events-none fixed top-20 left-1/2 -translate-x-1/2 rounded-xl border border-sky-400/50 bg-[#0F172A]/95 px-5 py-2 text-xs font-mono font-bold tracking-widest text-sky-300 shadow-lg">
          {waveBanner}
        </div>
      )}

      {/* Touch Controls for Mobile / Tablet */}
      {mode === 'playing' && (
        <div className="sm:hidden fixed inset-x-4 bottom-4 flex items-end justify-between pointer-events-none">
          <div className="pointer-events-auto grid grid-cols-3 gap-1.5 w-32">
            <div />
            <button
              type="button"
              onPointerDown={() => { touchInputRef.current.moveZ = -1; }}
              onPointerUp={() => { touchInputRef.current.moveZ = 0; }}
              onPointerLeave={() => { touchInputRef.current.moveZ = 0; }}
              className="h-10 rounded-xl bg-[#0F172A]/90 border border-slate-700 text-white text-xs font-bold"
            >
              ▲
            </button>
            <div />
            <button
              type="button"
              onPointerDown={() => { touchInputRef.current.moveX = -1; }}
              onPointerUp={() => { touchInputRef.current.moveX = 0; }}
              onPointerLeave={() => { touchInputRef.current.moveX = 0; }}
              className="h-10 rounded-xl bg-[#0F172A]/90 border border-slate-700 text-white text-xs font-bold"
            >
              ◀
            </button>
            <button
              type="button"
              onPointerDown={() => { touchInputRef.current.moveZ = 1; }}
              onPointerUp={() => { touchInputRef.current.moveZ = 0; }}
              onPointerLeave={() => { touchInputRef.current.moveZ = 0; }}
              className="h-10 rounded-xl bg-[#0F172A]/90 border border-slate-700 text-white text-xs font-bold"
            >
              ▼
            </button>
            <button
              type="button"
              onPointerDown={() => { touchInputRef.current.moveX = 1; }}
              onPointerUp={() => { touchInputRef.current.moveX = 0; }}
              onPointerLeave={() => { touchInputRef.current.moveX = 0; }}
              className="h-10 rounded-xl bg-[#0F172A]/90 border border-slate-700 text-white text-xs font-bold"
            >
              ▶
            </button>
          </div>

          <div className="pointer-events-auto flex items-center gap-2">
            <button
              type="button"
              onPointerDown={() => { touchInputRef.current.boost = true; }}
              onPointerUp={() => { touchInputRef.current.boost = false; }}
              onPointerLeave={() => { touchInputRef.current.boost = false; }}
              className="w-14 h-14 rounded-2xl bg-sky-500/90 border border-sky-300 text-slate-950 font-bold flex items-center justify-center"
              aria-label="Boost"
            >
              <Zap className="w-5 h-5" />
            </button>
            <button
              type="button"
              onPointerDown={() => { touchInputRef.current.fire = true; }}
              onPointerUp={() => { touchInputRef.current.fire = false; }}
              onPointerLeave={() => { touchInputRef.current.fire = false; }}
              className="w-14 h-14 rounded-2xl bg-amber-400/90 border border-amber-200 text-slate-950 font-bold flex items-center justify-center"
              aria-label="Fire Blasters"
            >
              <Crosshair className="w-5 h-5" />
            </button>
          </div>
        </div>
      )}

      {/* Pause / Victory / Game Over Modal */}
      {(mode === 'paused' || mode === 'victory' || mode === 'gameover') && (
        <div className="fixed inset-0 flex items-center justify-center bg-[#070B14]/70 p-4">
          <div className="w-full max-w-sm rounded-2xl border border-slate-700 bg-[#111827] p-6 text-center space-y-4 shadow-2xl">
            <h2 className="font-display text-2xl font-bold text-white">
              {mode === 'victory'
                ? 'SECTOR CLEARED'
                : mode === 'gameover'
                ? 'SHIELDS DEPLETED'
                : 'MISSION PAUSED'}
            </h2>
            <div className="space-y-1 font-mono tabular-nums text-sm text-slate-300">
              <p>
                Score: <span className="text-sky-400 font-bold">{hud.score.toLocaleString()}</span> · Wave {hud.wave}/{TARGET_WAVES}
              </p>
              <p className="text-xs text-slate-400">
                Drones Destroyed: {hud.dronesDestroyed} · Best: {hud.bestScore.toLocaleString()}
              </p>
            </div>
            <div className="flex flex-col gap-2.5 pt-2">
              {mode === 'paused' ? (
                <button
                  type="button"
                  onClick={() => setMode('playing')}
                  className="w-full py-2.5 rounded-xl bg-sky-500 hover:bg-sky-400 text-slate-950 font-semibold text-sm cursor-pointer"
                >
                  Resume Mission
                </button>
              ) : (
                <button
                  type="button"
                  onClick={startNewMission}
                  className="w-full inline-flex items-center justify-center gap-2 py-2.5 rounded-xl bg-sky-500 hover:bg-sky-400 text-slate-950 font-semibold text-sm cursor-pointer"
                >
                  <RotateCcw className="w-4 h-4" />
                  <span>Play Again</span>
                </button>
              )}
              <button
                type="button"
                onClick={onClose}
                className="w-full py-2.5 rounded-xl border border-slate-700 bg-slate-800/80 hover:bg-slate-800 text-slate-200 text-sm font-medium cursor-pointer"
              >
                Back to AxioDeep AI Chat
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
