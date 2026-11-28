// Fails if the generated iOS project is missing a permission text the app needs.
// iOS crashes an app that asks for a permission without its usage text.
// Run after `npx expo prebuild --platform ios --clean`.
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';

// The iOS target folder is named after the app (e.g. ios/nBOT), so find it.
const target = readdirSync('ios').find((d) => existsSync(`ios/${d}/Info.plist`));
if (!target) throw new Error('No ios/<App>/Info.plist found: run `npx expo prebuild --platform ios --clean` first.');
const PLIST = `ios/${target}/Info.plist`;
const REQUIRED = {
  NSCalendarsFullAccessUsageDescription: 'calendar sync',
  NSMicrophoneUsageDescription: 'mic button',
  NSSpeechRecognitionUsageDescription: 'mic button',
  NSCameraUsageDescription: 'photo capture',
  NSPhotoLibraryUsageDescription: 'photo capture',
};
let missing = 0;
for (const [key, feature] of Object.entries(REQUIRED)) {
  let value = '';
  try {
    value = execFileSync('plutil', ['-extract', key, 'raw', PLIST], { encoding: 'utf8' }).trim();
  } catch {}
  console.log(`${value ? '✓' : '✗'} ${key} (${feature})`);
  if (!value) missing++;
}
if (missing) {
  console.error(`\n${missing} permission text(s) missing: check the plugin options in app.json, then prebuild again.`);
  process.exit(1);
}
