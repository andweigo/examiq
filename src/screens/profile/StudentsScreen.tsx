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
  FilterPills,
  FormModal,
  LazyListFooter,
  MinimalField,
  OwlMascot,
  PillButton,
  ScreenLayout,
  SearchIcon,
  SegmentedControl,
} from '@components/index';
import {StudentRecordView} from '@data/database/SeedData';
import {PickedSpreadsheetResult} from '@engines/backup/FilePickerEngine';
import {
  useLazyList,
  useProfileSettings,
  useRoster,
  useServices,
  useToast,
} from '@hooks/index';
import {RootRoute, RootStackParamList} from '@navigation/routes';
import {Colors} from '@theme/colors';
import {Radii} from '@theme/spacing';
import {DashboardSorter} from '@utils/DashboardSorter';

const CSV_EXAMPLE_PLACEHOLDER =
  'e.g. Carlo Bautista, Grade 10 Rizal\nMikaela Cruz, Grade 10 Bonifacio';

interface StudentRowProps {
  student: StudentRecordView;
  onEdit: (student: StudentRecordView) => void;
}

const StudentRosterRow = memo<StudentRowProps>(({student, onEdit}) => (
  <Pressable
    onPress={() => onEdit(student)}
    style={({pressed}) => [styles.row, pressed && styles.pressed]}>
    <View style={styles.rowTextCol}>
      <Text style={styles.name} numberOfLines={1} ellipsizeMode="tail">
        {student.name}
      </Text>
      <Text style={styles.meta} numberOfLines={1} ellipsizeMode="tail">
        {student.id} · {student.section}
      </Text>
    </View>
    <View style={styles.editPill}>
      <Text style={styles.editText}>Edit</Text>
    </View>
  </Pressable>
));

function extractImportErrorMessage(err: unknown): string {
  if (err && typeof err === 'object' && 'message' in err) {
    const raw = String((err as {message?: unknown}).message ?? '').trim();
    if (raw) {
      return raw;
    }
  }
  return 'Unsupported or unreadable file. Please pick an Excel (.xlsx) or CSV (.csv) file.';
}

export const StudentsScreen: React.FC = () => {
  const navigation =
    useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const container = useServices();
  const {teacher, service: profileService} = useProfileSettings();
  const {students, classes, service: rosterService} = useRoster();
  const {showToast} = useToast();

  const [sectionFilter, setSectionFilter] = useState('All');
  const [searchQuery, setSearchQuery] = useState('');
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [addMode, setAddMode] = useState<'single' | 'excel'>('single');
  const [newName, setNewName] = useState('');
  const [newStudentId, setNewStudentId] = useState('');
  const [newSection, setNewSection] = useState('');
  const [csvDraft, setCsvDraft] = useState('');
  const [pickedFile, setPickedFile] =
    useState<PickedSpreadsheetResult | null>(null);
  const [importError, setImportError] = useState<string | null>(null);
  const [pickingFile, setPickingFile] = useState(false);

  const [editingStudent, setEditingStudent] =
    useState<StudentRecordView | null>(null);
  const [editStudentId, setEditStudentId] = useState('');
  const [editName, setEditName] = useState('');
  const [editSection, setEditSection] = useState('');

  const sectionLabels = useMemo(
    () =>
      classes
        .map(c => `${c.grade} ${c.section}`.trim())
        .sort(DashboardSorter.compareNatural),
    [classes],
  );

  const filterOptions = useMemo(
    () => [
      {label: 'All', value: 'All'},
      ...sectionLabels.map(label => ({
        label,
        value: label,
      })),
    ],
    [sectionLabels],
  );

  const activeSectionFilter =
    sectionFilter === 'All' || sectionLabels.includes(sectionFilter)
      ? sectionFilter
      : 'All';

  const filteredStudents = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    const sectionLower = activeSectionFilter.toLowerCase();
    return students.filter(s => {
      if (
        activeSectionFilter !== 'All' &&
        s.section.trim().toLowerCase() !== sectionLower
      ) {
        return false;
      }
      if (!query) {
        return true;
      }
      return (
        s.name.toLowerCase().includes(query) ||
        s.id.toLowerCase().includes(query) ||
        s.section.toLowerCase().includes(query)
      );
    });
  }, [students, activeSectionFilter, searchQuery]);

  const lazyStudents = useLazyList(
    filteredStudents,
    15,
    `${activeSectionFilter}|${searchQuery.trim()}`,
  );

  const closeAddModal = () => {
    setAddModalOpen(false);
    setPickedFile(null);
    setImportError(null);
  };

  const handlePickSpreadsheet = async () => {
    setPickingFile(true);
    setImportError(null);
    try {
      const result = await container.filePickerEngine.pickSpreadsheet();
      if (!result) {
        if (!container.filePickerEngine.isNativeAvailable()) {
          showToast('Android picker only');
        }
        return;
      }
      if (result.rows.length === 0) {
        setPickedFile(null);
        setImportError(
          `No student rows were detected in "${result.fileName}". Include at least a Full Name column (optional ID and Section columns).`,
        );
        showToast('No students found in file');
        return;
      }
      setPickedFile(result);
      showToast(`Loaded ${result.rows.length} rows`);
    } catch (err: unknown) {
      const message = extractImportErrorMessage(err);
      setPickedFile(null);
      setImportError(message);
      showToast('Unsupported document type');
    } finally {
      setPickingFile(false);
    }
  };

  const handleAddOrImport = () => {
    if (addMode === 'single') {
      if (!newName.trim()) {
        showToast('Enter student name');
        return;
      }
      if (newStudentId.trim() && rosterService.isStudentIdTaken(newStudentId)) {
        showToast('Student ID already used');
        return;
      }
      const created = rosterService.addStudent(
        newName,
        newSection,
        newStudentId.trim() || undefined,
      );
      setNewName('');
      setNewStudentId('');
      closeAddModal();
      showToast(`Added ${created.name}`);
      return;
    }

    if (pickedFile) {
      const summary = rosterService.importParsedStudents(
        pickedFile.rows,
        newSection,
        teacher.name,
      );
      closeAddModal();
      if (summary.addedCount === 0) {
        showToast(
          summary.skippedDuplicates > 0
            ? 'All rows already exist'
            : 'None imported',
        );
        return;
      }
      const details: string[] = [];
      if (summary.skippedDuplicates > 0) {
        details.push(`${summary.skippedDuplicates} skipped`);
      }
      if (summary.createdSections > 0) {
        details.push(`${summary.createdSections} new section`);
      }
      showToast(`Imported ${summary.addedCount} students`);
      profileService.pushAlert({
        title: `Imported ${summary.addedCount} students from ${pickedFile.fileName}`,
        detail: details.length
          ? details.join(' · ')
          : `Added to offline roster under ${newSection}.`,
        category: 'roster',
        targetRoute: 'Students',
      });
      return;
    }

    const count = rosterService.importStudentsFromCsv(csvDraft, newSection);
    if (count === 0) {
      showToast('Pick a file or paste rows');
      return;
    }
    closeAddModal();
    showToast(`Imported ${count} students`);
  };

  const openEdit = useCallback((student: StudentRecordView) => {
    setEditingStudent(student);
    setEditStudentId(student.id);
    setEditName(student.name);
    setEditSection(student.section);
  }, []);

  const handleSaveEdit = () => {
    if (!editingStudent) {
      return;
    }
    if (
      editStudentId.trim() &&
      rosterService.isStudentIdTaken(editStudentId, editingStudent.id)
    ) {
      showToast(`Student ID "${editStudentId.trim()}" is already used`);
      return;
    }
    rosterService.updateStudentRecord(
      editingStudent.id,
      editName,
      editSection,
      editStudentId.trim() || undefined,
    );
    setEditingStudent(null);
    showToast('Updated student record');
  };

  const handleDeleteStudent = () => {
    if (!editingStudent) {
      return;
    }
    const name = editingStudent.name;
    rosterService.deleteStudent(editingStudent.id);
    setEditingStudent(null);
    showToast(`Archived ${name}`);
  };

  const importButtonLabel =
    addMode === 'single'
      ? 'Save student'
      : pickedFile
      ? `Import ${pickedFile.rows.length} students`
      : 'Import pasted list';

  const renderItem = useCallback(
    ({item}: ListRenderItemInfo<StudentRecordView>) => (
      <StudentRosterRow student={item} onEdit={openEdit} />
    ),
    [openEdit],
  );

  const keyExtractor = useCallback((item: StudentRecordView) => item.id, []);

  const openAddModal = useCallback(() => {
    setAddMode('single');
    setNewName('');
    setNewStudentId('');
    setNewSection(sectionLabels[0] ?? '');
    setCsvDraft('');
    setPickedFile(null);
    setImportError(null);
    setAddModalOpen(true);
  }, [sectionLabels]);

  return (
    <ScreenLayout activeTab="profile" scrollable={false}>
      <FlatList
        data={lazyStudents.visibleItems}
        renderItem={renderItem}
        keyExtractor={keyExtractor}
        onEndReached={lazyStudents.loadMore}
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
            hasMore={lazyStudents.hasMore}
            visibleCount={lazyStudents.visibleCount}
            totalCount={lazyStudents.totalCount}
          />
        }
        ListHeaderComponent={
          <View>
            <BackHeader onBack={() => navigation.navigate(RootRoute.Profile)} />

            <View style={styles.headerRow}>
              <DisplayHeading lightText="Student" boldText="roster" />
              <PillButton
                label="+ Add / Excel"
                variant="dark"
                compact
                onPress={openAddModal}
              />
            </View>

            {students.length > 0 ? (
              <View style={styles.searchBox}>
                <SearchIcon size={15} color={Colors.inkMuted} />
                <TextInput
                  value={searchQuery}
                  onChangeText={setSearchQuery}
                  placeholder="Search student name, ID, or section..."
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
            ) : null}

            <FilterPills
              size="sm"
              options={filterOptions}
              value={activeSectionFilter}
              onChange={setSectionFilter}
              style={styles.filterPills}
            />

            {students.length > 0 ? (
              <Text style={styles.countMeta}>
                Showing {filteredStudents.length} of {students.length}{' '}
                {students.length === 1 ? 'student' : 'students'}
              </Text>
            ) : null}
          </View>
        }
        ListEmptyComponent={
          <View style={styles.emptyBox}>
            <OwlMascot pose="empty" size={104} />
            <Text style={styles.emptyTitle}>
              {searchQuery.trim()
                ? 'No matching students'
                : 'No students yet'}
            </Text>
            <Text style={styles.emptySub}>
              {searchQuery.trim()
                ? 'Try a different name, ID, or switch the section filter.'
                : 'Add students manually or import a saved Excel (.xlsx) / CSV class list.'}
            </Text>
            {!searchQuery.trim() ? (
              <PillButton
                label="+ Add / Excel"
                variant="dark"
                compact
                onPress={openAddModal}
              />
            ) : null}
          </View>
        }
      />

      {/* Minimalist Add Manual / Import Excel (.xlsx / .csv) Modal */}
      <FormModal
        visible={addModalOpen}
        title="Add students"
        subtitle="Add manually or import a saved Excel (.xlsx) / CSV class list offline"
        onClose={closeAddModal}
        footer={
          <View style={styles.modalActions}>
            <PillButton
              label="Cancel"
              variant="muted"
              style={styles.flex}
              onPress={closeAddModal}
            />
            <PillButton
              label={importButtonLabel}
              variant="dark"
              style={styles.flex}
              onPress={handleAddOrImport}
            />
          </View>
        }>
        <SegmentedControl
          compact
          value={addMode}
          onChange={mode => {
            setAddMode(mode);
            setImportError(null);
            if (mode === 'single') {
              setPickedFile(null);
            }
          }}
          options={[
            {label: 'Single student', value: 'single'},
            {label: 'Excel / CSV', value: 'excel'},
          ]}
        />

        {addMode === 'single' ? (
          <>
            <MinimalField
              label="Full name"
              value={newName}
              onChangeText={setNewName}
              placeholder="e.g. Marco Santos"
            />
            <MinimalField
              label="Student ID / LRN (optional)"
              value={newStudentId}
              onChangeText={setNewStudentId}
              placeholder="e.g. 2026-0007 (auto if blank)"
              autoCapitalize="characters"
            />
            <View style={styles.group}>
              <Text style={styles.microLabel}>CLASS &amp; SECTION</Text>
              <FilterPills
                size="sm"
                value={newSection}
                onChange={setNewSection}
                options={sectionLabels.map(s => ({label: s, value: s}))}
              />
            </View>
          </>
        ) : (
          <View style={styles.excelSection}>
            <PillButton
              label={
                pickingFile
                  ? 'Reading spreadsheet...'
                  : 'Pick Excel / CSV file (.xlsx, .csv)'
              }
              variant="lime"
              onPress={handlePickSpreadsheet}
            />

            {importError ? (
              <View style={styles.errorBanner}>
                <Text style={styles.errorBannerTitle}>
                  Unsupported or invalid document
                </Text>
                <Text style={styles.errorBannerBody}>{importError}</Text>
              </View>
            ) : null}

            {pickedFile ? (
              <View style={styles.previewCard}>
                <View style={styles.previewTop}>
                  <View style={styles.flex}>
                    <Text style={styles.previewTitle} numberOfLines={1}>
                      {pickedFile.fileName}
                    </Text>
                    <Text style={styles.previewMeta}>
                      .{pickedFile.fileType.toUpperCase()} ·{' '}
                      {pickedFile.rows.length} students detected
                    </Text>
                  </View>
                  <Pressable onPress={() => setPickedFile(null)} hitSlop={8}>
                    <Text style={styles.clearLink}>Clear</Text>
                  </Pressable>
                </View>

                <View style={styles.previewRows}>
                  {pickedFile.rows.slice(0, 4).map((row, idx) => (
                    <View
                      key={`${row.studentId || row.name}-${idx}`}
                      style={styles.previewRow}>
                      <Text style={styles.previewRowName} numberOfLines={1}>
                        {row.name}
                      </Text>
                      <Text style={styles.previewRowMeta} numberOfLines={1}>
                        {row.section || newSection}
                      </Text>
                    </View>
                  ))}
                  {pickedFile.rows.length > 4 ? (
                    <Text style={styles.previewMore}>
                      +{pickedFile.rows.length - 4} more students ready to
                      import
                    </Text>
                  ) : null}
                </View>

                <Text style={styles.previewNote}>
                  Duplicate IDs/names are skipped automatically. Missing
                  sections are created for you.
                </Text>
              </View>
            ) : (
              <MinimalField
                variant="soft"
                label="Or paste CSV lines (Full Name, Section)"
                value={csvDraft}
                onChangeText={setCsvDraft}
                placeholder={CSV_EXAMPLE_PLACEHOLDER}
                multiline
                style={styles.csvArea}
              />
            )}

            <View style={styles.group}>
              <Text style={styles.microLabel}>
                DEFAULT SECTION (IF COLUMN IS EMPTY)
              </Text>
              <FilterPills
                size="sm"
                value={newSection}
                onChange={setNewSection}
                options={sectionLabels.map(s => ({label: s, value: s}))}
              />
            </View>
          </View>
        )}
      </FormModal>

      {/* Minimalist Edit Student Modal */}
      <FormModal
        visible={editingStudent !== null}
        title="Edit student"
        subtitle={editingStudent?.id}
        onClose={() => setEditingStudent(null)}
        footer={
          <View style={styles.modalActions}>
            <PillButton
              label="Archive"
              variant="muted"
              onPress={handleDeleteStudent}
            />
            <PillButton
              label="Save changes"
              variant="dark"
              style={styles.flex}
              onPress={handleSaveEdit}
            />
          </View>
        }>
        <MinimalField
          label="Full name"
          value={editName}
          onChangeText={setEditName}
          placeholder="e.g. Marco Santos"
        />

        <MinimalField
          label="Student ID / LRN"
          value={editStudentId}
          onChangeText={setEditStudentId}
          placeholder="e.g. 2026-0001"
          autoCapitalize="characters"
        />

        <View style={styles.group}>
          <Text style={styles.microLabel}>CLASS &amp; SECTION</Text>
          <FilterPills
            size="sm"
            value={editSection}
            onChange={setEditSection}
            options={sectionLabels.map(s => ({label: s, value: s}))}
          />
        </View>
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
    marginBottom: 10,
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
  filterPills: {
    marginBottom: 10,
  },
  countMeta: {
    fontSize: 11.5,
    fontWeight: '600',
    color: Colors.inkMuted,
    marginBottom: 4,
    paddingHorizontal: 2,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    paddingVertical: 14,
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
  name: {
    fontSize: 14,
    fontWeight: '700',
    color: Colors.inkPrimary,
  },
  meta: {
    fontSize: 12,
    color: Colors.inkMuted,
  },
  editPill: {
    flexShrink: 0,
    backgroundColor: Colors.surfaceMuted,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: Radii.pill,
  },
  editText: {
    fontSize: 11.5,
    fontWeight: '600',
    color: Colors.inkPrimary,
  },
  group: {
    gap: 8,
  },
  microLabel: {
    fontSize: 10,
    fontWeight: '600',
    letterSpacing: 0.7,
    color: Colors.inkSubtle,
  },
  excelSection: {
    gap: 12,
  },
  errorBanner: {
    backgroundColor: '#FDE8E0',
    borderRadius: Radii.md,
    borderWidth: 1,
    borderColor: '#F6B8A2',
    paddingHorizontal: 12,
    paddingVertical: 10,
    gap: 3,
  },
  errorBannerTitle: {
    fontSize: 12,
    fontWeight: '700',
    color: Colors.coralDeep,
  },
  errorBannerBody: {
    fontSize: 11.5,
    lineHeight: 16,
    color: Colors.inkPrimary,
  },
  previewCard: {
    backgroundColor: Colors.canvasLight,
    borderRadius: Radii.md,
    padding: 12,
    gap: 10,
  },
  previewTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  previewTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: Colors.inkPrimary,
  },
  previewMeta: {
    fontSize: 11,
    color: Colors.limeDeep,
    fontWeight: '600',
    marginTop: 1,
  },
  clearLink: {
    fontSize: 11,
    fontWeight: '600',
    color: Colors.inkMuted,
  },
  previewRows: {
    gap: 4,
    borderTopWidth: 1,
    borderTopColor: Colors.hairlineLight,
    paddingTop: 8,
  },
  previewRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  previewRowName: {
    fontSize: 12,
    fontWeight: '600',
    color: Colors.inkPrimary,
    flex: 1,
  },
  previewRowMeta: {
    fontSize: 11,
    color: Colors.inkMuted,
  },
  previewMore: {
    fontSize: 11,
    color: Colors.purpleDeep,
    fontWeight: '600',
    marginTop: 2,
  },
  previewNote: {
    fontSize: 11,
    lineHeight: 15,
    color: Colors.inkMuted,
  },
  csvArea: {
    minHeight: 98,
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
