// @vitest-environment node
import { createShutdown } from '../../mcp/shutdown';

describe('connector shutdown', () => {
  it('closes the live view, then the pool, then exits, once however often it is asked', async () => {
    const order: string[] = [];
    const shutdown = createShutdown({
      steps: [async () => { order.push('live'); }, async () => { order.push('pool'); }],
      exit: (code) => { order.push(`exit ${code}`); },
    });
    await Promise.all([shutdown(), shutdown(), shutdown()]);
    await shutdown();
    expect(order).toEqual(['live', 'pool', 'exit 0']);
  });

  it('waits for each step before the next', async () => {
    const order: string[] = [];
    let release!: () => void;
    const shutdown = createShutdown({
      steps: [() => new Promise<void>((r) => { release = () => { order.push('live'); r(); }; }), () => { order.push('pool'); }],
      exit: () => { order.push('exit'); },
    });
    const done = shutdown();
    await new Promise((r) => setTimeout(r, 5));
    expect(order).toEqual([]);
    release();
    await done;
    expect(order).toEqual(['live', 'pool', 'exit']);
  });

  it('still closes the pool and exits when closing the live view throws or rejects', async () => {
    for (const bad of [() => { throw new Error('boom'); }, async () => { throw new Error('boom'); }]) {
      const order: string[] = [];
      const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
      const shutdown = createShutdown({ steps: [bad, () => { order.push('pool'); }], exit: (c) => { order.push(`exit ${c}`); } });
      await shutdown();
      expect(order).toEqual(['pool', 'exit 0']);
      errors.mockRestore();
    }
  });
});
