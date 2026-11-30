import { decodeCursor, encodeCursor } from './cursor';

describe('cursor', () => {
  it('round-trips a keyset position', () => {
    const encoded = encodeCursor(
      '2026-11-23T01:00:00.000Z',
      '6c1d1b4a-1c0a-4e3e-9a1a-6e1c0b1a2c3d',
    );
    expect(decodeCursor(encoded)).toEqual({
      firstSeen: '2026-11-23T01:00:00.000Z',
      id: '6c1d1b4a-1c0a-4e3e-9a1a-6e1c0b1a2c3d',
    });
  });

  it('rejects a cursor that is not ours', () => {
    expect(decodeCursor('not-a-cursor')).toBeNull();
  });
});
