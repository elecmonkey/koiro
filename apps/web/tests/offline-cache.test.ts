import { describe, expect, test } from 'rstack/test';
import { ApiError, isAbortError, isNetworkError } from '../src/http/api-error';
import { queryKeys } from '../src/query/keys';
import { shouldPersistQueryKey } from '../src/query/persist';

describe('offline error detection & cache persistence rules', () => {
  test('distinguishes network failures from server business errors', () => {
    expect(isNetworkError(new TypeError('Failed to fetch'))).toBe(true);
    expect(isNetworkError(new ApiError(502, null, 'Bad Gateway'))).toBe(true);
    expect(isNetworkError(new ApiError(503, null, 'Unavailable'))).toBe(true);
    expect(isNetworkError(new ApiError(504, null, 'Timeout'))).toBe(true);

    expect(isNetworkError(new ApiError(401, null, 'Unauthorized'))).toBe(false);
    expect(isNetworkError(new ApiError(404, null, 'Not Found'))).toBe(false);
    expect(isNetworkError(new ApiError(500, null, 'Server Error'))).toBe(false);

    const abort = new DOMException('Aborted', 'AbortError');
    expect(isAbortError(abort)).toBe(true);
    expect(isNetworkError(abort)).toBe(false);
  });

  test('persists browse and session queries while excluding editable song inputs', () => {
    expect(shouldPersistQueryKey(queryKeys.session)).toBe(true);
    expect(shouldPersistQueryKey(queryKeys.profile)).toBe(true);
    expect(shouldPersistQueryKey(queryKeys.randomSongs)).toBe(true);
    expect(shouldPersistQueryKey(queryKeys.randomPlaylists)).toBe(true);
    expect(shouldPersistQueryKey(queryKeys.songList({ page: 1 }))).toBe(true);
    expect(shouldPersistQueryKey(queryKeys.song('song-1'))).toBe(true);
    expect(shouldPersistQueryKey(queryKeys.playlist('pl-1'))).toBe(true);
    expect(shouldPersistQueryKey(queryKeys.staff)).toBe(true);
    expect(shouldPersistQueryKey(queryKeys.languages)).toBe(true);

    expect(shouldPersistQueryKey(queryKeys.songInput('song-1'))).toBe(false);
    expect(shouldPersistQueryKey([])).toBe(false);
  });
});
