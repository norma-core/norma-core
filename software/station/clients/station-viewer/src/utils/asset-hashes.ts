import { cloudViewerBase } from "@/utils/platform";
import manifest from '../assets-manifest.json?raw';
const hashes = JSON.parse(manifest);

export function appendHash(url: string): string {
  const base = cloudViewerBase();
  if (base) {
    const resource = new URL(url, document.baseURI);
    if (resource.origin !== window.location.origin) return url;
    if (!resource.pathname.startsWith(base)) resource.pathname = base + resource.pathname.slice(1);
    const hash = hashes[resource.pathname.slice(base.length)];
    if (hash) resource.searchParams.set('hash', hash);
    return resource.href;
  }

  const urlPath = url.startsWith('/') ? url.substring(1) : url;
  const hash = hashes[urlPath];
  if (!hash) return url;
  const separator = url.includes('?') ? '&' : '?';
  return `${url}${separator}hash=${hash}`;
}
