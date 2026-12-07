import { afterEach, describe, expect, it, vi } from 'vitest';

const { pool } = vi.hoisted(() => ({
  pool: { on: vi.fn(), getConnection: vi.fn() },
}));

vi.mock('mysql2/promise', () => ({
  default: { createPool: vi.fn(() => pool) },
}));

const { queryWithDatabaseRetry } = await import('../../server/src/db.js');

afterEach(() => {
  vi.restoreAllMocks();
});

describe('queryWithDatabaseRetry', () => {
  it('discards a reset connection and recovers for a safe read', async () => {
    const failure = Object.assign(new Error('ECONNRESET'), { code: 'ECONNRESET' });
    const broken = {
      query: vi.fn().mockRejectedValue(failure),
      destroy: vi.fn(),
      release: vi.fn(),
    };
    const recovered = {
      query: vi.fn().mockResolvedValue([[{ available: 1 }], []]),
      destroy: vi.fn(),
      release: vi.fn(),
    };
    const db = {
      getConnection: vi.fn()
        .mockResolvedValueOnce(broken)
        .mockResolvedValueOnce(recovered),
    };

    await expect(queryWithDatabaseRetry('SELECT 1', [], db)).resolves.toEqual([
      [{ available: 1 }],
      [],
    ]);
    expect(broken.destroy).toHaveBeenCalledOnce();
    expect(broken.release).not.toHaveBeenCalled();
    expect(recovered.release).toHaveBeenCalledOnce();
    expect(db.getConnection).toHaveBeenCalledTimes(2);
  });

  it('recovers after a temporary DNS lookup failure', async () => {
    const failure = Object.assign(new Error('ENOTFOUND'), { code: 'ENOTFOUND' });
    const recovered = {
      query: vi.fn().mockResolvedValue([[{ available: 1 }], []]),
      destroy: vi.fn(),
      release: vi.fn(),
    };
    const db = {
      getConnection: vi.fn()
        .mockRejectedValueOnce(failure)
        .mockResolvedValueOnce(recovered),
    };

    await expect(queryWithDatabaseRetry('SELECT 1', [], db)).resolves.toEqual([
      [{ available: 1 }],
      [],
    ]);
    expect(recovered.release).toHaveBeenCalledOnce();
    expect(db.getConnection).toHaveBeenCalledTimes(2);
  });

  it('does not retry a write after a temporary connection failure', async () => {
    const failure = Object.assign(new Error('reset'), { code: 'ECONNRESET' });
    const connection = {
      query: vi.fn().mockRejectedValue(failure),
      destroy: vi.fn(),
      release: vi.fn(),
    };
    const db = { getConnection: vi.fn().mockResolvedValue(connection) };

    await expect(queryWithDatabaseRetry('UPDATE users SET name = ?', ['x'], db)).rejects.toBe(failure);
    expect(db.getConnection).toHaveBeenCalledOnce();
    expect(connection.destroy).toHaveBeenCalledOnce();
  });

  it('retries an explicitly idempotent write after a temporary connection failure', async () => {
    const failure = Object.assign(new Error('reset'), { code: 'ECONNRESET' });
    const broken = {
      query: vi.fn().mockRejectedValue(failure),
      destroy: vi.fn(),
      release: vi.fn(),
    };
    const recovered = {
      query: vi.fn().mockResolvedValue([{ affectedRows: 1 }, []]),
      destroy: vi.fn(),
      release: vi.fn(),
    };
    const db = {
      getConnection: vi.fn()
        .mockResolvedValueOnce(broken)
        .mockResolvedValueOnce(recovered),
    };

    await expect(
      queryWithDatabaseRetry(
        'UPDATE users SET last_login = NOW() WHERE id = ?',
        [1],
        db,
        2,
        { retryWrites: true }
      )
    ).resolves.toEqual([{ affectedRows: 1 }, []]);
    expect(broken.destroy).toHaveBeenCalledOnce();
    expect(recovered.release).toHaveBeenCalledOnce();
    expect(db.getConnection).toHaveBeenCalledTimes(2);
  });

  it('does not retry locking reads that may participate in transactions', async () => {
    const failure = Object.assign(new Error('reset'), { code: 'ECONNRESET' });
    const connection = {
      query: vi.fn().mockRejectedValue(failure),
      destroy: vi.fn(),
      release: vi.fn(),
    };
    const db = { getConnection: vi.fn().mockResolvedValue(connection) };

    await expect(queryWithDatabaseRetry('SELECT id FROM users FOR UPDATE', [], db)).rejects.toBe(failure);
    expect(db.getConnection).toHaveBeenCalledOnce();
    expect(connection.destroy).toHaveBeenCalledOnce();
  });

  it('caps the retry count for a repeatedly unavailable database', async () => {
    const failure = Object.assign(new Error('name lookup failed'), { code: 'ENOTFOUND' });
    const db = {
      getConnection: vi.fn().mockRejectedValue(failure),
    };

    await expect(queryWithDatabaseRetry('SELECT 1', [], db, Number.MAX_SAFE_INTEGER)).rejects.toBe(failure);
    expect(db.getConnection).toHaveBeenCalledTimes(4);
  });
});
