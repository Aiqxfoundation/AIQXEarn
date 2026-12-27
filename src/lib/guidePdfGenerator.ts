import { jsPDF } from 'jspdf';
import { GROWTH_TIERS } from './tiers';
import { OFFICIAL_TREASURY_WALLET } from './referral-engine';
import { OFFICIAL_AIQX_MINT, VERIFIED_POOL_ADDRESS } from './marketData';

// Brand Palette (Obsidian & Gold)
const C = {
  bg: [11, 14, 17] as const,          // #0B0E11
  panel: [17, 22, 30] as const,       // #11161E
  panelAlt: [13, 17, 23] as const,    // #0D1117
  border: [30, 37, 51] as const,      // #1E2533
  borderSoft: [42, 52, 71] as const,  // #2A3447
  gold: [245, 166, 35] as const,      // #F5A623
  goldDim: [90, 68, 28] as const,     // #5A441C
  goldBg: [28, 23, 14] as const,      // #1C170E
  emerald: [16, 185, 129] as const,   // #10B981
  emeraldDim: [22, 66, 54] as const,
  emeraldBg: [16, 30, 27] as const,
  blue: [96, 165, 250] as const,      // #60A5FA
  slateBar: [78, 91, 117] as const,   // #4E5B75
  rose: [244, 63, 94] as const,
  white: [255, 255, 255] as const,
  text: [201, 209, 217] as const,     // #C9D1D9
  muted: [139, 148, 158] as const,    // #8B949E
  subtle: [110, 118, 129] as const,   // #6E7681
};

type RGB = readonly [number, number, number];

const PAGE_W = 210;
const PAGE_H = 297;
const MARGIN = 14;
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

  // Subtle top accent hairline
  setFill(doc, C.gold);
  doc.rect(MARGIN, 8, 18, 0.6, 'F');
  setFill(doc, C.border);
  doc.rect(MARGIN + 18, 8, CONTENT_W - 18, 0.3, 'F');

  // Header text
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  setText(doc, C.gold);
  doc.text('AIQX NETWORK', MARGIN, 13);

  if (chapterLabel) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    setText(doc, C.subtle);
    doc.text(chapterLabel.toUpperCase(), PAGE_W - MARGIN, 13, { align: 'right' });
  }

  // Footer hairline & page number
  setFill(doc, C.border);
  doc.rect(MARGIN, PAGE_H - 13, CONTENT_W, 0.3, 'F');
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.2);
  setText(doc, C.subtle);
  doc.text('AIQX Network  |  Complete Protocol & Earning Guide  |  Solana Mainnet', MARGIN, PAGE_H - 8);
  doc.setFont('helvetica', 'bold');
  setText(doc, C.muted);
  doc.text(`${pageNum} / ${TOTAL_PAGES}`, PAGE_W - MARGIN, PAGE_H - 8, { align: 'right' });
}

function drawChapterHeader(doc: jsPDF, num: string, title: string, subtitle: string, y = 24) {
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  setText(doc, C.gold);
  doc.text(`CHAPTER ${num}`, MARGIN, y);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(20);
  setText(doc, C.white);
  doc.text(title, MARGIN, y + 9);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  setText(doc, C.muted);
  const lines = doc.splitTextToSize(subtitle, CONTENT_W);
  doc.text(lines, MARGIN, y + 15.5);

  const bottomY = y + 16 + lines.length * 4.2 + 2;
  setFill(doc, C.border);
  doc.rect(MARGIN, bottomY, CONTENT_W, 0.35, 'F');
  return bottomY + 7;
}

function drawCard(doc: jsPDF, x: number, y: number, w: number, h: number, opts?: { fill?: RGB; stroke?: RGB; accentTop?: RGB; radius?: number }) {
  const r = opts?.radius ?? 3;
  setFill(doc, opts?.fill ?? C.panel);
  setStroke(doc, opts?.stroke ?? C.border);
  doc.setLineWidth(0.35);
  doc.roundedRect(x, y, w, h, r, r, 'FD');

  if (opts?.accentTop) {
    setFill(doc, opts.accentTop);
    doc.rect(x + 2.5, y, w - 5, 0.75, 'F');
  }
}

function drawArrowRight(doc: jsPDF, x1: number, y: number, x2: number, color: RGB = C.gold) {
  setStroke(doc, color);
  doc.setLineWidth(0.45);
  doc.line(x1, y, x2, y);
  setFill(doc, color);
  doc.triangle(x2, y, x2 - 2.2, y - 1.3, x2 - 2.2, y + 1.3, 'F');
}

function drawArrowDown(doc: jsPDF, x: number, y1: number, y2: number, color: RGB = C.gold) {
  setStroke(doc, color);
  doc.setLineWidth(0.45);
  doc.line(x, y1, x, y2);
  setFill(doc, color);
  doc.triangle(x, y2, x - 1.3, y2 - 2.2, x + 1.3, y2 - 2.2, 'F');
}

function drawRefreshGlyph(doc: jsPDF, cx: number, cy: number, r: number, color: RGB) {
  setStroke(doc, color);
  doc.setLineWidth(0.45);
  const steps = 16;
  for (let i = 0; i < steps - 3; i++) {
    const a1 = ((-60 + (i * 300) / steps) * Math.PI) / 180;
    const a2 = ((-60 + ((i + 1) * 300) / steps) * Math.PI) / 180;
    doc.line(cx + r * Math.cos(a1), cy + r * Math.sin(a1), cx + r * Math.cos(a2), cy + r * Math.sin(a2));
  }
  const tipAngle = ((-60 + ((steps - 3) * 300) / steps) * Math.PI) / 180;
  const tx = cx + r * Math.cos(tipAngle);
  const ty = cy + r * Math.sin(tipAngle);
  setFill(doc, color);
  doc.triangle(tx, ty, tx - 1.5, ty - 0.6, tx + 0.4, ty - 1.6, 'F');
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
  const segs = 28;
  const step = (endDeg - startDeg) / segs;
  setFill(doc, color);
  setStroke(doc, color);
  doc.setLineWidth(0.1);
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
  const heights = [2.0, 3.0, 4.0, 5.0, 6.0];
  const barW = 1.6;
  const gap = 0.8;
  for (let i = 0; i < 5; i++) {
    setFill(doc, i < litCount ? C.gold : C.borderSoft);
    doc.rect(x + i * (barW + gap), yBottom - heights[i], barW, heights[i], 'F');
  }
}

function drawFigCaption(doc: jsPDF, fig: string, caption: string, y: number) {
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.2);
  setText(doc, C.gold);
  doc.text(fig, MARGIN, y);
  doc.setFont('helvetica', 'normal');
  setText(doc, C.subtle);
  doc.text(`  ${caption}`, MARGIN + doc.getTextWidth(fig), y);
}

export function buildGuideBookPdf(): jsPDF {
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
    compress: true,
  });

  doc.setProperties({
    title: 'AIQX Network - Complete Protocol & Earning Guide',
    subject: 'Step-by-step protocol architecture, reward splits, growth tiers, recycling, pass-up logic, and platform features with vector diagrams.',
    author: 'AIQX Network',
    keywords: 'AIQX, Solana, SPL, Guide, Rewards, Tiers, Recycling, Pass-Up, Community',
  });

  // ════════════════════════════════════════════════════════════════════════
  // PAGE 1: LUXURY OBSIDIAN & GOLD COVER PAGE
  // ════════════════════════════════════════════════════════════════════════
  setFill(doc, C.bg);
  doc.rect(0, 0, PAGE_W, PAGE_H, 'F');

  // Subtle geometric border frame
  setStroke(doc, C.border);
  doc.setLineWidth(0.35);
  doc.rect(10, 10, PAGE_W - 20, PAGE_H - 20);

  // Corner gold ticks
  setFill(doc, C.gold);
  doc.rect(10, 10, 14, 0.9, 'F');
  doc.rect(10, 10, 0.9, 14, 'F');
  doc.rect(PAGE_W - 24, PAGE_H - 10.9, 14, 0.9, 'F');
  doc.rect(PAGE_W - 10.9, PAGE_H - 24, 0.9, 14, 'F');

  // Top label
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  setText(doc, C.gold);
  doc.text('OFFICIAL PROTOCOL HANDBOOK', PAGE_W / 2, 28, { align: 'center' });

  // Center Vector Concentric Orbital Emblem (SVG-grade geometric artwork)
  const ecx = PAGE_W / 2;
  const ecy = 104;
  drawArcSegment(doc, ecx, ecy, 56, 54.6, 0, 360, C.border);
  drawArcSegment(doc, ecx, ecy, 46, 43.2, 10, 145, C.gold);
  drawArcSegment(doc, ecx, ecy, 46, 43.2, 175, 295, C.emerald);
  drawArcSegment(doc, ecx, ecy, 46, 43.2, 310, 355, C.blue);
  drawArcSegment(doc, ecx, ecy, 34, 32.8, 0, 360, C.borderSoft);

  // 5 orbiting nodes representing Starter · Builder · Leader · Partner · Founder
  const orbAngles = [-90, -18, 54, 126, 198];
  orbAngles.forEach((deg, i) => {
    const rad = (deg * Math.PI) / 180;
    const nx = ecx + 44.6 * Math.cos(rad);
    const ny = ecy + 44.6 * Math.sin(rad);
    setFill(doc, C.bg);
    setStroke(doc, i === 4 ? C.gold : C.emerald);
    doc.setLineWidth(0.7);
    doc.circle(nx, ny, 3.2, 'FD');
    setFill(doc, i === 4 ? C.gold : C.emerald);
    doc.circle(nx, ny, 1.3, 'F');
  });

  // Central wordmark inside emblem
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(22);
  setText(doc, C.white);
  doc.text('AIQX', ecx, ecy + 1, { align: 'center' });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  setText(doc, C.gold);
  doc.text('NETWORK', ecx, ecy + 7, { align: 'center' });

  // Cover Title Block
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(34);
  setText(doc, C.white);
  doc.text('Complete Guide', PAGE_W / 2, 186, { align: 'center' });
  doc.setFontSize(17);
  setText(doc, C.gold);
  doc.text('Invite. Build. Grow Together.', PAGE_W / 2, 197, { align: 'center' });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10.5);
  setText(doc, C.muted);
  const coverDesc = doc.splitTextToSize(
    'A step-by-step illustrated handbook covering every rule, reward split, renewal cycle, upward pass-up path, automatic 3-wide spillover placement, growth tier, and live on-chain feature of AIQX Network on Solana.',
    140
  );
  doc.text(coverDesc, PAGE_W / 2, 212, { align: 'center' });

  // Cover Metrics Strip (4 clean vector cells)
  const stripY = 238;
  drawCard(doc, 22, stripY, PAGE_W - 44, 24, { fill: C.panel, stroke: C.border });
  const coverStats = [
    ['NETWORK', 'Solana SPL'],
    ['ENTRY FEE', '100 AIQX'],
    ['GROWTH TIERS', '5 Tiers'],
    ['JOIN TREASURY', '0%'],
  ];
  const cellW = (PAGE_W - 44) / 4;
  coverStats.forEach(([k, v], i) => {
    const cx = 22 + cellW * i;
    if (i > 0) {
      setFill(doc, C.border);
      doc.rect(cx, stripY + 4, 0.3, 16, 'F');
    }
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.8);
    setText(doc, C.subtle);
    doc.text(k, cx + cellW / 2, stripY + 9, { align: 'center' });
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    setText(doc, i === 1 || i === 3 ? C.gold : C.white);
    doc.text(v, cx + cellW / 2, stripY + 17, { align: 'center' });
  });

  // Footer edition stamp
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  setText(doc, C.subtle);
  doc.text('11 Pages  ·  Vector Illustrated Edition  ·  Verified Mainnet Specs', PAGE_W / 2, 278, { align: 'center' });

  // ════════════════════════════════════════════════════════════════════════
  // PAGE 2: TABLE OF CONTENTS & AT A GLANCE
  // ════════════════════════════════════════════════════════════════════════
  doc.addPage();
  drawPageBase(doc, 2, 'Contents');

  let y = drawChapterHeader(
    doc,
    '00',
    'Table of Contents',
    'Navigate every mechanism, reward formula, diagram, and platform feature in AIQX Network.'
  );

  const toc = [
    ['01', 'End-to-End System Flow', 'Wallet connection to permanent member ID & on-chain settlement', '3'],
    ['02', 'Joining & Reward Split (100 AIQX)', '50% Direct, 30% 2nd Line, 5% 3rd Line, 15% Pool, 0% Treasury', '4'],
    ['03', 'The 5 Growth Tiers', 'Starter, Builder, Leader, Partner, and Founder full schedule', '5'],
    ['04', 'Cycle Node Decks (3 to 7 Positions)', 'Visual deck anatomy, filled states, and 5-bar unlocked tier signal', '6'],
    ['05', 'Automatic Renewal & Recycling', '50% Upline, 40% Top 3 Downline Leaders, 10% Treasury breakdown', '7'],
    ['06', 'Upward Pass-Up (Crossover) Logic', 'How rewards skip unqualified sponsors up to qualified uplines', '8'],
    ['07', 'Community Tree & 3-Wide Spillover', 'BFS placement algorithm & interactive zoom/pan canvas controls', '9'],
    ['08', 'Platform Features Tour', 'Dashboard, Grow, Community, Live DEX, Notifications & Grants', '10'],
    ['09', 'Addresses, Security & Diagram Index', 'Verified contracts, invariants, and vector diagram directory', '11'],
  ];

  toc.forEach(([num, title, desc, pg]) => {
    drawCard(doc, MARGIN, y, CONTENT_W, 17, { fill: C.panel, stroke: C.border, radius: 2.5 });
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    setText(doc, C.gold);
    doc.text(num, MARGIN + 6, y + 7.5);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    setText(doc, C.white);
    doc.text(title, MARGIN + 16, y + 7.2);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.8);
    setText(doc, C.muted);
    doc.text(desc, MARGIN + 16, y + 12.6);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    setText(doc, C.emerald);
    doc.text(`p. ${pg}`, PAGE_W - MARGIN - 6, y + 10, { align: 'right' });

    y += 20;
  });

  // Core Principles Callout
  y += 4;
  drawCard(doc, MARGIN, y, CONTENT_W, 56, { fill: C.panelAlt, stroke: C.goldDim, accentTop: C.gold, radius: 3 });
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  setText(doc, C.gold);
  doc.text('FIVE CORE PROTOCOL PRINCIPLES', MARGIN + 7, y + 10);

  const principles = [
    ['1. Direct Wallet Settlement:', 'Rewards route straight to eligible Solana wallets inside the transaction - zero commission custody.'],
    ['2. Strict 0% Join Treasury:', '100% of every new 100 AIQX entry goes to community rewards (85%) and tier activation pool (15%).'],
    ['3. Permanent Member IDs:', 'Every joined wallet receives a unique sequential ID (#1 Root, #2, #3...) and permanent sponsor link.'],
    ['4. Zero Burn Guarantee:', 'Missing uplines or incomplete downline leader slots safely fall back to active wallets - never burned.'],
    ['5. Independent Tier Freedom:', 'Each of the 5 tiers tracks its own cycles, team occupants, earnings, and renewal payouts independently.'],
  ];

  let py = y + 18;
  principles.forEach(([head, body]) => {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.2);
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
    'How a brand-new user connects, joins on-chain, receives a permanent ID, builds a team, and earns continuously.'
  );

  // Vector Horizontal + Vertical Flowchart (FIG 1.1)
  const flowSteps = [
    { step: '01', title: 'Connect Wallet', desc: 'Phantom, Solflare or\ncompatible Solana wallet', color: C.blue },
    { step: '02', title: 'Hold AIQX & SOL', desc: '100 AIQX entry +\ntiny SOL gas fee', color: C.gold },
    { step: '03', title: 'Verify Sponsor', desc: 'Ref ID / wallet resolved\nNo self-referral allowed', color: C.emerald },
    { step: '04', title: 'Atomic SPL Split', desc: 'Single tx pays L1, L2,\nL3 & Tier Pool reserve', color: C.gold },
    { step: '05', title: 'Permanent ID', desc: 'Sequential ID assigned\nBFS placement in tree', color: C.emerald },
    { step: '06', title: 'Earn & Grow', desc: 'Invite team, renew cycles\n& unlock tiers 2 to 5', color: C.gold },
  ];

  const boxW = 55;
  const boxH = 34;
  const gapX = (CONTENT_W - boxW * 3) / 2;

  // Row 1 (01 -> 02 -> 03)
  flowSteps.slice(0, 3).forEach((s, i) => {
    const bx = MARGIN + i * (boxW + gapX);
    drawCard(doc, bx, y + 4, boxW, boxH, { fill: C.panel, stroke: C.border, accentTop: s.color });
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    setText(doc, s.color);
    doc.text(`STEP ${s.step}`, bx + 5, y + 12);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.5);
    setText(doc, C.white);
    doc.text(s.title, bx + 5, y + 20);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.8);
    setText(doc, C.muted);
    doc.text(s.desc, bx + 5, y + 26.5);
    if (i < 2) drawArrowRight(doc, bx + boxW + 1.2, y + 21, bx + boxW + gapX - 1.2, C.gold);
  });

  // Turn-around connector from Step 03 down to Step 04
  const r2y = y + 48;
  drawArrowDown(doc, MARGIN + 2 * (boxW + gapX) + boxW / 2, y + 4 + boxH + 0.8, r2y - 0.8, C.emerald);

  // Row 2 (06 <- 05 <- 04) drawn right-to-left visually
  const r2Order = [flowSteps[5], flowSteps[4], flowSteps[3]];
  r2Order.forEach((s, i) => {
    const bx = MARGIN + i * (boxW + gapX);
    drawCard(doc, bx, r2y, boxW, boxH, { fill: C.panel, stroke: C.border, accentTop: s.color });
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    setText(doc, s.color);
    doc.text(`STEP ${s.step}`, bx + 5, r2y + 8);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.5);
    setText(doc, C.white);
    doc.text(s.title, bx + 5, r2y + 16);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.8);
    setText(doc, C.muted);
    doc.text(s.desc, bx + 5, r2y + 22.5);
    if (i < 2) {
      // Arrow pointing LEFT from right box to left box
      const ax1 = bx + boxW + gapX - 1.2;
      const ax2 = bx + boxW + 1.2;
      const ay = r2y + 17;
      setStroke(doc, C.gold);
      doc.setLineWidth(0.45);
      doc.line(ax1, ay, ax2, ay);
      setFill(doc, C.gold);
      doc.triangle(ax2, ay, ax2 + 2.2, ay - 1.3, ax2 + 2.2, ay + 1.3, 'F');
    }
  });

  drawFigCaption(doc, 'FIG 1.1', 'End-to-end member onboarding, atomic SPL settlement, and continuous growth loop.', r2y + boxH + 7);

  // Registration Preconditions & Guarantees
  let ry = r2y + boxH + 17;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  setText(doc, C.white);
  doc.text('Registration Validation Rules', MARGIN, ry);
  ry += 6;

  const rules = [
    ['Valid Solana Address', 'Both joining wallet and sponsor wallet must pass Base58 validation (32-44 characters).'],
    ['No Self-Referral', 'A wallet can never register with its own address as sponsor.'],
    ['Unique Wallet Only', 'Each wallet can register once - duplicate registrations are rejected immediately.'],
    ['System Wallet Protected', 'The Treasury wallet cannot register as a standard member node.'],
    ['Signature Idempotency', 'Every transaction signature is stored and checked to prevent replay or double crediting.'],
  ];

  rules.forEach(([label, detail]) => {
    drawCard(doc, MARGIN, ry, CONTENT_W, 13.5, { fill: C.panelAlt, stroke: C.border, radius: 2 });
    setFill(doc, C.emerald);
    doc.circle(MARGIN + 5.5, ry + 6.75, 1.4, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.6);
    setText(doc, C.white);
    doc.text(label, MARGIN + 10, ry + 6.2);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.8);
    setText(doc, C.muted);
    doc.text(detail, MARGIN + 10, ry + 10.6);
    ry += 16;
  });

  // Personal Invite URL Card
  ry += 3;
  drawCard(doc, MARGIN, ry, CONTENT_W, 25, { fill: C.goldBg, stroke: C.goldDim, accentTop: C.gold });
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  setText(doc, C.gold);
  doc.text('YOUR PERSONAL INVITE LINK', MARGIN + 6, ry + 8);
  doc.setFont('courier', 'bold');
  doc.setFontSize(10.5);
  setText(doc, C.white);
  doc.text('https://aiqx.network/?ref=<YOUR_MEMBER_ID>', MARGIN + 6, ry + 15.5);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.6);
  setText(doc, C.muted);
  doc.text('Share via Copy or native Share button on the Dashboard hero. Every visitor automatically binds to your permanent Sponsor ID.', MARGIN + 6, ry + 21);

  // ════════════════════════════════════════════════════════════════════════
  // PAGE 4: CHAPTER 2 - INITIAL JOINING & REWARD SPLIT (100 AIQX)
  // ════════════════════════════════════════════════════════════════════════
  doc.addPage();
  drawPageBase(doc, 4, 'Chapter 02  ·  Reward Split');
  y = drawChapterHeader(
    doc,
    '02',
    'Initial Joining & Reward Split',
    'Exact breakdown of every 100 AIQX Starter entry - 85% distributed directly across 3 sponsor lines, 15% tier pool, 0% Treasury.'
  );

  // Vector Proportional Stacked Bar (FIG 2.1)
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
    doc.roundedRect(curX + 0.4, barY, sw - 0.8, barH, 1.5, 1.5, 'F');
    if (sw >= 18) {
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(9);
      setText(doc, sp.color === C.gold || sp.color === C.emerald ? C.bg : C.white);
      doc.text(`${sp.pct}%`, curX + sw / 2, barY + 8.8, { align: 'center' });
    }
    curX += sw;
  });

  // Donut Chart + Recipient Flow Diagram side by side
  const donutY = barY + 56;
  const donutX = MARGIN + 34;
  let startA = 0;
  splits.forEach((sp) => {
    const sweep = sp.pct * 3.6;
    drawArcSegment(doc, donutX, donutY, 27, 17.5, startA, startA + sweep - 2.2, sp.color);
    startA += sweep;
  });
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  setText(doc, C.white);
  doc.text('100', donutX, donutY + 0.5, { align: 'center' });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  setText(doc, C.gold);
  doc.text('AIQX', donutX, donutY + 6, { align: 'center' });

  // Legend cards right of Donut
  let ly = barY + 28;
  const lx = MARGIN + 74;
  const lw = CONTENT_W - 74;
  splits.forEach((sp) => {
    drawCard(doc, lx, ly, lw, 13, { fill: C.panel, stroke: C.border, radius: 2 });
    setFill(doc, sp.color);
    doc.roundedRect(lx + 4, ly + 4, 4.5, 5, 1, 1, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9);
    setText(doc, C.white);
    doc.text(`${sp.label}  ·  ${sp.pct}%`, lx + 12, ly + 6);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    setText(doc, C.muted);
    doc.text(sp.note, lx + 12, ly + 10.3);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    setText(doc, sp.color === C.slateBar ? C.text : sp.color);
    doc.text(sp.amt, lx + lw - 4, ly + 7.8, { align: 'right' });
    ly += 15.2;
  });

  drawFigCaption(doc, 'FIG 2.1', 'Proportional 50 / 30 / 5 / 15 atomic distribution of every 100 AIQX Starter entry.', donutY + 34);

  // Treasury 0% Callout
  let ty = donutY + 43;
  drawCard(doc, MARGIN, ty, CONTENT_W, 18, { fill: C.emeraldBg, stroke: C.emeraldDim, accentTop: C.emerald });
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  setText(doc, C.emerald);
  doc.text('TREASURY RECEIVES  0 AIQX (0%)  FROM INITIAL JOINING', MARGIN + 6, ty + 7.5);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  setText(doc, C.text);
  doc.text('If Upline 2 or Upline 3 does not exist yet, that share routes to Root ID #1 or active upline - never Treasury.', MARGIN + 6, ty + 13.5);

  // 3-Line Payout Example Diagram (FIG 2.2)
  ty += 26;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11.5);
  setText(doc, C.white);
  doc.text('Example: When Member #5 Joins Under Member #4', MARGIN, ty);
  ty += 6;

  const chain = [
    { id: 'ID #5 (New)', role: 'Pays 100 AIQX', color: C.white, border: C.borderSoft },
    { id: 'ID #4 (L1)', role: 'Earns 50 AIQX (50%)', color: C.gold, border: C.gold },
    { id: 'ID #2 (L2)', role: 'Earns 30 AIQX (30%)', color: C.emerald, border: C.emerald },
    { id: 'ID #1 (L3)', role: 'Earns 5 AIQX (5%)', color: C.blue, border: C.blue },
  ];
  const cw = 40;
  const cg = (CONTENT_W - cw * 4) / 3;
  chain.forEach((n, i) => {
    const cx = MARGIN + i * (cw + cg);
    drawCard(doc, cx, ty, cw, 24, { fill: C.panel, stroke: n.border });
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    setText(doc, C.white);
    doc.text(n.id, cx + cw / 2, ty + 9.5, { align: 'center' });
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.6);
    setText(doc, n.color);
    doc.text(n.role, cx + cw / 2, ty + 16.5, { align: 'center' });
    if (i < 3) drawArrowRight(doc, cx + cw + 0.8, ty + 12, cx + cw + cg - 0.8, C.gold);
  });

  // Remaining 15 AIQX note
  ty += 29;
  drawCard(doc, MARGIN, ty, CONTENT_W, 11, { fill: C.panelAlt, stroke: C.border, radius: 2 });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.8);
  setText(doc, C.muted);
  doc.text('Remaining 15 AIQX (15%)  ->  Tier Activation Pool Reserve   |   Exact Total Check: 50 + 30 + 5 + 15 = 100 AIQX', PAGE_W / 2, ty + 6.8, { align: 'center' });

  drawFigCaption(doc, 'FIG 2.2', 'Single atomic Solana transaction chain showing exact payouts per upline generation.', ty + 18);

  // ════════════════════════════════════════════════════════════════════════
  // PAGE 5: CHAPTER 3 - THE 5 GROWTH TIERS
  // ════════════════════════════════════════════════════════════════════════
  doc.addPage();
  drawPageBase(doc, 5, 'Chapter 03  ·  Growth Tiers');
  y = drawChapterHeader(
    doc,
    '03',
    'The 5 Growth Tiers',
    'Independent doubling tiers from Starter (100 AIQX) up to Founder (1,600 AIQX). Each tier operates its own cycle independently.'
  );

  // Vector Ascending 5-Pillar Growth Staircase (FIG 3.1)
  const scBaseY = y + 66;
  const maxBarH = 54;
  const ratios = [0.34, 0.50, 0.66, 0.83, 1.0];
  const pw = 29;
  const pg = (CONTENT_W - pw * 5) / 4;

  GROWTH_TIERS.forEach((tier, i) => {
    const px = MARGIN + i * (pw + pg);
    const bh = maxBarH * ratios[i];
    const py = scBaseY - bh;

    // Price label above bar
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    setText(doc, C.gold);
    doc.text(`${tier.entryFee.toLocaleString()}`, px + pw / 2, py - 2.5, { align: 'center' });

    // Pillar body
    drawCard(doc, px, py, pw, bh, {
      fill: i === 4 ? C.goldBg : C.panel,
      stroke: i === 4 ? C.gold : C.borderSoft,
      accentTop: i === 4 ? C.gold : C.emerald,
      radius: 2.5,
    });

    // Direct reward inside pillar
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    setText(doc, C.emerald);
    doc.text(`+${tier.directReward}`, px + pw / 2, py + bh - 4.5, { align: 'center' });

    // Capacity label centered in taller pillars
    if (bh >= 24) {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(6.8);
      setText(doc, C.muted);
      doc.text(`${tier.directMembersBeforeRenewal}+1`, px + pw / 2, py + 8, { align: 'center' });
    }

    // Tier name baseline (perfectly aligned horizontally!)
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    setText(doc, C.white);
    doc.text(tier.name, px + pw / 2, scBaseY + 6.5, { align: 'center' });

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.8);
    setText(doc, C.subtle);
    doc.text(`${tier.cycleSize} slots`, px + pw / 2, scBaseY + 11, { align: 'center' });
  });

  drawFigCaption(doc, 'FIG 3.1', 'Ascending 5-tier Growth Staircase mirroring the AIQX Network Dashboard.', scBaseY + 19);

  // Full Exact Tier Specification Table
  let tbY = scBaseY + 29;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11.5);
  setText(doc, C.white);
  doc.text('Complete Tier Economics Schedule (AIQX)', MARGIN, tbY);
  tbY += 5;

  const cols = [
    { h: 'Tier', w: 28, align: 'left' as const },
    { h: 'Entry', w: 21, align: 'right' as const },
    { h: 'Cycle', w: 19, align: 'center' as const },
    { h: 'L1 (50%)', w: 22, align: 'right' as const },
    { h: 'L2 (30%)', w: 22, align: 'right' as const },
    { h: 'L3 (5%)', w: 19, align: 'right' as const },
    { h: 'Pool (15%)', w: 23, align: 'right' as const },
    { h: 'Max L1/Cyc', w: 28, align: 'right' as const },
  ];

  // Table header
  setFill(doc, C.panelAlt);
  setStroke(doc, C.border);
  doc.rect(MARGIN, tbY, CONTENT_W, 9, 'FD');
  let cx = MARGIN;
  cols.forEach((c) => {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.2);
    setText(doc, C.muted);
    const tx = c.align === 'right' ? cx + c.w - 2.5 : c.align === 'center' ? cx + c.w / 2 : cx + 3;
    doc.text(c.h, tx, tbY + 5.8, { align: c.align });
    cx += c.w;
  });
  tbY += 9;

  // Rows
  GROWTH_TIERS.forEach((t, idx) => {
    setFill(doc, idx % 2 === 0 ? C.panel : C.bg);
    setStroke(doc, C.border);
    doc.rect(MARGIN, tbY, CONTENT_W, 11.5, 'FD');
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
      doc.setFontSize(8.2);
      setText(doc, ci === 1 ? C.gold : ci === 3 || ci === 7 ? C.emerald : ci === 0 ? C.white : C.text);
      const tx = c.align === 'right' ? cx + c.w - 2.5 : c.align === 'center' ? cx + c.w / 2 : cx + 3;
      doc.text(vals[ci], tx, tbY + 7.2, { align: c.align });
      cx += c.w;
    });
    tbY += 11.5;
  });

  // Note on Max Direct Cycle + Total across all 5
  tbY += 7;
  const totalEntry = GROWTH_TIERS.reduce((s, t) => s + t.entryFee, 0);
  const totalMaxL1 = GROWTH_TIERS.reduce((s, t) => s + t.directMembersBeforeRenewal * t.directReward, 0);
  drawCard(doc, MARGIN, tbY, CONTENT_W, 24, { fill: C.panel, stroke: C.goldDim, accentTop: C.gold });
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  setText(doc, C.gold);
  doc.text('FULL 5-TIER SUMMARY', MARGIN + 6, tbY + 8);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.3);
  setText(doc, C.text);
  doc.text(
    `Combined entry to unlock all 5 tiers: ${totalEntry.toLocaleString()} AIQX   |   Combined single-cycle direct L1 potential: +${totalMaxL1.toLocaleString()} AIQX`,
    MARGIN + 6,
    tbY + 14.5
  );
  doc.setFontSize(7.6);
  setText(doc, C.muted);
  doc.text('Note: Tiers operate independently - unlocking Founder does not erase or modify Starter, Builder, Leader, or Partner cycles.', MARGIN + 6, tbY + 20);

  // ════════════════════════════════════════════════════════════════════════
  // PAGE 6: CHAPTER 4 - CYCLE NODE DECKS (ALL 5 TIERS VISUALIZED)
  // ════════════════════════════════════════════════════════════════════════
  doc.addPage();
  drawPageBase(doc, 6, 'Chapter 04  ·  Node Decks');
  y = drawChapterHeader(
    doc,
    '04',
    'Cycle Node Decks (All 5 Tiers)',
    'Inside Grow, each tier displays a clean constellation deck of connected member cards. No clutter, no numbers - just Member IDs, live rewards, and unlocked tier bars.'
  );

  // Draw all 5 tier decks stacked neatly!
  GROWTH_TIERS.forEach((tier, tIdx) => {
    const deckH = 31;
    drawCard(doc, MARGIN, y, CONTENT_W, deckH, { fill: C.panelAlt, stroke: C.border, radius: 2.5 });

    // Left tier metadata column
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

    // Horizontal circuit spine line behind nodes
    const nodesAreaX = MARGIN + 42;
    const nodesAreaW = CONTENT_W - 47;
    const gap = 2.4;
    const nw = (nodesAreaW - gap * (tier.cycleSize - 1)) / tier.cycleSize;
    const nh = 21;
    const ny = y + 5;

    setStroke(doc, C.borderSoft);
    doc.setLineWidth(0.35);
    doc.line(nodesAreaX + 4, ny + nh / 2, nodesAreaX + nodesAreaW - 4, ny + nh / 2);

    // Render nodes (example: fill first N-1 on Founder to match preview, first 1 on Starter)
    for (let i = 0; i < tier.cycleSize; i++) {
      const nx = nodesAreaX + i * (nw + gap);
      const isRenewal = i === tier.cycleSize - 1;
      const isFilled = (tIdx === 0 && i === 0) || (tIdx === 4 && !isRenewal);

      if (isFilled) {
        drawCard(doc, nx, ny, nw, nh, {
          fill: isRenewal ? C.goldBg : C.emeraldBg,
          stroke: isRenewal ? C.gold : C.emerald,
          accentTop: isRenewal ? C.gold : C.emerald,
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
        const sampleId = tIdx === 0 ? 2 : 4 + i;
        doc.text(`ID ${sampleId}`, nx + 2.2, ny + 11.8);

        drawMiniTierSignal(doc, nx + 2.2, ny + nh - 2.3, tIdx === 0 ? 2 : 5);
      } else {
        setFill(doc, isRenewal ? C.goldBg : C.bg);
        setStroke(doc, isRenewal ? C.goldDim : C.borderSoft);
        doc.setLineWidth(0.3);
        doc.roundedRect(nx, ny, nw, nh, 1.8, 1.8, 'FD');

        if (isRenewal) {
          drawRefreshGlyph(doc, nx + nw / 2, ny + nh / 2, 2.5, C.gold);
        } else {
          setStroke(doc, C.borderSoft);
          doc.circle(nx + nw / 2, ny + nh / 2, 2.4, 'S');
          setFill(doc, C.subtle);
          doc.circle(nx + nw / 2, ny + nh / 2, 0.65, 'F');
        }
      }
    }

    y += deckH + 4.5;
  });

  drawFigCaption(doc, 'FIG 4.1', 'Visual Node Constellation Decks for all 5 tiers showing live emerald direct nodes and gold renewal anchors.', y + 2);

  // Anatomy Key Card
  y += 10;
  drawCard(doc, MARGIN, y, CONTENT_W, 38, { fill: C.panel, stroke: C.border, accentTop: C.gold });
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  setText(doc, C.gold);
  doc.text('HOW TO READ ANY MEMBER NODE CARD', MARGIN + 6, y + 9);

  const anatomy = [
    ['Green Dot + Glow Edge', 'Filled direct position. Shows reward earned (+50 to +800) in the top-right corner.'],
    ['Member ID (e.g., ID 4)', "Click or tap any filled node to jump straight to inspecting that member's profile & team."],
    ['5-Bar Gold Staircase', 'Live unlocked tiers signal (Starter through Founder). Lit gold bars = tiers active for that member.'],
    ['Gold Refresh Card', 'Final position in every cycle. When filled, it triggers automatic same-level renewal (Chapter 05).'],
  ];
  let ay = y + 16;
  anatomy.forEach(([k, v]) => {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    setText(doc, C.white);
    doc.text(`${k}:`, MARGIN + 6, ay);
    doc.setFont('helvetica', 'normal');
    setText(doc, C.muted);
    doc.text(v, MARGIN + 48, ay);
    ay += 5.5;
  });

  // ════════════════════════════════════════════════════════════════════════
  // PAGE 7: CHAPTER 5 - AUTOMATIC RENEWAL & RECYCLING (50 / 40 / 10)
  // ════════════════════════════════════════════════════════════════════════
  doc.addPage();
  drawPageBase(doc, 7, 'Chapter 05  ·  Renewals');
  y = drawChapterHeader(
    doc,
    '05',
    'Automatic Renewal & Recycling',
    'When a tier cycle completes its final renewal position, it closes cleanly and opens a fresh cycle at the exact same tier - distributing 100% of the renewal fee with zero tokens burned.'
  );

  // Trigger Flow Diagram (FIG 5.1)
  const triggerY = y + 2;
  drawCard(doc, MARGIN, triggerY, 54, 24, { fill: C.goldBg, stroke: C.gold, accentTop: C.gold });
  drawRefreshGlyph(doc, MARGIN + 8, triggerY + 12, 3.3, C.gold);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  setText(doc, C.white);
  doc.text('Final Slot Fills', MARGIN + 15, triggerY + 10.5);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  setText(doc, C.gold);
  doc.text('Cycle completes -> reopens', MARGIN + 15, triggerY + 16.5);

  drawArrowRight(doc, MARGIN + 55.5, triggerY + 12, MARGIN + 66.5, C.gold);

  // 3 Destination Buckets stacked vertically right of arrow
  const destX = MARGIN + 68;
  const destW = CONTENT_W - 68;
  const buckets = [
    { pct: '50%', title: 'Nearest Qualified Upline', desc: 'Walks up sponsor chain until a wallet with this tier active is found.', color: C.emerald },
    { pct: '40%', title: 'Top 3 Leaders in YOUR Downline', desc: 'Rank 1: 50% (20% total)  ·  Rank 2: 30% (12% total)  ·  Rank 3: 20% (8% total)', color: C.gold },
    { pct: '10%', title: 'Official Protocol Treasury', desc: 'Sustains infrastructure, audits & ecosystem grants (verified address p. 11).', color: C.slateBar },
  ];
  let by = triggerY - 2;
  buckets.forEach((b) => {
    drawCard(doc, destX, by, destW, 18, { fill: C.panel, stroke: C.border, radius: 2 });
    setFill(doc, b.color);
    doc.rect(destX, by + 2, 1.4, 14, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(12);
    setText(doc, b.color === C.slateBar ? C.text : b.color);
    doc.text(b.pct, destX + 6, by + 11);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.2);
    setText(doc, C.white);
    doc.text(b.title, destX + 22, by + 7.5);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.4);
    setText(doc, C.muted);
    doc.text(b.desc, destX + 22, by + 13);
    by += 21.5;
  });

  // Top 3 Leaderboard Breakdown Visual Bar
  const lbY = by + 6;
  drawFigCaption(doc, 'FIG 5.1', 'Exact 50% / 40% / 10% renewal payout architecture triggered on every completed tier cycle.', lbY);

  const lBoxY = lbY + 8;
  drawCard(doc, MARGIN, lBoxY, CONTENT_W, 42, { fill: C.panelAlt, stroke: C.goldDim, accentTop: C.gold });
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  setText(doc, C.gold);
  doc.text('HOW TOP 3 DOWNLINE LEADERS ARE RANKED (40% POOL)', MARGIN + 6, lBoxY + 9);

  const ranks = [
    { r: 'RANK 1', pct: '50% of pool  (20% total)', ex: '20 AIQX on Starter', w: 50, color: C.gold },
    { r: 'RANK 2', pct: '30% of pool  (12% total)', ex: '12 AIQX on Starter', w: 30, color: C.emerald },
    { r: 'RANK 3', pct: '20% of pool  (8% total)', ex: '8 AIQX on Starter', w: 20, color: C.blue },
  ];
  let rkx = MARGIN + 6;
  const rInner = CONTENT_W - 12;
  ranks.forEach((rk) => {
    const rw = (rInner * rk.w) / 100;
    setFill(doc, rk.color);
    doc.roundedRect(rkx + 0.5, lBoxY + 14, rw - 1, 9, 1.3, 1.3, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.5);
    setText(doc, C.bg);
    doc.text(`${rk.r}`, rkx + rw / 2, lBoxY + 19.7, { align: 'center' });
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7);
    setText(doc, C.white);
    doc.text(rk.ex, rkx + rw / 2, lBoxY + 28, { align: 'center' });
    rkx += rw;
  });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.6);
  setText(doc, C.muted);
  doc.text(doc.splitTextToSize("Score = total members across each downline member's 3 lines (ties broken by earlier permanent ID). Incomplete slots fall back to active downline leader - never burned.", CONTENT_W - 12), MARGIN + 6, lBoxY + 34.5);

  // Worked Renewal Table for all 5 tiers
  let rtY = lBoxY + 51;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  setText(doc, C.white);
  doc.text('Renewal Payout Table Across All 5 Tiers (AIQX)', MARGIN, rtY);
  rtY += 5;

  const rCols = [
    { h: 'Tier', w: 34, a: 'left' as const },
    { h: 'Fee', w: 26, a: 'right' as const },
    { h: 'Upline (50%)', w: 30, a: 'right' as const },
    { h: 'Rank 1 (20%)', w: 24, a: 'right' as const },
    { h: 'Rank 2 (12%)', w: 24, a: 'right' as const },
    { h: 'Rank 3 (8%)', w: 22, a: 'right' as const },
    { h: 'Treasury (10%)', w: 22, a: 'right' as const },
  ];
  setFill(doc, C.panelAlt);
  setStroke(doc, C.border);
  doc.rect(MARGIN, rtY, CONTENT_W, 9, 'FD');
  let rcx = MARGIN;
  rCols.forEach((c) => {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.2);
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
      doc.setFontSize(8.2);
      setText(doc, ci === 2 ? C.emerald : ci === 3 || ci === 4 || ci === 5 ? C.gold : ci === 0 ? C.white : C.text);
      const tx = c.a === 'right' ? rcx + c.w - 2.5 : rcx + 3;
      doc.text(vals[ci], tx, rtY + 7, { align: c.a });
      rcx += c.w;
    });
    rtY += 11;
  });

  // ════════════════════════════════════════════════════════════════════════
  // PAGE 8: CHAPTER 6 - UPWARD PASS-UP (CROSSOVER) LOGIC
  // ════════════════════════════════════════════════════════════════════════
  doc.addPage();
  drawPageBase(doc, 8, 'Chapter 06  ·  Pass-Up Logic');
  y = drawChapterHeader(
    doc,
    '06',
    'Upward Pass-Up (Crossover) Logic',
    'To earn from a tier, you must have that tier unlocked. If a member unlocks a tier their sponsor has not unlocked yet, the reward automatically passes upward to the nearest qualified upline.'
  );

  // Vertical Step-by-Step Pass-Up Illustration (FIG 6.1)
  const pxX = MARGIN + 24;
  const pW = CONTENT_W - 48;
  const nodes = [
    { label: 'ID #1  ·  ROOT', sub: 'Builder (200) ACTIVE   ->   RECEIVES PASSED-UP REWARD!', badge: 'QUALIFIED', fill: C.emeraldBg, stroke: C.emerald, badgeCol: C.emerald },
    { label: 'ID #2  ·  UPLINE 2', sub: 'Builder (200) LOCKED   ->   Skipped automatically', badge: 'SKIPPED', fill: C.panelAlt, stroke: C.borderSoft, badgeCol: C.rose },
    { label: 'ID #4  ·  DIRECT SPONSOR', sub: 'Only Starter (100) active   ->   Builder LOCKED', badge: 'SKIPPED', fill: C.panelAlt, stroke: C.borderSoft, badgeCol: C.rose },
    { label: 'ID #5  ·  UPGRADING MEMBER', sub: 'Unlocks Builder tier (pays 200 AIQX)', badge: 'PAYER', fill: C.goldBg, stroke: C.gold, badgeCol: C.gold },
  ];

  let ny = y + 4;
  nodes.forEach((n, i) => {
    drawCard(doc, pxX, ny, pW, 24, { fill: n.fill, stroke: n.stroke, accentTop: n.stroke });
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    setText(doc, C.white);
    doc.text(n.label, pxX + 6, ny + 9.5);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.2);
    setText(doc, C.text);
    doc.text(n.sub, pxX + 6, ny + 16.5);

    // Status label on right
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.2);
    setText(doc, n.badgeCol);
    doc.text(n.badge, pxX + pW - 6, ny + 13, { align: 'right' });

    if (i < nodes.length - 1) {
      // Draw upward arrow from lower box to upper box
      const ax = pxX + pW / 2;
      const ayBottom = ny + 31.5;
      const ayTop = ny + 25;
      setStroke(doc, i === 0 ? C.emerald : C.gold);
      doc.setLineWidth(0.5);
      doc.line(ax, ayBottom, ax, ayTop);
      setFill(doc, i === 0 ? C.emerald : C.gold);
      doc.triangle(ax, ayTop, ax - 1.5, ayTop + 2.4, ax + 1.5, ayTop + 2.4, 'F');
    }
    ny += 32.5;
  });

  drawFigCaption(doc, 'FIG 6.1', 'Automatic upward pass-up chain searching step-by-step until a qualified upline is reached.', ny + 2);

  // Manual Upgrade Split Logic Summary
  ny += 12;
  drawCard(doc, MARGIN, ny, CONTENT_W, 56, { fill: C.panel, stroke: C.border, accentTop: C.gold });
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  setText(doc, C.gold);
  doc.text('MANUAL TIER UPGRADE SPLIT ALGORITHM', MARGIN + 6, ny + 10);

  const upLines = [
    ['1. Commission Pool:', 'For any tier upgrade, commissionPool = Direct (50%) + 2nd Line (30%) + 3rd Line (5%) = 85% of tier entry.'],
    ['2. All 3 Qualified:', 'Each upline receives their exact share: L1 (directReward), L2 (indirectReward), L3 (thirdLineReward).'],
    ['3. Partial / Pass-Up:', 'If one or more uplines lack the tier, shares re-split 50% / 30% / 20% of the commission pool across'],
    ['', 'qualified uplines, and any unallocated remainder routes to the nearest qualified upline or Root #1.'],
    ['4. Pool Reserve:', 'The 15% Tier Activation Fee is accounted for cleanly on every tier upgrade (100% total integrity).'],
    ['5. Tip for Builders:', 'Keep your next tier unlocked before active members upgrade so you never miss pass-up rewards.'],
  ];

  let uy = ny + 18;
  upLines.forEach(([h, b]) => {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.1);
    setText(doc, C.white);
    if (h) doc.text(h, MARGIN + 6, uy);
    doc.setFont('helvetica', 'normal');
    setText(doc, C.text);
    doc.text(b, MARGIN + 41, uy);
    uy += 6.2;
  });

  // ════════════════════════════════════════════════════════════════════════
  // PAGE 9: CHAPTER 7 - COMMUNITY TREE & 3-WIDE SPILLOVER (BFS)
  // ════════════════════════════════════════════════════════════════════════
  doc.addPage();
  drawPageBase(doc, 9, 'Chapter 07  ·  Community Tree');
  y = drawChapterHeader(
    doc,
    '07',
    'Community Tree & Spillover',
    'Automatic 3-wide Breadth-First Search (BFS) placement fills every team level evenly from left to right. Explorable on a smooth interactive chart canvas.'
  );

  // Vector 3-Wide BFS Tree Diagram (FIG 7.1)
  const rootX = PAGE_W / 2;
  const rootY = y + 6;

  // Root ID 1
  drawCard(doc, rootX - 21, rootY, 42, 16, { fill: C.goldBg, stroke: C.gold, accentTop: C.gold, radius: 2 });
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  setText(doc, C.white);
  doc.text('ID 1 · Root', rootX, rootY + 9.5, { align: 'center' });

  // Vertical drop & horizontal rail to L1
  const l1Y = rootY + 28;
  const l1Positions = [rootX - 58, rootX, rootX + 58];
  setStroke(doc, C.borderSoft);
  doc.setLineWidth(0.45);
  doc.line(rootX, rootY + 16, rootX, rootY + 22);
  doc.line(l1Positions[0], rootY + 22, l1Positions[2], rootY + 22);
  l1Positions.forEach((lx) => doc.line(lx, rootY + 22, lx, l1Y));

  l1Positions.forEach((lx, i) => {
    drawCard(doc, lx - 19, l1Y, 38, 15, { fill: C.panel, stroke: C.emerald, radius: 2 });
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    setText(doc, C.white);
    doc.text(`ID ${i + 2} · L1`, lx, l1Y + 9, { align: 'center' });
  });

  // L2 Spillover children under ID 2 (shows 4th invite auto-spilling under ID 2!)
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
    doc.setFontSize(6.6);
    setText(doc, isSpill ? C.gold : C.text);
    doc.text(`ID ${i + 5}`, sx, l2Y + 6.5, { align: 'center' });
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(5.5);
    setText(doc, C.subtle);
    doc.text(isSpill ? 'SPILL' : 'L2', sx, l2Y + 10.8, { align: 'center' });
  });

  // L2 children hint under ID 3 & ID 4
  [l1Positions[1], l1Positions[2]].forEach((px, idx) => {
    setStroke(doc, C.border);
    doc.line(px, l1Y + 15, px, l2Y);
    drawCard(doc, px - 12, l2Y, 24, 14, { fill: C.bg, stroke: C.borderSoft, radius: 1.8 });
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.2);
    setText(doc, C.subtle);
    doc.text(idx === 0 ? 'Next open' : 'Open (0/3)', px, l2Y + 8.3, { align: 'center' });
  });

  drawFigCaption(doc, 'FIG 7.1', '3-wide BFS spillover: once ID 1 fills 3 direct branches (IDs 2, 3, 4), the next member places under ID 2 automatically.', l2Y + 24);

  // Interactive Tree Controls Box
  let cy = l2Y + 34;
  drawCard(doc, MARGIN, cy, CONTENT_W, 44, { fill: C.panel, stroke: C.border, accentTop: C.emerald });
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  setText(doc, C.emerald);
  doc.text('INTERACTIVE CHART-STYLE TREE CONTROLS', MARGIN + 6, cy + 9);

  const controls = [
    ['Mouse Wheel / Trackpad', 'Smoothly zooms in and out (15% to 600%) anchored right at your cursor position.'],
    ['Two-Finger Touch Pinch', 'Pinch to zoom and pan simultaneously on mobile/tablet - just like a map or chart.'],
    ['Drag to Pan', 'Click-drag or one-finger drag anywhere across the canvas to explore large branches.'],
    ['Double-Click / Fit View', 'Double-click the background to zoom in, or click the % readout / reset icon to re-center.'],
    ['Inspect Member', 'Tap any node to reveal its wallet, Explorer link, tier dots, and jump to its own tree.'],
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

  // Members Directory View note
  cy += 52;
  drawCard(doc, MARGIN, cy, CONTENT_W, 24, { fill: C.panelAlt, stroke: C.border, radius: 2.5 });
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  setText(doc, C.white);
  doc.text('Community Members Table View', MARGIN + 6, cy + 8.5);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  setText(doc, C.muted);
  doc.text(
    'Toggle between Tree and Members inside Community to filter real team rows by generation (All / L1 / L2 / L3), search by ID or wallet address, view unlocked tiers (1-5 dots), copy wallets, and open Solana Explorer.',
    MARGIN + 6,
    cy + 14.5,
    { maxWidth: CONTENT_W - 12 }
  );

  // ════════════════════════════════════════════════════════════════════════
  // PAGE 10: CHAPTER 8 - PLATFORM FEATURES TOUR
  // ════════════════════════════════════════════════════════════════════════
  doc.addPage();
  drawPageBase(doc, 10, 'Chapter 08  ·  Platform Features');
  y = drawChapterHeader(
    doc,
    '08',
    'Platform Features Tour',
    'Every workspace inside AIQX Network works together from a single clean top header - Home, Grow, Community, Trade, Guide, Payout Bell, ID Search, and Wallet.'
  );

  const features = [
    {
      name: 'Home (Dashboard)',
      tag: 'UNIFIED GRID',
      color: C.gold,
      desc: 'One seamless hairline-divided canvas: sculptural hero with Member ID, total AIQX & live USD value, invite link Copy/Share, 4-column KPI strip (Direct / Community / Bonus / Tiers), ascending 5-pillar Growth staircase, and Reward Split donut.',
    },
    {
      name: 'Grow (Single-Tier Focus)',
      tag: 'NODE DECK',
      color: C.emerald,
      desc: 'Pick any tier from the Dashboard to inspect ONLY that level cleanly. Features Active/Locked banner with right-pinned Unlock button, compact centered node deck (IDs, rewards, 5-bar gold unlocked tier signal), live Recycles/Team/Earned icons, and Members ledger.',
    },
    {
      name: 'Community (Tree & Members)',
      tag: 'BFS + ZOOM',
      color: C.blue,
      desc: 'Switch between the chart-style zoom/pan/pinch Network Tree (15%-600%, auto-fit) and a searchable Members table filtered by L1 (50%), L2 (30%), or L3 (5%). Includes instant Inspect jump into any member ID.',
    },
    {
      name: 'Trade (Live DEX Terminal)',
      tag: 'RAYDIUM / OKX',
      color: C.gold,
      desc: 'Real live market telemetry powered by Raydium v3, Solana RPC, and OKX Web3 DEX data. Interactive Area/Line & Volume chart with zoom/pan/reset alongside a direct swap terminal for AIQX / SOL.',
    },
    {
      name: 'Payout Notifications (Bell)',
      tag: 'REAL-TIME',
      color: C.emerald,
      desc: 'Top-bar bell icon displays your unseen payout badge and opens a clean popover listing real incoming rewards (direct, 2nd line, 3rd line, pass-up, renewal, leader bonus) with direct Solana Explorer transaction links.',
    },
    {
      name: 'ID Preview & Token Info',
      tag: 'EXPLORER',
      color: C.blue,
      desc: 'Search any permanent Member ID from the top bar to preview their Dashboard, tiers, and team (closeable anytime). Click Token Info to check live pool metrics, mint address, and jump straight into Trade.',
    },
    {
      name: 'Guide & Downloadable Book',
      tag: 'PDF EDITION',
      color: C.gold,
      desc: 'Clean 3-column documentation covering every protocol rule, reward formula, verified contract address, and a one-click Download PDF Book button delivering this vector-illustrated handbook.',
    },
    {
      name: 'Ecosystem Contributions',
      tag: 'GRANTS',
      color: C.emerald,
      desc: 'Supports verified technical, security research, frontend, documentation, and community education contributions backed by proof links and recorded AIQX grant payouts.',
    },
  ];

  const fw = (CONTENT_W - 6) / 2;
  const fh = 41;
  features.forEach((f, idx) => {
    const col = idx % 2;
    const row = Math.floor(idx / 2);
    const fx = MARGIN + col * (fw + 6);
    const fy = y + row * (fh + 5.5);

    drawCard(doc, fx, fy, fw, fh, { fill: C.panel, stroke: C.border, accentTop: f.color, radius: 2.5 });
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.5);
    setText(doc, f.color);
    doc.text(f.tag, fx + 5, fy + 8);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.5);
    setText(doc, C.white);
    doc.text(f.name, fx + 5, fy + 14.5);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.6);
    setText(doc, C.muted);
    const lines = doc.splitTextToSize(f.desc, fw - 10);
    doc.text(lines, fx + 5, fy + 21);
  });

  // ════════════════════════════════════════════════════════════════════════
  // PAGE 11: CHAPTER 9 - ADDRESSES, SECURITY & SVG DIAGRAM INDEX
  // ════════════════════════════════════════════════════════════════════════
  doc.addPage();
  drawPageBase(doc, 11, 'Chapter 09  ·  Contracts & Index');
  y = drawChapterHeader(
    doc,
    '09',
    'Verified Addresses & Index',
    'Official Solana Mainnet identifiers, non-custodial security invariants, and the complete vector diagram index for this handbook.'
  );

  // Verified Addresses Table
  const addresses = [
    ['AIQX SPL TOKEN MINT', OFFICIAL_AIQX_MINT, 'Solana Mainnet · 6 decimals · 4,500,000 supply'],
    ['VERIFIED RAYDIUM POOL', VERIFIED_POOL_ADDRESS, 'AIQX / SOL live liquidity pool'],
    ['OFFICIAL TREASURY WALLET', OFFICIAL_TREASURY_WALLET, 'Receives 10% on tier renewals ONLY (0% on joining)'],
    ['GENESIS ROOT (ID #1)', 'Protected Owner (ID #1)', 'Network root sponsor anchor (address hidden)'],
  ];

  addresses.forEach(([label, addr, note]) => {
    drawCard(doc, MARGIN, y, CONTENT_W, 19, { fill: C.panel, stroke: C.border, radius: 2.5 });
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7);
    setText(doc, C.gold);
    doc.text(label, MARGIN + 5, y + 6);
    doc.setFont('courier', 'bold');
    doc.setFontSize(8.2);
    setText(doc, C.white);
    doc.text(addr, MARGIN + 5, y + 11.8);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.2);
    setText(doc, C.subtle);
    doc.text(note, MARGIN + 5, y + 16.3);
    y += 22;
  });

  // Security & Integrity Checklist
  y += 3;
  drawCard(doc, MARGIN, y, CONTENT_W, 43, { fill: C.emeraldBg, stroke: C.emeraldDim, accentTop: C.emerald });
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.2);
  setText(doc, C.emerald);
  doc.text('SECURITY & INTEGRITY INVARIANTS', MARGIN + 6, y + 9);
  const checks = [
    'All payouts sum identically to entry fee: Join = 50 + 30 + 5 + 15 = 100 AIQX (Treasury = 0).',
    'All renewals sum identically to fee: Renew = 50% Upline + 20% R1 + 12% R2 + 8% R3 + 10% Treasury = 100%.',
    'Every on-chain transaction signature is verified idempotently so no payment can be credited twice.',
    'Self-referrals, malformed Base58 addresses, and duplicate wallet registrations are strictly blocked.',
    'Always verify Token Mint and Pool addresses above before swapping or signing any wallet transaction.',
  ];
  let cky = y + 16;
  checks.forEach((line) => {
    setFill(doc, C.emerald);
    doc.circle(MARGIN + 7, cky - 1, 0.9, 'F');
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.8);
    setText(doc, C.text);
    doc.text(line, MARGIN + 10.5, cky);
    cky += 5.4;
  });

  // Vector Diagram Reference Index
  y += 51;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  setText(doc, C.white);
  doc.text('Vector Diagram Directory', MARGIN, y);
  y += 5;

  const figs = [
    ['FIG 1.1', 'End-to-End Member Onboarding & Settlement Flowchart', 'Page 3'],
    ['FIG 2.1', 'Join Split Proportional Bar (50/30/5/15) & Vector Donut Chart', 'Page 4'],
    ['FIG 2.2', '3-Generation Atomic SPL Transaction Chain Example', 'Page 4'],
    ['FIG 3.1', 'Ascending 5-Tier Growth Staircase (Starter to Founder)', 'Page 5'],
    ['FIG 4.1', 'Connected Node Constellation Decks for All 5 Tiers', 'Page 6'],
    ['FIG 5.1', 'Automatic Renewal (50/40/10) & Top 3 Leaders Pool Flow', 'Page 7'],
    ['FIG 6.1', 'Upward Pass-Up (Crossover) Sponsor Bypass Chain', 'Page 8'],
    ['FIG 7.1', '3-Wide BFS Community Tree & Spillover Diagram', 'Page 9'],
  ];

  figs.forEach(([fig, desc, pg], i) => {
    setFill(doc, i % 2 === 0 ? C.panel : C.panelAlt);
    setStroke(doc, C.border);
    doc.rect(MARGIN, y, CONTENT_W, 8.2, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.5);
    setText(doc, C.gold);
    doc.text(fig, MARGIN + 4, y + 5.3);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.6);
    setText(doc, C.text);
    doc.text(desc, MARGIN + 22, y + 5.3);
    doc.setFont('helvetica', 'bold');
    setText(doc, C.emerald);
    doc.text(pg, PAGE_W - MARGIN - 4, y + 5.3, { align: 'right' });
    y += 8.2;
  });

  // Closing brand note
  y += 10;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  setText(doc, C.gold);
  doc.text('AIQX NETWORK  ·  INVITE. BUILD. GROW TOGETHER.', PAGE_W / 2, y, { align: 'center' });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.3);
  setText(doc, C.subtle);
  doc.text('This handbook reflects the live platform logic and verified Solana addresses.', PAGE_W / 2, y + 5, { align: 'center' });

  return doc;
}

export function downloadGuideBookPdf(): void {
  const doc = buildGuideBookPdf();
  doc.save('AIQX-Network-Complete-Guide.pdf');
}
