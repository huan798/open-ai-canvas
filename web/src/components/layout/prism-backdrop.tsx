import { useEffect, useRef } from "react";

import {
    PRISM_EXIT_VERTEX,
    PRISM_SPECTRUM_COUNT,
    PRISM_TINT,
    PRISM_VERTICES,
    clamp,
    createBeamParticles,
    createDustParticles,
    createPrismParticles,
    createSpectrumParticles,
    mixRgb,
    prismQualityForWidth,
    prismTints,
    projectPrismPoint,
    resolvePrismPalette,
    rgbCss,
    type BeamParticle,
    type DustParticle,
    type PrismPalette,
    type PrismParticle,
    type PrismQuality,
    type PrismView,
    type RGB,
    type SpectrumParticle,
} from "@/lib/prism-particles";

const SPRITE_SIZE = 32;

type TrailParticle = {
    x: number;
    y: number;
    vx: number;
    vy: number;
    life: number;
    maxLife: number;
    size: number;
    tint: number;
};

function createGlowSprite(color: RGB, whiteMix = 0.45): HTMLCanvasElement {
    const canvas = document.createElement("canvas");
    canvas.width = SPRITE_SIZE;
    canvas.height = SPRITE_SIZE;
    const ctx = canvas.getContext("2d");
    if (!ctx) return canvas;
    const center = SPRITE_SIZE / 2;
    const gradient = ctx.createRadialGradient(center, center, 0, center, center, center);
    gradient.addColorStop(0, rgbCss(mixRgb(color, { r: 255, g: 255, b: 255 }, whiteMix), 1));
    gradient.addColorStop(0.22, rgbCss(color, 0.95));
    gradient.addColorStop(0.55, rgbCss(color, 0.34));
    gradient.addColorStop(1, rgbCss(color, 0));
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, SPRITE_SIZE, SPRITE_SIZE);
    return canvas;
}

/**
 * 幕棱镜粒子背景：由粒子拼成的立体三棱锥 + 七色折射粒子流 + 鼠标跟随。
 * 约束（改之前先读）：
 *  - 固定定位、aria-hidden、pointer-events:none、z-index:0；工作区外壳在 z-index:1 之上。
 *  - 结构不使用实线 stroke：4 个顶点粒子团、6 条粒子棱、4 个粒子面、背景微尘、入射粒子束、7 色折射粒子流。
 *  - 鼠标移动驱动 3D 偏转、粒子磁吸、指针拖尾，并改变折射扇面方向；触摸设备不影响页面滚动。
 *  - prefers-reduced-motion: reduce 只画完整静态帧，不启动 rAF；document.hidden 时暂停；DPR 上限 1.25（粒子层按 0.9 降采样）。
 *  - 空闲约 30fps、鼠标交互时 60fps，避免持续满帧刷新整页毛玻璃层。
 *  - 只在非画布编辑器的用户工作区挂载；画布编辑器（/canvas/:id）不挂，避免与节点毛玻璃叠加掉帧。
 *  - 颜色读皮肤 CSS 变量，切浅/深主题时刷新色板与预渲染粒子贴图，不重建实例。
 */
export function PrismBackdrop({ enabled = true }: { enabled?: boolean }) {
    const ref = useRef<HTMLCanvasElement | null>(null);

    useEffect(() => {
        const canvas = ref.current;
        if (!canvas || !enabled) return;
        const ctx = canvas.getContext("2d");
        if (!ctx) return;

        const reduce = window.matchMedia("(prefers-reduced-motion: reduce)");
        let width = 0;
        let height = 0;
        let view: PrismView = { width: 1440, height: 900, cx: 1036, cy: 378, unit: 225, focal: 3.6 };
        let quality: PrismQuality = prismQualityForWidth(window.innerWidth);
        let faceParticles: PrismParticle[] = [];
        let edgeParticles: PrismParticle[] = [];
        let vertexParticles: PrismParticle[] = [];
        let dustParticles: DustParticle[] = [];
        let spectrumParticles: SpectrumParticle[][] = [];
        let beamParticles: BeamParticle[] = [];
        let palette: PrismPalette = readPalette();
        let sprites: HTMLCanvasElement[] = [];

        let yaw = -0.42;
        let pitch = 0.2;
        let timeSec = 0;
        let lastFrame = 0;
        let lastPaint = 0;
        let pointerActiveUntil = 0;
        let raf = 0;
        let running = !document.hidden;
        let disposed = false;

        const pointer = {
            seen: false,
            x: 0.5,
            y: 0.5,
            tx: 0.5,
            ty: 0.5,
            sx: 0,
            sy: 0,
            txRaw: 0,
            tyRaw: 0,
            lastX: 0,
            lastY: 0,
        };
        const trail: TrailParticle[] = [];

        function readPalette(): PrismPalette {
            const style = getComputedStyle(document.documentElement);
            const dark = document.documentElement.classList.contains("dark");
            return resolvePrismPalette(dark, (name) => style.getPropertyValue(name));
        }

        function rebuildSprites() {
            const tints = prismTints(palette);
            sprites = Array.from({ length: Math.max(tints.length, PRISM_TINT.spectrumStart + PRISM_SPECTRUM_COUNT) }, (_, index) => createGlowSprite(tints[index] ?? palette.primary));
        }

        function applyQuality(next: PrismQuality) {
            if (next === quality && vertexParticles.length > 0) return;
            quality = next;
            const all = createPrismParticles(quality);
            faceParticles = all.filter((particle) => particle.kind === "face");
            edgeParticles = all.filter((particle) => particle.kind === "edge");
            vertexParticles = all.filter((particle) => particle.kind === "vertex");
            dustParticles = createDustParticles(quality.dust);
            spectrumParticles = createSpectrumParticles(quality.spectrum);
            beamParticles = createBeamParticles(quality.beam);
        }

        function layout() {
            if (disposed) return;
            width = canvas!.clientWidth || window.innerWidth;
            height = canvas!.clientHeight || window.innerHeight;
            // 柔光粒子对 Retina 精度不敏感：上限 1.25 并按 0.9 降采样，模糊由粒子和毛玻璃吸收。
            const dpr = Math.min(window.devicePixelRatio || 1, 1.25) * 0.9;
            canvas!.width = Math.max(1, Math.round(width * dpr));
            canvas!.height = Math.max(1, Math.round(height * dpr));
            ctx!.setTransform(dpr, 0, 0, dpr, 0, 0);

            const narrow = width < 768;
            const medium = width < 1280;
            const unit = Math.min(width, height) * (narrow ? 0.18 : medium ? 0.21 : 0.235);
            view = {
                width,
                height,
                cx: width * (narrow ? 0.79 : medium ? 0.73 : 0.7),
                cy: height * (narrow ? 0.34 : 0.42),
                unit,
                focal: 3.6,
            };
            if (!pointer.seen) {
                pointer.sx = pointer.txRaw = width / 2;
                pointer.sy = pointer.tyRaw = height / 2;
            }
            applyQuality(prismQualityForWidth(width));
        }

        function drawSprite(sprite: HTMLCanvasElement | undefined, x: number, y: number, size: number, alpha: number) {
            if (!sprite || alpha <= 0.003 || size <= 0.2) return;
            ctx!.globalAlpha = clamp(alpha, 0, 1);
            ctx!.drawImage(sprite, x - size / 2, y - size / 2, size, size);
        }

        function pointerField(x: number, y: number, radius: number, strength: number, phase: number, time: number): [number, number] {
            if (!pointer.seen || radius <= 0) return [x, y];
            const dx = pointer.sx - x;
            const dy = pointer.sy - y;
            const distSq = dx * dx + dy * dy;
            if (distSq < 0.01 || distSq > radius * radius) return [x, y];
            const dist = Math.sqrt(distSq);
            const falloff = 1 - dist / radius;
            const pull = falloff * falloff * 18 * strength;
            const swirl = Math.sin(time * 2.2 + phase) * falloff * 7 * strength;
            return [x + (dx / dist) * pull - (dy / dist) * swirl, y + (dy / dist) * pull + (dx / dist) * swirl];
        }

        function drawDust(time: number, viewNow: PrismView, radius: number) {
            for (const dust of dustParticles) {
                let x = dust.x * width + (pointer.x - 0.5) * dust.depth * 18 + Math.sin(time * 0.12 + dust.phase) * 9;
                let y = dust.y * height + (pointer.y - 0.5) * dust.depth * 12 + Math.cos(time * 0.1 + dust.phase) * 7;
                [x, y] = pointerField(x, y, radius * 0.85, dust.depth * 0.55, dust.phase, time);
                const twinkle = 0.65 + 0.35 * Math.sin(time * 1.25 + dust.phase * 1.7);
                const size = dust.size * Math.max(2.4, viewNow.unit * 0.024) * (0.7 + dust.depth * 0.5);
                drawSprite(sprites[dust.tint], x, y, size, dust.alpha * twinkle);
            }
        }

        function drawFaceParticles(time: number, viewNow: PrismView, radius: number) {
            for (const particle of faceParticles) {
                const projected = projectPrismPoint(particle.pos, yaw, pitch, viewNow);
                const depth = clamp(0.8 + projected.depth * 0.1, 0.58, 1.12);
                let x = projected.x;
                let y = projected.y;
                [x, y] = pointerField(x, y, radius, 0.34, particle.phase, time);
                const twinkle = 0.68 + 0.32 * Math.sin(time * 1.35 + particle.phase);
                const size = particle.size * viewNow.unit * 0.048 * depth;
                drawSprite(sprites[particle.tint], x, y, size, particle.alpha * twinkle * (palette.dark ? 1.7 : 1.6));
            }
        }

        function drawEdgeParticles(time: number, viewNow: PrismView, radius: number) {
            for (const particle of edgeParticles) {
                const projected = projectPrismPoint(particle.pos, yaw, pitch, viewNow);
                const depth = clamp(0.78 + projected.depth * 0.12, 0.55, 1.15);
                let x = projected.x;
                let y = projected.y;
                [x, y] = pointerField(x, y, radius, 0.52, particle.phase, time);
                const twinkle = 0.74 + 0.26 * Math.sin(time * 1.8 + particle.phase);
                const size = particle.size * viewNow.unit * 0.058 * depth;
                drawSprite(sprites[particle.tint], x, y, size, particle.alpha * twinkle * (palette.dark ? 1 : 1.3));
            }
        }

        function drawVertices(time: number, viewNow: PrismView, radius: number) {
            const projectedVertices = PRISM_VERTICES.map((vertex) => projectPrismPoint(vertex, yaw, pitch, viewNow));
            for (let index = 0; index < projectedVertices.length; index++) {
                const pv = projectedVertices[index];
                const pulse = 0.86 + 0.14 * Math.sin(time * 1.55 + index * 1.4);
                const depth = clamp(0.8 + pv.depth * 0.12, 0.62, 1.15);
                drawSprite(sprites[PRISM_TINT.primary], pv.x, pv.y, viewNow.unit * 0.46 * pulse * depth, palette.dark ? 0.13 : 0.1);
                drawSprite(sprites[PRISM_TINT.core], pv.x, pv.y, viewNow.unit * 0.105 * pulse * depth, palette.dark ? 0.46 : 0.36);
            }
            for (const particle of vertexParticles) {
                const projected = projectPrismPoint(particle.pos, yaw, pitch, viewNow);
                const depth = clamp(0.82 + projected.depth * 0.12, 0.62, 1.16);
                let x = projected.x;
                let y = projected.y;
                [x, y] = pointerField(x, y, radius, 0.62, particle.phase, time);
                const twinkle = 0.74 + 0.26 * Math.sin(time * 1.9 + particle.phase);
                const size = particle.size * viewNow.unit * 0.062 * depth;
                drawSprite(sprites[particle.tint], x, y, size, particle.alpha * twinkle * (palette.dark ? 1 : 1.12));
            }
            return projectedVertices;
        }

        function drawBeam(time: number, viewNow: PrismView, projectedVertices: ReturnType<typeof projectPrismPoint>[]) {
            const apex = projectedVertices[0];
            const left = projectedVertices[1];
            const targetX = apex.x * 0.55 + left.x * 0.45;
            const targetY = apex.y * 0.55 + left.y * 0.45;
            const pointerDriftX = pointer.seen ? (pointer.x - 0.5) * viewNow.unit * 0.35 : 0;
            const pointerDriftY = pointer.seen ? (pointer.y - 0.5) * viewNow.unit * 0.25 : 0;
            const startX = viewNow.cx - viewNow.unit * 1.68 + pointerDriftX;
            const startY = viewNow.cy - viewNow.unit * 1.5 + pointerDriftY;
            const dx = targetX - startX;
            const dy = targetY - startY;
            const length = Math.hypot(dx, dy) || 1;
            const dirX = dx / length;
            const dirY = dy / length;
            const perpX = -dirY;
            const perpY = dirX;
            for (const particle of beamParticles) {
                const t = (particle.phase + time * particle.speed) % 1;
                const spread = 3 + t * 10;
                const lateral = particle.lateral * spread + Math.sin(time * 1.8 + particle.phase * 15) * 1.6;
                const x = startX + dx * t + perpX * lateral;
                const y = startY + dy * t + perpY * lateral;
                const fade = Math.pow(Math.sin(Math.PI * t), 0.72);
                const size = particle.size * viewNow.unit * 0.04 * (0.8 + t * 0.35);
                drawSprite(sprites[particle.tint], x, y, size, fade * (palette.dark ? 0.72 : 0.52));
            }
        }

        function drawSpectrum(time: number, viewNow: PrismView, projectedVertices: ReturnType<typeof projectPrismPoint>[]) {
            const exit = projectedVertices[PRISM_EXIT_VERTEX];
            const pointerAngle = pointer.seen ? (pointer.y - 0.5) * 0.4 + (pointer.x - 0.5) * 0.18 : 0;
            const baseAngle = 0.38 + pointerAngle;
            drawSprite(sprites[PRISM_TINT.secondary], exit.x, exit.y, viewNow.unit * 0.7, palette.dark ? 0.34 : 0.22);
            drawSprite(sprites[PRISM_TINT.core], exit.x, exit.y, viewNow.unit * 0.22, palette.dark ? 0.5 : 0.32);
            for (let ray = 0; ray < PRISM_SPECTRUM_COUNT; ray++) {
                const angle = baseAngle + (ray - (PRISM_SPECTRUM_COUNT - 1) / 2) * 0.115;
                const dirX = Math.cos(angle);
                const dirY = Math.sin(angle);
                const perpX = -dirY;
                const perpY = dirX;
                const rayLength = viewNow.unit * (0.7 + ray * 0.03);
                const tint = PRISM_TINT.spectrumStart + ray;
                const particles = spectrumParticles[ray] ?? [];
                for (const particle of particles) {
                    const t = (particle.phase + time * particle.speed) % 1;
                    const distance = t * rayLength;
                    const spread = 2 + t * (8 + ray * 0.7);
                    const turbulence = Math.sin(time * 2.4 + particle.phase * 19 + ray) * (1.4 + t * 3);
                    const lateral = particle.lateral * spread + turbulence;
                    const x = exit.x + dirX * distance + perpX * lateral;
                    const y = exit.y + dirY * distance + perpY * lateral;
                    const fadeIn = Math.min(1, t / 0.12);
                    const fadeOut = Math.pow(1 - t, 0.72);
                    const alpha = (fadeIn * fadeOut * 1.12 + 0.05) * (palette.dark ? 1 : 1.05);
                    const size = particle.size * viewNow.unit * 0.058 * (0.75 + t * 0.45);
                    drawSprite(sprites[tint], x, y, size, alpha);
                }
            }
        }

        function drawTrail() {
            for (const particle of trail) {
                const ratio = clamp(particle.life / particle.maxLife, 0, 1);
                drawSprite(sprites[particle.tint], particle.x, particle.y, particle.size * (0.4 + ratio * 0.6), ratio * 0.86);
            }
        }

        function draw(time: number) {
            if (!width || !height) return;
            ctx!.clearRect(0, 0, width, height);
            ctx!.save();
            ctx!.globalCompositeOperation = palette.dark ? "lighter" : "source-over";

            const pointerOffsetX = pointer.seen ? (pointer.x - 0.5) * 20 : 0;
            const pointerOffsetY = pointer.seen ? (pointer.y - 0.5) * 14 : 0;
            const viewNow: PrismView = { ...view, cx: view.cx + pointerOffsetX, cy: view.cy + pointerOffsetY };
            const magnetRadius = width < 768 ? 110 : 168;

            drawDust(time, viewNow, magnetRadius);
            drawFaceParticles(time, viewNow, magnetRadius);
            const projectedVertices = PRISM_VERTICES.map((vertex) => projectPrismPoint(vertex, yaw, pitch, viewNow));
            drawBeam(time, viewNow, projectedVertices);
            drawEdgeParticles(time, viewNow, magnetRadius);
            drawVertices(time, viewNow, magnetRadius);
            drawSpectrum(time, viewNow, projectedVertices);
            drawTrail();
            ctx!.restore();
            ctx!.globalAlpha = 1;
        }

        const damp = (dt: number, rate: number) => 1 - Math.exp(-dt * rate);

        function step(now: number) {
            const dt = clamp((now - lastFrame) / 1000, 0.001, 0.05);
            lastFrame = now;
            timeSec += dt;

            if (pointer.seen) {
                const ease = damp(dt, 7);
                pointer.x += (pointer.tx - pointer.x) * ease;
                pointer.y += (pointer.ty - pointer.y) * ease;
                pointer.sx += (pointer.txRaw - pointer.sx) * ease;
                pointer.sy += (pointer.tyRaw - pointer.sy) * ease;
            }
            const baseYaw = -0.42 + Math.sin(timeSec * 0.17) * 0.15;
            const basePitch = 0.2 + Math.sin(timeSec * 0.11) * 0.06;
            const targetYaw = baseYaw + (pointer.seen ? (pointer.x - 0.5) * 1.15 : 0);
            const targetPitch = basePitch + (pointer.seen ? (pointer.y - 0.5) * 0.65 : 0);
            const rotateEase = damp(dt, 4.5);
            yaw += (targetYaw - yaw) * rotateEase;
            pitch += (targetPitch - pitch) * rotateEase;

            for (let index = trail.length - 1; index >= 0; index--) {
                const particle = trail[index];
                particle.life -= dt;
                if (particle.life <= 0) {
                    trail[index] = trail[trail.length - 1];
                    trail.pop();
                    continue;
                }
                particle.x += particle.vx * dt;
                particle.y += particle.vy * dt;
                const drag = Math.exp(-dt * 2.4);
                particle.vx *= drag;
                particle.vy *= drag;
            }
        }

        function frame(now: number) {
            if (!running || reduce.matches || disposed) return;
            // 空闲时约 30fps 降低玻璃层的合成压力，鼠标移动时提升到 60fps 保证跟随手感。
            const minInterval = now < pointerActiveUntil ? 14 : 31;
            if (lastPaint && now - lastPaint < minInterval) {
                raf = requestAnimationFrame(frame);
                return;
            }
            lastPaint = now;
            step(now);
            draw(timeSec);
            raf = requestAnimationFrame(frame);
        }

        function start() {
            cancelAnimationFrame(raf);
            raf = 0;
            if (!running || disposed) return;
            if (reduce.matches) {
                draw(0);
                return;
            }
            lastFrame = performance.now();
            lastPaint = 0;
            raf = requestAnimationFrame(frame);
        }

        function emitTrail(event: PointerEvent) {
            if (pointer.seen) {
                const dx = event.clientX - pointer.lastX;
                const dy = event.clientY - pointer.lastY;
                const dist = Math.hypot(dx, dy);
                if (dist > 2.5) {
                    const count = Math.min(2, Math.max(1, Math.floor(dist / 16)));
                    const dirX = dx / dist;
                    const dirY = dy / dist;
                    const speed = Math.min(118, 30 + dist * 2.2);
                    for (let i = 0; i < count; i++) {
                        if (trail.length >= 64) trail.shift();
                        const roll = Math.random();
                        const maxLife = 0.72 + Math.random() * 0.48;
                        trail.push({
                            x: event.clientX - dirX * (i * 5) + (Math.random() - 0.5) * 4,
                            y: event.clientY - dirY * (i * 5) + (Math.random() - 0.5) * 4,
                            vx: dirX * speed * (0.22 + Math.random() * 0.18) + (Math.random() - 0.5) * 22,
                            vy: dirY * speed * (0.22 + Math.random() * 0.18) + (Math.random() - 0.5) * 22,
                            life: maxLife,
                            maxLife,
                            size: 8 + Math.random() * 10,
                            tint: roll < 0.2 ? PRISM_TINT.core : roll < 0.62 ? PRISM_TINT.primary : PRISM_TINT.secondary,
                        });
                    }
                    pointer.lastX = event.clientX;
                    pointer.lastY = event.clientY;
                }
            }
        }

        function onPointerMove(event: PointerEvent) {
            if (event.pointerType === "touch" || reduce.matches) return;
            pointerActiveUntil = performance.now() + 1800;
            const x = event.clientX;
            const y = event.clientY;
            pointer.tx = clamp(x / Math.max(1, width), 0, 1);
            pointer.ty = clamp(y / Math.max(1, height), 0, 1);
            pointer.txRaw = x;
            pointer.tyRaw = y;
            if (!pointer.seen) {
                pointer.seen = true;
                pointer.x = pointer.tx;
                pointer.y = pointer.ty;
                pointer.sx = x;
                pointer.sy = y;
                pointer.lastX = x;
                pointer.lastY = y;
                return;
            }
            emitTrail(event);
        }

        function onResize() {
            if (disposed) return;
            layout();
            if (!running || reduce.matches) draw(reduce.matches ? 0 : timeSec);
        }

        function onVisibility() {
            running = !document.hidden;
            if (running) start();
            else {
                cancelAnimationFrame(raf);
                raf = 0;
            }
        }

        function onReduceChange() {
            if (reduce.matches) {
                cancelAnimationFrame(raf);
                raf = 0;
                pointer.seen = false;
                yaw = -0.42;
                pitch = 0.2;
                trail.length = 0;
                draw(0);
            } else {
                start();
            }
        }

        function onThemeMutation() {
            const next = readPalette();
            const currentTints = prismTints(palette);
            const nextTints = prismTints(next);
            const unchanged =
                palette.dark === next.dark &&
                currentTints.length === nextTints.length &&
                currentTints.every((color, index) => {
                    const other = nextTints[index];
                    return color.r === other.r && color.g === other.g && color.b === other.b;
                });
            if (unchanged) return;
            palette = next;
            rebuildSprites();
            if (!running || reduce.matches) draw(reduce.matches ? 0 : timeSec);
        }

        rebuildSprites();
        layout();
        draw(0);

        const themeObserver = new MutationObserver(onThemeMutation);
        themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ["class", "data-skin"] });

        let resizeObserver: ResizeObserver | null = null;
        let resizeTimer = 0;
        const scheduleResize = () => {
            window.clearTimeout(resizeTimer);
            resizeTimer = window.setTimeout(onResize, 80);
        };
        if (typeof ResizeObserver !== "undefined") {
            resizeObserver = new ResizeObserver(scheduleResize);
            resizeObserver.observe(canvas);
        }
        window.addEventListener("resize", scheduleResize);
        window.addEventListener("pointermove", onPointerMove, { passive: true });
        document.addEventListener("visibilitychange", onVisibility);
        reduce.addEventListener("change", onReduceChange);

        start();

        return () => {
            disposed = true;
            running = false;
            cancelAnimationFrame(raf);
            window.clearTimeout(resizeTimer);
            resizeObserver?.disconnect();
            themeObserver.disconnect();
            window.removeEventListener("resize", scheduleResize);
            window.removeEventListener("pointermove", onPointerMove);
            document.removeEventListener("visibilitychange", onVisibility);
            reduce.removeEventListener("change", onReduceChange);
        };
    }, [enabled]);

    if (!enabled) return null;
    return <canvas ref={ref} aria-hidden data-prism-backdrop className="pointer-events-none fixed inset-0 z-0 h-full w-full" />;
}
