const appApi = () => window.go?.main?.App;

const state = {
  mode: "status",
  activeTab: "status",
  isFirstRun: false,
};

function switchTab(tab) {
  state.activeTab = tab;
  document.querySelectorAll(".tab").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.tab === tab);
  });
  document.getElementById("view-status").classList.toggle("hidden", tab !== "status");
  document.getElementById("view-settings").classList.toggle("hidden", tab !== "settings");
}

async function init() {
  document.querySelectorAll(".tab").forEach((btn) => {
    btn.addEventListener("click", () => {
      if (state.isFirstRun && btn.dataset.tab === "status") return;
      switchTab(btn.dataset.tab);
    });
  });

  const api = appApi();
  if (!api) return;

  const info = await api.GetBootstrapInfo();
  state.mode = info.mode;
  state.isFirstRun = info.isFirstRun;

  if (info.mode === "setup" || info.mode === "settings") {
    switchTab("settings");
  } else {
    switchTab("status");
  }
}

init();
