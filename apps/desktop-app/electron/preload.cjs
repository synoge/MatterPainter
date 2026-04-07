const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("matterPainter", {
  loadMarketplaceState() {
    return ipcRenderer.invoke("matterpainter:load-marketplace-state");
  },
  saveMarketplaceState(data) {
    return ipcRenderer.invoke("matterpainter:save-marketplace-state", { data });
  },
  saveFile(defaultPath, data, options) {
    return ipcRenderer.invoke("matterpainter:save-file", {
      defaultPath,
      data,
      ...options
    });
  },
  openFile(filters) {
    return ipcRenderer.invoke("matterpainter:open-file", { filters });
  }
});
