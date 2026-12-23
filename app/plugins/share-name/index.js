// The share extension's folder can't be called "nBOT" (that's the app's own folder), so
// expo-share-intent names it "nBOT Share"; this sets the label in the share menu back to "nBOT".
// expo-share-intent writes the extension's files in its Xcode-project step, and those steps run
// in reverse order of app.json, so this is listed before expo-share-intent there.
const fs = require('fs');
const path = require('path');
const { withXcodeProject } = require('expo/config-plugins');

module.exports = function withShareName(config, { folder = 'nBOTShare', label = 'nBOT' } = {}) {
  return withXcodeProject(config, (cfg) => {
    const plist = path.join(cfg.modRequest.platformProjectRoot, folder, 'ShareExtension-Info.plist');
    if (fs.existsSync(plist)) {
      const xml = fs.readFileSync(plist, 'utf8');
      fs.writeFileSync(plist, xml.replace(/(<key>CFBundleDisplayName<\/key>\s*<string>)[^<]*(<\/string>)/, `$1${label}$2`));
    } else {
      console.warn(`[share-name] ${plist} not found; share menu label unchanged`);
    }
    return cfg;
  });
};
