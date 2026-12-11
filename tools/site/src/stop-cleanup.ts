/**
 * One handler stops each child that runs, then removes each folder, then ends the process with
 * the exit code 130. It cleans up after a stop (INT or TERM) of a tool that runs child processes
 * in temporary folders, such as `--glb` of the probes.
 */
import type { ChildProcess } from 'node:child_process';
import { rmSync } from 'node:fs';

const KILL_AFTER_MS = 3000;

const children = new Set<ChildProcess>();

const folders = new Set<string>();

let stopping = false;

function stopChild(child: ChildProcess, killAfter: number): Promise<void> {
  if (child.exitCode !== null || child.signalCode !== null) {
    return Promise.resolve();
  }
  return new Promise((done) => {
    const kill = setTimeout(() => child.kill('SIGKILL'), killAfter);
    child.once('close', () => {
      clearTimeout(kill);
      done();
    });
    child.kill('SIGTERM');
  });
}

export async function stopChildren(killAfter: number = KILL_AFTER_MS): Promise<void> {
  await Promise.all([...children].map((child) => stopChild(child, killAfter)));
}

function onStop(): void {
  if (stopping) {
    return;
  }
  stopping = true;
  void stopChildren().finally(() => {
    for (const dir of folders) {
      rmSync(dir, { recursive: true, force: true });
    }
    process.exit(130);
  });
}

function refresh(): void {
  const busy = children.size > 0 || folders.size > 0;
  const on = process.listeners('SIGINT').includes(onStop);
  if (busy && !on) {
    process.on('SIGINT', onStop);
    process.on('SIGTERM', onStop);
  } else if (!busy && on) {
    process.off('SIGINT', onStop);
    process.off('SIGTERM', onStop);
  }
}

/** The child leaves the set at its close. */
export function trackChild(child: ChildProcess): ChildProcess {
  children.add(child);
  refresh();
  child.once('close', () => {
    children.delete(child);
    refresh();
  });
  return child;
}

/** The result is a function that takes the folder out of the set, for the end of the work. */
export function trackFolder(dir: string): () => void {
  folders.add(dir);
  refresh();
  return () => {
    folders.delete(dir);
    refresh();
  };
}
