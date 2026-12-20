import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';

export type BlueprintShape =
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

export type BlueprintMaterialKind =
  | 'metal'
  | 'matte'
  | 'glossy'
  | 'glass'
  | 'emissive'
  | 'wood'
  | 'brass';

export interface BlueprintPart {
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

export interface Blueprint3D {
  title: string;
  category: string;
  summary: string;
  source: 'ai' | 'student' | 'procedural';
  parts: BlueprintPart[];
}

const blueprintCache = new Map<string, { expiresAt: number; value: Blueprint3D }>();

const BLUEPRINT_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    title: {
      type: Type.STRING,
      description: 'Concise 2-4 word display title of the 3D object.',
    },
    category: {
      type: Type.STRING,
      description:
        'Subject category such as Biology, Chemistry, Physics, Astronomy, Earth Science, Engineering, Architecture, or Custom.',
    },
    summary: {
      type: Type.STRING,
      description: 'One clear student-friendly sentence explaining what this 3D model shows.',
    },
    parts: {
      type: Type.ARRAY,
      description:
        '10 to 24 connected, accurately proportioned 3D sub-parts forming a recognizable model centered around X=0, Z=0, base near Y=0.05 and top near Y=2.2. Adjacent parts MUST touch/overlap slightly so nothing floats detached.',
      items: {
        type: Type.OBJECT,
        properties: {
          name: { type: Type.STRING, description: 'Clear part label e.g. Left Ventricle, Guitar Neck, Main Wing' },
          note: { type: Type.STRING, description: 'Short 1-sentence educational note about this part.' },
          shape: {
            type: Type.STRING,
            description:
              'One of: box, cylinder, cone, pyramid, sphere, hemisphere, torus, arch, capsule, octahedron, dodecahedron, lathe, tube',
          },
          position: {
            type: Type.ARRAY,
            items: { type: Type.NUMBER },
            description: 'Center [x, y, z] in world space. For tube shapes using curvePoints, set [0, 0, 0].',
          },
          rotation: {
            type: Type.ARRAY,
            items: { type: Type.NUMBER },
            description:
              'Euler rotation [rx, ry, rz] in radians. Note: torus defaults to vertical XY plane—use [1.5708, 0, 0] to lay flat horizontally.',
          },
          scale: {
            type: Type.ARRAY,
            items: { type: Type.NUMBER },
            description:
              'Dimensions [sx, sy, sz]. REQUIRED for box (exact [width, height, depth]). Leave omitted or [1,1,1] for cylinder/cone/torus unless intentionally squashing into an ellipsoid.',
          },
          radius: { type: Type.NUMBER, description: 'Primary radius for sphere, hemisphere, cone, pyramid, torus, arch, capsule' },
          radiusTop: { type: Type.NUMBER, description: 'Top radius for cylinder (default equals radiusBottom)' },
          radiusBottom: { type: Type.NUMBER, description: 'Bottom radius for cylinder (default equals radiusTop)' },
          height: { type: Type.NUMBER, description: 'Height along Y axis for cylinder, cone, pyramid, capsule' },
          tube: { type: Type.NUMBER, description: 'Tube radius for torus, arch, or tube shape (typically 0.03..0.14)' },
          lathePoints: {
            type: Type.ARRAY,
            description:
              'For lathe shape only: 5-10 {r, y} profile pairs LOCAL to position (centered around y=0, ascending bottom to top).',
            items: {
              type: Type.OBJECT,
              properties: {
                r: { type: Type.NUMBER },
                y: { type: Type.NUMBER },
              },
              required: ['r', 'y'],
            },
          },
          curvePoints: {
            type: Type.ARRAY,
            description:
              'For tube shape only: 3-8 {x, y, z} 3D spline points tracing pipes, vessels, necks, handles, arches, cables, or tails.',
            items: {
              type: Type.OBJECT,
              properties: {
                x: { type: Type.NUMBER },
                y: { type: Type.NUMBER },
                z: { type: Type.NUMBER },
              },
              required: ['x', 'y', 'z'],
            },
          },
          color: { type: Type.STRING, description: 'Hex color string like #e2e8f0 or #ef4444' },
          material: {
            type: Type.STRING,
            description: 'One of: metal, matte, glossy, glass, emissive, wood, brass',
          },
          explode: {
            type: Type.ARRAY,
            items: { type: Type.NUMBER },
            description: 'Outward [ex, ey, ez] separation vector for exploded view (-1.2 to 1.2)',
          },
          spinAxis: {
            type: Type.STRING,
            description: 'Optional ONLY for rotating parts (wheels, propellers, gears, rotors): x, y, or z',
          },
          spinSpeed: {
            type: Type.NUMBER,
            description: 'Optional angular speed rad/s for rotating parts only (0 for static parts)',
          },
        },
        required: ['name', 'note', 'shape', 'position', 'color', 'material'],
      },
    },
  },
  required: ['title', 'category', 'summary', 'parts'],
};

const VALID_SHAPES = new Set<BlueprintShape>([
  'box',
  'cylinder',
  'cone',
  'pyramid',
  'sphere',
  'hemisphere',
  'torus',
  'arch',
  'capsule',
  'octahedron',
  'dodecahedron',
  'lathe',
  'tube',
]);

const VALID_MATERIALS = new Set<BlueprintMaterialKind>([
  'metal',
  'matte',
  'glossy',
  'glass',
  'emissive',
  'wood',
  'brass',
]);

function clampNum(v: unknown, fallback: number, min: number, max: number): number {
  const n = typeof v === 'number' && Number.isFinite(v) ? v : fallback;
  return Math.max(min, Math.min(max, n));
}

function toVec3(
  arr: unknown,
  fallback: [number, number, number],
  min: number,
  max: number
): [number, number, number] {
  if (!Array.isArray(arr) || arr.length < 3) return fallback;
  return [
    clampNum(arr[0], fallback[0], min, max),
    clampNum(arr[1], fallback[1], min, max),
    clampNum(arr[2], fallback[2], min, max),
  ];
}

function normalizeColor(c: unknown, fallback = '#cbd5e1'): string {
  if (typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c.trim())) {
    return c.trim();
  }
  return fallback;
}

function sanitizeBlueprint(raw: unknown, prompt: string): Blueprint3D | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as { title?: unknown; category?: unknown; summary?: unknown; parts?: unknown };
  if (!Array.isArray(obj.parts) || obj.parts.length === 0) return null;

  const cleanParts: BlueprintPart[] = [];
  for (const item of obj.parts.slice(0, 32)) {
    if (!item || typeof item !== 'object') continue;
    const p = item as Record<string, unknown>;
    const rawShape = String(p.shape || 'box').toLowerCase() as BlueprintShape;
    let shape: BlueprintShape = VALID_SHAPES.has(rawShape) ? rawShape : 'box';
    const rawMat = String(p.material || 'metal').toLowerCase() as BlueprintMaterialKind;
    const material: BlueprintMaterialKind = VALID_MATERIALS.has(rawMat) ? rawMat : 'metal';

    let position = toVec3(p.position, [0, 1, 0], -6, 6);
    const rotation = p.rotation ? toVec3(p.rotation, [0, 0, 0], -Math.PI * 2, Math.PI * 2) : undefined;
    const scale = p.scale ? toVec3(p.scale, [1, 1, 1], 0.02, 6) : undefined;

    const rBase = clampNum(p.radius, 0.3, 0.02, 3);
    const radiusTop =
      p.radiusTop !== undefined
        ? clampNum(p.radiusTop, rBase, 0.01, 3)
        : p.radiusBottom !== undefined
        ? clampNum(p.radiusBottom, rBase, 0.01, 3)
        : rBase;
    const radiusBottom =
      p.radiusBottom !== undefined
        ? clampNum(p.radiusBottom, rBase, 0.01, 3)
        : p.radiusTop !== undefined
        ? clampNum(p.radiusTop, rBase, 0.01, 3)
        : rBase;
    const height = clampNum(p.height, 0.7, 0.03, 5);
    const tube = clampNum(p.tube, 0.07, 0.01, 1);

    let lathePoints: Array<[number, number]> | undefined;
    if (shape === 'lathe' && Array.isArray(p.lathePoints)) {
      const pts: Array<[number, number]> = [];
      for (const pt of p.lathePoints) {
        if (Array.isArray(pt) && pt.length >= 2) {
          pts.push([clampNum(pt[0], 0.3, 0, 2.5), clampNum(pt[1], 0, -3, 4)]);
        } else if (pt && typeof pt === 'object') {
          const rec = pt as Record<string, unknown>;
          pts.push([clampNum(rec.r, 0.3, 0, 2.5), clampNum(rec.y, 0, -3, 4)]);
        }
      }
      if (pts.length >= 3) {
        pts.sort((a, b) => a[1] - b[1]);
        const minY = pts[0][1];
        const maxY = pts[pts.length - 1][1];
        // Prevent double-Y offset when AI places world coordinates inside lathePoints + position.y
        if (Math.abs(position[1]) > 0.25 && minY >= 0 && maxY > 0.5) {
          const midY = (minY + maxY) * 0.5;
          lathePoints = pts.map(([r, y]) => [r, y - midY]);
        } else {
          lathePoints = pts;
        }
      }
    }

    let curvePoints: Array<[number, number, number]> | undefined;
    if (shape === 'tube' && Array.isArray(p.curvePoints)) {
      const pts: Array<[number, number, number]> = [];
      for (const pt of p.curvePoints) {
        if (Array.isArray(pt) && pt.length >= 3) {
          pts.push([
            clampNum(pt[0], 0, -4, 4),
            clampNum(pt[1], 0, -4, 4),
            clampNum(pt[2], 0, -4, 4),
          ]);
        } else if (pt && typeof pt === 'object') {
          const rec = pt as Record<string, unknown>;
          pts.push([
            clampNum(rec.x, 0, -4, 4),
            clampNum(rec.y, 0, -4, 4),
            clampNum(rec.z, 0, -4, 4),
          ]);
        }
      }
      if (pts.length >= 2) {
        curvePoints = pts;
        // If AI gave world spline coordinates AND a non-zero position, don't double-offset when points already span > 0.3 in Y
        const ys = pts.map((pt) => pt[1]);
        if (Math.max(...ys) > 0.5 && Math.abs(position[1]) > 0.25) {
          position = [0, 0, 0];
        }
      }
    }

    if (shape === 'lathe' && !lathePoints) shape = 'cylinder';
    if (shape === 'tube' && !curvePoints) shape = 'cylinder';

    const explode = p.explode
      ? toVec3(p.explode, [0, 0, 0], -1.8, 1.8)
      : ([
          clampNum(position[0] * 0.45, 0, -1.2, 1.2),
          clampNum((position[1] - 1) * 0.4, 0.25, -1.2, 1.2),
          clampNum(position[2] * 0.45, 0, -1.2, 1.2),
        ] as [number, number, number]);

    const spinAxisRaw = typeof p.spinAxis === 'string' ? p.spinAxis.toLowerCase() : '';
    const spinSpeedNum = typeof p.spinSpeed === 'number' && Number.isFinite(p.spinSpeed) ? p.spinSpeed : 0;
    const spin =
      (spinAxisRaw === 'x' || spinAxisRaw === 'y' || spinAxisRaw === 'z') && Math.abs(spinSpeedNum) > 0.01
        ? { axis: spinAxisRaw as 'x' | 'y' | 'z', speed: clampNum(spinSpeedNum, 1.5, -8, 8) }
        : undefined;

    cleanParts.push({
      name: typeof p.name === 'string' && p.name.trim() ? p.name.trim().slice(0, 48) : 'Component',
      note: typeof p.note === 'string' && p.note.trim() ? p.note.trim().slice(0, 140) : undefined,
      shape,
      position,
      rotation,
      scale:
        shape === 'box' && !scale
          ? [clampNum(rBase * 2, 0.6, 0.05, 4), height, clampNum(rBase * 2, 0.6, 0.05, 4)]
          : scale,
      radius: rBase,
      radiusTop,
      radiusBottom,
      height,
      tube,
      lathePoints,
      curvePoints,
      color: normalizeColor(p.color),
      material,
      explode,
      spin,
    });
  }

  if (cleanParts.length === 0) return null;
  const title =
    typeof obj.title === 'string' && obj.title.trim()
      ? obj.title.trim().slice(0, 42)
      : prompt.trim().slice(0, 42);
  const category =
    typeof obj.category === 'string' && obj.category.trim()
      ? obj.category.trim().slice(0, 28)
      : 'Custom 3D';
  const summary =
    typeof obj.summary === 'string' && obj.summary.trim()
      ? obj.summary.trim().slice(0, 180)
      : `Interactive ${cleanParts.length}-part 3D model of ${title}.`;

  return {
    title,
    category,
    summary,
    source: 'ai',
    parts: cleanParts,
  };
}

function matchCuratedStudentModel(rawPrompt: string): Blueprint3D | null {
  const lower = rawPrompt.trim().toLowerCase();

  // 1. Human Heart (Anatomy)
  if (/^(the\s+)?(human\s+)?heart(\s+(anatomy|model|diagram|3d))?$/i.test(lower)) {
    return {
      title: 'Human Heart',
      category: 'Biology',
      summary: 'Four-chambered muscular organ pumping deoxygenated blood to the lungs and oxygenated blood through the aorta.',
      source: 'student',
      parts: [
        {
          name: 'Left Ventricle',
          note: 'Thick-walled chamber that pumps oxygen-rich blood into the aorta for the entire body.',
          shape: 'sphere',
          position: [0.18, 0.72, 0.04],
          rotation: [0.08, 0, 0.34],
          scale: [0.46, 0.78, 0.42],
          radius: 1,
          color: '#b91c1c',
          material: 'glossy',
          explode: [0.35, -0.35, 0.1],
        },
        {
          name: 'Right Ventricle',
          note: 'Pumps oxygen-poor blood through the pulmonary trunk to the lungs.',
          shape: 'sphere',
          position: [-0.24, 0.78, 0.14],
          rotation: [0.08, 0, 0.24],
          scale: [0.44, 0.66, 0.38],
          radius: 1,
          color: '#991b1b',
          material: 'glossy',
          explode: [-0.4, -0.25, 0.2],
        },
        {
          name: 'Left Atrium',
          note: 'Receives freshly oxygenated blood returning from the lungs via pulmonary veins.',
          shape: 'sphere',
          position: [0.34, 1.38, -0.08],
          scale: [0.32, 0.3, 0.28],
          radius: 1,
          color: '#dc2626',
          material: 'glossy',
          explode: [0.5, 0.35, -0.15],
        },
        {
          name: 'Right Atrium',
          note: 'Receives deoxygenated blood from the body via the superior and inferior vena cava.',
          shape: 'sphere',
          position: [-0.36, 1.34, 0.02],
          scale: [0.33, 0.32, 0.3],
          radius: 1,
          color: '#7f1d1d',
          material: 'glossy',
          explode: [-0.55, 0.35, 0.1],
        },
        {
          name: 'Aortic Arch',
          note: 'Main curved artery carrying oxygen-rich blood upward and out to the systemic circulation.',
          shape: 'tube',
          position: [0, 0, 0],
          curvePoints: [
            [0.08, 1.25, 0.04],
            [0.06, 1.78, 0.06],
            [0.24, 2.02, 0.0],
            [0.34, 1.74, -0.18],
            [0.24, 0.72, -0.26],
          ],
          tube: 0.125,
          color: '#ef4444',
          material: 'matte',
          explode: [0.15, 0.75, -0.1],
        },
        {
          name: 'Brachiocephalic Artery',
          note: 'First major branch off the aortic arch supplying the right arm and head.',
          shape: 'cylinder',
          position: [-0.02, 2.15, 0.04],
          rotation: [0, 0, 0.2],
          radiusTop: 0.052,
          radiusBottom: 0.06,
          height: 0.32,
          color: '#ef4444',
          material: 'matte',
          explode: [-0.05, 0.95, 0.05],
        },
        {
          name: 'Left Common Carotid Artery',
          note: 'Carries oxygenated blood directly up to the left side of the head and brain.',
          shape: 'cylinder',
          position: [0.14, 2.2, 0.02],
          radiusTop: 0.045,
          radiusBottom: 0.05,
          height: 0.34,
          color: '#ef4444',
          material: 'matte',
          explode: [0.1, 0.98, 0.02],
        },
        {
          name: 'Left Subclavian Artery',
          note: 'Supplies oxygenated blood to the left shoulder and arm.',
          shape: 'cylinder',
          position: [0.28, 2.14, -0.02],
          rotation: [0, 0, -0.22],
          radiusTop: 0.042,
          radiusBottom: 0.048,
          height: 0.3,
          color: '#ef4444',
          material: 'matte',
          explode: [0.25, 0.92, -0.02],
        },
        {
          name: 'Pulmonary Trunk & Arteries',
          note: 'Carries deoxygenated blood from the right ventricle to the left and right lungs.',
          shape: 'tube',
          position: [0, 0, 0],
          curvePoints: [
            [-0.14, 1.15, 0.22],
            [-0.08, 1.56, 0.2],
            [0.14, 1.66, 0.14],
            [0.52, 1.64, 0.04],
          ],
          tube: 0.105,
          color: '#2563eb',
          material: 'matte',
          explode: [0.1, 0.5, 0.45],
        },
        {
          name: 'Left Pulmonary Branch',
          note: 'Delivers oxygen-poor blood into the left lung.',
          shape: 'tube',
          position: [0, 0, 0],
          curvePoints: [
            [-0.05, 1.58, 0.18],
            [-0.36, 1.64, 0.08],
            [-0.6, 1.62, 0.0],
          ],
          tube: 0.088,
          color: '#2563eb',
          material: 'matte',
          explode: [-0.35, 0.5, 0.35],
        },
        {
          name: 'Superior Vena Cava',
          note: 'Large vein returning oxygen-poor blood from the upper body to the right atrium.',
          shape: 'cylinder',
          position: [-0.42, 1.76, 0.02],
          radiusTop: 0.11,
          radiusBottom: 0.115,
          height: 0.68,
          color: '#1d4ed8',
          material: 'matte',
          explode: [-0.55, 0.72, 0.05],
        },
        {
          name: 'Inferior Vena Cava',
          note: 'Returns deoxygenated blood from the lower body into the right atrium.',
          shape: 'cylinder',
          position: [-0.4, 0.62, -0.18],
          radiusTop: 0.11,
          radiusBottom: 0.115,
          height: 0.72,
          color: '#1d4ed8',
          material: 'matte',
          explode: [-0.55, -0.4, -0.2],
        },
        {
          name: 'Anterior Coronary Artery',
          note: 'Supplies fresh oxygenated blood directly to the heart muscle tissue itself.',
          shape: 'tube',
          position: [0, 0, 0],
          curvePoints: [
            [-0.02, 1.24, 0.36],
            [-0.06, 0.92, 0.42],
            [0.02, 0.56, 0.34],
            [0.18, 0.25, 0.18],
          ],
          tube: 0.028,
          color: '#f87171',
          material: 'glossy',
          explode: [0, -0.05, 0.65],
        },
        {
          name: 'Cardiac Apex',
          note: 'Lower pointed tip of the left ventricle resting against the diaphragm.',
          shape: 'sphere',
          position: [0.32, 0.18, 0.04],
          scale: [0.18, 0.2, 0.16],
          radius: 1,
          color: '#7f1d1d',
          material: 'glossy',
          explode: [0.4, -0.65, 0.1],
        },
      ],
    };
  }

  // 2. DNA Double Helix
  if (/\b(dna|double\s*helix|genetic\s*helix)\b/i.test(lower)) {
    const parts: BlueprintPart[] = [];
    const strandA: Array<[number, number, number]> = [];
    const strandB: Array<[number, number, number]> = [];
    const steps = 16;
    const radius = 0.56;

    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const angle = t * Math.PI * 3.0;
      const y = 0.2 + t * 2.25;
      strandA.push([Math.cos(angle) * radius, y, Math.sin(angle) * radius]);
      strandB.push([Math.cos(angle + Math.PI) * radius, y, Math.sin(angle + Math.PI) * radius]);
    }

    parts.push({
      name: 'Sugar-Phosphate Backbone A',
      note: 'Alternating deoxyribose sugar and phosphate chain running 5-prime to 3-prime.',
      shape: 'tube',
      position: [0, 0, 0],
      curvePoints: strandA,
      tube: 0.058,
      color: '#38bdf8',
      material: 'glossy',
      explode: [0.45, 0, 0.45],
    });
    parts.push({
      name: 'Sugar-Phosphate Backbone B',
      note: 'Antiparallel complementary strand running 3-prime to 5-prime.',
      shape: 'tube',
      position: [0, 0, 0],
      curvePoints: strandB,
      tube: 0.058,
      color: '#818cf8',
      material: 'glossy',
      explode: [-0.45, 0, -0.45],
    });

    const pairs = [
      { left: 'Adenine (A)', right: 'Thymine (T)', leftHex: '#ef4444', rightHex: '#f59e0b' },
      { left: 'Guanine (G)', right: 'Cytosine (C)', leftHex: '#10b981', rightHex: '#ec4899' },
    ];

    for (let i = 1; i < steps; i += 2) {
      const pA = strandA[i];
      const pB = strandB[i];
      const pair = pairs[((i - 1) / 2) % 2];
      const mid: [number, number, number] = [
        (pA[0] + pB[0]) * 0.5,
        (pA[1] + pB[1]) * 0.5,
        (pA[2] + pB[2]) * 0.5,
      ];
      parts.push({
        name: `Base ${pair.left}`,
        note: `${pair.left} pairs specifically with ${pair.right} via hydrogen bonds.`,
        shape: 'tube',
        position: [0, 0, 0],
        curvePoints: [pA, mid],
        tube: 0.036,
        color: pair.leftHex,
        material: 'glossy',
        explode: [pA[0] * 0.7, 0, pA[2] * 0.7],
      });
      parts.push({
        name: `Base ${pair.right}`,
        note: `${pair.right} pairs across the helix center with ${pair.left}.`,
        shape: 'tube',
        position: [0, 0, 0],
        curvePoints: [mid, pB],
        tube: 0.036,
        color: pair.rightHex,
        material: 'glossy',
        explode: [pB[0] * 0.7, 0, pB[2] * 0.7],
      });
    }

    return {
      title: 'DNA Double Helix',
      category: 'Biology',
      summary: 'Twisted double-stranded nucleic acid with complementary A–T and G–C base pairs.',
      source: 'student',
      parts,
    };
  }

  // 3. Plant Cell
  if (/\bplant\s+cell\b/i.test(lower)) {
    return {
      title: 'Plant Cell',
      category: 'Biology',
      summary: 'Eukaryotic plant cell cutaway showing its rigid cell wall, large central vacuole, nucleus, and chloroplasts.',
      source: 'student',
      parts: [
        {
          name: 'Cellulose Cell Wall',
          note: 'Rigid outer structural layer made of cellulose that gives plant cells their fixed shape.',
          shape: 'box',
          position: [0, 0.35, 0],
          scale: [2.25, 0.52, 1.75],
          color: '#15803d',
          material: 'matte',
          explode: [0, -0.45, 0],
        },
        {
          name: 'Plasma Membrane & Cytoplasm',
          note: 'Semi-permeable inner membrane enclosing the gel-like cytosol where organelles float.',
          shape: 'box',
          position: [0, 0.44, 0],
          scale: [2.04, 0.48, 1.54],
          color: '#bbf7d0',
          material: 'matte',
          explode: [0, -0.15, 0],
        },
        {
          name: 'Central Vacuole',
          note: 'Large fluid-filled sac maintaining turgor pressure and storing water and nutrients.',
          shape: 'sphere',
          position: [-0.36, 0.82, 0.05],
          scale: [0.56, 0.34, 0.48],
          radius: 1,
          color: '#38bdf8',
          material: 'glass',
          explode: [-0.4, 0.45, 0.1],
        },
        {
          name: 'Nucleus',
          note: 'Control center housing the cell DNA and coordinating growth and protein synthesis.',
          shape: 'sphere',
          position: [0.46, 0.86, -0.16],
          radius: 0.34,
          color: '#7c3aed',
          material: 'glossy',
          explode: [0.45, 0.55, -0.2],
        },
        {
          name: 'Nucleolus',
          note: 'Dense core inside the nucleus that assembles ribosomal RNA.',
          shape: 'sphere',
          position: [0.46, 0.94, -0.16],
          radius: 0.13,
          color: '#c084fc',
          material: 'emissive',
          explode: [0.55, 0.9, -0.2],
        },
        {
          name: 'Chloroplast 1 (Photosynthesis)',
          note: 'Contains chlorophyll to capture sunlight and convert CO2 and water into glucose.',
          shape: 'sphere',
          position: [0.44, 0.74, 0.42],
          rotation: [0, 0.4, 0],
          scale: [0.24, 0.12, 0.15],
          radius: 1,
          color: '#16a34a',
          material: 'glossy',
          explode: [0.4, 0.3, 0.5],
        },
        {
          name: 'Chloroplast 2',
          note: 'Houses stacked thylakoid grana where light-dependent reactions occur.',
          shape: 'sphere',
          position: [-0.52, 0.72, -0.42],
          rotation: [0, -0.5, 0],
          scale: [0.24, 0.12, 0.15],
          radius: 1,
          color: '#16a34a',
          material: 'glossy',
          explode: [-0.45, 0.3, -0.45],
        },
        {
          name: 'Chloroplast 3',
          note: 'Double-membrane plastid essential for plant energy production.',
          shape: 'sphere',
          position: [-0.62, 0.72, 0.38],
          rotation: [0, 0.9, 0],
          scale: [0.22, 0.11, 0.14],
          radius: 1,
          color: '#22c55e',
          material: 'glossy',
          explode: [-0.5, 0.3, 0.45],
        },
        {
          name: 'Mitochondrion 1',
          note: 'Powerhouse organelle converting sugars into usable ATP energy via respiration.',
          shape: 'capsule',
          position: [0.12, 0.74, 0.48],
          rotation: [0, 0.2, Math.PI / 2],
          radius: 0.1,
          height: 0.34,
          color: '#ea580c',
          material: 'glossy',
          explode: [0.1, 0.35, 0.55],
        },
        {
          name: 'Mitochondrion 2',
          note: 'Generates cellular ATP across folded inner cristae membranes.',
          shape: 'capsule',
          position: [0.66, 0.74, 0.18],
          rotation: [0.4, 0, Math.PI / 2],
          radius: 0.095,
          height: 0.32,
          color: '#ea580c',
          material: 'glossy',
          explode: [0.6, 0.35, 0.2],
        },
        {
          name: 'Golgi Apparatus',
          note: 'Modifies, sorts, and packages proteins and lipids into vesicles for delivery.',
          shape: 'tube',
          position: [0, 0, 0],
          curvePoints: [
            [-0.12, 0.72, -0.48],
            [0.05, 0.75, -0.42],
            [0.2, 0.72, -0.52],
          ],
          tube: 0.045,
          color: '#eab308',
          material: 'glossy',
          explode: [0.05, 0.4, -0.55],
        },
        {
          name: 'Endoplasmic Reticulum',
          note: 'Folded membrane network surrounding the nucleus that synthesizes proteins and lipids.',
          shape: 'torus',
          position: [0.46, 0.75, -0.16],
          rotation: [Math.PI / 2, 0, 0],
          radius: 0.42,
          tube: 0.036,
          color: '#ec4899',
          material: 'matte',
          explode: [0.45, 0.35, -0.2],
        },
      ],
    };
  }

  // 4. Atom Model (Carbon-12 Bohr Atom)
  if (/^(bohr\s+|carbon\s+)?atom(\s+model)?$/i.test(lower)) {
    const center: [number, number, number] = [0, 1.35, 0];
    const parts: BlueprintPart[] = [];
    const nucleonOffsets: Array<[number, number, number, boolean]> = [
      [0.08, 0.06, 0.05, true],
      [-0.09, 0.05, -0.04, false],
      [0.04, -0.08, -0.07, true],
      [-0.06, -0.06, 0.08, false],
      [0.1, -0.04, -0.02, false],
      [-0.02, 0.1, -0.06, true],
      [0.0, 0.0, 0.11, true],
      [-0.11, -0.02, -0.03, true],
      [0.05, 0.09, -0.08, false],
      [-0.04, -0.1, -0.04, true],
      [0.08, -0.07, 0.07, false],
      [-0.08, 0.08, 0.06, false],
    ];
    nucleonOffsets.forEach(([ox, oy, oz, isProton], idx) => {
      parts.push({
        name: isProton ? `Proton ${idx + 1} (+)` : `Neutron ${idx + 1}`,
        note: isProton
          ? 'Positively charged particle inside the nucleus defining the atomic number.'
          : 'Electrically neutral nucleon stabilizing the atomic nucleus.',
        shape: 'sphere',
        position: [center[0] + ox, center[1] + oy, center[2] + oz],
        radius: 0.09,
        color: isProton ? '#ef4444' : '#94a3b8',
        material: 'glossy',
        explode: [ox * 3.5, oy * 3.5, oz * 3.5],
      });
    });

    const rings: Array<{ r: number; rot: [number, number, number]; electrons: number; speed: number; label: string }> = [
      { r: 0.68, rot: [Math.PI / 2.2, 0.25, 0], electrons: 2, speed: 2.2, label: 'K-Shell (Inner)' },
      { r: 1.08, rot: [Math.PI / 3, -0.65, 0.3], electrons: 2, speed: -1.4, label: 'L-Shell Orbit A' },
      { r: 1.08, rot: [-Math.PI / 3, 0.65, -0.3], electrons: 2, speed: 1.5, label: 'L-Shell Orbit B' },
    ];

    rings.forEach((ring) => {
      parts.push({
        name: `${ring.label} Path`,
        note: 'Quantized energy shell along which electrons travel around the nucleus.',
        shape: 'torus',
        position: center,
        rotation: ring.rot,
        radius: ring.r,
        tube: 0.016,
        color: '#64748b',
        material: 'metal',
        explode: [0, 0.25, 0],
      });
      for (let e = 0; e < ring.electrons; e++) {
        const a = (e / ring.electrons) * Math.PI * 2;
        parts.push({
          name: `Valence Electron`,
          note: 'Negatively charged subatomic particle orbiting the nucleus.',
          shape: 'sphere',
          position: [
            center[0] + Math.cos(a) * ring.r,
            center[1] + Math.sin(a) * ring.r * 0.45,
            center[2] + Math.sin(a) * ring.r * 0.85,
          ],
          radius: 0.068,
          color: '#38bdf8',
          material: 'emissive',
          explode: [Math.cos(a) * 0.5, 0.2, Math.sin(a) * 0.5],
          orbit: { center, axis: 'y', speed: ring.speed },
        });
      }
    });

    return {
      title: 'Carbon-12 Atom Model',
      category: 'Physics',
      summary: 'Nucleus of 6 protons and 6 neutrons surrounded by 6 orbiting electrons in two energy shells.',
      source: 'student',
      parts,
    };
  }

  // 5. Solar System
  if (/\bsolar\s+system\b/i.test(lower)) {
    const center: [number, number, number] = [0, 1.0, 0];
    const planets = [
      { name: 'Mercury', r: 0.42, size: 0.055, color: '#9ca3af', speed: 2.2, angle: 0.5, note: 'Smallest and innermost planet orbiting closest to the Sun.' },
      { name: 'Venus', r: 0.58, size: 0.085, color: '#fde68a', speed: 1.65, angle: 1.9, note: 'Hottest planet due to its dense carbon dioxide greenhouse atmosphere.' },
      { name: 'Earth', r: 0.78, size: 0.095, color: '#3b82f6', speed: 1.25, angle: 3.1, note: 'Our home rocky planet with liquid surface water and a protective atmosphere.' },
      { name: 'Mars', r: 0.98, size: 0.072, color: '#ef4444', speed: 0.95, angle: 4.5, note: 'The Red Planet, colored by iron oxide dust and home to Olympus Mons.' },
      { name: 'Jupiter', r: 1.28, size: 0.19, color: '#f59e0b', speed: 0.55, angle: 0.9, note: 'Largest gas giant in the Solar System, famous for its Great Red Spot.' },
      { name: 'Saturn', r: 1.62, size: 0.155, color: '#eab308', speed: 0.38, angle: 2.6, note: 'Gas giant encircled by wide, bright rings of ice and rock particles.' },
      { name: 'Uranus', r: 1.92, size: 0.11, color: '#67e8f9', speed: 0.25, angle: 4.9, note: 'Ice giant rotating on a steep 98-degree axial tilt.' },
    ];

    const parts: BlueprintPart[] = [
      {
        name: 'The Sun',
        note: 'G-type main-sequence star containing 99.86% of the Solar System mass.',
        shape: 'sphere',
        position: center,
        radius: 0.26,
        color: '#fbbf24',
        material: 'emissive',
        explode: [0, 0.5, 0],
      },
    ];

    for (const p of planets) {
      parts.push({
        name: `${p.name} Orbit`,
        note: `Elliptical orbital path of ${p.name} around the Sun.`,
        shape: 'torus',
        position: center,
        rotation: [Math.PI / 2, 0, 0],
        radius: p.r,
        tube: 0.008,
        color: '#475569',
        material: 'matte',
        explode: [0, 0, 0],
      });
      parts.push({
        name: p.name,
        note: p.note,
        shape: 'sphere',
        position: [
          center[0] + Math.cos(p.angle) * p.r,
          center[1],
          center[2] + Math.sin(p.angle) * p.r,
        ],
        radius: p.size,
        color: p.color,
        material: 'glossy',
        explode: [Math.cos(p.angle) * 0.45, 0.25, Math.sin(p.angle) * 0.45],
        orbit: { center, axis: 'y', speed: p.speed },
      });
      if (p.name === 'Saturn') {
        parts.push({
          name: 'Saturn Ring System',
          note: 'Extensive icy ring system orbiting Saturn equatorial plane.',
          shape: 'torus',
          position: [
            center[0] + Math.cos(p.angle) * p.r,
            center[1],
            center[2] + Math.sin(p.angle) * p.r,
          ],
          rotation: [Math.PI / 2.3, 0.25, 0],
          radius: 0.27,
          tube: 0.025,
          color: '#fde68a',
          material: 'matte',
          explode: [Math.cos(p.angle) * 0.45, 0.4, Math.sin(p.angle) * 0.45],
          orbit: { center, axis: 'y', speed: p.speed },
        });
      }
    }

    return {
      title: 'Solar System',
      category: 'Astronomy',
      summary: 'Heliocentric model of the Sun and planets revolving along concentric orbital paths.',
      source: 'student',
      parts,
    };
  }

  // 6. Water Molecule (H2O)
  if (/\b(water\s+molecule|h2o|molecule\s+of\s+water)\b/i.test(lower)) {
    const halfAngle = (104.5 / 2) * (Math.PI / 180);
    const bondLen = 0.92;
    const oxPos: [number, number, number] = [0, 1.48, 0];
    const h1Pos: [number, number, number] = [
      Math.sin(halfAngle) * bondLen,
      oxPos[1] - Math.cos(halfAngle) * bondLen,
      0,
    ];
    const h2Pos: [number, number, number] = [
      -Math.sin(halfAngle) * bondLen,
      oxPos[1] - Math.cos(halfAngle) * bondLen,
      0,
    ];
    return {
      title: 'Water Molecule (H₂O)',
      category: 'Chemistry',
      summary: 'Polar covalent molecule with one oxygen atom bonded to two hydrogen atoms at a 104.5-degree angle.',
      source: 'student',
      parts: [
        {
          name: 'Oxygen Atom (δ−)',
          note: 'Highly electronegative central atom holding a partial negative charge.',
          shape: 'sphere',
          position: oxPos,
          radius: 0.44,
          color: '#ef4444',
          material: 'glossy',
          explode: [0, 0.45, 0],
        },
        {
          name: 'Hydrogen Atom 1 (δ+)',
          note: 'Shares one electron pair with oxygen, carrying a partial positive charge.',
          shape: 'sphere',
          position: h1Pos,
          radius: 0.26,
          color: '#f8fafc',
          material: 'glossy',
          explode: [0.55, -0.35, 0],
        },
        {
          name: 'Hydrogen Atom 2 (δ+)',
          note: 'Forms the second polar covalent bond creating water dipole polarity.',
          shape: 'sphere',
          position: h2Pos,
          radius: 0.26,
          color: '#f8fafc',
          material: 'glossy',
          explode: [-0.55, -0.35, 0],
        },
        {
          name: 'Covalent Bond O–H (Right)',
          note: 'Shared electron pair forming a strong polar covalent bond.',
          shape: 'tube',
          position: [0, 0, 0],
          curvePoints: [oxPos, h1Pos],
          tube: 0.085,
          color: '#94a3b8',
          material: 'metal',
          explode: [0.28, 0.05, 0],
        },
        {
          name: 'Covalent Bond O–H (Left)',
          note: 'Shared electron pair oriented at 104.5 degrees due to lone-pair repulsion.',
          shape: 'tube',
          position: [0, 0, 0],
          curvePoints: [oxPos, h2Pos],
          tube: 0.085,
          color: '#94a3b8',
          material: 'metal',
          explode: [-0.28, 0.05, 0],
        },
        {
          name: 'Lone Electron Pair Lobes',
          note: 'Two unshared electron pairs on oxygen that push the hydrogen bonds downward.',
          shape: 'sphere',
          position: [0, 1.88, 0],
          scale: [0.42, 0.26, 0.56],
          radius: 1,
          color: '#38bdf8',
          material: 'glass',
          explode: [0, 0.85, 0],
        },
      ],
    };
  }

  // 7. Volcano Cutaway
  if (/\bvolcano\b/i.test(lower)) {
    return {
      title: 'Volcano Cross-Section',
      category: 'Earth Science',
      summary: 'Stratovolcano cutaway showing the underground magma chamber, central vent, crater, and lava flow.',
      source: 'student',
      parts: [
        {
          name: 'Earth Crust Strata',
          note: 'Layered bedrock foundation beneath the volcanic mountain.',
          shape: 'box',
          position: [0, 0.22, 0],
          scale: [2.4, 0.44, 2.2],
          color: '#57534e',
          material: 'matte',
          explode: [0, -0.45, 0],
        },
        {
          name: 'Magma Chamber',
          note: 'Subterranean reservoir of molten rock under intense pressure.',
          shape: 'sphere',
          position: [0, 0.36, 0.12],
          scale: [0.68, 0.32, 0.55],
          radius: 1,
          color: '#f97316',
          material: 'emissive',
          explode: [0, -0.15, 0.55],
        },
        {
          name: 'Volcanic Cone Mountain',
          note: 'Sloped cone built from alternating layers of hardened lava and volcanic ash.',
          shape: 'cone',
          position: [0, 1.15, 0],
          radius: 1.08,
          height: 1.5,
          color: '#44403c',
          material: 'matte',
          explode: [0, 0.2, 0],
        },
        {
          name: 'Main Magma Conduit',
          note: 'Central vertical pipe channeling molten magma upward toward the summit crater.',
          shape: 'cylinder',
          position: [0, 1.14, 0],
          radiusTop: 0.14,
          radiusBottom: 0.2,
          height: 1.52,
          color: '#ea580c',
          material: 'emissive',
          explode: [0, 0.45, 0.35],
        },
        {
          name: 'Summit Crater Lava Pool',
          note: 'Bowl-shaped opening at the top where molten lava reaches the surface.',
          shape: 'cylinder',
          position: [0, 1.9, 0],
          radiusTop: 0.26,
          radiusBottom: 0.18,
          height: 0.08,
          color: '#fbbf24',
          material: 'emissive',
          explode: [0, 0.72, 0],
        },
        {
          name: 'Surface Lava Flow',
          note: 'Molten rock pouring down the mountain flank after eruption.',
          shape: 'tube',
          position: [0, 0, 0],
          curvePoints: [
            [0.05, 1.88, 0.18],
            [0.32, 1.35, 0.48],
            [0.64, 0.85, 0.72],
            [0.88, 0.46, 0.88],
          ],
          tube: 0.075,
          color: '#ef4444',
          material: 'emissive',
          explode: [0.35, 0.2, 0.55],
        },
        {
          name: 'Eruption Ash Plume',
          note: 'Rising column of volcanic gas, steam, and fine pulverized rock.',
          shape: 'sphere',
          position: [0, 2.38, 0],
          scale: [0.46, 0.34, 0.42],
          radius: 1,
          color: '#9ca3af',
          material: 'matte',
          explode: [0, 1.0, 0],
        },
      ],
    };
  }

  // 8. Compound Microscope
  if (/\bmicroscope\b/i.test(lower)) {
    return {
      title: 'Compound Microscope',
      category: 'Biology',
      summary: 'Optical laboratory microscope with dual eyepiece, revolving objective lenses, specimen stage, and illuminator.',
      source: 'student',
      parts: [
        {
          name: 'Heavy Base',
          note: 'Weighted cast base keeping the optical column vibration-free.',
          shape: 'box',
          position: [0, 0.1, 0],
          scale: [1.15, 0.18, 1.45],
          color: '#1e293b',
          material: 'matte',
          explode: [0, -0.45, 0],
        },
        {
          name: 'LED Illuminator Lamp',
          note: 'Light source directing beams upward through the specimen slide.',
          shape: 'cylinder',
          position: [0, 0.24, 0.18],
          radiusTop: 0.18,
          radiusBottom: 0.22,
          height: 0.12,
          color: '#fef08a',
          material: 'emissive',
          explode: [0, -0.15, 0.35],
        },
        {
          name: 'Curved Structural Arm',
          note: 'Supports the optical head and connects the stage to the base.',
          shape: 'tube',
          position: [0, 0, 0],
          curvePoints: [
            [0, 0.16, -0.48],
            [0, 0.85, -0.58],
            [0, 1.55, -0.42],
            [0, 1.72, -0.05],
          ],
          tube: 0.11,
          color: '#e2e8f0',
          material: 'glossy',
          explode: [0, 0.15, -0.55],
        },
        {
          name: 'Specimen Stage',
          note: 'Flat platform holding glass slides securely over the condenser lens.',
          shape: 'box',
          position: [0, 0.78, 0.08],
          scale: [0.85, 0.07, 0.8],
          color: '#0f172a',
          material: 'metal',
          explode: [0, 0, 0.45],
        },
        {
          name: 'Glass Specimen Slide',
          note: 'Transparent slide holding the biological sample for observation.',
          shape: 'box',
          position: [0, 0.84, 0.14],
          scale: [0.46, 0.025, 0.22],
          color: '#bae6fd',
          material: 'glass',
          explode: [0, 0.25, 0.65],
        },
        {
          name: 'Coarse & Fine Focus Knob',
          note: 'Adjusts stage height precisely to bring the sample into sharp focus.',
          shape: 'cylinder',
          position: [0.22, 0.68, -0.46],
          rotation: [0, 0, Math.PI / 2],
          radiusTop: 0.13,
          radiusBottom: 0.13,
          height: 0.46,
          color: '#334155',
          material: 'metal',
          explode: [0.45, 0, -0.2],
        },
        {
          name: 'Revolving Nosepiece',
          note: 'Rotating turret holding multiple objective lenses of different magnifications.',
          shape: 'cylinder',
          position: [0, 1.46, 0.14],
          radiusTop: 0.2,
          radiusBottom: 0.22,
          height: 0.1,
          color: '#475569',
          material: 'metal',
          explode: [0, 0.45, 0.25],
          spin: { axis: 'y', speed: 0.6 },
        },
        {
          name: '40x High-Power Objective',
          note: 'Primary objective lens delivering 40x magnification close to the slide.',
          shape: 'cylinder',
          position: [0, 1.24, 0.16],
          radiusTop: 0.065,
          radiusBottom: 0.05,
          height: 0.34,
          color: '#cbd5e1',
          material: 'metal',
          explode: [0, 0.25, 0.35],
        },
        {
          name: '10x Low-Power Objective',
          note: 'Secondary lens for wider field-of-view specimen scanning.',
          shape: 'cylinder',
          position: [-0.16, 1.28, 0.06],
          rotation: [0, 0, -0.24],
          radiusTop: 0.055,
          radiusBottom: 0.045,
          height: 0.26,
          color: '#d9a84e',
          material: 'brass',
          explode: [-0.3, 0.3, 0.2],
        },
        {
          name: 'Optical Head & Prism Housing',
          note: 'Redirects light rays cleanly from the objective up into the eyepiece.',
          shape: 'cylinder',
          position: [0, 1.68, 0.1],
          radiusTop: 0.14,
          radiusBottom: 0.16,
          height: 0.32,
          color: '#f1f5f9',
          material: 'glossy',
          explode: [0, 0.65, 0.1],
        },
        {
          name: 'Inclined Eyepiece (10x Ocular)',
          note: 'Top lens you look through for a total 100x–400x magnified image.',
          shape: 'cylinder',
          position: [0, 2.02, 0.22],
          rotation: [0.45, 0, 0],
          radiusTop: 0.095,
          radiusBottom: 0.09,
          height: 0.52,
          color: '#1e293b',
          material: 'metal',
          explode: [0, 0.95, 0.35],
        },
      ],
    };
  }

  // 9. Eiffel Tower
  if (/\beiffel\s+tower\b/i.test(lower)) {
    const legCorners: Array<[number, number]> = [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ];
    const parts: BlueprintPart[] = [
      {
        name: 'Champ de Mars Plinth',
        note: 'Square stone and iron foundation anchoring the four angled corner piers.',
        shape: 'box',
        position: [0, 0.04, 0],
        scale: [1.65, 0.08, 1.65],
        color: '#334155',
        material: 'matte',
        explode: [0, -0.45, 0],
      },
    ];

    legCorners.forEach(([sx, sz], idx) => {
      parts.push({
        name: `Wrought-Iron Pier ${idx + 1}`,
        note: 'Four curved lattice corner legs distributing wind and gravity loads cleanly.',
        shape: 'tube',
        position: [0, 0, 0],
        curvePoints: [
          [sx * 0.68, 0.08, sz * 0.68],
          [sx * 0.48, 0.52, sz * 0.48],
          [sx * 0.29, 1.05, sz * 0.29],
        ],
        tube: 0.085,
        color: '#92400e',
        material: 'metal',
        explode: [sx * 0.45, -0.1, sz * 0.45],
      });
    });

    parts.push(
      {
        name: 'First Observation Deck',
        note: 'Lower public terrace 57 meters above ground tying the four corner piers together.',
        shape: 'box',
        position: [0, 0.68, 0],
        scale: [0.95, 0.09, 0.95],
        color: '#b45309',
        material: 'brass',
        explode: [0, 0.1, 0],
      },
      {
        name: 'Decorative Base Arch',
        note: 'Iconic curved iron arch spanning beneath the first deck.',
        shape: 'arch',
        position: [0, 0.14, 0.56],
        radius: 0.36,
        tube: 0.04,
        color: '#78350f',
        material: 'metal',
        explode: [0, -0.1, 0.5],
      },
      {
        name: 'Second Observation Deck',
        note: 'Mid-level deck at 115 meters where the four pillars merge into the central shaft.',
        shape: 'box',
        position: [0, 1.08, 0],
        scale: [0.58, 0.085, 0.58],
        color: '#b45309',
        material: 'brass',
        explode: [0, 0.35, 0],
      },
      {
        name: 'Tapered Upper Spire',
        note: 'Slender wrought-iron lattice shaft rising smoothly to the summit.',
        shape: 'pyramid',
        position: [0, 1.78, 0],
        radius: 0.28,
        height: 1.32,
        color: '#92400e',
        material: 'metal',
        explode: [0, 0.65, 0],
      },
      {
        name: 'Summit Observation Platform',
        note: 'Top viewing gallery at 276 meters overlooking Paris.',
        shape: 'cylinder',
        position: [0, 2.26, 0],
        radiusTop: 0.12,
        radiusBottom: 0.14,
        height: 0.1,
        color: '#d97706',
        material: 'brass',
        explode: [0, 0.9, 0],
      },
      {
        name: 'Radio Broadcast Mast',
        note: 'Topmost communication spire bringing total height to 330 meters.',
        shape: 'cylinder',
        position: [0, 2.54, 0],
        radiusTop: 0.015,
        radiusBottom: 0.04,
        height: 0.46,
        color: '#f8fafc',
        material: 'metal',
        explode: [0, 1.15, 0],
      }
    );

    return {
      title: 'Eiffel Tower',
      category: 'Architecture',
      summary: 'Puddle-iron lattice tower built in 1889 with four angled base piers, two decks, and a tapered summit spire.',
      source: 'student',
      parts,
    };
  }

  // 10. Egyptian Pyramid
  if (/\b(egyptian\s+)?pyramid(\s+of\s+giza)?\b/i.test(lower)) {
    return {
      title: 'Great Pyramid of Giza',
      category: 'History',
      summary: 'Ancient limestone pyramid showing its golden pyramidion capstone and interior King and Queen chambers.',
      source: 'student',
      parts: [
        {
          name: 'Desert Limestone Plateau',
          note: 'Solid bedrock plateau supporting over 2.3 million stone blocks.',
          shape: 'box',
          position: [0, 0.06, 0],
          scale: [2.4, 0.12, 2.4],
          color: '#d6b47c',
          material: 'matte',
          explode: [0, -0.45, 0],
        },
        {
          name: 'Limestone Pyramid Casing',
          note: 'Four triangular faces oriented closely to true north, south, east, and west.',
          shape: 'pyramid',
          position: [0, 0.92, 0],
          radius: 1.45,
          height: 1.6,
          color: '#eab676',
          material: 'matte',
          explode: [0, 0.25, 0],
        },
        {
          name: 'Electrum Capstone (Pyramidion)',
          note: 'Gilded summit stone crowning the apex to reflect sunlight.',
          shape: 'pyramid',
          position: [0, 1.76, 0],
          radius: 0.24,
          height: 0.26,
          color: '#fbbf24',
          material: 'brass',
          explode: [0, 0.95, 0],
        },
        {
          name: 'King Chamber',
          note: 'Granite burial chamber located high inside the pyramid core.',
          shape: 'box',
          position: [0, 0.78, -0.08],
          scale: [0.34, 0.22, 0.26],
          color: '#991b1b',
          material: 'matte',
          explode: [0, 0.55, -0.55],
        },
        {
          name: 'Queen Chamber',
          note: 'Lower central limestone chamber beneath the King Chamber.',
          shape: 'box',
          position: [0, 0.44, 0.05],
          scale: [0.28, 0.18, 0.22],
          color: '#b45309',
          material: 'matte',
          explode: [0, 0.1, 0.55],
        },
        {
          name: 'Grand Gallery Passage',
          note: 'Corbelled ascending corridor leading up into the King Chamber.',
          shape: 'tube',
          position: [0, 0, 0],
          curvePoints: [
            [0, 0.52, 0.65],
            [0, 0.64, 0.26],
            [0, 0.78, -0.05],
          ],
          tube: 0.055,
          color: '#f59e0b',
          material: 'emissive',
          explode: [0, 0.4, 0.65],
        },
      ],
    };
  }

  return null;
}

function buildProceduralFallbackBlueprint(prompt: string): Blueprint3D {
  const curated = matchCuratedStudentModel(prompt);
  if (curated) return curated;

  const lower = prompt.toLowerCase();
  const title = prompt.trim().slice(0, 40) || 'Custom 3D Object';

  if (/\b(rocket|spaceship|shuttle|starship|missile)\b/i.test(lower)) {
    return {
      title,
      category: 'Aerospace',
      summary: 'Multi-stage orbital launch vehicle with nose payload fairing, stabilizing fins, and rocket nozzle.',
      source: 'procedural',
      parts: [
        {
          name: 'Fuselage Body',
          note: 'Aerodynamic cylindrical airframe housing propellant tanks.',
          shape: 'lathe',
          position: [0, 1.25, 0],
          lathePoints: [
            [0.0, -0.9],
            [0.36, -0.9],
            [0.44, -0.35],
            [0.44, 0.45],
            [0.28, 0.95],
            [0.0, 1.35],
          ],
          color: '#e2e8f0',
          material: 'metal',
          explode: [0, 0.15, 0],
        },
        { name: 'Payload Window', note: 'Reinforced crew viewport.', shape: 'sphere', position: [0, 1.48, 0.36], radius: 0.17, color: '#38bdf8', material: 'glass', explode: [0, 0.35, 0.55] },
        { name: 'Command Ring', note: 'Stage separation collar.', shape: 'torus', position: [0, 1.75, 0], rotation: [Math.PI / 2, 0, 0], radius: 0.34, tube: 0.045, color: '#ef4444', material: 'glossy', explode: [0, 0.55, 0] },
        { name: 'Thruster Bell', note: 'De Laval exhaust nozzle.', shape: 'cone', position: [0, 0.22, 0], radius: 0.32, height: 0.36, color: '#334155', material: 'metal', explode: [0, -0.45, 0] },
        { name: 'Plasma Core', note: 'Superheated combustion exhaust.', shape: 'sphere', position: [0, 0.08, 0], radius: 0.2, color: '#38bdf8', material: 'emissive', explode: [0, -0.6, 0] },
        ...[0, 1, 2, 3].map((i) => {
          const a = (i / 4) * Math.PI * 2;
          return {
            name: `Stabilizer Fin ${i + 1}`,
            note: 'Aerodynamic fin keeping pitch and yaw stable during ascent.',
            shape: 'box' as const,
            position: [Math.cos(a) * 0.52, 0.48, Math.sin(a) * 0.52] as [number, number, number],
            rotation: [0, -a, 0] as [number, number, number],
            scale: [0.46, 0.52, 0.06] as [number, number, number],
            color: '#ef4444',
            material: 'glossy' as const,
            explode: [Math.cos(a) * 0.65, -0.15, Math.sin(a) * 0.65] as [number, number, number],
          };
        }),
      ],
    };
  }

  if (/\b(sword|katana|blade|lightsaber|dagger)\b/i.test(lower)) {
    return {
      title,
      category: 'Design',
      summary: 'Balanced bladed weapon with tempered edge, guard, wrapped grip, and counterweight pommel.',
      source: 'procedural',
      parts: [
        { name: 'Steel Blade', shape: 'box', position: [0, 1.65, 0], scale: [0.11, 1.85, 0.035], color: '#e2e8f0', material: 'metal', explode: [0, 0.7, 0] },
        { name: 'Blade Tip', shape: 'cone', position: [0, 2.7, 0], radius: 0.065, height: 0.28, scale: [1, 1, 0.45], color: '#f8fafc', material: 'metal', explode: [0, 1.0, 0] },
        { name: 'Tsuba Guard', shape: 'cylinder', position: [0, 0.72, 0], radiusTop: 0.28, radiusBottom: 0.28, height: 0.05, color: '#d9a84e', material: 'brass', explode: [0, 0.15, 0] },
        { name: 'Grip Wrap', shape: 'cylinder', position: [0, 0.36, 0], radiusTop: 0.07, radiusBottom: 0.065, height: 0.68, color: '#1e293b', material: 'matte', explode: [0, -0.35, 0] },
        { name: 'Pommel Cap', shape: 'sphere', position: [0, 0.03, 0], radius: 0.095, color: '#d9a84e', material: 'brass', explode: [0, -0.65, 0] },
      ],
    };
  }

  if (/\b(mug|cup|coffee|vase|bottle|goblet|trophy)\b/i.test(lower)) {
    return {
      title,
      category: 'Design',
      summary: 'Lathe-turned ceramic vessel with rim collar and curved handle.',
      source: 'procedural',
      parts: [
        {
          name: 'Ceramic Vessel',
          shape: 'lathe',
          position: [0, 0.9, 0],
          lathePoints: [
            [0.0, -0.7],
            [0.52, -0.7],
            [0.58, 0.0],
            [0.62, 0.7],
            [0.54, 0.7],
            [0.48, -0.58],
            [0.0, -0.58],
          ],
          color: '#f8fafc',
          material: 'glossy',
          explode: [0, 0.15, 0],
        },
        { name: 'Gold Rim', shape: 'torus', position: [0, 1.6, 0], rotation: [Math.PI / 2, 0, 0], radius: 0.58, tube: 0.035, color: '#d9a84e', material: 'brass', explode: [0, 0.65, 0] },
        { name: 'Curved Handle', shape: 'torus', position: [0.64, 0.95, 0], radius: 0.34, tube: 0.065, color: '#f1f5f9', material: 'glossy', explode: [0.65, 0, 0] },
        { name: 'Inner Liquid', shape: 'cylinder', position: [0, 1.38, 0], radiusTop: 0.53, radiusBottom: 0.52, height: 0.05, color: '#451a03', material: 'glossy', explode: [0, 0.45, 0] },
      ],
    };
  }

  if (/\b(house|home|building|cabin|villa|castle|temple)\b/i.test(lower)) {
    return {
      title,
      category: 'Architecture',
      summary: 'Architectural structure with stone foundation, pitched roof, windows, and entry door.',
      source: 'procedural',
      parts: [
        { name: 'Stone Foundation', shape: 'box', position: [0, 0.12, 0], scale: [2.2, 0.24, 1.7], color: '#475569', material: 'matte', explode: [0, -0.35, 0] },
        { name: 'Main Structure', shape: 'box', position: [0, 0.75, 0], scale: [1.9, 1.02, 1.4], color: '#f1f5f9', material: 'matte', explode: [0, 0, 0] },
        { name: 'Pitched Roof', shape: 'pyramid', position: [0, 1.62, 0], radius: 1.48, height: 0.75, scale: [1, 1, 0.85], color: '#9a3412', material: 'matte', explode: [0, 0.75, 0] },
        { name: 'Timber Door', shape: 'box', position: [0, 0.58, 0.72], scale: [0.36, 0.66, 0.06], color: '#78350f', material: 'wood', explode: [0, 0, 0.55] },
        { name: 'Front Window Left', shape: 'box', position: [-0.56, 0.82, 0.72], scale: [0.34, 0.34, 0.05], color: '#38bdf8', material: 'glass', explode: [-0.25, 0.1, 0.55] },
        { name: 'Front Window Right', shape: 'box', position: [0.56, 0.82, 0.72], scale: [0.34, 0.34, 0.05], color: '#38bdf8', material: 'glass', explode: [0.25, 0.1, 0.55] },
        { name: 'Chimney Stack', shape: 'box', position: [0.55, 1.75, -0.25], scale: [0.22, 0.55, 0.22], color: '#64748b', material: 'matte', explode: [0.25, 0.95, -0.2] },
      ],
    };
  }

  const hash = Array.from(prompt).reduce((acc, ch) => (acc * 31 + ch.charCodeAt(0)) >>> 0, 7);
  const huePalette = ['#38bdf8', '#f59e0b', '#10b981', '#a855f7', '#ef4444'];
  const accentHex = huePalette[hash % huePalette.length];

  return {
    title,
    category: 'Custom 3D',
    summary: `Interactive multi-part 3D assembly for ${title}.`,
    source: 'procedural',
    parts: [
      { name: 'Core Pedestal', shape: 'cylinder', position: [0, 0.25, 0], radiusTop: 0.65, radiusBottom: 0.82, height: 0.42, color: '#334155', material: 'matte', explode: [0, -0.4, 0] },
      { name: 'Central Core', shape: 'octahedron', position: [0, 1.25, 0], radius: 0.52, color: accentHex, material: 'emissive', explode: [0, 0.3, 0], spin: { axis: 'y', speed: 1.1 } },
      { name: 'Primary Gyro Ring', shape: 'torus', position: [0, 1.25, 0], rotation: [Math.PI / 3, 0.2, 0], radius: 0.95, tube: 0.055, color: '#cbd5e1', material: 'metal', explode: [0, 0.55, 0], spin: { axis: 'y', speed: -1.4 } },
      { name: 'Secondary Orbit Ring', shape: 'torus', position: [0, 1.25, 0], rotation: [-Math.PI / 3, 0, 0.4], radius: 1.18, tube: 0.04, color: '#d9a84e', material: 'brass', explode: [0, 0.75, 0], spin: { axis: 'x', speed: 0.9 } },
      { name: 'Upper Crown Spire', shape: 'cone', position: [0, 2.05, 0], radius: 0.24, height: 0.52, color: '#e2e8f0', material: 'metal', explode: [0, 0.95, 0] },
    ],
  };
}

export async function generateCustom3DBlueprintDirect(
  rawPrompt: string
): Promise<Blueprint3D> {
  const prompt = rawPrompt.trim().slice(0, 180);
  const cacheKey = prompt.toLowerCase();
  const cached = blueprintCache.get(cacheKey);
  if (cached && Date.now() < cached.expiresAt) {
    return cached.value;
  }

  // Instant museum-grade student blueprint for core curriculum models
  const curated = matchCuratedStudentModel(prompt);
  if (curated) {
    blueprintCache.set(cacheKey, { expiresAt: Date.now() + 300000, value: curated });
    return curated;
  }

  const { loadApiKey } = await import('./storage');
  const apiKey = loadApiKey();
  if (!apiKey) {
    return buildProceduralFallbackBlueprint(prompt);
  }

  const systemInstruction = `You are a master 3D CAD & educational anatomy/engineering architect for Three.js.
You serve students primarily (biology, chemistry, physics, astronomy, geography, history, engineering) AND can construct any real-world object or scene requested (cars, instruments, animals, robots, landmarks, tools, furniture).

CRITICAL THREE.JS GEOMETRY & CONNECTION RULES (Follow strictly so the model looks accurate and never broken):
1. Coordinate frame: +Y is UP, +Z is FRONT, X is LEFT/RIGHT. Ground base near Y=0.05..0.2 and top near Y=1.8..2.5. Center horizontally near X=0, Z=0.
2. NEVER leave parts floating disconnected! Every adjacent part MUST touch or slightly intersect its parent part.
3. Shape rules:
   - 'box': ALWAYS set scale: [widthX, heightY, depthZ]. Do NOT rely on radius/height for box.
   - 'cylinder' / 'cone' / 'pyramid' / 'capsule': Aligned vertically along Y by default. Set BOTH radiusTop and radiusBottom for cylinder (or omit scale). Rotate [Math.PI/2, 0, 0] to point along Z, or [0, 0, Math.PI/2] to point along X.
   - 'torus' / 'arch': Stands vertically in XY plane by default! To lay flat horizontally (e.g. orbit rings, rims, collars), set rotation: [1.5708, 0, 0].
   - 'tube': BEST shape for curved organic parts, blood vessels, bones, necks, handles, arches, cables, tails, limbs, helices, bridges! Provide 3-8 {x,y,z} curvePoints in world coordinates and set position: [0, 0, 0].
   - 'lathe': BEST shape for bottles, vases, rockets, cups, flasks, chess pieces, telescopes, lamps! Provide {r,y} points LOCAL to position (y centered around 0, ascending bottom to top).
   - 'sphere' / 'hemisphere': Use scale: [sx, sy, sz] with radius: 1 to sculpt organic organs, leaves, shells, canopies, helmets, animal bodies.
4. Add 'spinAxis'/'spinSpeed' ONLY on parts that genuinely rotate (wheels, rotors, propellers, gears). Do NOT spin static anatomy, buildings, or instruments!
5. Include a clear 1-sentence educational 'note' on every part and a helpful 'summary' for students.`;

  const attempts: Array<{ model: string; thinking: ThinkingLevel; timeoutMs: number }> = [
    { model: 'gemini-3.1-flash-lite', thinking: ThinkingLevel.MINIMAL, timeoutMs: 11000 },
    { model: 'gemini-4-hydrogen', thinking: ThinkingLevel.LOW, timeoutMs: 12000 },
  ];
  for (const { model, thinking, timeoutMs } of attempts) {
    try {
      const ai = new GoogleGenAI({ apiKey, httpOptions: { timeout: timeoutMs } });
      const reqPromise = ai.models.generateContent({
        model,
        contents: `Design an accurate, connected, well-proportioned 3D assembly blueprint for a student or creator requesting: "${prompt}"`,
        config: {
          systemInstruction,
          thinkingConfig: { thinkingLevel: thinking },
          responseMimeType: 'application/json',
          responseSchema: BLUEPRINT_SCHEMA,
        },
      });
      reqPromise.catch(() => {});
      let timerId: ReturnType<typeof setTimeout> | undefined;
      const resp = await Promise.race([
        reqPromise,
        new Promise<never>((_, reject) => {
          timerId = setTimeout(() => reject(new Error('3D blueprint timeout')), timeoutMs);
        }),
      ]).finally(() => {
        if (timerId !== undefined) clearTimeout(timerId);
      });

      const rawText = (resp.text ?? '').trim();
      if (rawText) {
        const parsed = JSON.parse(rawText) as unknown;
        const blueprint = sanitizeBlueprint(parsed, prompt);
        if (blueprint) {
          if (blueprintCache.size > 80) {
            const first = blueprintCache.keys().next().value;
            if (first !== undefined) blueprintCache.delete(first);
          }
          blueprintCache.set(cacheKey, { expiresAt: Date.now() + 300000, value: blueprint });
          return blueprint;
        }
      }
    } catch (err) {
      console.warn(`[3D Blueprint ${model}]`, err instanceof Error ? err.message : String(err));
    }
  }

  const fallback = buildProceduralFallbackBlueprint(prompt);
  blueprintCache.set(cacheKey, { expiresAt: Date.now() + 60000, value: fallback });
  return fallback;
}
