const { app, BrowserWindow, dialog, ipcMain } = require("electron");
const fs = require("node:fs");
const path = require("node:path");

const devServerUrl = process.env.MATTERPAINTER_DEV_SERVER_URL;

function getMarketplaceStatePath() {
  return path.join(app.getPath("userData"), "marketplace-state.json");
}

function createWindow() {
  const window = new BrowserWindow({
    width: 1560,
    height: 960,
    minWidth: 1200,
    minHeight: 760,
    backgroundColor: "#0f1115",
    titleBarStyle: "hiddenInset",
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false
    }
  });

  if (devServerUrl) {
    window.loadURL(devServerUrl);
  } else {
    window.loadFile(path.join(__dirname, "../dist/index.html"));
  }
}

app.whenReady().then(() => {
  ipcMain.handle("matterpainter:load-marketplace-state", async () => {
    const statePath = getMarketplaceStatePath();
    if (!fs.existsSync(statePath)) {
      return null;
    }

    return fs.readFileSync(statePath, "utf8");
  });

  ipcMain.handle("matterpainter:save-marketplace-state", async (_event, payload) => {
    const statePath = getMarketplaceStatePath();
    fs.mkdirSync(path.dirname(statePath), { recursive: true });
    fs.writeFileSync(statePath, payload.data, "utf8");
    return { ok: true, filePath: statePath };
  });

  ipcMain.handle("matterpainter:save-file", async (_event, payload) => {
    const result = await dialog.showSaveDialog({
      defaultPath: payload.defaultPath,
      filters: payload.filters ?? [{ name: "3MF", extensions: ["3mf"] }]
    });

    if (result.canceled || !result.filePath) {
      return { canceled: true };
    }

    if (payload.encoding === "utf8") {
      fs.writeFileSync(result.filePath, payload.data, "utf8");
    } else {
      fs.writeFileSync(result.filePath, Buffer.from(payload.data));
    }

    return { canceled: false, filePath: result.filePath };
  });

  ipcMain.handle("matterpainter:open-file", async (_event, payload) => {
    const result = await dialog.showOpenDialog({
      properties: ["openFile"],
      filters: payload.filters ?? [{ name: "All Files", extensions: ["*"] }]
    });

    if (result.canceled || result.filePaths.length === 0) {
      return { canceled: true };
    }

    const filePath = result.filePaths[0];
    const data = fs.readFileSync(filePath, "utf8");

    return {
      canceled: false,
      filePath,
      data
    };
  });

  createWindow();

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") {
    app.quit();
  }
});
