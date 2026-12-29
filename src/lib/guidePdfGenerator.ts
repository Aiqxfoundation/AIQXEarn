import { jsPDF } from 'jspdf';
import { GROWTH_TIERS } from './tiers';
import { OFFICIAL_AIQX_MINT, VERIFIED_POOL_ADDRESS } from './marketData';

// Brand Palette — Refined Swiss Obsidian & Gold
const C = {
  bg: [11, 14, 17] as const,          // #0B0E11
  panel: [17, 22, 30] as const,       // #11161E
  panelSoft: [22, 29, 39] as const,   // #161D27
  panelAlt: [14, 18, 25] as const,    // #0E1219
  border: [32, 41, 56] as const,      // #202938
  borderSoft: [46, 57, 76] as const,  // #2E394C
  gold: [245, 166, 35] as const,      // #F5A623
  goldSoft: [232, 187, 108] as const, // #E8BB6C
  goldDim: [98, 74, 30] as const,     // #624A1E
  goldBg: [27, 22, 14] as const,      // #1B160E
  emerald: [16, 185, 129] as const,   // #10B981
  emeraldDim: [24, 72, 58] as const,
  emeraldBg: [14, 28, 24] as const,
  blue: [96, 165, 250] as const,      // #60A5FA
  slateBar: [78, 92, 118] as const,   // #4E5C76
  rose: [244, 63, 94] as const,       // #F43F5E
  white: [255, 255, 255] as const,
  text: [208, 215, 224] as const,     // #D0D7E0
  muted: [142, 152, 166] as const,    // #8E98A6
  subtle: [106, 116, 130] as const,   // #6A7482
};

type RGB = readonly [number, number, number];

const DOMAIN = 'aiqxnetwork.xyz';
const INVITE_TEMPLATE = `https://${DOMAIN}/?ref=<YOUR_MEMBER_ID>`;

const PAGE_W = 210;
const PAGE_H = 297;
const MARGIN = 15;
const CONTENT_W = PAGE_W - MARGIN * 2;
const TOTAL_PAGES = 11;

function setFill(doc: jsPDF, rgb: RGB) {
  doc.setFillColor(rgb[0], rgb[1], rgb[2]);
}

function setStroke(doc: jsPDF, rgb: RGB) {
  doc.setDrawColor(rgb[0], rgb[1], rgb[2]);
}

function setText(doc: jsPDF, rgb: RGB) {
  doc.setTextColor(rgb[0], rgb[1], rgb[2]);
}

function drawPageBase(doc: jsPDF, pageNum: number, chapterLabel?: string) {
  setFill(doc, C.bg);
  doc.rect(0, 0, PAGE_W, PAGE_H, 'F');

  // Top hairline rule with gold lead segment
  setFill(doc, C.gold);
  doc.rect(MARGIN, 9, 16, 0.7, 'F');
  setFill(doc, C.border);
  doc.rect(MARGIN + 16, 9, CONTENT_W - 16, 0.25, 'F');

  // Running Header
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.2);
  setText(doc, C.gold);
  doc.text('AIQX NETWORK', MARGIN, 14);

  if (chapterLabel) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.2);
    setText(doc, C.subtle);
    doc.text(chapterLabel.toUpperCase(), PAGE_W - MARGIN, 14, { align: 'right' });
  }

  // Footer hairline & metadata
  setFill(doc, C.border);
  doc.rect(MARGIN, PAGE_H - 13.5, CONTENT_W, 0.25, 'F');

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7);
  setText(doc, C.subtle);
  doc.text(`AIQX Network  ·  ${DOMAIN}  ·  Official Handbook`, MARGIN, PAGE_H - 8.2);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.2);
  setText(doc, C.goldSoft);
  doc.text(`${String(pageNum).padStart(2, '0')} / ${TOTAL_PAGES}`, PAGE_W - MARGIN, PAGE_H - 8.2, {
    align: 'right',
  });
}

function drawChapterHeader(
  doc: jsPDF,
  num: string,
  title: string,
  subtitle: string,
  y = 25
): number {
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.8);
  setText(doc, C.gold);
  doc.text(`CHAPTER ${num}`, MARGIN, y);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(20.5);
  setText(doc, C.white);
  doc.text(title, MARGIN, y + 8.5);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.2);
  setText(doc, C.muted);
  const lines = doc.splitTextToSize(subtitle, CONTENT_W);
  doc.text(lines, MARGIN, y + 15);

  const bottomY = y + 16 + lines.length * 4.2 + 2;
  setFill(doc, C.border);
  doc.rect(MARGIN, bottomY, CONTENT_W, 0.3, 'F');
  return bottomY + 7.5;
}

function drawCard(
  doc: jsPDF,
  x: number,
  y: number,
  w: number,
  h: number,
  opts?: { fill?: RGB; stroke?: RGB; accentTop?: RGB; accentLeft?: RGB; radius?: number }
) {
  const r = opts?.radius ?? 2.8;
  setFill(doc, opts?.fill ?? C.panel);
  setStroke(doc, opts?.stroke ?? C.border);
  doc.setLineWidth(0.3);
  doc.roundedRect(x, y, w, h, r, r, 'FD');

  if (opts?.accentTop) {
    setFill(doc, opts.accentTop);
    doc.rect(x + 3, y, Math.max(0, w - 6), 0.7, 'F');
  }
  if (opts?.accentLeft) {
    setFill(doc, opts.accentLeft);
    doc.rect(x, y + 3, 1.1, Math.max(0, h - 6), 'F');
  }
}

function drawArrowRight(doc: jsPDF, x1: number, y: number, x2: number, color: RGB = C.gold) {
  setStroke(doc, color);
  doc.setLineWidth(0.45);
  doc.line(x1, y, x2 - 1.4, y);
  setFill(doc, color);
  doc.triangle(x2, y, x2 - 2.3, y - 1.2, x2 - 2.3, y + 1.2, 'F');
}

function drawArrowLeft(doc: jsPDF, x1: number, y: number, x2: number, color: RGB = C.gold) {
  setStroke(doc, color);
  doc.setLineWidth(0.45);
  doc.line(x1, y, x2 + 1.4, y);
  setFill(doc, color);
  doc.triangle(x2, y, x2 + 2.3, y - 1.2, x2 + 2.3, y + 1.2, 'F');
}

function drawArrowDown(doc: jsPDF, x: number, y1: number, y2: number, color: RGB = C.gold) {
  setStroke(doc, color);
  doc.setLineWidth(0.45);
  doc.line(x, y1, x, y2 - 1.4);
  setFill(doc, color);
  doc.triangle(x, y2, x - 1.2, y2 - 2.3, x + 1.2, y2 - 2.3, 'F');
}

function drawArrowUp(doc: jsPDF, x: number, yBottom: number, yTop: number, color: RGB = C.gold) {
  setStroke(doc, color);
  doc.setLineWidth(0.5);
  doc.line(x, yBottom, x, yTop + 1.4);
  setFill(doc, color);
  doc.triangle(x, yTop, x - 1.4, yTop + 2.4, x + 1.4, yTop + 2.4, 'F');
}

function drawRefreshGlyph(doc: jsPDF, cx: number, cy: number, r: number, color: RGB) {
  setStroke(doc, color);
  doc.setLineWidth(0.45);
  const steps = 16;
  for (let i = 0; i < steps - 3; i++) {
    const a1 = ((-60 + (i * 300) / steps) * Math.PI) / 180;
    const a2 = ((-60 + ((i + 1) * 300) / steps) * Math.PI) / 180;
    doc.line(
      cx + r * Math.cos(a1),
      cy + r * Math.sin(a1),
      cx + r * Math.cos(a2),
      cy + r * Math.sin(a2)
    );
  }
  const tipAngle = ((-60 + ((steps - 3) * 300) / steps) * Math.PI) / 180;
  const tx = cx + r * Math.cos(tipAngle);
  const ty = cy + r * Math.sin(tipAngle);
  setFill(doc, color);
  doc.triangle(tx, ty, tx - 1.4, ty - 0.5, tx + 0.4, ty - 1.5, 'F');
}

function drawArcSegment(
  doc: jsPDF,
  cx: number,
  cy: number,
  rOuter: number,
  rInner: number,
  startDeg: number,
  endDeg: number,
  color: RGB
) {
  const segs = 32;
  const step = (endDeg - startDeg) / segs;
  setFill(doc, color);
  setStroke(doc, color);
  doc.setLineWidth(0.08);
  for (let i = 0; i < segs; i++) {
    const a1 = ((startDeg + i * step - 90) * Math.PI) / 180;
    const a2 = ((startDeg + (i + 1) * step - 90) * Math.PI) / 180;
    const ox1 = cx + rOuter * Math.cos(a1);
    const oy1 = cy + rOuter * Math.sin(a1);
    const ox2 = cx + rOuter * Math.cos(a2);
    const oy2 = cy + rOuter * Math.sin(a2);
    const ix1 = cx + rInner * Math.cos(a1);
    const iy1 = cy + rInner * Math.sin(a1);
    const ix2 = cx + rInner * Math.cos(a2);
    const iy2 = cy + rInner * Math.sin(a2);
    doc.triangle(ox1, oy1, ox2, oy2, ix1, iy1, 'F');
    doc.triangle(ox2, oy2, ix2, iy2, ix1, iy1, 'F');
  }
}

function drawMiniTierSignal(doc: jsPDF, x: number, yBottom: number, litCount: number) {
  const heights = [1.8, 2.8, 3.8, 4.8, 5.8];
  const barW = 1.5;
  const gap = 0.75;
  for (let i = 0; i < 5; i++) {
    setFill(doc, i < litCount ? C.gold : C.borderSoft);
    doc.rect(x + i * (barW + gap), yBottom - heights[i], barW, heights[i], 'F');
  }
}

function drawFigCaption(doc: jsPDF, fig: string, caption: string, y: number) {
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7);
  setText(doc, C.gold);
  doc.text(fig, MARGIN, y);
  doc.setFont('helvetica', 'normal');
  setText(doc, C.subtle);
  doc.text(`   ${caption}`, MARGIN + doc.getTextWidth(fig), y);
}

export function buildGuideBookPdf(): jsPDF {
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
    compress: true,
  });

  doc.setProperties({
    title: 'AIQX Network - Official Protocol Handbook',
    subject:
      'Complete illustrated guide covering reward splits, sequential growth tiers, cycle renewals, upward pass-ups, spillover placement, and platform guide.',
    author: 'AIQX Network',
    keywords: 'AIQX, Solana, SPL, Protocol Handbook, Growth Tiers, Rewards, aiqxnetwork.xyz',
  });

  // ════════════════════════════════════════════════════════════════════════
  // PAGE 1: OBSIDIAN & GOLD EXECUTIVE COVER PAGE
  // ════════════════════════════════════════════════════════════════════════
  setFill(doc, C.bg);
  doc.rect(0, 0, PAGE_W, PAGE_H, 'F');

  // Refined double-frame architectural border
  setStroke(doc, C.border);
  doc.setLineWidth(0.3);
  doc.rect(11, 11, PAGE_W - 22, PAGE_H - 22);

  // Subtle top & bottom brushed gold corner accents
  setFill(doc, C.gold);
  doc.rect(11, 11, 18, 0.9, 'F');
  doc.rect(11, 11, 0.9, 18, 'F');
  doc.rect(PAGE_W - 29, 11, 18, 0.9, 'F');
  doc.rect(PAGE_W - 11.9, 11, 0.9, 18, 'F');
  doc.rect(11, PAGE_H - 11.9, 18, 0.9, 'F');
  doc.rect(11, PAGE_H - 29, 0.9, 18, 'F');
  doc.rect(PAGE_W - 29, PAGE_H - 11.9, 18, 0.9, 'F');
  doc.rect(PAGE_W - 11.9, PAGE_H - 29, 0.9, 18, 'F');

  // Header brand strip
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  setText(doc, C.gold);
  doc.text('OFFICIAL PROTOCOL HANDBOOK', PAGE_W / 2, 29, { align: 'center' });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  setText(doc, C.subtle);
  doc.text(DOMAIN.toUpperCase(), PAGE_W / 2, 35, { align: 'center' });

  // Center Architectural Concentric Emblem
  const ecx = PAGE_W / 2;
  const ecy = 104;
  drawArcSegment(doc, ecx, ecy, 54, 53.2, 0, 360, C.border);
  drawArcSegment(doc, ecx, ecy, 44, 41.2, 8, 152, C.gold);
  drawArcSegment(doc, ecx, ecy, 44, 41.2, 168, 292, C.emerald);
  drawArcSegment(doc, ecx, ecy, 44, 41.2, 308, 352, C.blue);
  drawArcSegment(doc, ecx, ecy, 32, 31.3, 0, 360, C.borderSoft);

  // 5 orbital nodes for Starter -> Builder -> Leader -> Partner -> Founder
  [-90, -18, 54, 126, 198].forEach((deg, i) => {
    const rad = (deg * Math.PI) / 180;
    const nx = ecx + 42.6 * Math.cos(rad);
    const ny = ecy + 42.6 * Math.sin(rad);
    setFill(doc, C.bg);
    setStroke(doc, i === 4 ? C.gold : i === 0 ? C.emerald : C.borderSoft);
    doc.setLineWidth(0.65);
    doc.circle(nx, ny, 3.1, 'FD');
    setFill(doc, i === 4 ? C.gold : C.emerald);
    doc.circle(nx, ny, 1.2, 'F');
  });

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(23);
  setText(doc, C.white);
  doc.text('AIQX', ecx, ecy + 1, { align: 'center' });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  setText(doc, C.gold);
  doc.text('NETWORK', ecx, ecy + 7.2, { align: 'center' });

  // Cover title block
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(34);
  setText(doc, C.white);
  doc.text('Complete Guide', PAGE_W / 2, 184, { align: 'center' });

  setFill(doc, C.gold);
  doc.rect(PAGE_W / 2 - 14, 190, 28, 0.7, 'F');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14.5);
  setText(doc, C.goldSoft);
  doc.text('Invite. Build. Grow Together.', PAGE_W / 2, 200, { align: 'center' });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  setText(doc, C.muted);
  const coverDesc = doc.splitTextToSize(
    'An illustrated guide covering every reward split, sequential growth tier, automatic renewal cycle, pass-up rule, 3-wide spillover tree, and feature across the AIQX Network.',
    138
  );
  doc.text(coverDesc, PAGE_W / 2, 213, { align: 'center' });

  // 4-cell Cover Metrics Bar
  const stripY = 238;
  drawCard(doc, 22, stripY, PAGE_W - 44, 24, { fill: C.panel, stroke: C.border, radius: 2.8 });
  const coverStats = [
    ['NETWORK', 'Solana SPL'],
    ['STARTER', '100 AIQX'],
    ['TIERS', '5 Sequential'],
    ['JOIN FEE', '0% Treasury'],
  ];
  const cellW = (PAGE_W - 44) / 4;
  coverStats.forEach(([k, v], i) => {
    const cx = 22 + cellW * i;
    if (i > 0) {
      setFill(doc, C.border);
      doc.rect(cx, stripY + 5, 0.25, 14, 'F');
    }
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.6);
    setText(doc, C.subtle);
    doc.text(k, cx + cellW / 2, stripY + 9.2, { align: 'center' });
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.5);
    setText(doc, i === 1 || i === 3 ? C.gold : C.white);
    doc.text(v, cx + cellW / 2, stripY + 17.2, { align: 'center' });
  });

  // Edition line
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.4);
  setText(doc, C.subtle);
  doc.text(`11 Pages  ·  Illustrated Edition  ·  ${DOMAIN}`, PAGE_W / 2, 276, {
    align: 'center',
  });

  // ════════════════════════════════════════════════════════════════════════
  // PAGE 2: TABLE OF CONTENTS & CORE PRINCIPLES
  // ════════════════════════════════════════════════════════════════════════
  doc.addPage();
  drawPageBase(doc, 2, 'Contents');

  let y = drawChapterHeader(
    doc,
    '00',
    'Table of Contents',
    'Navigate every rule, reward formula, diagram, and workspace in AIQX Network.'
  );

  const toc = [
    ['01', 'End-to-End System Flow', 'Wallet connection, sponsor link, permanent ID & settlement', '03'],
    ['02', 'Joining & Reward Split', '50% Direct, 30% 2nd Line, 5% 3rd Line, 15% Pool, 0% Treasury', '04'],
    ['03', 'Growth Tiers & Unlock Order', 'Starter, Builder, Leader, Partner & Founder full schedule', '05'],
    ['04', 'Cycle Node Decks', 'Visual deck layout, filled states & 5-bar unlocked tier signal', '06'],
    ['05', 'Automatic Renewal & Recycling', '50% Upline, 40% Top 3 Downline Leaders, 10% Protocol Pool', '07'],
    ['06', 'Upward Pass-Up Logic', 'How rewards skip unqualified sponsors to qualified uplines', '08'],
    ['07', 'Community Tree & Spillover', '3-wide BFS placement & interactive zoom/pan canvas controls', '09'],
    ['08', 'Platform Guide', 'Home, Grow slider, Community, Trade, Guide, Terms & Alerts', '10'],
    ['09', 'Public References & Index', 'Public token & pool IDs, privacy policy & diagram index', '11'],
  ];

  toc.forEach(([num, title, desc, pg]) => {
    drawCard(doc, MARGIN, y, CONTENT_W, 16.5, { fill: C.panel, stroke: C.border, radius: 2.3 });
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.2);
    setText(doc, C.gold);
    doc.text(num, MARGIN + 6, y + 7.6);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.8);
    setText(doc, C.white);
    doc.text(title, MARGIN + 16, y + 7.1);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.6);
    setText(doc, C.muted);
    doc.text(desc, MARGIN + 16, y + 12.2);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9);
    setText(doc, C.emerald);
    doc.text(`p. ${pg}`, PAGE_W - MARGIN - 6, y + 9.8, { align: 'right' });

    y += 19.2;
  });

  // Five Core Protocol Principles
  y += 5;
  drawCard(doc, MARGIN, y, CONTENT_W, 56, {
    fill: C.panelAlt,
    stroke: C.goldDim,
    accentTop: C.gold,
    radius: 2.8,
  });
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.8);
  setText(doc, C.gold);
  doc.text('FIVE CORE PROTOCOL PRINCIPLES', MARGIN + 7, y + 10);

  const principles = [
    ['Direct Wallet Settlement:', 'Rewards route straight to eligible wallets inside the transaction with zero custody.'],
    ['0% Join Protocol Fee:', '100% of every new 100 AIQX entry flows into community rewards (85%) and tier pool (15%).'],
    ['Sequential Unlock Order:', 'Every member unlocks strictly in order: Starter -> Builder -> Leader -> Partner -> Founder.'],
    ['Zero Burn Guarantee:', 'Missing uplines or incomplete leader slots safely route to eligible active wallets.'],
    ['Independent Cycles:', 'Each unlocked tier tracks its own spots, renewals, team activity, and earnings separately.'],
  ];

  let py = y + 18.5;
  principles.forEach(([head, body]) => {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.1);
    setText(doc, C.white);
    doc.text(head, MARGIN + 7, py);
    const hw = doc.getTextWidth(head) + 2;
    doc.setFont('helvetica', 'normal');
    setText(doc, C.text);
    const bLines = doc.splitTextToSize(body, CONTENT_W - 14 - hw);
    doc.text(bLines, MARGIN + 7 + hw, py);
    py += Math.max(7.2, bLines.length * 4.2 + 2.5);
  });

  // ════════════════════════════════════════════════════════════════════════
  // PAGE 3: CHAPTER 1 - END-TO-END SYSTEM FLOW
  // ════════════════════════════════════════════════════════════════════════
  doc.addPage();
  drawPageBase(doc, 3, 'Chapter 01  ·  System Flow');
  y = drawChapterHeader(
    doc,
    '01',
    'End-to-End System Flow',
    'How a new participant connects, joins on-chain, receives a permanent Member ID, and builds across sequential tiers.'
  );

  const flowSteps = [
    { step: '01', title: 'Connect Wallet', desc: 'Phantom, Solflare or\ncompatible Solana wallet', color: C.blue },
    { step: '02', title: 'Hold AIQX & SOL', desc: '100 AIQX entry +\nsmall SOL network fee', color: C.gold },
    { step: '03', title: 'Verify Sponsor', desc: 'Sponsor ID resolved\nNo self-referral allowed', color: C.emerald },
    { step: '04', title: 'Atomic Split', desc: 'Single tx pays L1, L2,\nL3 & Tier Pool reserve', color: C.gold },
    { step: '05', title: 'Permanent ID', desc: 'Sequential ID assigned\n3-wide BFS placement', color: C.emerald },
    { step: '06', title: 'Build & Unlock', desc: 'Invite team, renew cycles\n& unlock tiers in order', color: C.gold },
  ];

  const boxW = 54;
  const boxH = 34;
  const gapX = (CONTENT_W - boxW * 3) / 2;

  flowSteps.slice(0, 3).forEach((s, i) => {
    const bx = MARGIN + i * (boxW + gapX);
    drawCard(doc, bx, y + 3, boxW, boxH, { fill: C.panel, stroke: C.border, accentTop: s.color });
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.4);
    setText(doc, s.color);
    doc.text(`STEP ${s.step}`, bx + 5, y + 11.2);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.2);
    setText(doc, C.white);
    doc.text(s.title, bx + 5, y + 19.2);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.6);
    setText(doc, C.muted);
    doc.text(s.desc, bx + 5, y + 25.5);
    if (i < 2) drawArrowRight(doc, bx + boxW + 1.2, y + 20, bx + boxW + gapX - 1.2, C.gold);
  });

  const r2y = y + 48;
  drawArrowDown(doc, MARGIN + 2 * (boxW + gapX) + boxW / 2, y + 3 + boxH + 1, r2y - 1, C.emerald);

  [flowSteps[5], flowSteps[4], flowSteps[3]].forEach((s, i) => {
    const bx = MARGIN + i * (boxW + gapX);
    drawCard(doc, bx, r2y, boxW, boxH, { fill: C.panel, stroke: C.border, accentTop: s.color });
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.4);
    setText(doc, s.color);
    doc.text(`STEP ${s.step}`, bx + 5, r2y + 8.2);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.2);
    setText(doc, C.white);
    doc.text(s.title, bx + 5, r2y + 16.2);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.6);
    setText(doc, C.muted);
    doc.text(s.desc, bx + 5, r2y + 22.5);
    if (i < 2) drawArrowLeft(doc, bx + boxW + gapX - 1.2, r2y + 17, bx + boxW + 1.2, C.gold);
  });

  drawFigCaption(
    doc,
    'FIG 1.1',
    'End-to-end onboarding flow from wallet connection to sequential tier growth.',
    r2y + boxH + 7
  );

  let ry = r2y + boxH + 16.5;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11.5);
  setText(doc, C.white);
  doc.text('Registration Validation Rules', MARGIN, ry);
  ry += 5.5;

  const rules = [
    ['Valid Wallet Address', 'Joining and sponsor wallets must both be valid Solana Base58 addresses.'],
    ['No Self-Referral', 'A wallet can never register with its own address as sponsor.'],
    ['One Account Per Wallet', 'Each wallet registers once; duplicate registrations are blocked immediately.'],
    ['Protected System Accounts', 'Protocol infrastructure wallets are restricted from registering as members.'],
    ['Idempotent Verification', 'Every transaction signature is verified once to prevent replay or double crediting.'],
  ];

  rules.forEach(([label, detail]) => {
    drawCard(doc, MARGIN, ry, CONTENT_W, 13.5, { fill: C.panelAlt, stroke: C.border, radius: 2 });
    setFill(doc, C.emerald);
    doc.circle(MARGIN + 5.5, ry + 6.75, 1.3, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.4);
    setText(doc, C.white);
    doc.text(label, MARGIN + 10, ry + 6);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.6);
    setText(doc, C.muted);
    doc.text(detail, MARGIN + 10, ry + 10.5);
    ry += 15.8;
  });

  // Personal Invite Link Card — UPDATED TO aiqxnetwork.xyz
  ry += 3.5;
  drawCard(doc, MARGIN, ry, CONTENT_W, 27, {
    fill: C.goldBg,
    stroke: C.goldDim,
    accentTop: C.gold,
    radius: 2.6,
  });
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  setText(doc, C.gold);
  doc.text('YOUR PERSONAL INVITE LINK', MARGIN + 6.5, ry + 8);
  doc.setFont('courier', 'bold');
  doc.setFontSize(10.5);
  setText(doc, C.white);
  doc.text(INVITE_TEMPLATE, MARGIN + 6.5, ry + 15.8);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  setText(doc, C.muted);
  doc.text(
    'Share via Copy or native Share button on the Dashboard hero. Every visitor automatically binds to your permanent Sponsor ID.',
    MARGIN + 6.5,
    ry + 21.8,
    { maxWidth: CONTENT_W - 13 }
  );

  // ════════════════════════════════════════════════════════════════════════
  // PAGE 4: CHAPTER 2 - INITIAL JOINING & REWARD SPLIT (100 AIQX)
  // ════════════════════════════════════════════════════════════════════════
  doc.addPage();
  drawPageBase(doc, 4, 'Chapter 02  ·  Reward Split');
  y = drawChapterHeader(
    doc,
    '02',
    'Initial Joining & Reward Split',
    'Exact breakdown of every 100 AIQX Starter entry: 85% distributed across 3 sponsor lines, 15% tier pool, 0% Treasury.'
  );

  const barY = y + 4;
  const barH = 14;
  const splits = [
    { label: 'Direct (L1)', pct: 50, amt: '50 AIQX', color: C.gold, note: 'Immediate inviter wallet' },
    { label: '2nd Line (L2)', pct: 30, amt: '30 AIQX', color: C.emerald, note: 'Inviter of your inviter' },
    { label: '3rd Line (L3)', pct: 5, amt: '5 AIQX', color: C.blue, note: 'Third-generation upline' },
    { label: 'Tier Pool', pct: 15, amt: '15 AIQX', color: C.slateBar, note: 'Tier activation reserve' },
  ];

  let curX = MARGIN;
  splits.forEach((sp) => {
    const sw = (CONTENT_W * sp.pct) / 100;
    setFill(doc, sp.color);
    doc.roundedRect(curX + 0.5, barY, sw - 1, barH, 1.5, 1.5, 'F');
    if (sw >= 18) {
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.8);
      setText(doc, sp.color === C.gold || sp.color === C.emerald ? C.bg : C.white);
      doc.text(`${sp.pct}%`, curX + sw / 2, barY + 8.6, { align: 'center' });
    }
    curX += sw;
  });

  // Donut Chart + Legend
  const donutY = barY + 56;
  const donutX = MARGIN + 34;
  let startA = 0;
  splits.forEach((sp) => {
    const sweep = sp.pct * 3.6;
    drawArcSegment(doc, donutX, donutY, 27, 17.5, startA, startA + sweep - 2, sp.color);
    startA += sweep;
  });
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  setText(doc, C.white);
  doc.text('100', donutX, donutY + 0.6, { align: 'center' });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  setText(doc, C.gold);
  doc.text('AIQX', donutX, donutY + 6.2, { align: 'center' });

  let ly = barY + 27;
  const lx = MARGIN + 74;
  const lw = CONTENT_W - 74;
  splits.forEach((sp) => {
    drawCard(doc, lx, ly, lw, 13.5, { fill: C.panel, stroke: C.border, radius: 2 });
    setFill(doc, sp.color);
    doc.roundedRect(lx + 4, ly + 4.2, 4.2, 5.1, 1, 1, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.8);
    setText(doc, C.white);
    doc.text(`${sp.label}  ·  ${sp.pct}%`, lx + 11.5, ly + 6);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.4);
    setText(doc, C.muted);
    doc.text(sp.note, lx + 11.5, ly + 10.4);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.4);
    setText(doc, sp.color === C.slateBar ? C.text : sp.color);
    doc.text(sp.amt, lx + lw - 4.5, ly + 8, { align: 'right' });
    ly += 15.6;
  });

  drawFigCaption(
    doc,
    'FIG 2.1',
    'Proportional 50 / 30 / 5 / 15 distribution of every 100 AIQX Starter entry.',
    donutY + 34
  );

  let ty = donutY + 43;
  drawCard(doc, MARGIN, ty, CONTENT_W, 18.5, {
    fill: C.emeraldBg,
    stroke: C.emeraldDim,
    accentTop: C.emerald,
  });
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.2);
  setText(doc, C.emerald);
  doc.text('0 AIQX (0%) PROTOCOL TREASURY FEE ON JOINING', MARGIN + 6.5, ty + 7.5);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.9);
  setText(doc, C.text);
  doc.text(
    'If a higher upline line is not yet present, that share routes safely to the nearest eligible upline rather than being burned.',
    MARGIN + 6.5,
    ty + 13.5
  );

  ty += 26.5;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11.2);
  setText(doc, C.white);
  doc.text('Example: When Member #5 Joins Under Member #4', MARGIN, ty);
  ty += 6;

  const chain = [
    { id: 'ID #5 (New)', role: 'Pays 100 AIQX', color: C.white, border: C.borderSoft },
    { id: 'ID #4 (L1)', role: 'Earns 50 AIQX (50%)', color: C.gold, border: C.gold },
    { id: 'ID #2 (L2)', role: 'Earns 30 AIQX (30%)', color: C.emerald, border: C.emerald },
    { id: 'ID #1 (L3)', role: 'Earns 5 AIQX (5%)', color: C.blue, border: C.blue },
  ];
  const cw = 39.5;
  const cg = (CONTENT_W - cw * 4) / 3;
  chain.forEach((n, i) => {
    const cx = MARGIN + i * (cw + cg);
    drawCard(doc, cx, ty, cw, 24, { fill: C.panel, stroke: n.border });
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.2);
    setText(doc, C.white);
    doc.text(n.id, cx + cw / 2, ty + 9.5, { align: 'center' });
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.4);
    setText(doc, n.color);
    doc.text(n.role, cx + cw / 2, ty + 16.5, { align: 'center' });
    if (i < 3) drawArrowRight(doc, cx + cw + 0.9, ty + 12, cx + cw + cg - 0.9, C.gold);
  });

  ty += 29;
  drawCard(doc, MARGIN, ty, CONTENT_W, 11.5, { fill: C.panelAlt, stroke: C.border, radius: 2 });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.7);
  setText(doc, C.muted);
  doc.text(
    'Remaining 15 AIQX (15%) -> Tier Activation Pool Reserve   |   Total Check: 50 + 30 + 5 + 15 = 100 AIQX',
    PAGE_W / 2,
    ty + 7,
    { align: 'center' }
  );

  drawFigCaption(
    doc,
    'FIG 2.2',
    'Single atomic transaction chain illustrating exact rewards per sponsor generation.',
    ty + 18.5
  );

  // ════════════════════════════════════════════════════════════════════════
  // PAGE 5: CHAPTER 3 - GROWTH TIERS & SEQUENTIAL UNLOCK
  // ════════════════════════════════════════════════════════════════════════
  doc.addPage();
  drawPageBase(doc, 5, 'Chapter 03  ·  Growth Tiers');
  y = drawChapterHeader(
    doc,
    '03',
    'Growth Tiers & Unlock Order',
    'Five doubling tiers from Starter (100 AIQX) to Founder (1,600 AIQX). Every tier unlocks strictly in order with no skipping.'
  );

  // Ascending 5-pillar staircase
  const scBaseY = y + 63;
  const maxBarH = 52;
  const ratios = [0.34, 0.5, 0.66, 0.83, 1.0];
  const pw = 29;
  const pg = (CONTENT_W - pw * 5) / 4;

  GROWTH_TIERS.forEach((tier, i) => {
    const px = MARGIN + i * (pw + pg);
    const bh = maxBarH * ratios[i];
    const py = scBaseY - bh;

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    setText(doc, C.gold);
    doc.text(tier.entryFee.toLocaleString(), px + pw / 2, py - 2.6, { align: 'center' });

    drawCard(doc, px, py, pw, bh, {
      fill: i === 4 ? C.goldBg : C.panel,
      stroke: i === 4 ? C.gold : C.borderSoft,
      accentTop: i === 4 ? C.gold : C.emerald,
      radius: 2.5,
    });

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    setText(doc, C.emerald);
    doc.text(`+${tier.directReward}`, px + pw / 2, py + bh - 4.5, { align: 'center' });

    if (bh >= 24) {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(6.8);
      setText(doc, C.muted);
      doc.text(`${tier.directMembersBeforeRenewal}+1`, px + pw / 2, py + 8, { align: 'center' });
    }

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.4);
    setText(doc, C.white);
    doc.text(tier.name, px + pw / 2, scBaseY + 6.5, { align: 'center' });

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.8);
    setText(doc, C.subtle);
    doc.text(`${tier.cycleSize} slots`, px + pw / 2, scBaseY + 11, { align: 'center' });
  });

  drawFigCaption(
    doc,
    'FIG 3.1',
    'Ascending 5-tier progression from Starter to Founder.',
    scBaseY + 18.5
  );

  // Strict Sequential Unlock Rule Banner
  let tbY = scBaseY + 25.5;
  drawCard(doc, MARGIN, tbY, CONTENT_W, 13, {
    fill: C.goldBg,
    stroke: C.goldDim,
    accentLeft: C.gold,
    radius: 2,
  });
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.9);
  setText(doc, C.gold);
  doc.text('STRICT SEQUENTIAL ORDER:', MARGIN + 5.5, tbY + 7.8);
  doc.setFont('helvetica', 'normal');
  setText(doc, C.white);
  doc.text(
    'Starter -> Builder -> Leader -> Partner -> Founder. Previous tier must be active first.',
    MARGIN + 49,
    tbY + 7.8
  );

  // Complete Tier Economics Schedule Table
  tbY += 21;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  setText(doc, C.white);
  doc.text('Tier Economics Schedule (AIQX)', MARGIN, tbY);
  tbY += 4.8;

  const cols = [
    { h: 'Tier', w: 28, align: 'left' as const },
    { h: 'Entry', w: 21, align: 'right' as const },
    { h: 'Cycle', w: 18, align: 'center' as const },
    { h: 'L1 (50%)', w: 22, align: 'right' as const },
    { h: 'L2 (30%)', w: 22, align: 'right' as const },
    { h: 'L3 (5%)', w: 18, align: 'right' as const },
    { h: 'Pool (15%)', w: 23, align: 'right' as const },
    { h: 'Max L1/Cyc', w: 28, align: 'right' as const },
  ];

  setFill(doc, C.panelSoft);
  setStroke(doc, C.border);
  doc.rect(MARGIN, tbY, CONTENT_W, 9, 'FD');
  let cx = MARGIN;
  cols.forEach((c) => {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.1);
    setText(doc, C.muted);
    const tx =
      c.align === 'right' ? cx + c.w - 2.5 : c.align === 'center' ? cx + c.w / 2 : cx + 3;
    doc.text(c.h, tx, tbY + 5.8, { align: c.align });
    cx += c.w;
  });
  tbY += 9;

  GROWTH_TIERS.forEach((t, idx) => {
    setFill(doc, idx % 2 === 0 ? C.panel : C.bg);
    setStroke(doc, C.border);
    doc.rect(MARGIN, tbY, CONTENT_W, 11.2, 'FD');
    const maxCycle = t.directMembersBeforeRenewal * t.directReward;
    const vals = [
      t.name,
      t.entryFee.toLocaleString(),
      `${t.directMembersBeforeRenewal} + 1`,
      `+${t.directReward}`,
      `+${t.secondCircleReward}`,
      `+${t.thirdCircleReward}`,
      `${t.tierPoolFee}`,
      `+${maxCycle.toLocaleString()}`,
    ];
    cx = MARGIN;
    cols.forEach((c, ci) => {
      doc.setFont('helvetica', ci === 0 || ci === 7 ? 'bold' : 'normal');
      doc.setFontSize(8.1);
      setText(
        doc,
        ci === 1 ? C.gold : ci === 3 || ci === 7 ? C.emerald : ci === 0 ? C.white : C.text
      );
      const tx =
        c.align === 'right' ? cx + c.w - 2.5 : c.align === 'center' ? cx + c.w / 2 : cx + 3;
      doc.text(vals[ci], tx, tbY + 7.1, { align: c.align });
      cx += c.w;
    });
    tbY += 11.2;
  });

  tbY += 6.5;
  const totalEntry = GROWTH_TIERS.reduce((s, t) => s + t.entryFee, 0);
  const totalMaxL1 = GROWTH_TIERS.reduce(
    (s, t) => s + t.directMembersBeforeRenewal * t.directReward,
    0
  );
  drawCard(doc, MARGIN, tbY, CONTENT_W, 23, { fill: C.panel, stroke: C.goldDim, accentTop: C.gold });
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.8);
  setText(doc, C.gold);
  doc.text('FULL 5-TIER SUMMARY', MARGIN + 6, tbY + 7.8);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.1);
  setText(doc, C.text);
  doc.text(
    `Combined entry across all 5 tiers: ${totalEntry.toLocaleString()} AIQX   |   Single-cycle direct L1 total: +${totalMaxL1.toLocaleString()} AIQX`,
    MARGIN + 6,
    tbY + 14
  );
  doc.setFontSize(7.4);
  setText(doc, C.muted);
  doc.text(
    'Each tier runs its own independent cycle once unlocked in order.',
    MARGIN + 6,
    tbY + 19.2
  );

  // ════════════════════════════════════════════════════════════════════════
  // PAGE 6: CHAPTER 4 - CYCLE NODE DECKS
  // ════════════════════════════════════════════════════════════════════════
  doc.addPage();
  drawPageBase(doc, 6, 'Chapter 04  ·  Node Decks');
  y = drawChapterHeader(
    doc,
    '04',
    'Cycle Node Decks (All 5 Tiers)',
    'Inside Grow, swipe between tiers or tap the 5-tier slide bar to inspect each tier cycle, filled spots, rewards, and renewal anchor.'
  );

  GROWTH_TIERS.forEach((tier, tIdx) => {
    const deckH = 30.5;
    drawCard(doc, MARGIN, y, CONTENT_W, deckH, { fill: C.panelAlt, stroke: C.border, radius: 2.5 });

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    setText(doc, C.white);
    doc.text(tier.name, MARGIN + 5, y + 10);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.8);
    setText(doc, C.gold);
    doc.text(`${tier.entryFee.toLocaleString()} AIQX`, MARGIN + 5, y + 16);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.8);
    setText(doc, C.subtle);
    doc.text(`${tier.directMembersBeforeRenewal} direct + 1 renew`, MARGIN + 5, y + 21.5);

    const nodesAreaX = MARGIN + 42;
    const nodesAreaW = CONTENT_W - 47;
    const gap = 2.4;
    const nw = (nodesAreaW - gap * (tier.cycleSize - 1)) / tier.cycleSize;
    const nh = 20.5;
    const ny = y + 5;

    setStroke(doc, C.borderSoft);
    doc.setLineWidth(0.3);
    doc.line(nodesAreaX + 4, ny + nh / 2, nodesAreaX + nodesAreaW - 4, ny + nh / 2);

    for (let i = 0; i < tier.cycleSize; i++) {
      const nx = nodesAreaX + i * (nw + gap);
      const isRenewal = i === tier.cycleSize - 1;
      const isFilled = (tIdx === 0 && i === 0) || (tIdx === 4 && !isRenewal);

      if (isFilled) {
        drawCard(doc, nx, ny, nw, nh, {
          fill: C.emeraldBg,
          stroke: C.emerald,
          accentTop: C.emerald,
          radius: 1.8,
        });
        setFill(doc, C.emerald);
        doc.circle(nx + 2.6, ny + 3.2, 0.85, 'F');
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(5.5);
        setText(doc, C.emerald);
        doc.text(`+${tier.directReward}`, nx + nw - 2, ny + 3.8, { align: 'right' });

        doc.setFont('helvetica', 'bold');
        doc.setFontSize(7.3);
        setText(doc, C.white);
        doc.text(`ID ${tIdx === 0 ? 2 : 4 + i}`, nx + 2.2, ny + 11.6);

        drawMiniTierSignal(doc, nx + 2.2, ny + nh - 2.3, tIdx === 0 ? 2 : 5);
      } else {
        setFill(doc, isRenewal ? C.goldBg : C.bg);
        setStroke(doc, isRenewal ? C.goldDim : C.borderSoft);
        doc.setLineWidth(0.3);
        doc.roundedRect(nx, ny, nw, nh, 1.8, 1.8, 'FD');

        if (isRenewal) {
          drawRefreshGlyph(doc, nx + nw / 2, ny + nh / 2, 2.4, C.gold);
        } else {
          setStroke(doc, C.borderSoft);
          doc.circle(nx + nw / 2, ny + nh / 2, 2.3, 'S');
          setFill(doc, C.subtle);
          doc.circle(nx + nw / 2, ny + nh / 2, 0.6, 'F');
        }
      }
    }

    y += deckH + 4.4;
  });

  drawFigCaption(
    doc,
    'FIG 4.1',
    'Cycle decks across all 5 tiers illustrating occupied direct spots and gold renewal anchors.',
    y + 2
  );

  y += 10;
  drawCard(doc, MARGIN, y, CONTENT_W, 38, { fill: C.panel, stroke: C.border, accentTop: C.gold });
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.2);
  setText(doc, C.gold);
  doc.text('HOW TO READ ANY MEMBER NODE CARD', MARGIN + 6, y + 9);

  const anatomy = [
    ['Filled Spot', 'Shows Member ID, direct reward earned, and unlocked tier indicator.'],
    ['Tap to Inspect', 'Select any filled member card to jump directly into their public overview.'],
    ['5-Bar Tier Signal', 'Gold bars reflect how many tiers that member has unlocked out of 5.'],
    ['Gold Renewal Spot', 'Final position in every cycle. Filling it triggers automatic same-tier renewal.'],
  ];
  let ay = y + 16;
  anatomy.forEach(([k, v]) => {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    setText(doc, C.white);
    doc.text(`${k}:`, MARGIN + 6, ay);
    doc.setFont('helvetica', 'normal');
    setText(doc, C.muted);
    doc.text(v, MARGIN + 44, ay);
    ay += 5.5;
  });

  // ════════════════════════════════════════════════════════════════════════
  // PAGE 7: CHAPTER 5 - AUTOMATIC RENEWAL & RECYCLING
  // ════════════════════════════════════════════════════════════════════════
  doc.addPage();
  drawPageBase(doc, 7, 'Chapter 05  ·  Renewals');
  y = drawChapterHeader(
    doc,
    '05',
    'Automatic Renewal & Recycling',
    'When the final position in a cycle fills, the cycle closes and reopens cleanly at the same tier, distributing 100% of the renewal fee.'
  );

  const triggerY = y + 3;
  drawCard(doc, MARGIN, triggerY, 54, 24, { fill: C.goldBg, stroke: C.gold, accentTop: C.gold });
  drawRefreshGlyph(doc, MARGIN + 8.5, triggerY + 12, 3.2, C.gold);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  setText(doc, C.white);
  doc.text('Final Slot Fills', MARGIN + 15.5, triggerY + 10.5);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.4);
  setText(doc, C.gold);
  doc.text('Cycle closes -> reopens', MARGIN + 15.5, triggerY + 16.5);

  drawArrowRight(doc, MARGIN + 55.5, triggerY + 12, MARGIN + 66.5, C.gold);

  const destX = MARGIN + 68;
  const destW = CONTENT_W - 68;
  const buckets = [
    {
      pct: '50%',
      title: 'Nearest Qualified Upline',
      desc: 'Routes up the sponsor line to the nearest active member with this tier unlocked.',
      color: C.emerald,
    },
    {
      pct: '40%',
      title: 'Top 3 Downline Leaders',
      desc: 'Rank 1: 50% (20% total)  ·  Rank 2: 30% (12% total)  ·  Rank 3: 20% (8% total).',
      color: C.gold,
    },
    {
      pct: '10%',
      title: 'Protocol Treasury Pool',
      desc: 'Supports network operations, security reviews, and ecosystem grants.',
      color: C.slateBar,
    },
  ];
  let by = triggerY - 2;
  buckets.forEach((b) => {
    drawCard(doc, destX, by, destW, 18, { fill: C.panel, stroke: C.border, radius: 2 });
    setFill(doc, b.color);
    doc.rect(destX, by + 2.2, 1.3, 13.6, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11.8);
    setText(doc, b.color === C.slateBar ? C.text : b.color);
    doc.text(b.pct, destX + 6, by + 11);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9);
    setText(doc, C.white);
    doc.text(b.title, destX + 21.5, by + 7.5);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.2);
    setText(doc, C.muted);
    doc.text(b.desc, destX + 21.5, by + 13, { maxWidth: destW - 25 });
    by += 21.5;
  });

  const lbY = by + 6;
  drawFigCaption(
    doc,
    'FIG 5.1',
    '50% / 40% / 10% automatic renewal payout split executed on every completed cycle.',
    lbY
  );

  const lBoxY = lbY + 8;
  drawCard(doc, MARGIN, lBoxY, CONTENT_W, 42, {
    fill: C.panelAlt,
    stroke: C.goldDim,
    accentTop: C.gold,
  });
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  setText(doc, C.gold);
  doc.text('TOP 3 DOWNLINE LEADERS POOL (40%)', MARGIN + 6, lBoxY + 9);

  const ranks = [
    { r: 'RANK 1', ex: '20% total (20 on Starter)', w: 50, color: C.gold },
    { r: 'RANK 2', ex: '12% total (12 on Starter)', w: 30, color: C.emerald },
    { r: 'RANK 3', ex: '8% total (8 on Starter)', w: 20, color: C.blue },
  ];
  let rkx = MARGIN + 6;
  const rInner = CONTENT_W - 12;
  ranks.forEach((rk) => {
    const rw = (rInner * rk.w) / 100;
    setFill(doc, rk.color);
    doc.roundedRect(rkx + 0.5, lBoxY + 14, rw - 1, 9, 1.3, 1.3, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.4);
    setText(doc, C.bg);
    doc.text(rk.r, rkx + rw / 2, lBoxY + 19.7, { align: 'center' });
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.8);
    setText(doc, C.white);
    doc.text(rk.ex, rkx + rw / 2, lBoxY + 28, { align: 'center' });
    rkx += rw;
  });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  setText(doc, C.muted);
  doc.text(
    doc.splitTextToSize(
      'Ranked by total active members across each leader\'s 3 lines (ties go to the earlier permanent ID). Unfilled ranks fall back to active downline leaders - never burned.',
      CONTENT_W - 12
    ),
    MARGIN + 6,
    lBoxY + 34.5
  );

  let rtY = lBoxY + 51;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  setText(doc, C.white);
  doc.text('Renewal Payout Table (AIQX)', MARGIN, rtY);
  rtY += 5;

  const rCols = [
    { h: 'Tier', w: 32, a: 'left' as const },
    { h: 'Fee', w: 24, a: 'right' as const },
    { h: 'Upline (50%)', w: 29, a: 'right' as const },
    { h: 'Rank 1 (20%)', w: 24, a: 'right' as const },
    { h: 'Rank 2 (12%)', w: 24, a: 'right' as const },
    { h: 'Rank 3 (8%)', w: 22, a: 'right' as const },
    { h: 'Treasury (10%)', w: 25, a: 'right' as const },
  ];
  setFill(doc, C.panelSoft);
  setStroke(doc, C.border);
  doc.rect(MARGIN, rtY, CONTENT_W, 9, 'FD');
  let rcx = MARGIN;
  rCols.forEach((c) => {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7);
    setText(doc, C.muted);
    const tx = c.a === 'right' ? rcx + c.w - 2.5 : rcx + 3;
    doc.text(c.h, tx, rtY + 5.8, { align: c.a });
    rcx += c.w;
  });
  rtY += 9;

  GROWTH_TIERS.forEach((t, idx) => {
    setFill(doc, idx % 2 === 0 ? C.panel : C.bg);
    setStroke(doc, C.border);
    doc.rect(MARGIN, rtY, CONTENT_W, 11, 'FD');
    const rk1 = Math.round(t.renewalLeadersPool * 0.5);
    const rk2 = Math.round(t.renewalLeadersPool * 0.3);
    const rk3 = t.renewalLeadersPool - rk1 - rk2;
    const vals = [
      t.name,
      t.entryFee.toLocaleString(),
      `${t.renewalUplineReward}`,
      `${rk1}`,
      `${rk2}`,
      `${rk3}`,
      `${t.renewalTreasuryFee}`,
    ];
    rcx = MARGIN;
    rCols.forEach((c, ci) => {
      doc.setFont('helvetica', ci === 0 ? 'bold' : 'normal');
      doc.setFontSize(8.1);
      setText(
        doc,
        ci === 2 ? C.emerald : ci >= 3 && ci <= 5 ? C.gold : ci === 0 ? C.white : C.text
      );
      const tx = c.a === 'right' ? rcx + c.w - 2.5 : rcx + 3;
      doc.text(vals[ci], tx, rtY + 7, { align: c.a });
      rcx += c.w;
    });
    rtY += 11;
  });

  // ════════════════════════════════════════════════════════════════════════
  // PAGE 8: CHAPTER 6 - UPWARD PASS-UP & SEQUENTIAL UNLOCK
  // ════════════════════════════════════════════════════════════════════════
  doc.addPage();
  drawPageBase(doc, 8, 'Chapter 06  ·  Pass-Up Logic');
  y = drawChapterHeader(
    doc,
    '06',
    'Upward Pass-Up (Crossover) Logic',
    'To earn from a tier, you must have that tier active. If a sponsor has not unlocked the upgraded tier yet, the reward passes upward automatically.'
  );

  const pxX = MARGIN + 22;
  const pW = CONTENT_W - 44;
  const passNodes = [
    {
      label: 'QUALIFIED UPLINE',
      sub: 'Builder (200) ACTIVE   ->   Receives passed-up reward',
      badge: 'QUALIFIED',
      fill: C.emeraldBg,
      stroke: C.emerald,
      badgeCol: C.emerald,
    },
    {
      label: 'UPLINE 2',
      sub: 'Builder (200) LOCKED   ->   Skipped automatically',
      badge: 'SKIPPED',
      fill: C.panelAlt,
      stroke: C.borderSoft,
      badgeCol: C.rose,
    },
    {
      label: 'DIRECT SPONSOR',
      sub: 'Only Starter (100) active   ->   Builder locked',
      badge: 'SKIPPED',
      fill: C.panelAlt,
      stroke: C.borderSoft,
      badgeCol: C.rose,
    },
    {
      label: 'UPGRADING MEMBER',
      sub: 'Unlocks Builder tier in order (200 AIQX)',
      badge: 'PAYER',
      fill: C.goldBg,
      stroke: C.gold,
      badgeCol: C.gold,
    },
  ];

  let ny = y + 4;
  passNodes.forEach((n, i) => {
    drawCard(doc, pxX, ny, pW, 24, { fill: n.fill, stroke: n.stroke, accentTop: n.stroke });
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    setText(doc, C.white);
    doc.text(n.label, pxX + 6, ny + 9.5);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    setText(doc, C.text);
    doc.text(n.sub, pxX + 6, ny + 16.5);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.1);
    setText(doc, n.badgeCol);
    doc.text(n.badge, pxX + pW - 6, ny + 13, { align: 'right' });

    if (i < passNodes.length - 1) {
      drawArrowUp(doc, pxX + pW / 2, ny + 31.5, ny + 25, i === 0 ? C.emerald : C.gold);
    }
    ny += 32.5;
  });

  drawFigCaption(
    doc,
    'FIG 6.1',
    'Upward pass-up search routing rewards to the nearest qualified upline.',
    ny + 2
  );

  ny += 12;
  drawCard(doc, MARGIN, ny, CONTENT_W, 56, {
    fill: C.panel,
    stroke: C.border,
    accentTop: C.gold,
  });
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  setText(doc, C.gold);
  doc.text('SEQUENTIAL UNLOCK & UPGRADE SPLIT RULES', MARGIN + 6, ny + 10);

  const upLines = [
    ['Sequential Rule:', 'Every member unlocks strictly in order: Starter -> Builder -> Leader -> Partner -> Founder.'],
    ['No Skipping:', 'Both the interface and backend reject jumping ahead until the prior tier is unlocked.'],
    ['Commission Pool:', 'Direct (50%) + 2nd Line (30%) + 3rd Line (5%) = 85% of the tier entry amount.'],
    ['All 3 Qualified:', 'Each eligible upline receives their exact share directly inside the transaction.'],
    ['Pass-Up Routing:', 'Missing/unqualified shares automatically pass upward to the nearest qualified upline.'],
    ['Builder Tip:', 'Stay one tier ahead of active downlines to capture every upgrade and pass-up reward.'],
  ];

  let uy = ny + 18;
  upLines.forEach(([h, b]) => {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    setText(doc, C.white);
    doc.text(h, MARGIN + 6, uy);
    doc.setFont('helvetica', 'normal');
    setText(doc, C.text);
    doc.text(b, MARGIN + 37, uy, { maxWidth: CONTENT_W - 43 });
    uy += 6.2;
  });

  // ════════════════════════════════════════════════════════════════════════
  // PAGE 9: CHAPTER 7 - COMMUNITY TREE & SPILLOVER
  // ════════════════════════════════════════════════════════════════════════
  doc.addPage();
  drawPageBase(doc, 9, 'Chapter 07  ·  Community Tree');
  y = drawChapterHeader(
    doc,
    '07',
    'Community Tree & Spillover',
    '3-wide Breadth-First Search (BFS) placement fills every branch evenly left-to-right on a smooth interactive zoom/pan canvas.'
  );

  const rootX = PAGE_W / 2;
  const rootY = y + 6;
  drawCard(doc, rootX - 22, rootY, 44, 16, {
    fill: C.goldBg,
    stroke: C.gold,
    accentTop: C.gold,
    radius: 2,
  });
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  setText(doc, C.white);
  doc.text('Sponsor Root', rootX, rootY + 9.5, { align: 'center' });

  const l1Y = rootY + 28;
  const l1Positions = [rootX - 58, rootX, rootX + 58];
  setStroke(doc, C.borderSoft);
  doc.setLineWidth(0.42);
  doc.line(rootX, rootY + 16, rootX, rootY + 22);
  doc.line(l1Positions[0], rootY + 22, l1Positions[2], rootY + 22);
  l1Positions.forEach((lx) => doc.line(lx, rootY + 22, lx, l1Y));

  l1Positions.forEach((lx, i) => {
    drawCard(doc, lx - 19, l1Y, 38, 15, { fill: C.panel, stroke: C.emerald, radius: 2 });
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.4);
    setText(doc, C.white);
    doc.text(`Branch ${i + 1} · L1`, lx, l1Y + 9, { align: 'center' });
  });

  const l2Y = l1Y + 27;
  const l2Positions = [l1Positions[0] - 20, l1Positions[0], l1Positions[0] + 20];
  setStroke(doc, C.borderSoft);
  doc.line(l1Positions[0], l1Y + 15, l1Positions[0], l1Y + 21);
  doc.line(l2Positions[0], l1Y + 21, l2Positions[2], l1Y + 21);
  l2Positions.forEach((sx) => doc.line(sx, l1Y + 21, sx, l2Y));

  l2Positions.forEach((sx, i) => {
    const isSpill = i === 0;
    drawCard(doc, sx - 9, l2Y, 18, 14, {
      fill: isSpill ? C.goldBg : C.panelAlt,
      stroke: isSpill ? C.gold : C.borderSoft,
      radius: 1.8,
    });
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.5);
    setText(doc, isSpill ? C.gold : C.text);
    doc.text(`Pos ${i + 1}`, sx, l2Y + 6.4, { align: 'center' });
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(5.5);
    setText(doc, C.subtle);
    doc.text(isSpill ? 'SPILL' : 'L2', sx, l2Y + 10.7, { align: 'center' });
  });

  [l1Positions[1], l1Positions[2]].forEach((px, idx) => {
    setStroke(doc, C.border);
    doc.line(px, l1Y + 15, px, l2Y);
    drawCard(doc, px - 12, l2Y, 24, 14, { fill: C.bg, stroke: C.borderSoft, radius: 1.8 });
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.2);
    setText(doc, C.subtle);
    doc.text(idx === 0 ? 'Next open' : 'Open (0/3)', px, l2Y + 8.3, { align: 'center' });
  });

  drawFigCaption(
    doc,
    'FIG 7.1',
    'Once all 3 direct branches fill, subsequent placements automatically spill evenly into the next open row.',
    l2Y + 24
  );

  let cy = l2Y + 34;
  drawCard(doc, MARGIN, cy, CONTENT_W, 44, {
    fill: C.panel,
    stroke: C.border,
    accentTop: C.emerald,
  });
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.2);
  setText(doc, C.emerald);
  doc.text('INTERACTIVE TREE CONTROLS', MARGIN + 6, cy + 9);

  const controls = [
    ['Mouse Wheel / Trackpad', 'Smoothly zooms in and out (15% to 600%) centered on your cursor.'],
    ['Two-Finger Pinch', 'Pinch to zoom and pan naturally on phones and tablets.'],
    ['Drag to Pan', 'Click-drag or swipe across the canvas to inspect deep branches.'],
    ['Reset / Fit View', 'Double-click or press reset to automatically frame the active tree.'],
    ['Member Inspect', 'Select any member node to open their public network summary.'],
  ];
  let ctlY = cy + 16;
  controls.forEach(([k, v]) => {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.9);
    setText(doc, C.white);
    doc.text(k, MARGIN + 6, ctlY);
    doc.setFont('helvetica', 'normal');
    setText(doc, C.muted);
    doc.text(v, MARGIN + 48, ctlY);
    ctlY += 5.4;
  });

  cy += 52;
  drawCard(doc, MARGIN, cy, CONTENT_W, 24, { fill: C.panelAlt, stroke: C.border, radius: 2.5 });
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  setText(doc, C.white);
  doc.text('Community Members Directory', MARGIN + 6, cy + 8.5);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.9);
  setText(doc, C.muted);
  doc.text(
    'Switch between Explorer and Members inside Community to filter by generation (All / L1 / L2 / L3), search by Member ID or wallet, inspect unlocked tier counts, and open public block explorer links.',
    MARGIN + 6,
    cy + 14.5,
    { maxWidth: CONTENT_W - 12 }
  );

  // ════════════════════════════════════════════════════════════════════════
  // PAGE 10: CHAPTER 8 - PLATFORM GUIDE
  // ════════════════════════════════════════════════════════════════════════
  doc.addPage();
  drawPageBase(doc, 10, 'Chapter 08  ·  Platform Guide');
  y = drawChapterHeader(
    doc,
    '08',
    'Platform Guide',
    `Every page on ${DOMAIN} is crafted for clarity, speed, and mobile-first navigation from one clean top header.`
  );

  const features = [
    {
      name: 'Home (Dashboard)',
      tag: 'OVERVIEW',
      color: C.gold,
      desc: 'Displays Member ID, total earned AIQX, USD value, copy/share invite link, Direct / Community / Total Income / Tiers KPI cards, Growth staircase, and Reward Split donut.',
    },
    {
      name: 'Start View (Guests)',
      tag: 'ONBOARDING',
      color: C.emerald,
      desc: 'Unregistered visitors see a clean Start overview with global stats, 5-tier progression pillars, Connect Wallet & Join actions, and optional account lookup.',
    },
    {
      name: 'Grow (5-Tier Slider)',
      tag: 'SWIPE & UNLOCK',
      color: C.gold,
      desc: 'Swipe across the banner or tap the 5-tier slide bar to move smoothly between Starter, Builder, Leader, Partner, and Founder with strict sequential unlock prompts.',
    },
    {
      name: 'Community',
      tag: 'BFS + DIRECTORY',
      color: C.blue,
      desc: 'Interactive zoom/pan/pinch tree canvas alongside a searchable Members directory filtered by generation (L1 / L2 / L3) with one-tap account inspection.',
    },
    {
      name: 'Trade (Live Swap)',
      tag: 'RAYDIUM / SOL',
      color: C.emerald,
      desc: 'Live market price chart and direct AIQX / SOL swap terminal backed by verified on-chain Raydium v3 pool data and Solana RPC quotes.',
    },
    {
      name: 'Guide & PDF Book',
      tag: 'DOCUMENTATION',
      color: C.gold,
      desc: 'Structured 3-column documentation covering protocol rules, reward formulas, public token identifiers, and one-click PDF handbook download.',
    },
    {
      name: 'Terms of Service',
      tag: 'INDEPENDENT PAGE',
      color: C.blue,
      desc: 'Dedicated standalone risk disclosure, volatility notice, non-guaranteed value statement, and peer-to-peer liability terms accessible anytime.',
    },
    {
      name: 'Alerts & ID Lookup',
      tag: 'REAL-TIME',
      color: C.emerald,
      desc: 'Top-bar notification bell tracks incoming reward activity with explorer links, while Member Search opens public dashboards on demand.',
    },
  ];

  const fw = (CONTENT_W - 6) / 2;
  const fh = 41;
  features.forEach((f, idx) => {
    const col = idx % 2;
    const row = Math.floor(idx / 2);
    const fx = MARGIN + col * (fw + 6);
    const fy = y + row * (fh + 5.5);

    drawCard(doc, fx, fy, fw, fh, {
      fill: C.panel,
      stroke: C.border,
      accentTop: f.color,
      radius: 2.5,
    });
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.5);
    setText(doc, f.color);
    doc.text(f.tag, fx + 5, fy + 8);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.2);
    setText(doc, C.white);
    doc.text(f.name, fx + 5, fy + 14.5);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    setText(doc, C.muted);
    const lines = doc.splitTextToSize(f.desc, fw - 10);
    doc.text(lines, fx + 5, fy + 21);
  });

  // ════════════════════════════════════════════════════════════════════════
  // PAGE 11: CHAPTER 9 - PUBLIC REFERENCES, PRIVACY & INDEX
  // ════════════════════════════════════════════════════════════════════════
  doc.addPage();
  drawPageBase(doc, 11, 'Chapter 09  ·  References & Index');
  y = drawChapterHeader(
    doc,
    '09',
    'Public References & Index',
    'Verified public token and liquidity pool identifiers, privacy protections, security invariants, and handbook diagram directory.'
  );

  // Public-only addresses — ZERO treasury wallet or personal/owner credentials
  const addresses = [
    ['OFFICIAL PLATFORM DOMAIN', `https://${DOMAIN}`, 'Primary portal & personal referral links'],
    ['AIQX SPL TOKEN MINT', OFFICIAL_AIQX_MINT, 'Solana Mainnet · 6 decimals · Mint & Freeze authority revoked'],
    ['VERIFIED RAYDIUM POOL', VERIFIED_POOL_ADDRESS, 'Primary AIQX / SOL live liquidity pool'],
  ];

  addresses.forEach(([label, addr, note]) => {
    drawCard(doc, MARGIN, y, CONTENT_W, 19.5, { fill: C.panel, stroke: C.border, radius: 2.5 });
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7);
    setText(doc, C.gold);
    doc.text(label, MARGIN + 5.5, y + 6.2);
    doc.setFont('courier', 'bold');
    doc.setFontSize(8.2);
    setText(doc, C.white);
    doc.text(addr, MARGIN + 5.5, y + 12);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.2);
    setText(doc, C.subtle);
    doc.text(note, MARGIN + 5.5, y + 16.7);
    y += 22.5;
  });

  // Privacy Protection Notice
  y += 1.5;
  drawCard(doc, MARGIN, y, CONTENT_W, 17, {
    fill: C.panelAlt,
    stroke: C.borderSoft,
    accentLeft: C.gold,
    radius: 2.2,
  });
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.8);
  setText(doc, C.gold);
  doc.text('PRIVACY & CREDENTIAL PROTECTION', MARGIN + 5.5, y + 6.8);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.4);
  setText(doc, C.muted);
  doc.text(
    'Protocol treasury addresses, operator wallets, and personal member credentials are intentionally omitted from this public guide.',
    MARGIN + 5.5,
    y + 12.2
  );

  // Security & Integrity Invariants
  y += 24;
  drawCard(doc, MARGIN, y, CONTENT_W, 43, {
    fill: C.emeraldBg,
    stroke: C.emeraldDim,
    accentTop: C.emerald,
  });
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  setText(doc, C.emerald);
  doc.text('SECURITY & INTEGRITY INVARIANTS', MARGIN + 6, y + 9);
  const checks = [
    'Initial join split totals 100%: 50% Direct + 30% L2 + 5% L3 + 15% Tier Pool (0% Treasury).',
    'Cycle renewal split totals 100%: 50% Upline + 20% R1 + 12% R2 + 8% R3 + 10% Treasury Pool.',
    'Tiers unlock strictly in sequence (Starter -> Builder -> Leader -> Partner -> Founder).',
    'Every on-chain signature is checked idempotently to block replay or double crediting.',
    'Always verify the official Token Mint and Pool addresses above before signing any swap.',
  ];
  let cky = y + 16;
  checks.forEach((line) => {
    setFill(doc, C.emerald);
    doc.circle(MARGIN + 7, cky - 1, 0.9, 'F');
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.6);
    setText(doc, C.text);
    doc.text(line, MARGIN + 10.5, cky);
    cky += 5.4;
  });

  // Vector Diagram Directory
  y += 51;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  setText(doc, C.white);
  doc.text('Vector Diagram Directory', MARGIN, y);
  y += 5;

  const figs = [
    ['FIG 1.1', 'End-to-End Member Onboarding & Settlement Flowchart', 'Page 03'],
    ['FIG 2.1', 'Join Split Proportional Bar (50/30/5/15) & Vector Donut Chart', 'Page 04'],
    ['FIG 2.2', '3-Generation Atomic Transaction Chain Example', 'Page 04'],
    ['FIG 3.1', 'Ascending 5-Tier Growth Staircase (Starter to Founder)', 'Page 05'],
    ['FIG 4.1', 'Connected Node Decks Across All 5 Tiers', 'Page 06'],
    ['FIG 5.1', 'Automatic Renewal (50/40/10) & Top 3 Leaders Pool Flow', 'Page 07'],
    ['FIG 6.1', 'Upward Pass-Up (Crossover) Sponsor Bypass Chain', 'Page 08'],
    ['FIG 7.1', '3-Wide BFS Community Tree & Spillover Diagram', 'Page 09'],
  ];

  figs.forEach(([fig, desc, pg], i) => {
    setFill(doc, i % 2 === 0 ? C.panel : C.panelAlt);
    setStroke(doc, C.border);
    doc.rect(MARGIN, y, CONTENT_W, 8.2, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.4);
    setText(doc, C.gold);
    doc.text(fig, MARGIN + 4, y + 5.3);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    setText(doc, C.text);
    doc.text(desc, MARGIN + 22, y + 5.3);
    doc.setFont('helvetica', 'bold');
    setText(doc, C.emerald);
    doc.text(pg, PAGE_W - MARGIN - 4, y + 5.3, { align: 'right' });
    y += 8.2;
  });

  // Closing Mark
  y += 12;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  setText(doc, C.gold);
  doc.text('AIQX NETWORK  ·  INVITE. BUILD. GROW TOGETHER.', PAGE_W / 2, y, { align: 'center' });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.4);
  setText(doc, C.subtle);
  doc.text(`https://${DOMAIN}`, PAGE_W / 2, y + 5.2, { align: 'center' });

  return doc;
}

export function downloadGuideBookPdf(): void {
  const doc = buildGuideBookPdf();
  doc.save('AIQX-Network-Complete-Guide.pdf');
}
