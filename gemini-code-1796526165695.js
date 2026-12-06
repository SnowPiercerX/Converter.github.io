const MIN_WIDTH_PX = 1200; // Batas minimal lebar gambar agar tulisan tetap terbaca
const MIN_QUALITY = 0.35;  // Batas kualitas JPEG terendah agar tidak pecah/bercak

let selectedFiles = [];
let currentPdfUrl = null;

const dropzone = document.getElementById("dropzone");
const fileInput = document.getElementById("fileInput");
const fileListEl = document.getElementById("fileList");
const targetSizeInput = document.getElementById("targetSizeInput");
const convertBtn = document.getElementById("convertBtn");
const statusBox = document.getElementById("statusBox");
const resultSection = document.getElementById("resultSection");
const sizeBeforeText = document.getElementById("sizeBeforeText");
const sizeAfterText = document.getElementById("sizeAfterText");
const sizeAfterBox = document.getElementById("sizeAfterBox");
const compressionMeta = document.getElementById("compressionMeta");
const limitWarning = document.getElementById("limitWarning");
const previewImg = document.getElementById("previewImg");
const downloadBtn = document.getElementById("downloadBtn");

// Format ukuran byte ke KB / MB
function formatBytes(bytes) {
  if (bytes < 1024) return bytes + " B";
  const kb = bytes / 1024;
  if (kb < 1024) return kb.toFixed(1) + " KB";
  return (kb / 1024).toFixed(2) + " MB";
}

// Event Drag & Drop / File Picker
dropzone.addEventListener("click", () => fileInput.click());

dropzone.addEventListener("dragover", (e) => {
  e.preventDefault();
  dropzone.classList.add("dragover");
});

dropzone.addEventListener("dragleave", () => {
  dropzone.classList.remove("dragover");
});

dropzone.addEventListener("drop", (e) => {
  e.preventDefault();
  dropzone.classList.remove("dragover");
  addFiles(e.dataTransfer.files);
});

fileInput.addEventListener("change", (e) => {
  addFiles(e.target.files);
  fileInput.value = "";
});

function addFiles(fileList) {
  const validFiles = Array.from(fileList).filter(
    (f) => f.type === "image/jpeg" || f.type === "image/png"
  );
  if (validFiles.length === 0) {
    alert("Silakan pilih file gambar berformat JPG atau PNG.");
    return;
  }
  selectedFiles = selectedFiles.concat(validFiles);
  renderFileList();
}

function renderFileList() {
  fileListEl.innerHTML = "";
  selectedFiles.forEach((file, index) => {
    const item = document.createElement("div");
    item.className = "file-item";
    item.innerHTML = `
      <div class="file-info">
        <span class="file-page-num">Hal ${index + 1}</span>
        <span class="file-name" title="${file.name}">${file.name}</span>
        <span class="file-size">(${formatBytes(file.size)})</span>
      </div>
      <div class="file-actions">
        <button class="btn-icon" title="Geser Naik" onclick="moveFile(${index}, -1)" ${index === 0 ? "disabled" : ""}>&uarr;</button>
        <button class="btn-icon" title="Geser Turun" onclick="moveFile(${index}, 1)" ${index === selectedFiles.length - 1 ? "disabled" : ""}>&darr;</button>
        <button class="btn-icon delete" title="Hapus" onclick="removeFile(${index})">&times;</button>
      </div>
    `;
    fileListEl.appendChild(item);
  });
  convertBtn.disabled = selectedFiles.length === 0;
}

window.moveFile = function (index, direction) {
  const target = index + direction;
  if (target < 0 || target >= selectedFiles.length) return;
  const temp = selectedFiles[index];
  selectedFiles[index] = selectedFiles[target];
  selectedFiles[target] = temp;
  renderFileList();
};

window.removeFile = function (index) {
  selectedFiles.splice(index, 1);
  renderFileList();
};

// Memuat File menjadi objek HTMLImageElement
function loadImage(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = (err) => {
      URL.revokeObjectURL(url);
      reject(err);
    };
    img.src = url;
  });
}

// Merender gambar ke Canvas dengan target lebar maksimal dan kualitas JPEG
function compressImageToJpeg(img, maxWidth, quality) {
  let width = img.naturalWidth;
  let height = img.naturalHeight;

  // Hanya perkecil jika gambar asli lebih lebar dari maxWidth,
  // namun jangan pernah perkecil di bawah MIN_WIDTH_PX (kecuali gambar aslinya memang sudah < 1200px)
  if (width > maxWidth) {
    const effectiveMaxWidth = Math.max(maxWidth, MIN_WIDTH_PX);
    if (width > effectiveMaxWidth) {
      const ratio = effectiveMaxWidth / width;
      width = Math.round(width * ratio);
      height = Math.round(height * ratio);
    }
  }

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");

  // Isi background putih (penting jika input berupa PNG transparan)
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(img, 0, 0, width, height);

  const dataUrl = canvas.toDataURL("image/jpeg", quality);
  const base64 = dataUrl.split(",")[1];
  const binaryString = atob(base64);
  const len = binaryString.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binaryString.charCodeAt(i);
  }

  return {
    bytes,
    width,
    height,
    dataUrl,
  };
}

// Generator PDF Murni (Tanpa Library Eksternal)
// Menyematkan JPEG langsung sebagai DCTDecode XObject ke dalam struktur PDF 1.4
function buildPdfFromJpegs(jpegPages) {
  const encoder = new TextEncoder();
  const chunks = [];
  const offsets = [0]; // Index 0 adalah objek bebas (free object)
  let currentOffset = 0;

  function writeStr(str) {
    const encoded = encoder.encode(str);
    chunks.push(encoded);
    currentOffset += encoded.length;
  }

  function writeBytes(uint8Arr) {
    chunks.push(uint8Arr);
    currentOffset += uint8Arr.length;
  }

  // Header PDF
  writeStr("%PDF-1.4\n%\xFF\xFF\xFF\xFF\n");

  const numPages = jpegPages.length;
  const totalObjects = 2 + numPages * 3;

  // Objek 1: Catalog
  offsets[1] = currentOffset;
  writeStr("1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n");

  // Objek 2: Pages
  const kidsRefs = [];
  for (let i = 0; i < numPages; i++) {
    kidsRefs.push(`${3 + i * 3} 0 R`);
  }
  offsets[2] = currentOffset;
  writeStr(`2 0 obj\n<< /Type /Pages /Kids [ ${kidsRefs.join(" ")} ] /Count ${numPages} >>\nendobj\n`);

  // Buat tiap halaman beserta stream konten & gambar JPEG-nya
  for (let i = 0; i < numPages; i++) {
    const page = jpegPages[i];
    const pageObjNum = 3 + i * 3;
    const contentObjNum = 4 + i * 3;
    const imageObjNum = 5 + i * 3;

    // Menjaga proporsi asli gambar dengan lebar standar A4 (595.28 pt)
    const pdfWidth = 595.28;
    const pdfHeight = Number(((page.height / page.width) * pdfWidth).toFixed(2));

    // Page Object
    offsets[pageObjNum] = currentOffset;
    writeStr(
      `${pageObjNum} 0 obj\n` +
        `<< /Type /Page /Parent 2 0 R ` +
        `/MediaBox [0 0 ${pdfWidth} ${pdfHeight}] ` +
        `/Resources << /XObject << /Im0 ${imageObjNum} 0 R >> >> ` +
        `/Contents ${contentObjNum} 0 R >>\n` +
        `endobj\n`
    );

    // Content Stream Object (menggambar Im0 memenuhi seluruh halaman)
    const contentStream = `q\n${pdfWidth} 0 0 ${pdfHeight} 0 0 cm\n/Im0 Do\nQ\n`;
    offsets[contentObjNum] = currentOffset;
    writeStr(
      `${contentObjNum} 0 obj\n` +
        `<< /Length ${contentStream.length} >>\n` +
        `stream\n${contentStream}endstream\n` +
        `endobj\n`
    );

    // Image XObject (DCTDecode = JPEG native)
    offsets[imageObjNum] = currentOffset;
    writeStr(
      `${imageObjNum} 0 obj\n` +
        `<< /Type /XObject /Subtype /Image ` +
        `/Width ${page.width} /Height ${page.height} ` +
        `/ColorSpace /DeviceRGB /BitsPerComponent 8 ` +
        `/Filter /DCTDecode /Length ${page.bytes.length} >>\n` +
        `stream\n`
    );
    writeBytes(page.bytes);
    writeStr("\nendstream\nendobj\n");
  }

  // Cross-Reference Table (xref)
  const xrefOffset = currentOffset;
  writeStr(`xref\n0 ${totalObjects + 1}\n`);
  writeStr("0000000000 65535 f \n");
  for (let i = 1; i <= totalObjects; i++) {
    const offStr = String(offsets[i]).padStart(10, "0");
    writeStr(`${offStr} 00000 n \n`);
  }

  // Trailer
  writeStr(
    `trailer\n<< /Size ${totalObjects + 1} /Root 1 0 R >>\n` +
      `startxref\n${xrefOffset}\n%%EOF`
  );

  return new Blob(chunks, { type: "application/pdf" });
}

// Proses Konversi & Kompresi Bertahap
convertBtn.addEventListener("click", async () => {
  if (selectedFiles.length === 0) return;

  const targetKB = parseFloat(targetSizeInput.value) || 500;
  const targetBytes = targetKB * 1024;
  const totalOriginalBytes = selectedFiles.reduce((acc, f) => acc + f.size, 0);

  convertBtn.disabled = true;
  resultSection.style.display = "none";
  statusBox.style.display = "block";
  statusBox.textContent = "Memuat gambar ke memori...";

  try {
    const loadedImages = await Promise.all(selectedFiles.map(loadImage));
    const maxNaturalWidth = Math.max(...loadedImages.map((img) => img.naturalWidth));

    const steps = [];
    const widthCandidates = [];

    const startWidth = Math.min(maxNaturalWidth, 2400);
    for (let w = startWidth; w >= MIN_WIDTH_PX; w -= 250) {
      widthCandidates.push(w);
    }
    if (widthCandidates[widthCandidates.length - 1] !== MIN_WIDTH_PX) {
      widthCandidates.push(MIN_WIDTH_PX);
    }

    const qualityCandidates = [0.88, 0.78, 0.68, 0.58, 0.48, 0.40, MIN_QUALITY];

    // 1. Turunkan kualitas perlahan pada resolusi tinggi dulu
    for (const q of [0.88, 0.78, 0.68]) {
      steps.push({ maxWidth: Math.min(maxNaturalWidth, 2000), quality: q });
    }
    // 2. Turunkan resolusi bertahap menuju 1200px sambil menyesuaikan kualitas
    for (const w of widthCandidates) {
      for (const q of qualityCandidates) {
        steps.push({ maxWidth: w, quality: q });
      }
    }

    // Hapus duplikat langkah
    const uniqueSteps = [];
    const seen = new Set();
    for (const s of steps) {
      const key = `${s.maxWidth}_${s.quality}`;
      if (!seen.has(key)) {
        seen.add(key);
        uniqueSteps.push(s);
      }
    }

    let finalPdfBlob = null;
    let finalPages = null;
    let usedStep = null;

    for (let i = 0; i < uniqueSteps.length; i++) {
      const step = uniqueSteps[i];
      statusBox.textContent = `Mengompresi (Percobaan ${i + 1}/${uniqueSteps.length}: Lebar maks ${step.maxWidth}px, Kualitas ${Math.round(step.quality * 100)}%)...`;

      await new Promise((r) => setTimeout(r, 10));

      const compressedPages = loadedImages.map((img) =>
        compressImageToJpeg(img, step.maxWidth, step.quality)
      );
      const pdfBlob = buildPdfFromJpegs(compressedPages);

      finalPdfBlob = pdfBlob;
      finalPages = compressedPages;
      usedStep = step;

      if (pdfBlob.size <= targetBytes) {
        break;
      }
    }

    if (currentPdfUrl) {
      URL.revokeObjectURL(currentPdfUrl);
    }
    currentPdfUrl = URL.createObjectURL(finalPdfBlob);

    sizeBeforeText.textContent = formatBytes(totalOriginalBytes);
    sizeAfterText.textContent = formatBytes(finalPdfBlob.size);

    const isOverLimit = finalPdfBlob.size > targetBytes;
    sizeAfterBox.classList.toggle("over-limit", isOverLimit);
    limitWarning.style.display = isOverLimit ? "block" : "none";

    const actualFirstWidth = finalPages[0].width;
    compressionMeta.textContent = `Total ${finalPages.length} halaman • Lebar hasil: ${actualFirstWidth} px • Kualitas JPEG: ${Math.round(usedStep.quality * 100)}%`;

    previewImg.src = finalPages[0].dataUrl;
    downloadBtn.href = currentPdfUrl;

    statusBox.style.display = "none";
    resultSection.style.display = "block";
  } catch (err) {
    console.error(err);
    statusBox.textContent = "Terjadi kesalahan saat memproses gambar: " + err.message;
  } finally {
    convertBtn.disabled = false;
  }
});