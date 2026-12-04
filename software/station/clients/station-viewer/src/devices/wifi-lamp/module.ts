import { customLive } from '@/devices/live';

export default customLive({
  id: 'wifi-lamp',
  label: 'Lamp',
  order: 33,
  slot: 'summary',
  loadView: () => import('./ui/WifiLampLiveView'),
  // One card per lamp: each lamp has its own RX queue.
  select: (frame) => (frame.wifiLampRx ?? []).map((entry) => ({
    key: entry.queueId,
    props: {
      rx: entry.data,
    },
  })),
});
