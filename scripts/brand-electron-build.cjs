const path = require("node:path");
const { readFile } = require("node:fs/promises");
const { execFileSync } = require("node:child_process");
const { DESKTOP_PRODUCT_NAME, WINDOWS_BRAND_ICON_NAME } = require("../electron/desktop-brand.cjs");

module.exports = async function brandElectronBuild(context) {
  if (context.electronPlatformName !== "win32") return;

  const { rcedit } = await import("rcedit");
  const productName = DESKTOP_PRODUCT_NAME;
  const executablePath = path.join(context.appOutDir, `${productName}.exe`);
  const iconPath = path.join(context.packager.projectDir, "build", "icon.ico");
  const version = context.packager.appInfo.version;
  // An installed shortcut references this stable path, not the asar or an
  // extraction directory. Reject a package missing the approved ICO bytes.
  const [sourceIcon, packagedIcon] = await Promise.all([
    readFile(iconPath),
    readFile(path.join(context.appOutDir, "resources", WINDOWS_BRAND_ICON_NAME)),
  ]);
  if (!sourceIcon.equals(packagedIcon)) throw new Error("Packaged Windows shortcut icon differs from the approved NavoPath icon.");

  await rcedit(executablePath, {
    icon: iconPath,
    "file-version": version,
    "product-version": version,
    "version-string": {
      CompanyName: productName,
      FileDescription: `${productName} — Navigate your next step.`,
      InternalName: productName,
      LegalCopyright: `Copyright © ${new Date().getFullYear()} ${productName}`,
      OriginalFilename: `${productName}.exe`,
      ProductName: productName
    }
  });

  if (process.platform === "win32") {
    // Windows notification registration derives its name from this resource,
    // not the JavaScript name. Fail the package if Explorer still reads Electron.
    execFileSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", [
      "$info = [System.Diagnostics.FileVersionInfo]::GetVersionInfo($env:NAVOPATH_PACKAGED_EXE)",
      "if ($info.ProductName -cne $env:NAVOPATH_EXPECTED_PRODUCT -or $info.OriginalFilename -cne ($env:NAVOPATH_EXPECTED_PRODUCT + '.exe')) { throw ('Incorrect Windows product identity: ' + $info.ProductName + ' / ' + $info.OriginalFilename) }",
    ].join("; ")], {
      env: { ...process.env, NAVOPATH_PACKAGED_EXE: executablePath, NAVOPATH_EXPECTED_PRODUCT: productName },
      timeout: 15_000,
      windowsHide: true,
    });
  }
};
