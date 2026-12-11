import { useEffect, useMemo, useRef } from 'react';
import { usbvideo } from '@/api/proto.js';
import { formatTimestamp, createJpegBlobUrl } from '@/components/history/history-utils';
import { useUsbVideoPicture } from '@/hooks';
import VideoPictureCanvas from '@/usbvideo/VideoPictureCanvas';
import { canvasToJpegUrl } from '@/usbvideo/vp8-frames';

interface UsbVideoExpandedProps {
  data: usbvideo.RxEnvelope;
  queueId?: string;
  entryId?: Uint8Array;
  onImageClick?: (src: string, alt: string) => void;
}

export default function UsbVideoExpanded({ data, queueId, entryId, onImageClick }: UsbVideoExpandedProps) {
  const cameraId = data.camera?.uniqueId || data.command?.targetCameraUniqueId;
  const picture = useUsbVideoPicture(queueId, entryId, data);
  const fullscreenUrlRef = useRef<string | null>(null);
  const firstFrameData = data.frames?.framesData?.[0];
  const firstFrameUrl = useMemo(() => {
    if (picture !== undefined || !firstFrameData || firstFrameData.length === 0) {
      return null;
    }
    return createJpegBlobUrl(firstFrameData);
  }, [picture, firstFrameData]);

  useEffect(() => () => {
    if (fullscreenUrlRef.current) {
      URL.revokeObjectURL(fullscreenUrlRef.current);
    }
  }, []);

  useEffect(() => {
    return () => {
      if (firstFrameUrl) {
        URL.revokeObjectURL(firstFrameUrl);
      }
    };
  }, [firstFrameUrl]);

  return (
    <div className="space-y-3">
      <div>
        <div className="text-xs text-text-label mb-1">USB Video Envelope:</div>
        <div className="bg-surface-primary p-2 rounded text-xs space-y-1">
          <div className="text-accent-secondary">
            Type: {usbvideo.RxEnvelopeType[data.type] ?? data.type}
          </div>
          {cameraId && <div className="text-text-secondary">Camera: {cameraId}</div>}
          {data.stamp && (
            <div className="text-accent-data">
              Envelope Timestamp: {formatTimestamp(data.stamp)}
            </div>
          )}
          {data.error && (
            <div className="text-accent-critical">
              Error: {data.error}
            </div>
          )}
        </div>
      </div>

      {data.frames && data.frames.stamps && data.frames.stamps.length > 0 && (
        <div>
          <div className="text-xs text-text-label mb-1">Frame Timestamps ({data.frames.stamps.length}):</div>
          <div className="bg-surface-primary p-2 rounded text-xs max-h-32 overflow-y-auto space-y-1">
            {data.frames.stamps.map((stamp, idx) => (
              <div key={`${stamp.appStartId}:${stamp.index}:${stamp.monotonicStampNs}`} className="text-accent-data font-mono">
                Frame {idx + 1}: {formatTimestamp(stamp)}
                {stamp.index && <span className="text-text-label ml-2">(idx: {stamp.index.toString()})</span>}
              </div>
            ))}
          </div>
        </div>
      )}

      {data.frames && data.frames.framesData && data.frames.framesData.length > 0 && (
        <div>
          <div className="text-xs text-text-label mb-1">First Frame Image:</div>
          <div className="bg-surface-primary p-2 rounded">
            {picture instanceof ImageBitmap ? (
              <VideoPictureCanvas
                picture={picture}
                className="max-w-full max-h-48 object-contain rounded cursor-pointer hover:border-accent-info border border-transparent transition-colors"
                // The fullscreen viewer takes a URL; JPEG is made only for it, from the
                // canvas, since the hook may already have closed the bitmap drawn there.
                onClick={(event) => {
                  canvasToJpegUrl(event.currentTarget).then((url) => {
                    if (fullscreenUrlRef.current) {
                      URL.revokeObjectURL(fullscreenUrlRef.current);
                    }
                    fullscreenUrlRef.current = url;
                    onImageClick?.(url, 'First frame');
                  }).catch((error) => console.error('Failed to open the frame fullscreen:', error));
                }}
              />
            ) : picture === 'decoding' ? (
              <div className="text-text-label text-xs">Decoding frame...</div>
            ) : picture === 'missing' ? (
              <div className="text-accent-critical text-xs">Frame not available</div>
            ) : firstFrameUrl ? (
              <img
                src={firstFrameUrl}
                alt="First frame"
                className="max-w-full max-h-48 object-contain rounded cursor-pointer hover:border-accent-info border border-transparent transition-colors"
                onClick={() => onImageClick?.(firstFrameUrl, 'First frame')}
              />
            ) : (
              <div className="text-accent-critical text-xs">Failed to load JPEG image</div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
