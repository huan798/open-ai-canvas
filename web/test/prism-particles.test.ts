import { describe, expect, test } from "bun:test";

import {
    PRISM_EDGES,
    PRISM_FACES,
    PRISM_QUALITY,
    PRISM_SPECTRUM_COUNT,
    PRISM_TINT_COUNT,
    PRISM_VERTICES,
    createBeamParticles,
    createDustParticles,
    createPrismParticles,
    createSpectrumParticles,
    prismQualityForWidth,
    prismTints,
    projectPrismPoint,
    resolvePrismPalette,
    spectrumColors,
    type PrismView,
} from "@/lib/prism-particles";

const view: PrismView = { width: 1440, height: 900, cx: 1000, cy: 400, unit: 220, focal: 3.6 };

describe("prism 粒子几何", () => {
    test("三棱锥结构固定为 4 顶点 / 6 条棱 / 4 个面", () => {
        expect(PRISM_VERTICES).toHaveLength(4);
        expect(PRISM_EDGES).toHaveLength(6);
        expect(PRISM_FACES).toHaveLength(4);
        for (const [a, b] of PRISM_EDGES) {
            expect(a).toBeGreaterThanOrEqual(0);
            expect(a).toBeLessThan(4);
            expect(b).toBeGreaterThanOrEqual(0);
            expect(b).toBeLessThan(4);
        }
        for (const face of PRISM_FACES) {
            expect(new Set(face).size).toBe(3);
        }
    });

    test("粒子数量和采样范围符合层级预算", () => {
        for (const quality of Object.values(PRISM_QUALITY)) {
            const particles = createPrismParticles(quality, 123);
            expect(particles).toHaveLength(4 * quality.vertex + 6 * quality.edge + 4 * quality.face);
            for (const particle of particles) {
                expect(Number.isFinite(particle.pos.x)).toBe(true);
                expect(Number.isFinite(particle.pos.y)).toBe(true);
                expect(Number.isFinite(particle.pos.z)).toBe(true);
                expect(Math.abs(particle.pos.x)).toBeLessThan(1.25);
                expect(particle.pos.y).toBeLessThan(1.55);
                expect(particle.pos.y).toBeGreaterThan(-1.0);
                expect(Math.abs(particle.pos.z)).toBeLessThan(1.35);
                expect(particle.tint).toBeGreaterThanOrEqual(0);
                expect(particle.tint).toBeLessThan(PRISM_TINT_COUNT);
            }
        }
    });

    test("相同 seed 生成结果确定，不同 seed 不同", () => {
        expect(createPrismParticles(PRISM_QUALITY.narrow, 77)).toEqual(createPrismParticles(PRISM_QUALITY.narrow, 77));
        expect(createPrismParticles(PRISM_QUALITY.narrow, 77)).not.toEqual(createPrismParticles(PRISM_QUALITY.narrow, 78));
        expect(createDustParticles(10, 3)).toEqual(createDustParticles(10, 3));
        expect(createSpectrumParticles(4, 9)).toEqual(createSpectrumParticles(4, 9));
        expect(createBeamParticles(6, 5)).toEqual(createBeamParticles(6, 5));
    });

    test("微尘坐标归一化，光谱/光束粒子数量正确", () => {
        const dust = createDustParticles(24);
        expect(dust).toHaveLength(24);
        for (const particle of dust) {
            expect(particle.x).toBeGreaterThanOrEqual(0);
            expect(particle.x).toBeLessThanOrEqual(1);
            expect(particle.y).toBeGreaterThanOrEqual(0);
            expect(particle.y).toBeLessThanOrEqual(1);
        }
        const spectrum = createSpectrumParticles(5);
        expect(spectrum).toHaveLength(PRISM_SPECTRUM_COUNT);
        expect(spectrum.every((ray) => ray.length === 5)).toBe(true);
        expect(createBeamParticles(12)).toHaveLength(12);
    });

    test("按宽度选择桌面/中等/窄屏预算", () => {
        expect(prismQualityForWidth(1600)).toBe(PRISM_QUALITY.wide);
        expect(prismQualityForWidth(1024)).toBe(PRISM_QUALITY.medium);
        expect(prismQualityForWidth(480)).toBe(PRISM_QUALITY.narrow);
    });

    test("透视投影把原点映射到中心，旋转后仍保持有限值", () => {
        const origin = projectPrismPoint({ x: 0, y: 0, z: 0 }, 0, 0, view);
        expect(origin.x).toBeCloseTo(view.cx);
        expect(origin.y).toBeCloseTo(view.cy);
        const up = projectPrismPoint({ x: 0, y: 1, z: 0 }, 0, 0, view);
        expect(up.y).toBeLessThan(view.cy);
        const rotated = projectPrismPoint(PRISM_VERTICES[0], 0.8, -0.4, view);
        expect(Number.isFinite(rotated.x)).toBe(true);
        expect(Number.isFinite(rotated.y)).toBe(true);
        expect(rotated.scale).toBeGreaterThan(0);
        expect(rotated.depth).toBeGreaterThan(-2);
        expect(rotated.depth).toBeLessThan(2);
    });
});

describe("prism 调色板", () => {
    test("读取 CSS 变量并在缺省时回退", () => {
        const cssValues: Record<string, string> = {
            "--prism-indigo": "#5c66e8",
            "--prism-indigo-bright": "#9aa6ff",
            "--prism-indigo-ink": "#4b57d6",
            "--prism-indigo-fill": "#6b78fa",
            "--prism-violet": "#b8a4ff",
            "--prism-text-strong": "#f0f3ff",
        };
        const dark = resolvePrismPalette(true, (name) => cssValues[name] ?? "");
        expect(dark.dark).toBe(true);
        expect(dark.primary).toEqual({ r: 154, g: 166, b: 255 });
        expect(dark.core).toEqual({ r: 240, g: 243, b: 255 });
        expect(dark.spectrum).toHaveLength(PRISM_SPECTRUM_COUNT);
        expect(prismTints(dark)).toHaveLength(PRISM_TINT_COUNT);

        const light = resolvePrismPalette(false, () => "");
        expect(light.dark).toBe(false);
        expect(light.primary).toEqual({ r: 92, g: 102, b: 232 });
        expect(light.spectrum).toHaveLength(PRISM_SPECTRUM_COUNT);
        const spectrumKeys = new Set(light.spectrum.map((color) => `${color.r},${color.g},${color.b}`));
        expect(spectrumKeys.size).toBe(PRISM_SPECTRUM_COUNT);
    });

    test("浅色光谱比深色光谱更沉，不改变色相顺序", () => {
        const dark = spectrumColors(true);
        const light = spectrumColors(false);
        expect(dark).toHaveLength(PRISM_SPECTRUM_COUNT);
        for (let index = 0; index < dark.length; index++) {
            expect(light[index].r).toBeLessThanOrEqual(dark[index].r);
            expect(light[index].g).toBeLessThanOrEqual(dark[index].g);
            expect(light[index].b).toBeLessThanOrEqual(dark[index].b);
        }
    });
});
