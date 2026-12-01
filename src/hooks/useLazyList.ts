import {useCallback, useEffect, useMemo, useState} from 'react';

export const DEFAULT_LAZY_BATCH_SIZE = 15;

export interface LazyListResult<T> {
  readonly visibleItems: readonly T[];
  readonly hasMore: boolean;
  readonly visibleCount: number;
  readonly totalCount: number;
  readonly loadMore: () => void;
}

/**
 * Progressive lazy-loading hook for FlatList screens.
 * Renders `batchSize` (default 15) items initially and appends `+batchSize`
 * smoothly as the user scrolls near the end (`onEndReached`), resetting cleanly
 * whenever `resetKey` (filters, search query, active tab, or sort mode) changes.
 */
export function useLazyList<T>(
  items: readonly T[],
  batchSize: number = DEFAULT_LAZY_BATCH_SIZE,
  resetKey: string | number = '',
): LazyListResult<T> {
  const safeBatch = Math.max(1, batchSize);
  const [limit, setLimit] = useState<number>(safeBatch);

  useEffect(() => {
    setLimit(safeBatch);
  }, [resetKey, safeBatch]);

  const totalCount = items.length;
  const effectiveLimit = Math.min(limit, totalCount);
  const hasMore = effectiveLimit < totalCount;

  const visibleItems = useMemo(
    () => (hasMore ? items.slice(0, effectiveLimit) : items),
    [items, effectiveLimit, hasMore],
  );

  const loadMore = useCallback(() => {
    setLimit(prev => {
      if (prev >= totalCount) {
        return prev;
      }
      return Math.min(totalCount, prev + safeBatch);
    });
  }, [totalCount, safeBatch]);

  return {
    visibleItems,
    hasMore,
    visibleCount: visibleItems.length,
    totalCount,
    loadMore,
  };
}
