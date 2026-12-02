# PDF Context Splitter — Offline Web App

A plain, Chrome-offline-dinosaur-styled, **100% client-side offline web application** that splits a multi-letter PDF into separate PDF files wherever each document ends with a closing autograph (signature) section, and renames every output PDF using `<filenumber>_<headline>.pdf` (3 words max by default).

- **100% Offline & Private** — All PDF parsing, layout geometry analysis, local WebAssembly OCR for scanned PDFs, lossless PDF splitting, and ZIP bundling run locally inside your browser. No files ever leave your device.
- **Built-in Local OCR (`Tesseract.js` WASM)** — Automatically detects scanned (image-only) pages with `< 20` characters of embedded text, renders them locally, extracts word coordinates using vendored Indonesian + English models (`ind.traineddata.gz` + `eng.traineddata.gz`), and runs the full 3-layer autograph algorithm seamlessly.
- **Strictly Zero Watermarks** — Built on open-source `pdf.js`, `pdf-lib`, and `fflate`. Output PDFs contain zero watermarks, zero banners, and preserve original PDF metadata.
- **Responsive Plain UI** — Monochrome `#f7f7f7` / `#535353` Chrome offline Dino aesthetic with automatic dark mode (`#202124` / `#acacac`), touch-friendly targets, sticky table headers on desktop, and stacked cards on mobile.

---

## Deploy on GitHub Pages (Recommended)

This app is 100% static (all files are under 4 MB — no Git LFS or build step needed) and includes `.nojekyll`:

1. Create a new repository on [github.com](https://github.com/new) (e.g., `pdf-context-splitter`).
2. Extract **`PDF_Context_Splitter_WebApp_Source.zip`** and upload all files/folders (keeping `index.html` at the repository root and the `vendor/` folder intact) via **Add file → Upload files** (or `git push`).
3. Go to **Settings → Pages**:
   - **Source:** `Deploy from a branch`
   - **Branch:** `main` / `/ (root)` → click **Save**.
4. Your app will be live in ~1 minute at `https://<your-username>.github.io/<your-repo>/` with full HTTPS, PDF.js Web Workers, local WASM OCR, and zero watermarks.

---

## Quick Start (Local)

### Option 1 — Open Directly (Zero Setup)
1. Unzip the archive to any folder.
2. Double-click **`index.html`** to open it in Chrome, Edge, or Firefox.
3. Click **Upload PDF** (or drag & drop a PDF onto the drop zone).

### Option 2 — Local Server (Recommended for Large PDFs)
Running over `http://localhost` enables PDF.js Web Workers for faster multi-page analysis:
- **Windows:** Double-click **`start_web_app.bat`** (opens `http://localhost:8765`).
- **Any OS (Python):**
  ```bash
  python -m http.server 8765 --bind 127.0.0.1
  ```
- **Any OS (Node.js):**
  ```bash
  npx serve .
  ```

---

## How to Use

1. **Upload a PDF:** Drag & drop a multi-letter PDF into the drop zone or click **Upload PDF**. Analysis starts automatically.
2. **Adjust Options (Optional):**
   - **Auto-detect signatory** *(default: ON)*: Automatically identifies closing signatory blocks across any role (`Direktur Utama`, `Manager`, `Kepala Divisi`, `Komisaris`, `General Manager`, `Pihak Pertama/Kedua`, `CEO`, etc.). Uncheck to restrict splitting to a specific **Custom marker**.
   - **Filename format:**
     - `01_Headline.pdf` *(default)*
     - `Nomor_Headline.pdf`
     - `01_Nomor_Headline.pdf`
   - **Max words:** Maximum words kept from the extracted headline (default: `3`; set `0` for unlimited).
   - **Local OCR (scanned PDFs)** *(default: ON)*: Automatically runs offline WebAssembly OCR on pages with no selectable text layer (`Indonesian + English`, `Indonesian only`, or `English only`).
   - **3-Layer prevention loops** *(default: ON)*: Enables full false-positive protection.
   - Click **Re-analyze** after changing rules.
3. **Review, Preview & Fine-Tune:**
   - Click any row (or its **`View`** button) to open **`4. PDF Preview`** side-by-side (`3. Split Preview | 4. PDF Preview`) with **all pages rendered vertically in one continuous scrollable view** (plus `Zoom - / Fit / +`, `Download PDF`, and `× Close`).
   - Edit any output filename directly in the **Output Filename** input box.
   - Click **`Merge ↓`** on any row to combine it with the next document and automatically renumber remaining files.
4. **Export:**
   - Click **`PDF`** on any individual row to download that single split document.
   - Click **`Download All (ZIP)`** to export all split PDFs in one lossless ZIP archive.

---

## 3-Layer Offline Detection Algorithm

1. **Stage 0 — Preprocessing & Margin Masking:**
   - Extracts text spans with exact bounding boxes, font sizes, bold weight, embedded images, and vector drawing paths.
   - Masks repeating headers/footers in the top 12% and bottom 12% margins (`>= 60%` frequency across 3+ pages) as well as repeating letterhead/footer logos.
2. **Layer 1 — Structural & Textual Filter (Prevention Loop 1):**
   - Evaluates signatory headers, date/location lines, and formal closing cues (`Hormat kami`, `Mengetahui`, `Ditetapkan di`, `Sincerely`, etc.).
   - Rejects `Label : Value` metadata blocks, recipient/CC headers (`Kepada Yth.`, `Tembusan:`), slash-separated code lists (`Manager (IT/FT/AFT/LPG)`), inline prose (`> 12` words, lowercase/parenthetical fragments), and candidates with trailing body text (`> 40` non-masked characters below the signature).
3. **Layer 2 — Spatial Geometry & Visual Slot Check (Prevention Loop 2):**
   - Verifies vertical signature gap ($\Delta y$) between role/closing header and printed signatory name, tight horizontal column alignment ($\Delta x \le 12\%\,W$ or center-aligned $\le 10\%\,W$), and non-repeating signature images/strokes (filtering out dense table/diagram grid borders).
   - Groups side-by-side / multi-tier co-signers into one closing section and merges **spillover signature pages** (pages containing only extra approval/witness signatures with no new headline).
4. **Layer 3 — Cross-Page Continuity & Rollback (Prevention Loop 3):**
   - Inspects the top of `Page i + 1` for new-document headlines vs. continuation cues (lowercase wrap, continuing numbered clauses, or matching multi-column table x-coordinates).
   - Rolls back false splits on continuations or low-confidence ambiguous boundaries.

---

## Project Structure

```text
web_app/
├── index.html              # Semantic responsive UI (Dino offline aesthetic)
├── styles.css              # Monochrome light/dark theme + container-query responsive table
├── app.js                  # Upload, drag-and-drop, inline rename, merge, and export controller
├── splitter-engine.js      # 3-layer offline autograph detection + pdf-lib splitter + ZIP builder
├── start_web_app.bat       # One-click Windows local HTTP launcher
├── README.md               # Documentation
└── vendor/                 # Local offline libraries (no CDN required)
    ├── pdf.min.js          # PDF.js v3.11.174 (Apache-2.0)
    ├── pdf.worker.min.js   # PDF.js Web Worker
    ├── pdf-lib.min.js      # pdf-lib v1.17.1 (MIT, zero watermarks)
    ├── fflate.min.js       # fflate v0.8.2 (MIT, fast ZIP compression)
    └── ocr/                # Local offline Tesseract.js v5 WASM + tessdata
        ├── tesseract.min.js
        ├── worker.min.js
        ├── tesseract-core-simd-lstm.wasm.js
        ├── tesseract-core-lstm.wasm.js
        ├── ind.traineddata.gz
        └── eng.traineddata.gz
```

---

## Troubleshooting

- **Scanned (Image-Only) PDFs & Local OCR:** Keep **Local OCR (scanned PDFs)** checked and launch the app via **`start_web_app.bat`** (`http://localhost:8765`). Modern browsers restrict WebAssembly workers over `file://`, so `http://localhost` is required when OCR runs on scanned pages (digital text PDFs still work over `file://` directly).
- **Adjusting a Boundary Manually:** Use the **`Merge ↓`** button in the preview table to merge any over-split adjacent rows, or uncheck **Auto-detect signatory** and enter a specific **Custom marker** (e.g., `Direktur Utama`).
