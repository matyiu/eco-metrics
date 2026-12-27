const appApi = () => window.go?.main?.App;

const state = {
  mode: "status",
  activeTab: "status",
  isFirstRun: false,
  hasPkexec: true,
  serviceInstalled: false,
  installMode: "root",
  rootlessAck: false,
  privilegeMode: "—",
  lastAgentState: "UNREACHABLE",
  pollTimer: null,
};

const ICONS = {
  check: `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6 9 17l-5-5"/></svg>`,
  pause: `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><rect x="6" y="4" width="4" height="16" rx="1"/><rect x="14" y="4" width="4" height="16" rx="1"/></svg>`,
  play: `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polygon points="6 4 20 12 6 20 6 4"/></svg>`,
  info: `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><path d="M12 16v-4"/><path d="M12 8h.01"/></svg>`,
  alert: `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z"/><path d="M12 9v4"/><path d="M12 17h.01"/></svg>`,
  off: `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="m15 9-6 6"/><path d="m9 9 6 6"/></svg>`,
};

function showBanner(text, kind = "info") {
  const el = document.getElementById("banner");
  const icon = document.getElementById("banner-icon");
  const msg = document.getElementById("banner-text");
  if (!text) {
    el.classList.add("hidden");
    msg.textContent = "";
    return;
  }
  icon.innerHTML = kind === "success" ? ICONS.check : kind === "error" ? ICONS.alert : ICONS.info;
  msg.textContent = text;
  el.className = `banner ${kind}`;
}

function formatTimestamp(ts) {
  if (!ts) return "Never";
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return ts;
  return d.toLocaleString();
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
    const empty = document.createElement("div");
    empty.className = "empty-state";
    empty.innerHTML = `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M22 12h-4l-3 9L9 3l-3 9H2"/></svg><p>No sensor probes reported yet.</p>`;
    container.appendChild(empty);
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
    let cls = "sensor-unavailable";
    let icon = ICONS.off;
    if (status === "OK") {
      cls = "sensor-ok";
      icon = ICONS.check;
    } else if (status === "DEGRADED") {
      cls = "sensor-degraded";
      icon = ICONS.alert;
    }
    right.className = `sensor-state ${cls}`;
    const label = info?.reason ? `${status} (${info.reason})` : status;
    right.innerHTML = `${icon}<span></span>`;
    right.lastElementChild.textContent = label;

    row.appendChild(left);
    row.appendChild(right);
    container.appendChild(row);
  }
}

function setBadge(kind, label, iconHtml) {
  const badge = document.getElementById("status-badge");
  const icon = badge.querySelector(".status-icon");
  const text = document.getElementById("status-label");
  badge.className = `badge ${kind}`;
  icon.innerHTML = iconHtml;
  text.textContent = label;
}

function renderStatus(res) {
  const priv = document.getElementById("privilege-pill");
  const pending = document.getElementById("metric-pending");
  const oldest = document.getElementById("metric-oldest");
  const lastSync = document.getElementById("metric-last-sync");

  const btnSync = document.getElementById("btn-sync");
  const btnPause = document.getElementById("btn-pause");
  const pauseLabel = document.getElementById("pause-label");
  const pauseIcon = document.getElementById("pause-icon");
  const btnStop = document.getElementById("btn-stop");
  const btnStart = document.getElementById("btn-start");

  if (!res.reachable || !res.status) {
    state.lastAgentState = "UNREACHABLE";
    if (state.isFirstRun) {
      setBadge("setup", "Setup Required", ICONS.info);
    } else {
      setBadge("unreachable", "Stopped / Unreachable", ICONS.off);
    }
    priv.textContent = state.privilegeMode;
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
  const isSuspended = st.state === "SUSPENDED";
  const isStopping = st.state === "STOPPING" || st.state === "STOPPED";
  if (isPaused) {
    setBadge("paused", "Paused", ICONS.pause);
  } else if (isSuspended) {
    setBadge("paused", "Suspended", ICONS.pause);
  } else if (isStopping) {
    setBadge("unreachable", "Stopping", ICONS.off);
  } else {
    setBadge("running", st.state === "RUNNING" ? "Running" : st.state, ICONS.check);
  }

  pending.textContent = String(st.pendingCount ?? 0);
  oldest.textContent = st.oldestPendingAt ? formatTimestamp(st.oldestPendingAt) : "None";
  lastSync.textContent = formatTimestamp(st.lastSyncTime);

  btnSync.disabled = isStopping;
  btnPause.disabled = isSuspended || isStopping;
  pauseLabel.textContent = isPaused ? "Resume" : "Pause";
  pauseIcon.innerHTML = isPaused
    ? `<polygon points="6 4 20 12 6 20 6 4"/>`
    : `<rect x="6" y="4" width="4" height="16" rx="1"/><rect x="14" y="4" width="4" height="16" rx="1"/>`;
  btnStop.disabled = isStopping;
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
    if (res.ok) {
      setTimeout(refreshStatus, 600);
    }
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
      showBanner("Starting ecometrics agent...", "info");
      setTimeout(refreshStatus, 600);
    } else {
      showBanner(res.error || "Could not start ecometrics agent.", "error");
    }
  });

  const dialog = document.getElementById("confirm-modal");
  document.getElementById("btn-stop").addEventListener("click", () => {
    dialog.showModal();
  });

  dialog.addEventListener("close", async () => {
    const choice = dialog.returnValue;
    dialog.returnValue = "";
    if (choice !== "stop") return;

    const res = await appApi().StopAgent();
    if (res.ok) {
      showBanner("Stop signal sent to ecometrics agent.", "info");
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
    el.removeAttribute("aria-invalid");
  });
}

function showFieldErrors(errors) {
  clearFieldErrors();
  if (!errors) return;
  for (const [field, msg] of Object.entries(errors)) {
    const errEl = document.querySelector(`[data-error-for="${field}"]`);
    const inputEl = document.querySelector(`[name="${field}"]`);
    if (errEl) errEl.textContent = msg;
    if (inputEl) inputEl.setAttribute("aria-invalid", "true");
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

  const showModePicker = state.isFirstRun && !state.serviceInstalled;
  document.getElementById("setup-mode-card").classList.toggle("hidden", !showModePicker);

  const radioRoot = document.getElementById("mode-root");
  const radioRootless = document.getElementById("mode-rootless");
  const pkexecHint = document.getElementById("pkexec-hint");
  const rootActions = document.getElementById("root-install-actions");
  const btnInstallRoot = document.getElementById("btn-install-root");
  const ackRow = document.getElementById("rootless-ack-row");
  const btnSave = document.getElementById("btn-save-config");

  if (!showModePicker) {
    btnSave.disabled = false;
    btnSave.textContent = state.isFirstRun ? "Save & Start Agent" : "Save Configuration";
    return;
  }

  radioRoot.disabled = false;
  pkexecHint.classList.toggle("hidden", state.hasPkexec);

  radioRoot.checked = state.installMode === "root";
  radioRootless.checked = state.installMode === "rootless";

  const isRoot = state.installMode === "root";
  rootActions.classList.toggle("hidden", !isRoot);
  btnInstallRoot.disabled = false;
  ackRow.classList.toggle("hidden", isRoot);

  if (isRoot) {
    btnSave.textContent = "Save Configuration";
    btnSave.disabled = true;
  } else {
    btnSave.textContent = "Save & Start Rootless";
    btnSave.disabled = !state.rootlessAck;
  }
}

function wireSetupModeControls() {
  const radioRoot = document.getElementById("mode-root");
  const radioRootless = document.getElementById("mode-rootless");
  const chkAck = document.getElementById("chk-rootless-ack");
  const btnInstallRoot = document.getElementById("btn-install-root");

  radioRoot.addEventListener("change", () => {
    if (radioRoot.checked) {
      state.installMode = "root";
      updateFirstRunChrome();
    }
  });
  radioRootless.addEventListener("change", () => {
    if (radioRootless.checked) {
      state.installMode = "rootless";
      updateFirstRunChrome();
    }
  });
  chkAck.addEventListener("change", () => {
    state.rootlessAck = chkAck.checked;
    updateFirstRunChrome();
  });

  const sudoModal = document.getElementById("sudo-modal");
  const sudoForm = document.getElementById("sudo-form");
  const sudoPassword = document.getElementById("sudo-password");
  const sudoError = document.getElementById("sudo-error");
  const sudoCancel = document.getElementById("sudo-cancel");
  const sudoSubmit = document.getElementById("sudo-submit");

  async function finalizeRootInstall(res) {
    const info = await appApi().GetBootstrapInfo();
    state.serviceInstalled = info.serviceInstalled;
    state.privilegeMode = info.privilegeMode;
    state.isFirstRun = info.isFirstRun;
    document.getElementById("socket-hint").textContent = info.socketPath;
    document.getElementById("config-path-hint").textContent = info.configPath;
    updateFirstRunChrome();
    await loadConfig();

    if (res.needsRelogin) {
      showBanner("System service installed. Log out and back in (or run `newgrp ecometrics`) for socket access.", "success");
    } else {
      showBanner("System service installed and started.", "success");
    }
    await refreshStatus();
  }

  function openSudoDialog(initialError = "") {
    sudoPassword.value = "";
    sudoError.textContent = initialError;
    if (!sudoModal.open) {
      sudoModal.showModal();
    }
    sudoPassword.focus();
  }

  sudoCancel.addEventListener("click", () => {
    sudoPassword.value = "";
    sudoError.textContent = "";
    sudoModal.close();
    showBanner("Administrator authentication was cancelled.", "info");
  });

  sudoForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    const pw = sudoPassword.value;
    if (!pw) {
      sudoError.textContent = "Password cannot be empty.";
      sudoPassword.focus();
      return;
    }

    sudoSubmit.disabled = true;
    sudoError.textContent = "";
    try {
      const res = await appApi().InstallRootServiceWithPassword(pw);
      sudoPassword.value = "";
      if (res.ok) {
        sudoModal.close();
        await finalizeRootInstall(res);
        return;
      }
      if (res.needsPassword) {
        sudoError.textContent = res.error || "Incorrect password. Please try again.";
        sudoPassword.focus();
        return;
      }
      sudoModal.close();
      showBanner(res.error || "Root installation failed.", "error");
    } catch (err) {
      sudoPassword.value = "";
      sudoModal.close();
      showBanner(`Root installation failed: ${err}`, "error");
    } finally {
      sudoSubmit.disabled = false;
    }
  });

  btnInstallRoot.addEventListener("click", async () => {
    btnInstallRoot.disabled = true;
    showBanner("Requesting administrator authentication...", "info");
    try {
      const res = await appApi().InstallRootService();
      if (res.ok) {
        await finalizeRootInstall(res);
        return;
      }
      if (res.needsPassword) {
        showBanner("", "info");
        openSudoDialog(res.error || "");
        return;
      }
      showBanner(res.error || "Root installation failed.", res.cancelled ? "info" : "error");
    } catch (err) {
      showBanner(`Root installation failed: ${err}`, "error");
    } finally {
      updateFirstRunChrome();
    }
  });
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
          showBanner("Configuration saved and ecometrics agent started.", "success");
        } else if (res.startError) {
          showBanner(`Configuration saved, but could not start agent: ${res.startError}`, "info");
        } else {
          showBanner("Configuration saved.", "success");
        }
        switchTab("status");
        setTimeout(refreshStatus, 600);
      } else if (res.appliedLive) {
        showBanner("Configuration saved and applied live.", "success");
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
  wireSetupModeControls();
  wireConfigForm();

  const api = appApi();
  if (!api) return;

  const info = await api.GetBootstrapInfo();
  state.mode = info.mode;
  state.isFirstRun = info.isFirstRun;
  state.hasPkexec = info.hasPkexec;
  state.serviceInstalled = info.serviceInstalled;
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
