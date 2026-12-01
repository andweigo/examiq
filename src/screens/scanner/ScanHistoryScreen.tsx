import React, {memo, useCallback} from 'react';
import {
  FlatList,
  ListRenderItemInfo,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import {useNavigation} from '@react-navigation/native';
import {NativeStackNavigationProp} from '@react-navigation/native-stack';
import {
  DisplayHeading,
  LazyListFooter,
  OwlMascot,
  PillButton,
  ScreenLayout,
} from '@components/index';
import {ScanHistoryItemView} from '@data/database/SeedData';
import {useLazyList, useScanning} from '@hooks/index';
import {RootRoute, RootStackParamList} from '@navigation/routes';
import {Colors} from '@theme/colors';

interface ScanHistoryRowProps {
  item: ScanHistoryItemView;
  onPress: (item: ScanHistoryItemView) => void;
}

const ScanHistoryRow = memo<ScanHistoryRowProps>(({item, onPress}) => (
  <Pressable
    onPress={() => onPress(item)}
    style={({pressed}) => [styles.row, pressed && styles.rowPressed]}>
    <View style={styles.rowTextCol}>
      <Text style={styles.name} numberOfLines={1} ellipsizeMode="tail">
        {item.name}
      </Text>
      <Text style={styles.meta} numberOfLines={1} ellipsizeMode="tail">
        {item.meta}
      </Text>
    </View>
    <Text style={[styles.status, {color: item.color}]} numberOfLines={1}>
      {item.status}
    </Text>
  </Pressable>
));

export const ScanHistoryScreen: React.FC = () => {
  const navigation =
    useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const {scanHistory, service: scanningService} = useScanning();

  const lazyHistory = useLazyList(scanHistory, 15, 'scan-history');

  const handleOpenItem = useCallback(
    (item: ScanHistoryItemView) => {
      scanningService.setActiveSession(item.studentId, item.examId);
      navigation.navigate(RootRoute.Review, {scanId: item.id});
    },
    [scanningService, navigation],
  );

  const renderItem = useCallback(
    ({item}: ListRenderItemInfo<ScanHistoryItemView>) => (
      <ScanHistoryRow item={item} onPress={handleOpenItem} />
    ),
    [handleOpenItem],
  );

  const keyExtractor = useCallback((item: ScanHistoryItemView) => item.id, []);

  return (
    <ScreenLayout dark activeTab="scan" scrollable={false}>
      <FlatList
        data={lazyHistory.visibleItems}
        renderItem={renderItem}
        keyExtractor={keyExtractor}
        onEndReached={lazyHistory.loadMore}
        onEndReachedThreshold={0.4}
        showsVerticalScrollIndicator={false}
        initialNumToRender={15}
        maxToRenderPerBatch={15}
        windowSize={7}
        removeClippedSubviews
        contentContainerStyle={styles.listContent}
        ListHeaderComponent={
          <View>
            <View style={styles.heroRow}>
              <DisplayHeading dark lightText="Scan" boldText="history" />
              <OwlMascot pose="scanning" size={68} />
            </View>

            <View style={styles.summaryRow}>
              <View style={styles.rowTextCol}>
                <Text style={styles.subLabel}>Offline · Local SQLite</Text>
                <Text style={styles.subCount}>
                  {scanHistory.length} papers stored on device
                </Text>
              </View>
              <PillButton
                label="Backup now"
                variant="lime"
                compact
                onPress={() => navigation.navigate(RootRoute.BackupRestore)}
              />
            </View>
          </View>
        }
        ListFooterComponent={
          <LazyListFooter
            dark
            hasMore={lazyHistory.hasMore}
            visibleCount={lazyHistory.visibleCount}
            totalCount={lazyHistory.totalCount}
          />
        }
        ListEmptyComponent={
          <View style={styles.emptyState}>
            <OwlMascot pose="empty" size={96} />
            <Text style={styles.emptyTitle}>No scans yet</Text>
            <Text style={styles.emptySub}>
              Scanned answer sheets will appear here automatically.
            </Text>
          </View>
        }
      />
    </ScreenLayout>
  );
};

const styles = StyleSheet.create({
  listContent: {
    paddingTop: 16,
    paddingBottom: 32,
    flexGrow: 1,
  },
  heroRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 6,
    marginBottom: 20,
  },
  summaryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    marginBottom: 22,
  },
  subLabel: {
    fontSize: 12,
    color: Colors.inkOnDarkMuted,
  },
  subCount: {
    fontSize: 12,
    fontWeight: '700',
    color: Colors.surfaceWhite,
    marginTop: 2,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    paddingVertical: 15,
    borderBottomWidth: 1,
    borderBottomColor: Colors.hairlineDark,
  },
  rowTextCol: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  rowPressed: {
    opacity: 0.78,
  },
  name: {
    fontSize: 14,
    fontWeight: '700',
    color: Colors.surfaceWhite,
  },
  meta: {
    fontSize: 12,
    color: Colors.inkSubtle,
  },
  status: {
    flexShrink: 0,
    fontSize: 12,
    fontWeight: '700',
  },
  emptyState: {
    paddingVertical: 40,
    alignItems: 'center',
    gap: 6,
  },
  emptyTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: Colors.surfaceWhite,
  },
  emptySub: {
    fontSize: 12,
    color: Colors.inkOnDarkMuted,
    textAlign: 'center',
  },
});
