/** LIITPOS_TRIAL=1 packs the demo register as a separate app with its own data. */
const trial = process.env.LIITPOS_TRIAL === "1";

module.exports = {
  appId: trial ? "com.liitpos.windows.trial" : "com.liitpos.windows",
  productName: trial ? "Liitpos Trial" : "Liitpos",
  extraMetadata: trial ? { name: "liitpos-windows-trial", productName: "Liitpos Trial", liitposTrial: true } : {},
  directories: { output: "../dist/windows", buildResources: "build" },
  files: ["*.cjs", "!builder.cjs", "www/**/*", "package.json"],
  asarUnpack: ["**/*.node"],
  electronLanguages: ["he", "en-US"],
  win: { icon: "build/icon.png" },
  nsis: {
    artifactName: trial ? "Liitpos-Trial-Setup-${version}.exe" : "Liitpos-Setup-${version}.exe",
    oneClick: false,
    perMachine: false,
    allowToChangeInstallationDirectory: true,
    createDesktopShortcut: "always",
    createStartMenuShortcut: true,
    shortcutName: trial ? "Liitpos ניסיון" : "Liitpos",
    runAfterFinish: true,
    deleteAppDataOnUninstall: false,
    installerLanguages: ["he_IL"],
    language: "1037",
  },
};
