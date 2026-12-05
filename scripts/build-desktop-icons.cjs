const fs = require("node:fs");
const path = require("node:path");
const { app, BrowserWindow } = require("electron");
const pngToIcoModule = require("png-to-ico");
const pngToIco = pngToIcoModule.default || pngToIcoModule;

const ROOT = path.resolve(__dirname, "..");
const SOURCE_SVG = path.join(ROOT, "assets", "brand", "v1.0", "navopath-icon-transparent.svg");
const PUBLIC_PNG = path.join(ROOT, "public", "navopath-icon.png");
const BUILD_ICO = path.join(ROOT, "build", "icon.ico");
const ICO_SIZES = [16, 20, 24, 32, 40, 48, 64, 128, 256];
const PNG_SIZE = 1024;
const PUBLIC_VARIANTS = [[180, "icon.png"], [192, "icon-192.png"]];

function extractPaths(svgText) {
  const paths = [...svgText.matchAll(/<path\b[^>]*>/g)].map((match) => match[0]);
  if (paths.length < 2) {
    throw new Error(`Expected white and extrusion paths in ${SOURCE_SVG}`);
  }
  const whitePath = paths[0];
  const dMatch = whitePath.match(/\bd="([^"]+)"/);
  if (!dMatch) {
    throw new Error(`Missing path data in ${SOURCE_SVG}`);
  }
  return {
    whitePath,
    extrusionPath: paths[1],
    outerPathData: dMatch[1],
  };
}

function buildTightSvg({ whitePath, extrusionPath, outerPathData }, size, { paddingRatio = 0.045, outlineUnits = 0 } = {}) {
  // Raw bounds of navopath-icon-transparent.svg geometry before viewBox transform:
  // x: [-0.58, 640.44] (w = 641.02), y: [-0.60, 599.04] (h = 599.64)
  const rawMinX = -0.58;
  const rawMinY = -0.60;
  const rawWidth = 641.02;
  const rawHeight = 599.64;
  const box = 1024;
  const targetSpan = box * (1 - paddingRatio * 2);
  const scale = targetSpan / rawWidth;
  const tx = (box - rawWidth * scale) / 2 - rawMinX * scale;
  const ty = (box - rawHeight * scale) / 2 - rawMinY * scale;
  const contourStroke = outlineUnits > 0
    ? `<path fill="#242321" stroke="#242321" stroke-width="${outlineUnits}" stroke-linejoin="round" stroke-linecap="round" d="${outerPathData}"/>`
    : "";
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${box} ${box}">
<g transform="translate(${tx.toFixed(3)} ${ty.toFixed(3)}) scale(${scale.toFixed(6)})">
${contourStroke}
${whitePath}
${extrusionPath}
</g>
</svg>`;
}

function outlineUnitsForSize(size) {
  if (size <= 16) return 38;
  if (size <= 20) return 30;
  if (size <= 24) return 24;
  if (size <= 32) return 18;
  if (size <= 40) return 10;
  return 0;
}

async function renderSvgToPng(win, svgMarkup, size) {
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
    img.onerror = () => reject(new Error("Failed to load SVG at size ${size}"));
    img.src = ${JSON.stringify(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(svgMarkup)}`)};
  })`);
  const base64 = dataUrl.replace(/^data:image\/png;base64,/, "");
  return Buffer.from(base64, "base64");
}

app.disableHardwareAcceleration();

app.whenReady().then(async () => {
  const win = new BrowserWindow({
    width: PNG_SIZE,
    height: PNG_SIZE,
    show: false,
    webPreferences: {
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
    },
  });
  await win.loadURL("about:blank");

  try {
    const svgText = fs.readFileSync(SOURCE_SVG, "utf8");
    const paths = extractPaths(svgText);

    // Keep touch, PWA, and the core icon aligned to the same approved geometry.
    const masterPng = await renderSvgToPng(
      win,
      buildTightSvg(paths, PNG_SIZE, { paddingRatio: 0.045, outlineUnits: 0 }),
      PNG_SIZE,
    );
    fs.writeFileSync(PUBLIC_PNG, masterPng);
    fs.copyFileSync(SOURCE_SVG, path.join(ROOT, "public", "favicon.svg"));
    for (const [size, file] of PUBLIC_VARIANTS) {
      const png = await renderSvgToPng(win, buildTightSvg(paths, size), size);
      fs.writeFileSync(path.join(ROOT, "public", file), png);
    }

    // Multi-size Windows ICO frames with crisp #242321 contour on small frames (16..40px)
    const icoBuffers = [];
    for (const size of ICO_SIZES) {
      const paddingRatio = size <= 32 ? 0.075 : 0.055;
      const buf = await renderSvgToPng(
        win,
        buildTightSvg(paths, size, {
          paddingRatio,
          outlineUnits: outlineUnitsForSize(size),
        }),
        size,
      );
      icoBuffers.push(buf);
    }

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
