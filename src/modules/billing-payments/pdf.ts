import fs from 'node:fs/promises';
import path from 'node:path';
import {
  PDFDocument,
  StandardFonts,
  degrees,
  rgb,
  type PDFFont,
  type PDFImage,
  type PDFPage,
} from 'pdf-lib';
import type { InvoiceWithItems, PaymentRecord } from './types';

export interface InvoiceAppliedPaymentSummary {
  paidAt: string;
  mode: string;
  reference: string | null;
  amountPaise: number;
}

const brandAssetCache = new Map<string, Uint8Array | null>();

async function loadBrandPngBytes(
  filename: 'bx-mark.png' | 'bx-wordmark.png',
): Promise<Uint8Array | null> {
  if (brandAssetCache.has(filename)) {
    return brandAssetCache.get(filename) ?? null;
  }
  try {
    const filePath = path.resolve(process.cwd(), 'public', 'brand', filename);
    const buf = await fs.readFile(filePath);
    const bytes = new Uint8Array(buf);
    brandAssetCache.set(filename, bytes);
    return bytes;
  } catch {
    brandAssetCache.set(filename, null);
    return null;
  }
}

async function embedBrandImage(
  doc: PDFDocument,
  filename: 'bx-mark.png' | 'bx-wordmark.png',
): Promise<PDFImage | null> {
  const bytes = await loadBrandPngBytes(filename);
  if (!bytes) return null;
  try {
    return await doc.embedPng(bytes);
  } catch {
    return null;
  }
}

function sanitizeWinAnsi(input: string): string {
  return input
    .replaceAll('•', '|')
    .replaceAll('—', '-')
    .replaceAll('–', '-')
    .replaceAll('₹', 'INR ')
    .replace(/[^\x20-\x7E]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function formatAsciiInr(paise: number): string {
  const sign = paise < 0 ? '-' : '';
  const rupees = Math.abs(paise) / 100;
  const hasFraction = Math.abs(paise % 100) !== 0;
  const formatted = new Intl.NumberFormat('en-IN', {
    minimumFractionDigits: hasFraction ? 2 : 0,
    maximumFractionDigits: hasFraction ? 2 : 0,
  }).format(rupees);
  return `${sign}INR ${formatted}`;
}

function wrapTextToLines(
  text: string,
  font: PDFFont,
  size: number,
  maxWidth: number,
  maxLines = 2,
): string[] {
  const clean = sanitizeWinAnsi(text);
  if (!clean) return [];
  const words = clean.split(' ');
  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (font.widthOfTextAtSize(candidate, size) <= maxWidth) {
      current = candidate;
    } else {
      if (current) lines.push(current);
      current = word;
      if (lines.length === maxLines) {
        return lines;
      }
    }
  }
  if (current && lines.length < maxLines) {
    lines.push(current);
  }
  return lines;
}

function drawRightAlignedText(
  page: PDFPage,
  text: string,
  rightX: number,
  y: number,
  size: number,
  font: PDFFont,
  color: ReturnType<typeof rgb>,
) {
  const safe = sanitizeWinAnsi(text);
  const w = font.widthOfTextAtSize(safe, size);
  page.drawText(safe, {
    x: Math.max(24, rightX - w),
    y,
    size,
    font,
    color,
  });
}

function drawCenteredText(
  page: PDFPage,
  text: string,
  centerX: number,
  y: number,
  size: number,
  font: PDFFont,
  color: ReturnType<typeof rgb>,
) {
  const safe = sanitizeWinAnsi(text);
  const w = font.widthOfTextAtSize(safe, size);
  page.drawText(safe, {
    x: centerX - w / 2,
    y,
    size,
    font,
    color,
  });
}

const PALETTE = {
  deepNavy: rgb(0.047, 0.224, 0.482), // #0C397B executive ocean blue
  royalIndigo: rgb(0.118, 0.149, 0.388), // #1E2663 royal indigo depth
  cobaltBright: rgb(0.114, 0.369, 0.722), // #1D5EB8 sweeping highlight ribbon
  emerald: rgb(0.02, 0.588, 0.412), // #059669 emerald brand accent
  emeraldSoft: rgb(0.925, 0.992, 0.961),
  emeraldBorder: rgb(0.655, 0.953, 0.816),
  amberSoft: rgb(0.996, 0.953, 0.78),
  amberInk: rgb(0.706, 0.325, 0.035),
  roseSoft: rgb(1.0, 0.894, 0.902),
  roseInk: rgb(0.745, 0.071, 0.235),
  ink: rgb(0.078, 0.106, 0.18), // #141B2E
  muted: rgb(0.36, 0.42, 0.51), // #5C6B82
  zebraBg: rgb(0.969, 0.98, 0.996),
  gridBorder: rgb(0.745, 0.796, 0.867),
  lightRule: rgb(0.84, 0.875, 0.925),
  white: rgb(1, 1, 1),
};

function drawCenteredWatermark(
  page: PDFPage,
  markImage: PDFImage | null,
  verticalOffset = -12,
) {
  if (!markImage) return;
  const { width, height } = page.getSize();
  const size = Math.min(width, height) * 0.44;
  const angleDeg = -12;
  const rad = (angleDeg * Math.PI) / 180;
  const cx = width / 2;
  const cy = height / 2 + verticalOffset;
  const half = size / 2;
  const dx = half * Math.cos(rad) - half * Math.sin(rad);
  const dy = half * Math.sin(rad) + half * Math.cos(rad);

  page.drawImage(markImage, {
    x: cx - dx,
    y: cy - dy,
    width: size,
    height: size,
    rotate: degrees(angleDeg),
    opacity: 0.07,
  });
}

function drawWaveHeader(params: {
  page: PDFPage;
  markImage: PDFImage | null;
  fontRegular: PDFFont;
  fontBold: PDFFont;
  title: string;
  docNumber: string;
  badgeText: string;
  badgeColors: { bg: ReturnType<typeof rgb>; fg: ReturnType<typeof rgb> };
}) {
  const { page, markImage, fontRegular, fontBold } = params;
  const { width, height } = page.getSize();

  // Base sweeping royal-cobalt wave across top edge
  page.drawSvgPath('M 0 0 L 596 0 L 596 106 C 430 146, 175 72, 0 168 Z', {
    x: 0,
    y: height,
    color: PALETTE.deepNavy,
  });

  // Translucent upper royal-blue ribbon wave for layered visual depth
  page.drawSvgPath('M 0 0 L 596 0 L 596 58 C 415 92, 225 22, 0 118 Z', {
    x: 0,
    y: height,
    color: PALETTE.cobaltBright,
    opacity: 0.52,
  });

  // Subtle emerald crest highlight along bottom wave edge
  page.drawSvgPath(
    'M 0 165 C 175 69, 430 143, 596 103 L 596 107 C 430 147, 175 73, 0 169 Z',
    {
      x: 0,
      y: height,
      color: PALETTE.emerald,
      opacity: 0.9,
    },
  );

  // Crisp transparent BX logo emblem directly on top of the wave banner
  if (markImage) {
    const dims = markImage.scaleToFit(46, 46);
    page.drawImage(markImage, {
      x: 42,
      y: height - 64 - dims.height / 2,
      width: dims.width,
      height: dims.height,
    });
  }

  const titleX = markImage ? 100 : 42;
  page.drawText(sanitizeWinAnsi(params.title), {
    x: titleX,
    y: height - 62,
    size: 24,
    font: fontBold,
    color: PALETTE.white,
  });
  page.drawText('BIZMATICX AGENCY  |  INNOVATE - CREATE - GROW', {
    x: titleX,
    y: height - 80,
    size: 8.2,
    font: fontBold,
    color: PALETTE.emeraldBorder,
  });

  // Right document number + status badge
  drawRightAlignedText(
    page,
    `NO: ${params.docNumber}`,
    width - 42,
    height - 54,
    11.5,
    fontBold,
    PALETTE.white,
  );
  drawRightAlignedText(
    page,
    'NON-GST OFFICIAL RECORD',
    width - 42,
    height - 68,
    7.5,
    fontRegular,
    rgb(0.82, 0.89, 0.98),
  );

  const badgeSafe = sanitizeWinAnsi(params.badgeText);
  const badgeW = Math.max(76, fontBold.widthOfTextAtSize(badgeSafe, 7.8) + 20);
  const badgeX = width - 42 - badgeW;
  const badgeY = height - 93;
  page.drawRectangle({
    x: badgeX,
    y: badgeY,
    width: badgeW,
    height: 17,
    color: params.badgeColors.bg,
  });
  const textW = fontBold.widthOfTextAtSize(badgeSafe, 7.8);
  page.drawText(badgeSafe, {
    x: badgeX + (badgeW - textW) / 2,
    y: badgeY + 5.2,
    size: 7.8,
    font: fontBold,
    color: params.badgeColors.fg,
  });
}

function drawWaveFooter(page: PDFPage, fontRegular: PDFFont, fontBold: PDFFont) {
  const { width } = page.getSize();

  // Gentle bottom wave silhouette
  page.drawSvgPath('M 0 18 C 190 42, 415 -4, 596 16 L 596 42 L 0 42 Z', {
    x: 0,
    y: 42,
    color: PALETTE.deepNavy,
  });
  page.drawSvgPath('M 0 16 C 190 40, 415 -6, 596 14 L 596 17 C 415 -3, 190 43, 0 19 Z', {
    x: 0,
    y: 42,
    color: PALETTE.emerald,
  });

  page.drawText('BizmaticX Digital Marketing Agency  |  Innovate - Create - Grow', {
    x: 42,
    y: 10,
    size: 7.8,
    font: fontBold,
    color: PALETTE.white,
  });
  drawRightAlignedText(
    page,
    'Digitally generated official bill - Valid without signature',
    width - 42,
    10,
    7.4,
    fontRegular,
    rgb(0.84, 0.9, 0.99),
  );
}

function resolveStatusBadge(
  status: string,
  outstandingPaise: number,
  paidPaise: number,
): { label: string; bg: ReturnType<typeof rgb>; fg: ReturnType<typeof rgb> } {
  if (status === 'paid' || (outstandingPaise <= 0 && paidPaise > 0)) {
    return { label: 'PAID IN FULL', bg: PALETTE.emeraldSoft, fg: PALETTE.emerald };
  }
  if (status === 'partially_paid') {
    return { label: 'PARTIALLY PAID', bg: PALETTE.amberSoft, fg: PALETTE.amberInk };
  }
  if (status === 'cancelled' || status === 'refunded') {
    return { label: status.toUpperCase(), bg: PALETTE.roseSoft, fg: PALETTE.roseInk };
  }
  return {
    label: status.replaceAll('_', ' ').toUpperCase(),
    bg: PALETTE.white,
    fg: PALETTE.deepNavy,
  };
}

export async function generateInvoicePdf(params: {
  invoice: InvoiceWithItems;
  clientName: string;
  clientAddress?: string | null;
  clientPhone?: string | null;
  appliedPayments?: InvoiceAppliedPaymentSummary[];
}): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const [fontRegular, fontBold, markImage] = await Promise.all([
    doc.embedFont(StandardFonts.Helvetica),
    doc.embedFont(StandardFonts.HelveticaBold),
    embedBrandImage(doc, 'bx-mark.png'),
  ]);

  const isPaid =
    params.invoice.status === 'paid' ||
    (params.invoice.outstandingPaise <= 0 && params.invoice.paidPaise > 0);
  const badge = resolveStatusBadge(
    params.invoice.status,
    params.invoice.outstandingPaise,
    params.invoice.paidPaise,
  );

  const pageSize: [number, number] = [595.28, 841.89];
  const createPage = () => {
    const p = doc.addPage(pageSize);
    drawCenteredWatermark(p, markImage);
    drawWaveHeader({
      page: p,
      markImage,
      fontRegular,
      fontBold,
      title: isPaid ? 'PAID INVOICE' : 'INVOICE',
      docNumber: params.invoice.invoiceNo,
      badgeText: badge.label,
      badgeColors: { bg: badge.bg, fg: badge.fg },
    });
    drawWaveFooter(p, fontRegular, fontBold);
    return p;
  };

  let page = createPage();
  let y = 656;

  // Clean Editorial "Bill To:" & "From:" Section (no boxy grey cards)
  page.drawText('Bill To:', { x: 42, y, size: 11, font: fontBold, color: PALETTE.deepNavy });
  drawRightAlignedText(page, 'From:', 553, y, 11, fontBold, PALETTE.deepNavy);

  let leftY = y - 18;
  page.drawText(sanitizeWinAnsi(params.clientName).slice(0, 44), {
    x: 42,
    y: leftY,
    size: 10.5,
    font: fontBold,
    color: PALETTE.ink,
  });
  leftY -= 15;
  if (params.clientPhone) {
    page.drawText(`Phone: ${sanitizeWinAnsi(params.clientPhone)}`, {
      x: 42,
      y: leftY,
      size: 9.2,
      font: fontRegular,
      color: PALETTE.muted,
    });
    leftY -= 14;
  }
  if (params.clientAddress) {
    const addrLines = wrapTextToLines(params.clientAddress, fontRegular, 9.2, 260, 2);
    for (const line of addrLines) {
      page.drawText(line, { x: 42, y: leftY, size: 9.2, font: fontRegular, color: PALETTE.muted });
      leftY -= 13;
    }
  }

  let rightY = y - 18;
  drawRightAlignedText(
    page,
    'BizmaticX Digital Marketing Agency',
    553,
    rightY,
    10,
    fontBold,
    PALETTE.ink,
  );
  rightY -= 15;
  drawRightAlignedText(
    page,
    'Creative Studio, Reels & Meta Ads Billing',
    553,
    rightY,
    9.2,
    fontRegular,
    PALETTE.muted,
  );
  rightY -= 14;
  drawRightAlignedText(
    page,
    'Category: Non-GST Invoice',
    553,
    rightY,
    9.2,
    fontRegular,
    PALETTE.muted,
  );

  // Date & Due line cleanly separating header from table
  y = Math.min(leftY, rightY) - 16;
  page.drawText(`Issue Date: ${params.invoice.issueDate}`, {
    x: 42,
    y,
    size: 9.5,
    font: fontBold,
    color: PALETTE.ink,
  });
  page.drawText(`Due Date: ${params.invoice.dueDate}`, {
    x: 185,
    y,
    size: 9.5,
    font: fontRegular,
    color: PALETTE.muted,
  });

  y -= 20;

  // Full Grid Table Columns: [42 .. 308 .. 364 .. 448 .. 553]
  const colX = {
    start: 42,
    qty: 308,
    price: 364,
    total: 454,
    end: 553,
  };
  const tableWidth = colX.end - colX.start;

  const drawItemsHeader = (targetPage: PDFPage, topY: number) => {
    const h = 26;
    targetPage.drawRectangle({
      x: colX.start,
      y: topY - h,
      width: tableWidth,
      height: h,
      color: PALETTE.deepNavy,
      borderColor: PALETTE.deepNavy,
      borderWidth: 0.75,
    });
    const textY = topY - 17;
    targetPage.drawText('Description', {
      x: colX.start + 12,
      y: textY,
      size: 9.5,
      font: fontBold,
      color: PALETTE.white,
    });
    drawCenteredText(
      targetPage,
      'Qty',
      (colX.qty + colX.price) / 2,
      textY,
      9.5,
      fontBold,
      PALETTE.white,
    );
    drawCenteredText(
      targetPage,
      'Price',
      (colX.price + colX.total) / 2,
      textY,
      9.5,
      fontBold,
      PALETTE.white,
    );
    drawCenteredText(
      targetPage,
      'Total',
      (colX.total + colX.end) / 2,
      textY,
      9.5,
      fontBold,
      PALETTE.white,
    );
  };

  drawItemsHeader(page, y);
  y -= 26;

  // Render all items + pad cleanly to minimum 5 visual grid rows on single-page invoices
  const minGridRows = 5;
  const totalRows = Math.max(minGridRows, params.invoice.lineItems.length);
  const rowH = 24;

  for (let idx = 0; idx < totalRows; idx++) {
    if (y < 270) {
      page = createPage();
      y = 660;
      drawItemsHeader(page, y);
      y -= 26;
    }

    const rowY = y - rowH;
    page.drawRectangle({
      x: colX.start,
      y: rowY,
      width: tableWidth,
      height: rowH,
      color: idx % 2 === 1 ? PALETTE.zebraBg : PALETTE.white,
      borderColor: PALETTE.gridBorder,
      borderWidth: 0.65,
    });

    // Vertical column grid dividers matching reference invoice table
    for (const dividerX of [colX.qty, colX.price, colX.total]) {
      page.drawLine({
        start: { x: dividerX, y: rowY },
        end: { x: dividerX, y },
        thickness: 0.65,
        color: PALETTE.gridBorder,
      });
    }

    const item = params.invoice.lineItems[idx];
    if (item) {
      const textY = y - 15.5;
      const typeLabel = item.itemType.replaceAll('_', ' ');
      const descText = sanitizeWinAnsi(`${item.description} (${typeLabel})`).slice(0, 48);
      page.drawText(descText, {
        x: colX.start + 12,
        y: textY,
        size: 8.8,
        font: fontBold,
        color: PALETTE.ink,
      });
      drawCenteredText(
        page,
        String(item.quantity),
        (colX.qty + colX.price) / 2,
        textY,
        8.8,
        fontRegular,
        PALETTE.ink,
      );
      drawRightAlignedText(
        page,
        formatAsciiInr(item.unitPricePaise),
        colX.total - 10,
        textY,
        8.8,
        fontRegular,
        PALETTE.muted,
      );
      drawRightAlignedText(
        page,
        formatAsciiInr(item.amountPaise),
        colX.end - 10,
        textY,
        8.8,
        fontBold,
        PALETTE.ink,
      );
    }

    y -= rowH;
  }

  // Right-aligned Breakdown + Accent Total Pill Bar directly below table
  y -= 14;
  if (y < 235) {
    page = createPage();
    y = 656;
  }

  const breakdownStartY = y;
  const miniBreakdown: Array<{ label: string; value: string; color?: ReturnType<typeof rgb> }> = [
    { label: 'Sub Total', value: formatAsciiInr(params.invoice.subtotalPaise) },
  ];
  if (params.invoice.discountPaise > 0) {
    miniBreakdown.push({
      label: 'Discount',
      value: `- ${formatAsciiInr(params.invoice.discountPaise)}`,
    });
  }
  if (params.invoice.creditedPaise > 0) {
    miniBreakdown.push({
      label: 'Credited / Adjusted',
      value: `- ${formatAsciiInr(params.invoice.creditedPaise)}`,
    });
  }
  if (params.invoice.paidPaise > 0) {
    miniBreakdown.push({
      label: 'Amount Paid',
      value: formatAsciiInr(params.invoice.paidPaise),
      color: PALETTE.emerald,
    });
  }

  let rightBlockY = breakdownStartY;
  for (const row of miniBreakdown) {
    page.drawText(row.label, {
      x: 342,
      y: rightBlockY,
      size: 9,
      font: fontRegular,
      color: PALETTE.muted,
    });
    drawRightAlignedText(
      page,
      row.value,
      colX.end - 10,
      rightBlockY,
      9,
      fontBold,
      row.color ?? PALETTE.ink,
    );
    rightBlockY -= 16;
  }

  // Solid Royal Blue / Emerald Highlight Bar (matching reference's bold blue summary strip!)
  const barH = 26;
  const barY = rightBlockY - barH + 8;
  page.drawRectangle({
    x: 330,
    y: barY,
    width: colX.end - 330,
    height: barH,
    color: isPaid ? PALETTE.emerald : PALETTE.deepNavy,
  });
  page.drawText(isPaid ? 'Total Settled' : 'Balance Due', {
    x: 344,
    y: barY + 8.5,
    size: 10,
    font: fontBold,
    color: PALETTE.white,
  });
  drawRightAlignedText(
    page,
    formatAsciiInr(isPaid ? params.invoice.paidPaise : params.invoice.outstandingPaise),
    colX.end - 12,
    barY + 8.5,
    10.5,
    fontBold,
    PALETTE.white,
  );

  // Left side opposite totals: Verified Applied Payments Strip (when payments exist)
  const applied = params.appliedPayments ?? [];
  let leftAfterPaymentsY = breakdownStartY;
  if (applied.length > 0) {
    page.drawText('Payments Applied:', {
      x: 42,
      y: leftAfterPaymentsY,
      size: 9,
      font: fontBold,
      color: PALETTE.emerald,
    });
    leftAfterPaymentsY -= 14;
    for (const pmt of applied.slice(0, 4)) {
      const refText = sanitizeWinAnsi(
        `${pmt.paidAt} | ${pmt.mode.toUpperCase()} (${pmt.reference || 'Verified'})`,
      ).slice(0, 38);
      page.drawText(refText, {
        x: 42,
        y: leftAfterPaymentsY,
        size: 8,
        font: fontRegular,
        color: PALETTE.ink,
      });
      drawRightAlignedText(
        page,
        formatAsciiInr(pmt.amountPaise),
        312,
        leftAfterPaymentsY,
        8,
        fontBold,
        PALETTE.emerald,
      );
      leftAfterPaymentsY -= 13;
    }
  }

  // Note Section (clean horizontal ruled note lines just like reference)
  const noteTopY = Math.min(barY - 22, leftAfterPaymentsY - 18);
  page.drawText('Note:', { x: 42, y: noteTopY, size: 9.5, font: fontBold, color: PALETTE.ink });

  const combinedNotes: string[] = [];
  if (params.invoice.includedAdBudgetPaise > 0) {
    combinedNotes.push(
      `Includes ${formatAsciiInr(params.invoice.includedAdBudgetPaise)} Meta Ads budget tracked separately from agency fee.`,
    );
  }
  if (params.invoice.notes) {
    combinedNotes.push(params.invoice.notes);
  }
  const wrappedNotes =
    combinedNotes.length > 0
      ? wrapTextToLines(combinedNotes.join(' | '), fontRegular, 8.5, 218, 3)
      : [];

  for (let i = 0; i < 3; i++) {
    const lineY = noteTopY - 16 - i * 16;
    if (wrappedNotes[i]) {
      page.drawText(wrappedNotes[i], {
        x: 42,
        y: lineY + 3,
        size: 8.5,
        font: fontRegular,
        color: PALETTE.muted,
      });
    }
    page.drawLine({
      start: { x: 42, y: lineY },
      end: { x: 265, y: lineY },
      thickness: 0.6,
      color: PALETTE.lightRule,
    });
  }

  // Bottom Left: Payment Information + Bottom Right: PAID Stamp & "Thank You!"
  const bottomY = Math.min(noteTopY - 76, 146);
  const safeBottomY = Math.max(bottomY, 126);

  page.drawText('Payment Information:', {
    x: 42,
    y: safeBottomY,
    size: 9.5,
    font: fontBold,
    color: PALETTE.deepNavy,
  });

  const infoRows: Array<[string, string]> = [
    ['Invoice Ref:', params.invoice.invoiceNo],
    ['Method:', 'UPI / Gateway / Bank Transfer'],
    ['Status:', isPaid ? 'PAID IN FULL (Balance INR 0)' : `Due on ${params.invoice.dueDate}`],
    ['Agency:', 'BizmaticX Digital Marketing'],
  ];
  let infoY = safeBottomY - 16;
  for (const [k, v] of infoRows) {
    page.drawText(k, { x: 42, y: infoY, size: 8.5, font: fontBold, color: PALETTE.ink });
    page.drawText(sanitizeWinAnsi(v), {
      x: 112,
      y: infoY,
      size: 8.5,
      font: fontRegular,
      color: PALETTE.muted,
    });
    infoY -= 14;
  }

  if (isPaid) {
    page.drawRectangle({
      x: 382,
      y: safeBottomY - 6,
      width: 171,
      height: 32,
      color: PALETTE.emeraldSoft,
      borderColor: PALETTE.emerald,
      borderWidth: 1.5,
    });
    drawCenteredText(
      page,
      'PAID IN FULL',
      382 + 85.5,
      safeBottomY + 6,
      11.5,
      fontBold,
      PALETTE.emerald,
    );
  }

  drawRightAlignedText(
    page,
    'Thank You!',
    colX.end,
    safeBottomY - 48,
    24,
    fontBold,
    PALETTE.deepNavy,
  );

  return doc.save();
}

export async function generatePaymentReceiptPdf(params: {
  payment: PaymentRecord;
  clientName: string;
  invoiceNo?: string | null;
  invoiceOutstandingPaise?: number | null;
}): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const page = doc.addPage([595.28, 520]);
  const [fontRegular, fontBold, markImage] = await Promise.all([
    doc.embedFont(StandardFonts.Helvetica),
    doc.embedFont(StandardFonts.HelveticaBold),
    embedBrandImage(doc, 'bx-mark.png'),
  ]);

  drawCenteredWatermark(page, markImage, -42);
  drawWaveHeader({
    page,
    markImage,
    fontRegular,
    fontBold,
    title: 'RECEIPT',
    docNumber: params.payment.id.slice(0, 12).toUpperCase(),
    badgeText: params.payment.status.toUpperCase(),
    badgeColors: { bg: PALETTE.emeraldSoft, fg: PALETTE.emerald },
  });
  drawWaveFooter(page, fontRegular, fontBold);

  // Hero Amount Received Panel
  const heroY = 304;
  page.drawRectangle({
    x: 42,
    y: heroY,
    width: 511,
    height: 58,
    color: PALETTE.emeraldSoft,
    borderColor: PALETTE.emeraldBorder,
    borderWidth: 1,
  });
  page.drawText('AMOUNT RECEIVED', {
    x: 56,
    y: heroY + 39,
    size: 8.5,
    font: fontBold,
    color: PALETTE.emerald,
  });
  page.drawText(formatAsciiInr(params.payment.amountPaise), {
    x: 56,
    y: heroY + 13,
    size: 20,
    font: fontBold,
    color: PALETTE.ink,
  });
  drawRightAlignedText(
    page,
    `Paid on ${sanitizeWinAnsi(params.payment.paidAt)}`,
    539,
    heroY + 37,
    9.5,
    fontBold,
    PALETTE.ink,
  );
  drawRightAlignedText(
    page,
    `Mode: ${sanitizeWinAnsi(params.payment.mode.toUpperCase())}`,
    539,
    heroY + 18,
    8.5,
    fontBold,
    PALETTE.emerald,
  );

  // Structured Bordered Receipt Table
  const detailRows: Array<[string, string]> = [
    ['Receipt ID', params.payment.id],
    ['Received From', sanitizeWinAnsi(params.clientName)],
    ['Allocated Bill / Invoice', sanitizeWinAnsi(params.invoiceNo || 'Unallocated Advance')],
    ['Reference / UTR', sanitizeWinAnsi(params.payment.reference || 'Verified Record')],
    ['Receipt Status', sanitizeWinAnsi(params.payment.status.toUpperCase())],
  ];
  if (params.invoiceOutstandingPaise !== undefined && params.invoiceOutstandingPaise !== null) {
    detailRows.push([
      'Remaining Balance on Bill',
      params.invoiceOutstandingPaise === 0
        ? 'INR 0 (Paid in Full)'
        : formatAsciiInr(params.invoiceOutstandingPaise),
    ]);
  }

  let tableY = heroY - 16;
  const rowH = 24;
  detailRows.forEach(([label, value], idx) => {
    const rY = tableY - rowH;
    page.drawRectangle({
      x: 42,
      y: rY,
      width: 511,
      height: rowH,
      color: idx % 2 === 1 ? PALETTE.zebraBg : PALETTE.white,
      borderColor: PALETTE.gridBorder,
      borderWidth: 0.65,
    });
    page.drawText(label, { x: 54, y: rY + 8, size: 8.8, font: fontBold, color: PALETTE.muted });
    drawRightAlignedText(
      page,
      value.slice(0, 54),
      541,
      rY + 8,
      8.8,
      fontBold,
      PALETTE.ink,
    );
    tableY -= rowH;
  });

  drawRightAlignedText(page, 'Thank You!', 553, 66, 20, fontBold, PALETTE.deepNavy);

  return doc.save();
}
