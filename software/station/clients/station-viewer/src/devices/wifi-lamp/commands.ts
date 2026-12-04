import { commandManager } from '@/api/commands';
import { wifi_lamp } from '@/api/proto.js';

import { wifiLampCommandFor } from './command-builders';

export * from './command-builders';

/** Sends a command to the lamp with this id (its address, as its RX entries carry it). */
export function sendWifiLampCommand(target: string, command: wifi_lamp.ICommand): Promise<void> {
  return commandManager.sendWifiLampCommand(wifiLampCommandFor(target, command));
}
