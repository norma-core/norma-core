import { cloudViewerBase } from "@/utils/platform";
import manifest from '../assets-manifest.json?raw';
const hashes = JSON.parse(manifest);

export function appendHash(url: string): string {
  const urlPath = url.startsWith('/') ? url.substring(1) : url;
  const hash = hashes[urlPath];
  const base = cloudViewerBase();
  const resource = base ? base + urlPath : url;
  
  if (!hash) {
    console.warn(`No hash found for asset: ${url}`);
    return resource;
  }
  
  const separator = url.includes('?') ? '&' : '?';
  return `${resource}${separator}hash=${hash}`;
}
