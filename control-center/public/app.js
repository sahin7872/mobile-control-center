const state = {
  devices: [],
  mdns: [],
  savedDevices: [],
  selectedSerials: new Set(),
  videos: [],
  videoFilter: "all",
  videoSearch: "",
  templates: [],
  profiles: [],
  settings: {},
  pendingSendVideoId: null,
};

// ---------- Helpers ----------
async function api(url, options = {}) {
  const res = await fetch(url, {
    headers: { "Content-Type": "application/json", ...(options.headers || {}) },
    ...options,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
  return data;
}

function toast(msg, type = "info") {
  const container = document.getElementById("toast-container");
  const el = document.createElement("div");
  el.className = `toast ${type}`;
  el.textContent = msg;
  container.appendChild(el);
  setTimeout(() => {
    el.style.opacity = "0";
    setTimeout(() => el.remove(), 250);
  }, 3600);
}

function escapeHtml(str) {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function formatBytes(bytes) {
  if (!bytes) return "0 MB";
  const mb = bytes / (1024 * 1024);
  return mb >= 1 ? `${mb.toFixed(1)} MB` : `${(bytes / 1024).toFixed(0)} KB`;
}

function openModal(id) {
  document.getElementById(id).classList.remove("hidden");
}

function closeModal(id) {
  document.getElementById(id).classList.add("hidden");
}

// ---------- Navigation ----------
const TAB_TITLES = {
  devices: "Devices & Screen Manager",
  videos: "Video Upload Manager (A to Z)",
  templates: "Caption & Hashtag Presets",
  profiles: "PC Multi-Profile Launcher",
  logs: "Screenshots & Activity Logs",
  settings: "Control Center Settings",
};

document.querySelectorAll(".nav-item").forEach((btn) => {
  btn.addEventListener("click", () => {
    const tab = btn.dataset.tab;
    document.querySelectorAll(".nav-item").forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
    document.querySelectorAll(".tab-panel").forEach((p) => p.classList.remove("active"));
    document.getElementById(`tab-${tab}`).classList.add("active");
    document.getElementById("page-title").textContent = TAB_TITLES[tab] || "Mobile Control Center";

    if (tab === "logs") {
      loadScreenshots();
      loadLogs();
    } else if (tab === "videos") {
      loadVideos();
    } else if (tab === "profiles") {
      loadProfiles();
    }
  });
});

// ---------- Devices ----------
async function loadDevices(silent = false) {
  try {
    const data = await api("/api/devices");
    state.devices = data.devices || [];
    state.mdns = data.mdns || [];
    state.savedDevices = data.savedDevices || [];

    // Clean stale selections
    const liveSerials = new Set(state.devices.map((d) => d.serial));
    for (const s of Array.from(state.selectedSerials)) {
      if (!liveSerials.has(s)) state.selectedSerials.delete(s);
    }

    renderDevices();
    updateKPIs();
  } catch (err) {
    if (!silent) toast(`Device scan failed: ${err.message}`, "error");
  }
}

function updateKPIs() {
  const online = state.devices.filter((d) => d.state === "device");
  const mirrors = state.devices.filter((d) => d.scrcpyRunning);
  const queueCount = state.videos.filter((v) => v.status !== "uploaded").length;
  const uploadedCount = state.videos.filter((v) => v.status === "uploaded").length;

  document.getElementById("nav-device-count").textContent = online.length;
  document.getElementById("nav-video-count").textContent = state.videos.length;
  document.getElementById("pill-online").textContent = `${online.length} Online`;
  document.getElementById("pill-mirroring").textContent = `${mirrors.length} Mirroring`;

  document.getElementById("kpi-online").textContent = online.length;
  document.getElementById("kpi-mirrors").textContent = mirrors.length;
  document.getElementById("kpi-queue").textContent = queueCount;
  document.getElementById("kpi-uploaded").textContent = uploadedCount;
}

function renderDevices() {
  const grid = document.getElementById("device-grid");
  const mdnsBanner = document.getElementById("mdns-banner");

  // Show unconnected mDNS wireless debugging phones
  const connectedSet = new Set(state.devices.map((d) => d.serial));
  const availableMdns = state.mdns.filter(
    (m) => m.type === "_adb-tls-connect._tcp" && !connectedSet.has(m.endpoint)
  );
  if (availableMdns.length > 0) {
    mdnsBanner.classList.remove("hidden");
    mdnsBanner.innerHTML = `
      <div><strong>${availableMdns.length} Wireless Debugging phone(s) detected on Wi-Fi:</strong>
      ${availableMdns.map((m) => `<code>${escapeHtml(m.endpoint)}</code>`).join(", ")}</div>
      <button class="btn btn-sm btn-success" onclick="autoDiscoverWifi()">Connect Now</button>
    `;
  } else {
    mdnsBanner.classList.add("hidden");
  }

  // Update Bulk Bar
  const bulkBar = document.getElementById("bulk-bar");
  if (state.selectedSerials.size > 0) {
    bulkBar.classList.remove("hidden");
    document.getElementById("bulk-count").textContent = state.selectedSerials.size;
  } else {
    bulkBar.classList.add("hidden");
  }

  if (state.devices.length === 0) {
    grid.innerHTML = `
      <div class="empty-state">
        <div style="font-size:28px; margin-bottom:8px;">&#128241;</div>
        <div><strong>No mobile devices connected right now.</strong></div>
        <div class="muted" style="margin:6px 0 14px;">Click <strong>Auto-Discover Wi-Fi</strong>, connect via USB cable, or pair a new wireless phone.</div>
        <div class="row-gap" style="justify-content:center;">
          <button class="btn btn-primary" onclick="autoDiscoverWifi()">&#128225; Auto-Discover Wi-Fi</button>
          <button class="btn btn-secondary" onclick="openModal('modal-wireless')">+ Pair / Connect Wi-Fi</button>
        </div>
      </div>
    `;
    return;
  }

  grid.innerHTML = state.devices
    .map((d) => {
      const displayName = d.nickname || `${d.manufacturer ? d.manufacturer + " " : ""}${d.model}`;
      const isOnline = d.state === "device";
      const isSelected = state.selectedSerials.has(d.serial);
      const nickKey = d.hardwareSerial || d.serial;
      const batText = d.battery !== null ? `${d.battery}%${d.charging ? " &#9889;" : ""}` : "N/A";
      const connPill =
        d.connection === "wifi"
          ? `<span class="pill pill-purple">Wi-Fi</span>`
          : `<span class="pill pill-blue">USB</span>`;
      const mirrorPill = d.scrcpyRunning
        ? `<span class="pill pill-green">&#9679; Mirroring</span>`
        : isOnline
        ? `<span class="pill pill-amber">Idle</span>`
        : `<span class="pill pill-red">${escapeHtml(d.state)}</span>`;

      return `
        <div class="device-card ${d.scrcpyRunning ? "mirroring" : ""} ${isSelected ? "selected" : ""}">
          <div class="device-main-row">
            <div class="device-left">
              <input type="checkbox" class="device-checkbox" ${isSelected ? "checked" : ""}
                onchange="toggleSelectDevice('${escapeHtml(d.serial)}', this.checked)" />
              <div class="device-identity">
                <div class="device-name">
                  ${escapeHtml(displayName)}
                  <button class="edit-nick-btn" title="Rename device"
                    onclick="renameDevice('${escapeHtml(nickKey)}', '${escapeHtml(d.nickname || "")}')">&#9998;</button>
                </div>
                <div class="device-meta">${escapeHtml(d.serial)}${d.androidVersion ? " &bull; Android " + escapeHtml(d.androidVersion) : ""}</div>
              </div>
              <div class="device-inline-stats">
                ${connPill}
                ${mirrorPill}
                <span class="stat-chip">&#128267; <strong>${batText}</strong></span>
                <span class="stat-chip">&#127760; <strong>${escapeHtml(d.wifiIp || "Unknown")}</strong></span>
              </div>
            </div>

            <div class="device-primary-actions">
              <button class="btn btn-primary" ${!isOnline ? "disabled" : ""}
                onclick="launchDevice('${escapeHtml(d.serial)}', '${escapeHtml(displayName)}')">
                &#9654; Launch
              </button>
              <button class="btn btn-warning" ${!isOnline ? "disabled" : ""}
                onclick="relaunchDevice('${escapeHtml(d.serial)}', '${escapeHtml(displayName)}')">
                &#8635; Relaunch
              </button>
              <button class="btn btn-danger-outline" ${!d.scrcpyRunning ? "disabled" : ""}
                onclick="stopDevice('${escapeHtml(d.serial)}')">
                &#9632; Stop
              </button>
              ${
                d.connection === "usb"
                  ? `<button class="btn btn-secondary" ${!isOnline ? "disabled" : ""}
                      onclick="switchToWifi('${escapeHtml(d.serial)}')" title="Switch this USB phone to wireless Wi-Fi mode">
                      &#128225; USB &rarr; Wi-Fi
                    </button>`
                  : `<button class="btn btn-secondary"
                      onclick="disconnectDevice('${escapeHtml(d.serial)}')" title="Disconnect wireless ADB">
                      Disconnect
                    </button>`
              }
            </div>
          </div>

          <div class="remote-strip">
            <div class="remote-group">
              <span class="remote-label">Remote</span>
              <button class="btn btn-xs btn-secondary" ${!isOnline ? "disabled" : ""} onclick="remoteAction('${escapeHtml(d.serial)}', 'wake')">Wake</button>
              <button class="btn btn-xs btn-secondary" ${!isOnline ? "disabled" : ""} onclick="remoteAction('${escapeHtml(d.serial)}', 'home')">Home</button>
              <button class="btn btn-xs btn-secondary" ${!isOnline ? "disabled" : ""} onclick="remoteAction('${escapeHtml(d.serial)}', 'back')">Back</button>
              <button class="btn btn-xs btn-secondary" ${!isOnline ? "disabled" : ""} onclick="remoteAction('${escapeHtml(d.serial)}', 'recents')">Recents</button>
              <button class="btn btn-xs btn-secondary" ${!isOnline ? "disabled" : ""} onclick="takeScreenshot('${escapeHtml(d.serial)}')">&#128248; Shot</button>
            </div>
            <div class="remote-group">
              <span class="remote-label">Quick Apps</span>
              <button class="btn btn-xs btn-secondary" ${!isOnline ? "disabled" : ""} onclick="openPhoneApp('${escapeHtml(d.serial)}', 'facebook')">Facebook</button>
              <button class="btn btn-xs btn-secondary" ${!isOnline ? "disabled" : ""} onclick="openPhoneApp('${escapeHtml(d.serial)}', 'meta_business')">Biz Suite</button>
              <button class="btn btn-xs btn-secondary" ${!isOnline ? "disabled" : ""} onclick="openPhoneApp('${escapeHtml(d.serial)}', 'tiktok')">TikTok</button>
              <button class="btn btn-xs btn-secondary" ${!isOnline ? "disabled" : ""} onclick="openPhoneApp('${escapeHtml(d.serial)}', 'settings_apps')">Apps</button>
            </div>
          </div>
        </div>
      `;
    })
    .join("");
}

function toggleSelectDevice(serial, checked) {
  if (checked) state.selectedSerials.add(serial);
  else state.selectedSerials.delete(serial);
  renderDevices();
}

function clearDeviceSelection() {
  state.selectedSerials.clear();
  renderDevices();
}

async function renameDevice(key, current) {
  const next = prompt("Enter a custom name for this mobile (e.g. Phone 1 - Main):", current);
  if (next === null) return;
  try {
    await api("/api/devices/nickname", {
      method: "POST",
      body: JSON.stringify({ key, nickname: next }),
    });
    toast("Device name updated", "success");
    loadDevices(true);
  } catch (err) {
    toast(err.message, "error");
  }
}

async function launchDevice(serial, title) {
  try {
    await api("/api/devices/launch", {
      method: "POST",
      body: JSON.stringify({ serials: [serial], options: { title } }),
    });
    toast(`Launched screen for ${title}`, "success");
    setTimeout(() => loadDevices(true), 600);
  } catch (err) {
    toast(err.message, "error");
  }
}

async function relaunchDevice(serial, title) {
  try {
    toast(`Relaunching ${title}...`, "info");
    await api("/api/devices/relaunch", {
      method: "POST",
      body: JSON.stringify({ serials: [serial], options: { title } }),
    });
    toast(`Relaunched ${title}`, "success");
    setTimeout(() => loadDevices(true), 800);
  } catch (err) {
    toast(err.message, "error");
  }
}

async function stopDevice(serial) {
  try {
    await api("/api/devices/stop", {
      method: "POST",
      body: JSON.stringify({ serials: [serial] }),
    });
    toast("Screen mirror stopped", "info");
    setTimeout(() => loadDevices(true), 400);
  } catch (err) {
    toast(err.message, "error");
  }
}

async function switchToWifi(serial) {
  try {
    toast("Switching USB device to Wi-Fi mode...", "info");
    const res = await api("/api/devices/tcpip", {
      method: "POST",
      body: JSON.stringify({ serial }),
    });
    toast(`Connected wirelessly at ${res.endpoint}! You can unplug USB now.`, "success");
    loadDevices(true);
  } catch (err) {
    toast(err.message, "error");
  }
}

async function disconnectDevice(serial) {
  try {
    await api("/api/devices/disconnect", {
      method: "POST",
      body: JSON.stringify({ serial }),
    });
    toast(`Disconnected ${serial}`, "info");
    loadDevices(true);
  } catch (err) {
    toast(err.message, "error");
  }
}

async function remoteAction(serial, action) {
  try {
    await api("/api/devices/action", {
      method: "POST",
      body: JSON.stringify({ serials: [serial], action }),
    });
  } catch (err) {
    toast(err.message, "error");
  }
}

async function openPhoneApp(serial, app) {
  try {
    await api("/api/devices/action", {
      method: "POST",
      body: JSON.stringify({ serials: [serial], action: "open_app", payload: { app } }),
    });
    toast(`Opened ${app.replace("_", " ")} on phone`, "success");
  } catch (err) {
    toast(err.message, "error");
  }
}

async function takeScreenshot(serial) {
  try {
    toast("Capturing phone screenshot...", "info");
    const res = await api("/api/devices/action", {
      method: "POST",
      body: JSON.stringify({ serials: [serial], action: "screenshot" }),
    });
    const r = res.results && res.results[0];
    if (r && r.ok) {
      toast(`Screenshot saved: ${r.filename}`, "success");
      loadScreenshots();
    } else {
      toast((r && r.error) || "Screenshot failed", "error");
    }
  } catch (err) {
    toast(err.message, "error");
  }
}

async function bulkDeviceAction(kind) {
  const serials = Array.from(state.selectedSerials);
  if (serials.length === 0) return;
  try {
    await api(`/api/devices/${kind}`, {
      method: "POST",
      body: JSON.stringify({ serials }),
    });
    toast(`${kind.toUpperCase()} executed on ${serials.length} mobile(s)`, "success");
    setTimeout(() => loadDevices(true), 800);
  } catch (err) {
    toast(err.message, "error");
  }
}

async function bulkRemote(action) {
  const serials = Array.from(state.selectedSerials);
  if (serials.length === 0) return;
  await api("/api/devices/action", {
    method: "POST",
    body: JSON.stringify({ serials, action }),
  });
  toast(`Sent ${action} to ${serials.length} mobile(s)`, "success");
}

async function bulkOpenApp(app) {
  const serials = Array.from(state.selectedSerials);
  if (serials.length === 0) return;
  await api("/api/devices/action", {
    method: "POST",
    body: JSON.stringify({ serials, action: "open_app", payload: { app } }),
  });
  toast(`Opened ${app} on ${serials.length} mobile(s)`, "success");
}

async function autoDiscoverWifi() {
  try {
    toast("Scanning Wi-Fi for phones...", "info");
    const res = await api("/api/devices/auto-discover", { method: "POST" });
    state.devices = res.devices || [];
    state.mdns = res.mdns || [];
    renderDevices();
    updateKPIs();
    if (res.attempted && res.attempted.length > 0) {
      toast(`Discovered & connected ${res.attempted.length} wireless device(s)`, "success");
    } else {
      toast("Scan complete. Ensure Wireless Debugging is ON on your phone.", "warn");
    }
  } catch (err) {
    toast(err.message, "error");
  }
}

// Top Bar Buttons
document.getElementById("btn-auto-discover").addEventListener("click", autoDiscoverWifi);
document.getElementById("btn-add-wireless").addEventListener("click", () => openModal("modal-wireless"));
document.getElementById("btn-refresh-all").addEventListener("click", () => {
  loadDevices();
  loadVideos();
  toast("Refreshed", "info");
});

document.getElementById("btn-launch-all").addEventListener("click", async () => {
  const online = state.devices.filter((d) => d.state === "device").map((d) => d.serial);
  if (online.length === 0) return toast("No online devices to launch", "warn");
  await api("/api/devices/launch", { method: "POST", body: JSON.stringify({ serials: online }) });
  toast(`Launched ${online.length} mobile screen(s)`, "success");
  setTimeout(() => loadDevices(true), 700);
});

document.getElementById("btn-relaunch-all").addEventListener("click", async () => {
  const online = state.devices.filter((d) => d.state === "device").map((d) => d.serial);
  if (online.length === 0) return toast("No online devices to relaunch", "warn");
  toast(`Relaunching ${online.length} mobile(s)...`, "info");
  await api("/api/devices/relaunch", { method: "POST", body: JSON.stringify({ serials: online }) });
  toast(`Relaunched ${online.length} mobile(s)`, "success");
  setTimeout(() => loadDevices(true), 900);
});

document.getElementById("btn-stop-all").addEventListener("click", async () => {
  await api("/api/devices/stop", { method: "POST", body: JSON.stringify({ all: true }) });
  toast("Stopped all screen mirrors", "info");
  setTimeout(() => loadDevices(true), 500);
});

document.getElementById("btn-do-connect").addEventListener("click", async () => {
  const ep = document.getElementById("input-connect-ep").value.trim();
  if (!ep) return toast("Enter IP:Port", "warn");
  try {
    const res = await api("/api/devices/connect", { method: "POST", body: JSON.stringify({ endpoint: ep }) });
    toast(res.output || "Connected", "success");
    closeModal("modal-wireless");
    loadDevices(true);
  } catch (err) {
    toast(err.message, "error");
  }
});

document.getElementById("btn-do-pair").addEventListener("click", async () => {
  const ep = document.getElementById("input-pair-ep").value.trim();
  const code = document.getElementById("input-pair-code").value.trim();
  if (!ep || !code) return toast("Enter pairing IP:Port and 6-digit code", "warn");
  try {
    const res = await api("/api/devices/pair", { method: "POST", body: JSON.stringify({ endpoint: ep, code }) });
    toast(res.output || "Paired successfully! Now click Auto-Discover Wi-Fi.", "success");
    closeModal("modal-wireless");
    setTimeout(autoDiscoverWifi, 800);
  } catch (err) {
    toast(err.message, "error");
  }
});

// ---------- Videos (A to Z Upload Manager) ----------
const dropzone = document.getElementById("upload-dropzone");
const fileInput = document.getElementById("video-file-input");

dropzone.addEventListener("click", () => fileInput.click());
dropzone.addEventListener("dragover", (e) => {
  e.preventDefault();
  dropzone.classList.add("dragover");
});
dropzone.addEventListener("dragleave", () => dropzone.classList.remove("dragover"));
dropzone.addEventListener("drop", (e) => {
  e.preventDefault();
  dropzone.classList.remove("dragover");
  if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
    uploadVideoFiles(Array.from(e.dataTransfer.files));
  }
});
fileInput.addEventListener("change", () => {
  if (fileInput.files && fileInput.files.length > 0) {
    uploadVideoFiles(Array.from(fileInput.files));
    fileInput.value = "";
  }
});

async function uploadVideoFiles(files) {
  const progWrap = document.getElementById("upload-progress");
  const progFill = document.getElementById("progress-fill");
  const progText = document.getElementById("progress-text");
  progWrap.classList.remove("hidden");

  for (let i = 0; i < files.length; i++) {
    const file = files[i];
    progText.textContent = `Importing (${i + 1}/${files.length}): ${file.name}`;
    progFill.style.width = "0%";
    try {
      await new Promise((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        xhr.open("POST", "/api/videos/upload");
        xhr.setRequestHeader("X-Filename", encodeURIComponent(file.name));
        xhr.upload.onprogress = (ev) => {
          if (ev.lengthComputable) {
            const pct = Math.round((ev.loaded / ev.total) * 100);
            progFill.style.width = `${pct}%`;
          }
        };
        xhr.onload = () => {
          if (xhr.status >= 200 && xhr.status < 300) resolve();
          else reject(new Error(xhr.responseText || "Upload failed"));
        };
        xhr.onerror = () => reject(new Error("Network error during upload"));
        xhr.send(file);
      });
      toast(`Added "${file.name}" to Video Manager`, "success");
    } catch (err) {
      toast(`Failed "${file.name}": ${err.message}`, "error");
    }
  }

  progWrap.classList.add("hidden");
  loadVideos();
}

async function loadVideos() {
  try {
    const data = await api("/api/videos");
    state.videos = data.videos || [];
    renderVideos();
    updateKPIs();
  } catch (err) {
    toast(err.message, "error");
  }
}

document.querySelectorAll("#video-filters .filter-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.querySelectorAll("#video-filters .filter-btn").forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
    state.videoFilter = btn.dataset.filter;
    renderVideos();
  });
});

document.getElementById("video-search").addEventListener("input", (e) => {
  state.videoSearch = e.target.value.toLowerCase();
  renderVideos();
});

function renderVideos() {
  const list = document.getElementById("video-list");
  let filtered = state.videos;
  if (state.videoFilter !== "all") {
    filtered = filtered.filter((v) => v.status === state.videoFilter);
  }
  if (state.videoSearch) {
    filtered = filtered.filter((v) =>
      `${v.title} ${v.caption} ${v.hashtags} ${v.pageName} ${v.platform}`.toLowerCase().includes(state.videoSearch)
    );
  }

  if (filtered.length === 0) {
    list.innerHTML = `<div class="empty-state">No videos match this filter. Drag &amp; drop a video above to get started.</div>`;
    return;
  }

  const tplOptions = state.templates
    .map((t) => `<option value="${escapeHtml(t.id)}">Apply Preset: ${escapeHtml(t.name)}</option>`)
    .join("");

  list.innerHTML = filtered
    .map((v) => {
      const statusBadge =
        v.status === "uploaded"
          ? `<span class="pill pill-green">Uploaded</span>`
          : v.status === "sent"
          ? `<span class="pill pill-blue">Sent to Phone</span>`
          : `<span class="pill pill-amber">Draft</span>`;

      return `
        <div class="video-card" data-vid="${escapeHtml(v.id)}">
          <div class="video-preview-wrap">
            <video src="/api/videos/${escapeHtml(v.id)}/stream" controls preload="metadata"></video>
            <div class="video-file-meta">
              <span title="${escapeHtml(v.filename)}">${escapeHtml(v.filename.slice(0, 22))}</span>
              <span>${formatBytes(v.size)}</span>
            </div>
          </div>

          <div class="video-editor">
            <div class="video-header-row">
              <div class="row-gap">
                ${statusBadge}
                <select style="width:auto;" onchange="saveVideoField('${escapeHtml(v.id)}', 'platform', this.value)">
                  ${["Facebook Reels", "Facebook Video", "TikTok", "YouTube Shorts", "Instagram Reels"]
                    .map((p) => `<option ${v.platform === p ? "selected" : ""}>${p}</option>`)
                    .join("")}
                </select>
                <select style="width:auto;" onchange="applyTemplateToVideo('${escapeHtml(v.id)}', this.value); this.value='';">
                  <option value="">+ Apply Preset...</option>
                  ${tplOptions}
                </select>
              </div>
              <div class="row-gap">
                <button class="btn btn-xs btn-secondary" onclick="copyVideoCaption('${escapeHtml(v.id)}')">&#128203; Copy Caption</button>
                <button class="btn btn-xs btn-danger-outline" onclick="deleteVideo('${escapeHtml(v.id)}')">Delete</button>
              </div>
            </div>

            <div class="form-row-2">
              <input type="text" value="${escapeHtml(v.title)}" placeholder="Video Title"
                onblur="saveVideoField('${escapeHtml(v.id)}', 'title', this.value)" />
              <input type="text" value="${escapeHtml(v.pageName)}" placeholder="Target Page / Account Name (e.g. Page 1)"
                onblur="saveVideoField('${escapeHtml(v.id)}', 'pageName', this.value)" />
            </div>

            <textarea rows="2" placeholder="Write caption for Facebook / TikTok..."
              onblur="saveVideoField('${escapeHtml(v.id)}', 'caption', this.value)">${escapeHtml(v.caption)}</textarea>

            <input type="text" value="${escapeHtml(v.hashtags)}" placeholder="#reels #viral #trending #fyp"
              onblur="saveVideoField('${escapeHtml(v.id)}', 'hashtags', this.value)" />

            <div class="video-actions-row">
              <div class="muted small">
                ${v.sentAt ? `Last sent: ${new Date(v.sentAt).toLocaleTimeString()}` : "Not pushed to phone yet"}
              </div>
              <div class="row-gap">
                ${
                  v.status !== "uploaded"
                    ? `<button class="btn btn-sm btn-success" onclick="saveVideoField('${escapeHtml(v.id)}', 'status', 'uploaded', true)">&#10003; Mark Uploaded</button>`
                    : `<button class="btn btn-sm btn-secondary" onclick="saveVideoField('${escapeHtml(v.id)}', 'status', 'draft', true)">Reset to Draft</button>`
                }
                <button class="btn btn-sm btn-primary" onclick="openSendVideoModal('${escapeHtml(v.id)}')">
                  &#128640; Push to Phone(s) &amp; Ready
                </button>
              </div>
            </div>
          </div>
        </div>
      `;
    })
    .join("");
}

async function saveVideoField(id, field, value, rerender = false) {
  try {
    const res = await api(`/api/videos/${id}`, {
      method: "PUT",
      body: JSON.stringify({ [field]: value }),
    });
    const idx = state.videos.findIndex((v) => v.id === id);
    if (idx >= 0) state.videos[idx] = { ...state.videos[idx], ...res.video };
    updateKPIs();
    if (rerender) renderVideos();
  } catch (err) {
    toast(err.message, "error");
  }
}

async function applyTemplateToVideo(videoId, tplId) {
  if (!tplId) return;
  const tpl = state.templates.find((t) => t.id === tplId);
  if (!tpl) return;
  try {
    await api(`/api/videos/${videoId}`, {
      method: "PUT",
      body: JSON.stringify({
        platform: tpl.platform,
        caption: tpl.caption,
        hashtags: tpl.hashtags,
      }),
    });
    toast(`Applied preset "${tpl.name}"`, "success");
    loadVideos();
  } catch (err) {
    toast(err.message, "error");
  }
}

async function copyVideoCaption(videoId) {
  const v = state.videos.find((x) => x.id === videoId);
  if (!v) return;
  const text = [v.caption, v.hashtags].filter(Boolean).join("\n\n").trim();
  if (!text) return toast("No caption or hashtags written yet", "warn");
  await api("/api/clipboard", { method: "POST", body: JSON.stringify({ text }) });
  toast("Caption + hashtags copied to clipboard! Press Ctrl+V in phone.", "success");
}

async function deleteVideo(videoId) {
  if (!confirm("Delete this video from the library?")) return;
  await api(`/api/videos/${videoId}`, { method: "DELETE" });
  toast("Video deleted", "info");
  loadVideos();
}

function openSendVideoModal(videoId) {
  const v = state.videos.find((x) => x.id === videoId);
  if (!v) return;
  state.pendingSendVideoId = videoId;
  document.getElementById("send-video-summary").innerHTML = `
    <strong>${escapeHtml(v.title || v.filename)}</strong>
    <div class="muted small">${escapeHtml(v.platform)} &bull; ${formatBytes(v.size)} ${v.pageName ? "&bull; " + escapeHtml(v.pageName) : ""}</div>
  `;

  const online = state.devices.filter((d) => d.state === "device");
  const listEl = document.getElementById("send-device-list");
  if (online.length === 0) {
    listEl.innerHTML = `<div class="muted">No online phones found. Connect a phone first.</div>`;
  } else {
    listEl.innerHTML = online
      .map((d) => {
        const label = d.nickname || `${d.manufacturer} ${d.model}`.trim();
        return `
          <label class="toggle-item">
            <input type="checkbox" class="send-target-cb" value="${escapeHtml(d.serial)}" checked />
            <span><strong>${escapeHtml(label)}</strong> <span class="muted small">(${escapeHtml(d.serial)})</span></span>
          </label>
        `;
      })
      .join("");
  }

  // Pick smart default app based on platform
  const appSelect = document.getElementById("send-open-app");
  if (v.platform.includes("TikTok")) appSelect.value = "tiktok";
  else if (v.platform.includes("Facebook")) appSelect.value = "facebook";
  else appSelect.value = "gallery";

  openModal("modal-send-video");
}

document.getElementById("btn-confirm-send").addEventListener("click", async () => {
  const videoId = state.pendingSendVideoId;
  const serials = Array.from(document.querySelectorAll(".send-target-cb:checked")).map((cb) => cb.value);
  if (serials.length === 0) return toast("Select at least one online phone", "warn");
  const openApp = document.getElementById("send-open-app").value;

  const btn = document.getElementById("btn-confirm-send");
  btn.disabled = true;
  btn.textContent = "Transferring...";
  try {
    const res = await api(`/api/videos/${videoId}/send`, {
      method: "POST",
      body: JSON.stringify({ serials, openApp }),
    });
    const okCount = (res.results || []).filter((r) => r.ok).length;
    toast(
      `Sent video to ${okCount}/${serials.length} phone(s)!${res.clipboardCopied ? " Caption copied (Ctrl+V)." : ""}`,
      okCount > 0 ? "success" : "error"
    );
    closeModal("modal-send-video");
    loadVideos();
  } catch (err) {
    toast(err.message, "error");
  } finally {
    btn.disabled = false;
    btn.innerHTML = "&#128640; Send to Selected Phone(s)";
  }
});

// ---------- Templates ----------
async function loadTemplates() {
  const data = await api("/api/templates");
  state.templates = data.templates || [];
  const grid = document.getElementById("template-grid");
  if (state.templates.length === 0) {
    grid.innerHTML = `<div class="empty-state">No presets saved yet.</div>`;
    return;
  }
  grid.innerHTML = state.templates
    .map(
      (t) => `
      <div class="card">
        <div class="card-header" style="margin-bottom:8px;">
          <strong>${escapeHtml(t.name)}</strong>
          <span class="pill pill-purple">${escapeHtml(t.platform)}</span>
        </div>
        <p class="muted" style="margin-bottom:8px;">${escapeHtml(t.caption)}</p>
        <div style="font-size:12px; color:#93c5fd; margin-bottom:12px;">${escapeHtml(t.hashtags)}</div>
        <div class="row-gap">
          <button class="btn btn-xs btn-secondary" onclick="copyTemplate('${escapeHtml(t.id)}')">&#128203; Copy</button>
          <button class="btn btn-xs btn-danger-outline" onclick="deleteTemplate('${escapeHtml(t.id)}')">Delete</button>
        </div>
      </div>
    `
    )
    .join("");
}

document.getElementById("btn-save-template").addEventListener("click", async () => {
  const name = document.getElementById("tpl-name").value.trim();
  const platform = document.getElementById("tpl-platform").value;
  const caption = document.getElementById("tpl-caption").value.trim();
  const hashtags = document.getElementById("tpl-hashtags").value.trim();
  if (!name) return toast("Enter a preset name", "warn");
  await api("/api/templates", {
    method: "POST",
    body: JSON.stringify({ name, platform, caption, hashtags }),
  });
  document.getElementById("tpl-name").value = "";
  document.getElementById("tpl-caption").value = "";
  document.getElementById("tpl-hashtags").value = "";
  toast("Preset saved", "success");
  loadTemplates();
});

async function copyTemplate(id) {
  const t = state.templates.find((x) => x.id === id);
  if (!t) return;
  const text = [t.caption, t.hashtags].filter(Boolean).join("\n\n");
  await api("/api/clipboard", { method: "POST", body: JSON.stringify({ text }) });
  toast("Preset copied to clipboard!", "success");
}

async function deleteTemplate(id) {
  await api(`/api/templates/${id}`, { method: "DELETE" });
  toast("Preset deleted", "info");
  loadTemplates();
}

// ---------- PC Profiles ----------
async function loadProfiles() {
  const data = await api("/api/pc-profiles");
  state.profiles = data.profiles || [];
  const grid = document.getElementById("profile-grid");
  grid.innerHTML = state.profiles
    .map(
      (p) => `
      <div class="card">
        <div class="card-header" style="margin-bottom:8px;">
          <strong>${escapeHtml(p.name)}</strong>
          <span class="pill pill-blue">Isolated</span>
        </div>
        <div class="muted small" style="margin-bottom:12px; word-break:break-all;">${escapeHtml(p.url)}</div>
        <div class="row-gap">
          <button class="btn btn-sm btn-primary" onclick="launchProfile('${escapeHtml(p.id)}')">&#9654; Open Window</button>
          <button class="btn btn-sm btn-danger-outline" onclick="deleteProfile('${escapeHtml(p.id)}')">Remove</button>
        </div>
      </div>
    `
    )
    .join("");
}

async function launchProfile(id) {
  try {
    await api("/api/pc-profiles/launch", { method: "POST", body: JSON.stringify({ ids: [id] }) });
    toast("Opened isolated browser window", "success");
  } catch (err) {
    toast(err.message, "error");
  }
}

async function deleteProfile(id) {
  await api(`/api/pc-profiles/${id}`, { method: "DELETE" });
  loadProfiles();
}

document.getElementById("btn-open-all-profiles").addEventListener("click", async () => {
  await api("/api/pc-profiles/launch", { method: "POST", body: JSON.stringify({ all: true }) });
  toast("Launched all PC profiles", "success");
});

document.getElementById("btn-add-profile-modal").addEventListener("click", () => openModal("modal-add-profile"));
document.getElementById("btn-confirm-add-profile").addEventListener("click", async () => {
  const name = document.getElementById("new-profile-name").value.trim();
  const url = document.getElementById("new-profile-url").value.trim();
  if (!name) return toast("Enter profile name", "warn");
  await api("/api/pc-profiles", { method: "POST", body: JSON.stringify({ name, url }) });
  document.getElementById("new-profile-name").value = "";
  closeModal("modal-add-profile");
  toast("Profile created", "success");
  loadProfiles();
});

// ---------- Screenshots & Logs ----------
async function loadScreenshots() {
  try {
    const data = await api("/api/screenshots");
    const grid = document.getElementById("screenshot-grid");
    const shots = data.screenshots || [];
    if (shots.length === 0) {
      grid.innerHTML = `<div class="empty-state">No screenshots yet. Click "Shot" on any device card.</div>`;
      return;
    }
    grid.innerHTML = shots
      .map(
        (s) => `
        <a class="shot-item" href="${escapeHtml(s.url)}" target="_blank">
          <img src="${escapeHtml(s.url)}" alt="${escapeHtml(s.name)}" loading="lazy" />
          <div>${escapeHtml(s.name)}</div>
        </a>
      `
      )
      .join("");
  } catch {
    // ignore
  }
}

async function loadLogs() {
  try {
    const data = await api("/api/logs");
    const box = document.getElementById("log-console");
    box.innerHTML = (data.logs || [])
      .map(
        (l) => `
        <div class="log-line log-${escapeHtml(l.level)}">
          <span class="log-time">[${new Date(l.time).toLocaleTimeString()}]</span>
          <span>${escapeHtml(l.message)}</span>
          ${l.details ? `<div class="log-detail">${escapeHtml(l.details)}</div>` : ""}
        </div>
      `
      )
      .join("");
  } catch {
    // ignore
  }
}

// ---------- Settings ----------
async function loadSettings() {
  const data = await api("/api/settings");
  state.settings = data.settings || {};
  document.getElementById("set-maxSize").value = String(state.settings.maxSize ?? 1080);
  document.getElementById("set-bitrate").value = state.settings.bitrate || "8M";
  document.getElementById("set-maxFps").value = String(state.settings.maxFps ?? 60);
  document.getElementById("set-remoteFolder").value = state.settings.remoteFolder || "/sdcard/Download/MobileController";
  document.getElementById("set-stayAwake").checked = Boolean(state.settings.stayAwake);
  document.getElementById("set-turnScreenOff").checked = Boolean(state.settings.turnScreenOff);
  document.getElementById("set-alwaysOnTop").checked = Boolean(state.settings.alwaysOnTop);
  document.getElementById("set-noAudio").checked = Boolean(state.settings.noAudio);
}

document.getElementById("btn-save-settings").addEventListener("click", async () => {
  const payload = {
    maxSize: Number(document.getElementById("set-maxSize").value),
    bitrate: document.getElementById("set-bitrate").value,
    maxFps: Number(document.getElementById("set-maxFps").value),
    remoteFolder: document.getElementById("set-remoteFolder").value.trim() || "/sdcard/Download/MobileController",
    stayAwake: document.getElementById("set-stayAwake").checked,
    turnScreenOff: document.getElementById("set-turnScreenOff").checked,
    alwaysOnTop: document.getElementById("set-alwaysOnTop").checked,
    noAudio: document.getElementById("set-noAudio").checked,
  };
  await api("/api/settings", { method: "PUT", body: JSON.stringify(payload) });
  toast("Settings saved! Applied on next Launch / Relaunch.", "success");
});

// ---------- GitHub Auto-Update ----------
let updateAvailableNow = false;

async function checkForUpdates(manual = false) {
  const btn = document.getElementById("btn-check-update");
  const hint = document.getElementById("update-status-hint");
  if (!btn) return;
  try {
    if (manual) btn.textContent = "Checking...";
    const st = await api("/api/update/status?fetch=1");
    if (!st.configured) {
      updateAvailableNow = false;
      hint.textContent = "GitHub Sync: Not linked";
      btn.className = "btn btn-xs btn-secondary";
      btn.innerHTML = "&#8635; Check GitHub Updates";
      if (manual) toast(st.reason || "GitHub remote not linked yet", "warn");
      return;
    }
    if (st.updateAvailable) {
      updateAvailableNow = true;
      hint.textContent = `${st.behind} new update(s) ready!`;
      btn.className = "btn btn-xs btn-success";
      btn.innerHTML = `&#11015; Install Update (${st.behind})`;
      if (manual) toast(`${st.behind} update(s) available on GitHub! Click Install Update.`, "success");
    } else {
      updateAvailableNow = false;
      hint.textContent = `Up to date (${st.localHash || "main"})`;
      btn.className = "btn btn-xs btn-secondary";
      btn.innerHTML = "&#8635; Check GitHub Updates";
      if (manual) toast("Already on the latest version!", "success");
    }
  } catch (err) {
    if (manual) toast(`Update check failed: ${err.message}`, "error");
  }
}

document.getElementById("btn-check-update").addEventListener("click", async () => {
  if (!updateAvailableNow) {
    return checkForUpdates(true);
  }
  const btn = document.getElementById("btn-check-update");
  btn.disabled = true;
  btn.textContent = "Updating...";
  try {
    const res = await api("/api/update/pull", { method: "POST" });
    toast("Updated from GitHub! Reloading dashboard...", "success");
    setTimeout(() => window.location.reload(), 1200);
  } catch (err) {
    toast(`Update failed: ${err.message}`, "error");
  } finally {
    btn.disabled = false;
  }
});

// ---------- Boot ----------
async function init() {
  await Promise.all([loadSettings(), loadTemplates(), loadVideos(), loadProfiles(), loadDevices(true)]);
  // Live poll devices every 5 seconds
  setInterval(() => loadDevices(true), 5000);
  // Check GitHub updates on boot and every 5 minutes
  checkForUpdates(false);
  setInterval(() => checkForUpdates(false), 5 * 60 * 1000);
}

init();
