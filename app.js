(function () {
  "use strict";

  // Configure PDF.js worker path (automatically falls back to main thread on file://)
  if (window.pdfjsLib && window.pdfjsLib.GlobalWorkerOptions) {
    window.pdfjsLib.GlobalWorkerOptions.workerSrc = "vendor/pdf.worker.min.js";
  }

  const els = {
    dropzone: document.getElementById("dropzone"),
    fileInput: document.getElementById("file-input"),
    fileLabel: document.getElementById("file-label"),
    btnClear: document.getElementById("btn-clear"),
    chkAuto: document.getElementById("chk-auto"),
    txtMarker: document.getElementById("txt-marker"),
    selNaming: document.getElementById("sel-naming"),
    numWords: document.getElementById("num-words"),
    chkOcr: document.getElementById("chk-ocr"),
    selOcrLang: document.getElementById("sel-ocr-lang"),
    chkStrict: document.getElementById("chk-strict"),
    btnReanalyze: document.getElementById("btn-reanalyze"),
    btnDownloadZip: document.getElementById("btn-download-zip"),
    statusLine: document.getElementById("status-line"),
    previewBody: document.getElementById("preview-body"),
    docCounter: document.getElementById("doc-counter"),
    // Side-by-side PDF preview panel (opens when a split PDF is clicked)
    workspaceSplit: document.getElementById("workspace-split"),
    viewerSection: document.getElementById("viewer-section"),
    viewerMeta: document.getElementById("viewer-meta"),
    pdfStage: document.getElementById("pdf-stage"),
    btnZoomOut: document.getElementById("btn-zoom-out"),
    btnZoomFit: document.getElementById("btn-zoom-fit"),
    btnZoomIn: document.getElementById("btn-zoom-in"),
    btnViewerDl: document.getElementById("btn-viewer-dl"),
    btnViewerClose: document.getElementById("btn-viewer-close")
  };

  let currentFileName = "";
  let currentPdfBytes = null;
  let currentPdfDoc = null;
  let currentAnalysis = null;
  let selectedSegIdx = -1;
  let zoomMode = "fit"; // "fit" or numeric scale (e.g. 1.0, 1.25)
  let renderGeneration = 0;
  let activeRenderTasks = [];
  let busy = false;

  function readOptions() {
    return {
      autoDetectSignatory: els.chkAuto.checked,
      endMarker: els.chkAuto.checked ? "" : els.txtMarker.value.trim(),
      namingFormat: els.selNaming.value,
      maxHeadlineWords: Math.max(0, parseInt(els.numWords.value, 10) || 0),
      strictMultiSignal: els.chkStrict.checked,
      enableLocalOcr: els.chkOcr.checked,
      ocrLang: els.selOcrLang.value || "ind+eng"
    };
  }

  function setStatus(msg) {
    els.statusLine.textContent = msg;
  }

  function getSelectedSegment() {
    if (!currentAnalysis || !currentAnalysis.segments.length) return null;
    if (selectedSegIdx < 0 || selectedSegIdx >= currentAnalysis.segments.length) return null;
    return currentAnalysis.segments[selectedSegIdx];
  }

  function updateControls() {
    const hasFile = Boolean(currentPdfBytes);
    const hasSegments = Boolean(currentAnalysis && currentAnalysis.segments.length > 0);
    els.btnClear.disabled = busy || !hasFile;
    els.btnReanalyze.disabled = busy || !hasFile;
    els.btnDownloadZip.disabled = busy || !hasSegments;
    els.txtMarker.disabled = els.chkAuto.checked;
    els.selOcrLang.disabled = !els.chkOcr.checked;

    const count = hasSegments ? currentAnalysis.segments.length : 0;
    els.docCounter.textContent = String(count).padStart(3, "0");

    const seg = getSelectedSegment();
    const canView = Boolean(seg && currentPdfDoc && !els.viewerSection.hidden);
    els.btnZoomOut.disabled = !canView;
    els.btnZoomFit.disabled = !canView;
    els.btnZoomIn.disabled = !canView;
    els.btnViewerDl.disabled = busy || !canView;
  }

  function triggerDownload(bytes, filename, mimeType) {
    const blob = new Blob([bytes], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  }

  async function downloadSegment(seg) {
    if (busy || !currentPdfBytes || !seg) return;
    busy = true;
    updateControls();
    setStatus(`Exporting ${seg.proposedFilename}...`);
    try {
      const bytes = await window.AutographSplitter.extractSegmentPdfBytes(currentPdfBytes, seg.startPage, seg.endPage);
      triggerDownload(bytes, seg.proposedFilename, "application/pdf");
      setStatus(`Downloaded ${seg.proposedFilename} (pages ${seg.startPage}-${seg.endPage}).`);
    } catch (err) {
      setStatus(`Error exporting PDF: ${err.message}`);
    } finally {
      busy = false;
      updateControls();
    }
  }

  function cancelActiveRenders() {
    renderGeneration++;
    for (const task of activeRenderTasks) {
      try { task.cancel(); } catch (_) {}
    }
    activeRenderTasks = [];
  }

  function closePreviewPanel() {
    cancelActiveRenders();
    selectedSegIdx = -1;
    els.viewerSection.hidden = true;
    els.workspaceSplit.classList.remove("has-preview");
    els.pdfStage.textContent = "";
    els.viewerMeta.textContent = "";
    const rows = els.previewBody.querySelectorAll("tr");
    rows.forEach((r) => r.classList.remove("is-selected"));
    updateControls();
  }

  async function renderAllSelectedPages() {
    const seg = getSelectedSegment();
    if (!seg || !currentPdfDoc) {
      closePreviewPanel();
      return;
    }

    cancelActiveRenders();
    const myGen = renderGeneration;

    // Show side-by-side preview panel before measuring stage width
    els.viewerSection.hidden = false;
    els.workspaceSplit.classList.add("has-preview");

    const totalSegPages = seg.endPage - seg.startPage + 1;
    const rangeLabel = seg.startPage === seg.endPage ? `p.${seg.startPage}` : `p.${seg.startPage}-${seg.endPage}`;
    els.viewerMeta.textContent = `${seg.proposedFilename} · ${totalSegPages} page${totalSegPages > 1 ? "s" : ""} (${rangeLabel})`;
    els.pdfStage.textContent = "";
    els.pdfStage.scrollTop = 0;
    updateControls();

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const stageWidth = Math.max(240, els.pdfStage.clientWidth - 36);

    for (let pdfPageNum = seg.startPage; pdfPageNum <= seg.endPage; pdfPageNum++) {
      if (myGen !== renderGeneration) return;

      const localIdx = pdfPageNum - seg.startPage + 1;
      const block = document.createElement("div");
      block.className = "pdf-page-block";

      const label = document.createElement("span");
      label.className = "pdf-page-label";
      label.textContent = `Page ${localIdx} / ${totalSegPages} (Source p.${pdfPageNum})`;
      block.appendChild(label);

      const canvas = document.createElement("canvas");
      canvas.className = "pdf-canvas";
      block.appendChild(canvas);
      els.pdfStage.appendChild(block);

      try {
        const page = await currentPdfDoc.getPage(pdfPageNum);
        if (myGen !== renderGeneration) return;

        const baseViewport = page.getViewport({ scale: 1.0 });
        let cssScale;
        if (zoomMode === "fit") {
          cssScale = Math.min(1.6, stageWidth / baseViewport.width);
        } else {
          cssScale = zoomMode;
          block.classList.add("is-zoomed");
          canvas.classList.add("is-zoomed");
        }

        const renderViewport = page.getViewport({ scale: cssScale * dpr });
        canvas.width = Math.max(1, Math.floor(renderViewport.width));
        canvas.height = Math.max(1, Math.floor(renderViewport.height));
        canvas.style.width = `${Math.floor(baseViewport.width * cssScale)}px`;
        canvas.style.height = `${Math.floor(baseViewport.height * cssScale)}px`;

        const ctx = canvas.getContext("2d");
        const task = page.render({ canvasContext: ctx, viewport: renderViewport });
        activeRenderTasks.push(task);
        await task.promise;
      } catch (err) {
        if (err && err.name === "RenderingCancelledException") return;
        const errNote = document.createElement("p");
        errNote.className = "viewer-empty";
        errNote.textContent = `Could not render page ${pdfPageNum}: ${err.message}`;
        block.appendChild(errNote);
      }
    }
  }

  function openSegmentPreview(idx) {
    if (!currentAnalysis || idx < 0 || idx >= currentAnalysis.segments.length) return;
    selectedSegIdx = idx;

    const rows = els.previewBody.querySelectorAll("tr");
    rows.forEach((r, i) => r.classList.toggle("is-selected", i === idx));

    renderAllSelectedPages();

    // On narrow mobile screens where panels stack vertically, scroll to preview smoothly
    if (window.innerWidth < 960 && els.viewerSection) {
      els.viewerSection.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }

  function renderTable() {
    els.previewBody.textContent = "";
    if (!currentAnalysis || !currentAnalysis.segments.length) {
      const tr = document.createElement("tr");
      tr.className = "empty-row";
      const td = document.createElement("td");
      td.colSpan = 6;
      td.textContent = currentPdfBytes ? "No segments found." : "No PDF loaded yet.";
      tr.appendChild(td);
      els.previewBody.appendChild(tr);
      closePreviewPanel();
      return;
    }

    const segments = currentAnalysis.segments;
    if (selectedSegIdx >= segments.length) {
      closePreviewPanel();
    }

    segments.forEach((seg, idx) => {
      const tr = document.createElement("tr");
      if (idx === selectedSegIdx) tr.classList.add("is-selected");

      tr.addEventListener("click", (e) => {
        if (e.target.closest("input, button")) return;
        openSegmentPreview(idx);
      });

      const thIdx = document.createElement("th");
      thIdx.scope = "row";
      thIdx.textContent = String(seg.index).padStart(2, "0");
      tr.appendChild(thIdx);

      const tdPages = document.createElement("td");
      tdPages.textContent = seg.startPage === seg.endPage ? `${seg.startPage}` : `${seg.startPage}-${seg.endPage}`;
      tr.appendChild(tdPages);

      const tdHead = document.createElement("td");
      tdHead.textContent = seg.headline;
      tr.appendChild(tdHead);

      const tdName = document.createElement("td");
      const nameInput = document.createElement("input");
      nameInput.type = "text";
      nameInput.className = "filename-input";
      nameInput.value = seg.proposedFilename;
      nameInput.setAttribute("aria-label", `Output filename for document ${seg.index}`);
      nameInput.addEventListener("change", () => {
        let val = nameInput.value.trim();
        if (val && !val.toLowerCase().endsWith(".pdf")) val += ".pdf";
        if (val) {
          seg.proposedFilename = val;
          nameInput.value = val;
          if (idx === selectedSegIdx && !els.viewerSection.hidden) {
            const totalSegPages = seg.endPage - seg.startPage + 1;
            const rangeLabel = seg.startPage === seg.endPage ? `p.${seg.startPage}` : `p.${seg.startPage}-${seg.endPage}`;
            els.viewerMeta.textContent = `${seg.proposedFilename} · ${totalSegPages} page${totalSegPages > 1 ? "s" : ""} (${rangeLabel})`;
          }
        } else {
          nameInput.value = seg.proposedFilename;
        }
      });
      tdName.appendChild(nameInput);
      tr.appendChild(tdName);

      const tdSig = document.createElement("td");
      tdSig.className = "signals-cell";
      tdSig.textContent = seg.signalsSummary;
      tr.appendChild(tdSig);

      const tdAct = document.createElement("td");
      const actWrap = document.createElement("div");
      actWrap.className = "row-actions";

      const btnView = document.createElement("button");
      btnView.type = "button";
      btnView.className = "btn btn-small";
      btnView.textContent = "View";
      btnView.title = "Open scrollable PDF preview";
      btnView.addEventListener("click", () => openSegmentPreview(idx));
      actWrap.appendChild(btnView);

      const btnDl = document.createElement("button");
      btnDl.type = "button";
      btnDl.className = "btn btn-small";
      btnDl.textContent = "PDF";
      btnDl.title = "Download this split PDF";
      btnDl.addEventListener("click", () => downloadSegment(seg));
      actWrap.appendChild(btnDl);

      if (idx < segments.length - 1) {
        const btnMerge = document.createElement("button");
        btnMerge.type = "button";
        btnMerge.className = "btn btn-small";
        btnMerge.textContent = "Merge ↓";
        btnMerge.title = "Merge this document with the next row";
        btnMerge.addEventListener("click", () => {
          const next = segments[idx + 1];
          seg.endPage = next.endPage;
          seg.signalsSummary = next.signalsSummary;
          seg.hasConfirmedAutograph = next.hasConfirmedAutograph;
          segments.splice(idx + 1, 1);
          window.AutographSplitter.rebuildIndicesAndFilenames(segments, readOptions());
          const wasOpen = !els.viewerSection.hidden;
          if (wasOpen && (selectedSegIdx === idx || selectedSegIdx === idx + 1)) {
            selectedSegIdx = idx;
          } else if (wasOpen && selectedSegIdx > idx + 1) {
            selectedSegIdx--;
          }
          renderTable();
          if (wasOpen && selectedSegIdx >= 0) {
            renderAllSelectedPages();
          }
          setStatus(`Merged rows — now ${segments.length} document(s).`);
        });
        actWrap.appendChild(btnMerge);
      }

      tdAct.appendChild(actWrap);
      tr.appendChild(tdAct);
      els.previewBody.appendChild(tr);
    });

    updateControls();
  }

  async function loadPdfDocForPreview(bytes) {
    if (currentPdfDoc) {
      try { await currentPdfDoc.destroy(); } catch (_) {}
      currentPdfDoc = null;
    }
    const disableWorker = window.location && window.location.protocol === "file:";
    const task = window.pdfjsLib.getDocument({ data: bytes.slice(), disableWorker });
    currentPdfDoc = await task.promise;
  }

  async function runAnalysis() {
    if (!currentPdfBytes || busy) return;
    busy = true;
    closePreviewPanel();
    updateControls();
    setStatus("Analyzing PDF pages locally...");
    try {
      if (!currentPdfDoc) {
        await loadPdfDocForPreview(currentPdfBytes);
      }
      const res = await window.AutographSplitter.analyzePdfBytes(currentPdfBytes, readOptions(), (cur, tot, detail) => {
        setStatus(detail || `Analyzing page ${cur} / ${tot}...`);
      });
      currentAnalysis = res;
      renderTable();

      let msg = `FOUND ${res.segments.length} DOCUMENT(S) ACROSS ${res.totalPages} PAGE(S) — Click any row to preview its pages.`;
      if (res.ocrUsedPages && res.ocrUsedPages.length) {
        msg += ` LOCAL OCR APPLIED TO ${res.ocrUsedPages.length} SCANNED PAGE(S).`;
      } else if (res.ocrWarning) {
        msg += ` OCR NOTE: ${res.ocrWarning}`;
      } else if (res.pagesWithoutText.length) {
        msg += ` NOTE: ${res.pagesWithoutText.length} page(s) have no selectable text (enable Local OCR to scan them).`;
      }
      setStatus(msg);
    } catch (err) {
      setStatus(`ANALYSIS ERROR: ${err.message}`);
    } finally {
      busy = false;
      updateControls();
    }
  }

  async function handleFile(file) {
    if (!file) return;
    if (!file.name.toLowerCase().endsWith(".pdf")) {
      setStatus("Please select a valid .pdf file.");
      return;
    }
    currentFileName = file.name;
    els.fileLabel.textContent = `${file.name} (${(file.size / 1024).toFixed(1)} KB)`;
    const buf = await file.arrayBuffer();
    currentPdfBytes = new Uint8Array(buf);
    zoomMode = "fit";
    await loadPdfDocForPreview(currentPdfBytes);
    await runAnalysis();
  }

  // Upload button & drag-and-drop
  els.fileInput.addEventListener("change", () => {
    if (els.fileInput.files && els.fileInput.files[0]) {
      handleFile(els.fileInput.files[0]);
    }
  });

  const uploadLabel = document.querySelector('label[for="file-input"]');
  if (uploadLabel) {
    uploadLabel.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        els.fileInput.click();
      }
    });
  }

  ["dragenter", "dragover"].forEach((ev) => {
    els.dropzone.addEventListener(ev, (e) => {
      e.preventDefault();
      els.dropzone.classList.add("is-dragover");
    });
  });

  ["dragleave", "drop"].forEach((ev) => {
    els.dropzone.addEventListener(ev, (e) => {
      e.preventDefault();
      els.dropzone.classList.remove("is-dragover");
    });
  });

  els.dropzone.addEventListener("drop", (e) => {
    const file = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
    if (file) handleFile(file);
  });

  // Preview viewer controls
  els.btnZoomIn.addEventListener("click", () => {
    zoomMode = zoomMode === "fit" ? 1.25 : Math.min(2.5, Number((zoomMode + 0.25).toFixed(2)));
    renderAllSelectedPages();
  });

  els.btnZoomOut.addEventListener("click", () => {
    zoomMode = zoomMode === "fit" ? 0.85 : Math.max(0.5, Number((zoomMode - 0.25).toFixed(2)));
    renderAllSelectedPages();
  });

  els.btnZoomFit.addEventListener("click", () => {
    zoomMode = "fit";
    renderAllSelectedPages();
  });

  els.btnViewerDl.addEventListener("click", () => {
    const seg = getSelectedSegment();
    if (seg) downloadSegment(seg);
  });

  els.btnViewerClose.addEventListener("click", closePreviewPanel);

  let resizeTimer = null;
  window.addEventListener("resize", () => {
    if (zoomMode !== "fit" || els.viewerSection.hidden || !getSelectedSegment()) return;
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => renderAllSelectedPages(), 180);
  });

  els.chkAuto.addEventListener("change", updateControls);
  els.chkOcr.addEventListener("change", updateControls);
  els.btnReanalyze.addEventListener("click", runAnalysis);

  els.btnClear.addEventListener("click", async () => {
    currentFileName = "";
    currentPdfBytes = null;
    currentAnalysis = null;
    closePreviewPanel();
    if (currentPdfDoc) {
      try { await currentPdfDoc.destroy(); } catch (_) {}
      currentPdfDoc = null;
    }
    els.fileInput.value = "";
    els.fileLabel.textContent = "Drop a multi-letter PDF here, or choose a file.";
    renderTable();
    setStatus("READY — Upload a PDF to analyze locally (nothing is sent to any server).");
  });

  els.btnDownloadZip.addEventListener("click", async () => {
    if (busy || !currentPdfBytes || !currentAnalysis || !currentAnalysis.segments.length) return;
    busy = true;
    updateControls();
    setStatus("Building lossless ZIP archive locally...");
    try {
      const zipBytes = await window.AutographSplitter.buildAllSplitZip(
        currentPdfBytes,
        currentAnalysis.segments,
        (done, total) => setStatus(`Splitting PDF ${done} / ${total}...`)
      );
      const base = (currentFileName || "split_documents").replace(/\.pdf$/i, "");
      triggerDownload(zipBytes, `${base}_split.zip`, "application/zip");
      setStatus(`DONE — Downloaded ${currentAnalysis.segments.length} PDF(s) in ${base}_split.zip (zero watermarks).`);
    } catch (err) {
      setStatus(`ZIP EXPORT ERROR: ${err.message}`);
    } finally {
      busy = false;
      updateControls();
    }
  });

  updateControls();
})();
