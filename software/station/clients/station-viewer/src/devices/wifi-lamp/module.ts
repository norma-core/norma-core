import { customLive } from '@/devices/live';

export default customLive({
  id: 'wifi-lamp',
  label: 'Lamp',
  order: 33,
  slot: 'summary',
  loadView: () => import('./ui/WifiLampLiveView'),
  select: (frame) => {
    if (!frame.wifiLampRx) {
      return [];
    }

    return [{
      key: frame.wifiLampRx.queueId,
      props: {
        rx: frame.wifiLampRx.data,
      },
    }];
  },
});
