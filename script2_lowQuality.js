// Ensure PDF.js worker is configured
if (window["pdfjs-dist/build/pdf"]) {
  const pdfjsLib = window["pdfjs-dist/build/pdf"];
  pdfjsLib.GlobalWorkerOptions.workerSrc = "pdf.worker.min.js";
}

// Modal Elements
const modal = document.getElementById("error-modal");
const modalMessage = document.getElementById("modal-message");
const modalClose = document.getElementById("modal-close");
const modalOkBtn = document.getElementById("modal-ok-btn");

const state = {
  tenth: { file: null, url: null },
  twelfth: { file: null, url: null },
  graduation: { file: null, url: null },
};

// Document input definitions
const docs = [
  {
    id: "tenth",
    inputId: "file-tenth",
    rowId: "row-tenth",
    nameId: "name-tenth",
    dlBtnId: "dl-tenth",
  },
  {
    id: "twelfth",
    inputId: "file-twelfth",
    rowId: "row-twelfth",
    nameId: "name-twelfth",
    dlBtnId: "dl-twelfth",
  },
  {
    id: "graduation",
    inputId: "file-graduation",
    rowId: "row-graduation",
    nameId: "name-graduation",
    dlBtnId: "dl-graduation",
  },
];

docs.forEach((doc) => {
  const inputEl = document.getElementById(doc.inputId);

  inputEl.addEventListener("change", (e) => {
    if (e.target.files && e.target.files.length > 0) {
      handleFileSelect(doc, e.target.files[0], inputEl);
    }
  });

  const dlBtn = document.getElementById(doc.dlBtnId);

  dlBtn.addEventListener("click", () => {
    const fileState = state[doc.id];
    if (fileState && fileState.url) {
      const a = document.createElement("a");
      a.href = fileState.url;
      a.download = fileState.file.name;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
    }
  });
});

// Modal functions
function showModal(message) {
  modalMessage.innerText = message;
  modal.style.display = "block";
}

function closeModal() {
  modal.style.display = "none";
}

modalClose.addEventListener("click", closeModal);
modalOkBtn.addEventListener("click", closeModal);

window.addEventListener("click", (e) => {
  if (e.target === modal) {
    closeModal();
  }
});

// Revoke old file URL
function revokeOldUrl(docId) {
  if (state[docId] && state[docId].url) {
    URL.revokeObjectURL(state[docId].url);
    state[docId].url = null;
  }
}

// Handle file selection
async function handleFileSelect(docKeyInfo, file, inputEl) {
  const rowEl = document.getElementById(docKeyInfo.rowId);
  const statusEl = rowEl.querySelector(".doc-status");
  const nameEl = document.getElementById(docKeyInfo.nameId);
  const dlBtn = document.getElementById(docKeyInfo.dlBtnId);

  revokeOldUrl(docKeyInfo.id);
  dlBtn.disabled = true;

  statusEl.className = "doc-status status-validating";
  statusEl.innerText = "Validating...";
  nameEl.innerText = file.name;

  try {
    if (file.size === 0) throw new Error("File is empty.");

    const text = await extractTextFromFile(file);

    if (!text || text.trim().length === 0) {
      throw new Error("File unreadable.");
    }

    const validation = validateFile(text);

    const missing = [];
    if (!validation.hasEmail) missing.push("Email");
    if (!validation.hasMobile) missing.push("Mobile Number");
    if (!validation.hasInstitution) missing.push("Institution Name");

    if (missing.length > 0) {
      throw new Error(`Missing: ${missing.join(", ")}`);
    }

    // Success
    state[docKeyInfo.id] = {
      file: file,
      url: URL.createObjectURL(file),
    };

    statusEl.className = "doc-status status-valid";
    statusEl.innerText = "Ready";
    dlBtn.disabled = false;
  } catch (error) {
    state[docKeyInfo.id] = { file: null, url: null };

    statusEl.className = "doc-status status-pending";
    statusEl.innerText = "Pending";
    nameEl.innerText = "";
    inputEl.value = "";

    showModal(error.message || "Invalid file.");
  }
}

// Detect file type
async function extractTextFromFile(file) {
  const name = file.name.toLowerCase();

  if (name.endsWith(".pdf")) {
    return await extractPdfText(file);
  } else {
    throw new Error("Only PDF allowed.");
  }
}

// 🔥 Blur Detection
function isImageBlurry(canvas) {
  const ctx = canvas.getContext("2d");
  const { width, height } = canvas;

  const imageData = ctx.getImageData(0, 0, width, height);
  const data = imageData.data;

  let gray = [];

  for (let i = 0; i < data.length; i += 4) {
    const g = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
    gray.push(g);
  }

  let mean = gray.reduce((a, b) => a + b, 0) / gray.length;

  let variance = 0;
  for (let i = 0; i < gray.length; i++) {
    variance += Math.pow(gray[i] - mean, 2);
  }

  variance /= gray.length;

  return variance < 400; // threshold
}

// PDF + OCR
async function extractPdfText(file) {
  if (!window["pdfjs-dist/build/pdf"]) {
    throw new Error("PDF library not loaded.");
  }

  const pdfjsLib = window["pdfjs-dist/build/pdf"];

  return new Promise((resolve, reject) => {
    const reader = new FileReader();

    reader.onload = async function () {
      try {
        const typedarray = new Uint8Array(this.result);
        const pdf = await pdfjsLib.getDocument(typedarray).promise;

        let fullText = "";

        for (let i = 1; i <= pdf.numPages; i++) {
          const page = await pdf.getPage(i);

          const textContent = await page.getTextContent();
          const pageText = textContent.items.map((item) => item.str).join(" ");

          // If already readable text → use it
          if (pageText.trim().length > 50) {
            fullText += pageText + "\n";
            continue;
          }

          // OCR fallback
          const viewport = page.getViewport({ scale: 2 });

          const canvas = document.createElement("canvas");
          const context = canvas.getContext("2d");

          canvas.width = viewport.width;
          canvas.height = viewport.height;

          // ❌ Low resolution reject
          if (canvas.width < 800 || canvas.height < 800) {
            throw new Error("Low resolution PDF. Upload a clear scan.");
          }

          await page.render({
            canvasContext: context,
            viewport: viewport,
          }).promise;

          // ❌ Blur reject
          if (isImageBlurry(canvas)) {
            throw new Error("PDF is blurry. Upload a clearer image.");
          }

          const result = await Tesseract.recognize(canvas, "eng");

          // ❌ OCR weak
          if (result.data.confidence < 60) {
            throw new Error("Not readable. Upload better quality.");
          }

          fullText += result.data.text + "\n";
        }

        resolve(fullText);
      } catch (err) {
        reject(err);
      }
    };

    reader.onerror = () => reject(new Error("File reading error."));
    reader.readAsArrayBuffer(file);
  });
}

// Validation
function validateFile(text) {
  const words = text
    .trim()
    .split(/\s+/)
    .filter((w) => w.length > 0);

  // ❌ Weak content
  if (words.length < 50 || text.length < 300) {
    throw new Error("Document content too weak.");
  }

  const emailRegex = /[a-zA-Z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/i;
  const mobileRegex = /(\+91[\-\s]?)?[6-9]\d{9}\b/;
  const institutionRegex = /(school|college|university|institute)/i;

  return {
    hasEmail: emailRegex.test(text),
    hasMobile: mobileRegex.test(text),
    hasInstitution: institutionRegex.test(text),
  };
}
