// The Cloud launch page connects to Station before loading Viewer.
// The bootstrap retains the grant, the ncmesh peer and the WebRTC transports.
interface StationBrowserStream {
  readable: ReadableStream<Uint8Array>;
  writable: WritableStream<BufferSource>;
  close(): void;
}

interface Window {
  readonly stationMesh?: {
    openStream(): Promise<StationBrowserStream>;
    invite(): Promise<string>;
    assetUrl(path: string): Promise<string>;
    readonly logo: string;
  };
}
