import type { LyricLine } from '@koiro/shared';
import { useMemo } from 'react';

export interface LyricsSyncResult {
  /** 当前高亮行索引；无时间轴或尚未到第一句时为 -1 */
  currentIndex: number;
  /** 当前高亮行；未命中时为 null */
  currentLine: LyricLine | null;
  /** 歌词是否带有有效时间轴 */
  hasTimestamps: boolean;
  /** 是否处于第一句开始前的预览期 */
  isPreview: boolean;
}

/**
 * 二分查找当前应该高亮的歌词行
 * @param lines 歌词行（按 startMs 排列，接口保证）
 * @returns 当前行索引；还没到第一行时为 -1
 */
function findCurrentLineIndex(
  lines: readonly LyricLine[],
  currentTimeMs: number,
): number {
  if (lines.length === 0 || currentTimeMs < lines[0].startMs) return -1;
  let left = 0;
  let right = lines.length - 1;
  while (left < right) {
    const mid = Math.floor((left + right + 1) / 2);
    if (lines[mid].startMs <= currentTimeMs) {
      left = mid;
    } else {
      right = mid - 1;
    }
  }
  return left;
}

/**
 * 歌词同步
 * @param lines 歌词行
 * @param currentTime 当前播放时间（秒）
 */
export function useLyricsSync(
  lines: readonly LyricLine[],
  currentTime: number,
): LyricsSyncResult {
  const hasTimestamps = useMemo(
    () => lines.some((line) => line.startMs > 0),
    [lines],
  );

  const currentIndex = useMemo(() => {
    if (!hasTimestamps) return -1;
    return findCurrentLineIndex(lines, currentTime * 1000);
  }, [lines, hasTimestamps, currentTime]);

  if (!hasTimestamps) {
    return {
      currentIndex: -1,
      currentLine: null,
      hasTimestamps: false,
      isPreview: false,
    };
  }

  return {
    currentIndex,
    currentLine: currentIndex >= 0 ? lines[currentIndex] : null,
    hasTimestamps: true,
    isPreview: currentIndex === -1 && lines.length > 0,
  };
}
