import { commandManager } from '@/api/commands';
import { wifi_lamp } from '@/api/proto.js';

export * from './command-builders';

export function sendWifiLampCommand(command: wifi_lamp.ICommand): Promise<void> {
  return commandManager.sendWifiLampCommand(command);
}
