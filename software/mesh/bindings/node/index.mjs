import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const pkg = require('./index.cjs');

export const {
  MeshClient,
  parseAddress,
  deriveAddressFromSeedDir,
  deriveAddressFromPublicKey,
  startLocalRelay,
  resolveNativeAddonPath,
  loadNativeAddon,
} = pkg;

export default pkg;
