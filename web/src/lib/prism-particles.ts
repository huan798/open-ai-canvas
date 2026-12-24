export type Vec3 = { x: number; y: number; z: number };
export type RGB = { r: number; g: number; b: number };

export type PrismParticleKind = "vertex" | "edge" | "face";

export type PrismParticle = {
    kind: PrismParticleKind;
    /** 棱镜本地 3D 坐标（未旋转、未投影） */
    pos: Vec3;
    /** 粒子贴图尺寸倍率 */
    size: number;
    /** 基础透明度 */
    alpha: number;
    /** 闪烁 / 呼吸相位 */
    phase: number;
    /** 贴图色板索引 */
    tint: number;
};

export type DustParticle = {
    /** 归一化屏幕坐标（0..1） */
    x: number;
    y: number;
    depth: number;
    size: number;
    alpha: number;
    phase: number;
    tint: number;
};

export type PrismQuality = {
    vertex: number;
    edge: number;
    face: number;
    dust: number;
    spectrum: number;
    beam: number;
};

export type PrismView = {
    width: number;
    height: number;
    cx: number;
    cy: number;
    unit: number;
    focal: number;
};

export type ProjectedPoint = {
    x: number;
    y: number;
    /** 旋转后的 Z，正数朝向观察者 */
    depth: number;
    /** 透视缩放系数 */
    scale: number;
};

export type PrismPalette = {
    dark: boolean;
    core: RGB;
    primary: RGB;
    secondary: RGB;
    violet: RGB;
    face: RGB;
    dust: RGB;
    spectrum: RGB[];
};

/** 贴图色板索引；组件按这个顺序创建/缓存 glow sprite。 */
export const PRISM_TINT = {
    core: 0,
    primary: 1,
    secondary: 2,
    violet: 3,
    face: 4,
    dust: 5,
    spectrumStart: 6,
} as const;

export const PRISM_SPECTRUM_COUNT = 7;
export const PRISM_TINT_COUNT = PRISM_TINT.spectrumStart + PRISM_SPECTRUM_COUNT;

/** 幕棱镜三角形的四个顶点（立体三棱锥，已接近质心居中）。 */
export const PRISM_VERTICES: readonly Vec3[] = [
    { x: 0, y: 1.4, z: 0.1 },
    { x: -0.86, y: -0.48, z: 0.58 },
    { x: 0.86, y: -0.48, z: 0.58 },
    { x: 0, y: -0.58, z: -0.98 },
];

export const PRISM_EDGES: readonly [number, number][] = [
    [0, 1],
    [0, 2],
    [0, 3],
    [1, 2],
    [2, 3],
    [3, 1],
];

export const PRISM_FACES: readonly [number, number, number][] = [
    [0, 1, 2],
    [0, 2, 3],
    [0, 3, 1],
    [1, 2, 3],
];

/** 折射光束从右侧底顶点（索引 2）射出。 */
export const PRISM_EXIT_VERTEX = 2;

export const PRISM_QUALITY = {
    wide: { vertex: 18, edge: 48, face: 64, dust: 70, spectrum: 18, beam: 26 },
    medium: { vertex: 14, edge: 34, face: 42, dust: 46, spectrum: 12, beam: 18 },
    narrow: { vertex: 10, edge: 26, face: 30, dust: 30, spectrum: 9, beam: 14 },
} satisfies Record<"wide" | "medium" | "narrow", PrismQuality>;

export function prismQualityForWidth(width: number): PrismQuality {
    if (width < 768) return PRISM_QUALITY.narrow;
    if (width < 1280) return PRISM_QUALITY.medium;
    return PRISM_QUALITY.wide;
}

/** 光谱七色：红 → 紫。 */
export const SPECTRUM_HEX = ["#ff6b7a", "#ff9f43", "#ffd166", "#58e0a0", "#4dd7e8", "#6c8cff", "#b07cff"] as const;

const SPECTRUM_RGB: readonly RGB[] = SPECTRUM_HEX.map((value) => ({
    r: parseInt(value.slice(1, 3), 16),
    g: parseInt(value.slice(3, 5), 16),
    b: parseInt(value.slice(5, 7), 16),
}));

/** 浅色主题把光谱色往墨色压一点，避免在米白底上发白。 */
export function spectrumColors(dark: boolean): RGB[] {
    return SPECTRUM_RGB.map((color) => (dark ? color : mixRgb(color, { r: 27, g: 29, b: 38 }, 0.14)));
}

export function clamp(value: number, min: number, max: number) {
    return Math.min(max, Math.max(min, value));
}

export function createSeededRandom(seed: number) {
    let state = seed >>> 0 || 1;
    return () => {
        state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
        return state / 4294967296;
    };
}

export function hexToRgb(value: string, fallback: RGB): RGB {
    const hex = value.trim().replace(/^#/, "");
    if (!/^[0-9a-fA-F]{3}(?:[0-9a-fA-F]{3})?$/.test(hex)) return fallback;
    const full = hex.length === 3 ? [...hex].map((part) => part + part).join("") : hex;
    return { r: parseInt(full.slice(0, 2), 16), g: parseInt(full.slice(2, 4), 16), b: parseInt(full.slice(4, 6), 16) };
}

export function rgbCss({ r, g, b }: RGB, alpha: number) {
    return `rgba(${Math.round(r)},${Math.round(g)},${Math.round(b)},${clamp(alpha, 0, 1)})`;
}

export function mixRgb(a: RGB, b: RGB, t: number): RGB {
    return { r: a.r + (b.r - a.r) * t, g: a.g + (b.g - a.g) * t, b: a.b + (b.b - a.b) * t };
}

export function resolvePrismPalette(dark: boolean, readCss: (name: string) => string): PrismPalette {
    const light = {
        core: { r: 75, g: 87, b: 214 },
        primary: { r: 92, g: 102, b: 232 },
        secondary: { r: 168, g: 115, b: 255 },
        violet: { r: 91, g: 63, b: 196 },
        face: { r: 92, g: 102, b: 232 },
        dust: { r: 124, g: 127, b: 191 },
    };
    const darkColors = {
        core: { r: 240, g: 243, b: 255 },
        primary: { r: 142, g: 155, b: 255 },
        secondary: { r: 181, g: 139, b: 255 },
        violet: { r: 184, g: 164, b: 255 },
        face: { r: 107, g: 120, b: 250 },
        dust: { r: 154, g: 166, b: 255 },
    };
    const fallback = dark ? darkColors : light;
    const parse = (name: string, fallbackColor: RGB) => hexToRgb(readCss(name), fallbackColor);
    return {
        dark,
        core: parse(dark ? "--prism-text-strong" : "--prism-indigo-ink", fallback.core),
        primary: parse(dark ? "--prism-indigo-bright" : "--prism-indigo", fallback.primary),
        secondary: dark ? { r: 181, g: 139, b: 255 } : { r: 168, g: 115, b: 255 },
        violet: parse("--prism-violet", fallback.violet),
        face: parse(dark ? "--prism-indigo-fill" : "--prism-indigo", fallback.face),
        dust: parse(dark ? "--prism-indigo-bright" : "--prism-violet", fallback.dust),
        spectrum: spectrumColors(dark),
    };
}

export function prismTints(palette: PrismPalette): RGB[] {
    return [palette.core, palette.primary, palette.secondary, palette.violet, palette.face, palette.dust, ...palette.spectrum];
}

function normalize(v: Vec3): Vec3 {
    const length = Math.hypot(v.x, v.y, v.z) || 1;
    return { x: v.x / length, y: v.y / length, z: v.z / length };
}

function cross(a: Vec3, b: Vec3): Vec3 {
    return { x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x };
}

export function createPrismParticles(quality: PrismQuality, seed = 20261224): PrismParticle[] {
    const random = createSeededRandom(seed);
    const rand = (min: number, max: number) => min + (max - min) * random();
    const particles: PrismParticle[] = [];

    // 顶点：密集发光粒子团
    for (let vertexIndex = 0; vertexIndex < PRISM_VERTICES.length; vertexIndex++) {
        const vertex = PRISM_VERTICES[vertexIndex];
        for (let i = 0; i < quality.vertex; i++) {
            const theta = random() * Math.PI * 2;
            const phi = Math.acos(2 * random() - 1);
            const radius = 0.09 * Math.cbrt(random());
            particles.push({
                kind: "vertex",
                pos: {
                    x: vertex.x + radius * Math.sin(phi) * Math.cos(theta),
                    y: vertex.y + radius * Math.cos(phi),
                    z: vertex.z + radius * Math.sin(phi) * Math.sin(theta),
                },
                size: rand(0.95, 2),
                alpha: rand(0.55, 1),
                phase: rand(0, Math.PI * 2),
                tint: i % 6 === 0 ? PRISM_TINT.core : i % 4 === 0 ? PRISM_TINT.secondary : PRISM_TINT.primary,
            });
        }
    }

    // 棱：粒子串成虚线棱（不用实线 stroke）
    for (const [startIndex, endIndex] of PRISM_EDGES) {
        const start = PRISM_VERTICES[startIndex];
        const end = PRISM_VERTICES[endIndex];
        const delta = { x: end.x - start.x, y: end.y - start.y, z: end.z - start.z };
        const direction = normalize(delta);
        const reference = Math.abs(direction.y) < 0.9 ? { x: 0, y: 1, z: 0 } : { x: 1, y: 0, z: 0 };
        const u = normalize(cross(direction, reference));
        const v = normalize(cross(direction, u));
        for (let i = 0; i < quality.edge; i++) {
            const t = (i + rand(0.12, 0.88)) / quality.edge;
            const angle = random() * Math.PI * 2;
            const jitter = rand(0.01, 0.04);
            const offsetU = Math.cos(angle) * jitter;
            const offsetV = Math.sin(angle) * jitter;
            particles.push({
                kind: "edge",
                pos: {
                    x: start.x + delta.x * t + u.x * offsetU + v.x * offsetV,
                    y: start.y + delta.y * t + u.y * offsetU + v.y * offsetV,
                    z: start.z + delta.z * t + u.z * offsetU + v.z * offsetV,
                },
                size: rand(0.55, 1.25),
                alpha: rand(0.42, 0.92),
                phase: rand(0, Math.PI * 2),
                tint: i % 7 === 0 ? PRISM_TINT.secondary : i % 5 === 0 ? PRISM_TINT.core : PRISM_TINT.primary,
            });
        }
    }

    // 面：三角形内按重心坐标撒入低透明度微粒子，形成半透明粒子面
    for (const [aIndex, bIndex, cIndex] of PRISM_FACES) {
        const a = PRISM_VERTICES[aIndex];
        const b = PRISM_VERTICES[bIndex];
        const c = PRISM_VERTICES[cIndex];
        for (let i = 0; i < quality.face; i++) {
            let u = random();
            let v = random();
            if (u + v > 1) {
                u = 1 - u;
                v = 1 - v;
            }
            const w = 1 - u - v;
            const jitter = 0.016;
            particles.push({
                kind: "face",
                pos: {
                    x: a.x * w + b.x * u + c.x * v + rand(-jitter, jitter),
                    y: a.y * w + b.y * u + c.y * v + rand(-jitter, jitter),
                    z: a.z * w + b.z * u + c.z * v + rand(-jitter, jitter),
                },
                size: rand(0.4, 1),
                alpha: rand(0.12, 0.3),
                phase: rand(0, Math.PI * 2),
                tint: i % 7 === 0 ? PRISM_TINT.violet : i % 4 === 0 ? PRISM_TINT.secondary : PRISM_TINT.face,
            });
        }
    }

    return particles;
}

export function createDustParticles(count: number, seed = 7321): DustParticle[] {
    const random = createSeededRandom(seed);
    const rand = (min: number, max: number) => min + (max - min) * random();
    const particles: DustParticle[] = [];
    for (let i = 0; i < count; i++) {
        particles.push({
            x: random(),
            y: random(),
            depth: rand(0.35, 1),
            size: rand(0.35, 1.05),
            alpha: rand(0.16, 0.52),
            phase: rand(0, Math.PI * 2),
            tint: i % 5 === 0 ? PRISM_TINT.core : PRISM_TINT.dust,
        });
    }
    return particles;
}

export type SpectrumParticle = {
    phase: number;
    lateral: number;
    speed: number;
    size: number;
};

export type BeamParticle = {
    phase: number;
    lateral: number;
    speed: number;
    size: number;
    tint: number;
};

/** 每个光谱色一条射线上的循环粒子。 */
export function createSpectrumParticles(countPerRay: number, seed = 9417): SpectrumParticle[][] {
    const random = createSeededRandom(seed);
    const rand = (min: number, max: number) => min + (max - min) * random();
    return Array.from({ length: PRISM_SPECTRUM_COUNT }, () =>
        Array.from({ length: countPerRay }, () => ({
            phase: random(),
            lateral: rand(-1, 1),
            speed: rand(0.16, 0.34),
            size: rand(0.65, 1.35),
        })),
    );
}

/** 斜向射入棱镜的白色/靛蓝粒子流。 */
export function createBeamParticles(count: number, seed = 3187): BeamParticle[] {
    const random = createSeededRandom(seed);
    const rand = (min: number, max: number) => min + (max - min) * random();
    return Array.from({ length: count }, (_, index) => ({
        phase: random(),
        lateral: rand(-1, 1),
        speed: rand(0.22, 0.42),
        size: rand(0.55, 1.25),
        tint: index % 4 === 0 ? PRISM_TINT.core : index % 3 === 0 ? PRISM_TINT.secondary : PRISM_TINT.primary,
    }));
}

export function projectPrismPoint(point: Vec3, yaw: number, pitch: number, view: PrismView): ProjectedPoint {
    const cosYaw = Math.cos(yaw);
    const sinYaw = Math.sin(yaw);
    const cosPitch = Math.cos(pitch);
    const sinPitch = Math.sin(pitch);
    const x1 = point.x * cosYaw + point.z * sinYaw;
    const z1 = -point.x * sinYaw + point.z * cosYaw;
    const y2 = point.y * cosPitch - z1 * sinPitch;
    const z2 = point.y * sinPitch + z1 * cosPitch;
    const perspective = view.focal / Math.max(0.8, view.focal + 1.25 - z2);
    const scale = view.unit * perspective;
    return {
        x: view.cx + x1 * scale,
        y: view.cy - y2 * scale,
        depth: z2,
        scale: perspective,
    };
}
