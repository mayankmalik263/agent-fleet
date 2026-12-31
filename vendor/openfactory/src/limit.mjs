// The audit in a thread of its own, so a project made to keep it busy can be given up on. Each slow spot we know is gone; this is for the next one.
import { isMainThread, MessageChannel, receiveMessageOnPort, SHARE_ENV, Worker, workerData } from 'node:worker_threads';
import { audit } from './audit.mjs';

const MOST_MS = 60_000;

/** What `audit` says of a folder. Throws an error marked `late` when that takes longer than `ms`. */
export function auditInTime(dir, ms = MOST_MS) {
  const { port1: here, port2: there } = new MessageChannel();
  const over = new Int32Array(new SharedArrayBuffer(4));
  // The environment itself, not a copy: in a copy Windows no longer finds PATH under Path, and so no Git.
  const thread = new Worker(new URL(import.meta.url), { env: SHARE_ENV, workerData: { dir, over, there }, transferList: [there] });
  thread.on('error', () => {}); // what went wrong comes back as its answer
  const how = Atomics.wait(over, 0, 0, ms);
  const got = receiveMessageOnPort(here)?.message;
  here.close();
  thread.terminate();
  if (got?.result) return got.result;
  if (got) throw got.error;
  throw Object.assign(new Error(how === 'timed-out' ? `The audit stopped after ${Math.round(ms / 1000)} seconds, because a file here takes too long to read. Nothing was changed. Please tell us at https://github.com/AgentlyLabs/openfactory/issues` : 'The audit ended without a result.'), { late: true });
}

if (!isMainThread && workerData?.over) {
  const { dir, over, there } = workerData;
  let said;
  try { said = { result: audit(dir) }; } catch (error) { said = { error }; }
  there.postMessage(said);
  Atomics.store(over, 0, 1);
  Atomics.notify(over, 0);
}
