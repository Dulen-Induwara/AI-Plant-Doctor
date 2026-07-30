document.addEventListener('DOMContentLoaded', () => {
  const uploadArea = document.getElementById('upload-area');
  const fileInput = document.getElementById('file-input');
  const previewArea = document.getElementById('preview-area');
  const previewImg = document.getElementById('preview-img');
  const analyzeBtn = document.getElementById('analyze-btn');
  const cancelBtn = document.getElementById('cancel-btn');
  const newScanBtn = document.getElementById('new-scan-btn');
  
  const loadingArea = document.getElementById('loading-area');
  const resultsArea = document.getElementById('results-area');
  const errorArea = document.getElementById('error-area');

  let selectedFile = null;

  uploadArea.addEventListener('click', () => fileInput.click());
  uploadArea.addEventListener('dragover', (e) => { e.preventDefault(); uploadArea.style.borderColor = 'var(--emerald)'; uploadArea.style.background = '#ECFDF5'; });
  uploadArea.addEventListener('dragleave', () => { uploadArea.style.borderColor = 'var(--border)'; uploadArea.style.background = 'var(--cream)'; });
  uploadArea.addEventListener('drop', (e) => {
    e.preventDefault();
    uploadArea.style.borderColor = 'var(--border)';
    uploadArea.style.background = 'var(--cream)';
    if (e.dataTransfer.files.length) handleFile(e.dataTransfer.files[0]);
  });
  fileInput.addEventListener('change', (e) => { if (e.target.files.length) handleFile(e.target.files[0]); });

  function handleFile(file) {
    if (!file.type.startsWith('image/')) return showError('Invalid file type. Please submit an image.');
    if (file.size > 5 * 1024 * 1024) return showError('File exceeds 5MB limit.');
    
    selectedFile = file;
    previewImg.src = URL.createObjectURL(file);
    uploadArea.style.display = 'none';
    previewArea.style.display = 'block';
    hideError();
  }

  function resetUI() {
    selectedFile = null;
    fileInput.value = '';
    previewImg.src = '';
    uploadArea.style.display = 'block';
    previewArea.style.display = 'none';
    loadingArea.style.display = 'none';
    resultsArea.style.display = 'none';
    hideError();
  }

  function showError(msg) {
    errorArea.textContent = msg;
    errorArea.style.display = 'block';
  }
  function hideError() { errorArea.style.display = 'none'; }

  cancelBtn.addEventListener('click', resetUI);
  newScanBtn.addEventListener('click', resetUI);

    analyzeBtn.addEventListener('click', async () => {
    if (!selectedFile) return;

    previewArea.style.display = 'none';
    loadingArea.style.display = 'block';
    hideError();

    const formData = new FormData();
    formData.append('specimen', selectedFile);

    try {
      const res = await fetch('/api/diagnose', { method: 'POST', body: formData });
      
      // 🛡️ VETERAN MOVE: Check if the server actually returned JSON
      const contentType = res.headers.get("content-type");
      if (!contentType || !contentType.includes("application/json")) {
         throw new Error("Server returned HTML. Did you start the Node server with 'node server.js'?");
      }

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Diagnostic sequence failed.');
      
      renderReport(data);
    } catch (err) {
      loadingArea.style.display = 'none';
      showError(err.message);
      previewArea.style.display = 'block'; // Show preview again so they can retry
    }
  });

  function renderReport(data) {
    loadingArea.style.display = 'none';
    resultsArea.style.display = 'block';

    document.getElementById('ref-num').textContent = Math.floor(1000 + Math.random() * 9000);

    const statusMap = { healthy: 'Optimal Health', diseased: 'Pathology Detected', unclear: 'Inconclusive' };
    const statusEl = document.getElementById('res-status');
    statusEl.textContent = statusMap[data.status] || data.status;
    statusEl.style.color = data.status === 'healthy' ? 'var(--success)' : data.status === 'diseased' ? 'var(--danger)' : 'var(--gold)';

    document.getElementById('res-species').textContent = data.species;
    
    const severityEl = document.getElementById('res-severity');
    severityEl.textContent = data.severity || 'N/A';
    severityEl.style.color = data.severity === 'High' ? 'var(--danger)' : data.severity === 'Medium' ? 'var(--gold)' : 'var(--success)';

    document.getElementById('res-notes').textContent = data.clinical_notes;

    const treatmentList = document.getElementById('res-treatment');
    const preventionList = document.getElementById('res-prevention');
    treatmentList.innerHTML = '';
    preventionList.innerHTML = '';

    if (data.prescription) data.prescription.forEach(item => {
      const li = document.createElement('li'); li.textContent = item; treatmentList.appendChild(li);
    });
    if (data.prophylaxis) data.prophylaxis.forEach(item => {
      const li = document.createElement('li'); li.textContent = item; preventionList.appendChild(li);
    });
  }
});