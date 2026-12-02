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
    chkStrict: document.getElementById("chk-strict"),
    btnReanalyze: document.getElementById("btn-reanalyze"),
    btnDownloadZip: document.getElementById("btn-download-zip"),
    statusLine: document.getElementById("status-line"),
    previewBody: document.getElementById("preview-body"),
    docCounter: document.getElementById("doc-counter")
  };

  let currentFileName = "";
  let currentPdfBytes = null;
  let currentAnalysis = null;
  let busy = false;

  function readOptions() {
    return {
      autoDetectSignatory: els.chkAuto.checked,
      endMarker: els.chkAuto.checked ? "" : els.txtMarker.value.trim(),
      namingFormat: els.selNaming.value,
      maxHeadlineWords: Math.max(0, parseInt(els.numWords.value, 10) || 0),
      strictMultiSignal: els.chkStrict.checked
    };
  }

  function setStatus(msg) {
    els.statusLine.textContent = msg;
  }

  function updateControls() {
    const hasFile = Boolean(currentPdfBytes);
    const hasSegments = Boolean(currentAnalysis && currentAnalysis.segments.length > 0);
    els.btnClear.disabled = busy || !hasFile;
    els.btnReanalyze.disabled = busy || !hasFile;
    els.btnDownloadZip.disabled = busy || !hasSegments;
    els.txtMarker.disabled = els.chkAuto.checked;
    const count = hasSegments ? currentAnalysis.segments.length : 0;
    els.docCounter.textContent = String(count).padStart(3, "0");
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
      updateControls();
      return;
    }

    const segments = currentAnalysis.segments;
    segments.forEach((seg, idx) => {
      const tr = document.createElement("tr");

      // Col 1: Row header (#)
      const thIdx = document.createElement("th");
      thIdx.scope = "row";
      thIdx.textContent = String(seg.index).padStart(2, "0");
      tr.appendChild(thIdx);

      // Col 2: Pages
      const tdPages = document.createElement("td");
      tdPages.textContent = seg.startPage === seg.endPage ? `${seg.startPage}` : `${seg.startPage}-${seg.endPage}`;
      tr.appendChild(tdPages);

      // Col 3: Headline
      const tdHead = document.createElement("td");
      tdHead.textContent = seg.headline;
      tr.appendChild(tdHead);

      // Col 4: Editable Output Filename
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
        } else {
          nameInput.value = seg.proposedFilename;
        }
      });
      tdName.appendChild(nameInput);
      tr.appendChild(tdName);

      // Col 5: Signals
      const tdSig = document.createElement("td");
      tdSig.className = "signals-cell";
      tdSig.textContent = seg.signalsSummary;
      tr.appendChild(tdSig);

      // Col 6: Actions (Download single PDF + Merge with Next)
      const tdAct = document.createElement("td");
      const actWrap = document.createElement("div");
      actWrap.className = "row-actions";

      const btnDl = document.createElement("button");
      btnDl.type = "button";
      btnDl.className = "btn btn-small";
      btnDl.textContent = "PDF";
      btnDl.title = "Download this split PDF";
      btnDl.addEventListener("click", async () => {
        if (busy || !currentPdfBytes) return;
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
      });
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
          renderTable();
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

  async function runAnalysis() {
    if (!currentPdfBytes || busy) return;
    busy = true;
    updateControls();
    setStatus("Analyzing PDF pages locally...");
    try {
      const res = await window.AutographSplitter.analyzePdfBytes(currentPdfBytes, readOptions(), (cur, tot) => {
        setStatus(`Analyzing page ${cur} / ${tot}...`);
      });
      currentAnalysis = res;
      renderTable();
      let msg = `FOUND ${res.segments.length} DOCUMENT(S) ACROSS ${res.totalPages} PAGE(S).`;
      if (res.pagesWithoutText.length) {
        msg += ` WARNING: ${res.pagesWithoutText.length} page(s) have no selectable text (scanned image).`;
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
    await runAnalysis();
  }

  // Upload button & drag-and-drop
  els.fileInput.addEventListener("change", () => {
    if (els.fileInput.files && els.fileInput.files[0]) {
      handleFile(els.fileInput.files[0]);
    }
  });

  // Keyboard support on the styled Upload label button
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

  els.chkAuto.addEventListener("change", updateControls);
  els.btnReanalyze.addEventListener("click", runAnalysis);

  els.btnClear.addEventListener("click", () => {
    currentFileName = "";
    currentPdfBytes = null;
    currentAnalysis = null;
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
