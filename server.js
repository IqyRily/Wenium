const express = require("express");
const fs = require("fs");
const path = require("path");
const puppeteerExtra = require("puppeteer-extra");
const StealthPlugin = require("puppeteer-extra-plugin-stealth");

puppeteerExtra.use(StealthPlugin());

const PORT = process.env.PORT || 3000;
const SCREEN_DIR = path.join(__dirname, "screenshots");
const PUBLIC_DIR = path.join(__dirname, "public");
const DATA_DIR = path.join(__dirname, "data");
const WORKFLOWS_FILE = path.join(DATA_DIR, "workflows.json");

if (!fs.existsSync(SCREEN_DIR)) fs.mkdirSync(SCREEN_DIR, { recursive: true });
if (!fs.existsSync(PUBLIC_DIR)) fs.mkdirSync(PUBLIC_DIR, { recursive: true });
if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
if (!fs.existsSync(WORKFLOWS_FILE)) fs.writeFileSync(WORKFLOWS_FILE, "[]", "utf-8");

const VIEWPORT = { width: 1280, height: 800 };

let browserInstance = null;
let activePage = null;

function filename(prefix) {
  return `${prefix}-${Date.now()}-${Math.floor(Math.random() * 1000)}.png`;
}

// Find Chrome executable path depending on environment
function getChromeExecutablePath() {
  if (process.env.PUPPETEER_EXECUTABLE_PATH) {
    return process.env.PUPPETEER_EXECUTABLE_PATH;
  }
  const possiblePaths = [
    "/usr/bin/google-chrome-stable",
    "/usr/bin/google-chrome",
    "/usr/bin/chromium-browser",
    "/usr/bin/chromium",
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
  ];
  for (const p of possiblePaths) {
    if (fs.existsSync(p)) return p;
  }
  return undefined;
}

// Ensure browser and active page are running and healthy
async function getBrowserAndPage() {
  if (browserInstance && browserInstance.isConnected() && activePage && !activePage.isClosed()) {
    return { browser: browserInstance, page: activePage };
  }

  const remoteUrl = process.env.CHROME_URL || "http://localhost:9222";
  try {
    browserInstance = await puppeteerExtra.connect({ browserURL: remoteUrl });
    console.log(`Connected to existing Chrome at ${remoteUrl}`);
  } catch (err) {
    const execPath = getChromeExecutablePath();
    console.log(`Remote Chrome not reachable. Launching browser instance (Exec: ${execPath || "default bundled"})...`);

    const isHeadless = process.env.HEADLESS !== "false";
    browserInstance = await puppeteerExtra.launch({
      headless: isHeadless ? "new" : false,
      executablePath: execPath,
      args: [
        "--no-sandbox",
        "--disable-setuid-sandbox",
        "--disable-dev-shm-usage",
        "--disable-accelerated-2d-canvas",
        "--no-first-run",
        "--no-zygote",
        "--disable-gpu",
        `--window-size=${VIEWPORT.width},${VIEWPORT.height}`
      ],
      defaultViewport: VIEWPORT
    });
  }

  const pages = await browserInstance.pages();
  activePage = pages.length > 0 ? pages[0] : await browserInstance.newPage();
  await activePage.setViewport(VIEWPORT);

  activePage.on("close", () => {
    activePage = null;
  });

  return { browser: browserInstance, page: activePage };
}

/* DRAW & REMOVE CLICK DOT INDICATOR */
async function drawDot(page, x, y) {
  try {
    await page.evaluate(({ x, y }) => {
      const old = document.getElementById("debug-click-dot");
      if (old) old.remove();

      const dot = document.createElement("div");
      dot.id = "debug-click-dot";
      dot.style.position = "fixed";
      dot.style.left = `${x}px`;
      dot.style.top = `${y}px`;
      dot.style.width = "22px";
      dot.style.height = "22px";
      dot.style.backgroundColor = "rgba(239, 68, 68, 0.85)";
      dot.style.border = "3px solid #ffffff";
      dot.style.boxShadow = "0 0 10px rgba(0,0,0,0.6)";
      dot.style.borderRadius = "50%";
      dot.style.zIndex = "99999999";
      dot.style.pointerEvents = "none";
      dot.style.transform = "translate(-50%, -50%)";
      dot.style.transition = "transform 0.15s ease-out";

      document.body.appendChild(dot);
    }, { x, y });
  } catch (e) {
    // ignore evaluate errors on detached frames
  }
}

async function removeDot(page) {
  try {
    await page.evaluate(() => {
      const old = document.getElementById("debug-click-dot");
      if (old) old.remove();
    });
  } catch (e) {
    // ignore
  }
}

/* CLOUDFLARE & CHALLENGE WAIT */
async function waitForCloudflare(page) {
  try {
    await page.waitForFunction(() => {
      const text = (document.body && document.body.innerText ? document.body.innerText.toLowerCase() : "");
      if (
        text.includes("checking your browser") ||
        text.includes("verify you are human") ||
        text.includes("cf-challenge") ||
        text.includes("just a moment")
      ) {
        return false;
      }
      return document.readyState === "complete";
    }, { timeout: 15000 });
    return true;
  } catch {
    return false;
  }
}

/* PAGE INFO HELPER */
async function getPageInfo(page) {
  try {
    return await page.evaluate(() => ({
      title: document.title || "No Title",
      url: location.href,
      width: window.innerWidth,
      height: window.innerHeight
    }));
  } catch (e) {
    return {
      title: "Error reading page",
      url: page.url ? page.url() : "about:blank",
      width: VIEWPORT.width,
      height: VIEWPORT.height
    };
  }
}

/* TAKE SCREENSHOT HELPER */
async function captureScreenshot(page, prefix = "screen") {
  const file = filename(prefix);
  const fullPath = path.join(SCREEN_DIR, file);
  await page.screenshot({ path: fullPath, fullPage: false });
  return `/screenshots/${file}`;
}

/* WORKFLOW STORAGE HELPERS */
function readWorkflows() {
  try {
    const raw = fs.readFileSync(WORKFLOWS_FILE, "utf-8");
    return JSON.parse(raw);
  } catch (e) {
    return [];
  }
}

function writeWorkflows(data) {
  fs.writeFileSync(WORKFLOWS_FILE, JSON.stringify(data, null, 2), "utf-8");
}

/* EXPRESS APP */
const app = express();
app.disable("x-powered-by");
app.use(express.json({ limit: "10mb" }));

// Basic security headers
app.use((req, res, next) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "SAMEORIGIN");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  next();
});

// Optional API key protection when API_KEY env var is configured
app.use("/api", (req, res, next) => {
  const apiKey = process.env.API_KEY;
  if (!apiKey) return next();
  const provided = req.headers["x-api-key"] || req.headers.authorization?.replace(/^Bearer\s+/i, "");
  if (provided !== apiKey) {
    return res.status(401).json({ ok: false, message: "Unauthorized" });
  }
  next();
});

// Healthcheck endpoint for Docker/load balancers
app.get("/health", (req, res) => {
  res.json({
    ok: true,
    uptime: Math.floor(process.uptime()),
    browserConnected: Boolean(browserInstance && browserInstance.isConnected())
  });
});

function validateNavigationUrl(rawUrl) {
  if (!rawUrl || typeof rawUrl !== "string") {
    throw new Error("URL is required");
  }
  let normalized = rawUrl.trim();
  if (!normalized.startsWith("http://") && !normalized.startsWith("https://")) {
    normalized = `https://${normalized}`;
  }
  const parsed = new URL(normalized);
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error("Only http and https URLs are allowed");
  }
  if (process.env.ALLOW_LOCAL_URLS !== "true") {
    const host = parsed.hostname.toLowerCase();
    const isPrivateIp =
      host === "localhost" ||
      host === "0.0.0.0" ||
      host === "::1" ||
      host.endsWith(".local") ||
      host.endsWith(".internal") ||
      /^127\./.test(host) ||
      /^10\./.test(host) ||
      /^192\.168\./.test(host) ||
      /^169\.254\./.test(host) ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(host);
    if (isPrivateIp) {
      throw new Error("Navigation to local or private network addresses is blocked");
    }
  }
  return parsed.toString();
}

// Static directories
app.use("/screenshots", express.static(SCREEN_DIR));
app.use(express.static(PUBLIC_DIR));

/* -------------------------------------------
   API: BROWSER CONTROL & RECORDING ENDPOINTS
------------------------------------------- */

// 1. Check Browser State
app.get("/api/browser/state", async (req, res) => {
  try {
    const { page } = await getBrowserAndPage();
    const info = await getPageInfo(page);
    const screenshot = await captureScreenshot(page, "state");
    res.json({
      ok: true,
      viewport: VIEWPORT,
      page: info,
      screenshot
    });
  } catch (err) {
    res.status(500).json({ ok: false, message: err.message });
  }
});

// 2. Navigate to URL
app.post("/api/browser/navigate", async (req, res) => {
  let url;
  try {
    url = validateNavigationUrl(req.body?.url);
  } catch (err) {
    return res.status(400).json({ ok: false, message: err.message });
  }

  try {
    const { page } = await getBrowserAndPage();
    await page.goto(url, { waitUntil: "domcontentloaded", timeout: 30000 });
    const passed = await waitForCloudflare(page);
    const screenshot = await captureScreenshot(page, "nav");
    const info = await getPageInfo(page);

    res.json({
      ok: true,
      status: passed ? "ready" : "verification_required",
      page: info,
      screenshot,
      step: {
        type: "navigate",
        url,
        title: info.title
      }
    });
  } catch (err) {
    res.status(500).json({ ok: false, message: err.message });
  }
});

// 3. Interactive Click at (X, Y)
app.post("/api/browser/click", async (req, res) => {
  const { x, y } = req.body;
  if (x === undefined || y === undefined) {
    return res.status(400).json({ ok: false, message: "Coordinates x and y are required" });
  }

  try {
    const { page } = await getBrowserAndPage();

    // 1. Draw dot indicator & capture before screenshot
    await drawDot(page, x, y);
    const beforeShot = await captureScreenshot(page, "click-before");
    await removeDot(page);

    // 2. Click with navigation detection
    const navPromise = page.waitForNavigation({ waitUntil: "networkidle2", timeout: 6000 }).catch(() => null);
    await page.mouse.move(x, y, { steps: 5 });
    await page.mouse.click(x, y);
    await navPromise;
    await waitForCloudflare(page);

    // 3. Capture after screenshot
    const afterShot = await captureScreenshot(page, "click-after");
    const info = await getPageInfo(page);

    res.json({
      ok: true,
      click: { x, y },
      page: info,
      screenshot: afterShot,
      screenshots: {
        before: beforeShot,
        after: afterShot
      },
      step: {
        type: "click",
        x,
        y,
        screenshotBefore: beforeShot,
        screenshotAfter: afterShot
      }
    });
  } catch (err) {
    res.status(500).json({ ok: false, message: err.message });
  }
});

// 4. Type Text
app.post("/api/browser/type", async (req, res) => {
  const { text, pressEnter, clearFirst } = req.body;
  if (text === undefined) {
    return res.status(400).json({ ok: false, message: "Text is required" });
  }

  try {
    const { page } = await getBrowserAndPage();
    if (clearFirst) {
      await page.keyboard.down("Control");
      await page.keyboard.press("KeyA");
      await page.keyboard.up("Control");
      await page.keyboard.press("Backspace");
    }

    await page.keyboard.type(text, { delay: 40 });
    if (pressEnter) {
      const navPromise = page.waitForNavigation({ waitUntil: "networkidle2", timeout: 6000 }).catch(() => null);
      await page.keyboard.press("Enter");
      await navPromise;
      await waitForCloudflare(page);
    }

    const shot = await captureScreenshot(page, "type");
    const info = await getPageInfo(page);

    res.json({
      ok: true,
      page: info,
      screenshot: shot,
      step: {
        type: "type",
        text,
        pressEnter: !!pressEnter,
        screenshotAfter: shot
      }
    });
  } catch (err) {
    res.status(500).json({ ok: false, message: err.message });
  }
});

// 5. Scroll Page
app.post("/api/browser/scroll", async (req, res) => {
  const deltaY = parseInt(req.body.deltaY) || 500;
  try {
    const { page } = await getBrowserAndPage();
    await page.evaluate((y) => window.scrollBy({ top: y, behavior: "smooth" }), deltaY);
    await new Promise((r) => setTimeout(r, 600));

    const shot = await captureScreenshot(page, "scroll");
    const info = await getPageInfo(page);

    res.json({
      ok: true,
      page: info,
      screenshot: shot,
      step: {
        type: "scroll",
        deltaY,
        screenshotAfter: shot
      }
    });
  } catch (err) {
    res.status(500).json({ ok: false, message: err.message });
  }
});

// 6. Wait / Delay
app.post("/api/browser/wait", async (req, res) => {
  const delayMs = parseInt(req.body.delayMs) || 2000;
  try {
    const { page } = await getBrowserAndPage();
    await new Promise((r) => setTimeout(r, delayMs));
    const shot = await captureScreenshot(page, "wait");
    const info = await getPageInfo(page);

    res.json({
      ok: true,
      page: info,
      screenshot: shot,
      step: {
        type: "wait",
        delayMs,
        screenshotAfter: shot
      }
    });
  } catch (err) {
    res.status(500).json({ ok: false, message: err.message });
  }
});

// 7. Reset Browser Page
app.post("/api/browser/reset", async (req, res) => {
  try {
    const { page } = await getBrowserAndPage();
    await page.goto("about:blank");
    const shot = await captureScreenshot(page, "blank");
    res.json({ ok: true, message: "Browser page reset", screenshot: shot });
  } catch (err) {
    res.status(500).json({ ok: false, message: err.message });
  }
});

/* -------------------------------------------
   API: WORKFLOW MANAGEMENT (CRUD)
------------------------------------------- */

// Get all saved workflows
app.get("/api/workflows", (req, res) => {
  res.json({ ok: true, workflows: readWorkflows() });
});

// Save a new or update workflow
app.post("/api/workflows", (req, res) => {
  const { name, description, steps } = req.body;
  if (!name || !steps || !Array.isArray(steps)) {
    return res.status(400).json({ ok: false, message: "Name and steps array are required" });
  }

  const workflows = readWorkflows();
  const id = req.body.id || `wf_${Date.now()}`;
  const existingIdx = workflows.findIndex((w) => w.id === id);

  const workflowObj = {
    id,
    name,
    description: description || "",
    steps,
    stepCount: steps.length,
    updatedAt: new Date().toISOString(),
    createdAt: existingIdx >= 0 ? workflows[existingIdx].createdAt : new Date().toISOString()
  };

  if (existingIdx >= 0) {
    workflows[existingIdx] = workflowObj;
  } else {
    workflows.unshift(workflowObj);
  }

  writeWorkflows(workflows);
  res.json({ ok: true, workflow: workflowObj });
});

// Delete a workflow
app.delete("/api/workflows/:id", (req, res) => {
  const workflows = readWorkflows();
  const filtered = workflows.filter((w) => w.id !== req.params.id);
  writeWorkflows(filtered);
  res.json({ ok: true, message: "Workflow deleted" });
});

/* -------------------------------------------
   API: WORKFLOW PLAYBACK & EXECUTION
------------------------------------------- */

// Helper to execute a single step
async function executeStep(page, step, index) {
  const stepLog = {
    index,
    type: step.type,
    description: "",
    status: "pending",
    durationMs: 0,
    screenshotBefore: null,
    screenshotAfter: null,
    page: null
  };

  const startTime = Date.now();

  try {
    if (step.type === "navigate") {
      const targetUrl = validateNavigationUrl(step.url);
      stepLog.description = `Navigasi ke ${targetUrl}`;
      await page.goto(targetUrl, { waitUntil: "domcontentloaded", timeout: 30000 });
      await waitForCloudflare(page);
      stepLog.screenshotAfter = await captureScreenshot(page, `play-step-${index}-nav`);
    } else if (step.type === "click") {
      const { x, y } = step;
      stepLog.description = `Klik mouse di koordinat (${x}, ${y})`;

      await drawDot(page, x, y);
      stepLog.screenshotBefore = await captureScreenshot(page, `play-step-${index}-before`);
      await removeDot(page);

      const navPromise = page.waitForNavigation({ waitUntil: "networkidle2", timeout: 6000 }).catch(() => null);
      await page.mouse.move(x, y, { steps: 5 });
      await page.mouse.click(x, y);
      await navPromise;
      await waitForCloudflare(page);

      stepLog.screenshotAfter = await captureScreenshot(page, `play-step-${index}-after`);
    } else if (step.type === "type") {
      stepLog.description = `Ketik teks "${step.text}"${step.pressEnter ? " [Enter]" : ""}`;
      if (step.clearFirst) {
        await page.keyboard.down("Control");
        await page.keyboard.press("KeyA");
        await page.keyboard.up("Control");
        await page.keyboard.press("Backspace");
      }
      await page.keyboard.type(step.text, { delay: 40 });
      if (step.pressEnter) {
        const navPromise = page.waitForNavigation({ waitUntil: "networkidle2", timeout: 6000 }).catch(() => null);
        await page.keyboard.press("Enter");
        await navPromise;
        await waitForCloudflare(page);
      }
      stepLog.screenshotAfter = await captureScreenshot(page, `play-step-${index}-type`);
    } else if (step.type === "scroll") {
      stepLog.description = `Scroll halaman (${step.deltaY}px)`;
      await page.evaluate((y) => window.scrollBy({ top: y, behavior: "smooth" }), step.deltaY || 500);
      await new Promise((r) => setTimeout(r, 600));
      stepLog.screenshotAfter = await captureScreenshot(page, `play-step-${index}-scroll`);
    } else if (step.type === "wait") {
      stepLog.description = `Tunggu selama ${step.delayMs || 2000}ms`;
      await new Promise((r) => setTimeout(r, step.delayMs || 2000));
      stepLog.screenshotAfter = await captureScreenshot(page, `play-step-${index}-wait`);
    } else {
      throw new Error(`Aksi tidak dikenali: ${step.type}`);
    }

    stepLog.status = "success";
    stepLog.page = await getPageInfo(page);
  } catch (err) {
    stepLog.status = "error";
    stepLog.error = err.message;
    stepLog.screenshotAfter = await captureScreenshot(page, `play-step-${index}-error`).catch(() => null);
    stepLog.page = await getPageInfo(page).catch(() => null);
  }

  stepLog.durationMs = Date.now() - startTime;
  return stepLog;
}

// 1. Playback Endpoint (Batch JSON Response)
app.post("/api/workflows/play", async (req, res) => {
  let { workflowId, steps } = req.body;

  if (workflowId) {
    const workflows = readWorkflows();
    const found = workflows.find((w) => w.id === workflowId);
    if (!found) return res.status(404).json({ ok: false, message: "Workflow tidak ditemukan" });
    steps = found.steps;
  }

  if (!steps || !Array.isArray(steps) || steps.length === 0) {
    return res.status(400).json({ ok: false, message: "Steps array required dan tidak boleh kosong" });
  }

  const startTime = Date.now();
  const stepResults = [];

  try {
    const { page } = await getBrowserAndPage();

    for (let i = 0; i < steps.length; i++) {
      const result = await executeStep(page, steps[i], i + 1);
      stepResults.push(result);
      if (result.status === "error") {
        break; // stop playback on error
      }
    }

    const finalPage = await getPageInfo(page);
    const finalScreenshot = await captureScreenshot(page, "play-final");
    const totalDurationMs = Date.now() - startTime;

    res.json({
      ok: true,
      totalSteps: steps.length,
      executedSteps: stepResults.length,
      status: stepResults.every((s) => s.status === "success") ? "completed" : "failed",
      totalDurationMs,
      finalPage,
      finalScreenshot,
      steps: stepResults
    });
  } catch (err) {
    res.status(500).json({ ok: false, message: err.message, steps: stepResults });
  }
});

// 2. Playback Real-time SSE Stream (For smooth live UI updates)
app.get("/api/workflows/play-stream", async (req, res) => {
  const { id } = req.query;
  const workflows = readWorkflows();
  const found = workflows.find((w) => w.id === id);

  if (!found || !found.steps || found.steps.length === 0) {
    return res.status(404).json({ ok: false, message: "Workflow tidak ditemukan atau tidak memiliki step" });
  }

  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache");
  res.setHeader("Connection", "keep-alive");

  const sendEvent = (event, data) => {
    res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  };

  const steps = found.steps;
  sendEvent("start", { totalSteps: steps.length, workflowName: found.name });

  const startTime = Date.now();
  try {
    const { page } = await getBrowserAndPage();

    for (let i = 0; i < steps.length; i++) {
      sendEvent("step_start", { stepIndex: i + 1, type: steps[i].type });
      const result = await executeStep(page, steps[i], i + 1);
      sendEvent("step_finish", result);

      if (result.status === "error") {
        sendEvent("error", { message: result.error, stepIndex: i + 1 });
        res.end();
        return;
      }
    }

    const finalPage = await getPageInfo(page);
    const finalScreenshot = await captureScreenshot(page, "play-stream-final");

    sendEvent("completed", {
      totalDurationMs: Date.now() - startTime,
      finalPage,
      finalScreenshot
    });
  } catch (err) {
    sendEvent("error", { message: err.message });
  } finally {
    res.end();
  }
});

/* SCREENSHOT CLEANUP */
const SCREENSHOT_TTL_MS = Number(process.env.SCREENSHOT_TTL_MS) || 60 * 60 * 1000; // 1 hour
function cleanupOldScreenshots() {
  try {
    const now = Date.now();
    const files = fs.readdirSync(SCREEN_DIR).filter((f) => f.endsWith(".png"));
    for (const file of files) {
      const filePath = path.join(SCREEN_DIR, file);
      const stat = fs.statSync(filePath);
      if (now - stat.mtimeMs > SCREENSHOT_TTL_MS) {
        fs.unlinkSync(filePath);
      }
    }
  } catch (err) {
    console.error("Screenshot cleanup error:", err.message);
  }
}
cleanupOldScreenshots();
const cleanupTimer = setInterval(cleanupOldScreenshots, 15 * 60 * 1000);
cleanupTimer.unref();

/* START SERVER */
const server = app.listen(PORT, () => {
  console.log("==========================================");
  console.log("🚀 Wenium - Browser Automation Studio");
  console.log(`📡 Server running on http://localhost:${PORT}`);
  console.log(`📂 Screenshots stored in: ${SCREEN_DIR}`);
  console.log(`💾 Workflows stored in: ${WORKFLOWS_FILE}`);
  console.log("==========================================");
});

async function shutdown(signal) {
  console.log(`\nReceived ${signal}. Shutting down gracefully...`);
  clearInterval(cleanupTimer);
  if (browserInstance) {
    try {
      await browserInstance.close();
    } catch (err) {
      console.error("Error closing browser:", err.message);
    }
  }
  server.close(() => {
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 5000).unref();
}

process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));
