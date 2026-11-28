/* STATE VARIABLES */
let recordedSteps = [];
let currentLivePage = null;
let isExecuting = false;

const VIEWPORT_WIDTH = 1280;
const VIEWPORT_HEIGHT = 800;

/* TAB SWITCHING */
function switchTab(tab) {
  document.querySelectorAll(".tab-btn").forEach((btn) => btn.classList.remove("active"));
  document.querySelectorAll(".tab-content").forEach((c) => c.classList.remove("active"));

  if (tab === "recorder") {
    document.getElementById("tabBtnRecorder").classList.add("active");
    document.getElementById("tabRecorder").classList.add("active");
  } else {
    document.getElementById("tabBtnPlayback").classList.add("active");
    document.getElementById("tabPlayback").classList.add("active");
    loadSavedWorkflows();
  }
}

/* STATUS HELPERS */
function setStatus(text, isLoading = false) {
  const badge = document.getElementById("browserStatusBadge");
  const label = document.getElementById("browserStatusText");
  label.innerText = text;

  if (isLoading) {
    badge.classList.add("loading");
  } else {
    badge.classList.remove("loading");
  }
}

/* ===================================================
   STUDIO RECORDING: INTERACTION & NAVIGATION
=================================================== */

// Navigate to URL
async function navigateToUrl() {
  const urlInput = document.getElementById("urlInput");
  const url = urlInput.value.trim();
  if (!url) return alert("Silakan masukkan URL terlebih dahulu");

  setStatus("Membuka halaman...", true);
  isExecuting = true;

  try {
    const res = await fetch("/api/browser/navigate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ url })
    });
    const data = await res.json();

    if (!data.ok) throw new Error(data.message);

    updateLiveViewport(data.screenshot, data.page);

    // Record this navigation step
    addRecordedStep({
      type: "navigate",
      url: data.step.url,
      description: `Buka ${data.step.url}`,
      screenshotAfter: data.screenshot
    });

    setStatus("Halaman siap", false);
  } catch (err) {
    alert("Gagal membuka halaman: " + err.message);
    setStatus("Error", false);
  } finally {
    isExecuting = false;
  }
}

// Update Viewport Image & Meta
function updateLiveViewport(screenshotUrl, pageInfo) {
  const img = document.getElementById("liveViewportImg");
  const placeholder = document.getElementById("viewportPlaceholder");
  const titleDisplay = document.getElementById("pageTitleDisplay");

  placeholder.style.display = "none";
  img.style.display = "block";
  img.src = `${screenshotUrl}?t=${Date.now()}`;

  currentLivePage = pageInfo;
  if (pageInfo) {
    titleDisplay.innerHTML = `<strong>Halaman:</strong> ${escapeHtml(pageInfo.title)} <span style="color: var(--text-muted); font-size: 11px;">(${escapeHtml(pageInfo.url)})</span>`;
  }
}

// Track Cursor on Viewport
function handleViewportMouseMove(e) {
  const img = document.getElementById("liveViewportImg");
  if (img.style.display === "none") return;

  const rect = img.getBoundingClientRect();
  const scaleX = VIEWPORT_WIDTH / rect.width;
  const scaleY = VIEWPORT_HEIGHT / rect.height;

  const clickX = Math.round((e.clientX - rect.left) * scaleX);
  const clickY = Math.round((e.clientY - rect.top) * scaleY);

  if (clickX >= 0 && clickX <= VIEWPORT_WIDTH && clickY >= 0 && clickY <= VIEWPORT_HEIGHT) {
    document.getElementById("cursorCoordDisplay").innerText = `X: ${clickX}, Y: ${clickY}`;
  }
}

// Handle Direct Click on Viewport Canvas
async function handleViewportClick(e) {
  if (isExecuting) return;
  const img = document.getElementById("liveViewportImg");
  if (img.style.display === "none") return;

  const rect = img.getBoundingClientRect();
  const scaleX = VIEWPORT_WIDTH / rect.width;
  const scaleY = VIEWPORT_HEIGHT / rect.height;

  const x = Math.round((e.clientX - rect.left) * scaleX);
  const y = Math.round((e.clientY - rect.top) * scaleY);

  // Show visual ripple effect at click point
  createRipple(e.clientX, e.clientY);

  setStatus(`Mengeksekusi klik di (${x}, ${y})...`, true);
  isExecuting = true;

  try {
    const res = await fetch("/api/browser/click", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ x, y })
    });
    const data = await res.json();
    if (!data.ok) throw new Error(data.message || "Gagal klik");

    handleSuccessfulClick(data, x, y);
  } catch (err) {
    alert("Gagal melakukan klik: " + err.message);
    setStatus("Error klik", false);
  } finally {
    isExecuting = false;
  }
}

function handleSuccessfulClick(data, x, y) {
  updateLiveViewport(data.screenshot, data.page);

  addRecordedStep({
    type: "click",
    x,
    y,
    description: `Klik di koordinat (${x}, ${y})`,
    screenshotBefore: data.screenshots ? data.screenshots.before : null,
    screenshotAfter: data.screenshots ? data.screenshots.after : data.screenshot
  });

  setStatus("Klik berhasil", false);
}

// Visual Ripple Animation
function createRipple(clientX, clientY) {
  const container = document.getElementById("viewportContainer");
  const containerRect = container.getBoundingClientRect();

  const ripple = document.createElement("div");
  ripple.className = "click-ripple";
  ripple.style.left = `${clientX - containerRect.left}px`;
  ripple.style.top = `${clientY - containerRect.top}px`;

  container.appendChild(ripple);
  setTimeout(() => ripple.remove(), 700);
}

// Scroll Action
async function performScroll(deltaY) {
  if (isExecuting) return;
  setStatus(`Scrolling ${deltaY}px...`, true);
  isExecuting = true;

  try {
    const res = await fetch("/api/browser/scroll", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ deltaY })
    });
    const data = await res.json();
    if (!data.ok) throw new Error(data.message);

    updateLiveViewport(data.screenshot, data.page);

    addRecordedStep({
      type: "scroll",
      deltaY,
      description: `Scroll ${deltaY > 0 ? "Bawah" : "Atas"} (${deltaY}px)`,
      screenshotAfter: data.screenshot
    });

    setStatus("Scroll selesai", false);
  } catch (err) {
    alert("Gagal scroll: " + err.message);
    setStatus("Error scroll", false);
  } finally {
    isExecuting = false;
  }
}

// Wait Action
async function performWait(delayMs) {
  if (isExecuting) return;
  setStatus(`Menunggu ${delayMs / 1000} detik...`, true);
  isExecuting = true;

  try {
    const res = await fetch("/api/browser/wait", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ delayMs })
    });
    const data = await res.json();
    if (!data.ok) throw new Error(data.message);

    updateLiveViewport(data.screenshot, data.page);

    addRecordedStep({
      type: "wait",
      delayMs,
      description: `Tunggu ${delayMs / 1000}s`,
      screenshotAfter: data.screenshot
    });

    setStatus("Selesai menunggu", false);
  } catch (err) {
    alert("Gagal tunggu: " + err.message);
    setStatus("Error", false);
  } finally {
    isExecuting = false;
  }
}

// Refresh Current State
async function refreshPageState() {
  setStatus("Menyegarkan halaman...", true);
  try {
    const res = await fetch("/api/browser/state");
    const data = await res.json();
    if (data.ok) {
      updateLiveViewport(data.screenshot, data.page);
      setStatus("Siap", false);
    }
  } catch (e) {
    setStatus("Error", false);
  }
}

// Reset Browser Tab
async function resetBrowserPage() {
  if (!confirm("Reset halaman browser ke about:blank?")) return;
  setStatus("Mereset...", true);
  try {
    const res = await fetch("/api/browser/reset", { method: "POST" });
    const data = await res.json();
    if (data.ok) {
      updateLiveViewport(data.screenshot, { title: "Blank Page", url: "about:blank" });
      setStatus("Tab direset", false);
    }
  } catch (e) {
    setStatus("Error", false);
  }
}

/* TYPE TEXT MODAL */
function openTypeModal() {
  document.getElementById("typeModal").classList.add("active");
  document.getElementById("typeTextInput").focus();
}

function closeTypeModal() {
  document.getElementById("typeModal").classList.remove("active");
}

async function submitTypeText() {
  const input = document.getElementById("typeTextInput");
  const text = input.value;
  const clearFirst = document.getElementById("typeClearFirst").checked;
  const pressEnter = document.getElementById("typePressEnter").checked;

  if (!text) return alert("Teks tidak boleh kosong");
  closeTypeModal();

  setStatus(`Mengetik "${text}"...`, true);
  isExecuting = true;

  try {
    const res = await fetch("/api/browser/type", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text, clearFirst, pressEnter })
    });
    const data = await res.json();
    if (!data.ok) throw new Error(data.message);

    updateLiveViewport(data.screenshot, data.page);

    addRecordedStep({
      type: "type",
      text,
      clearFirst,
      pressEnter,
      description: `Ketik "${text}"${pressEnter ? " [Enter]" : ""}`,
      screenshotAfter: data.screenshot
    });

    input.value = "";
    setStatus("Teks terkirim", false);
  } catch (err) {
    alert("Gagal mengetik: " + err.message);
    setStatus("Error", false);
  } finally {
    isExecuting = false;
  }
}

/* ===================================================
   RECORDED STEPS MANAGEMENT
=================================================== */

function addRecordedStep(step) {
  recordedSteps.push(step);
  renderRecordedSteps();
}

function removeRecordedStep(index) {
  recordedSteps.splice(index, 1);
  renderRecordedSteps();
}

function clearRecordedSteps() {
  if (recordedSteps.length === 0) return;
  if (!confirm("Hapus semua langkah yang sudah terekam?")) return;
  recordedSteps = [];
  renderRecordedSteps();
}

function renderRecordedSteps() {
  const container = document.getElementById("timelineStepsList");
  const countBadge = document.getElementById("stepCountBadge");

  countBadge.innerText = `${recordedSteps.length} Langkah`;

  if (recordedSteps.length === 0) {
    container.innerHTML = `
      <div class="empty-timeline">
        <span>📝</span>
        <p>Belum ada langkah rekaman.</p>
        <p>Buka URL dan klik pada halaman untuk merekam aksi.</p>
      </div>
    `;
    return;
  }

  container.innerHTML = recordedSteps
    .map((step, idx) => {
      let icon = "🌐";
      if (step.type === "click") icon = "🖱️";
      if (step.type === "type") icon = "⌨️";
      if (step.type === "scroll") icon = "📜";
      if (step.type === "wait") icon = "⏱️";

      const thumb = step.screenshotAfter || step.screenshotBefore;

      return `
      <div class="step-item">
        <div class="step-badge">${idx + 1}</div>
        <div class="step-details">
          <div class="step-title">
            <span>${icon}</span>
            <span>${escapeHtml(step.type.toUpperCase())}</span>
          </div>
          <div class="step-desc" title="${escapeHtml(step.description || "")}">
            ${escapeHtml(step.description || "")}
          </div>
        </div>
        ${thumb ? `<img src="${thumb}" class="step-thumb" title="Lihat Screenshot" onclick="openImageModal('${thumb}')">` : ""}
        <button class="btn-danger" style="padding: 2px 6px;" onclick="removeRecordedStep(${idx})" title="Hapus step ini">&times;</button>
      </div>
    `;
    })
    .join("");

  // Scroll to bottom
  container.scrollTop = container.scrollHeight;
}

// Save Workflow to Backend
async function saveWorkflow() {
  const nameInput = document.getElementById("workflowNameInput");
  const name = nameInput.value.trim();

  if (!name) return alert("Silakan beri nama untuk rekaman ini!");
  if (recordedSteps.length === 0) return alert("Belum ada langkah yang direkam!");

  try {
    const res = await fetch("/api/workflows", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name,
        steps: recordedSteps
      })
    });
    const data = await res.json();
    if (!data.ok) throw new Error(data.message);

    alert(`🎉 Berhasil! Workflow "${name}" telah disimpan dengan ${recordedSteps.length} langkah.`);
    nameInput.value = "";
  } catch (err) {
    alert("Gagal menyimpan workflow: " + err.message);
  }
}

// Test Play Current Recorded Steps Directly
function testPlayRecordedSteps() {
  if (recordedSteps.length === 0) return alert("Belum ada langkah rekaman untuk di-test!");
  switchTab("playback");
  executePlaybackSteps(recordedSteps, "Test Run Rekaman Terkini");
}

/* ===================================================
   TAB 2: PLAYBACK & WORKFLOW EXECUTION
=================================================== */

// Load Saved Workflows List
async function loadSavedWorkflows() {
  const container = document.getElementById("savedWorkflowsList");
  try {
    const res = await fetch("/api/workflows");
    const data = await res.json();

    if (!data.ok || !data.workflows || data.workflows.length === 0) {
      container.innerHTML = `
        <p style="font-size: 13px; color: var(--text-muted); text-align: center; padding: 20px 0;">
          Belum ada workflow yang disimpan.<br>Rekam langkah di tab "Studio Recording".
        </p>
      `;
      return;
    }

    container.innerHTML = data.workflows
      .map(
        (wf) => `
      <div class="workflow-card">
        <div class="wf-header">
          <span class="wf-title">${escapeHtml(wf.name)}</span>
          <button class="btn-danger" onclick="deleteWorkflow('${wf.id}', event)">Hapus</button>
        </div>
        <div class="wf-meta">
          <span>📋 ${wf.steps ? wf.steps.length : 0} Langkah</span>
          <span>📅 ${new Date(wf.updatedAt || wf.createdAt).toLocaleDateString()}</span>
        </div>
        <div class="wf-actions">
          <button class="btn-primary" style="width: 100%; justify-content: center; font-size: 13px; padding: 8px;" onclick="playWorkflowById('${wf.id}')">
            ▶️ Jalankan Otomasi
          </button>
        </div>
      </div>
    `
      )
      .join("");
  } catch (err) {
    container.innerHTML = `<p style="color: var(--accent-red); font-size: 13px;">Gagal memuat workflow: ${err.message}</p>`;
  }
}

// Delete Workflow
async function deleteWorkflow(id, event) {
  event.stopPropagation();
  if (!confirm("Apakah Anda yakin ingin menghapus workflow ini?")) return;

  try {
    const res = await fetch(`/api/workflows/${id}`, { method: "DELETE" });
    const data = await res.json();
    if (data.ok) {
      loadSavedWorkflows();
    }
  } catch (err) {
    alert("Gagal menghapus: " + err.message);
  }
}

// Play by Saved Workflow ID
async function playWorkflowById(id) {
  try {
    const res = await fetch("/api/workflows");
    const data = await res.json();
    const wf = data.workflows.find((w) => w.id === id);
    if (!wf) return alert("Workflow tidak ditemukan!");

    executePlaybackSteps(wf.steps, wf.name);
  } catch (err) {
    alert("Gagal menjalankan workflow: " + err.message);
  }
}

// Main Playback Runner Function
async function executePlaybackSteps(steps, title) {
  const feed = document.getElementById("playbackStepsFeed");
  const progressBanner = document.getElementById("progressBanner");
  const progressStatusText = document.getElementById("progressStatusText");
  const progressStepCount = document.getElementById("progressStepCount");
  const progressBarFill = document.getElementById("progressBarFill");
  const finalCard = document.getElementById("finalResultCard");

  // Reset UI
  finalCard.style.display = "none";
  progressBanner.style.display = "flex";
  progressBarFill.style.width = "0%";
  progressStatusText.innerText = `Memulai "${title}"...`;
  progressStepCount.innerText = `0 / ${steps.length} Langkah`;

  feed.innerHTML = `
    <div style="padding: 10px; color: var(--text-secondary); font-size: 13px;">
      🚀 <strong>Memulai eksekusi otomatis:</strong> ${escapeHtml(title)} (${steps.length} langkah)...
    </div>
  `;

  // Request batch execution
  try {
    const startTime = Date.now();
    const res = await fetch("/api/workflows/play", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ steps })
    });
    const result = await res.json();

    if (!result.ok) throw new Error(result.message);

    // Render each step result card
    feed.innerHTML = "";
    result.steps.forEach((stepLog, idx) => {
      const isSuccess = stepLog.status === "success";
      const durationSec = (stepLog.durationMs / 1000).toFixed(1);

      const card = document.createElement("div");
      card.className = `play-step-card ${isSuccess ? "success" : "error"}`;

      let diffHtml = "";
      if (stepLog.screenshotBefore || stepLog.screenshotAfter) {
        diffHtml = `
          <div class="step-image-diff">
            ${
              stepLog.screenshotBefore
                ? `
              <div class="diff-box">
                <span class="diff-label">🔴 Sebelum Aksi (Titik Merah = Target Klik):</span>
                <img src="${stepLog.screenshotBefore}" class="diff-img" onclick="openImageModal('${stepLog.screenshotBefore}')" alt="Before">
              </div>
            `
                : ""
            }
            ${
              stepLog.screenshotAfter
                ? `
              <div class="diff-box">
                <span class="diff-label">🟢 Sesudah Aksi:</span>
                <img src="${stepLog.screenshotAfter}" class="diff-img" onclick="openImageModal('${stepLog.screenshotAfter}')" alt="After">
              </div>
            `
                : ""
            }
          </div>
        `;
      }

      card.innerHTML = `
        <div class="play-step-header">
          <div class="play-step-info">
            <div class="play-step-num">${stepLog.index}</div>
            <div>
              <div class="play-step-title">${escapeHtml(stepLog.description || stepLog.type)}</div>
              <div class="play-step-meta">
                ${stepLog.page ? `Halaman: ${escapeHtml(stepLog.page.title)} | ` : ""}
                Status: <strong>${isSuccess ? "Berhasil ✓" : "Gagal ✗"}</strong>
              </div>
            </div>
          </div>
          <div style="font-size: 12px; color: var(--text-secondary); font-family: monospace;">
            ⏱️ ${durationSec}s
          </div>
        </div>
        ${diffHtml}
      `;
      feed.appendChild(card);
    });

    // Update Progress Bar
    progressBarFill.style.width = "100%";
    progressStatusText.innerText = result.status === "completed" ? "Selesai Sempurna! 🎉" : "Selesai dengan kendala";
    progressStepCount.innerText = `${result.executedSteps} / ${result.totalSteps} Selesai`;

    // SHOW FINAL RESULT CARD (HASIL AKHIR WEBSITE)
    if (result.finalScreenshot) {
      document.getElementById("finalDurationStat").innerText = `⏱️ Total Waktu: ${(result.totalDurationMs / 1000).toFixed(1)}s`;
      document.getElementById("finalStepsStat").innerText = `✅ Langkah Sukses: ${result.executedSteps}/${result.totalSteps}`;
      document.getElementById("finalUrlBar").innerText = `🌐 URL Akhir: ${result.finalPage ? result.finalPage.url : "-"}`;
      document.getElementById("finalScreenshotImg").src = result.finalScreenshot;
      finalCard.style.display = "flex";

      // Smooth scroll to top of runner panel
      finalCard.scrollIntoView({ behavior: "smooth" });
    }
  } catch (err) {
    feed.innerHTML = `
      <div class="play-step-card error">
        <div class="play-step-title" style="color: var(--accent-red);">❌ Eksekusi Gagal</div>
        <p style="font-size: 13px;">${escapeHtml(err.message)}</p>
      </div>
    `;
    progressStatusText.innerText = "Eksekusi Terhenti Karena Error";
  }
}

/* IMAGE MODAL */
function openImageModal(src) {
  const modal = document.getElementById("imageModal");
  const target = document.getElementById("imageModalTarget");
  target.src = src;
  modal.classList.add("active");
}

function closeImageModal() {
  document.getElementById("imageModal").classList.remove("active");
}

/* HELPER: ESCAPE HTML */
function escapeHtml(str) {
  if (!str) return "";
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

/* INIT ON LOAD */
window.addEventListener("DOMContentLoaded", () => {
  // Check if browser has an initial state
  refreshPageState();
});
