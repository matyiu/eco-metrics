const appApi = () => window.go?.main?.App;

const state = {
  mode: "status",
  activeTab: "status",
  isFirstRun: false,
  privilegeMode: "—",
  lastAgentState: "UNREACHABLE",
  pollTimer: null,
};

function showBanner(text, kind = "info") {
  const el = document.getElementById("banner");
  if (!text) {
    el.classList.add("hidden");
    el.textContent = "";
    return;
  }
  el.textContent = text;
  el.className = `banner ${kind}`;
}

function formatTimestamp(ts) {
  if (!ts) return "Never";
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return ts;
  return d.toLocaleString();
}

function setBrandDot(cls) {
  const dot = document.getElementById("brand-dot");
  dot.className = `brand-dot ${cls}`;
}

function switchTab(tab) {
  state.activeTab = tab;
  document.querySelectorAll(".tab").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.tab === tab);
  });
  document.getElementById("view-status").classList.toggle("hidden", tab !== "status");
  document.getElementById("view-settings").classList.toggle("hidden", tab !== "settings");
}

function renderSensorHealth(sensorHealth) {
  const container = document.getElementById("sensor-list");
  container.innerHTML = "";
  const entries = Object.entries(sensorHealth || {});
  if (entries.length === 0) {
    const p = document.createElement("p");
    p.className = "muted";
    p.textContent = "No sensor probes reported yet.";
    container.appendChild(p);
    return;
  }

  entries.sort(([a], [b]) => a.localeCompare(b));
  for (const [name, info] of entries) {
    const row = document.createElement("div");
    row.className = "sensor-row";

    const left = document.createElement("span");
    left.className = "sensor-name";
    left.textContent = name;

    const right = document.createElement("span");
    const status = (info?.status || "UNKNOWN").toUpperCase();
    if (status === "OK") right.className = "sensor-ok";
    else if (status === "DEGRADED") right.className = "sensor-degraded";
    else right.className = "sensor-unavailable";
    right.textContent = info?.reason ? `${status} (${info.reason})` : status;

    row.appendChild(left);
    row.appendChild(right);
    container.appendChild(row);
  }
}

function renderStatus(res) {
  const badge = document.getElementById("status-badge");
  const priv = document.getElementById("privilege-pill");
  const pending = document.getElementById("metric-pending");
  const oldest = document.getElementById("metric-oldest");
  const lastSync = document.getElementById("metric-last-sync");

  const btnSync = document.getElementById("btn-sync");
  const btnPause = document.getElementById("btn-pause");
  const btnStop = document.getElementById("btn-stop");
  const btnStart = document.getElementById("btn-start");

  if (!res.reachable || !res.status) {
    state.lastAgentState = "UNREACHABLE";
    badge.className = state.isFirstRun ? "badge setup" : "badge unreachable";
    badge.textContent = state.isFirstRun ? "Setup Required" : "Stopped / Unreachable";
    priv.textContent = state.privilegeMode;
    setBrandDot(state.isFirstRun ? "setup" : "");

    pending.textContent = "—";
    oldest.textContent = "—";
    lastSync.textContent = "—";

    btnSync.disabled = true;
    btnPause.disabled = true;
    btnStop.disabled = true;
    btnStart.classList.toggle("hidden", state.isFirstRun);
    renderSensorHealth({});
    return;
  }

  const st = res.status;
  state.lastAgentState = st.state;
  priv.textContent = st.privilegeMode || state.privilegeMode;

  const isPaused = st.state === "PAUSED";
  badge.className = isPaused ? "badge paused" : "badge running";
  badge.textContent = isPaused ? "Paused" : st.state === "RUNNING" ? "Running" : st.state;
  setBrandDot(isPaused ? "paused" : "running");

  pending.textContent = String(st.pendingCount ?? 0);
  oldest.textContent = st.oldestPendingAt ? formatTimestamp(st.oldestPendingAt) : "None";
  lastSync.textContent = formatTimestamp(st.lastSyncTime);

  btnSync.disabled = false;
  btnPause.disabled = false;
  btnPause.textContent = isPaused ? "Resume Sampling" : "Pause Sampling";
  btnStop.disabled = false;
  btnStart.classList.add("hidden");
  renderSensorHealth(st.sensorHealth);
}

async function refreshStatus() {
  const api = appApi();
  if (!api) return;
  try {
    const res = await api.GetStatus();
    renderStatus(res);
  } catch (err) {
    showBanner(`Status check failed: ${err}`, "error");
  }
}

function wireStatusControls() {
  document.getElementById("btn-refresh").addEventListener("click", refreshStatus);

  document.getElementById("btn-sync").addEventListener("click", async () => {
    const res = await appApi().TriggerSync();
    showBanner(res.ok ? "Manual sync triggered." : res.error || "Sync failed.", res.ok ? "success" : "error");
    await refreshStatus();
  });

  document.getElementById("btn-pause").addEventListener("click", async () => {
    const nextPaused = state.lastAgentState !== "PAUSED";
    const res = await appApi().SetPaused(nextPaused);
    if (res.ok) {
      showBanner(nextPaused ? "Sampling paused." : "Sampling resumed.", "success");
    } else {
      showBanner(res.error || "Failed to update pause state.", "error");
    }
    await refreshStatus();
  });

  document.getElementById("btn-start").addEventListener("click", async () => {
    const res = await appApi().StartAgent();
    if (res.ok) {
      showBanner("Starting ecometrics-agent...", "info");
      setTimeout(refreshStatus, 600);
    } else {
      showBanner(res.error || "Could not start ecometrics-agent.", "error");
    }
  });

  const modal = document.getElementById("confirm-modal");
  document.getElementById("btn-stop").addEventListener("click", () => {
    modal.classList.remove("hidden");
  });
  document.getElementById("btn-cancel-stop").addEventListener("click", () => {
    modal.classList.add("hidden");
  });
  document.getElementById("btn-confirm-stop").addEventListener("click", async () => {
    modal.classList.add("hidden");
    const res = await appApi().StopAgent();
    if (res.ok) {
      showBanner("Stop signal sent to ecometrics-agent.", "info");
      setTimeout(refreshStatus, 400);
    } else {
      showBanner(res.error || "Failed to stop agent.", "error");
    }
  });
}

function clearFieldErrors() {
  document.querySelectorAll(".field-error").forEach((el) => {
    el.textContent = "";
  });
  document.querySelectorAll("#config-form input, #config-form select").forEach((el) => {
    el.classList.remove("invalid");
  });
}

function showFieldErrors(errors) {
  clearFieldErrors();
  if (!errors) return;
  for (const [field, msg] of Object.entries(errors)) {
    const errEl = document.querySelector(`[data-error-for="${field}"]`);
    const inputEl = document.querySelector(`[name="${field}"]`);
    if (errEl) errEl.textContent = msg;
    if (inputEl) inputEl.classList.add("invalid");
  }
}

function populateConfigForm(cfg) {
  document.getElementById("cfg-gateway-url").value = cfg.gatewayUrl || "";
  document.getElementById("cfg-client-id").value = cfg.clientId || "";
  document.getElementById("cfg-afk").value = cfg.afkThresholdSec ?? 300;
  document.getElementById("cfg-log-level").value = cfg.logLevel || "info";
  document.getElementById("cfg-device-override").value = cfg.deviceIdOverride || "";
}

function updateFirstRunChrome() {
  const statusTab = document.querySelector('.tab[data-tab="status"]');
  statusTab.disabled = state.isFirstRun;
  document.getElementById("setup-callout").classList.toggle("hidden", !state.isFirstRun);
  document.getElementById("btn-save-config").textContent = state.isFirstRun
    ? "Save & Start Agent"
    : "Save Configuration";
}

async function loadConfig() {
  const api = appApi();
  if (!api) return;
  const res = await api.GetConfig();
  if (res.error) {
    showBanner(`Config warning: ${res.error}`, "error");
  }
  populateConfigForm(res.config);
}

function wireConfigForm() {
  document.getElementById("btn-reset-config").addEventListener("click", async () => {
    clearFieldErrors();
    await loadConfig();
    showBanner("Configuration reverted.", "info");
  });

  document.getElementById("config-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    clearFieldErrors();

    const rawAfk = document.getElementById("cfg-afk").value.trim();
    const afk = Number.parseInt(rawAfk, 10);
    const overrideRaw = document.getElementById("cfg-device-override").value.trim();

    const payload = {
      gatewayUrl: document.getElementById("cfg-gateway-url").value.trim(),
      clientId: document.getElementById("cfg-client-id").value.trim(),
      afkThresholdSec: Number.isNaN(afk) ? 0 : afk,
      deviceIdOverride: overrideRaw === "" ? null : overrideRaw,
      logLevel: document.getElementById("cfg-log-level").value,
    };

    const btn = document.getElementById("btn-save-config");
    btn.disabled = true;
    try {
      const res = await appApi().SaveConfig(payload);
      if (!res.saved) {
        if (res.errors) showFieldErrors(res.errors);
        showBanner(res.error || "Could not save configuration.", "error");
        return;
      }

      populateConfigForm(res.config);
      const wasFirstRun = state.isFirstRun;
      state.isFirstRun = false;
      updateFirstRunChrome();

      if (wasFirstRun) {
        if (res.agentStarted) {
          showBanner("Configuration saved and ecometrics-agent started.", "success");
        } else if (res.startError) {
          showBanner(`Configuration saved, but could not start agent: ${res.startError}`, "info");
        } else {
          showBanner("Configuration saved.", "success");
        }
        switchTab("status");
        setTimeout(refreshStatus, 600);
      } else if (res.appliedLive) {
        showBanner("Configuration saved and applied live to ecometrics-agent.", "success");
      } else {
        showBanner("Configuration saved to disk (daemon is currently stopped).", "info");
      }
    } catch (err) {
      showBanner(`Save failed: ${err}`, "error");
    } finally {
      btn.disabled = false;
    }
  });
}

async function init() {
  document.querySelectorAll(".tab").forEach((btn) => {
    btn.addEventListener("click", () => {
      if (state.isFirstRun && btn.dataset.tab === "status") return;
      switchTab(btn.dataset.tab);
    });
  });

  wireStatusControls();
  wireConfigForm();

  const api = appApi();
  if (!api) return;

  const info = await api.GetBootstrapInfo();
  state.mode = info.mode;
  state.isFirstRun = info.isFirstRun;
  state.privilegeMode = info.privilegeMode;
  document.getElementById("socket-hint").textContent = info.socketPath;
  document.getElementById("config-path-hint").textContent = info.configPath;
  updateFirstRunChrome();

  await loadConfig();

  if (info.mode === "setup" || info.mode === "settings") {
    switchTab("settings");
  } else {
    switchTab("status");
  }

  await refreshStatus();
  state.pollTimer = setInterval(refreshStatus, 2500);
}

init();
