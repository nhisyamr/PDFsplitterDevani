/**
 * Offline 3-Layer Context-Based PDF Autograph Splitter Engine (Browser / Pure JS)
 * Zero watermarks — uses PDF.js for layout inspection, pdf-lib for lossless splitting,
 * and fflate for ZIP packaging.
 */
(function (global) {
  "use strict";

  const NON_SIGNATURE_PREFIXES = [
    "kepada", "yth", "yang terhormat", "tembusan", "cc", "hal", "perihal",
    "lampiran", "lamp.", "dari", "untuk", "menindaklanjuti", "berdasarkan",
    "sesuai", "dengan ini", "sebagaimana", "apabila", "bahwa", "nomor", "no.",
    "pasal", "ayat", "bab ", "tentang", "menimbang", "mengingat", "memutuskan",
    "catatan", "keterangan", "lebih dari", "kurang dari", "perhitungan"
  ];

  const SIGNATORY_ROLE_RE = /\b(direktur(?:\s+utama|\s+keuangan|\s+operasional|\s+umum|\s+pemasaran|\s+sdm|\s+teknik)?|direksi|komisaris(?:\s+utama)?|presiden\s+direktur|president\s+director|vice\s+president|chief\s+\w+\s+officer|ceo|cfo|coo|cto|general\s+manager|manajer|manager|kepala(?:\s+(?:divisi|bagian|cabang|unit|seksi|biro|dinas|kantor|departemen|proyek|sekolah|sub))?|ketua(?:\s+umum)?|wakil\s+(?:ketua|direktur|kepala|presiden)|sekretaris(?:\s+jenderal|\s+perusahaan)?|bendahara|head\s+of|vp\s+|svp\s+|evp\s+|supervisor|koordinator|pimpinan|pengurus|notaris|kuasa\s+hukum|pemohon|penerima\s+kuasa|pemberi\s+kuasa|pihak\s+(?:pertama|kedua|ketiga)|saksi|pejabat\s+pembuat|plt\.|plh\.|a\.n\.|u\.b\.|hrd|human\s+resources|pt\.?\s+[A-Z]|cv\.?\s+[A-Z]|yayasan\s+[A-Z]|koperasi\s+[A-Z]|authorized\s+signatory|managing\s+director|branch\s+manager|department\s+head)\b/i;

  const STANDALONE_CLOSING_RE = /^(?:hormat\s+kami|hormat\s+saya|mengetahui|menyetujui|salam\s+hormat|best\s+regards|kind\s+regards|warm\s+regards|sincerely|yours\s+faithfully|yours\s+sincerely|approved\s+by|signed\s+by|acknowledged\s+by|disetujui\s+oleh|disahkan\s+oleh|diperiksa\s+oleh|diajukan\s+oleh|yang\s+bertanda\s+tangan|ttd|ditetapkan\s+di|dikeluarkan\s+di|dibuat\s+di)\b/i;

  const CLOSING_SENTENCE_RE = /^(?:demikian\b|atas\s+perhatian|terima\s+kasih\s+atas\s+perhatian|ditetapkan\s+di\b|dikeluarkan\s+di\b|dibuat\s+di\b|hormat\s+kami|hormat\s+saya|mengetahui|menyetujui|salam\s+hormat|best\s+regards|sincerely)/i;

  const DATE_LOCATION_RE = /(?:^|[,\s])(?:\d{1,2}\s+(?:januari|februari|maret|april|mei|juni|juli|agustus|september|oktober|november|desember|january|february|march|may|june|july|august|october|december|jan|feb|mar|apr|jun|jul|agu|ags|aug|sep|sept|okt|oct|nov|des|dec)\.?\s+\d{4}|\d{1,2}[/\-.]\d{1,2}[/\-.]\d{2,4}|\d{4}[/\-]\d{1,2}[/\-]\d{1,2})\b/i;

  const KEY_VALUE_RE = /^[A-Za-z0-9.\s]{2,32}\s*:\s*.+$/;
  const LIST_ITEM_RE = /^(?:\d{1,2}[.)]|[a-z][.)]|[-\u2022*\u2013])\s+/;
  const CONTINUATION_CLAUSE_RE = /^(?:pasal\s+\d+|ayat\s+\d+|\d{1,2}[.)]\s+|[b-z][.)]\s+|lanjutan\b|continued\b|lebih\s+dari\b|kurang\s+dari\b|apabila\b|selain\s+itu\b|berdasarkan\b)/i;
  const TITLE_KEYWORDS_RE = /^(?:surat\s+(?:keputusan|tugas|edaran|perintah|keterangan|kuasa|perjanjian|peringatan|pengantar|permohonan|undangan|pemberitahuan|rekomendasi|pernyataan)|keputusan\s+direksi|keputusan\s+direktur|perjanjian\s+\w+|memorandum|memo\s+internal|berita\s+acara|pengumuman|undangan|nota\s+dinas|instruksi\s+direksi|rincian\s+penawaran|metode\s*[&]\s*strategi|mapping\s+placement|daftar\s+hadir|proposal\s+penawaran|penawaran\s+harga|lampiran\s+[ivx0-9]+)\b/i;
  const LETTERHEAD_START_RE = /^(?:pt\.?\s+|cv\.?\s+|yayasan\s+|koperasi\s+|perseroan\s+|nomor\s*:|no\.?\s*:|perihal\s*:|hal\s*:)/i;
  const LETTERHEAD_SKIP_RE = /^(?:pt\.?\s+|cv\.?\s+|jalan\s+|jl\.?\s+|telp\.?|telepon|fax\.?|email|e-mail|website|www\.|http|kode\s+pos|jakarta|bandung|surabaya|medan|semarang|yogyakarta|makassar|denpasar|nomor\s*:|no\.?\s*:|lampiran\s*:|lamp\.?\s*:|tanggal\s*:|kepada|yth\.?|di\s+tempat|hormat\s+kami|mengetahui|direktur\s+utama)/i;

  const SLASH_CODE_LIST_RE = /(?:[A-Za-z0-9]{1,8}\/){2,}[A-Za-z0-9]{1,8}/;
  const REFERENCE_NUMBER_RE = /^[:\-\s]*(?:\d{1,6}\s*[/\-]\s*[A-Za-z0-9.\-/]+|\d+(?:[.\-/]\d+)*)$/;
  const PERIHAL_RE = /^(?:perihal|hal|subject)\s*[:-]\s*(.+)$/i;
  const NOMOR_RE = /^(?:nomor|no\.?)\s*[:-]\s*(.+)$/i;
  const TENTANG_RE = /^tentang\s*[:-]?\s*(.*)$/i;
  const UNDERSCORE_SLOT_RE = /^(?:[([ ]*[_.-]{5,}[)\]]?)$/;
  const INVALID_FILENAME_RE = /[<>:"/\\|?*\x00-\x1f]/g;

  function normalizeSpaces(str) {
    return String(str || "").replace(/\s+/g, " ").trim();
  }

  function escapeRegExp(str) {
    return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }

  function buildMarkerRegex(marker) {
    const tokens = String(marker || "").trim().split(/\s+/).filter(Boolean).map(escapeRegExp);
    if (!tokens.length) return /\bdirektur\s+utama\b/i;
    return new RegExp("\\b" + tokens.join("\\s+") + "\\b", "i");
  }

  function isMostlyUppercase(text) {
    let letters = 0;
    let upper = 0;
    for (const ch of text) {
      if (/[A-Za-z]/.test(ch)) {
        letters++;
        if (ch === ch.toUpperCase()) upper++;
      }
    }
    return letters >= 5 && upper / letters >= 0.8;
  }

  function sanitizeFilenamePart(text, maxLen = 100, maxWords = 0) {
    let cleaned = String(text || "").replace(INVALID_FILENAME_RE, " ");
    if (maxWords > 0) {
      const parts = cleaned
        .split(/[\s_]+/)
        .map((w) => w.replace(/^[._\-\s]+|[._\-\s]+$/g, ""))
        .filter(Boolean)
        .slice(0, maxWords);
      cleaned = parts.join("_");
    } else {
      cleaned = cleaned.trim().replace(/\s+/g, "_");
    }
    cleaned = cleaned.replace(/_+/g, "_").replace(/^[._\-\s]+|[._\-\s]+$/g, "");
    if (cleaned.length > maxLen) {
      cleaned = cleaned.slice(0, maxLen).replace(/[._\-\s]+$/g, "");
    }
    return cleaned || "Untitled";
  }

  function buildOutputFilename(index, totalSegments, headline, letterNumber, options) {
    const pad = Math.max(2, String(Math.max(totalSegments, 1)).length);
    const seq = String(index).padStart(pad, "0");
    const safeHeadline = sanitizeFilenamePart(headline, 100, options.maxHeadlineWords);
    const safeNomor = letterNumber ? sanitizeFilenamePart(letterNumber, 40, 0) : "";

    let base;
    if (options.namingFormat === "nomor_headline" && safeNomor) {
      base = `${safeNomor}_${safeHeadline}`;
    } else if (options.namingFormat === "seq_nomor_headline" && safeNomor) {
      base = `${seq}_${safeNomor}_${safeHeadline}`;
    } else {
      base = `${seq}_${safeHeadline}`;
    }
    return `${base}.pdf`;
  }

  function rebuildIndicesAndFilenames(segments, options) {
    const used = new Map();
    segments.forEach((seg, i) => {
      seg.index = i + 1;
      let fname = buildOutputFilename(seg.index, segments.length, seg.headline, seg.letterNumber, options);
      const key = fname.toLowerCase();
      if (used.has(key)) {
        const count = used.get(key) + 1;
        used.set(key, count);
        const stem = fname.replace(/\.pdf$/i, "");
        fname = `${stem}_${count}.pdf`;
      } else {
        used.set(key, 1);
      }
      seg.proposedFilename = fname;
    });
  }

  function groupItemsIntoLines(items) {
    items.sort((a, b) => a.bottomY - b.bottomY || a.left - b.left);

    const rows = [];
    for (const item of items) {
      let targetRow = null;
      for (let r = rows.length - 1; r >= 0; r--) {
        const ref = rows[r][0];
        const baselineClose = Math.abs(item.bottomY - ref.bottomY) <= Math.max(5.0, ref.fontSize * 0.55);
        const verticallyOverlaps = item.topY <= ref.bottomY + 2.0 && item.bottomY >= ref.topY - 2.0;
        if (baselineClose || verticallyOverlaps) {
          targetRow = rows[r];
          break;
        }
      }
      if (!targetRow) {
        targetRow = [];
        rows.push(targetRow);
      }
      targetRow.push(item);
    }

    const lines = [];
    for (const row of rows) {
      row.sort((a, b) => a.left - b.left);
      let group = [];
      for (const item of row) {
        if (!group.length) {
          group.push(item);
          continue;
        }
        const last = group[group.length - 1];
        const xGap = item.left - last.right;
        if (xGap >= -6.0 && xGap <= 75.0) {
          group.push(item);
        } else {
          lines.push(buildLine(group));
          group = [item];
        }
      }
      if (group.length) lines.push(buildLine(group));
    }

    lines.sort((a, b) => a.topY - b.topY || a.left - b.left);
    return lines;
  }

  async function createLocalOcrWorker(ocrLang) {
    if (!global.Tesseract || typeof global.Tesseract.createWorker !== "function") {
      throw new Error("Local Tesseract.js library not loaded.");
    }
    if (global.location && global.location.protocol === "file:") {
      throw new Error("Local WASM OCR requires http://localhost — launch via start_web_app.bat.");
    }
    const baseOcrUrl = new URL("vendor/ocr/", global.location.href).href;
    return await global.Tesseract.createWorker(ocrLang || "ind+eng", 1, {
      workerPath: baseOcrUrl + "worker.min.js",
      corePath: baseOcrUrl,
      langPath: baseOcrUrl,
      workerBlobURL: false,
      gzip: true
    });
  }

  async function runLocalOcrOnPage(pdfPage, ocrWorker, renderScale = 2.0) {
    const viewport = pdfPage.getViewport({ scale: renderScale });
    const canvas = global.document.createElement("canvas");
    canvas.width = Math.max(1, Math.ceil(viewport.width));
    canvas.height = Math.max(1, Math.ceil(viewport.height));
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    await pdfPage.render({ canvasContext: ctx, viewport }).promise;
    const result = await ocrWorker.recognize(canvas);
    const words = (result && result.data && result.data.words) || [];

    const items = [];
    for (const w of words) {
      const txt = normalizeSpaces(w.text || "");
      if (!txt) continue;
      if (typeof w.confidence === "number" && w.confidence < 25) continue;
      const bb = w.bbox;
      if (!bb) continue;
      const left = bb.x0 / renderScale;
      const right = bb.x1 / renderScale;
      const topY = bb.y0 / renderScale;
      const bottomY = bb.y1 / renderScale;
      const fontSize = Math.max(8, (bottomY - topY) * 0.85);
      items.push({
        text: txt,
        left,
        right,
        topY,
        bottomY,
        fontSize,
        isBold: false
      });
    }

    // Release canvas backing memory immediately
    canvas.width = 0;
    canvas.height = 0;
    return groupItemsIntoLines(items);
  }

  // Extract visual layout (lines + approximate image/stroke geometry via PDF.js)
  async function extractPageLayout(pdfPage, pageNumber) {
    const viewport = pdfPage.getViewport({ scale: 1.0 });
    const w = viewport.width;
    const h = viewport.height;
    const textContent = await pdfPage.getTextContent();
    const styles = textContent.styles || {};

    const items = [];
    for (const item of textContent.items || []) {
      const str = String(item.str || "");
      if (!str.trim()) continue;
      const tr = item.transform || [1, 0, 0, 1, 0, 0];
      const fontSize = Math.hypot(tr[0], tr[1]) || Math.abs(tr[3]) || 10;
      const left = tr[4];
      const baselinePdfY = tr[5];
      const topY = h - (baselinePdfY + fontSize * 0.85);
      const bottomY = h - (baselinePdfY - fontSize * 0.15);
      const width = item.width > 0 ? item.width : str.length * fontSize * 0.5;
      const fontStyle = styles[item.fontName] || {};
      const fontFamily = `${item.fontName || ""} ${fontStyle.fontFamily || ""}`.toLowerCase();
      const isBold = fontFamily.includes("bold") || fontFamily.includes("black") || fontFamily.includes("heavy");

      items.push({
        text: str,
        left,
        right: left + width,
        topY,
        bottomY,
        fontSize,
        isBold
      });
    }

    const lines = groupItemsIntoLines(items);

    // Lightweight operator-list scan for embedded signature images & horizontal vector strokes
    const visualCues = [];
    const vectorPaths = [];
    try {
      const opList = await pdfPage.getOperatorList();
      const OPS = global.pdfjsLib.OPS;
      const ctmStack = [];
      let ctm = [1, 0, 0, 1, 0, 0];

      const multiply = (m1, m2) => [
        m1[0] * m2[0] + m1[2] * m2[1],
        m1[1] * m2[0] + m1[3] * m2[1],
        m1[0] * m2[2] + m1[2] * m2[3],
        m1[1] * m2[2] + m1[3] * m2[3],
        m1[0] * m2[4] + m1[2] * m2[5] + m1[4],
        m1[1] * m2[4] + m1[3] * m2[5] + m1[5]
      ];
      const applyPt = (m, x, y) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];

      for (let i = 0; i < opList.fnArray.length; i++) {
        const fn = opList.fnArray[i];
        const args = opList.argsArray[i];
        if (fn === OPS.save) {
          ctmStack.push(ctm.slice());
        } else if (fn === OPS.restore) {
          if (ctmStack.length) ctm = ctmStack.pop();
        } else if (fn === OPS.transform) {
          ctm = multiply(ctm, args);
        } else if (fn === OPS.paintImageXObject || fn === OPS.paintInlineImageXObject) {
          const p0 = applyPt(ctm, 0, 0);
          const p1 = applyPt(ctm, 1, 1);
          const left = Math.min(p0[0], p1[0]);
          const right = Math.max(p0[0], p1[0]);
          const pdfTop = Math.max(p0[1], p1[1]);
          const pdfBot = Math.min(p0[1], p1[1]);
          const imgW = right - left;
          const imgH = pdfTop - pdfBot;
          if (imgW >= 20 && imgW <= w * 0.55 && imgH >= 14 && imgH <= h * 0.35) {
            visualCues.push({
              left,
              right,
              topY: h - pdfTop,
              bottomY: h - pdfBot,
              isImage: true,
              isMaskedRepeating: false
            });
          }
        } else if (fn === OPS.constructPath && Array.isArray(args) && args.length >= 2) {
          const coords = args[1] || [];
          if (coords.length >= 4) {
            let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
            for (let k = 0; k + 1 < coords.length; k += 2) {
              const pt = applyPt(ctm, coords[k], coords[k + 1]);
              if (pt[0] < minX) minX = pt[0];
              if (pt[0] > maxX) maxX = pt[0];
              if (pt[1] < minY) minY = pt[1];
              if (pt[1] > maxY) maxY = pt[1];
            }
            const rw = maxX - minX;
            const rh = maxY - minY;
            if (rw >= 35 && rw <= w * 0.45 && rh <= 60) {
              vectorPaths.push({
                left: minX,
                right: maxX,
                topY: h - maxY,
                bottomY: h - minY,
                isImage: false
              });
            }
          }
        }
      }
    } catch (_) {
      // Operator list is optional enhancement; text layout still works cleanly
    }

    return { pageNumber, width: w, height: h, lines, visualCues, vectorPaths };
  }

  function buildLine(group) {
    let text = "";
    let left = Infinity, right = -Infinity, topY = Infinity, bottomY = -Infinity;
    let fontSize = 0, isBold = false;
    for (let i = 0; i < group.length; i++) {
      const g = group[i];
      if (i > 0) {
        const prev = group[i - 1];
        const gap = g.left - prev.right;
        if (gap > Math.max(2.0, g.fontSize * 0.24) && !text.endsWith(" ") && !g.text.startsWith(" ")) {
          text += " ";
        }
      }
      text += g.text;
      if (g.left < left) left = g.left;
      if (g.right > right) right = g.right;
      if (g.topY < topY) topY = g.topY;
      if (g.bottomY > bottomY) bottomY = g.bottomY;
      if (g.fontSize > fontSize) fontSize = g.fontSize;
      if (g.isBold) isBold = true;
    }
    return {
      text: normalizeSpaces(text),
      left,
      right,
      topY,
      bottomY,
      fontSize,
      isBold,
      isMaskedHeaderFooter: false
    };
  }

  // Stage 0: Repeating header/footer margin masking (12% top / 12% bottom, >= 60% for 3+ pages)
  function maskRepeatingHeadersAndFooters(layouts) {
    if (layouts.length < 2) return;
    const topCounts = new Map();
    const botCounts = new Map();
    for (const page of layouts) {
      const seenTop = new Set();
      const seenBot = new Set();
      for (const line of page.lines) {
        const norm = line.text.replace(/\d+/g, "#").trim().toLowerCase();
        if (norm.length < 3) continue;
        if (line.bottomY < page.height * 0.12) {
          if (!seenTop.has(norm)) {
            seenTop.add(norm);
            topCounts.set(norm, (topCounts.get(norm) || 0) + 1);
          }
        } else if (line.topY > page.height * 0.88) {
          if (!seenBot.has(norm)) {
            seenBot.add(norm);
            botCounts.set(norm, (botCounts.get(norm) || 0) + 1);
          }
        }
      }
    }
    const threshold = layouts.length >= 3 ? Math.ceil(layouts.length * 0.6) : 2;
    for (const page of layouts) {
      for (const line of page.lines) {
        const norm = line.text.replace(/\d+/g, "#").trim().toLowerCase();
        if (line.bottomY < page.height * 0.12 && (topCounts.get(norm) || 0) >= threshold) {
          line.isMaskedHeaderFooter = true;
        } else if (line.topY > page.height * 0.88 && (botCounts.get(norm) || 0) >= threshold) {
          line.isMaskedHeaderFooter = true;
        }
      }
    }
  }

  function maskRepeatingImages(layouts) {
    if (layouts.length < 2) return;
    const counts = new Map();
    const makeKey = (img) =>
      `${Math.round(img.left / 8)}_${Math.round(img.topY / 8)}_${Math.round((img.right - img.left) / 8)}_${Math.round((img.bottomY - img.topY) / 8)}`;
    for (const page of layouts) {
      const seen = new Set();
      for (const img of page.visualCues) {
        const k = makeKey(img);
        if (!seen.has(k)) {
          seen.add(k);
          counts.set(k, (counts.get(k) || 0) + 1);
        }
      }
    }
    const threshold = Math.max(2, Math.ceil(layouts.length * 0.35));
    for (const page of layouts) {
      for (const img of page.visualCues) {
        if ((counts.get(makeKey(img)) || 0) >= threshold) {
          img.isMaskedRepeating = true;
        }
      }
    }
  }

  function isExcludedAsNonSignature(activeLines, idx, pageHeight) {
    const line = activeLines[idx];
    const text = line.text;
    if (KEY_VALUE_RE.test(text)) return true;
    if (text.length < 3 || text.length > 68 || LIST_ITEM_RE.test(text)) return true;
    if (text.split(/\s+/).length > 12) return true;
    if (/^[a-z]/.test(text)) return true;
    if (/,\s+[a-z]/.test(text)) return true;
    if (/^[([\s]*[a-z]/.test(text)) return true;
    if (/\)\.$|[;?]$/.test(text)) return true;
    if (SLASH_CODE_LIST_RE.test(text)) return true;
    if (text.endsWith(".") && text.split(/\s+/).length >= 5) return true;

    const lowered = text.toLowerCase().replace(/^[-*\u2022\s]+/, "");
    if (NON_SIGNATURE_PREFIXES.some((p) => lowered.startsWith(p))) return true;

    if (idx > 0) {
      const prev = activeLines[idx - 1];
      const prevLow = prev.text.toLowerCase();
      const prevGap = line.topY - prev.bottomY;
      if (
        prevGap < 30 &&
        line.topY < pageHeight * 0.55 &&
        (prevLow.startsWith("kepada") || prevLow.startsWith("yth") || prevLow.startsWith("yang terhormat") || prevLow.startsWith("tembusan"))
      ) {
        return true;
      }
    }
    return false;
  }

  function looksLikePrintedName(text) {
    if (!text || !text.trim()) return false;
    const t = text.replace(/^[\(\[\_\s]+|[\)\]\_\s]+$/g, "");
    if (t.length < 3 || t.length > 55) return false;
    if (/^[a-z]/.test(t)) return false;
    if (LIST_ITEM_RE.test(t) || KEY_VALUE_RE.test(t) || SLASH_CODE_LIST_RE.test(t)) return false;
    if (DATE_LOCATION_RE.test(t)) return false;
    if (/\)\.$|;$/.test(t)) return false;
    const low = t.toLowerCase();
    if (NON_SIGNATURE_PREFIXES.some((p) => low.startsWith(p))) return false;
    if (low.startsWith("demikian") || low.startsWith("hormat")) return false;
    const letters = (t.match(/[A-Za-z]/g) || []).length;
    const words = t.split(/\s+/).filter(Boolean).length;
    return letters >= 3 && words <= 7;
  }

  function isInsideDenseTableOrDiagram(page, topY, bottomY) {
    let nearby = 0;
    for (const p of page.vectorPaths) {
      if (p.topY >= topY - 40 && p.bottomY <= bottomY + 120) nearby++;
    }
    return nearby >= 8;
  }

  function evaluateCandidateAt(page, activeLines, anchorIdx, isCustomMarker) {
    const anchor = activeLines[anchorIdx];
    const anchorIsRoleOrOrg = isCustomMarker || SIGNATORY_ROLE_RE.test(anchor.text);
    const anchorIsClosing = STANDALONE_CLOSING_RE.test(anchor.text);
    const anchorIsName = !anchorIsRoleOrOrg && !anchorIsClosing && looksLikePrintedName(anchor.text);

    let hasVerticalGap = false;
    let verticalGapPt = 0;
    let hasSignatureImage = false;
    let hasSignatureStroke = false;
    let roleBelowName = false;
    let detectedRoleBelow = "";
    let printedNameFound = "";
    let signatureEndY = anchor.bottomY;
    const anchorCenter = (anchor.left + anchor.right) / 2;

    for (let j = anchorIdx + 1; j < activeLines.length; j++) {
      const below = activeLines[j];
      const yGap = below.topY - anchor.bottomY;
      if (yGap < 0) continue;
      if (yGap > 210) break;

      const belowCenter = (below.left + below.right) / 2;
      const tightLeftAlign = Math.abs(below.left - anchor.left) <= page.width * 0.12;
      const centerAlign = Math.abs(belowCenter - anchorCenter) <= page.width * 0.1;
      if (!tightLeftAlign && !centerAlign) continue;

      if (UNDERSCORE_SLOT_RE.test(below.text)) {
        hasVerticalGap = true;
        verticalGapPt = Math.max(verticalGapPt, yGap);
        signatureEndY = Math.max(signatureEndY, below.bottomY);
        continue;
      }

      if (yGap >= 26 && looksLikePrintedName(below.text)) {
        hasVerticalGap = true;
        verticalGapPt = yGap;
        printedNameFound = below.text;
        signatureEndY = Math.max(signatureEndY, below.bottomY);

        for (let m = j + 1; m < Math.min(j + 3, activeLines.length); m++) {
          const sub = activeLines[m];
          const subCenter = (sub.left + sub.right) / 2;
          const subSameCol =
            Math.abs(sub.left - below.left) <= page.width * 0.12 ||
            Math.abs(subCenter - belowCenter) <= page.width * 0.1;
          if (!subSameCol) continue;
          if (sub.topY - signatureEndY <= 20 && sub.text.length <= 55 && !LIST_ITEM_RE.test(sub.text)) {
            signatureEndY = Math.max(signatureEndY, sub.bottomY);
            if (SIGNATORY_ROLE_RE.test(sub.text)) {
              roleBelowName = true;
              detectedRoleBelow = sub.text;
            }
          } else {
            break;
          }
        }
        break;
      }
      if (yGap < 26 && below.text.length > 55) break;
    }

    for (const img of page.visualCues) {
      if (img.isMaskedRepeating) continue;
      const horizMatch = img.left <= anchor.right + 70 && img.right >= anchor.left - 70;
      if (!horizMatch) continue;
      const belowAnchor = img.topY >= anchor.bottomY - 12 && img.topY <= anchor.bottomY + 130;
      const abovePrintedName = anchorIsName && img.bottomY <= anchor.topY + 15 && img.bottomY >= anchor.topY - 130;
      if (belowAnchor || abovePrintedName) {
        hasSignatureImage = true;
        if (belowAnchor) signatureEndY = Math.max(signatureEndY, img.bottomY);
      }
    }

    if (!isInsideDenseTableOrDiagram(page, anchor.topY, signatureEndY)) {
      for (const vp of page.vectorPaths) {
        const vh = vp.bottomY - vp.topY;
        const horizMatch = vp.left <= anchor.right + 50 && vp.right >= anchor.left - 50;
        const belowAnchor = vp.topY >= anchor.bottomY + 14 && vp.topY <= anchor.bottomY + 130;
        const underPrintedName = anchorIsName && vh <= 4 && vp.topY >= anchor.bottomY - 3 && vp.topY <= anchor.bottomY + 8;
        if (horizMatch && (belowAnchor || underPrintedName)) {
          hasSignatureStroke = true;
          break;
        }
      }
    }

    let hasDateLocation = false;
    for (let k = anchorIdx - 1; k >= 0; k--) {
      const above = activeLines[k];
      if (anchor.topY - above.bottomY > 190) break;
      if (above.text.length <= 58 && DATE_LOCATION_RE.test(above.text)) {
        hasDateLocation = true;
        break;
      }
    }

    let hasClosingContext = anchorIsClosing;
    if (!hasClosingContext) {
      for (let k = anchorIdx - 1; k >= 0; k--) {
        const above = activeLines[k];
        if (anchor.topY - above.bottomY > 240) break;
        if ((STANDALONE_CLOSING_RE.test(above.text) && above.text.length <= 55) || CLOSING_SENTENCE_RE.test(above.text)) {
          hasClosingContext = true;
          break;
        }
      }
    }

    const hasRoleOrOrg = anchorIsRoleOrOrg || roleBelowName;
    const isTerminalPosition = anchor.topY >= page.height * 0.32 || activeLines.length <= 12;

    let label = anchor.text;
    if (!anchorIsRoleOrOrg && roleBelowName && detectedRoleBelow) label = detectedRoleBelow;
    else if (!anchorIsRoleOrOrg && !anchorIsName && printedNameFound) label = `${anchor.text} / ${printedNameFound}`;

    let score = 0;
    if (hasRoleOrOrg) score += 2;
    if (hasVerticalGap) score += 3;
    if (verticalGapPt >= 40) score += 1;
    if (hasSignatureImage) score += 3;
    if (hasSignatureStroke) score += 1;
    if (hasDateLocation) score += 2;
    if (hasClosingContext) score += 2;
    if (isTerminalPosition) score += 1;

    let normConf = 0;
    if (hasRoleOrOrg || anchorIsClosing) normConf += 0.25;
    if (hasVerticalGap) normConf += verticalGapPt >= 40 ? 0.35 : 0.2;
    if (hasSignatureImage) normConf += 0.3;
    else if (hasSignatureStroke) normConf += 0.15;
    if (hasDateLocation) normConf += 0.2;
    if (hasClosingContext) normConf += 0.15;
    if (isTerminalPosition) normConf += 0.05;
    normConf = Math.min(normConf, 1.0);

    return {
      anchorIdx,
      anchor,
      detectedLabel: label,
      sectionTopY: anchor.topY,
      sectionBottomY: signatureEndY,
      verticalGapPt,
      anchorIsRoleOrOrg,
      anchorIsClosing,
      hasRoleOrOrg,
      hasVerticalGap,
      hasSignatureImage,
      hasSignatureStroke,
      hasDateLocation,
      hasClosingContext,
      isTerminalPosition,
      score,
      normalizedConfidence: normConf
    };
  }

  function hasTrailingBodyBelow(activeLines, sectionBottomY) {
    let trailingProseLines = 0;
    let trailingChars = 0;
    for (const line of activeLines) {
      if (line.topY <= sectionBottomY + 8) continue;
      const low = line.text.toLowerCase();
      if (low.startsWith("tembusan") || low.startsWith("cc:") || low.startsWith("nip") || low.startsWith("nik") || low.startsWith("paraf")) {
        continue;
      }
      trailingChars += line.text.length;
      if (trailingChars > 40) return true;
      if (line.text.length <= 24) continue;
      if (line.text.length > 72 || CONTINUATION_CLAUSE_RE.test(line.text) || LIST_ITEM_RE.test(line.text)) return true;
      trailingProseLines++;
      if (trailingProseLines >= 2) return true;
    }
    return false;
  }

  function isSpilloverSignaturePage(nextPage) {
    const lines = nextPage.lines.filter((l) => !l.isMaskedHeaderFooter);
    if (!lines.length || lines.length > 12) return false;
    for (const l of lines.slice(0, 4)) {
      if (
        TITLE_KEYWORDS_RE.test(l.text) ||
        LETTERHEAD_START_RE.test(l.text) ||
        l.fontSize >= 13 ||
        (isMostlyUppercase(l.text) && !SIGNATORY_ROLE_RE.test(l.text))
      ) {
        return false;
      }
    }
    if (lines.some((l) => l.text.length > 72)) return false;
    return lines.some((l) => SIGNATORY_ROLE_RE.test(l.text) || STANDALONE_CLOSING_RE.test(l.text));
  }

  function inspectNextPageStart(currentPage, nextPage) {
    let looksContinuation = false;
    let looksNewDoc = false;
    const topLines = nextPage.lines.filter((l) => !l.isMaskedHeaderFooter).slice(0, 5);
    if (!topLines.length) return { looksContinuation, looksNewDoc };

    const first = topLines[0];
    const firstLineContinuation =
      /^[a-z]/.test(first.text) ||
      CONTINUATION_CLAUSE_RE.test(first.text) ||
      (KEY_VALUE_RE.test(first.text) && !LETTERHEAD_START_RE.test(first.text));

    for (const l of topLines) {
      if (TITLE_KEYWORDS_RE.test(l.text) || LETTERHEAD_START_RE.test(l.text)) {
        looksNewDoc = true;
        break;
      }
      if (KEY_VALUE_RE.test(l.text) || CONTINUATION_CLAUSE_RE.test(l.text) || LIST_ITEM_RE.test(l.text)) continue;

      const center = (l.left + l.right) / 2;
      const isCentered = Math.abs(center - nextPage.width / 2) < nextPage.width * 0.14;
      const isAllCaps = isMostlyUppercase(l.text) && l.text.length <= 80;
      const isLarge = l.fontSize >= 13 && (l.isBold || isCentered) && l.text.length <= 75;
      if (isAllCaps || isLarge || (isCentered && l.isBold && l.text.length <= 65 && !l.text.endsWith("."))) {
        looksNewDoc = true;
        break;
      }
    }

    if (!looksNewDoc && firstLineContinuation) looksContinuation = true;

    if (!looksNewDoc && !looksContinuation && currentPage) {
      const curCols = [...new Set(currentPage.lines.filter((l) => !l.isMaskedHeaderFooter && l.topY > currentPage.height * 0.45).map((l) => Math.round(l.left / 12)))];
      const nextCols = [...new Set(topLines.map((l) => Math.round(l.left / 12)))];
      if (nextCols.length >= 2 && curCols.length >= 2) {
        const shared = nextCols.filter((c) => curCols.includes(c)).length;
        if (shared >= 2) looksContinuation = true;
      }
    }
    return { looksContinuation, looksNewDoc };
  }

  function shortLabel(s) {
    const clean = String(s || "Signatory").replace(/^[\s,:;]+|[\s,:;]+$/g, "");
    return clean.length > 26 ? `${clean.slice(0, 26).trimEnd()}...` : clean;
  }

  function evaluatePageAutograph(page, nextPage, customMarkerRe, options) {
    const activeLines = page.lines.filter((l) => !l.isMaskedHeaderFooter);
    if (!activeLines.length) return { confirmed: false, summary: "" };

    const isAuto = !customMarkerRe;
    const validCandidates = [];

    for (let i = activeLines.length - 1; i >= 0; i--) {
      const line = activeLines[i];
      if (!isAuto) {
        if (!customMarkerRe.test(line.text)) continue;
        if (!options.strictMultiSignal) {
          return { confirmed: true, summary: `Match[${shortLabel(line.text)}]` };
        }
      } else {
        if (DATE_LOCATION_RE.test(line.text) && !STANDALONE_CLOSING_RE.test(line.text) && !SIGNATORY_ROLE_RE.test(line.text)) {
          continue;
        }
      }

      if (isExcludedAsNonSignature(activeLines, i, page.height)) continue;
      const cand = evaluateCandidateAt(page, activeLines, i, !isAuto);

      let passes = false;
      if (isAuto) {
        const ruleA = cand.hasRoleOrOrg && cand.hasVerticalGap && cand.isTerminalPosition && !isInsideDenseTableOrDiagram(page, cand.sectionTopY, cand.sectionBottomY);
        const ruleB = cand.anchorIsClosing && cand.hasVerticalGap && cand.isTerminalPosition && (cand.hasDateLocation || cand.hasRoleOrOrg);
        const ruleC = cand.hasSignatureImage && cand.isTerminalPosition && ((cand.hasDateLocation && cand.hasClosingContext) || (cand.hasRoleOrOrg && (cand.hasDateLocation || cand.hasClosingContext)));
        const ruleD = cand.hasRoleOrOrg && cand.hasDateLocation && cand.hasClosingContext && cand.isTerminalPosition;
        const ruleE = looksLikePrintedName(cand.anchor.text) && cand.hasSignatureStroke && cand.hasDateLocation && cand.hasClosingContext && cand.isTerminalPosition;
        passes = ruleA || ruleB || ruleC || ruleD || ruleE;
      } else {
        const hasSlot = cand.hasVerticalGap || cand.hasSignatureImage;
        passes = (hasSlot && cand.isTerminalPosition) || (cand.hasDateLocation && cand.hasClosingContext && cand.isTerminalPosition);
      }

      if (passes) validCandidates.push(cand);
    }

    if (!validCandidates.length) return { confirmed: false, summary: "" };

    const maxBottomY = Math.max(...validCandidates.map((c) => c.sectionBottomY));
    const closingGroup = validCandidates
      .filter((c) => maxBottomY - c.sectionTopY <= 260)
      .sort((a, b) => b.score - a.score || b.sectionBottomY - a.sectionBottomY);

    const groupBottomY = Math.max(...closingGroup.map((c) => c.sectionBottomY));
    if (hasTrailingBodyBelow(activeLines, groupBottomY)) {
      return { confirmed: false, summary: "Rejected: trailing body" };
    }

    const best = closingGroup[0];
    let nextLooksNewDoc = false;
    let warnNoNextHeadline = false;

    if (nextPage) {
      if (isSpilloverSignaturePage(nextPage)) {
        return { confirmed: false, summary: "Held: spillover signature page" };
      }
      const l3 = inspectNextPageStart(page, nextPage);
      nextLooksNewDoc = l3.looksNewDoc;
      if (l3.looksContinuation && !l3.looksNewDoc) {
        return { confirmed: false, summary: "Rollback L3: continuation" };
      }
      if (!l3.looksNewDoc && !l3.looksContinuation) {
        if (best.normalizedConfidence >= 0.85) {
          warnNoNextHeadline = true;
        } else {
          return { confirmed: false, summary: "Rollback L3: ambiguous" };
        }
      }
    }

    const signals = [];
    if (closingGroup.length > 1) {
      signals.push(`Auto[${shortLabel(best.detectedLabel)} +${closingGroup.length - 1}]`);
    } else {
      signals.push(`${isAuto ? "Auto" : "Marker"}[${shortLabel(best.detectedLabel)}]`);
    }
    if (best.hasVerticalGap) signals.push(best.verticalGapPt > 0 ? `Gap(${Math.round(best.verticalGapPt)}pt)` : "Gap");
    if (best.hasSignatureImage || best.hasSignatureStroke) signals.push("VisualSlot");
    if (best.hasDateLocation) signals.push("Date/Loc");
    if (best.hasClosingContext) signals.push("Closing");
    if (nextLooksNewDoc) signals.push("NextDoc");
    if (warnNoNextHeadline) signals.push("Warn:NoHeadline");

    return { confirmed: true, summary: signals.join(" + ") };
  }

  function isUnusableHeadline(text) {
    const t = String(text || "").replace(/^[:\-\s]+|[:\-\s]+$/g, "");
    if (t.length < 3) return true;
    if (REFERENCE_NUMBER_RE.test(t)) return true;
    if (DATE_LOCATION_RE.test(t) && t.length <= 45) return true;
    if (LETTERHEAD_SKIP_RE.test(t)) return true;
    return false;
  }

  function extractHeadlineAndNumber(firstPage) {
    let headline = "";
    let letterNumber = "";
    const lines = firstPage.lines.filter((l) => !l.isMaskedHeaderFooter);
    const texts = lines.map((l) => l.text);

    // 1. Extract letter number (Nomor / No., or standalone reference code next to it)
    for (let i = 0; i < Math.min(25, texts.length); i++) {
      const m = NOMOR_RE.exec(texts[i]);
      if (m && m[1].trim()) {
        letterNumber = m[1].replace(/^[\s:-]+|[\s:-]+$/g, "");
        break;
      }
      if (/^(?:nomor|no\.?)$/i.test(texts[i]) && i + 1 < texts.length) {
        const nextVal = texts[i + 1].replace(/^[\s:-]+|[\s:-]+$/g, "");
        if (nextVal) {
          letterNumber = nextVal;
          break;
        }
      }
    }

    // 2. Priority 1: Formal document title at top of page (e.g. "SURAT PERNYATAAN KESANGGUPAN ...")
    for (let i = 0; i < Math.min(20, lines.length); i++) {
      const t = texts[i];
      if (lines[i].topY > firstPage.height * 0.45) continue;
      if (TITLE_KEYWORDS_RE.test(t)) {
        headline = t;
        for (let j = i + 1; j < Math.min(i + 6, texts.length); j++) {
          const tm = TENTANG_RE.exec(texts[j]);
          if (tm) {
            let about = tm[1].trim();
            if (!about && j + 1 < texts.length) about = texts[j + 1].trim();
            if (about && !isUnusableHeadline(about)) headline = `${headline} ${about}`;
            break;
          }
        }
        break;
      }
    }

    // 3. Priority 2: Prominent centered / ALL-CAPS heading in upper 35% of page
    if (!headline) {
      let bestTop = null;
      let bestTopScore = -1;
      for (const l of lines) {
        if (l.topY > firstPage.height * 0.35) continue;
        if (l.text.length < 5 || l.text.length > 100) continue;
        if (isUnusableHeadline(l.text) || KEY_VALUE_RE.test(l.text)) continue;
        const center = (l.left + l.right) / 2;
        const isCentered = Math.abs(center - firstPage.width / 2) < firstPage.width * 0.16;
        const allCaps = isMostlyUppercase(l.text);
        if (isCentered && (allCaps || l.isBold || l.fontSize >= 12)) {
          const sc = l.fontSize + (l.isBold ? 3 : 0) + (allCaps ? 3 : 0);
          if (sc > bestTopScore) {
            bestTopScore = sc;
            bestTop = l;
          }
        }
      }
      if (bestTop) headline = bestTop.text;
    }

    // 4. Priority 3: Explicit Perihal / Hal / Subject line
    if (!headline) {
      for (let i = 0; i < Math.min(30, texts.length); i++) {
        const m = PERIHAL_RE.exec(texts[i]);
        if (m) {
          let cand = m[1].replace(/^[\s:-]+|[\s:-]+$/g, "");
          if ((!cand || isUnusableHeadline(cand)) && i + 1 < texts.length) {
            cand = texts[i + 1].replace(/^[\s:-]+|[\s:-]+$/g, "");
          }
          if (cand && !isUnusableHeadline(cand)) {
            headline = cand;
            break;
          }
        } else if (/^(?:perihal|hal|subject)$/i.test(texts[i]) && i + 1 < texts.length) {
          const cand = texts[i + 1].replace(/^[\s:-]+|[\s:-]+$/g, "");
          if (cand && !isUnusableHeadline(cand)) {
            headline = cand;
            break;
          }
        }
      }
    }

    // 5. Priority 4: Largest/bold/centered non-letterhead, non-ref-number line in upper 60%
    if (!headline) {
      let best = null;
      let bestScore = -1;
      for (const l of lines) {
        if (l.text.length < 4 || l.text.length > 120) continue;
        if (l.topY > firstPage.height * 0.6) continue;
        if (isUnusableHeadline(l.text)) continue;
        const center = (l.left + l.right) / 2;
        const isCentered = Math.abs(center - firstPage.width / 2) < firstPage.width * 0.14;
        const score = l.fontSize + (l.isBold ? 2.5 : 0) + (isCentered ? 1.5 : 0);
        if (score > bestScore) {
          bestScore = score;
          best = l;
        }
      }
      if (best) headline = best.text;
    }

    if (!headline) {
      const fallback = texts.find((t) => !isUnusableHeadline(t));
      headline = fallback || texts[0] || "Untitled_Letter";
    }
    return { headline, letterNumber };
  }

  async function analyzePdfBytes(uint8Array, options, onProgress) {
    const opts = Object.assign(
      {
        autoDetectSignatory: true,
        endMarker: "",
        maxHeadlineWords: 3,
        namingFormat: "seq_headline",
        strictMultiSignal: true,
        enableLocalOcr: true,
        ocrLang: "ind+eng"
      },
      options || {}
    );

    const disableWorker = global.location && global.location.protocol === "file:";
    const loadingTask = global.pdfjsLib.getDocument({
      data: uint8Array.slice(),
      disableWorker
    });
    const pdf = await loadingTask.promise;
    const totalPages = pdf.numPages;
    const layouts = [];
    const pagesWithoutText = [];
    const ocrUsedPages = [];
    let ocrWarning = "";
    let ocrWorker = null;

    try {
      for (let p = 1; p <= totalPages; p++) {
        const page = await pdf.getPage(p);
        const layout = await extractPageLayout(page, p);
        const charCount = layout.lines.reduce((acc, l) => acc + l.text.length, 0);

        if (charCount < 20) {
          pagesWithoutText.push(p);
          if (opts.enableLocalOcr && !ocrWarning) {
            try {
              if (!ocrWorker) {
                if (onProgress) onProgress(p, totalPages, "Loading local OCR engine...");
                ocrWorker = await createLocalOcrWorker(opts.ocrLang);
              }
              if (onProgress) onProgress(p, totalPages, `Running local OCR on scanned page ${p} / ${totalPages}...`);
              const ocrLines = await runLocalOcrOnPage(page, ocrWorker, 2.0);
              if (ocrLines.length > 0) {
                layout.lines = ocrLines;
                ocrUsedPages.push(p);
              }
            } catch (ocrErr) {
              ocrWarning = ocrErr && ocrErr.message ? ocrErr.message : String(ocrErr);
            }
          }
        }

        layouts.push(layout);
        if (onProgress) onProgress(p, totalPages, `Analyzing page ${p} / ${totalPages}...`);
      }
    } finally {
      if (ocrWorker) {
        try {
          await ocrWorker.terminate();
        } catch (_) {}
      }
    }

    maskRepeatingHeadersAndFooters(layouts);
    maskRepeatingImages(layouts);

    const useAuto = opts.autoDetectSignatory || !String(opts.endMarker || "").trim();
    const customMarkerRe = useAuto ? null : buildMarkerRegex(opts.endMarker);

    const segments = [];
    let currentStart = 1;

    for (let i = 0; i < layouts.length; i++) {
      const current = layouts[i];
      const next = i + 1 < layouts.length ? layouts[i + 1] : null;
      const decision = evaluatePageAutograph(current, next, customMarkerRe, opts);
      if (decision.confirmed) {
        const meta = extractHeadlineAndNumber(layouts[currentStart - 1]);
        segments.push({
          index: 0,
          startPage: currentStart,
          endPage: current.pageNumber,
          headline: meta.headline,
          letterNumber: meta.letterNumber,
          proposedFilename: "",
          signalsSummary: decision.summary,
          hasConfirmedAutograph: true
        });
        currentStart = current.pageNumber + 1;
      }
    }

    if (currentStart <= layouts.length) {
      const meta = extractHeadlineAndNumber(layouts[currentStart - 1]);
      segments.push({
        index: 0,
        startPage: currentStart,
        endPage: layouts.length,
        headline: meta.headline,
        letterNumber: meta.letterNumber,
        proposedFilename: "",
        signalsSummary: "(end of document)",
        hasConfirmedAutograph: false
      });
    }

    rebuildIndicesAndFilenames(segments, opts);
    return { totalPages, segments, pagesWithoutText, ocrUsedPages, ocrWarning };
  }

  function copyCleanMetadata(srcDoc, outDoc) {
    const { PDFName } = global.PDFLib;
    try {
      const infoDict = outDoc.getInfoDict();
      // Remove default pdf-lib branding completely
      infoDict.delete(PDFName.of("Producer"));
      infoDict.delete(PDFName.of("Creator"));

      const title = srcDoc.getTitle();
      const author = srcDoc.getAuthor();
      const subject = srcDoc.getSubject();
      const creator = srcDoc.getCreator();
      const producer = srcDoc.getProducer();

      if (title) outDoc.setTitle(title);
      if (author) outDoc.setAuthor(author);
      if (subject) outDoc.setSubject(subject);
      if (creator && !/pdf-lib/i.test(creator)) outDoc.setCreator(creator);
      if (producer && !/pdf-lib/i.test(producer)) outDoc.setProducer(producer);
    } catch (_) {}
  }

  async function extractSegmentPdfBytes(srcUint8Array, startPage, endPage) {
    const { PDFDocument } = global.PDFLib;
    const srcDoc = await PDFDocument.load(srcUint8Array, { ignoreEncryption: true, updateMetadata: false });
    const outDoc = await PDFDocument.create({ updateMetadata: false });

    copyCleanMetadata(srcDoc, outDoc);

    const indices = [];
    for (let p = startPage - 1; p <= endPage - 1 && p < srcDoc.getPageCount(); p++) {
      indices.push(p);
    }
    const copied = await outDoc.copyPages(srcDoc, indices);
    for (const page of copied) outDoc.addPage(page);
    return await outDoc.save();
  }

  async function buildAllSplitZip(srcUint8Array, segments, onProgress) {
    const zipMap = {};
    const { PDFDocument } = global.PDFLib;
    const srcDoc = await PDFDocument.load(srcUint8Array, { ignoreEncryption: true, updateMetadata: false });

    for (let i = 0; i < segments.length; i++) {
      const seg = segments[i];
      const outDoc = await PDFDocument.create({ updateMetadata: false });
      copyCleanMetadata(srcDoc, outDoc);

      const indices = [];
      for (let p = seg.startPage - 1; p <= seg.endPage - 1 && p < srcDoc.getPageCount(); p++) {
        indices.push(p);
      }
      const copied = await outDoc.copyPages(srcDoc, indices);
      for (const page of copied) outDoc.addPage(page);

      const bytes = await outDoc.save();
      let name = String(seg.proposedFilename || `doc_${i + 1}.pdf`).trim();
      if (!name.toLowerCase().endsWith(".pdf")) name += ".pdf";
      const safeStem = sanitizeFilenamePart(name.replace(/\.pdf$/i, ""), 150, 0);
      zipMap[`${safeStem}.pdf`] = new Uint8Array(bytes);
      if (onProgress) onProgress(i + 1, segments.length);
    }

    return global.fflate.zipSync(zipMap, { level: 6 });
  }

  global.AutographSplitter = {
    analyzePdfBytes,
    extractSegmentPdfBytes,
    buildAllSplitZip,
    rebuildIndicesAndFilenames,
    sanitizeFilenamePart
  };
})(window);
