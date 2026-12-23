import { parseTelemetryEvent } from '@eco-metrics/domain';
import { createEventStream } from '@eco-metrics/event-stream';
import { FleetSimulator } from './fleet/FleetSimulator.js';

const clientId = process.env['DEFAULT_CLIENT_ID'] ?? 'demo-tenant-01';
const deviceCount = readPositiveInt('SIMULATOR_DEVICE_COUNT', 25);
const intervalSeconds = readPositiveInt('SIMULATOR_INTERVAL_SECONDS', 5);
const runOnce = process.argv.includes('--once');

const simulator = new FleetSimulator({
  clientId,
  deviceCount,
  intervalSeconds: 300,
});

const eventStream = createEventStream();

let stopping = false;
let timer: NodeJS.Timeout | undefined;

async function emitBatch(): Promise<void> {
  const emissions = simulator.nextBatch();
  let published = 0;
  let vpn = 0;
  let duplicate = 0;
  let droppedInvalid = 0;

  for (const emission of emissions) {
    const parsed = parseTelemetryEvent(emission.payload);
    if (!parsed.ok) {
      droppedInvalid += 1;
      console.warn(
        `[device-simulator] dropped invalid event (${parsed.error.issues.map((i) => i.path.join('.')).join(', ')})`,
      );
      continue;
    }

    await eventStream.publish(parsed.data);
    published += 1;
    if (emission.kind === 'vpn') vpn += 1;
    if (emission.kind === 'duplicate') duplicate += 1;
  }

  console.log(
    `[device-simulator] batch sent: published=${published} (vpn=${vpn}, duplicate=${duplicate}), droppedInvalid=${droppedInvalid}`,
  );
}

async function shutdown(): Promise<void> {
  if (stopping) return;
  stopping = true;
  if (timer) clearInterval(timer);
  await eventStream.close();
}

process.on('SIGINT', () => {
  void shutdown().finally(() => process.exit(0));
});
process.on('SIGTERM', () => {
  void shutdown().finally(() => process.exit(0));
});

async function main(): Promise<void> {
  await emitBatch();

  if (runOnce) {
    await shutdown();
    return;
  }

  timer = setInterval(() => {
    if (!stopping) {
      void emitBatch().catch((error: unknown) => {
        console.error('[device-simulator] failed to emit batch:', error);
      });
    }
  }, intervalSeconds * 1000);
}

function readPositiveInt(name: string, fallback: number): number {
  const raw = process.env[name];
  if (!raw) return fallback;
  const value = Number.parseInt(raw, 10);
  return Number.isFinite(value) && value > 0 ? value : fallback;
}

main().catch((error: unknown) => {
  console.error('[device-simulator] fatal error:', error);
  void shutdown().finally(() => process.exit(1));
});
