if (window['pdfjs-dist/build/pdf']) {
    const pdfjsLib = window['pdfjs-dist/build/pdf'];
    pdfjsLib.GlobalWorkerOptions.workerSrc = 'pdf.worker.min.js';
}

const modal = document.getElementById('error-modal');
const modalMessage = document.getElementById('modal-message');
const modalClose = document.getElementById('modal-close');
const modalOkBtn = document.getElementById('modal-ok-btn');

const state = {
    tenth: { file: null, url: null },
    twelfth: { file: null, url: null },
    graduation: { file: null, url: null }
};

const docs = [
    { id: 'tenth', inputId: 'file-tenth', rowId: 'row-tenth', nameId: 'name-tenth', dlBtnId: 'dl-tenth' },
    { id: 'twelfth', inputId: 'file-twelfth', rowId: 'row-twelfth', nameId: 'name-twelfth', dlBtnId: 'dl-twelfth' },
    { id: 'graduation', inputId: 'file-graduation', rowId: 'row-graduation', nameId: 'name-graduation', dlBtnId: 'dl-graduation' }
];

docs.forEach(doc => {
    const inputEl = document.getElementById(doc.inputId);

    inputEl.addEventListener('change', (e) => {
        if (e.target.files && e.target.files.length > 0) {
            handleFileSelect(doc, e.target.files[0], inputEl);
        }
    });

    const dlBtn = document.getElementById(doc.dlBtnId);

    dlBtn.addEventListener('click', () => {
        const fileState = state[doc.id];
        if (fileState && fileState.url) {
            const a = document.createElement('a');
            a.href = fileState.url;
            a.download = fileState.file.name;
            document.body.appendChild(a);
            a.click();
            document.body.removeChild(a);
        }
    });
});

function showModal(message) {
    modalMessage.innerText = message;
    modal.style.display = 'block';
}

function closeModal() {
    modal.style.display = 'none';
}

modalClose.addEventListener('click', closeModal);
modalOkBtn.addEventListener('click', closeModal);

window.addEventListener('click', (e) => {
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
    const statusEl = rowEl.querySelector('.doc-status');
    const nameEl = document.getElementById(docKeyInfo.nameId);
    const dlBtn = document.getElementById(docKeyInfo.dlBtnId);

    revokeOldUrl(docKeyInfo.id);
    dlBtn.disabled = true;

    statusEl.className = 'doc-status status-validating';
    statusEl.innerText = 'Validating...';
    nameEl.innerText = file.name;

    try {
        if (file.size === 0) throw new Error('File is empty.');

        const text = await extractTextFromFile(file);

        if (!text || text.trim().length === 0) {
            throw new Error('File quality is poor or unreadable');
        }

        const validation = validateFile(text);

        const missing = [];
        if (!validation.hasEmail) missing.push('Email');
        if (!validation.hasMobile) missing.push('Mobile Number');
        if (!validation.hasInstitution) missing.push('Institution Name');

        if (missing.length > 0) {
            throw new Error('Please check the document');
        }

        // Success
        state[docKeyInfo.id] = {
            file: file,
            url: URL.createObjectURL(file)
        };

        statusEl.className = 'doc-status status-valid';
        statusEl.innerText = 'Ready';
        dlBtn.disabled = false;

    } catch (error) {
        state[docKeyInfo.id] = { file: null, url: null };

        statusEl.className = 'doc-status status-pending';
        statusEl.innerText = 'Pending';
        nameEl.innerText = '';
        inputEl.value = '';

        showModal(error.message || 'The file you uploaded is not in the correct format.');
    }
}

// Detect file type
async function extractTextFromFile(file) {
    const name = file.name.toLowerCase();

    if (name.endsWith('.pdf')) {
        return await extractPdfText(file);
    } else {
        throw new Error('Only PDF allowed.');
    }
}

// PDF + OCR
async function extractPdfText(file) {
    if (!window['pdfjs-dist/build/pdf']) {
        throw new Error('PDF library not loaded.');
    }

    const pdfjsLib = window['pdfjs-dist/build/pdf'];

    return new Promise((resolve, reject) => {
        const reader = new FileReader();

        reader.onload = async function () {
            try {
                const typedarray = new Uint8Array(this.result);
                const pdf = await pdfjsLib.getDocument(typedarray).promise;

                let fullText = '';

                for (let i = 1; i <= pdf.numPages; i++) {
                    const page = await pdf.getPage(i);

                    const textContent = await page.getTextContent();
                    const pageText = textContent.items.map(item => item.str).join(' ');

                    if (pageText.trim().length > 0) {
                        fullText += pageText + '\n';
                        continue;
                    }

                    // OCR fallback
                    const viewport = page.getViewport({ scale: 2 });

                    const canvas = document.createElement('canvas');
                    const context = canvas.getContext('2d');

                    canvas.width = viewport.width;
                    canvas.height = viewport.height;

                    await page.render({
                        canvasContext: context,
                        viewport: viewport
                    }).promise;

                    const result = await Tesseract.recognize(canvas, 'eng');
                    fullText += result.data.text + '\n';
                }

                resolve(fullText);

            } catch (err) {
                reject(new Error('File quality is poor or unreadable'));
            }
        };

        reader.onerror = () => reject(new Error('File reading error.'));
        reader.readAsArrayBuffer(file);
    });
}

// Validation
function validateFile(text) {
    const words = text.trim().split(/\s+/).filter(word => word.length > 0);
    const lowerText = text.toLowerCase();

    // 🔴 Quality check
    if (words.length < 50 || text.length < 300) {
        throw new Error('Low quality/Invalid document');
    }

    // 📧 Email
    const emailRegex = /[a-zA-Z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/i;
    const hasEmail = emailRegex.test(text);

    // 📱 Mobile
    const mobileRegex = /(\+91[\-\s]?)?[6-9]\d{9}\b/;
    const hasMobile = mobileRegex.test(text);

    // 🏫 Institution
    const institutionRegex = /(school|college|university|institute)/i;
    const hasInstitution = institutionRegex.test(lowerText);

    return {
        hasEmail,
        hasMobile,
        hasInstitution
    };
}