import React from 'react';
import {ActivityIndicator, StyleSheet, Text, View} from 'react-native';
import {Colors} from '@theme/colors';

export interface LazyListFooterProps {
  hasMore: boolean;
  visibleCount: number;
  totalCount: number;
  dark?: boolean;
}

/**
 * Minimal subtle footer shown while more lazy-loaded batches are available.
 */
export const LazyListFooter: React.FC<LazyListFooterProps> = ({
  hasMore,
  visibleCount,
  totalCount,
  dark = false,
}) => {
  if (!hasMore) {
    return null;
  }

  return (
    <View style={styles.wrap}>
      <ActivityIndicator
        size="small"
        color={dark ? Colors.lime : Colors.inkMuted}
      />
      <Text style={[styles.label, dark && styles.labelDark]}>
        Loading more ({visibleCount} of {totalCount})…
      </Text>
    </View>
  );
};

const styles = StyleSheet.create({
  wrap: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 16,
  },
  label: {
    fontSize: 11.5,
    fontWeight: '600',
    color: Colors.inkMuted,
    fontVariant: ['tabular-nums'],
  },
  labelDark: {
    color: Colors.inkOnDarkMuted,
  },
});
