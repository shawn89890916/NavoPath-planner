const GITHUB_RELEASES_BASE = "https://github.com/shawn89890916/NavoPath-planner/releases";
const SEMVER_TAG = /^(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)(?:-beta\.[1-9]\d*)?$/;

function buildMacManualDownloadUrl(version, arch = process.arch) {
  const normalizedVersion = typeof version === "string" ? version.trim().replace(/^v/, "") : "";
  if (!SEMVER_TAG.test(normalizedVersion)) return GITHUB_RELEASES_BASE;
  const macArch = arch === "arm64" ? "arm64" : "x64";
  return `${GITHUB_RELEASES_BASE}/download/v${normalizedVersion}/NavoPath-macOS-${macArch}.dmg`;
}

function buildMacApplicationMenu({ zh = false, productName = "NavoPath", onShowMainWindow } = {}) {
  return [
    {
      label: productName,
      submenu: [
        { role: "about", label: zh ? `关于 ${productName}` : `About ${productName}` },
        { type: "separator" },
        { role: "services", label: zh ? "服务" : "Services" },
        { type: "separator" },
        { role: "hide", label: zh ? `隐藏 ${productName}` : `Hide ${productName}` },
        { role: "hideOthers", label: zh ? "隐藏其他" : "Hide Others" },
        { role: "unhide", label: zh ? "全部显示" : "Show All" },
        { type: "separator" },
        { role: "quit", label: zh ? `退出 ${productName}` : `Quit ${productName}` },
      ],
    },
    {
      label: zh ? "编辑" : "Edit",
      submenu: [
        { role: "undo", label: zh ? "撤销" : "Undo" },
        { role: "redo", label: zh ? "重做" : "Redo" },
        { type: "separator" },
        { role: "cut", label: zh ? "剪切" : "Cut" },
        { role: "copy", label: zh ? "拷贝" : "Copy" },
        { role: "paste", label: zh ? "粘贴" : "Paste" },
        { role: "pasteAndMatchStyle", label: zh ? "粘贴并匹配样式" : "Paste and Match Style" },
        { role: "delete", label: zh ? "删除" : "Delete" },
        { role: "selectAll", label: zh ? "全选" : "Select All" },
      ],
    },
    {
      label: zh ? "视图" : "View",
      submenu: [
        { role: "reload", label: zh ? "重新加载" : "Reload" },
        { role: "togglefullscreen", label: zh ? "进入全屏幕" : "Toggle Full Screen" },
      ],
    },
    {
      label: zh ? "窗口" : "Window",
      submenu: [
        ...(typeof onShowMainWindow === "function"
          ? [{ label: zh ? `显示 ${productName}` : `Show ${productName}`, click: () => onShowMainWindow() }, { type: "separator" }]
          : []),
        { role: "minimize", label: zh ? "最小化" : "Minimize" },
        { role: "zoom", label: zh ? "缩放" : "Zoom" },
        { role: "close", label: zh ? "关闭窗口" : "Close" },
        { type: "separator" },
        { role: "front", label: zh ? "前置全部窗口" : "Bring All to Front" },
      ],
    },
  ];
}

function createMacTrayImage(nativeImage, sourceImage) {
  if (!sourceImage || sourceImage.isEmpty?.()) return nativeImage.createEmpty();
  if (typeof sourceImage.resize !== "function") return sourceImage;
  const oneX = sourceImage.resize({ width: 18, height: 18, quality: "best" });
  const twoX = sourceImage.resize({ width: 36, height: 36, quality: "best" });
  if (typeof nativeImage.createEmpty === "function" && typeof oneX.toPNG === "function" && typeof twoX.toPNG === "function") {
    const composed = nativeImage.createEmpty();
    if (typeof composed.addRepresentation === "function") {
      composed.addRepresentation({ scaleFactor: 1.0, width: 18, height: 18, buffer: oneX.toPNG() });
      composed.addRepresentation({ scaleFactor: 2.0, width: 36, height: 36, buffer: twoX.toPNG() });
      if (!composed.isEmpty?.()) return composed;
    }
  }
  return oneX;
}

module.exports = {
  buildMacApplicationMenu,
  buildMacManualDownloadUrl,
  createMacTrayImage,
};
