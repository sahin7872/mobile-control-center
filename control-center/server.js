const http = require("http");
const fs = require("fs");
const path = require("path");
const { execFile, spawn } = require("child_process");
const crypto = require("crypto");

const PORT = 4545;
const HOST = "127.0.0.1";
const ROOT_DIR = __dirname;
const WORKSPACE_DIR = path.resolve(ROOT_DIR, "..");
const PUBLIC_DIR = path.join(ROOT_DIR, "public");
const DATA_DIR = path.join(ROOT_DIR, "data");
const UPLOADS_DIR = path.join(ROOT_DIR, "uploads");
const SCREENSHOTS_DIR = path.join(ROOT_DIR, "screenshots");
const DB_PATH = path.join(DATA_DIR, "db.json");
const FB_PROFILES_DIR = path.join(WORKSPACE_DIR, "Facebook_Clones", "Profiles");

for (const dir of [DATA_DIR, UPLOADS_DIR, SCREENSHOTS_DIR, PUBLIC_DIR]) {
  fs.mkdirSync(dir, { recursive: true });
}

// ---------- Tool Discovery ----------
function findExecutable(name) {
  const pathEnv = process.env.PATH || "";
  for (const dir of pathEnv.split(path.delimiter)) {
    if (!dir) continue;
    const candidate = path.join(dir, `${name}.exe`);
    if (fs.existsSync(candidate)) return candidate;
  }
  const wingetBase = path.join(
    process.env.LOCALAPPDATA || "",
    "Microsoft",
    "WinGet",
    "Packages"
  );
  if (fs.existsSync(wingetBase)) {
    const dirs = fs
      .readdirSync(wingetBase)
      .filter((d) => d.toLowerCase().includes("scrcpy"));
    for (const d of dirs) {
      const full = path.join(wingetBase, d);
      const found = findRecursive(full, `${name}.exe`, 3);
      if (found) return found;
    }
  }
  return name;
}

function findRecursive(dir, filename, depth) {
  if (depth < 0) return null;
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return null;
  }
  for (const e of entries) {
    const p = path.join(dir, e.name);
    if (e.isFile() && e.name.toLowerCase() === filename.toLowerCase()) return p;
    if (e.isDirectory()) {
      const res = findRecursive(p, filename, depth - 1);
      if (res) return res;
    }
  }
  return null;
}

function findBrowser() {
  const candidates = [
    path.join(process.env.ProgramFiles || "", "Google", "Chrome", "Application", "chrome.exe"),
    path.join(process.env["ProgramFiles(x86)"] || "", "Google", "Chrome", "Application", "chrome.exe"),
    path.join(process.env.LOCALAPPDATA || "", "Google", "Chrome", "Application", "chrome.exe"),
    path.join(process.env["ProgramFiles(x86)"] || "", "Microsoft", "Edge", "Application", "msedge.exe"),
    path.join(process.env.ProgramFiles || "", "Microsoft", "Edge", "Application", "msedge.exe"),
  ];
  for (const c of candidates) {
    if (c && fs.existsSync(c)) return c;
  }
  return null;
}

const ADB_PATH = findExecutable("adb");
const SCRCPY_PATH = findExecutable("scrcpy");
const BROWSER_PATH = findBrowser();

// ---------- Database ----------
const DEFAULT_DB = {
  deviceNicknames: {},
  savedDevices: [],
  videos: [],
  templates: [
    {
      id: "tpl-fb-reels",
      name: "Facebook Reels Viral",
      platform: "Facebook Reels",
      caption: "Watch till the end! Drop a comment and share with friends.",
      hashtags: "#reels #facebookreels #viral #trending #video #creator",
    },
    {
      id: "tpl-tiktok",
      name: "TikTok Short Video",
      platform: "TikTok",
      caption: "New upload! Follow for daily videos.",
      hashtags: "#fyp #foryou #viral #trending #tiktok",
    },
    {
      id: "tpl-fb-page",
      name: "Facebook Page Post",
      platform: "Facebook Video",
      caption: "Full video out now! Like the page for more updates.",
      hashtags: "#facebook #video #newpost #page #dailyvideo",
    },
  ],
  pcProfiles: [
    { id: "fb-1", name: "Facebook Profile 1", url: "https://www.facebook.com", folder: "FB_1" },
    { id: "fb-2", name: "Facebook Profile 2", url: "https://www.facebook.com", folder: "FB_2" },
    { id: "fb-3", name: "Facebook Profile 3", url: "https://www.facebook.com", folder: "FB_3" },
    { id: "fb-4", name: "Facebook Profile 4", url: "https://www.facebook.com", folder: "FB_4" },
    { id: "fb-5", name: "Facebook Profile 5", url: "https://www.facebook.com", folder: "FB_5" },
  ],
  settings: {
    maxSize: 1080,
    bitrate: "8M",
    maxFps: 60,
    stayAwake: true,
    turnScreenOff: false,
    alwaysOnTop: false,
    noAudio: false,
    remoteFolder: "/sdcard/Download/MobileController",
  },
};

function loadDb() {
  try {
    if (!fs.existsSync(DB_PATH)) {
      fs.writeFileSync(DB_PATH, JSON.stringify(DEFAULT_DB, null, 2), "utf8");
      return JSON.parse(JSON.stringify(DEFAULT_DB));
    }
    const raw = fs.readFileSync(DB_PATH, "utf8");
    const parsed = JSON.parse(raw);
    return {
      ...DEFAULT_DB,
      ...parsed,
      settings: { ...DEFAULT_DB.settings, ...(parsed.settings || {}) },
    };
  } catch {
    return JSON.parse(JSON.stringify(DEFAULT_DB));
  }
}

let db = loadDb();
function saveDb() {
  fs.writeFileSync(DB_PATH, JSON.stringify(db, null, 2), "utf8");
}

// ---------- Activity Logs ----------
const logs = [];
function addLog(level, message, details = "") {
  const entry = {
    id: crypto.randomUUID(),
    time: new Date().toISOString(),
    level,
    message,
    details,
  };
  logs.unshift(entry);
  if (logs.length > 200) logs.length = 200;
  return entry;
}

addLog("info", "Control Center server started", `ADB: ${ADB_PATH} | scrcpy: ${SCRCPY_PATH}`);

// ---------- Process Tracking ----------
// Map<serial, { proc, pid, startedAt, title }>
const activeScrcpy = new Map();

function runAdb(args, timeoutMs = 15000) {
  return new Promise((resolve, reject) => {
    execFile(
      ADB_PATH,
      args,
      { timeout: timeoutMs, maxBuffer: 10 * 1024 * 1024, windowsHide: true },
      (err, stdout, stderr) => {
        if (err) {
          reject(new Error((stderr || stdout || err.message || "").trim()));
          return;
        }
        resolve({ stdout: (stdout || "").toString(), stderr: (stderr || "").toString() });
      }
    );
  });
}

function runAdbBuffer(args, timeoutMs = 15000) {
  return new Promise((resolve, reject) => {
    execFile(
      ADB_PATH,
      args,
      { timeout: timeoutMs, encoding: "buffer", maxBuffer: 25 * 1024 * 1024, windowsHide: true },
      (err, stdout, stderr) => {
        if (err) {
          reject(new Error((stderr ? stderr.toString() : err.message || "").trim()));
          return;
        }
        resolve(stdout);
      }
    );
  });
}

function runGit(args, timeoutMs = 20000) {
  return new Promise((resolve, reject) => {
    execFile(
      "git",
      args,
      { cwd: WORKSPACE_DIR, timeout: timeoutMs, windowsHide: true },
      (err, stdout, stderr) => {
        if (err) {
          reject(new Error((stderr || stdout || err.message || "").trim()));
          return;
        }
        resolve({ stdout: (stdout || "").toString().trim(), stderr: (stderr || "").toString().trim() });
      }
    );
  });
}

async function getGitUpdateStatus(doFetch = true) {
  if (!fs.existsSync(path.join(WORKSPACE_DIR, ".git"))) {
    return { configured: false, reason: "Not a Git repository" };
  }
  let remoteUrl = "";
  try {
    remoteUrl = (await runGit(["remote", "get-url", "origin"], 5000)).stdout;
  } catch {
    return { configured: false, reason: "GitHub remote (origin) not connected yet" };
  }
  const localHash = (await runGit(["rev-parse", "--short", "HEAD"], 5000)).stdout;
  const branch = (await runGit(["rev-parse", "--abbrev-ref", "HEAD"], 5000)).stdout || "main";
  if (doFetch) {
    try {
      await runGit(["fetch", "origin", branch, "--quiet"], 12000);
    } catch (err) {
      return { configured: true, remoteUrl, branch, localHash, behind: 0, fetchError: err.message };
    }
  }
  let behind = 0;
  try {
    const cnt = (await runGit(["rev-list", "--count", `HEAD..origin/${branch}`], 5000)).stdout;
    behind = parseInt(cnt, 10) || 0;
  } catch {
    behind = 0;
  }
  return { configured: true, remoteUrl, branch, localHash, behind, updateAvailable: behind > 0 };
}

function copyToWindowsClipboard(text) {
  return new Promise((resolve) => {
    try {
      const proc = spawn("clip.exe", [], { windowsHide: true });
      proc.on("error", () => resolve(false));
      proc.on("close", (code) => resolve(code === 0));
      proc.stdin.write(text, "utf8");
      proc.stdin.end();
    } catch {
      resolve(false);
    }
  });
}

// ---------- Device Discovery & Inspection ----------
async function getMdnsServices() {
  try {
    const { stdout } = await runAdb(["mdns", "services"], 5000);
    const items = [];
    for (const line of stdout.split(/\r?\n/)) {
      const match = line.trim().match(/^(\S+)\s+(_adb-tls-connect\._tcp|_adb-tls-pairing\._tcp)\s+(\d+\.\d+\.\d+\.\d+:\d+)/);
      if (match) {
        items.push({
          serviceName: match[1],
          type: match[2],
          endpoint: match[3],
        });
      }
    }
    return items;
  } catch {
    return [];
  }
}

async function inspectDevice(serial, state, modelHint) {
  const isWifi = /^\d+\.\d+\.\d+\.\d+:\d+$/.test(serial) || serial.startsWith("adb-");
  const base = {
    serial,
    hardwareSerial: isWifi ? "" : serial,
    state,
    connection: isWifi ? "wifi" : "usb",
    manufacturer: "",
    model: modelHint || serial,
    androidVersion: "",
    battery: null,
    charging: false,
    wifiIp: isWifi && serial.includes(":") ? serial.split(":")[0] : "",
    scrcpyRunning: activeScrcpy.has(serial),
    scrcpyPid: activeScrcpy.has(serial) ? activeScrcpy.get(serial).pid : null,
    nickname: db.deviceNicknames[serial] || "",
  };

  if (state !== "device") return base;

  try {
    const cmd = [
      "echo MANU=$(getprop ro.product.manufacturer)",
      "echo MODEL=$(getprop ro.product.model)",
      "echo VER=$(getprop ro.build.version.release)",
      "echo HW=$(getprop ro.serialno)",
      "echo ROUTE=$(ip route 2>/dev/null | grep 'src ' | head -n 1)",
      "dumpsys battery | grep -E 'level:|status:'",
    ].join("; ");
    const { stdout } = await runAdb(["-s", serial, "shell", cmd], 5000);
    for (const line of stdout.split(/\r?\n/)) {
      const t = line.trim();
      if (t.startsWith("MANU=")) base.manufacturer = t.slice(5).trim();
      else if (t.startsWith("MODEL=")) base.model = t.slice(6).trim() || base.model;
      else if (t.startsWith("VER=")) base.androidVersion = t.slice(4).trim();
      else if (t.startsWith("HW=")) base.hardwareSerial = t.slice(3).trim() || base.hardwareSerial;
      else if (t.startsWith("ROUTE=")) {
        const ipm = t.match(/src\s+(\d+\.\d+\.\d+\.\d+)/);
        if (ipm) base.wifiIp = ipm[1];
      } else if (t.startsWith("level:")) {
        const lvl = parseInt(t.split(":")[1], 10);
        if (!Number.isNaN(lvl)) base.battery = lvl;
      } else if (t.startsWith("status:")) {
        const st = parseInt(t.split(":")[1], 10);
        base.charging = st === 2 || st === 5;
      }
    }
    const nickKey = base.hardwareSerial || serial;
    base.nickname = db.deviceNicknames[nickKey] || db.deviceNicknames[serial] || "";

    // Remember device for quick reconnect later
    if (base.wifiIp) {
      const idx = db.savedDevices.findIndex(
        (d) => (base.hardwareSerial && d.hardwareSerial === base.hardwareSerial) || d.wifiIp === base.wifiIp
      );
      const record = {
        hardwareSerial: base.hardwareSerial || serial,
        model: base.model,
        manufacturer: base.manufacturer,
        wifiIp: base.wifiIp,
        lastEndpoint: isWifi ? serial : `${base.wifiIp}:5555`,
        lastSeen: new Date().toISOString(),
      };
      if (idx >= 0) db.savedDevices[idx] = { ...db.savedDevices[idx], ...record };
      else db.savedDevices.push(record);
      saveDb();
    }
  } catch {
    // Keep partial info
  }
  return base;
}

async function listAllDevices() {
  const { stdout } = await runAdb(["devices", "-l"], 8000);
  const rawDevices = [];
  for (const line of stdout.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("List of devices")) continue;
    const parts = trimmed.split(/\s+/);
    if (parts.length < 2) continue;
    const serial = parts[0];
    const state = parts[1];
    const modelMatch = trimmed.match(/model:(\S+)/);
    rawDevices.push({ serial, state, modelHint: modelMatch ? modelMatch[1] : "" });
  }

  const devices = await Promise.all(
    rawDevices.map((d) => inspectDevice(d.serial, d.state, d.modelHint))
  );
  const mdns = await getMdnsServices();
  return { devices, mdns, savedDevices: db.savedDevices };
}

// ---------- scrcpy Launch / Relaunch / Stop ----------
function stopScrcpy(serial) {
  const existing = activeScrcpy.get(serial);
  if (!existing) return false;
  try {
    if (existing.pid) {
      execFile("taskkill", ["/PID", String(existing.pid), "/T", "/F"], { windowsHide: true }, () => {});
    }
    existing.proc.kill();
  } catch {
    // ignore
  }
  activeScrcpy.delete(serial);
  addLog("info", `Stopped screen mirror for ${serial}`);
  return true;
}

function launchScrcpy(serial, options = {}) {
  if (activeScrcpy.has(serial)) {
    return { alreadyRunning: true, pid: activeScrcpy.get(serial).pid };
  }
  const cfg = { ...db.settings, ...options };
  const label = options.title || db.deviceNicknames[options.hardwareSerial] || db.deviceNicknames[serial] || serial;
  const title = `${label} - Mobile Control Center`;
  const args = ["-s", serial, "--window-title", title];
  if (cfg.maxSize && Number(cfg.maxSize) > 0) {
    args.push("--max-size", String(cfg.maxSize));
  }
  if (cfg.bitrate) {
    args.push("--video-bit-rate", String(cfg.bitrate));
  }
  if (cfg.maxFps && Number(cfg.maxFps) > 0) {
    args.push("--max-fps", String(cfg.maxFps));
  }
  if (cfg.stayAwake) args.push("--stay-awake");
  if (cfg.turnScreenOff) args.push("--turn-screen-off");
  if (cfg.alwaysOnTop) args.push("--always-on-top");
  if (cfg.noAudio) args.push("--no-audio");

  const scrcpyDir = path.dirname(SCRCPY_PATH);
  const proc = spawn(SCRCPY_PATH, args, {
    cwd: fs.existsSync(scrcpyDir) ? scrcpyDir : ROOT_DIR,
    windowsHide: false,
    stdio: ["ignore", "pipe", "pipe"],
  });

  const info = { proc, pid: proc.pid, startedAt: new Date().toISOString(), title };
  activeScrcpy.set(serial, info);
  addLog("success", `Launched scrcpy for ${label}`, `${serial} (PID ${proc.pid})`);

  let errBuf = "";
  proc.stderr.on("data", (chunk) => {
    errBuf += chunk.toString();
  });
  proc.on("exit", (code) => {
    if (activeScrcpy.get(serial) === info) {
      activeScrcpy.delete(serial);
    }
    if (code && code !== 0) {
      addLog("warn", `scrcpy closed for ${label} (code ${code})`, errBuf.trim().slice(-300));
    } else {
      addLog("info", `scrcpy window closed for ${label}`);
    }
  });

  return { launched: true, pid: proc.pid, title };
}

async function relaunchScrcpy(serial, options = {}) {
  stopScrcpy(serial);
  await new Promise((r) => setTimeout(r, 700));
  // If wireless device looks offline, try reconnecting first
  const { devices, mdns } = await listAllDevices();
  let targetSerial = serial;
  const found = devices.find((d) => d.serial === serial && d.state === "device");
  if (!found) {
    const mdnsConnect = mdns.find((m) => m.type === "_adb-tls-connect._tcp");
    if (mdnsConnect) {
      try {
        await runAdb(["connect", mdnsConnect.endpoint], 5000);
        targetSerial = mdnsConnect.endpoint;
      } catch {
        // ignore
      }
    } else if (/^\d+\.\d+\.\d+\.\d+:\d+$/.test(serial)) {
      try {
        await runAdb(["connect", serial], 5000);
      } catch {
        // ignore
      }
    }
  }
  const res = launchScrcpy(targetSerial, options);
  return { ...res, serial: targetSerial };
}

// ---------- Phone Remote Actions ----------
const APP_COMMANDS = {
  facebook: ["monkey", "-p", "com.facebook.katana", "-c", "android.intent.category.LAUNCHER", "1"],
  facebook_lite: ["monkey", "-p", "com.facebook.lite", "-c", "android.intent.category.LAUNCHER", "1"],
  meta_business: ["monkey", "-p", "com.facebook.pages.app", "-c", "android.intent.category.LAUNCHER", "1"],
  tiktok: ["sh", "-c", "monkey -p com.zhiliaoapp.musically -c android.intent.category.LAUNCHER 1 2>/dev/null || monkey -p com.ss.android.ugc.trill -c android.intent.category.LAUNCHER 1"],
  play_store: ["monkey", "-p", "com.android.vending", "-c", "android.intent.category.LAUNCHER", "1"],
  gallery: ["am", "start", "-a", "android.intent.action.VIEW", "-t", "video/*"],
  settings_apps: ["am", "start", "-a", "android.settings.APPLICATION_SETTINGS"],
};

async function performDeviceAction(serial, action, payload = {}) {
  switch (action) {
    case "wake":
      await runAdb(["-s", serial, "shell", "input", "keyevent", "KEYCODE_WAKEUP"]);
      return { ok: true };
    case "sleep":
      await runAdb(["-s", serial, "shell", "input", "keyevent", "KEYCODE_SLEEP"]);
      return { ok: true };
    case "home":
      await runAdb(["-s", serial, "shell", "input", "keyevent", "KEYCODE_HOME"]);
      return { ok: true };
    case "back":
      await runAdb(["-s", serial, "shell", "input", "keyevent", "KEYCODE_BACK"]);
      return { ok: true };
    case "recents":
      await runAdb(["-s", serial, "shell", "input", "keyevent", "KEYCODE_APP_SWITCH"]);
      return { ok: true };
    case "vol_up":
      await runAdb(["-s", serial, "shell", "input", "keyevent", "KEYCODE_VOLUME_UP"]);
      return { ok: true };
    case "vol_down":
      await runAdb(["-s", serial, "shell", "input", "keyevent", "KEYCODE_VOLUME_DOWN"]);
      return { ok: true };
    case "open_app": {
      const appCmd = APP_COMMANDS[payload.app];
      if (!appCmd) throw new Error(`Unknown app: ${payload.app}`);
      await runAdb(["-s", serial, "shell", ...appCmd]);
      addLog("info", `Opened ${payload.app} on ${serial}`);
      return { ok: true };
    }
    case "screenshot": {
      const png = await runAdbBuffer(["-s", serial, "exec-out", "screencap", "-p"], 15000);
      const safeSerial = serial.replace(/[^a-zA-Z0-9_-]/g, "_");
      const filename = `shot_${safeSerial}_${Date.now()}.png`;
      fs.writeFileSync(path.join(SCREENSHOTS_DIR, filename), png);
      addLog("success", `Captured screenshot from ${serial}`, filename);
      return { ok: true, filename, url: `/screenshots/${filename}` };
    }
    default:
      throw new Error(`Unsupported action: ${action}`);
  }
}

// ---------- Push Video to Phone(s) ----------
async function pushVideoToDevices(video, serials, openApp = "none") {
  if (!fs.existsSync(video.storedPath)) {
    throw new Error(`Video file not found on PC: ${video.storedPath}`);
  }
  const remoteDir = (db.settings.remoteFolder || "/sdcard/Download/MobileController").replace(/\/+$/, "");
  const safeFile = path.basename(video.filename).replace(/[^a-zA-Z0-9._-]/g, "_");
  const remotePath = `${remoteDir}/${safeFile}`;

  const results = [];
  for (const serial of serials) {
    try {
      await runAdb(["-s", serial, "shell", "mkdir", "-p", remoteDir], 10000);
      await runAdb(["-s", serial, "push", video.storedPath, remotePath], 180000);
      // Trigger MediaScanner so Gallery, Facebook & TikTok detect the video immediately
      await runAdb(
        [
          "-s",
          serial,
          "shell",
          "am",
          "broadcast",
          "-a",
          "android.intent.action.MEDIA_SCANNER_SCAN_FILE",
          "-d",
          `file://${remotePath}`,
        ],
        10000
      );
      if (openApp && openApp !== "none" && APP_COMMANDS[openApp]) {
        await runAdb(["-s", serial, "shell", ...APP_COMMANDS[openApp]], 10000).catch(() => {});
      }
      results.push({ serial, ok: true, remotePath });
      addLog("success", `Pushed "${video.title || video.filename}" to ${serial}`, remotePath);
    } catch (err) {
      results.push({ serial, ok: false, error: err.message });
      addLog("error", `Failed pushing video to ${serial}`, err.message);
    }
  }

  // Copy full caption + hashtags to Windows clipboard so user can press Ctrl+V immediately
  const fullCaption = [video.caption, video.hashtags].filter(Boolean).join("\n\n").trim();
  let clipboardCopied = false;
  if (fullCaption) {
    clipboardCopied = await copyToWindowsClipboard(fullCaption);
  }

  const anySuccess = results.some((r) => r.ok);
  if (anySuccess) {
    video.status = video.status === "uploaded" ? "uploaded" : "sent";
    video.sentAt = new Date().toISOString();
    video.targetDevices = Array.from(new Set([...(video.targetDevices || []), ...serials]));
    saveDb();
  }

  return { results, clipboardCopied, remotePath };
}

// ---------- PC Multi-Profile Launcher ----------
function launchPcProfile(profile) {
  if (!BROWSER_PATH) throw new Error("Chrome or Edge browser not found.");
  const profilePath = path.join(FB_PROFILES_DIR, profile.folder);
  fs.mkdirSync(profilePath, { recursive: true });
  const proc = spawn(
    BROWSER_PATH,
    [
      `--user-data-dir=${profilePath}`,
      "--no-first-run",
      "--no-default-browser-check",
      "--new-window",
      profile.url || "https://www.facebook.com",
    ],
    { detached: true, stdio: "ignore", windowsHide: false }
  );
  proc.unref();
  addLog("success", `Opened PC Profile: ${profile.name}`, profile.url);
  return { ok: true, pid: proc.pid };
}

// ---------- HTTP Helpers ----------
function sendJson(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
  });
  res.end(body);
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let raw = "";
    req.on("data", (chunk) => {
      raw += chunk.toString("utf8");
      if (raw.length > 5 * 1024 * 1024) {
        reject(new Error("Request body too large"));
      }
    });
    req.on("end", () => {
      if (!raw.trim()) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch (e) {
        reject(new Error("Invalid JSON body"));
      }
    });
    req.on("error", reject);
  });
}

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".svg": "image/svg+xml",
  ".mp4": "video/mp4",
  ".mov": "video/quicktime",
  ".mkv": "video/x-matroska",
  ".webm": "video/webm",
};

function serveStaticFile(res, filePath) {
  if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
    res.writeHead(404);
    res.end("Not found");
    return;
  }
  const ext = path.extname(filePath).toLowerCase();
  res.writeHead(200, { "Content-Type": MIME_TYPES[ext] || "application/octet-stream" });
  fs.createReadStream(filePath).pipe(res);
}

function streamVideoFile(req, res, filePath) {
  if (!fs.existsSync(filePath)) {
    res.writeHead(404);
    res.end("Video not found");
    return;
  }
  const stat = fs.statSync(filePath);
  const ext = path.extname(filePath).toLowerCase();
  const contentType = MIME_TYPES[ext] || "video/mp4";
  const range = req.headers.range;
  if (range) {
    const parts = range.replace(/bytes=/, "").split("-");
    const start = parseInt(parts[0], 10);
    const end = parts[1] ? parseInt(parts[1], 10) : stat.size - 1;
    const chunkSize = end - start + 1;
    res.writeHead(206, {
      "Content-Range": `bytes ${start}-${end}/${stat.size}`,
      "Accept-Ranges": "bytes",
      "Content-Length": chunkSize,
      "Content-Type": contentType,
    });
    fs.createReadStream(filePath, { start, end }).pipe(res);
  } else {
    res.writeHead(200, {
      "Content-Length": stat.size,
      "Content-Type": contentType,
    });
    fs.createReadStream(filePath).pipe(res);
  }
}

// ---------- HTTP Router ----------
const server = http.createServer(async (req, res) => {
  try {
    const parsedUrl = new URL(req.url, `http://${HOST}:${PORT}`);
    const pathname = parsedUrl.pathname;
    const method = req.method;

    // Health check
    if (method === "GET" && pathname === "/api/health") {
      return sendJson(res, 200, {
        ok: true,
        adbPath: ADB_PATH,
        scrcpyPath: SCRCPY_PATH,
        browserPath: BROWSER_PATH,
        activeScrcpyCount: activeScrcpy.size,
      });
    }

    // Devices
    if (method === "GET" && pathname === "/api/devices") {
      const data = await listAllDevices();
      return sendJson(res, 200, data);
    }

    if (method === "POST" && pathname === "/api/devices/auto-discover") {
      const mdns = await getMdnsServices();
      const targets = mdns.filter((m) => m.type === "_adb-tls-connect._tcp");
      const connected = [];
      for (const t of targets) {
        try {
          const { stdout } = await runAdb(["connect", t.endpoint], 6000);
          connected.push({ endpoint: t.endpoint, output: stdout.trim() });
          addLog("success", `Auto-discovered & connected ${t.endpoint}`, stdout.trim());
        } catch (err) {
          connected.push({ endpoint: t.endpoint, error: err.message });
        }
      }
      // Also try saved devices on port 5555 if not already connected
      if (targets.length === 0) {
        for (const s of db.savedDevices) {
          if (s.wifiIp) {
            try {
              const { stdout } = await runAdb(["connect", `${s.wifiIp}:5555`], 3000);
              if (stdout.includes("connected")) {
                connected.push({ endpoint: `${s.wifiIp}:5555`, output: stdout.trim() });
                addLog("success", `Reconnected saved device ${s.wifiIp}:5555`);
              }
            } catch {
              // ignore unreachable saved IP
            }
          }
        }
      }
      const data = await listAllDevices();
      return sendJson(res, 200, { ok: true, attempted: connected, ...data });
    }

    if (method === "POST" && pathname === "/api/devices/connect") {
      const { endpoint } = await readJsonBody(req);
      if (!endpoint) return sendJson(res, 400, { error: "endpoint (IP:Port) is required" });
      const { stdout } = await runAdb(["connect", endpoint.trim()], 10000);
      addLog("info", `ADB connect ${endpoint.trim()}`, stdout.trim());
      return sendJson(res, 200, { ok: true, output: stdout.trim() });
    }

    if (method === "POST" && pathname === "/api/devices/pair") {
      const { endpoint, code } = await readJsonBody(req);
      if (!endpoint || !code) {
        return sendJson(res, 400, { error: "Pairing IP:Port and 6-digit code are required" });
      }
      const { stdout } = await runAdb(["pair", endpoint.trim(), String(code).trim()], 15000);
      addLog("success", `Paired wireless device ${endpoint.trim()}`, stdout.trim());
      return sendJson(res, 200, { ok: true, output: stdout.trim() });
    }

    if (method === "POST" && pathname === "/api/devices/disconnect") {
      const { serial } = await readJsonBody(req);
      if (serial) {
        stopScrcpy(serial);
        const { stdout } = await runAdb(["disconnect", serial], 8000);
        addLog("info", `Disconnected ${serial}`, stdout.trim());
        return sendJson(res, 200, { ok: true, output: stdout.trim() });
      }
      return sendJson(res, 400, { error: "serial is required" });
    }

    if (method === "POST" && pathname === "/api/devices/tcpip") {
      const { serial } = await readJsonBody(req);
      if (!serial) return sendJson(res, 400, { error: "USB serial is required" });
      const { stdout: routeOut } = await runAdb(["-s", serial, "shell", "ip", "route"], 5000);
      const ipMatch = routeOut.match(/src\s+(\d+\.\d+\.\d+\.\d+)/);
      if (!ipMatch) {
        return sendJson(res, 400, { error: "Could not detect phone Wi-Fi IP. Make sure Wi-Fi is ON." });
      }
      const phoneIp = ipMatch[1];
      await runAdb(["-s", serial, "tcpip", "5555"], 10000);
      await new Promise((r) => setTimeout(r, 2000));
      const { stdout: connOut } = await runAdb(["connect", `${phoneIp}:5555`], 10000);
      addLog("success", `Switched ${serial} to Wi-Fi (${phoneIp}:5555)`, connOut.trim());
      return sendJson(res, 200, { ok: true, endpoint: `${phoneIp}:5555`, output: connOut.trim() });
    }

    if (method === "POST" && pathname === "/api/devices/nickname") {
      const { key, nickname } = await readJsonBody(req);
      if (!key) return sendJson(res, 400, { error: "key is required" });
      if (nickname && nickname.trim()) db.deviceNicknames[key] = nickname.trim();
      else delete db.deviceNicknames[key];
      saveDb();
      return sendJson(res, 200, { ok: true });
    }

    if (method === "POST" && pathname === "/api/devices/launch") {
      const { serials, options } = await readJsonBody(req);
      const list = Array.isArray(serials) ? serials : serials ? [serials] : [];
      const results = list.map((s) => ({ serial: s, ...launchScrcpy(s, options || {}) }));
      return sendJson(res, 200, { ok: true, results });
    }

    if (method === "POST" && pathname === "/api/devices/relaunch") {
      const { serials, options } = await readJsonBody(req);
      const list = Array.isArray(serials) ? serials : serials ? [serials] : [];
      const results = [];
      for (const s of list) {
        results.push(await relaunchScrcpy(s, options || {}));
      }
      return sendJson(res, 200, { ok: true, results });
    }

    if (method === "POST" && pathname === "/api/devices/stop") {
      const { serials, all } = await readJsonBody(req);
      if (all) {
        const stopped = [];
        for (const s of Array.from(activeScrcpy.keys())) {
          stopScrcpy(s);
          stopped.push(s);
        }
        return sendJson(res, 200, { ok: true, stopped });
      }
      const list = Array.isArray(serials) ? serials : serials ? [serials] : [];
      const stopped = list.filter((s) => stopScrcpy(s));
      return sendJson(res, 200, { ok: true, stopped });
    }

    if (method === "POST" && pathname === "/api/devices/action") {
      const { serials, action, payload } = await readJsonBody(req);
      const list = Array.isArray(serials) ? serials : serials ? [serials] : [];
      if (list.length === 0) return sendJson(res, 400, { error: "No device selected" });
      const results = [];
      for (const s of list) {
        try {
          const r = await performDeviceAction(s, action, payload || {});
          results.push({ serial: s, ...r });
        } catch (err) {
          results.push({ serial: s, ok: false, error: err.message });
        }
      }
      return sendJson(res, 200, { ok: true, results });
    }

    // Videos
    if (method === "GET" && pathname === "/api/videos") {
      const list = db.videos.map((v) => ({ ...v, exists: fs.existsSync(v.storedPath) }));
      return sendJson(res, 200, { videos: list });
    }

    if (method === "POST" && pathname === "/api/videos/upload") {
      const rawName = decodeURIComponent(req.headers["x-filename"] || `video_${Date.now()}.mp4`);
      const baseName = path.basename(rawName);
      const id = crypto.randomUUID();
      const safeStored = `${id.slice(0, 8)}_${baseName.replace(/[^a-zA-Z0-9._-]/g, "_")}`;
      const storedPath = path.join(UPLOADS_DIR, safeStored);

      await new Promise((resolve, reject) => {
        const ws = fs.createWriteStream(storedPath);
        req.pipe(ws);
        ws.on("finish", resolve);
        ws.on("error", reject);
        req.on("error", reject);
      });

      const stat = fs.statSync(storedPath);
      const titleFromName = baseName.replace(/\.[^.]+$/, "").replace(/[_-]+/g, " ");
      const item = {
        id,
        filename: baseName,
        storedPath,
        size: stat.size,
        title: titleFromName,
        caption: "",
        hashtags: "",
        platform: "Facebook Reels",
        pageName: "",
        targetDevices: [],
        status: "draft",
        createdAt: new Date().toISOString(),
        sentAt: null,
        uploadedAt: null,
      };
      db.videos.unshift(item);
      saveDb();
      addLog("success", `Added video "${baseName}" to library`, `${(stat.size / (1024 * 1024)).toFixed(2)} MB`);
      return sendJson(res, 200, { ok: true, video: item });
    }

    const videoMatch = pathname.match(/^\/api\/videos\/([^/]+)(\/(send|stream))?$/);
    if (videoMatch) {
      const videoId = videoMatch[1];
      const subAction = videoMatch[3];
      const video = db.videos.find((v) => v.id === videoId);
      if (!video) return sendJson(res, 404, { error: "Video not found" });

      if (method === "GET" && subAction === "stream") {
        return streamVideoFile(req, res, video.storedPath);
      }
      if (method === "PUT" && !subAction) {
        const body = await readJsonBody(req);
        const allowed = ["title", "caption", "hashtags", "platform", "pageName", "status", "targetDevices"];
        for (const k of allowed) {
          if (body[k] !== undefined) video[k] = body[k];
        }
        if (body.status === "uploaded" && !video.uploadedAt) {
          video.uploadedAt = new Date().toISOString();
        }
        saveDb();
        return sendJson(res, 200, { ok: true, video });
      }
      if (method === "DELETE" && !subAction) {
        db.videos = db.videos.filter((v) => v.id !== videoId);
        saveDb();
        try {
          if (video.storedPath && video.storedPath.startsWith(UPLOADS_DIR) && fs.existsSync(video.storedPath)) {
            fs.unlinkSync(video.storedPath);
          }
        } catch {
          // ignore
        }
        addLog("info", `Deleted video "${video.title || video.filename}"`);
        return sendJson(res, 200, { ok: true });
      }
      if (method === "POST" && subAction === "send") {
        const { serials, openApp } = await readJsonBody(req);
        if (!Array.isArray(serials) || serials.length === 0) {
          return sendJson(res, 400, { error: "Select at least one online phone." });
        }
        const out = await pushVideoToDevices(video, serials, openApp || "none");
        return sendJson(res, 200, { ok: true, ...out, video });
      }
    }

    // Templates
    if (method === "GET" && pathname === "/api/templates") {
      return sendJson(res, 200, { templates: db.templates });
    }
    if (method === "POST" && pathname === "/api/templates") {
      const { name, platform, caption, hashtags } = await readJsonBody(req);
      if (!name) return sendJson(res, 400, { error: "Template name is required" });
      const tpl = {
        id: crypto.randomUUID(),
        name: name.trim(),
        platform: platform || "Facebook Reels",
        caption: caption || "",
        hashtags: hashtags || "",
      };
      db.templates.unshift(tpl);
      saveDb();
      return sendJson(res, 200, { ok: true, template: tpl });
    }
    const tplMatch = pathname.match(/^\/api\/templates\/([^/]+)$/);
    if (method === "DELETE" && tplMatch) {
      db.templates = db.templates.filter((t) => t.id !== tplMatch[1]);
      saveDb();
      return sendJson(res, 200, { ok: true });
    }

    // PC Profiles
    if (method === "GET" && pathname === "/api/pc-profiles") {
      return sendJson(res, 200, { profiles: db.pcProfiles, browserFound: Boolean(BROWSER_PATH) });
    }
    if (method === "POST" && pathname === "/api/pc-profiles") {
      const { name, url } = await readJsonBody(req);
      if (!name) return sendJson(res, 400, { error: "Profile name is required" });
      const id = `prof-${Date.now()}`;
      const folder = `Profile_${name.replace(/[^a-zA-Z0-9]/g, "_").slice(0, 20)}_${Date.now().toString().slice(-4)}`;
      const profile = { id, name: name.trim(), url: (url || "https://www.facebook.com").trim(), folder };
      db.pcProfiles.push(profile);
      saveDb();
      return sendJson(res, 200, { ok: true, profile });
    }
    if (method === "POST" && pathname === "/api/pc-profiles/launch") {
      const { ids, all } = await readJsonBody(req);
      const targets = all ? db.pcProfiles : db.pcProfiles.filter((p) => (ids || []).includes(p.id));
      for (const p of targets) {
        launchPcProfile(p);
        if (targets.length > 1) await new Promise((r) => setTimeout(r, 400));
      }
      return sendJson(res, 200, { ok: true, launched: targets.length });
    }
    const profDelMatch = pathname.match(/^\/api\/pc-profiles\/([^/]+)$/);
    if (method === "DELETE" && profDelMatch) {
      db.pcProfiles = db.pcProfiles.filter((p) => p.id !== profDelMatch[1]);
      saveDb();
      return sendJson(res, 200, { ok: true });
    }

    // Settings
    if (method === "GET" && pathname === "/api/settings") {
      return sendJson(res, 200, { settings: db.settings });
    }
    if (method === "PUT" && pathname === "/api/settings") {
      const body = await readJsonBody(req);
      db.settings = { ...db.settings, ...body };
      saveDb();
      addLog("info", "Updated Control Center settings");
      return sendJson(res, 200, { ok: true, settings: db.settings });
    }

    // Screenshots & Logs
    if (method === "GET" && pathname === "/api/screenshots") {
      const files = fs
        .readdirSync(SCREENSHOTS_DIR)
        .filter((f) => f.endsWith(".png"))
        .map((f) => {
          const st = fs.statSync(path.join(SCREENSHOTS_DIR, f));
          return { name: f, url: `/screenshots/${f}`, size: st.size, time: st.mtime.toISOString() };
        })
        .sort((a, b) => (a.time < b.time ? 1 : -1));
      return sendJson(res, 200, { screenshots: files });
    }

    if (method === "GET" && pathname.startsWith("/screenshots/")) {
      const fname = path.basename(pathname);
      return serveStaticFile(res, path.join(SCREENSHOTS_DIR, fname));
    }

    if (method === "GET" && pathname === "/api/logs") {
      return sendJson(res, 200, { logs });
    }

    if (method === "POST" && pathname === "/api/clipboard") {
      const { text } = await readJsonBody(req);
      const ok = await copyToWindowsClipboard(text || "");
      return sendJson(res, 200, { ok });
    }

    // GitHub Auto-Update
    if (method === "GET" && pathname === "/api/update/status") {
      const doFetch = parsedUrl.searchParams.get("fetch") !== "0";
      const status = await getGitUpdateStatus(doFetch);
      return sendJson(res, 200, status);
    }

    if (method === "POST" && pathname === "/api/update/pull") {
      const status = await getGitUpdateStatus(true);
      if (!status.configured) {
        return sendJson(res, 400, { error: status.reason || "GitHub remote not configured" });
      }
      const { stdout } = await runGit(["pull", "--ff-only", "origin", status.branch], 30000);
      addLog("success", "Pulled latest update from GitHub", stdout);
      const updated = !stdout.toLowerCase().includes("already up to date");
      return sendJson(res, 200, { ok: true, updated, output: stdout });
    }

    // Static frontend files
    if (method === "GET") {
      const rel = pathname === "/" ? "index.html" : pathname.replace(/^\/+/, "");
      const safePath = path.resolve(PUBLIC_DIR, rel);
      if (!safePath.startsWith(PUBLIC_DIR)) {
        res.writeHead(403);
        res.end("Forbidden");
        return;
      }
      return serveStaticFile(res, safePath);
    }

    sendJson(res, 404, { error: "Endpoint not found" });
  } catch (err) {
    addLog("error", "API Error", err.message);
    sendJson(res, 500, { error: err.message || "Internal server error" });
  }
});

server.listen(PORT, HOST, () => {
  console.log(`Mobile Control Center running at http://${HOST}:${PORT}`);
});

process.on("SIGINT", () => {
  for (const s of Array.from(activeScrcpy.keys())) stopScrcpy(s);
  process.exit(0);
});
