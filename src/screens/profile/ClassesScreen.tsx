import React, {memo, useCallback, useMemo, useState} from 'react';
import {
  FlatList,
  ListRenderItemInfo,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import {useNavigation} from '@react-navigation/native';
import {NativeStackNavigationProp} from '@react-navigation/native-stack';
import {
  BackHeader,
  DisplayHeading,
  FormModal,
  LazyListFooter,
  MinimalField,
  OwlMascot,
  PillButton,
  ScreenLayout,
  SearchIcon,
} from '@components/index';
import {ClassSectionView} from '@data/database/SeedData';
import {
  useExams,
  useLazyList,
  useProfileSettings,
  useRoster,
  useToast,
} from '@hooks/index';
import {RootRoute, RootStackParamList} from '@navigation/routes';
import {Colors} from '@theme/colors';
import {Radii} from '@theme/spacing';
import {DashboardSorter} from '@utils/DashboardSorter';

interface ClassRowProps {
  cls: ClassSectionView;
  onPress: (cls: ClassSectionView) => void;
}

const ClassSectionRow = memo<ClassRowProps>(({cls, onPress}) => (
  <Pressable
    onPress={() => onPress(cls)}
    style={({pressed}) => [styles.row, pressed && styles.pressed]}>
    <View style={styles.rowTextCol}>
      <Text style={styles.title} numberOfLines={1} ellipsizeMode="tail">
        {cls.grade} · {cls.section}
      </Text>
      <Text style={styles.meta} numberOfLines={1} ellipsizeMode="tail">
        Advisor: {cls.advisor}
      </Text>
    </View>
    <View style={styles.countPill}>
      <Text style={styles.count} numberOfLines={1}>
        {cls.students} {cls.students === 1 ? 'student' : 'students'}
      </Text>
    </View>
  </Pressable>
));

export const ClassesScreen: React.FC = () => {
  const navigation =
    useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const {classes, service: rosterService} = useRoster();
  const {service: examService} = useExams();
  const {teacher} = useProfileSettings();
  const {showToast} = useToast();

  const [searchQuery, setSearchQuery] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<ClassSectionView | null>(null);
  const [grade, setGrade] = useState('');
  const [section, setSection] = useState('');
  const [advisor, setAdvisor] = useState('');

  const sortedClasses = useMemo(
    () =>
      [...classes].sort((a, b) =>
        DashboardSorter.compareNatural(
          `${a.grade} ${a.section}`,
          `${b.grade} ${b.section}`,
        ),
      ),
    [classes],
  );

  const filteredClasses = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) {
      return sortedClasses;
    }
    return sortedClasses.filter(
      cls =>
        cls.grade.toLowerCase().includes(q) ||
        cls.section.toLowerCase().includes(q) ||
        cls.advisor.toLowerCase().includes(q) ||
        `${cls.grade} ${cls.section}`.toLowerCase().includes(q),
    );
  }, [sortedClasses, searchQuery]);

  const totalStudentsCount = useMemo(
    () => classes.reduce((sum, cls) => sum + cls.students, 0),
    [classes],
  );

  const lazyClasses = useLazyList(filteredClasses, 15, searchQuery.trim());

  const openAdd = () => {
    setEditing(null);
    setGrade('');
    setSection('');
    setAdvisor('');
    setModalOpen(true);
  };

  const openEdit = useCallback((cls: ClassSectionView) => {
    setEditing(cls);
    setGrade(cls.grade);
    setSection(cls.section);
    setAdvisor(cls.advisor);
    setModalOpen(true);
  }, []);

  const handleSave = () => {
    if (!grade.trim()) {
      showToast('Enter a grade or year level');
      return;
    }
    if (!section.trim()) {
      showToast('Enter a section name');
      return;
    }
    const resolvedAdvisor = advisor.trim() || teacher.name || 'Class Advisor';
    if (editing) {
      const renamed = rosterService.updateClassSection(
        editing.id,
        grade,
        section,
        resolvedAdvisor,
      );
      if (renamed) {
        examService.renameSection(renamed.previousLabel, renamed.nextLabel);
      }
      showToast(`Updated ${grade.trim()} · ${section.trim()}`);
    } else {
      rosterService.addClassSection(grade, section, resolvedAdvisor);
      showToast(`Added ${grade.trim()} · ${section.trim()}`);
    }
    setModalOpen(false);
  };

  const handleDelete = () => {
    if (!editing) {
      return;
    }
    rosterService.deleteClassSection(editing.id);
    setModalOpen(false);
    showToast(`Removed ${editing.grade} · ${editing.section}`);
  };

  const renderItem = useCallback(
    ({item}: ListRenderItemInfo<ClassSectionView>) => (
      <ClassSectionRow cls={item} onPress={openEdit} />
    ),
    [openEdit],
  );

  const keyExtractor = useCallback((item: ClassSectionView) => item.id, []);

  return (
    <ScreenLayout activeTab="profile" scrollable={false}>
      <FlatList
        data={lazyClasses.visibleItems}
        renderItem={renderItem}
        keyExtractor={keyExtractor}
        onEndReached={lazyClasses.loadMore}
        onEndReachedThreshold={0.4}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        initialNumToRender={15}
        maxToRenderPerBatch={15}
        windowSize={7}
        removeClippedSubviews
        contentContainerStyle={styles.listContent}
        ListFooterComponent={
          <LazyListFooter
            hasMore={lazyClasses.hasMore}
            visibleCount={lazyClasses.visibleCount}
            totalCount={lazyClasses.totalCount}
          />
        }
        ListHeaderComponent={
          <View>
            <BackHeader onBack={() => navigation.navigate(RootRoute.Profile)} />

            <View style={styles.headerRow}>
              <DisplayHeading lightText="Classes &" boldText="sections" />
              <PillButton
                label="+ New"
                variant="dark"
                compact
                onPress={openAdd}
              />
            </View>

            {classes.length > 0 ? (
              <View style={styles.searchSection}>
                <View style={styles.searchBox}>
                  <SearchIcon size={15} color={Colors.inkMuted} />
                  <TextInput
                    value={searchQuery}
                    onChangeText={setSearchQuery}
                    placeholder="Search grade, section, or advisor..."
                    placeholderTextColor={Colors.inkPlaceholder}
                    style={styles.searchInput}
                    returnKeyType="search"
                  />
                  {searchQuery.length > 0 ? (
                    <Pressable
                      onPress={() => setSearchQuery('')}
                      hitSlop={8}
                      style={styles.clearBtn}>
                      <Text style={styles.clearBtnText}>×</Text>
                    </Pressable>
                  ) : null}
                </View>
                <Text style={styles.summaryMeta}>
                  {filteredClasses.length} of {classes.length}{' '}
                  {classes.length === 1 ? 'section' : 'sections'} ·{' '}
                  {totalStudentsCount}{' '}
                  {totalStudentsCount === 1 ? 'student' : 'students'}
                </Text>
              </View>
            ) : null}
          </View>
        }
        ListEmptyComponent={
          <View style={styles.emptyBox}>
            <OwlMascot pose="empty" size={104} />
            <Text style={styles.emptyTitle}>
              {searchQuery.trim()
                ? 'No matching sections'
                : 'No classes or sections yet'}
            </Text>
            <Text style={styles.emptySub}>
              {searchQuery.trim()
                ? 'Try a different grade level, section name, or advisor.'
                : 'Create your first class section to enroll students and assign exams.'}
            </Text>
            {!searchQuery.trim() ? (
              <PillButton
                label="+ Create section"
                variant="dark"
                compact
                onPress={openAdd}
              />
            ) : null}
          </View>
        }
      />

      <FormModal
        visible={modalOpen}
        title={editing ? 'Edit section' : 'New section'}
        subtitle="Available immediately for exams and students"
        onClose={() => setModalOpen(false)}
        footer={
          <View style={styles.modalActions}>
            {editing ? (
              <PillButton
                label="Delete"
                variant="muted"
                onPress={handleDelete}
              />
            ) : null}
            <PillButton
              label={editing ? 'Save changes' : 'Add section'}
              variant="dark"
              style={styles.flex}
              onPress={handleSave}
            />
          </View>
        }>
        <View style={styles.twoCol}>
          <MinimalField
            label="Grade / Year level"
            value={grade}
            onChangeText={setGrade}
            placeholder="e.g. Grade 10"
            containerStyle={styles.flex}
          />
          <MinimalField
            label="Section"
            value={section}
            onChangeText={setSection}
            placeholder="e.g. Rizal"
            containerStyle={styles.flex}
          />
        </View>

        <MinimalField
          label="Class advisor"
          value={advisor}
          onChangeText={setAdvisor}
          placeholder="e.g. Maria Santos"
        />
      </FormModal>
    </ScreenLayout>
  );
};

const styles = StyleSheet.create({
  flex: {flex: 1},
  listContent: {
    paddingTop: 16,
    paddingBottom: 32,
    flexGrow: 1,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    marginBottom: 16,
  },
  searchSection: {
    gap: 8,
    marginBottom: 10,
  },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: Colors.surfaceWhite,
    borderWidth: 1,
    borderColor: Colors.hairlineLight,
    borderRadius: Radii.pill,
    paddingHorizontal: 14,
    height: 42,
  },
  searchInput: {
    flex: 1,
    fontSize: 13,
    color: Colors.inkPrimary,
    paddingVertical: 0,
  },
  clearBtn: {
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: Colors.surfaceMuted,
    alignItems: 'center',
    justifyContent: 'center',
  },
  clearBtnText: {
    fontSize: 14,
    fontWeight: '600',
    color: Colors.inkSecondary,
    lineHeight: 16,
  },
  summaryMeta: {
    fontSize: 11.5,
    fontWeight: '600',
    color: Colors.inkMuted,
    paddingHorizontal: 2,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    paddingVertical: 15,
    borderBottomWidth: 1,
    borderBottomColor: Colors.hairlineLight,
  },
  rowTextCol: {
    flex: 1,
    minWidth: 0,
    gap: 3,
  },
  pressed: {
    opacity: 0.72,
  },
  title: {
    fontSize: 14,
    fontWeight: '700',
    color: Colors.inkPrimary,
  },
  meta: {
    fontSize: 12,
    color: Colors.inkMuted,
  },
  countPill: {
    flexShrink: 0,
    backgroundColor: Colors.surfaceMuted,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: Radii.pill,
  },
  count: {
    fontSize: 11.5,
    fontWeight: '700',
    color: Colors.inkPrimary,
    fontVariant: ['tabular-nums'],
  },
  twoCol: {
    flexDirection: 'row',
    gap: 16,
  },
  emptyBox: {
    paddingVertical: 40,
    paddingHorizontal: 16,
    alignItems: 'center',
    gap: 8,
  },
  emptyTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: Colors.inkPrimary,
    textAlign: 'center',
  },
  emptySub: {
    fontSize: 12,
    color: Colors.inkMuted,
    textAlign: 'center',
    lineHeight: 17,
    marginBottom: 8,
  },
  modalActions: {
    flexDirection: 'row',
    gap: 10,
  },
});
