import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { RunRenderFn } from '../routes/render';

export function makeTempRoot(): Promise<string> {
  return mkdtemp(path.join(os.tmpdir(), 'muse-server-test-'));
}

export function removeTempRoot(root: string): Promise<void> {
  return rm(root, { recursive: true, force: true });
}

export function jsonInit(method: string, body?: unknown, headers: Record<string, string> = {}): RequestInit {
  return {
    method,
    headers: { 'content-type': 'application/json', ...headers },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  };
}

export const renderNotExpected: RunRenderFn = async () => {
  throw new Error('render not expected in this test');
};
