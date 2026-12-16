// Generates src/api/proto.js and src/api/proto.d.ts from ../../../../protobufs.
// Node rather than sh, so `npm run build` also works in a plain Windows shell.
import { spawnSync } from 'child_process';
import { writeFileSync } from 'fs';
import { dirname, join, resolve } from 'path';
import { fileURLToPath } from 'url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const src = resolve(root, '../../../../protobufs');

const protos = [
  'station/commands.proto',
  'station/inference.proto',
  'station/startups.proto',
  'station/inference_tags.proto',
  'station/kinematics.proto',
  'drivers/st3215/st3215.proto',
  'drivers/vesc-trampa/vesc_trampa.proto',
  'drivers/usbvideo/usbvideo.proto',
  'drivers/motors-mirroring/mirroring.proto',
  'drivers/yahboom-dogzilla-lite/yahboom_dogzilla_lite.proto',
  'drivers/sysinfo/sysinfo.proto',
  'drivers/arduino-nicla-sense-env/arduino_nicla_sense_env.proto',
  'drivers/arduino-nicla-sense-me/arduino_nicla_sense_me.proto',
  'drivers/ina226/ina226.proto',
  'drivers/airgradient-open-air-o-1pst/airgradient_open_air_o_1pst.proto',
  'drivers/victron-smartsolar-mppt/victron_smartsolar_mppt.proto',
  'drivers/pwm-output/pwm_output.proto',
  'drivers/wifi-lamp/wifi_lamp.proto',
  'drivers/dmesg/dmesg.proto',
  'drivers/inferences/normvla.proto',
  'drivers/hikmicro/hikmicro.proto',
  'normfs/normfs.proto',
].map((p) => join(src, p));

// Runs a Node CLI from node_modules with this Node, so no shell or .cmd shim is needed.
function node(script, args, capture = false) {
  const r = spawnSync(process.execPath, [join(root, script), ...args], {
    cwd: root,
    stdio: capture ? ['ignore', 'pipe', 'inherit'] : 'inherit',
    encoding: 'utf8',
    maxBuffer: 256 * 1024 * 1024,
  });
  if (r.status !== 0) {
    console.error(`${script} failed with exit code ${r.status}`);
    process.exit(r.status ?? 1);
  }
  return r.stdout;
}

console.log('build proto');

node('node_modules/protobufjs-cli/bin/pbjs', [
  '--wrap', 'es6', '--force-long', '-t', 'static-module', '--es6', '-l', 'eslint-disable',
  ...protos,
  '-o', 'src/api/proto.js',
]);

const dts = node('node_modules/jsdoc/jsdoc.js', [
  '-c', 'node_modules/protobufjs-cli/lib/tsd-jsdoc.json',
  '-q', 'module=null&comments=true',
  'src/api/proto.js',
], true);

writeFileSync(
  join(root, 'src/api/proto.d.ts'),
  'import * as $protobuf from "protobufjs";\nimport Long = require("long");\n' + dts,
);
