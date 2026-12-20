import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  BookOpen,
  Camera,
  ChevronDown,
  ChevronUp,
  Loader2,
  RotateCw,
  Sparkles,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';

interface ThreeSceneStudioProps {
  onClose: () => void;
}

type ExhibitId = 'tourbillon' | 'orrery' | 'aerogt' | 'custom';
type FinishId = 'titanium' | 'rosegold' | 'cobalt' | 'obsidian';
type LightingPresetId = 'studio' | 'warm' | 'cyber';
type CameraPresetId = 'hero' | 'top' | 'side' | 'detail';

type BlueprintShape =
  | 'box'
  | 'cylinder'
  | 'cone'
  | 'pyramid'
  | 'sphere'
  | 'hemisphere'
  | 'torus'
  | 'arch'
  | 'capsule'
  | 'octahedron'
  | 'dodecahedron'
  | 'lathe'
  | 'tube';

type BlueprintMaterialKind =
  | 'metal'
  | 'matte'
  | 'glossy'
  | 'glass'
  | 'emissive'
  | 'wood'
  | 'brass';

interface BlueprintPart {
  name: string;
  note?: string;
  shape: BlueprintShape;
  position: [number, number, number];
  rotation?: [number, number, number];
  scale?: [number, number, number];
  radius?: number;
  radiusTop?: number;
  radiusBottom?: number;
  height?: number;
  tube?: number;
  lathePoints?: Array<[number, number]>;
  curvePoints?: Array<[number, number, number]>;
  color: string;
  material: BlueprintMaterialKind;
  explode?: [number, number, number];
  spin?: { axis: 'x' | 'y' | 'z'; speed: number };
  orbit?: { center: [number, number, number]; axis: 'x' | 'y' | 'z'; speed: number };
}

interface Blueprint3D {
  title: string;
  category?: string;
  summary?: string;
  source: 'ai' | 'student' | 'procedural';
  parts: BlueprintPart[];
}

interface InspectedPartInfo {
  name: string;
  note?: string;
}

const STUDENT_TOPIC_SAMPLES = [
  'Human Heart',
  'DNA Helix',
  'Plant Cell',
  'Atom Model',
  'Water H2O',
  'Volcano',
  'Microscope',
  'Eiffel Tower',
];

interface FinishSpec {
  id: FinishId;
  label: string;
  primaryHex: number;
  accentHex: number;
  swatch: string;
}

const FINISHES: FinishSpec[] = [
  { id: 'titanium', label: 'Titanium', primaryHex: 0xc8d0da, accentHex: 0x2563eb, swatch: '#cbd5e1' },
  { id: 'rosegold', label: 'Rose Gold', primaryHex: 0xd9a282, accentHex: 0x0f766e, swatch: '#d9a282' },
  { id: 'cobalt', label: 'Cobalt', primaryHex: 0x2b5096, accentHex: 0xf59e0b, swatch: '#2b5096' },
  { id: 'obsidian', label: 'Obsidian', primaryHex: 0x2a2f3a, accentHex: 0x38bdf8, swatch: '#334155' },
];

const LIGHTING_PRESETS: Record<
  LightingPresetId,
  {
    label: string;
    bgHex: number;
    keyHex: number;
    keyIntensity: number;
    rimHex: number;
    rimIntensity: number;
    hemiSky: number;
  }
> = {
  studio: {
    label: 'Studio',
    bgHex: 0x0e131c,
    keyHex: 0xfff1dc,
    keyIntensity: 2.35,
    rimHex: 0x60a5fa,
    rimIntensity: 1.15,
    hemiSky: 0x9ec5ff,
  },
  warm: {
    label: 'Amber',
    bgHex: 0x16110d,
    keyHex: 0xffd7a8,
    keyIntensity: 2.6,
    rimHex: 0xf59e0b,
    rimIntensity: 1.1,
    hemiSky: 0xfde68a,
  },
  cyber: {
    label: 'Cyber',
    bgHex: 0x09101d,
    keyHex: 0xdbeafe,
    keyIntensity: 2.1,
    rimHex: 0x22d3ee,
    rimIntensity: 1.65,
    hemiSky: 0x7dd3fc,
  },
};

const CAMERA_PRESETS: Record<CameraPresetId, { pos: [number, number, number]; target: [number, number, number] }> = {
  hero: { pos: [4.2, 3.1, 4.9], target: [0, 1.05, 0] },
  top: { pos: [0.01, 5.9, 1.2], target: [0, 0.95, 0] },
  side: { pos: [5.5, 1.45, 0.1], target: [0, 1.0, 0] },
  detail: { pos: [1.95, 1.85, 2.2], target: [0, 1.1, 0] },
};

const _v1 = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _pointerNdc = new THREE.Vector2();

function createGearShape(teeth: number, outerR: number, innerR: number, holeR: number): THREE.Shape {
  const shape = new THREE.Shape();
  const step = (Math.PI * 2) / teeth;
  for (let i = 0; i < teeth; i++) {
    const a0 = i * step;
    const a1 = a0 + step * 0.22;
    const a2 = a0 + step * 0.34;
    const a3 = a0 + step * 0.66;
    const a4 = a0 + step * 0.78;
    if (i === 0) {
      shape.moveTo(Math.cos(a0) * innerR, Math.sin(a0) * innerR);
    } else {
      shape.lineTo(Math.cos(a0) * innerR, Math.sin(a0) * innerR);
    }
    shape.lineTo(Math.cos(a1) * innerR, Math.sin(a1) * innerR);
    shape.lineTo(Math.cos(a2) * outerR, Math.sin(a2) * outerR);
    shape.lineTo(Math.cos(a3) * outerR, Math.sin(a3) * outerR);
    shape.lineTo(Math.cos(a4) * innerR, Math.sin(a4) * innerR);
  }
  shape.closePath();
  if (holeR > 0.01) {
    const hole = new THREE.Path();
    hole.absarc(0, 0, holeR, 0, Math.PI * 2, true);
    shape.holes.push(hole);
  }
  return shape;
}

function createDialTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;
  const cx = 256;
  const cy = 256;

  const grad = ctx.createRadialGradient(cx, cy, 24, cx, cy, 248);
  grad.addColorStop(0, '#1c283d');
  grad.addColorStop(0.72, '#101827');
  grad.addColorStop(1, '#080c13');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 512, 512);

  ctx.strokeStyle = 'rgba(148, 163, 184, 0.24)';
  ctx.lineWidth = 1.5;
  for (let r = 64; r <= 232; r += 28) {
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.stroke();
  }

  for (let i = 0; i < 60; i++) {
    const a = (i / 60) * Math.PI * 2 - Math.PI / 2;
    const isMajor = i % 5 === 0;
    const r0 = isMajor ? 198 : 214;
    const r1 = 232;
    ctx.strokeStyle = isMajor ? '#f8fafc' : 'rgba(203, 213, 225, 0.55)';
    ctx.lineWidth = isMajor ? 4.5 : 1.5;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0);
    ctx.lineTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1);
    ctx.stroke();
  }

  ctx.fillStyle = '#f1f5f9';
  ctx.font = '700 20px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('AXIONYX CHRONO', cx, 148);
  ctx.fillStyle = '#94a3b8';
  ctx.font = '600 12px monospace';
  ctx.fillText('GO FAST HOROLOGY', cx, 368);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createSurfaceNoiseTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, 256, 256);
  for (let y = 0; y < 256; y += 2) {
    const shade = 116 + Math.floor(Math.sin(y * 0.6) * 14 + ((y * 17) % 19));
    ctx.fillStyle = `rgb(${shade},${shade},${shade})`;
    ctx.fillRect(0, y, 256, 1);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 3);
  return tex;
}

function createRadialShadowTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(128, 128, 12, 128, 128, 124);
  grad.addColorStop(0, 'rgba(6, 10, 18, 0.58)');
  grad.addColorStop(0.55, 'rgba(6, 10, 18, 0.24)');
  grad.addColorStop(1, 'rgba(6, 10, 18, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 256);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

interface ExplodablePart {
  mesh: THREE.Object3D;
  basePos: THREE.Vector3;
  explodeOffset: THREE.Vector3;
}

export function ThreeSceneStudio({ onClose }: ThreeSceneStudioProps) {
  const mountRef = useRef<HTMLDivElement>(null);

  const [exhibit, setExhibit] = useState<ExhibitId>('tourbillon');
  const [finish, setFinish] = useState<FinishId>('titanium');
  const [lighting, setLighting] = useState<LightingPresetId>('studio');
  const [explode, setExplode] = useState<number>(0);
  const [cameraPreset, setCameraPreset] = useState<CameraPresetId>('hero');
  const [motionSpeed, setMotionSpeed] = useState<number>(1);
  const [turntable, setTurntable] = useState<boolean>(true);
  const [dockCollapsed, setDockCollapsed] = useState<boolean>(false);
  const [soundEnabled, setSoundEnabled] = useState<boolean>(false);
  const [inspectedPart, setInspectedPart] = useState<InspectedPartInfo | null>(null);
  const [pinnedPart, setPinnedPart] = useState<InspectedPartInfo | null>(null);
  const [studyGuideOpen, setStudyGuideOpen] = useState<boolean>(false);
  const [webglError, setWebglError] = useState<string | null>(null);
  const [customPrompt, setCustomPrompt] = useState<string>('');
  const [isBuildingCustom, setIsBuildingCustom] = useState<boolean>(false);
  const [customError, setCustomError] = useState<string | null>(null);
  const [customBlueprint, setCustomBlueprint] = useState<Blueprint3D | null>(null);
  const [customHistory, setCustomHistory] = useState<Blueprint3D[]>([]);

  const stateRef = useRef({
    exhibit,
    finish,
    lighting,
    explode,
    motionSpeed,
    turntable,
    soundEnabled,
    customBlueprint,
    camAnimActive: false,
    camTargetPos: new THREE.Vector3(...CAMERA_PRESETS.hero.pos),
    camTargetLook: new THREE.Vector3(...CAMERA_PRESETS.hero.target),
    needsRender: true,
  });

  stateRef.current.exhibit = exhibit;
  stateRef.current.finish = finish;
  stateRef.current.lighting = lighting;
  stateRef.current.explode = explode;
  stateRef.current.motionSpeed = motionSpeed;
  stateRef.current.turntable = turntable;
  stateRef.current.soundEnabled = soundEnabled;
  stateRef.current.customBlueprint = customBlueprint;
  stateRef.current.needsRender = true;

  const rebuildExhibitRef = useRef<(id: ExhibitId, customBp?: Blueprint3D | null) => void>(() => {});
  const applyFinishRef = useRef<(id: FinishId) => void>(() => {});
  const applyLightingRef = useRef<(id: LightingPresetId) => void>(() => {});
  const captureSnapshotRef = useRef<() => void>(() => {});
  const audioCtxRef = useRef<AudioContext | null>(null);

  const playMechanicalClick = (freq = 540) => {
    if (!stateRef.current.soundEnabled) return;
    try {
      const ctx = audioCtxRef.current ?? new AudioContext();
      audioCtxRef.current = ctx;
      if (ctx.state === 'suspended') void ctx.resume();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, ctx.currentTime);
      osc.frequency.exponentialRampToValueAtTime(freq * 0.45, ctx.currentTime + 0.06);
      gain.gain.setValueAtTime(0.08, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.065);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.07);
    } catch {
      // Ignore Web Audio lock
    }
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const activeTag = document.activeElement?.tagName;
      const isTyping = activeTag === 'INPUT' || activeTag === 'TEXTAREA';
      if (isTyping) {
        if (e.key === 'Escape') {
          (document.activeElement as HTMLElement).blur();
        }
        return;
      }
      if (e.key === 'h' || e.key === 'H') {
        setDockCollapsed((prev) => !prev);
      } else if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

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
        preserveDrawingBuffer: true,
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
    const initialLight = LIGHTING_PRESETS.studio;
    scene.background = new THREE.Color(initialLight.bgHex);
    scene.fog = new THREE.FogExp2(initialLight.bgHex, 0.032);

    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const envTex = pmremGenerator.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTex;
    pmremGenerator.dispose();

    const camera = new THREE.PerspectiveCamera(
      42,
      (container.clientWidth || window.innerWidth) / (container.clientHeight || window.innerHeight),
      0.1,
      120
    );
    camera.position.set(...CAMERA_PRESETS.hero.pos);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.set(...CAMERA_PRESETS.hero.target);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.07;
    controls.minDistance = 2.1;
    controls.maxDistance = 12;
    controls.maxPolarAngle = Math.PI * 0.49;

    let controlsActive = false;
    controls.addEventListener('start', () => {
      controlsActive = true;
      stateRef.current.camAnimActive = false;
      stateRef.current.needsRender = true;
    });
    controls.addEventListener('change', () => {
      stateRef.current.needsRender = true;
    });
    controls.addEventListener('end', () => {
      controlsActive = false;
      stateRef.current.needsRender = true;
    });

    const hemi = new THREE.HemisphereLight(initialLight.hemiSky, 0x1e2430, 0.7);
    scene.add(hemi);

    const keyLight = new THREE.DirectionalLight(initialLight.keyHex, initialLight.keyIntensity);
    keyLight.position.set(5.5, 8.5, 4.5);
    keyLight.castShadow = !isSoftwareGl;
    keyLight.shadow.mapSize.width = 1024;
    keyLight.shadow.mapSize.height = 1024;
    keyLight.shadow.camera.near = 1;
    keyLight.shadow.camera.far = 22;
    keyLight.shadow.camera.left = -4.5;
    keyLight.shadow.camera.right = 4.5;
    keyLight.shadow.camera.top = 4.5;
    keyLight.shadow.camera.bottom = -4.5;
    keyLight.shadow.bias = -0.0005;
    keyLight.shadow.normalBias = 0.02;
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(initialLight.rimHex, initialLight.rimIntensity);
    rimLight.position.set(-5, 4, -5);
    scene.add(rimLight);

    const maxAniso = renderer.capabilities.getMaxAnisotropy();
    const dialTex = createDialTexture();
    dialTex.anisotropy = maxAniso;
    const brushTex = createSurfaceNoiseTexture();
    brushTex.anisotropy = maxAniso;
    const shadowTex = createRadialShadowTexture();

    const floorGeo = new THREE.CircleGeometry(28, 64);
    floorGeo.rotateX(-Math.PI / 2);
    const floorMat = new THREE.MeshStandardMaterial({
      color: 0x131924,
      roughness: 0.78,
      metalness: 0.15,
      bumpMap: brushTex,
      bumpScale: 0.015,
    });
    const floorMesh = new THREE.Mesh(floorGeo, floorMat);
    floorMesh.receiveShadow = true;
    scene.add(floorMesh);

    const stagePlinthGeo = new THREE.CylinderGeometry(2.35, 2.55, 0.14, 64);
    const stagePlinthMat = new THREE.MeshStandardMaterial({
      color: 0x1b2230,
      roughness: 0.42,
      metalness: 0.65,
    });
    const stagePlinth = new THREE.Mesh(stagePlinthGeo, stagePlinthMat);
    stagePlinth.position.y = 0.07;
    stagePlinth.receiveShadow = true;
    scene.add(stagePlinth);

    const contactGeo = new THREE.PlaneGeometry(3.6, 3.6);
    contactGeo.rotateX(-Math.PI / 2);
    const contactMat = new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      depthWrite: false,
      opacity: 0.6,
    });
    const contactPlane = new THREE.Mesh(contactGeo, contactMat);
    contactPlane.position.y = 0.16;
    scene.add(contactPlane);

    const primaryMetalMat = new THREE.MeshPhysicalMaterial({
      color: 0xc8d0da,
      metalness: 0.94,
      roughness: 0.18,
      anisotropy: 0.75,
      bumpMap: brushTex,
      bumpScale: 0.008,
    });
    const matteTrimMat = new THREE.MeshStandardMaterial({
      color: 0x1e2532,
      metalness: 0.25,
      roughness: 0.72,
    });
    const accentMat = new THREE.MeshStandardMaterial({
      color: 0x2563eb,
      metalness: 0.55,
      roughness: 0.28,
      emissive: 0x0c2d6b,
      emissiveIntensity: 0.6,
    });
    const brassGearMat = new THREE.MeshStandardMaterial({
      color: 0xd9a84e,
      metalness: 0.92,
      roughness: 0.22,
    });
    const rubyMat = new THREE.MeshStandardMaterial({
      color: 0xe11d48,
      metalness: 0.35,
      roughness: 0.12,
      emissive: 0x881337,
      emissiveIntensity: 0.5,
    });
    // Optical sapphire crystal (crisp clear transparency across both hardware and software GPUs)
    const glassMat = new THREE.MeshPhysicalMaterial({
      color: 0xdbeafe,
      metalness: 0.05,
      roughness: 0.04,
      transparent: true,
      opacity: 0.2,
      reflectivity: 0.95,
      clearcoat: 1.0,
      clearcoatRoughness: 0.04,
      depthWrite: false,
    });
    const dialMat = new THREE.MeshStandardMaterial({
      map: dialTex,
      roughness: 0.45,
      metalness: 0.38,
    });

    const turntableRoot = new THREE.Group();
    scene.add(turntableRoot);

    const subjectRoot = new THREE.Group();
    subjectRoot.position.y = 0.14;
    turntableRoot.add(subjectRoot);

    let explodableParts: ExplodablePart[] = [];
    const animatedSpinners: Array<{ obj: THREE.Object3D; axis: 'x' | 'y' | 'z'; speed: number }> = [];
    const disposableGeos: THREE.BufferGeometry[] = [];
    const disposableMats: THREE.Material[] = [];
    const customTintableMats: THREE.MeshStandardMaterial[] = [];

    const addPart = (
      parent: THREE.Object3D,
      mesh: THREE.Object3D,
      explodeOffset: THREE.Vector3,
      partLabel?: string,
      partNote?: string
    ) => {
      if (partLabel) {
        mesh.userData.partName = partLabel;
      }
      if (partNote) {
        mesh.userData.partNote = partNote;
      }
      parent.add(mesh);
      explodableParts.push({
        mesh,
        basePos: mesh.position.clone(),
        explodeOffset,
      });
    };

    const clearSubject = () => {
      while (subjectRoot.children.length > 0) {
        subjectRoot.remove(subjectRoot.children[0]);
      }
      for (const g of disposableGeos) g.dispose();
      disposableGeos.length = 0;
      for (const m of disposableMats) m.dispose();
      disposableMats.length = 0;
      customTintableMats.length = 0;
      explodableParts = [];
      animatedSpinners.length = 0;
      turntableRoot.rotation.y = 0;
    };

    const buildTourbillon = () => {
      clearSubject();
      const pivot = new THREE.Group();
      pivot.position.y = 1.04;
      // Positive X rotation tilts dial forward directly toward the hero camera
      pivot.rotation.x = 0.52;
      subjectRoot.add(pivot);

      const casePts = [
        new THREE.Vector2(0.0, -0.22),
        new THREE.Vector2(1.06, -0.22),
        new THREE.Vector2(1.18, -0.08),
        new THREE.Vector2(1.2, 0.14),
        new THREE.Vector2(1.08, 0.24),
        new THREE.Vector2(0.95, 0.24),
        new THREE.Vector2(0.95, 0.08),
        new THREE.Vector2(0.0, 0.08),
      ];
      const caseGeo = new THREE.LatheGeometry(casePts, 64);
      disposableGeos.push(caseGeo);
      const caseMesh = new THREE.Mesh(caseGeo, primaryMetalMat);
      caseMesh.castShadow = true;
      caseMesh.receiveShadow = true;
      addPart(pivot, caseMesh, new THREE.Vector3(0, -0.45, 0), 'Milled Chassis Case');

      const lugShape = new THREE.Shape();
      lugShape.moveTo(-0.14, 0);
      lugShape.lineTo(0.14, 0);
      lugShape.lineTo(0.1, 0.55);
      lugShape.lineTo(-0.1, 0.55);
      lugShape.closePath();
      const lugGeo = new THREE.ExtrudeGeometry(lugShape, {
        depth: 0.18,
        bevelEnabled: true,
        bevelThickness: 0.03,
        bevelSize: 0.03,
        bevelSegments: 2,
      });
      lugGeo.center();
      disposableGeos.push(lugGeo);
      const lugPositions: Array<[number, number, number, number]> = [
        [-0.58, 0, -1.24, Math.PI / 2],
        [0.58, 0, -1.24, Math.PI / 2],
        [-0.58, 0, 1.24, -Math.PI / 2],
        [0.58, 0, 1.24, -Math.PI / 2],
      ];
      for (const [lx, ly, lz, rx] of lugPositions) {
        const lug = new THREE.Mesh(lugGeo, matteTrimMat);
        lug.position.set(lx, ly, lz);
        lug.rotation.x = rx;
        lug.castShadow = true;
        addPart(pivot, lug, new THREE.Vector3(lx * 0.25, -0.15, lz * 0.45), 'Sculpted Strap Lug');
      }

      const dialGeo = new THREE.CylinderGeometry(0.94, 0.94, 0.04, 64);
      disposableGeos.push(dialGeo);
      const dialMesh = new THREE.Mesh(dialGeo, dialMat);
      dialMesh.position.y = 0.11;
      addPart(pivot, dialMesh, new THREE.Vector3(0, 0.12, 0), 'Guilloché Dial Plate');

      // 12 Applied Hour Indices on Dial Perimeter
      const indexGroup = new THREE.Group();
      indexGroup.position.y = 0.145;
      const batonGeo = new THREE.BoxGeometry(0.036, 0.025, 0.11);
      disposableGeos.push(batonGeo);
      for (let i = 0; i < 12; i++) {
        const angle = (i / 12) * Math.PI * 2;
        const baton = new THREE.Mesh(batonGeo, i % 3 === 0 ? accentMat : primaryMetalMat);
        baton.position.set(Math.sin(angle) * 0.81, 0, -Math.cos(angle) * 0.81);
        baton.rotation.y = -angle;
        indexGroup.add(baton);
      }
      addPart(pivot, indexGroup, new THREE.Vector3(0, 0.24, 0), 'Applied Hour Batons');

      // Flying Tourbillon Balance Wheel + Ruby Bearing
      const tourbillonGroup = new THREE.Group();
      tourbillonGroup.position.set(0, 0.17, 0.36);
      const cageRingGeo = new THREE.TorusGeometry(0.24, 0.022, 16, 48);
      cageRingGeo.rotateX(Math.PI / 2);
      const bridgeGeo = new THREE.BoxGeometry(0.46, 0.024, 0.05);
      const balanceHubGeo = new THREE.CylinderGeometry(0.055, 0.055, 0.06, 24);
      const rubyGeo = new THREE.CylinderGeometry(0.028, 0.028, 0.075, 16);
      disposableGeos.push(cageRingGeo, bridgeGeo, balanceHubGeo, rubyGeo);
      tourbillonGroup.add(new THREE.Mesh(cageRingGeo, brassGearMat));
      tourbillonGroup.add(new THREE.Mesh(bridgeGeo, primaryMetalMat));
      tourbillonGroup.add(new THREE.Mesh(balanceHubGeo, accentMat));
      tourbillonGroup.add(new THREE.Mesh(rubyGeo, rubyMat));
      addPart(pivot, tourbillonGroup, new THREE.Vector3(0, 0.45, 0), 'Flying Tourbillon Cage');
      animatedSpinners.push({ obj: tourbillonGroup, axis: 'y', speed: 2.6 });

      // Extruded 18-tooth Mainspring Barrel Gear
      const gear1Shape = createGearShape(18, 0.29, 0.23, 0.07);
      const gear1Geo = new THREE.ExtrudeGeometry(gear1Shape, {
        depth: 0.036,
        bevelEnabled: true,
        bevelThickness: 0.006,
        bevelSize: 0.006,
        bevelSegments: 1,
      });
      gear1Geo.center();
      gear1Geo.rotateX(Math.PI / 2);
      disposableGeos.push(gear1Geo);
      const gear1Group = new THREE.Group();
      gear1Group.position.set(-0.34, 0.165, -0.24);
      gear1Group.add(new THREE.Mesh(gear1Geo, brassGearMat));
      gear1Group.add(new THREE.Mesh(rubyGeo, rubyMat));
      addPart(pivot, gear1Group, new THREE.Vector3(-0.24, 0.36, -0.15), 'Mainspring Barrel Gear');
      animatedSpinners.push({ obj: gear1Group, axis: 'y', speed: -1.4 });

      // Extruded 14-tooth Secondary Planetary Gear
      const gear2Shape = createGearShape(14, 0.23, 0.18, 0.06);
      const gear2Geo = new THREE.ExtrudeGeometry(gear2Shape, {
        depth: 0.036,
        bevelEnabled: true,
        bevelThickness: 0.006,
        bevelSize: 0.006,
        bevelSegments: 1,
      });
      gear2Geo.center();
      gear2Geo.rotateX(Math.PI / 2);
      disposableGeos.push(gear2Geo);
      const gear2Group = new THREE.Group();
      gear2Group.position.set(0.34, 0.165, -0.24);
      gear2Group.add(new THREE.Mesh(gear2Geo, primaryMetalMat));
      gear2Group.add(new THREE.Mesh(rubyGeo, rubyMat));
      addPart(pivot, gear2Group, new THREE.Vector3(0.24, 0.36, -0.15), 'Planetary Drive Gear');
      animatedSpinners.push({ obj: gear2Group, axis: 'y', speed: 1.8 });

      // Sweeping Hands
      const hourPivot = new THREE.Group();
      hourPivot.position.set(0, 0.215, 0);
      const hourHandGeo = new THREE.BoxGeometry(0.05, 0.018, 0.48);
      hourHandGeo.translate(0, 0, -0.2);
      disposableGeos.push(hourHandGeo);
      hourPivot.add(new THREE.Mesh(hourHandGeo, accentMat));
      addPart(pivot, hourPivot, new THREE.Vector3(0, 0.65, 0), 'Hour Hand Assembly');
      animatedSpinners.push({ obj: hourPivot, axis: 'y', speed: -0.22 });

      const minPivot = new THREE.Group();
      minPivot.position.set(0, 0.238, 0);
      const minHandGeo = new THREE.BoxGeometry(0.034, 0.016, 0.72);
      minHandGeo.translate(0, 0, -0.3);
      disposableGeos.push(minHandGeo);
      minPivot.add(new THREE.Mesh(minHandGeo, primaryMetalMat));
      addPart(pivot, minPivot, new THREE.Vector3(0, 0.76, 0), 'Minute Hand Assembly');
      animatedSpinners.push({ obj: minPivot, axis: 'y', speed: -1.1 });

      // Fluted Bezel Ring
      const bezelGeo = new THREE.TorusGeometry(1.02, 0.095, 20, 64);
      bezelGeo.rotateX(Math.PI / 2);
      disposableGeos.push(bezelGeo);
      const bezelMesh = new THREE.Mesh(bezelGeo, primaryMetalMat);
      bezelMesh.position.y = 0.24;
      bezelMesh.castShadow = true;
      addPart(pivot, bezelMesh, new THREE.Vector3(0, 0.94, 0), 'Machined Bezel Ring');

      // Winding Crown
      const crownGroup = new THREE.Group();
      crownGroup.position.set(1.28, 0.02, 0);
      const stemGeo = new THREE.CylinderGeometry(0.045, 0.045, 0.22, 16);
      stemGeo.rotateZ(Math.PI / 2);
      const crownHeadGeo = new THREE.CylinderGeometry(0.14, 0.14, 0.14, 18);
      crownHeadGeo.rotateZ(Math.PI / 2);
      disposableGeos.push(stemGeo, crownHeadGeo);
      crownGroup.add(new THREE.Mesh(stemGeo, matteTrimMat));
      const cHead = new THREE.Mesh(crownHeadGeo, accentMat);
      cHead.position.x = 0.08;
      crownGroup.add(cHead);
      addPart(pivot, crownGroup, new THREE.Vector3(0.65, 0, 0), 'Knurled Winding Crown');

      // Domed Sapphire Crystal
      const crystalGeo = new THREE.CylinderGeometry(0.95, 0.97, 0.045, 64);
      disposableGeos.push(crystalGeo);
      const crystalMesh = new THREE.Mesh(crystalGeo, glassMat);
      crystalMesh.position.y = 0.31;
      crystalMesh.renderOrder = 5;
      addPart(pivot, crystalMesh, new THREE.Vector3(0, 1.38, 0), 'Domed Sapphire Crystal');
    };

    const buildOrrery = () => {
      clearSubject();
      const pivot = new THREE.Group();
      subjectRoot.add(pivot);

      const pedPts = [
        new THREE.Vector2(0.0, 0.0),
        new THREE.Vector2(0.85, 0.0),
        new THREE.Vector2(0.76, 0.14),
        new THREE.Vector2(0.32, 0.28),
        new THREE.Vector2(0.16, 0.85),
        new THREE.Vector2(0.28, 1.05),
        new THREE.Vector2(0.0, 1.05),
      ];
      const pedGeo = new THREE.LatheGeometry(pedPts, 48);
      disposableGeos.push(pedGeo);
      const pedMesh = new THREE.Mesh(pedGeo, primaryMetalMat);
      pedMesh.castShadow = true;
      addPart(pivot, pedMesh, new THREE.Vector3(0, -0.25, 0), 'Brass Pedestal Column');

      const sunMat = new THREE.MeshStandardMaterial({
        color: 0xfbbf24,
        emissive: 0xf59e0b,
        emissiveIntensity: 1.45,
        roughness: 0.22,
        metalness: 0.1,
      });
      disposableMats.push(sunMat);
      const sunGeo = new THREE.SphereGeometry(0.34, 32, 32);
      disposableGeos.push(sunGeo);
      const sunMesh = new THREE.Mesh(sunGeo, sunMat);
      sunMesh.position.y = 1.45;
      addPart(pivot, sunMesh, new THREE.Vector3(0, 0.65, 0), 'Solar Core Sphere');

      const eclipticGeo = new THREE.TorusGeometry(1.65, 0.04, 16, 72);
      eclipticGeo.rotateX(Math.PI / 2);
      disposableGeos.push(eclipticGeo);
      const eclipticMesh = new THREE.Mesh(eclipticGeo, brassGearMat);
      eclipticMesh.position.y = 1.45;
      eclipticMesh.castShadow = true;
      addPart(pivot, eclipticMesh, new THREE.Vector3(0, 0.25, 0), 'Graduated Ecliptic Ring');

      const meridianGeo = new THREE.TorusGeometry(1.78, 0.032, 16, 72);
      disposableGeos.push(meridianGeo);
      const meridianMesh = new THREE.Mesh(meridianGeo, matteTrimMat);
      meridianMesh.position.y = 1.45;
      meridianMesh.rotation.z = 0.35;
      addPart(pivot, meridianMesh, new THREE.Vector3(0, 0.55, 0), 'Astrolabe Meridian Ring');

      const planetSpecs = [
        { name: 'Inner Planet Arm', r: 0.68, size: 0.1, speed: 1.4, yOff: 1.45, hasRing: false, mat: matteTrimMat },
        { name: 'Cobalt World Arm', r: 1.02, size: 0.13, speed: -0.95, yOff: 1.45, hasRing: false, mat: accentMat },
        { name: 'Ringed Giant Arm', r: 1.36, size: 0.18, speed: 0.62, yOff: 1.45, hasRing: true, mat: primaryMetalMat },
        { name: 'Outer Orbit Arm', r: 1.92, size: 0.12, speed: 0.42, yOff: 1.45, hasRing: false, mat: brassGearMat },
      ];
      const armBarGeo = new THREE.CylinderGeometry(0.018, 0.018, 1, 12);
      const planetGeo = new THREE.SphereGeometry(1, 24, 24);
      const satRingGeo = new THREE.TorusGeometry(1.75, 0.14, 8, 32);
      satRingGeo.rotateX(Math.PI / 2.4);
      disposableGeos.push(armBarGeo, planetGeo, satRingGeo);

      planetSpecs.forEach((spec, idx) => {
        const armGroup = new THREE.Group();
        armGroup.position.y = spec.yOff - idx * 0.04;
        armGroup.rotation.y = idx * 1.4;

        const bar = new THREE.Mesh(armBarGeo, brassGearMat);
        bar.rotation.z = Math.PI / 2;
        bar.scale.y = spec.r;
        bar.position.x = spec.r * 0.5;
        armGroup.add(bar);

        const body = new THREE.Mesh(planetGeo, spec.mat);
        body.scale.setScalar(spec.size);
        body.position.x = spec.r;
        body.castShadow = true;
        armGroup.add(body);

        if (spec.hasRing) {
          const ring = new THREE.Mesh(satRingGeo, brassGearMat);
          ring.scale.setScalar(spec.size);
          ring.position.x = spec.r;
          armGroup.add(ring);
        }

        addPart(pivot, armGroup, new THREE.Vector3(0, 0.25 + idx * 0.22, 0), spec.name);
        animatedSpinners.push({ obj: armGroup, axis: 'y', speed: spec.speed });
      });

      const domeGeo = new THREE.SphereGeometry(2.08, 40, 24, 0, Math.PI * 2, 0, Math.PI * 0.52);
      disposableGeos.push(domeGeo);
      const domeMesh = new THREE.Mesh(domeGeo, glassMat);
      domeMesh.position.y = 1.05;
      domeMesh.renderOrder = 6;
      addPart(pivot, domeMesh, new THREE.Vector3(0, 1.15, 0), 'Containment Glass Dome');
    };

    const buildAeroGt = () => {
      clearSubject();
      const pivot = new THREE.Group();
      pivot.position.y = 0.36;
      subjectRoot.add(pivot);

      const bodyShape = new THREE.Shape();
      bodyShape.moveTo(-1.85, 0.02);
      bodyShape.lineTo(1.75, 0.02);
      bodyShape.quadraticCurveTo(1.98, 0.14, 1.88, 0.32);
      bodyShape.quadraticCurveTo(1.15, 0.48, 0.68, 0.52);
      bodyShape.quadraticCurveTo(0.05, 0.84, -0.78, 0.72);
      bodyShape.lineTo(-1.55, 0.52);
      bodyShape.lineTo(-1.9, 0.36);
      bodyShape.closePath();

      const bodyGeo = new THREE.ExtrudeGeometry(bodyShape, {
        depth: 1.38,
        bevelEnabled: true,
        bevelThickness: 0.12,
        bevelSize: 0.08,
        bevelSegments: 4,
      });
      bodyGeo.center();
      bodyGeo.rotateY(Math.PI / 2);
      disposableGeos.push(bodyGeo);
      const bodyMesh = new THREE.Mesh(bodyGeo, primaryMetalMat);
      bodyMesh.position.y = 0.26;
      bodyMesh.castShadow = true;
      bodyMesh.receiveShadow = true;
      addPart(pivot, bodyMesh, new THREE.Vector3(0, 0.22, 0), 'Sculpted Monocoque Body');

      const canopyGeo = new THREE.CapsuleGeometry(0.46, 0.95, 12, 24);
      canopyGeo.rotateX(Math.PI / 2);
      canopyGeo.scale(1.15, 0.65, 1.0);
      disposableGeos.push(canopyGeo);
      const canopyMesh = new THREE.Mesh(canopyGeo, glassMat);
      canopyMesh.position.set(0, 0.64, -0.08);
      canopyMesh.renderOrder = 5;
      addPart(pivot, canopyMesh, new THREE.Vector3(0, 0.95, 0), 'Aero Glass Canopy');

      const splitterGeo = new THREE.BoxGeometry(1.56, 0.06, 0.42);
      disposableGeos.push(splitterGeo);
      const splitterMesh = new THREE.Mesh(splitterGeo, matteTrimMat);
      splitterMesh.position.set(0, -0.04, 1.82);
      splitterMesh.castShadow = true;
      addPart(pivot, splitterMesh, new THREE.Vector3(0, -0.15, 0.65), 'Carbon Front Splitter');

      const diffuserGroup = new THREE.Group();
      diffuserGroup.position.set(0, 0.02, -1.86);
      const diffBoxGeo = new THREE.BoxGeometry(1.48, 0.16, 0.32);
      const pipeGeo = new THREE.CylinderGeometry(0.085, 0.1, 0.24, 20);
      pipeGeo.rotateX(Math.PI / 2);
      disposableGeos.push(diffBoxGeo, pipeGeo);
      diffuserGroup.add(new THREE.Mesh(diffBoxGeo, matteTrimMat));
      const pL = new THREE.Mesh(pipeGeo, brassGearMat);
      pL.position.set(-0.34, 0.06, -0.1);
      const pR = new THREE.Mesh(pipeGeo, brassGearMat);
      pR.position.set(0.34, 0.06, -0.1);
      diffuserGroup.add(pL, pR);
      addPart(pivot, diffuserGroup, new THREE.Vector3(0, -0.1, -0.7), 'Rear Diffuser & Exhaust');

      const wingGroup = new THREE.Group();
      wingGroup.position.set(0, 0.78, -1.65);
      const wingBladeGeo = new THREE.BoxGeometry(1.62, 0.045, 0.32);
      const pylonGeo = new THREE.BoxGeometry(0.05, 0.32, 0.16);
      disposableGeos.push(wingBladeGeo, pylonGeo);
      wingGroup.add(new THREE.Mesh(wingBladeGeo, accentMat));
      const pyL = new THREE.Mesh(pylonGeo, matteTrimMat);
      pyL.position.set(-0.42, -0.16, 0);
      const pyR = new THREE.Mesh(pylonGeo, matteTrimMat);
      pyR.position.set(0.42, -0.16, 0);
      wingGroup.add(pyL, pyR);
      addPart(pivot, wingGroup, new THREE.Vector3(0, 0.75, -0.35), 'Swan-Neck Rear Wing');

      const ledMat = new THREE.MeshStandardMaterial({
        color: 0xe0f2fe,
        emissive: 0x38bdf8,
        emissiveIntensity: 1.8,
        roughness: 0.15,
      });
      disposableMats.push(ledMat);
      const ledGeo = new THREE.BoxGeometry(1.36, 0.045, 0.06);
      disposableGeos.push(ledGeo);
      const ledMesh = new THREE.Mesh(ledGeo, ledMat);
      ledMesh.position.set(0, 0.24, 1.94);
      addPart(pivot, ledMesh, new THREE.Vector3(0, 0.15, 0.55), 'LED Signature Lightbar');

      const tireGeo = new THREE.CylinderGeometry(0.36, 0.36, 0.26, 32);
      tireGeo.rotateZ(Math.PI / 2);
      const rimGeo = new THREE.CylinderGeometry(0.24, 0.24, 0.27, 16);
      rimGeo.rotateZ(Math.PI / 2);
      const lockGeo = new THREE.CylinderGeometry(0.07, 0.07, 0.29, 12);
      lockGeo.rotateZ(Math.PI / 2);
      disposableGeos.push(tireGeo, rimGeo, lockGeo);

      const wheelCoords: Array<[number, number, number]> = [
        [-0.84, 0.0, 1.15],
        [0.84, 0.0, 1.15],
        [-0.84, 0.0, -1.15],
        [0.84, 0.0, -1.15],
      ];
      for (const [wx, wy, wz] of wheelCoords) {
        const wGroup = new THREE.Group();
        wGroup.position.set(wx, wy, wz);
        const tire = new THREE.Mesh(tireGeo, matteTrimMat);
        tire.castShadow = true;
        const rim = new THREE.Mesh(rimGeo, primaryMetalMat);
        const lock = new THREE.Mesh(lockGeo, accentMat);
        wGroup.add(tire, rim, lock);
        addPart(pivot, wGroup, new THREE.Vector3(wx * 0.55, -0.05, 0), 'Center-Lock Alloy Wheel');
        animatedSpinners.push({ obj: wGroup, axis: 'x', speed: 2.8 });
      }
    };

    const buildCustomFromBlueprint = (bp: Blueprint3D) => {
      clearSubject();
      const assembly = new THREE.Group();
      subjectRoot.add(assembly);

      for (const part of bp.parts) {
        let geo: THREE.BufferGeometry;
        const r = part.radius ?? 0.35;
        const h = part.height ?? 0.75;

        switch (part.shape) {
          case 'cylinder':
            geo = new THREE.CylinderGeometry(
              part.radiusTop ?? r,
              part.radiusBottom ?? r,
              h,
              32
            );
            break;
          case 'cone':
            geo = new THREE.ConeGeometry(r, h, 32);
            break;
          case 'pyramid':
            geo = new THREE.ConeGeometry(r, h, 4);
            geo.rotateY(Math.PI / 4);
            break;
          case 'sphere':
            geo = new THREE.SphereGeometry(r, 30, 22);
            break;
          case 'hemisphere':
            geo = new THREE.SphereGeometry(r, 32, 20, 0, Math.PI * 2, 0, Math.PI / 2);
            break;
          case 'torus':
            geo = new THREE.TorusGeometry(r, part.tube ?? 0.08, 16, 48);
            break;
          case 'arch':
            geo = new THREE.TorusGeometry(r, part.tube ?? 0.075, 16, 36, Math.PI);
            break;
          case 'capsule':
            geo = new THREE.CapsuleGeometry(
              r,
              Math.max(0.05, h - r * 2),
              10,
              20
            );
            break;
          case 'octahedron':
            geo = new THREE.OctahedronGeometry(r, 0);
            break;
          case 'dodecahedron':
            geo = new THREE.DodecahedronGeometry(r, 0);
            break;
          case 'tube':
            if (part.curvePoints && part.curvePoints.length >= 2) {
              const vecPts = part.curvePoints.map(([cx, cy, cz]) => new THREE.Vector3(cx, cy, cz));
              const curve = new THREE.CatmullRomCurve3(vecPts);
              const segs = Math.max(20, vecPts.length * 10);
              geo = new THREE.TubeGeometry(curve, segs, part.tube ?? 0.06, 14, false);
            } else {
              geo = new THREE.CylinderGeometry(r * 0.25, r * 0.25, h, 24);
            }
            break;
          case 'lathe':
            if (part.lathePoints && part.lathePoints.length >= 3) {
              const pts = [...part.lathePoints]
                .sort((a, b) => a[1] - b[1])
                .map(([lr, ly]) => new THREE.Vector2(Math.max(0, lr), ly));
              geo = new THREE.LatheGeometry(pts, 48);
            } else {
              geo = new THREE.CylinderGeometry(r, r, h, 32);
            }
            break;
          case 'box':
          default:
            geo = new THREE.BoxGeometry(1, 1, 1);
            break;
        }
        disposableGeos.push(geo);

        const isDoubleSided = part.shape === 'lathe' || part.shape === 'hemisphere';
        let mat: THREE.Material;
        const partColor = new THREE.Color(part.color || '#cbd5e1');
        if (part.material === 'glass') {
          mat = new THREE.MeshPhysicalMaterial({
            color: partColor,
            metalness: 0.05,
            roughness: 0.05,
            transparent: true,
            opacity: 0.34,
            reflectivity: 0.95,
            clearcoat: 1.0,
            clearcoatRoughness: 0.04,
            depthWrite: false,
            side: isDoubleSided ? THREE.DoubleSide : THREE.FrontSide,
          });
        } else if (part.material === 'glossy') {
          const physMat = new THREE.MeshPhysicalMaterial({
            color: partColor,
            metalness: 0.18,
            roughness: 0.16,
            clearcoat: 0.92,
            clearcoatRoughness: 0.08,
            side: isDoubleSided ? THREE.DoubleSide : THREE.FrontSide,
          });
          mat = physMat;
          customTintableMats.push(physMat);
        } else if (part.material === 'emissive') {
          mat = new THREE.MeshStandardMaterial({
            color: partColor,
            emissive: partColor,
            emissiveIntensity: 1.45,
            roughness: 0.2,
            metalness: 0.15,
            side: isDoubleSided ? THREE.DoubleSide : THREE.FrontSide,
          });
        } else if (part.material === 'brass') {
          mat = new THREE.MeshStandardMaterial({
            color: partColor,
            metalness: 0.92,
            roughness: 0.24,
            side: isDoubleSided ? THREE.DoubleSide : THREE.FrontSide,
          });
        } else if (part.material === 'wood') {
          mat = new THREE.MeshStandardMaterial({
            color: partColor,
            metalness: 0.05,
            roughness: 0.74,
            bumpMap: brushTex,
            bumpScale: 0.01,
            side: isDoubleSided ? THREE.DoubleSide : THREE.FrontSide,
          });
        } else if (part.material === 'matte') {
          mat = new THREE.MeshStandardMaterial({
            color: partColor,
            metalness: 0.12,
            roughness: 0.82,
            side: isDoubleSided ? THREE.DoubleSide : THREE.FrontSide,
          });
        } else {
          const metalMat = new THREE.MeshStandardMaterial({
            color: partColor,
            metalness: 0.9,
            roughness: 0.2,
            bumpMap: brushTex,
            bumpScale: 0.005,
            side: isDoubleSided ? THREE.DoubleSide : THREE.FrontSide,
          });
          mat = metalMat;
          customTintableMats.push(metalMat);
        }
        disposableMats.push(mat);

        const mesh = new THREE.Mesh(geo, mat);
        mesh.position.set(...part.position);
        if (part.rotation) {
          mesh.rotation.set(...part.rotation);
        }
        if (part.scale) {
          mesh.scale.set(...part.scale);
        } else if (part.shape === 'box') {
          mesh.scale.set(r * 2, h, r * 2);
        }

        if (part.material === 'glass') {
          mesh.renderOrder = 5;
        } else {
          mesh.castShadow = true;
          mesh.receiveShadow = true;
        }

        mesh.userData.partName = part.name;
        if (part.note) {
          mesh.userData.partNote = part.note;
        }

        const exp = part.explode ?? [0, 0.25, 0];
        if (part.orbit) {
          const orbitPivot = new THREE.Group();
          orbitPivot.position.set(...part.orbit.center);
          mesh.position.sub(orbitPivot.position);
          orbitPivot.add(mesh);
          addPart(assembly, orbitPivot, new THREE.Vector3(exp[0], exp[1], exp[2]), part.name, part.note);
          animatedSpinners.push({
            obj: orbitPivot,
            axis: part.orbit.axis,
            speed: part.orbit.speed,
          });
        } else {
          addPart(assembly, mesh, new THREE.Vector3(exp[0], exp[1], exp[2]), part.name, part.note);
          if (part.spin) {
            animatedSpinners.push({
              obj: mesh,
              axis: part.spin.axis,
              speed: part.spin.speed,
            });
          }
        }
      }

      assembly.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(assembly);
      if (!box.isEmpty()) {
        const size = new THREE.Vector3();
        const center = new THREE.Vector3();
        box.getSize(size);
        box.getCenter(center);
        const maxDim = Math.max(size.x, size.y, size.z, 0.01);
        const targetSpan = 2.4;
        const fitScale = maxDim > 2.8 || maxDim < 1.2 ? targetSpan / maxDim : 1;
        assembly.scale.setScalar(fitScale);
        assembly.position.set(
          -center.x * fitScale,
          -box.min.y * fitScale + 0.02,
          -center.z * fitScale
        );
      }
    };

    const applyFinish = (id: FinishId) => {
      const spec = FINISHES.find((f) => f.id === id) ?? FINISHES[0];
      primaryMetalMat.color.setHex(spec.primaryHex);
      accentMat.color.setHex(spec.accentHex);
      accentMat.emissive.setHex(spec.accentHex);
      if (stateRef.current.exhibit === 'custom') {
        for (const m of customTintableMats) {
          m.color.setHex(spec.primaryHex);
        }
      }
      stateRef.current.needsRender = true;
    };

    const applyLighting = (id: LightingPresetId) => {
      const preset = LIGHTING_PRESETS[id] ?? LIGHTING_PRESETS.studio;
      (scene.background as THREE.Color).setHex(preset.bgHex);
      if (scene.fog instanceof THREE.FogExp2) {
        scene.fog.color.setHex(preset.bgHex);
      }
      keyLight.color.setHex(preset.keyHex);
      keyLight.intensity = preset.keyIntensity;
      rimLight.color.setHex(preset.rimHex);
      rimLight.intensity = preset.rimIntensity;
      hemi.color.setHex(preset.hemiSky);
      stateRef.current.needsRender = true;
    };

    const rebuildExhibit = (id: ExhibitId, customBp?: Blueprint3D | null) => {
      if (id === 'tourbillon') buildTourbillon();
      else if (id === 'orrery') buildOrrery();
      else if (id === 'custom') {
        const bp = customBp ?? stateRef.current.customBlueprint;
        if (bp) buildCustomFromBlueprint(bp);
        else buildTourbillon();
      } else {
        buildAeroGt();
      }
      stateRef.current.needsRender = true;
    };

    rebuildExhibitRef.current = rebuildExhibit;
    applyFinishRef.current = applyFinish;
    applyLightingRef.current = applyLighting;
    captureSnapshotRef.current = () => {
      renderer.render(scene, camera);
      const url = renderer.domElement.toDataURL('image/png');
      const a = document.createElement('a');
      a.href = url;
      a.download = `axionyx-${stateRef.current.exhibit}-${stateRef.current.finish}.png`;
      a.click();
    };

    rebuildExhibit(stateRef.current.exhibit);
    applyFinish(stateRef.current.finish);
    applyLighting(stateRef.current.lighting);

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    // Throttled Raycast Part Inspector (Hover + Click-to-Pin for Study Notes)
    const raycaster = new THREE.Raycaster();
    let lastRaycastMs = 0;
    let pointerDownClient = { x: 0, y: 0 };

    const inspectAtPointer = (clientX: number, clientY: number): InspectedPartInfo | null => {
      const rect = renderer.domElement.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) return null;
      _pointerNdc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
      _pointerNdc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(_pointerNdc, camera);
      const hits = raycaster.intersectObjects(subjectRoot.children, true);
      if (hits.length > 0) {
        let obj: THREE.Object3D | null = hits[0].object;
        while (obj && !obj.userData.partName) {
          obj = obj.parent;
        }
        if (obj?.userData.partName) {
          return {
            name: String(obj.userData.partName),
            note: obj.userData.partNote ? String(obj.userData.partNote) : undefined,
          };
        }
      }
      return null;
    };

    const onPointerMove = (e: PointerEvent) => {
      const now = performance.now();
      if (now - lastRaycastMs < 65) return;
      lastRaycastMs = now;
      const info = inspectAtPointer(e.clientX, e.clientY);
      setInspectedPart((prev) => {
        if (prev?.name === info?.name && prev?.note === info?.note) return prev;
        return info;
      });
    };
    const onPointerDown = (e: PointerEvent) => {
      pointerDownClient = { x: e.clientX, y: e.clientY };
    };
    const onPointerUp = (e: PointerEvent) => {
      const dx = e.clientX - pointerDownClient.x;
      const dy = e.clientY - pointerDownClient.y;
      if (dx * dx + dy * dy > 36) return;
      const info = inspectAtPointer(e.clientX, e.clientY);
      setPinnedPart(info);
    };
    const onPointerLeave = () => setInspectedPart(null);
    renderer.domElement.addEventListener('pointermove', onPointerMove);
    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    renderer.domElement.addEventListener('pointerup', onPointerUp);
    renderer.domElement.addEventListener('pointerleave', onPointerLeave);

    const clock = new THREE.Clock();
    let frameId = 0;
    let disposed = false;
    let currentExplode = stateRef.current.explode;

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
      const dt = Math.min(clock.getDelta(), 0.05);
      const s = stateRef.current;

      const explodeDiff = Math.abs(currentExplode - s.explode);
      if (explodeDiff > 0.0008) {
        currentExplode = THREE.MathUtils.damp(currentExplode, s.explode, 7.5, dt);
        for (const item of explodableParts) {
          _v1.copy(item.explodeOffset).multiplyScalar(currentExplode);
          _v2.copy(item.basePos).add(_v1);
          item.mesh.position.copy(_v2);
        }
        s.needsRender = true;
      }

      if (s.motionSpeed > 0) {
        for (const sp of animatedSpinners) {
          sp.obj.rotation[sp.axis] += sp.speed * s.motionSpeed * dt;
        }
        if (s.turntable) {
          turntableRoot.rotation.y += 0.22 * s.motionSpeed * dt;
        }
        s.needsRender = true;
      }

      if (s.camAnimActive) {
        const alpha = 1 - Math.exp(-6.5 * dt);
        camera.position.lerp(s.camTargetPos, alpha);
        controls.target.lerp(s.camTargetLook, alpha);
        if (camera.position.distanceTo(s.camTargetPos) < 0.02) {
          s.camAnimActive = false;
        }
        s.needsRender = true;
      }

      const dampingChanged = controls.update();
      if (dampingChanged || controlsActive || s.needsRender) {
        renderer.render(scene, camera);
        s.needsRender = false;
      }

      if (isSoftwareGl) {
        afterDraw(tick);
      } else {
        frameId = requestAnimationFrame(tick);
      }
    };

    tick();

    const handleResize = () => {
      const w = container.clientWidth || window.innerWidth;
      const h = container.clientHeight || window.innerHeight;
      if (w <= 0 || h <= 0) return;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      stateRef.current.needsRender = true;
    };
    const resizeObserver = new ResizeObserver(handleResize);
    resizeObserver.observe(container);
    window.addEventListener('resize', handleResize);

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      resizeObserver.disconnect();
      window.removeEventListener('resize', handleResize);
      renderer.domElement.removeEventListener('pointermove', onPointerMove);
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('pointerup', onPointerUp);
      renderer.domElement.removeEventListener('pointerleave', onPointerLeave);
      controls.dispose();
      clearSubject();
      floorGeo.dispose();
      stagePlinthGeo.dispose();
      contactGeo.dispose();
      floorMat.dispose();
      stagePlinthMat.dispose();
      contactMat.dispose();
      primaryMetalMat.dispose();
      matteTrimMat.dispose();
      accentMat.dispose();
      brassGearMat.dispose();
      rubyMat.dispose();
      glassMat.dispose();
      dialMat.dispose();
      dialTex.dispose();
      brushTex.dispose();
      shadowTex.dispose();
      envTex.dispose();
      renderer.dispose();
      if (audioCtxRef.current) {
        audioCtxRef.current.close().catch(() => {});
        audioCtxRef.current = null;
      }
    };
  }, []);

  const handleSelectExhibit = (id: ExhibitId, bpOverride?: Blueprint3D) => {
    setExhibit(id);
    setInspectedPart(null);
    setPinnedPart(null);
    if (bpOverride) {
      setCustomBlueprint(bpOverride);
      stateRef.current.customBlueprint = bpOverride;
    }
    rebuildExhibitRef.current(id, bpOverride);
    playMechanicalClick(620);
  };

  const handleGenerateCustom3D = async (promptOverride?: string) => {
    const query = (promptOverride ?? customPrompt).trim();
    if (!query || isBuildingCustom) return;
    setCustomPrompt(query);
    setCustomError(null);
    setIsBuildingCustom(true);
    try {
      const res = await fetch('/api/3d/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt: query }),
      });
      const data = (await res.json()) as Blueprint3D & { error?: string };
      if (!res.ok || !Array.isArray(data.parts) || data.parts.length === 0) {
        throw new Error(data.error || 'Could not construct 3D model');
      }
      setCustomBlueprint(data);
      stateRef.current.customBlueprint = data;
      setCustomHistory((prev) => {
        const filtered = prev.filter((item) => item.title.toLowerCase() !== data.title.toLowerCase());
        return [data, ...filtered].slice(0, 4);
      });
      setExhibit('custom');
      setInspectedPart(null);
      setPinnedPart(null);
      setExplode(0);
      rebuildExhibitRef.current('custom', data);
      playMechanicalClick(680);
    } catch (err) {
      setCustomError(err instanceof Error ? err.message : 'Failed to generate 3D blueprint');
    } finally {
      setIsBuildingCustom(false);
    }
  };

  const handleSelectFinish = (id: FinishId) => {
    setFinish(id);
    applyFinishRef.current(id);
    playMechanicalClick(480);
  };

  const handleSelectLighting = (id: LightingPresetId) => {
    setLighting(id);
    applyLightingRef.current(id);
    playMechanicalClick(510);
  };

  const handleSelectPreset = (id: CameraPresetId) => {
    setCameraPreset(id);
    const preset = CAMERA_PRESETS[id];
    stateRef.current.camTargetPos.set(...preset.pos);
    stateRef.current.camTargetLook.set(...preset.target);
    stateRef.current.camAnimActive = true;
    stateRef.current.needsRender = true;
    playMechanicalClick(420);
  };

  const activePart = pinnedPart ?? inspectedPart;

  return (
    <div className="fixed inset-0 z-50 w-screen h-screen overflow-hidden bg-[#0E131C] select-none">
      <div ref={mountRef} className="w-full h-full" />

      {webglError && (
        <div className="fixed inset-0 flex items-center justify-center bg-[#0E131C] p-6 text-center">
          <div className="max-w-sm rounded-2xl border border-slate-700 bg-[#121824] p-6 space-y-3 text-slate-200">
            <p className="text-sm font-semibold">{webglError}</p>
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl bg-blue-600 text-white text-xs font-semibold cursor-pointer"
            >
              Back to Chat
            </button>
          </div>
        </div>
      )}

      {/* Top HUD: Left Study Badge + Center Student/Any-Object Prompt Bar + Right Controls */}
      <div className="pointer-events-none fixed inset-x-0 top-0 p-3 sm:p-4 flex flex-wrap items-start justify-between gap-3">
        <div className="pointer-events-auto max-w-[270px] rounded-xl border border-slate-700/80 bg-[#121824]/92 px-3.5 py-2 text-slate-100 shadow-lg">
          <div className="text-[11px] font-mono uppercase tracking-wider text-blue-400">
            {exhibit === 'custom' && customBlueprint?.category
              ? `Axionyx AI 3D Lab · ${customBlueprint.category}`
              : 'Axionyx AI 3D Lab · Student & CAD'}
          </div>
          <div className="text-sm font-semibold text-white">
            {exhibit === 'custom' && customBlueprint
              ? `${customBlueprint.title} (${customBlueprint.parts.length}-Part)`
              : exhibit === 'tourbillon'
              ? 'Tourbillon Chronometer (11-Part)'
              : exhibit === 'orrery'
              ? 'Celestial Orrery (9-Part)'
              : 'Aero-GT Prototype (10-Part)'}
          </div>
          {activePart ? (
            <div className="mt-1.5 border-t border-slate-700/70 pt-1.5 space-y-0.5">
              <div className="flex items-center justify-between gap-2 text-[11px] font-mono text-sky-300">
                <span className="truncate">Part: {activePart.name}</span>
                {pinnedPart && (
                  <button
                    type="button"
                    onClick={() => setPinnedPart(null)}
                    className="text-[10px] text-slate-400 hover:text-white cursor-pointer"
                  >
                    clear
                  </button>
                )}
              </div>
              {activePart.note && (
                <p className="text-[11px] leading-snug text-slate-300">{activePart.note}</p>
              )}
            </div>
          ) : (
            exhibit === 'custom' &&
            customBlueprint?.summary && (
              <p className="mt-1 text-[11px] leading-snug text-slate-400 line-clamp-2">
                {customBlueprint.summary}
              </p>
            )
          )}
        </div>

        {/* Universal Student + Any-Object 3D Prompt Bar (Solid Dark Surface, Zero Backdrop Blur) */}
        <div className="pointer-events-auto flex flex-col items-center gap-1.5 w-full sm:w-auto sm:min-w-[390px] sm:max-w-[540px] order-3 sm:order-2">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void handleGenerateCustom3D();
            }}
            className="w-full flex items-center gap-1.5 rounded-xl border border-slate-700/90 bg-[#121824]/95 px-2.5 py-1.5 shadow-xl focus-within:border-blue-500/80 transition-colors"
          >
            <Sparkles className="w-4 h-4 text-blue-400 shrink-0" />
            <input
              type="text"
              value={customPrompt}
              onChange={(e) => setCustomPrompt(e.target.value)}
              placeholder="Type any study model or 3D object (Heart, DNA, Atom, Rocket, Car)..."
              aria-label="Describe any 3D object to build"
              className="flex-1 min-w-0 bg-transparent text-xs sm:text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none select-text"
            />
            <button
              type="submit"
              disabled={!customPrompt.trim() || isBuildingCustom}
              className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 disabled:opacity-45 px-3 py-1.5 text-xs font-semibold text-white transition-colors shrink-0 cursor-pointer"
            >
              {isBuildingCustom ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>Building...</span>
                </>
              ) : (
                <span>Build 3D</span>
              )}
            </button>
          </form>

          {customError ? (
            <div className="text-[11px] text-rose-400 bg-[#121824]/95 border border-rose-500/30 rounded-lg px-2.5 py-1">
              {customError}
            </div>
          ) : (
            <div className="flex flex-wrap items-center justify-center gap-1 text-[11px]">
              {STUDENT_TOPIC_SAMPLES.slice(0, 6).map((sample) => {
                const isActive =
                  exhibit === 'custom' &&
                  customBlueprint?.title.toLowerCase().includes(sample.toLowerCase().split(' ')[0]);
                return (
                  <button
                    key={sample}
                    type="button"
                    onClick={() => void handleGenerateCustom3D(sample)}
                    disabled={isBuildingCustom}
                    className={`px-2 py-0.5 rounded-md border transition-colors cursor-pointer disabled:opacity-40 ${
                      isActive
                        ? 'border-blue-500 bg-blue-600/25 text-blue-200'
                        : 'border-slate-700/80 bg-[#121824]/92 text-slate-300 hover:text-white'
                    }`}
                  >
                    {sample}
                  </button>
                );
              })}
              {customHistory
                .filter(
                  (h) =>
                    !STUDENT_TOPIC_SAMPLES.slice(0, 6).some((s) =>
                      h.title.toLowerCase().includes(s.toLowerCase().split(' ')[0])
                    )
                )
                .slice(0, 2)
                .map((item) => (
                  <button
                    key={item.title}
                    type="button"
                    onClick={() => handleSelectExhibit('custom', item)}
                    className={`px-2 py-0.5 rounded-md border transition-colors cursor-pointer ${
                      exhibit === 'custom' && customBlueprint?.title === item.title
                        ? 'border-emerald-500 bg-emerald-600/20 text-emerald-200'
                        : 'border-slate-700/80 bg-[#121824]/92 text-slate-400 hover:text-white'
                    }`}
                  >
                    {item.title}
                  </button>
                ))}
            </div>
          )}
        </div>

        <div className="pointer-events-auto order-2 sm:order-3 flex items-center gap-2">
          {exhibit === 'custom' && customBlueprint && (
            <button
              type="button"
              onClick={() => setStudyGuideOpen((v) => !v)}
              className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-medium shadow-lg transition-colors cursor-pointer ${
                studyGuideOpen
                  ? 'border-blue-500 bg-blue-600 text-white'
                  : 'border-slate-700/80 bg-[#121824]/92 hover:bg-[#1b2333] text-slate-200'
              }`}
            >
              <BookOpen className="w-3.5 h-3.5" />
              <span>Study Notes</span>
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label="Exit 3D Studio"
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700/80 bg-[#121824]/92 hover:bg-[#1b2333] px-3 py-2 text-xs font-medium text-slate-200 shadow-lg transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
            <span>Back to Chat</span>
          </button>
        </div>
      </div>

      {/* Collapsible Student Study Notes Side Drawer (Solid Dark Surface, Zero Backdrop Blur) */}
      {studyGuideOpen && exhibit === 'custom' && customBlueprint && (
        <aside className="fixed right-4 top-20 bottom-24 w-[min(320px,88vw)] rounded-2xl border border-slate-700/85 bg-[#121824]/96 shadow-2xl flex flex-col overflow-hidden text-slate-100 z-20">
          <div className="px-4 py-3 border-b border-slate-800 flex items-center justify-between gap-2">
            <div>
              <div className="text-[10px] font-mono uppercase tracking-wider text-blue-400">
                {customBlueprint.category || 'Study Guide'}
              </div>
              <h3 className="text-sm font-semibold">{customBlueprint.title}</h3>
            </div>
            <button
              type="button"
              onClick={() => setStudyGuideOpen(false)}
              aria-label="Close Study Notes"
              className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          {customBlueprint.summary && (
            <p className="px-4 py-2.5 text-xs leading-relaxed text-slate-300 border-b border-slate-800/80 bg-[#0e131c]/70">
              {customBlueprint.summary}
            </p>
          )}
          <div className="flex-1 overflow-y-auto p-3 space-y-1.5">
            {customBlueprint.parts.map((part, idx) => {
              const selected = pinnedPart?.name === part.name;
              return (
                <button
                  key={`${part.name}-${idx}`}
                  type="button"
                  onClick={() => setPinnedPart({ name: part.name, note: part.note })}
                  className={`w-full text-left rounded-xl border px-3 py-2 transition-colors cursor-pointer ${
                    selected
                      ? 'border-blue-500 bg-blue-600/15'
                      : 'border-slate-800 bg-[#0b0f17] hover:border-slate-700'
                  }`}
                >
                  <div className="flex items-center gap-2">
                    <span
                      className="w-2.5 h-2.5 rounded-full shrink-0 border border-white/20"
                      style={{ backgroundColor: part.color }}
                    />
                    <span className="text-xs font-semibold text-white truncate">
                      {idx + 1}. {part.name}
                    </span>
                  </div>
                  {part.note && (
                    <p className="mt-1 text-[11px] leading-snug text-slate-400">{part.note}</p>
                  )}
                </button>
              );
            })}
          </div>
        </aside>
      )}

      {/* Unified Collapsible Bottom Control Dock (Zero Backdrop Blur) */}
      <div
        className={`fixed bottom-5 left-1/2 -translate-x-1/2 w-[min(1040px,95vw)] transition-transform duration-300 ease-out ${
          dockCollapsed ? 'translate-y-[calc(100%+24px)]' : 'translate-y-0'
        }`}
      >
        <div className="flex justify-center mb-2">
          <button
            type="button"
            onClick={() => setDockCollapsed((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-full border border-slate-700/80 bg-[#121824]/95 hover:bg-[#1b2333] px-3 py-1 text-[11px] font-medium text-slate-300 shadow-md cursor-pointer"
          >
            <ChevronDown className="w-3.5 h-3.5" />
            <span>Hide Controls (H)</span>
          </button>
        </div>

        <div className="rounded-2xl border border-slate-700/80 bg-[#121824]/95 px-4 py-3 shadow-2xl flex flex-wrap items-center justify-between gap-2.5 text-xs text-slate-200">
          {/* Exhibit Selector */}
          <div className="flex items-center gap-1 bg-[#0b0f17] rounded-xl p-1 border border-slate-800">
            {(
              [
                ['tourbillon', 'Chrono'],
                ['orrery', 'Orrery'],
                ['aerogt', 'Aero-GT'],
                ...(customBlueprint ? ([['custom', 'Custom']] as const) : []),
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => handleSelectExhibit(id)}
                className={`px-2.5 py-1 rounded-lg font-medium transition-colors cursor-pointer ${
                  exhibit === id
                    ? 'bg-blue-600 text-white'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {/* Exploded Slider */}
          <label className="flex items-center gap-2 min-w-[155px]">
            <span className="text-[11px] font-medium text-slate-400 whitespace-nowrap">
              Explode
            </span>
            <input
              type="range"
              min={0}
              max={1}
              step={0.01}
              value={explode}
              onChange={(e) => setExplode(Number(e.target.value))}
              className="w-20 accent-blue-500 cursor-pointer"
            />
            <span className="font-mono tabular-nums text-[11px] w-8 text-right text-slate-300">
              {Math.round(explode * 100)}%
            </span>
          </label>

          {/* Material Finishes */}
          <div className="flex items-center gap-1.5">
            {FINISHES.map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => handleSelectFinish(f.id)}
                title={f.label}
                aria-label={`Finish: ${f.label}`}
                style={{ backgroundColor: f.swatch }}
                className={`w-5 h-5 rounded-full border-2 transition-transform cursor-pointer ${
                  finish === f.id
                    ? 'border-white scale-115'
                    : 'border-slate-700 hover:scale-105'
                }`}
              />
            ))}
          </div>

          {/* Lighting Rig */}
          <div className="flex items-center gap-1">
            {(['studio', 'warm', 'cyber'] as const).map((lid) => (
              <button
                key={lid}
                type="button"
                onClick={() => handleSelectLighting(lid)}
                className={`px-2 py-1 rounded-lg border text-[11px] font-medium transition-colors cursor-pointer ${
                  lighting === lid
                    ? 'border-amber-400/80 bg-amber-500/15 text-amber-200'
                    : 'border-slate-700 bg-[#0b0f17] text-slate-400 hover:text-white'
                }`}
              >
                {LIGHTING_PRESETS[lid].label}
              </button>
            ))}
          </div>

          {/* Camera Presets */}
          <div className="flex items-center gap-1">
            {(['hero', 'top', 'side', 'detail'] as const).map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => handleSelectPreset(preset)}
                className={`px-2 py-1 rounded-lg border text-[11px] font-medium capitalize transition-colors cursor-pointer ${
                  cameraPreset === preset
                    ? 'border-blue-500 bg-blue-600/20 text-blue-300'
                    : 'border-slate-700 bg-[#0b0f17] text-slate-400 hover:text-white'
                }`}
              >
                {preset}
              </button>
            ))}
          </div>

          {/* Speed + Turntable + Sound + Snapshot */}
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setMotionSpeed((s) => (s === 0 ? 1 : s === 1 ? 2 : 0))}
              className="px-2.5 py-1 rounded-lg border border-slate-700 bg-[#0b0f17] text-[11px] font-mono tabular-nums text-slate-300 hover:text-white cursor-pointer"
            >
              {motionSpeed === 0 ? 'Paused' : `${motionSpeed}x`}
            </button>
            <button
              type="button"
              onClick={() => setTurntable((t) => !t)}
              title="Toggle turntable rotation"
              aria-label="Toggle turntable rotation"
              className={`p-1.5 rounded-lg border cursor-pointer ${
                turntable
                  ? 'border-blue-500 bg-blue-600/20 text-blue-300'
                  : 'border-slate-700 bg-[#0b0f17] text-slate-400 hover:text-white'
              }`}
            >
              <RotateCw className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => captureSnapshotRef.current()}
              title="Download PNG snapshot"
              aria-label="Download PNG snapshot"
              className="p-1.5 rounded-lg border border-slate-700 bg-[#0b0f17] text-slate-300 hover:text-white cursor-pointer"
            >
              <Camera className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setSoundEnabled((v) => !v)}
              aria-label={soundEnabled ? 'Mute sound' : 'Enable sound'}
              className="p-1.5 rounded-lg border border-slate-700 bg-[#0b0f17] text-slate-300 hover:text-white cursor-pointer"
            >
              {soundEnabled ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
            </button>
          </div>
        </div>
      </div>

      {dockCollapsed && (
        <button
          type="button"
          onClick={() => setDockCollapsed(false)}
          className="fixed bottom-4 left-1/2 -translate-x-1/2 inline-flex items-center gap-1.5 rounded-full border border-slate-700/80 bg-[#121824]/95 hover:bg-[#1b2333] px-3.5 py-1.5 text-xs font-medium text-slate-200 shadow-lg cursor-pointer"
        >
          <ChevronUp className="w-3.5 h-3.5" />
          <span>Show Controls (H)</span>
        </button>
      )}
    </div>
  );
}
