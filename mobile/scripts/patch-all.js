const { execSync } = require('node:child_process');
console.log('Running patches...');
execSync('node ./scripts/patch-audio-api-cmake.js', { stdio: 'inherit' });
execSync('node ./scripts/patch-safe-area-context-include.js', { stdio: 'inherit' });
console.log('All patches applied successfully.');
