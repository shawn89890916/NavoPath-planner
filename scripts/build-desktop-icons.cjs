const fs = require("node:fs");
const path = require("node:path");
const { app, BrowserWindow } = require("electron");
const pngToIcoModule = require("png-to-ico");
const pngToIco = pngToIcoModule.default || pngToIcoModule;

const ROOT = path.resolve(__dirname, "..");
const PUBLIC_PNG = path.join(ROOT, "public", "navopath-icon.png");
const BUILD_ICO = path.join(ROOT, "build", "icon.ico");
const ICO_SIZES = [16, 20, 24, 32, 40, 48, 64, 128, 256];

async function resizeBrandPng(win, source, size) {
  const dataUrl = await win.webContents.executeJavaScript(`new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement("canvas");
      canvas.width = ${size};
      canvas.height = ${size};
      const ctx = canvas.getContext("2d");
      ctx.clearRect(0, 0, ${size}, ${size});
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(img, 0, 0, ${size}, ${size});
      const data = ctx.getImageData(0, 0, ${size}, ${size}).data;
      const corners = [
        data[3],
        data[(${size} - 1) * 4 + 3],
        data[(${size} - 1) * ${size} * 4 + 3],
        data[((${size} - 1) * ${size} + (${size} - 1)) * 4 + 3],
      ];
      const maxCornerAlpha = Math.max(...corners);
      if (maxCornerAlpha !== 0) {
        reject(new Error("Expected transparent corners at ${size}x${size}, got alpha " + maxCornerAlpha));
        return;
      }
      resolve(canvas.toDataURL("image/png"));
    };
    img.onerror = () => reject(new Error("Failed to load NavoPath PNG at size ${size}"));
    img.src = ${JSON.stringify(source)};
  })`);
  const base64 = dataUrl.replace(/^data:image\/png;base64,/, "");
  return Buffer.from(base64, "base64");
}

app.disableHardwareAcceleration();

app.whenReady().then(async () => {
  const win = new BrowserWindow({
    width: 320,
    height: 320,
    show: false,
    webPreferences: {
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
    },
  });
  await win.loadURL("about:blank");

  try {
    // The approved production PNG is immutable input; platform sizes are
    // exports of those exact pixels, never sourced from archived artwork.
    const masterPng = fs.readFileSync(PUBLIC_PNG);
    const source = `data:image/png;base64,${masterPng.toString("base64")}`;
    const pwaIcon = await resizeBrandPng(win, source, 192);
    fs.writeFileSync(path.join(ROOT, "public", "icon-192.png"), pwaIcon);
    const icoBuffers = [];
    for (const size of ICO_SIZES) icoBuffers.push(await resizeBrandPng(win, source, size));

    const previewArgIndex = process.argv.indexOf("--preview");
    if (previewArgIndex >= 0 && process.argv[previewArgIndex + 1]) {
      const previewPath = process.argv[previewArgIndex + 1];
      const previewSizes = [16, 20, 24, 32, 48];
      const frames = previewSizes.map((size) => ({
        size,
        dataUrl: `data:image/png;base64,${icoBuffers[ICO_SIZES.indexOf(size)].toString("base64")}`,
      }));
      const sheetUrl = await win.webContents.executeJavaScript(`new Promise((resolve) => {
        const canvas = document.createElement("canvas");
        canvas.width = 560;
        canvas.height = 240;
        const ctx = canvas.getContext("2d");
        const bands = ["#FFFFFF", "#F7F5F0", "#1C1B18"];
        bands.forEach((bg, idx) => {
          ctx.fillStyle = bg;
          ctx.fillRect(0, idx * 80, 560, 80);
        });
        Promise.all(${JSON.stringify(frames)}.map((f) => new Promise((res) => {
          const img = new Image();
          img.onload = () => res({ ...f, img });
          img.src = f.dataUrl;
        }))).then((loaded) => {
          let x = 24;
          for (const item of loaded) {
            bands.forEach((_, idx) => {
              const y = idx * 80 + Math.round((80 - item.size) / 2);
              ctx.imageSmoothingEnabled = false;
              ctx.drawImage(item.img, x, y, item.size, item.size);
              ctx.drawImage(item.img, x + item.size + 8, idx * 80 + 16, 48, 48);
            });
            x += item.size + 68;
          }
          resolve(canvas.toDataURL("image/png"));
        });
      })`);
      fs.mkdirSync(path.dirname(previewPath), { recursive: true });
      fs.writeFileSync(previewPath, Buffer.from(sheetUrl.replace(/^data:image\/png;base64,/, ""), "base64"));
    }

    const ico = await pngToIco(icoBuffers);
    fs.writeFileSync(BUILD_ICO, ico);
    console.log(
      JSON.stringify({
        ok: true,
        pngBytes: masterPng.length,
        icoBytes: ico.length,
        icoSizes: ICO_SIZES,
      }),
    );
  } finally {
    if (!win.isDestroyed()) win.destroy();
    app.quit();
  }
}).catch((err) => {
  console.error(err);
  process.exit(1);
});
