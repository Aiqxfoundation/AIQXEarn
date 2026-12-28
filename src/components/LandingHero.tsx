import React, { FC, memo, useEffect, useRef, useState } from 'react';
import { useWallet } from '@solana/wallet-adapter-react';
import { useWalletModal } from '@solana/wallet-adapter-react-ui';
import { ArrowRight, ArrowUpRight, Check, Copy } from 'lucide-react';
import {
  AppConfig,
  DEXSCREENER_URL,
  RAYDIUM_SWAP_BUY_URL,
  formatAddress,
  getExplorerUrl,
} from '../lib/solana';
import { PoolMetrics } from '../lib/marketData';

interface LandingHeroProps {
  config: AppConfig;
  poolMetrics?: PoolMetrics;
  stats?: {
    totalRegisteredUsers: number;
    totalAiqxDistributed: number;
    totalSupply?: number;
    network?: string;
  } | null;
  onExploreClick: () => void;
  onDashboardClick: () => void;
  onDexClick?: () => void;
  onDocsClick?: () => void;
  onTokenInfoClick?: () => void;
  onTierClick?: (level: number) => void;
  isActive?: boolean;
}

/* ── 1. Full-Bleed Open Liquid Gold Sand (Zero Circles, Zero Borders, Zero Limits) ── */
const SAND_COLORS = [
  'rgba(218, 142, 24, 0.94)', // 0: rich warm amber
  'rgba(242, 168, 34, 0.98)', // 1: vivid gold
  'rgba(250, 188, 58, 1.0)', // 2: bright signature AIQX gold
  'rgba(255, 226, 138, 1.0)', // 3: luminous champagne core
  'rgba(244, 247, 252, 0.98)', // 4: crisp bright platinum (FOUNDATION)
  'rgba(255, 234, 174, 0.98)', // 5: warm champagne-white (FOUNDATION center)
  'rgba(255, 250, 228, 1.0)', // 6: radiant white-gold glint when moving
  'rgba(248, 186, 68, 0.34)', // 7: open floating ambient gold dust
] as const;

// Precomputed sine lookup table eliminates tens of thousands of Math.sin/cos calls per second
const SIN_LUT_SIZE = 256;
const SIN_LUT_MASK = SIN_LUT_SIZE - 1;
const SIN_LUT_SCALE = SIN_LUT_SIZE / (Math.PI * 2);
const SIN_LUT = new Float32Array(SIN_LUT_SIZE);
for (let i = 0; i < SIN_LUT_SIZE; i++) {
  SIN_LUT[i] = Math.sin((i / SIN_LUT_SIZE) * Math.PI * 2);
}

const AiqxShardsHero: FC<{ isActive: boolean }> = memo(({ isActive }) => {
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const isActiveRef = useRef(isActive);
  const wakeRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    isActiveRef.current = isActive;
    if (isActive) {
      wakeRef.current?.();
    }
  }, [isActive]);

  useEffect(() => {
    const wrap = wrapRef.current;
    const canvas = canvasRef.current;
    if (!wrap || !canvas) return;

    const ctx = canvas.getContext('2d', { alpha: true });
    if (!ctx) return;

    const reduceMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    let width = 0;
    let height = 0;
    let dpr = Math.min(window.devicePixelRatio || 1, 2);
    let count = 0;
    let hasMounted = false;

    // Flat typed arrays for silky zero-GC 60fps updates
    let px = new Float32Array(0);
    let py = new Float32Array(0);
    let hx = new Float32Array(0);
    let hy = new Float32Array(0);
    let vx = new Float32Array(0);
    let vy = new Float32Array(0);
    let sz = new Float32Array(0);
    let springArr = new Float32Array(0);
    let dampArr = new Float32Array(0);
    let delayArr = new Float32Array(0);
    let phaseArr = new Float32Array(0);
    let kindArr = new Uint8Array(0); // 0: AIQX, 1: FOUNDATION/bar, 2: ambient open dust
    let bucketArr = new Uint8Array(0);
    // Zero-GC pre-allocated Int32Array bucket buffers (replaces per-frame JS array push/clear)
    const numBuckets = SAND_COLORS.length;
    let bucketData: Int32Array[] = [];
    const bucketCounts = new Int32Array(numBuckets);

    // Exact rendered bounds of AIQX FOUNDATION wordmark (updated in buildSand)
    const wordBounds = {
      x0: 0,
      y0: 0,
      x1: 0,
      y1: 0,
      cx: 0,
      cy: 0,
    };

    // Smooth draggable group offset so holding & moving glides the whole sand title anywhere
    let groupOffsetX = 0;
    let groupOffsetY = 0;
    let targetOffsetX = 0;
    let targetOffsetY = 0;
    let groupVelX = 0;
    let groupVelY = 0;

    let rafId = 0;
    let rafRunning = false;
    let disposed = false;
    let inView = true;
    let startTime = performance.now();
    let lastBlastAt = -99999;
    let lastRippleAt = -99999;
    let bounceMode: 'none' | 'ripple' | 'whole' = 'none';
    let holdTimer: number | null = null;
    let resizeTimer: number | null = null;

    const pointer = {
      x: -9999,
      y: -9999,
      vx: 0,
      vy: 0,
      lastX: -9999,
      lastY: -9999,
      active: false,
      down: false,
      holdReady: false,
      dragging: false,
      startedOnTitle: false,
      downX: 0,
      downY: 0,
      downTime: 0,
      dragStartOffsetX: 0,
      dragStartOffsetY: 0,
      canceledForScroll: false,
    };

    const clearHoldTimer = () => {
      if (holdTimer !== null) {
        window.clearTimeout(holdTimer);
        holdTimer = null;
      }
    };

    const clampTargetOffset = () => {
      if (width === 0 || height === 0) return;
      const halfW = Math.max(70, (wordBounds.x1 - wordBounds.x0) * 0.5);
      const halfH = Math.max(40, (wordBounds.y1 - wordBounds.y0) * 0.5);
      const minCenterX = Math.min(width * 0.5, Math.max(halfW * 0.65, width * 0.14));
      const maxCenterX = Math.max(width * 0.5, Math.min(width - halfW * 0.65, width * 0.86));
      const minCenterY = Math.min(height * 0.5, Math.max(halfH * 0.72, height * 0.16));
      const maxCenterY = Math.max(height * 0.5, Math.min(height - halfH * 0.68, height * 0.86));

      const nextCX = wordBounds.cx + targetOffsetX;
      const nextCY = wordBounds.cy + targetOffsetY;
      targetOffsetX = Math.max(minCenterX, Math.min(maxCenterX, nextCX)) - wordBounds.cx;
      targetOffsetY = Math.max(minCenterY, Math.min(maxCenterY, nextCY)) - wordBounds.cy;
    };

    const isPointOnTitle = (localX: number, localY: number) => {
      const pad = Math.max(28, width < 640 ? 44 : 36);
      const x0 = wordBounds.x0 + groupOffsetX - pad;
      const x1 = wordBounds.x1 + groupOffsetX + pad;
      const y0 = wordBounds.y0 + groupOffsetY - pad;
      const y1 = wordBounds.y1 + groupOffsetY + pad;
      return localX >= x0 && localX <= x1 && localY >= y0 && localY <= y1;
    };

    const clearResizeTimer = () => {
      if (resizeTimer !== null) {
        window.clearTimeout(resizeTimer);
        resizeTimer = null;
      }
    };

    const shouldRun = () =>
      !disposed && !reduceMotion && isActiveRef.current && inView && !document.hidden;

    const scheduleFrame = () => {
      if (rafRunning || !shouldRun()) return;
      rafRunning = true;
      rafId = window.requestAnimationFrame(render);
    };

    const stopLoop = () => {
      if (rafRunning) {
        window.cancelAnimationFrame(rafId);
        rafRunning = false;
      }
    };

    const buildSand = (animateIntro: boolean) => {
      const rect = wrap.getBoundingClientRect();
      const nextW = Math.max(320, Math.round(rect.width || window.innerWidth));
      const nextH = Math.max(420, Math.round(rect.height || 580));

      // Ignore minor mobile scroll-bar height shifts so sand never resets while scrolling
      if (hasMounted && Math.abs(nextW - width) < 16 && Math.abs(nextH - height) < 40) return;

      width = nextW;
      height = nextH;
      const isDesktop = width >= 1024;
      // Cap DPR on mobile for silky 60fps fill-rate while staying ultra crisp
      dpr = Math.min(window.devicePixelRatio || 1, isDesktop ? 2 : 1.5);

      // Reset drag offset cleanly on genuine viewport resize
      groupOffsetX = 0;
      groupOffsetY = 0;
      targetOffsetX = 0;
      targetOffsetY = 0;
      groupVelX = 0;
      groupVelY = 0;

      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      // Anchor wordmark cleanly inside the open right side on desktop, centered below copy on mobile
      const containerW = Math.min(width, 1280);
      const containerLeft = (width - containerW) * 0.5;
      const anchorX = isDesktop ? containerLeft + containerW * 0.72 : width * 0.5;
      const anchorY = isDesktop ? height * 0.48 : height * 0.76;

      // Responsive wordmark sizing with crisp readability
      const mainSize = Math.round(
        isDesktop ? Math.min(146, containerW * 0.116) : Math.min(96, width * 0.24)
      );
      const subSize = Math.max(13, Math.round(mainSize * 0.215));
      const mainY = anchorY - subSize * 0.95;
      const barY = mainY + mainSize * 0.53;
      const barW = Math.min(mainSize * 2.42, width * 0.72);
      const subY = barY + subSize * 1.48;

      // Scan tightly inside a single tiny offscreen canvas (5–10× less memory & CPU than full viewport)
      const scanX0 = Math.max(0, Math.floor(anchorX - mainSize * 2.2));
      const scanX1 = Math.min(width, Math.ceil(anchorX + mainSize * 2.2));
      const scanY0 = Math.max(0, Math.floor(mainY - mainSize * 0.8));
      const scanY1 = Math.min(height, Math.ceil(subY + subSize * 1.1));
      const scanW = Math.max(1, scanX1 - scanX0);
      const scanH = Math.max(1, scanY1 - scanY0);

      const off = document.createElement('canvas');
      off.width = scanW;
      off.height = scanH;
      const octx = off.getContext('2d', { willReadFrequently: true });
      if (!octx) return;

      // Pass 1: crisp bold AIQX glyph mask
      octx.textAlign = 'center';
      octx.textBaseline = 'middle';
      octx.fillStyle = '#ffffff';
      octx.font = `800 ${mainSize}px "Plus Jakarta Sans", system-ui, -apple-system, sans-serif`;
      octx.fillText('AIQX', anchorX - scanX0, mainY - scanY0);
      const mainData = new Uint8ClampedArray(octx.getImageData(0, 0, scanW, scanH).data);

      // Pass 2: high-clarity FOUNDATION + fine bar mask (reuses the same tiny canvas)
      octx.clearRect(0, 0, scanW, scanH);
      octx.fillStyle = '#ffffff';
      octx.fillRect(
        anchorX - scanX0 - barW * 0.5,
        barY - scanY0,
        barW,
        Math.max(2.0, mainSize * 0.017)
      );

      octx.font = `800 ${subSize}px "Plus Jakarta Sans", system-ui, -apple-system, sans-serif`;
      const letters = 'FOUNDATION'.split('');
      const tracking = subSize * 0.34;
      let totalW = 0;
      const widths = letters.map((ch) => {
        const w = octx.measureText(ch).width;
        totalW += w;
        return w;
      });
      totalW += tracking * (letters.length - 1);
      let cursorX = anchorX - totalW * 0.5;
      octx.textAlign = 'left';
      octx.textBaseline = 'middle';
      for (let i = 0; i < letters.length; i++) {
        octx.fillText(letters[i], cursorX - scanX0, subY - scanY0);
        cursorX += widths[i] + tracking;
      }
      const subData = octx.getImageData(0, 0, scanW, scanH).data;

      const mainX: number[] = [];
      const mainYArr: number[] = [];
      const subX: number[] = [];
      const subYArr: number[] = [];
      let minBX = width;
      let maxBX = 0;
      let minBY = height;
      let maxBY = 0;

      for (let y = 0; y < scanH; y += 2) {
        for (let x = 0; x < scanW; x += 2) {
          const idx = (y * scanW + x) * 4 + 3;
          if (mainData[idx] > 95) {
            const wx = scanX0 + x;
            const wy = scanY0 + y;
            mainX.push(wx);
            mainYArr.push(wy);
            if (wx < minBX) minBX = wx;
            if (wx > maxBX) maxBX = wx;
            if (wy < minBY) minBY = wy;
            if (wy > maxBY) maxBY = wy;
          } else if (subData[idx] > 75) {
            const wx = scanX0 + x;
            const wy = scanY0 + y;
            subX.push(wx);
            subYArr.push(wy);
            if (wx < minBX) minBX = wx;
            if (wx > maxBX) maxBX = wx;
            if (wy < minBY) minBY = wy;
            if (wy > maxBY) maxBY = wy;
          }
        }
      }

      if (maxBX > minBX && maxBY > minBY) {
        wordBounds.x0 = minBX;
        wordBounds.x1 = maxBX;
        wordBounds.y0 = minBY;
        wordBounds.y1 = maxBY;
        wordBounds.cx = (minBX + maxBX) * 0.5;
        wordBounds.cy = (minBY + maxBY) * 0.5;
      } else {
        wordBounds.x0 = anchorX - mainSize * 1.4;
        wordBounds.x1 = anchorX + mainSize * 1.4;
        wordBounds.y0 = mainY - mainSize * 0.5;
        wordBounds.y1 = subY + subSize * 0.6;
        wordBounds.cx = anchorX;
        wordBounds.cy = (wordBounds.y0 + wordBounds.y1) * 0.5;
      }

      // Balanced velvety density optimized for rock-solid 60fps on both mobile and desktop
      const targetMain = isDesktop ? 6400 : 3600;
      const targetSub = isDesktop ? 2500 : 1600;
      const ambientCount = isDesktop ? 420 : 200;

      const pickedMain: number[] = [];
      if (mainX.length > 0) {
        for (let i = 0; i < targetMain; i++) {
          pickedMain.push(Math.floor((i / targetMain) * mainX.length));
        }
      }
      const pickedSub: number[] = [];
      if (subX.length > 0) {
        for (let i = 0; i < targetSub; i++) {
          pickedSub.push(Math.floor((i / targetSub) * subX.length));
        }
      }

      count = pickedMain.length + pickedSub.length + ambientCount;
      px = new Float32Array(count);
      py = new Float32Array(count);
      hx = new Float32Array(count);
      hy = new Float32Array(count);
      vx = new Float32Array(count);
      vy = new Float32Array(count);
      sz = new Float32Array(count);
      springArr = new Float32Array(count);
      dampArr = new Float32Array(count);
      delayArr = new Float32Array(count);
      phaseArr = new Float32Array(count);
      kindArr = new Uint8Array(count);
      bucketArr = new Uint8Array(count);
      bucketData = Array.from({ length: numBuckets }, () => new Int32Array(count));

      const useIntro = animateIntro && !reduceMotion;
      let cursor = 0;

      // Dense luminous AIQX gold sand
      for (let i = 0; i < pickedMain.length; i++) {
        const src = pickedMain[i];
        const tx = mainX[src] + (Math.random() - 0.5) * 0.9;
        const ty = mainYArr[src] + (Math.random() - 0.5) * 0.9;
        hx[cursor] = tx;
        hy[cursor] = ty;

        if (useIntro) {
          px[cursor] = Math.random() * width;
          py[cursor] = Math.random() * height;
        } else {
          px[cursor] = tx;
          py[cursor] = ty;
        }

        const rSz = Math.random();
        sz[cursor] = rSz > 0.92 ? 1.5 : 0.98 + rSz * 0.48;
        const flex = Math.random();
        springArr[cursor] = 0.011 + flex * 0.017;
        dampArr[cursor] = 0.895 + (1 - flex) * 0.04;
        delayArr[cursor] = Math.random() * 0.95;
        phaseArr[cursor] = Math.random() * Math.PI * 2;
        kindArr[cursor] = 0;

        const nx = Math.abs(tx - anchorX) / (mainSize * 1.8);
        const r = Math.random();
        if (r > 0.9) bucketArr[cursor] = 6;
        else if (nx < 0.52 && r > 0.34) bucketArr[cursor] = 3;
        else if (nx > 0.7 && r < 0.5) bucketArr[cursor] = 0;
        else if (r < 0.32) bucketArr[cursor] = 1;
        else bucketArr[cursor] = 2;

        cursor++;
      }

      // Ultra-sharp bright FOUNDATION & bar sand
      for (let i = 0; i < pickedSub.length; i++) {
        const src = pickedSub[i];
        const tx = subX[src] + (Math.random() - 0.5) * 0.4;
        const ty = subYArr[src] + (Math.random() - 0.5) * 0.4;
        hx[cursor] = tx;
        hy[cursor] = ty;

        if (useIntro) {
          px[cursor] = Math.random() * width;
          py[cursor] = Math.random() * height;
        } else {
          px[cursor] = tx;
          py[cursor] = ty;
        }

        sz[cursor] = 0.95 + Math.random() * 0.4;
        const flex = Math.random();
        springArr[cursor] = 0.013 + flex * 0.019;
        dampArr[cursor] = 0.89 + (1 - flex) * 0.04;
        delayArr[cursor] = Math.random() * 0.82;
        phaseArr[cursor] = Math.random() * Math.PI * 2;
        kindArr[cursor] = 1;

        const isBar = ty < barY + 6;
        const nx = Math.abs(tx - anchorX) / (barW * 0.6);
        if (isBar) {
          bucketArr[cursor] = nx < 0.42 ? 3 : 2;
        } else {
          bucketArr[cursor] = nx < 0.45 ? 5 : 4;
        }
        cursor++;
      }

      // Freely distributed ambient sand drifting across the ENTIRE open hero width (no circle/oval halo)
      for (let i = 0; i < ambientCount; i++) {
        const tx = Math.random() * width;
        const ty = Math.random() * height;

        hx[cursor] = tx;
        hy[cursor] = ty;
        px[cursor] = tx;
        py[cursor] = ty;
        sz[cursor] = 0.8 + Math.random() * 0.65;
        springArr[cursor] = 0.002 + Math.random() * 0.004;
        dampArr[cursor] = 0.945 + Math.random() * 0.03;
        delayArr[cursor] = 0.2 + Math.random() * 0.9;
        phaseArr[cursor] = Math.random() * Math.PI * 2;
        kindArr[cursor] = 2;
        bucketArr[cursor] = 7;
        cursor++;
      }

      hasMounted = true;
      startTime = performance.now();
      if (useIntro) {
        lastBlastAt = startTime - 500;
        bounceMode = 'whole';
      }
    };

    const render = (now: number) => {
      rafRunning = false;
      if (disposed) return;

      const t = (now - startTime) * 0.001;
      const sinceBlast = (now - lastBlastAt) * 0.001;
      const sinceRipple = (now - lastRippleAt) * 0.001;
      ctx.clearRect(0, 0, width, height);

      // Smoothly glide the movable sand text offset with soft inertia (super silky left/right!)
      if (!reduceMotion) {
        if (pointer.dragging) {
          const prevOX = groupOffsetX;
          const prevOY = groupOffsetY;
          groupOffsetX += (targetOffsetX - groupOffsetX) * 0.28;
          groupOffsetY += (targetOffsetY - groupOffsetY) * 0.28;
          groupVelX = (groupOffsetX - prevOX) * 0.65;
          groupVelY = (groupOffsetY - prevOY) * 0.65;
        } else if (Math.abs(groupVelX) > 0.02 || Math.abs(groupVelY) > 0.02) {
          targetOffsetX += groupVelX;
          targetOffsetY += groupVelY;
          clampTargetOffset();
          groupOffsetX += (targetOffsetX - groupOffsetX) * 0.22;
          groupOffsetY += (targetOffsetY - groupOffsetY) * 0.22;
          groupVelX *= 0.88;
          groupVelY *= 0.88;
        } else {
          groupOffsetX += (targetOffsetX - groupOffsetX) * 0.18;
          groupOffsetY += (targetOffsetY - groupOffsetY) * 0.18;
        }
      }

      const wholeActive = bounceMode === 'whole' && sinceBlast < 4.4;
      const rippleActive = bounceMode === 'ripple' && sinceRipple < 1.35;
      const edgeBounceActive = bounceMode === 'whole' && sinceBlast < 3.0;

      if (bounceMode === 'whole' && sinceBlast >= 4.4) bounceMode = 'none';
      if (bounceMode === 'ripple' && sinceRipple >= 1.35) bounceMode = 'none';

      const pvx = pointer.vx;
      const pvy = pointer.vy;
      pointer.vx *= 0.8;
      pointer.vy *= 0.8;

      const brushR = Math.max(105, Math.min(200, width * 0.16));
      const brushRSq = brushR * brushR;
      const sweepX = (((t * 0.18) % 2.1) - 0.55) * width;
      const gx = groupOffsetX;
      const gy = groupOffsetY;
      const pActive = pointer.active && !pointer.dragging;
      const pxPos = pointer.x;
      const pyPos = pointer.y;

      bucketCounts.fill(0);

      for (let i = 0; i < count; i++) {
        const kind = kindArr[i];
        let x = px[i];
        let y = py[i];
        const homeX = kind < 2 ? hx[i] + gx : hx[i];
        const homeY = kind < 2 ? hy[i] + gy : hy[i];

        if (!reduceMotion) {
          let ux = vx[i];
          let uy = vy[i];
          const ph = phaseArr[i];

          // Fast lookup-table sine/cosine (zero transcendental trig overhead per frame)
          const amp = kind === 2 ? 22 : kind === 1 ? 0.18 : 0.3;
          const spd = kind === 2 ? 0.32 : 0.85;
          const lutA = ((t * spd + ph) * SIN_LUT_SCALE) | 0;
          const lutB = ((t * (spd * 0.8) + ph * 1.3) * SIN_LUT_SCALE + 64) | 0;
          const tx = homeX + SIN_LUT[lutA & SIN_LUT_MASK] * amp;
          const ty = homeY + SIN_LUT[lutB & SIN_LUT_MASK] * amp;

          // Spring scaling: crisp bounce on tap, dramatic whole-screen bounce & rebuild on title tap, silky lag on hold-drag
          let regroup = 1.0;
          let dm = dampArr[i];

          if (pointer.dragging && kind < 2) {
            regroup = 1.55;
            dm = dm < 0.86 ? dm : 0.86;
          } else if (wholeActive) {
            const localT = sinceBlast - 0.62 - delayArr[i];
            if (localT <= 0) {
              regroup = 0.006;
              dm = 0.985;
            } else if (localT < 2.2) {
              const p = localT / 2.2;
              regroup = 0.015 + p * p * 1.65;
              dm = 0.925;
            } else {
              regroup = 1.25;
              dm = 0.885;
            }
          } else if (rippleActive) {
            const localT = sinceRipple - 0.06;
            if (localT > 0) {
              regroup = 1.45;
              dm = 0.905;
            } else {
              regroup = 0.25;
              dm = 0.96;
            }
          }

          const sp = springArr[i] * regroup;
          ux += (tx - x) * sp;
          uy += (ty - y) * sp;

          // Hover/swipe parting only when not actively dragging the whole wordmark
          if (pActive) {
            const dx = x - pxPos;
            const dy = y - pyPos;
            const dSq = dx * dx + dy * dy;
            if (dSq < brushRSq && dSq > 0.04) {
              const d = Math.sqrt(dSq);
              const f = 1 - d / brushR;
              const fSoft = f * f;
              const invD = 1 / d;
              const nx = dx * invD;
              const ny = dy * invD;

              const repel = fSoft * 2.8;
              const swirl = fSoft * 0.95 * ((i & 1) === 0 ? 1 : -1);
              ux += nx * repel - ny * swirl + pvx * f * 0.56;
              uy += ny * repel + nx * swirl + pvy * f * 0.56;
            }
          }

          ux *= dm;
          uy *= dm;
          x += ux;
          y += uy;

          // Whole-screen elastic bounce off viewport edges when title is tapped
          if (edgeBounceActive) {
            if (x < 2) {
              x = 2;
              ux = Math.abs(ux) * 0.64;
            } else if (x > width - 2) {
              x = width - 2;
              ux = -Math.abs(ux) * 0.64;
            }
            if (y < 2) {
              y = 2;
              uy = Math.abs(uy) * 0.64;
            } else if (y > height - 2) {
              y = height - 2;
              uy = -Math.abs(uy) * 0.64;
            }
          }

          px[i] = x;
          py[i] = y;
          vx[i] = ux;
          vy[i] = uy;
        }

        // Completely open — only skip far off-screen pixels
        if (x < -12 || x > width + 12 || y < -12 || y > height + 12) continue;

        let bIdx = bucketArr[i];
        if (!reduceMotion && kind < 2) {
          const ddx = x - homeX;
          const ddy = y - homeY;
          if (ddx * ddx + ddy * ddy > 34) {
            bIdx = 6;
          } else if (kind === 0 && (i & 3) === 0) {
            const sweepDist = Math.abs(x + (y - height * 0.5) * 0.36 - sweepX);
            if (sweepDist < 42) {
              bIdx = 6;
            }
          }
        }
        const bc = bucketCounts[bIdx];
        bucketData[bIdx][bc] = i;
        bucketCounts[bIdx] = bc + 1;
      }

      // Batched high-speed zero-GC micro-grain draw
      for (let b = 0; b < numBuckets; b++) {
        const len = bucketCounts[b];
        if (len === 0) continue;
        const list = bucketData[b];
        ctx.fillStyle = SAND_COLORS[b];
        for (let j = 0; j < len; j++) {
          const idx = list[j];
          const s = sz[idx];
          ctx.fillRect(px[idx], py[idx], s, s);
        }
      }

      scheduleFrame();
    };

    // Quick tap outside title: crisp elastic spring bounce wave
    const triggerTapBounce = (tx: number, ty: number) => {
      if (reduceMotion) return;
      bounceMode = 'ripple';
      lastRippleAt = performance.now();
      const waveR = Math.max(240, Math.min(460, width * 0.45));
      for (let i = 0; i < count; i++) {
        const dx = px[i] - tx;
        const dy = py[i] - ty;
        const d = Math.hypot(dx, dy) || 1;
        const nx = dx / d;
        const ny = dy / d;
        const falloff = Math.max(0.22, 1 - d / waveR);
        const hop = (10 + Math.random() * 14) * falloff;
        vx[i] += nx * hop + (Math.random() - 0.5) * 2.4;
        vy[i] += ny * hop - 4.5 * falloff + (Math.random() - 0.5) * 2.4;
      }
    };

    // Tapping the AIQX FOUNDATION title: HUGE whole-screen bounce explosion that ricochets off edges & reforms
    const triggerWholeScreenBounce = (tx: number, ty: number) => {
      if (reduceMotion) return;
      bounceMode = 'whole';
      lastBlastAt = performance.now();
      for (let i = 0; i < count; i++) {
        const dx = px[i] - tx;
        const dy = py[i] - ty;
        const d = Math.hypot(dx, dy) || 1;
        const nx = dx / d;
        const ny = dy / d;
        const power = 24 + Math.random() * 34;
        const swirl = (Math.random() - 0.5) * 18;
        const scatterAngle = Math.random() * Math.PI * 2;
        const scatterBoost = Math.random() * 10;
        vx[i] +=
          nx * power -
          ny * swirl +
          Math.cos(scatterAngle) * scatterBoost;
        vy[i] +=
          ny * power +
          nx * swirl +
          Math.sin(scatterAngle) * scatterBoost -
          4;
      }
    };

    const getLocal = (clientX: number, clientY: number) => {
      const rect = canvas.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) return null;
      return {
        x: clientX - rect.left,
        y: clientY - rect.top,
        inside:
          clientX >= rect.left &&
          clientX <= rect.right &&
          clientY >= rect.top &&
          clientY <= rect.bottom,
      };
    };

    const setPoint = (clientX: number, clientY: number) => {
      const loc = getLocal(clientX, clientY);
      if (!loc) return false;
      if (pointer.active && pointer.lastX > -9000) {
        pointer.vx = Math.max(-32, Math.min(32, loc.x - pointer.lastX));
        pointer.vy = Math.max(-32, Math.min(32, loc.y - pointer.lastY));
      }
      pointer.lastX = loc.x;
      pointer.lastY = loc.y;
      pointer.x = loc.x;
      pointer.y = loc.y;
      pointer.active = true;
      return true;
    };

    const isUiControl = (target: EventTarget | null) => {
      if (!(target instanceof Element)) return false;
      return Boolean(target.closest('button, a, input, select, textarea, header, [role="dialog"]'));
    };

    const beginPress = (clientX: number, clientY: number, target: EventTarget | null, isTouch: boolean) => {
      if (isUiControl(target)) return;
      const loc = getLocal(clientX, clientY);
      if (!loc || !loc.inside) return;

      clearHoldTimer();
      pointer.down = true;
      pointer.holdReady = false;
      pointer.dragging = false;
      pointer.canceledForScroll = false;
      pointer.downX = loc.x;
      pointer.downY = loc.y;
      pointer.downTime = performance.now();
      pointer.startedOnTitle = isPointOnTitle(loc.x, loc.y);
      pointer.dragStartOffsetX = targetOffsetX;
      pointer.dragStartOffsetY = targetOffsetY;
      pointer.lastX = loc.x;
      pointer.lastY = loc.y;
      pointer.x = loc.x;
      pointer.y = loc.y;
      pointer.active = true;
      groupVelX = 0;
      groupVelY = 0;

      // Short hold arms free multi-direction dragging without breaking relaxed taps
      holdTimer = window.setTimeout(() => {
        if (pointer.down && !pointer.canceledForScroll) {
          pointer.holdReady = true;
        }
      }, isTouch ? 150 : 110);
    };

    const movePress = (clientX: number, clientY: number, isTouch: boolean) => {
      const loc = getLocal(clientX, clientY);
      if (!loc) return;

      if (pointer.down && !pointer.canceledForScroll) {
        const dx = loc.x - pointer.downX;
        const dy = loc.y - pointer.downY;
        const dist = Math.hypot(dx, dy);

        if (!pointer.dragging && dist > 6) {
          // On touch, allow crisp vertical page scroll unless user held first or moved clearly horizontally / on title
          if (
            isTouch &&
            !pointer.holdReady &&
            !pointer.startedOnTitle &&
            Math.abs(dy) > Math.abs(dx) * 1.25
          ) {
            pointer.canceledForScroll = true;
            clearHoldTimer();
            return;
          }
          clearHoldTimer();
          pointer.dragging = true;
          bounceMode = 'none';
        }

        if (pointer.dragging) {
          targetOffsetX = pointer.dragStartOffsetX + dx;
          targetOffsetY = pointer.dragStartOffsetY + dy;
          clampTargetOffset();
        }
      }

      if (loc.inside || pointer.dragging) {
        setPoint(clientX, clientY);
      } else if (!isTouch) {
        pointer.active = false;
        pointer.lastX = -9999;
        pointer.lastY = -9999;
      }
    };

    const endPress = (isTouch: boolean) => {
      clearHoldTimer();
      const wasDown = pointer.down;
      const wasDragging = pointer.dragging;
      const wasCanceled = pointer.canceledForScroll;
      const elapsed = performance.now() - pointer.downTime;
      const moved = Math.hypot(pointer.x - pointer.downX, pointer.y - pointer.downY);

      if (wasDown && !wasDragging && !wasCanceled && elapsed < 420 && moved < 14) {
        if (pointer.startedOnTitle) {
          triggerWholeScreenBounce(pointer.downX, pointer.downY);
        } else {
          triggerTapBounce(pointer.downX, pointer.downY);
        }
      }

      pointer.down = false;
      pointer.holdReady = false;
      pointer.dragging = false;
      pointer.canceledForScroll = false;

      if (isTouch) {
        pointer.active = false;
        pointer.x = -9999;
        pointer.y = -9999;
        pointer.lastX = -9999;
        pointer.lastY = -9999;
      }
    };

    // Non-touch pointer events (mouse / pen) — immediately skip when hero is hidden/inactive
    const onWinPointerMove = (e: PointerEvent) => {
      if (!isActiveRef.current || !inView || e.pointerType === 'touch') return;
      movePress(e.clientX, e.clientY, false);
    };
    const onWinPointerDown = (e: PointerEvent) => {
      if (!isActiveRef.current || !inView || e.pointerType === 'touch' || e.button !== 0) return;
      beginPress(e.clientX, e.clientY, e.target, false);
    };
    const onWinPointerUp = (e: PointerEvent) => {
      if (e.pointerType === 'touch') return;
      endPress(false);
    };

    // Passive touch events (mobile / tablet): NEVER block clicks, taps, buttons, or scrolling
    const onWinTouchStart = (e: TouchEvent) => {
      if (!isActiveRef.current || !inView) return;
      const t = e.touches[0];
      if (!t) return;
      beginPress(t.clientX, t.clientY, e.target, true);
    };
    const onWinTouchMove = (e: TouchEvent) => {
      if (!isActiveRef.current || !inView) return;
      const t = e.touches[0];
      if (!t) return;
      movePress(t.clientX, t.clientY, true);
    };
    const onWinTouchEnd = () => {
      endPress(true);
    };
    const onWinMouseLeave = () => {
      endPress(true);
    };

    const drawStaticOnce = () => {
      if (disposed || count === 0) return;
      stopLoop();
      render(performance.now());
      stopLoop();
    };

    const init = (intro: boolean) => {
      if (disposed) return;
      buildSand(intro);
      if (reduceMotion) {
        drawStaticOnce();
      } else {
        stopLoop();
        scheduleFrame();
      }
    };

    wakeRef.current = () => {
      if (shouldRun()) scheduleFrame();
    };

    const fontReadyAlready = (() => {
      try {
        return Boolean(document.fonts?.check?.('800 32px "Plus Jakarta Sans"'));
      } catch {
        return false;
      }
    })();

    // Start immediately without blocking on fonts; only re-sample once if font wasn't ready yet
    init(true);
    if (!fontReadyAlready && document.fonts && document.fonts.ready) {
      document.fonts.ready.then(() => {
        if (!disposed) {
          hasMounted = false;
          init(false);
        }
      });
    }

    // Pause simulation completely at 0% CPU when hero scrolls out of view or browser tab hides
    const io = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        inView = Boolean(entry?.isIntersecting);
        if (inView) {
          scheduleFrame();
        } else {
          stopLoop();
        }
      },
      { rootMargin: '80px 0px' }
    );
    io.observe(wrap);

    const onVisibilityChange = () => {
      if (document.hidden) {
        stopLoop();
      } else {
        scheduleFrame();
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);

    // Debounced ResizeObserver prevents layout thrashing during window drags
    const ro = new ResizeObserver(() => {
      if (disposed || !hasMounted || !isActiveRef.current) return;
      clearResizeTimer();
      resizeTimer = window.setTimeout(() => {
        if (!disposed && isActiveRef.current) init(false);
      }, 120);
    });
    ro.observe(wrap);

    window.addEventListener('pointermove', onWinPointerMove, { passive: true });
    window.addEventListener('pointerdown', onWinPointerDown, { passive: true });
    window.addEventListener('pointerup', onWinPointerUp, { passive: true });
    window.addEventListener('pointercancel', onWinPointerUp, { passive: true });
    window.addEventListener('touchstart', onWinTouchStart, { passive: true });
    window.addEventListener('touchmove', onWinTouchMove, { passive: true });
    window.addEventListener('touchend', onWinTouchEnd, { passive: true });
    window.addEventListener('touchcancel', onWinTouchEnd, { passive: true });
    document.addEventListener('mouseleave', onWinMouseLeave, { passive: true });

    return () => {
      disposed = true;
      wakeRef.current = null;
      clearHoldTimer();
      clearResizeTimer();
      stopLoop();
      io.disconnect();
      ro.disconnect();
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('pointermove', onWinPointerMove);
      window.removeEventListener('pointerdown', onWinPointerDown);
      window.removeEventListener('pointerup', onWinPointerUp);
      window.removeEventListener('pointercancel', onWinPointerUp);
      window.removeEventListener('touchstart', onWinTouchStart);
      window.removeEventListener('touchmove', onWinTouchMove);
      window.removeEventListener('touchend', onWinTouchEnd);
      window.removeEventListener('touchcancel', onWinTouchEnd);
      document.removeEventListener('mouseleave', onWinMouseLeave);
    };
  }, []);

  return (
    <div ref={wrapRef} className="absolute inset-0 w-full h-full select-none pointer-events-none">
      <canvas
        ref={canvasRef}
        className="w-full h-full block pointer-events-none select-none"
        role="img"
        aria-label="Interactive AIQX FOUNDATION golden sand field — tap to bounce, hold and drag to move, tap title to bounce across screen"
      />
    </div>
  );
});

/* ── 2. Centralized Bottleneck → Decentralized Mesh Comparison SVG ── */
const DirectRoutingMeshSvg: FC<{ isActive: boolean }> = memo(({ isActive }) => {
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const [inView, setInView] = useState(true);

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const io = new IntersectionObserver(
      (entries) => setInView(Boolean(entries[0]?.isIntersecting)),
      { rootMargin: '120px 0px' }
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);

  return (
  <div ref={wrapRef} className={isActive && inView ? '' : 'aiqx-paused'}>
  <svg
    viewBox="0 0 560 220"
    className="w-full h-auto select-none"
    role="img"
    aria-label="Visual contrast between a single central bottleneck and an open decentralized peer mesh"
  >
    <defs>
      <radialGradient id="meshSideGlow" cx="72%" cy="50%" r="36%">
        <stop offset="0%" stopColor="#F5A623" stopOpacity="0.16" />
        <stop offset="100%" stopColor="#0B0E11" stopOpacity="0" />
      </radialGradient>
    </defs>

    <circle cx="404" cy="110" r="118" fill="url(#meshSideGlow)" />

    {/* Left: Single Central Bottleneck (muted) */}
    <g opacity="0.52">
      {[
        [52, 46],
        [152, 42],
        [168, 174],
        [56, 172],
        [24, 110],
      ].map(([x, y], i) => (
        <g key={`cb-${i}`}>
          <line x1={x} y1={y} x2="104" y2="110" stroke="#334155" strokeWidth="1" strokeDasharray="3 4" />
          <circle cx={x} cy={y} r="4" fill="#0B0E11" stroke="#475569" strokeWidth="1" />
        </g>
      ))}
      <rect x="88" y="94" width="32" height="32" rx="6" fill="#0D1219" stroke="#475569" strokeWidth="1.2" />
      <line x1="98" y1="104" x2="110" y2="116" stroke="#64748B" strokeWidth="1.3" />
      <line x1="110" y1="104" x2="98" y2="116" stroke="#64748B" strokeWidth="1.3" />
      <text
        x="104"
        y="206"
        textAnchor="middle"
        fill="#6E7681"
        fontFamily="'Plus Jakarta Sans', system-ui, sans-serif"
        fontSize="11"
        fontWeight="500"
      >
        Centralized Custody
      </text>
    </g>

    {/* Transition direction arrow */}
    <g opacity="0.65">
      <line x1="204" y1="110" x2="256" y2="110" stroke="#2D3A4F" strokeWidth="1.2" />
      <line x1="204" y1="110" x2="256" y2="110" stroke="#F5A623" strokeWidth="1.5" className="aiqx-flow-line" />
      <polyline points="249,104 257,110 249,116" fill="none" stroke="#F5A623" strokeWidth="1.2" />
    </g>

    {/* Right: Resilient Peer-to-Peer Mesh (gold) */}
    <g>
      {(() => {
        const pts: Array<[number, number, boolean]> = [
          [322, 62, false],
          [404, 34, true],
          [486, 62, false],
          [518, 114, false],
          [476, 168, false],
          [404, 178, true],
          [332, 168, false],
          [292, 114, false],
          [364, 108, true],
          [444, 108, true],
        ];
        const edges: Array<[number, number, boolean]> = [
          [0, 1, false],
          [1, 2, false],
          [2, 3, false],
          [3, 4, false],
          [4, 5, false],
          [5, 6, false],
          [6, 7, false],
          [7, 0, false],
          [0, 8, true],
          [1, 8, true],
          [1, 9, true],
          [2, 9, true],
          [3, 9, false],
          [4, 9, true],
          [5, 9, true],
          [5, 8, true],
          [6, 8, true],
          [7, 8, false],
          [8, 9, true],
        ];

        return (
          <>
            {edges.map(([a, b, lit], i) => (
              <g key={`de-${i}`}>
                <line
                  x1={pts[a][0]}
                  y1={pts[a][1]}
                  x2={pts[b][0]}
                  y2={pts[b][1]}
                  stroke={lit ? '#F5A623' : '#2A3648'}
                  strokeOpacity={lit ? 0.42 : 0.85}
                  strokeWidth={lit ? 1.2 : 1}
                />
                {lit && i % 2 === 0 && (
                  <line
                    x1={pts[a][0]}
                    y1={pts[a][1]}
                    x2={pts[b][0]}
                    y2={pts[b][1]}
                    stroke="#FAD272"
                    strokeWidth="1.4"
                    strokeLinecap="round"
                    className={i % 4 === 0 ? 'aiqx-flow-line' : 'aiqx-flow-line-slow'}
                  />
                )}
              </g>
            ))}
            {pts.map(([x, y, hi], i) => (
              <g key={`dn-${i}`}>
                {hi ? (
                  <>
                    <circle cx={x} cy={y} r="7" fill="#0B0E11" stroke="#F5A623" strokeOpacity="0.8" strokeWidth="1.2" />
                    <circle cx={x} cy={y} r="2.4" fill="#FDE6A4" className="aiqx-signal-pulse" />
                  </>
                ) : (
                  <>
                    <circle cx={x} cy={y} r="4.5" fill="#0B0E11" stroke="#475569" strokeWidth="1" />
                    <circle cx={x} cy={y} r="1.6" fill="#CBD5E1" />
                  </>
                )}
              </g>
            ))}
          </>
        );
      })()}
      <text
        x="404"
        y="206"
        textAnchor="middle"
        fill="#F5A623"
        fontFamily="'Plus Jakarta Sans', system-ui, sans-serif"
        fontSize="11"
        fontWeight="500"
      >
        Decentralized Ownership
      </text>
    </g>
  </svg>
  </div>
  );
});

/* ── 3. Dawn Horizon Decentralized Mesh SVG (Lightweight, Interactive, Seamless) ── */
interface DawnVertex {
  x: number;
  y: number;
  row: number;
  col: number;
  normX: number; // -1 (left) to +1 (right)
  depth: number; // 0 (horizon) to 1 (foreground)
  energy: number; // 0..1 proximity to golden dawn spine
  hub: boolean;
}

const DAWN_W = 1200;
const DAWN_H = 420;
const DAWN_CX = DAWN_W / 2;
const HORIZON_CROWN_Y = 247;
const HORIZON_PATH = 'M -80 318 Q 600 176 1280 318';

function horizonYAt(x: number): number {
  const u = (x - DAWN_CX) / 680;
  return HORIZON_CROWN_Y + 71 * u * u;
}

const DAWN_ROWS = 9;
const DAWN_COLS = 18;

const DAWN_GRID: DawnVertex[][] = (() => {
  const rows: DawnVertex[][] = [];
  for (let r = 0; r < DAWN_ROWS; r++) {
    const t = r / (DAWN_ROWS - 1);
    const depth = Math.pow(t, 1.52);
    const spreadX = 460 + depth * 460;
    const rowPts: DawnVertex[] = [];

    for (let c = 0; c < DAWN_COLS; c++) {
      const u = c / (DAWN_COLS - 1);
      const normX = u * 2 - 1;
      const x = DAWN_CX + normX * spreadX;
      const limbY = horizonYAt(x);
      // Gentle living topographic wave relief, clamped flush at the horizon row (r === 0)
      const reliefAmp = depth * 11.5;
      const relief =
        Math.sin(normX * Math.PI * 2.4 + r * 0.55) * reliefAmp * (1 - Math.abs(normX) * 0.3) +
        Math.cos(normX * Math.PI * 1.15 - r * 0.4) * (depth * 4.5);

      const y = limbY + depth * (168 - (limbY - HORIZON_CROWN_Y) * 0.22) - relief;
      const energy = Math.max(
        0,
        1 - Math.sqrt(normX * normX * 1.15 + Math.pow(depth - 0.12, 2) * 1.35)
      );
      const hub =
        (r === 0 && (c === 5 || c === 8 || c === 9 || c === 12)) ||
        (r === 2 && (c === 3 || c === 7 || c === 10 || c === 14)) ||
        (r === 4 && (c === 5 || c === 9 || c === 12)) ||
        (r === 6 && (c === 4 || c === 8 || c === 13));

      rowPts.push({ x, y, row: r, col: c, normX, depth, energy, hub });
    }
    rows.push(rowPts);
  }
  return rows;
})();

const DAWN_EDGES: Array<{ a: DawnVertex; b: DawnVertex; energy: number; flow: number }> = (() => {
  const out: Array<{ a: DawnVertex; b: DawnVertex; energy: number; flow: number }> = [];
  for (let r = 0; r < DAWN_ROWS; r++) {
    for (let c = 0; c < DAWN_COLS; c++) {
      const a = DAWN_GRID[r][c];
      if (c + 1 < DAWN_COLS) {
        const b = DAWN_GRID[r][c + 1];
        const energy = (a.energy + b.energy) * 0.5;
        const flow = r === 0 && c >= 4 && c <= 12 ? 1 : r === 2 && c >= 5 && c <= 11 ? 2 : 0;
        out.push({ a, b, energy, flow });
      }
      if (r + 1 < DAWN_ROWS) {
        const b = DAWN_GRID[r + 1][c];
        const energy = (a.energy + b.energy) * 0.5;
        const isSpine = c === 8 || c === 9 || c === 6 || c === 11;
        const flow = isSpine && r < 5 ? (c === 8 || c === 9 ? 1 : 2) : 0;
        out.push({ a, b, energy, flow });
        // Triangulated diagonal for crisp faceted mesh geometry
        if ((r + c) % 2 === 0 && c + 1 < DAWN_COLS) {
          const d = DAWN_GRID[r + 1][c + 1];
          out.push({ a, b: d, energy: (a.energy + d.energy) * 0.5, flow: 0 });
        } else if ((r + c) % 2 === 1 && c - 1 >= 0) {
          const d = DAWN_GRID[r + 1][c - 1];
          out.push({ a, b: d, energy: (a.energy + d.energy) * 0.5, flow: 0 });
        }
      }
    }
  }
  return out;
})();

const DAWN_NODES: DawnVertex[] = DAWN_GRID.flat();

// Upper sky constellation nodes arching above the dawn horizon
const SKY_NODES = [
  { x: 168, y: 158, r: 1.8, gold: false },
  { x: 256, y: 118, r: 2.2, gold: false },
  { x: 344, y: 146, r: 2.6, gold: true },
  { x: 422, y: 92, r: 2.0, gold: false },
  { x: 492, y: 128, r: 2.8, gold: true },
  { x: 562, y: 74, r: 2.2, gold: false },
  { x: 600, y: 102, r: 3.2, gold: true },
  { x: 668, y: 66, r: 2.0, gold: false },
  { x: 726, y: 126, r: 2.8, gold: true },
  { x: 794, y: 88, r: 2.1, gold: false },
  { x: 868, y: 148, r: 2.6, gold: true },
  { x: 954, y: 116, r: 2.1, gold: false },
  { x: 1034, y: 162, r: 1.7, gold: false },
] as const;

const SKY_LINKS: Array<[number, number, boolean]> = [
  [0, 1, false],
  [1, 2, false],
  [2, 3, false],
  [2, 4, true],
  [3, 5, false],
  [4, 6, true],
  [5, 6, false],
  [6, 7, false],
  [6, 8, true],
  [7, 9, false],
  [8, 9, false],
  [8, 10, true],
  [9, 11, false],
  [10, 11, false],
  [11, 12, false],
];

// Graceful signal arcs launching flush from exact horizon limb points
const DAWN_ARCS = [
  { d: `M 332 ${horizonYAt(332).toFixed(1)} Q 470 84 600 102`, dur: 'primary' as const, opacity: 0.44 },
  { d: `M 868 ${horizonYAt(868).toFixed(1)} Q 730 84 600 102`, dur: 'primary' as const, opacity: 0.44 },
  { d: `M 476 ${horizonYAt(476).toFixed(1)} Q 600 108 724 ${horizonYAt(724).toFixed(1)}`, dur: 'primary' as const, opacity: 0.58 },
  { d: `M 252 ${horizonYAt(252).toFixed(1)} Q 486 92 726 126`, dur: 'slow' as const, opacity: 0.28 },
  { d: `M 948 ${horizonYAt(948).toFixed(1)} Q 714 92 492 128`, dur: 'slow' as const, opacity: 0.28 },
  { d: `M 402 ${horizonYAt(402).toFixed(1)} Q 448 164 492 128`, dur: 'slow' as const, opacity: 0.34 },
  { d: `M 798 ${horizonYAt(798).toFixed(1)} Q 752 164 726 126`, dur: 'slow' as const, opacity: 0.34 },
];

const DawnHorizonMeshSvg: FC<{ isActive: boolean }> = memo(({ isActive }) => {
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const coronaRef = useRef<SVGGElement | null>(null);
  const skyLayerRef = useRef<SVGGElement | null>(null);
  const targetRef = useRef({ x: 0, y: 0 });
  const currentRef = useRef({ x: 0, y: 0 });
  const rafIdRef = useRef(0);
  const rafRunningRef = useRef(false);
  const [inView, setInView] = useState(true);
  const [ripple, setRipple] = useState<{ id: number; x: number; y: number } | null>(null);

  const reduceMotion =
    typeof window !== 'undefined' &&
    window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

  const stopParallax = () => {
    if (rafRunningRef.current) {
      window.cancelAnimationFrame(rafIdRef.current);
      rafRunningRef.current = false;
    }
  };

  // Demand-driven parallax loop: runs ONLY while pointer parallax is easing, 0% CPU when idle
  const startParallax = () => {
    if (reduceMotion || rafRunningRef.current) return;
    const step = () => {
      const cur = currentRef.current;
      const tgt = targetRef.current;
      const dx = tgt.x - cur.x;
      const dy = tgt.y - cur.y;

      if (Math.abs(dx) < 0.002 && Math.abs(dy) < 0.002) {
        cur.x = tgt.x;
        cur.y = tgt.y;
        if (coronaRef.current) {
          coronaRef.current.setAttribute(
            'transform',
            `translate(${(cur.x * 46).toFixed(2)} ${(cur.y * 12).toFixed(2)})`
          );
        }
        if (skyLayerRef.current) {
          skyLayerRef.current.setAttribute(
            'transform',
            `translate(${(cur.x * -10).toFixed(2)} ${(cur.y * -5).toFixed(2)})`
          );
        }
        rafRunningRef.current = false;
        return;
      }

      cur.x += dx * 0.085;
      cur.y += dy * 0.085;
      if (coronaRef.current) {
        coronaRef.current.setAttribute(
          'transform',
          `translate(${(cur.x * 46).toFixed(2)} ${(cur.y * 12).toFixed(2)})`
        );
      }
      if (skyLayerRef.current) {
        skyLayerRef.current.setAttribute(
          'transform',
          `translate(${(cur.x * -10).toFixed(2)} ${(cur.y * -5).toFixed(2)})`
        );
      }
      rafIdRef.current = window.requestAnimationFrame(step);
    };
    rafRunningRef.current = true;
    rafIdRef.current = window.requestAnimationFrame(step);
  };

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const io = new IntersectionObserver(
      (entries) => {
        const visible = Boolean(entries[0]?.isIntersecting);
        setInView(visible);
        if (!visible) stopParallax();
      },
      { rootMargin: '120px 0px' }
    );
    io.observe(el);
    return () => {
      stopParallax();
      io.disconnect();
    };
  }, []);

  useEffect(() => {
    if (!isActive) stopParallax();
  }, [isActive]);

  const updateTarget = (clientX: number, clientY: number) => {
    const el = svgRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const nx = ((clientX - rect.left) / rect.width) * 2 - 1;
    const ny = ((clientY - rect.top) / rect.height) * 2 - 1;
    targetRef.current = {
      x: Math.max(-1, Math.min(1, nx)),
      y: Math.max(-1, Math.min(1, ny)),
    };
    startParallax();
  };

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    updateTarget(e.clientX, e.clientY);
  };

  const handlePointerLeave = () => {
    targetRef.current = { x: 0, y: 0 };
    startParallax();
  };

  const handlePointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    const el = svgRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const x = ((e.clientX - rect.left) / rect.width) * DAWN_W;
    const y = ((e.clientY - rect.top) / rect.height) * DAWN_H;
    updateTarget(e.clientX, e.clientY);
    setRipple({ id: Date.now(), x, y });
  };

  return (
    <div
      ref={wrapRef}
      className={`relative w-full overflow-hidden select-none aiqx-dawn-mask ${
        isActive && inView ? '' : 'aiqx-paused'
      }`}
    >
      <svg
        ref={svgRef}
        viewBox={`0 0 ${DAWN_W} ${DAWN_H}`}
        onPointerMove={handlePointerMove}
        onPointerLeave={handlePointerLeave}
        onPointerDown={handlePointerDown}
        className="w-full h-auto block touch-pan-y cursor-crosshair select-none"
        role="img"
        aria-label="Luminous AIQX dawn horizon decentralized mesh network"
      >
        <defs>
          {/* Radiant golden dawn core above the horizon */}
          <radialGradient id="dawnCorona" cx="50%" cy="62%" r="46%" fx="50%" fy="64%">
            <stop offset="0%" stopColor="#FFF0C4" stopOpacity="0.46" />
            <stop offset="16%" stopColor="#F5A623" stopOpacity="0.28" />
            <stop offset="44%" stopColor="#C97C10" stopOpacity="0.09" />
            <stop offset="100%" stopColor="#0B0E11" stopOpacity="0" />
          </radialGradient>

          {/* Wide soft horizontal twilight spread */}
          <radialGradient id="dawnSpread" cx="50%" cy="58%" r="60%">
            <stop offset="0%" stopColor="#F5A623" stopOpacity="0.14" />
            <stop offset="52%" stopColor="#1E2B3E" stopOpacity="0.12" />
            <stop offset="100%" stopColor="#0B0E11" stopOpacity="0" />
          </radialGradient>

          {/* Specular razor-thin horizon limb stroke */}
          <linearGradient id="horizonRim" x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="#0B0E11" stopOpacity="0" />
            <stop offset="18%" stopColor="#3B4B63" stopOpacity="0.4" />
            <stop offset="38%" stopColor="#F5A623" stopOpacity="0.62" />
            <stop offset="50%" stopColor="#FFF3CE" stopOpacity="0.96" />
            <stop offset="62%" stopColor="#F5A623" stopOpacity="0.62" />
            <stop offset="82%" stopColor="#3B4B63" stopOpacity="0.4" />
            <stop offset="100%" stopColor="#0B0E11" stopOpacity="0" />
          </linearGradient>

          {/* Soft glow behind the horizon limb */}
          <linearGradient id="horizonGlow" x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="#F5A623" stopOpacity="0" />
            <stop offset="28%" stopColor="#F5A623" stopOpacity="0.18" />
            <stop offset="50%" stopColor="#FDE6A4" stopOpacity="0.48" />
            <stop offset="72%" stopColor="#F5A623" stopOpacity="0.18" />
            <stop offset="100%" stopColor="#F5A623" stopOpacity="0" />
          </linearGradient>

          {/* Lightweight gradient overlay replaces expensive nested SVG alpha masks */}
          <linearGradient id="meshBottomOverlay" x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stopColor="#0B0E11" stopOpacity="0" />
            <stop offset="100%" stopColor="#0B0E11" stopOpacity="1" />
          </linearGradient>
          <linearGradient id="spireBeam" x1="0%" y1="100%" x2="0%" y2="0%">
            <stop offset="0%" stopColor="#FDE6A4" stopOpacity="0.56" />
            <stop offset="100%" stopColor="#F5A623" stopOpacity="0" />
          </linearGradient>
          <linearGradient id="obsidianMaskFill" x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stopColor="#0F141C" />
            <stop offset="35%" stopColor="#0B0E11" />
            <stop offset="100%" stopColor="#0B0E11" />
          </linearGradient>
        </defs>

        <g>
          {/* Ambient twilight atmosphere */}
          <ellipse cx={DAWN_CX} cy={HORIZON_CROWN_Y + 2} rx="580" ry="200" fill="url(#dawnSpread)" />

          {/* Interactive breathing golden dawn corona */}
          <g ref={coronaRef}>
            <g className="aiqx-dawn-breathe">
              <ellipse cx={DAWN_CX} cy={HORIZON_CROWN_Y - 2} rx="390" ry="158" fill="url(#dawnCorona)" />
            </g>
            {/* Delicate rising atmospheric wave rings */}
            <path
              d="M 190 272 Q 600 108 1010 272"
              fill="none"
              stroke="#F5A623"
              strokeOpacity="0.09"
              strokeWidth="1"
            />
            <path
              d="M 290 258 Q 600 144 910 258"
              fill="none"
              stroke="#F5A623"
              strokeOpacity="0.14"
              strokeWidth="1"
              strokeDasharray="2 10"
            />
          </g>

          {/* Upper sky constellation & soaring geodesic routes (parallax layer) */}
          <g ref={skyLayerRef}>
            {SKY_LINKS.map(([ai, bi, lit], idx) => {
              const a = SKY_NODES[ai];
              const b = SKY_NODES[bi];
              return (
                <line
                  key={`sl-${idx}`}
                  x1={a.x}
                  y1={a.y}
                  x2={b.x}
                  y2={b.y}
                  stroke={lit ? '#F5A623' : '#2C3A4E'}
                  strokeOpacity={lit ? 0.24 : 0.36}
                  strokeWidth={lit ? 1 : 0.75}
                />
              );
            })}

            {DAWN_ARCS.map((arc, idx) => (
              <g key={`da-${idx}`}>
                <path
                  d={arc.d}
                  fill="none"
                  stroke="#F5A623"
                  strokeOpacity={arc.opacity * 0.42}
                  strokeWidth="0.95"
                />
                <path
                  d={arc.d}
                  fill="none"
                  stroke="#FFE6A3"
                  strokeWidth="1.35"
                  strokeLinecap="round"
                  className={arc.dur === 'primary' ? 'aiqx-flow-line' : 'aiqx-flow-line-slow'}
                />
              </g>
            ))}

            {/* Subtle upward light beams anchored flush to the horizon limb */}
            {[
              { x: 492, topY: 128, center: false },
              { x: 600, topY: 102, center: true },
              { x: 726, topY: 126, center: false },
            ].map((b, i) => (
              <line
                key={`beam-${i}`}
                x1={b.x}
                y1={horizonYAt(b.x).toFixed(1)}
                x2={b.x}
                y2={b.topY}
                stroke="url(#spireBeam)"
                strokeWidth={b.center ? 1.1 : 0.75}
                strokeDasharray={b.center ? undefined : '2 6'}
              />
            ))}

            {SKY_NODES.map((n, idx) => (
              <g key={`sn-${idx}`}>
                {n.gold ? (
                  <>
                    <circle
                      cx={n.x}
                      cy={n.y}
                      r={n.r + 3.6}
                      fill="#0B0E11"
                      fillOpacity="0.65"
                      stroke="#F5A623"
                      strokeOpacity="0.58"
                      strokeWidth="0.95"
                    />
                    <circle
                      cx={n.x}
                      cy={n.y}
                      r={n.r * 0.78}
                      fill="#FFF0C4"
                      className={idx === 6 ? 'aiqx-signal-pulse' : undefined}
                    />
                  </>
                ) : (
                  <circle cx={n.x} cy={n.y} r={n.r} fill="#7B8DA6" fillOpacity="0.62" />
                )}
              </g>
            ))}
          </g>

          {/* Curved planetary obsidian silhouette creating crisp Dawn horizon cut */}
          <path d={`${HORIZON_PATH} L 1280 430 L -80 430 Z`} fill="url(#obsidianMaskFill)" />

          {/* Luminous Horizon Rim Light */}
          <path d={HORIZON_PATH} fill="none" stroke="url(#horizonGlow)" strokeWidth="7" />
          <path d={HORIZON_PATH} fill="none" stroke="url(#horizonRim)" strokeWidth="1.45" />

          {/* Cascading Perspective Triangulated Mesh Plane (flush-locked to horizon) */}
          <g>
            {DAWN_EDGES.map((edge, idx) => {
              const lit = edge.energy > 0.36;
              const stroke = lit ? '#F5A623' : '#2A3648';
              const strokeOpacity = lit
                ? Math.min(0.62, 0.14 + edge.energy * 0.56)
                : Math.min(0.55, 0.18 + edge.a.depth * 0.28);
              const strokeWidth = lit ? 0.95 : 0.7;

              return (
                <g key={`de-${idx}`}>
                  <line
                    x1={edge.a.x.toFixed(1)}
                    y1={edge.a.y.toFixed(1)}
                    x2={edge.b.x.toFixed(1)}
                    y2={edge.b.y.toFixed(1)}
                    stroke={stroke}
                    strokeOpacity={strokeOpacity}
                    strokeWidth={strokeWidth}
                  />
                  {edge.flow > 0 && (
                    <line
                      x1={edge.a.x.toFixed(1)}
                      y1={edge.a.y.toFixed(1)}
                      x2={edge.b.x.toFixed(1)}
                      y2={edge.b.y.toFixed(1)}
                      stroke="#FFE6A3"
                      strokeWidth="1.3"
                      strokeLinecap="round"
                      className={edge.flow === 1 ? 'aiqx-flow-line' : 'aiqx-flow-line-slow'}
                    />
                  )}
                </g>
              );
            })}

            {DAWN_NODES.map((n, idx) => {
              if (n.hub) {
                return (
                  <g key={`dn-${idx}`}>
                    <circle
                      cx={n.x.toFixed(1)}
                      cy={n.y.toFixed(1)}
                      r={3.8 + n.depth * 2.2}
                      fill="#0B0E11"
                      stroke="#F5A623"
                      strokeOpacity={0.48 + n.energy * 0.45}
                      strokeWidth="1"
                    />
                    <circle
                      cx={n.x.toFixed(1)}
                      cy={n.y.toFixed(1)}
                      r={1.3 + n.depth * 0.8}
                      fill="#FFF0C4"
                    />
                  </g>
                );
              }
              return (
                <circle
                  key={`dn-${idx}`}
                  cx={n.x.toFixed(1)}
                  cy={n.y.toFixed(1)}
                  r={1.1 + n.depth * 0.9}
                  fill={n.energy > 0.42 ? '#F5A623' : '#586A85'}
                  fillOpacity={Math.min(0.88, 0.24 + n.energy * 0.56 + n.depth * 0.16)}
                />
              );
            })}
          </g>

          {/* Soft bottom gradient fade directly over mesh edges (fast GPU rect instead of SVG mask) */}
          <rect
            x="0"
            y="328"
            width={DAWN_W}
            height={DAWN_H - 328}
            fill="url(#meshBottomOverlay)"
            className="pointer-events-none"
          />

          {/* Subtle tap/click ripple pulse */}
          {ripple && (
            <g key={ripple.id} className="pointer-events-none">
              <circle
                cx={ripple.x}
                cy={ripple.y}
                r="76"
                fill="none"
                stroke="#F5A623"
                strokeWidth="1.15"
                className="aiqx-mesh-ripple"
              />
              <circle
                cx={ripple.x}
                cy={ripple.y}
                r="42"
                fill="none"
                stroke="#FFF0C4"
                strokeWidth="0.85"
                className="aiqx-mesh-ripple"
              />
            </g>
          )}
        </g>
      </svg>
    </div>
  );
});

/* ── 4. Feather-light 28x28 Wireframe Network Glyphs ── */
const PillarGlyph: FC<{ kind: 'direct' | 'identity' | 'open' | 'future' }> = memo(({ kind }) => {
  if (kind === 'direct') {
    return (
      <svg viewBox="0 0 32 32" className="w-7 h-7" aria-hidden="true">
        <circle cx="8" cy="16" r="3.5" fill="none" stroke="#8B949E" strokeWidth="1.4" />
        <circle cx="24" cy="16" r="3.5" fill="none" stroke="#F5A623" strokeWidth="1.4" />
        <line x1="11.5" y1="16" x2="20.5" y2="16" stroke="#F5A623" strokeWidth="1.4" />
        <polyline points="17,12.5 20.5,16 17,19.5" fill="none" stroke="#F5A623" strokeWidth="1.3" />
      </svg>
    );
  }
  if (kind === 'identity') {
    return (
      <svg viewBox="0 0 32 32" className="w-7 h-7" aria-hidden="true">
        <polygon points="16,4 27,10.5 27,21.5 16,28 5,21.5 5,10.5" fill="none" stroke="#334155" strokeWidth="1.4" />
        <polygon points="16,10 22,16 16,22 10,16" fill="none" stroke="#F5A623" strokeWidth="1.4" />
        <circle cx="16" cy="16" r="1.8" fill="#F5A623" />
      </svg>
    );
  }
  if (kind === 'open') {
    return (
      <svg viewBox="0 0 32 32" className="w-7 h-7" aria-hidden="true">
        <circle cx="16" cy="16" r="11" fill="none" stroke="#334155" strokeWidth="1.4" strokeDasharray="3 3" />
        <circle cx="16" cy="5" r="2.2" fill="#F5A623" />
        <circle cx="26" cy="21" r="2.2" fill="#8B949E" />
        <circle cx="6" cy="21" r="2.2" fill="#8B949E" />
        <path d="M 16 7.5 L 24 19.5 L 8 19.5 Z" fill="none" stroke="#F5A623" strokeOpacity="0.6" strokeWidth="1.2" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 32 32" className="w-7 h-7" aria-hidden="true">
      <line x1="6" y1="24" x2="16" y2="8" stroke="#334155" strokeWidth="1.3" />
      <line x1="16" y1="8" x2="26" y2="24" stroke="#334155" strokeWidth="1.3" />
      <line x1="6" y1="24" x2="26" y2="24" stroke="#F5A623" strokeOpacity="0.45" strokeWidth="1.2" />
      <circle cx="16" cy="8" r="2.6" fill="#F5A623" />
      <circle cx="6" cy="24" r="2.4" fill="#0B0E11" stroke="#8B949E" strokeWidth="1.3" />
      <circle cx="26" cy="24" r="2.4" fill="#0B0E11" stroke="#8B949E" strokeWidth="1.3" />
      <circle cx="16" cy="19" r="2" fill="#FDE6A4" />
    </svg>
  );
});

export const LandingHero: FC<LandingHeroProps> = memo(({
  config,
  onExploreClick,
  onDashboardClick,
  isActive = true,
}) => {
  const { connected } = useWallet();
  const { setVisible } = useWalletModal();
  const [copiedMint, setCopiedMint] = useState(false);

  const handleCopyMint = async () => {
    try {
      await navigator.clipboard.writeText(config.tokenMint);
      setCopiedMint(true);
      window.setTimeout(() => setCopiedMint(false), 1800);
    } catch {
      // Ignore clipboard permission errors silently
    }
  };

  return (
    <div className="w-full bg-[#0B0E11] pb-12">
      {/* Band 1: Full-Bleed Open Hero with Unrestricted Sand Stage */}
      <section className="relative w-full min-h-[600px] lg:min-h-[640px] flex items-start lg:items-center overflow-x-clip">
        {/* Full-screen interactive open sand canvas behind hero layout */}
        <AiqxShardsHero isActive={isActive} />

        {/* Aligned open editorial headline layer (pointer-events-none so dragging works everywhere) */}
        <div className="relative z-10 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 pt-10 pb-[280px] sm:pb-[320px] lg:py-20 pointer-events-none">
          <div className="max-w-xl space-y-8">
            <div className="space-y-5">
              <h1 className="text-[clamp(2.5rem,4.7vw,4.25rem)] font-bold tracking-[-0.04em] leading-[1.06] text-white [text-wrap:balance]">
                Decentralized Network.
                <br />
                <span className="bg-gradient-to-r from-[#F5A623] via-[#FDE6A4] to-[#E59917] bg-clip-text text-transparent tracking-[-0.03em]">
                  Build. Grow. Earn.
                </span>
              </h1>

              <p className="text-[15px] sm:text-base text-[#8B949E] leading-[1.72] max-w-[46ch]">
                AIQX is a decentralized networking platform built for direct participation. Retain
                full ownership of your network, expand transparently, and receive instant
                peer-to-peer rewards.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-6 pt-1 pointer-events-auto">
              {connected ? (
                <button
                  type="button"
                  onClick={onDashboardClick}
                  className="h-11 px-6 rounded-lg bg-[#F5A623] hover:bg-[#e59917] text-[#0B0E11] text-sm font-bold inline-flex items-center gap-2 transition-colors duration-150 cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F5A623]/60"
                >
                  <span>Launch Dashboard</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setVisible(true)}
                  className="h-11 px-6 rounded-lg bg-[#F5A623] hover:bg-[#e59917] text-[#0B0E11] text-sm font-bold inline-flex items-center gap-2 transition-colors duration-150 cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F5A623]/60"
                >
                  <span>Connect Wallet</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              )}

              <button
                type="button"
                onClick={onExploreClick}
                className="text-sm font-medium text-[#C9D1D9] hover:text-white inline-flex items-center gap-1.5 transition-colors duration-150 cursor-pointer whitespace-nowrap shrink-0"
              >
                <span>Explore Network</span>
                <ArrowUpRight className="w-4 h-4 text-[#8B949E]" />
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* Open Borderless Content Flow (Zero Grids, Zero Boxes, Zero Divider Lines) */}
      <div className="space-y-24 sm:space-y-32 pt-10 sm:pt-16">
        {/* Band 2: Foundation Goal & Visual Shift From Custody to Mesh */}
        <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-center">
          <div className="lg:col-span-5 space-y-4">
            <p className="text-xs font-medium text-[#7D8590]">Network Architecture</p>
            <h2 className="text-2xl sm:text-3xl font-bold tracking-tight leading-[1.18] text-white [text-wrap:balance]">
              Designed without central custody.
            </h2>
            <p className="text-[15px] text-[#8B949E] leading-[1.72] max-w-[42ch]">
              Conventional platforms concentrate funds, records, and permissions behind private
              operators. AIQX replaces central intermediaries with direct peer-to-peer coordination
              settled transparently on-chain.
            </p>
          </div>

          <div className="lg:col-span-7">
            <DirectRoutingMeshSvg isActive={isActive} />
          </div>
        </section>

        {/* Band 3: Full-Width Dawn Horizon Decentralized Mesh */}
        <section className="max-w-[1440px] mx-auto w-full" aria-label="AIQX Dawn Horizon Mesh">
          <DawnHorizonMeshSvg isActive={isActive} />
        </section>

        {/* Band 4: Open Foundation Pillars (Zero Boxes, Zero Grids, Zero Borders) */}
        <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 aiqx-cv-band">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-x-16 gap-y-14">
            {[
              {
                kind: 'identity' as const,
                title: 'Self-Custodial Control',
                text: 'Your wallet retains complete custody of assets, network position, and rewards at all times, with zero funds held in pooled or intermediary accounts.',
              },
              {
                kind: 'direct' as const,
                title: 'Instant On-Chain Settlement',
                text: 'Distributions execute wallet-to-wallet through direct on-chain transactions, eliminating manual approvals, custodial queues, and payout delays.',
              },
              {
                kind: 'open' as const,
                title: 'Transparent Verification',
                text: 'All network placements, tiers, and transaction histories remain publicly auditable on-chain, governed by consistent protocol rules without gatekeepers.',
              },
              {
                kind: 'future' as const,
                title: 'Sustainable Standards',
                text: 'AIQX Foundation stewards open infrastructure and technical standards built for long-term reliability across a global decentralized community.',
              },
            ].map((item) => (
              <div key={item.title} className="space-y-4">
                <PillarGlyph kind={item.kind} />
                <div className="space-y-2">
                  <h3 className="text-xl font-semibold tracking-tight text-white">
                    {item.title}
                  </h3>
                  <p className="text-[15px] text-[#8B949E] leading-[1.72] max-w-[44ch]">
                    {item.text}
                  </p>
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* Band 5: Minimal Verification Strip (Zero Box, Zero Lines) */}
        <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-6 aiqx-cv-band">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 text-xs">
            <div className="flex items-center gap-3 min-w-0">
              <span className="text-[#7D8590] shrink-0">Official Contract</span>
              <span className="font-mono text-[#E6EDF3] truncate">
                <span className="hidden sm:inline">{config.tokenMint}</span>
                <span className="sm:hidden">{formatAddress(config.tokenMint, 6)}</span>
              </span>
              <button
                type="button"
                onClick={handleCopyMint}
                aria-label="Copy contract address"
                className="text-[#7D8590] hover:text-[#F5A623] transition-colors cursor-pointer shrink-0"
              >
                {copiedMint ? (
                  <Check className="w-3.5 h-3.5 text-emerald-400" />
                ) : (
                  <Copy className="w-3.5 h-3.5" />
                )}
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-6 text-[#8B949E] shrink-0">
              <a
                href={RAYDIUM_SWAP_BUY_URL}
                target="_blank"
                rel="noreferrer"
                className="hover:text-white transition-colors whitespace-nowrap"
              >
                Raydium
              </a>
              <a
                href={DEXSCREENER_URL}
                target="_blank"
                rel="noreferrer"
                className="hover:text-white transition-colors whitespace-nowrap"
              >
                DexScreener
              </a>
              <a
                href={getExplorerUrl(config.tokenMint, 'address', config.network)}
                target="_blank"
                rel="noreferrer"
                className="hover:text-white transition-colors whitespace-nowrap"
              >
                Explorer
              </a>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
});
