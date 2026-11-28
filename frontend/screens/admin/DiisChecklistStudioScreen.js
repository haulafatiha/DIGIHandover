import React, { useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  TextInput,
  Modal,
  ActivityIndicator,
  Dimensions,
  Platform,
  Switch
} from 'react-native';
import tw from 'twrnc';
import { SafeAreaView } from 'react-native-safe-area-context';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Ionicons, Feather } from '@expo/vector-icons';
import Toast from 'react-native-toast-message';
import WebSidebar from '../../components/WebSidebar';
import WebNavbar from '../../components/WebNavbar';
import { useRoleGuard } from '../../hooks/useRoleGuard';
import { useSubpageBackHandler } from '../../hooks/useSubpageBackHandler';
import { handleLogoutAndReset } from '../../utils/authHelper';
import {
  fetchCategories,
  createCategory,
  fetchChecklistVersions,
  fetchChecklistVersionDetail,
  createDraftFromVersion,
  publishChecklistVersion,
  createItemInDraft,
  deleteItemInDraft,
  createCriterion,
  deleteCriterion,
  createPhotoRequirement,
  deletePhotoRequirement,
  generateSmartChecklistDraft
} from '../../utils/diisService';

export default function DiisChecklistStudioScreen({ navigation }) {
  useRoleGuard(['SUPER_ADMIN', 'ADMIN']);
  const [user, setUser] = useState(null);
  const [screenWidth, setScreenWidth] = useState(Dimensions.get('window').width);
  const isLargeScreen = screenWidth > 768;

  const [loading, setLoading] = useState(true);
  const [versions, setVersions] = useState([]);
  const [selectedVersion, setSelectedVersion] = useState(null);
  const [categories, setCategories] = useState([]);
  const [selectedItem, setSelectedItem] = useState(null);

  // Modals
  const [showItemModal, setShowItemModal] = useState(false);
  const [showRuleModal, setShowRuleModal] = useState(false);
  const [showPhotoModal, setShowPhotoModal] = useState(false);
  const [showSmartModal, setShowSmartModal] = useState(false);
  const [showCatModal, setShowCatModal] = useState(false);

  // Form states: New Item
  const [itemName, setItemName] = useState('');
  const [itemCat, setItemCat] = useState('A');
  const [itemSev, setItemSev] = useState('Major');
  const [itemAppliesTo, setItemAppliesTo] = useState('ALL');
  const [itemVehicleType, setItemVehicleType] = useState('');
  const [itemInstruction, setItemInstruction] = useState('');
  const [itemAiEnabled, setItemAiEnabled] = useState(true);
  const [itemMaxRetries, setItemMaxRetries] = useState('3');

  // Form states: New AI Criterion
  const [critName, setCritName] = useState('');
  const [critType, setCritType] = useState('VISUAL');
  const [critPhotoInstr, setCritPhotoInstr] = useState('');
  const [critObjects, setCritObjects] = useState('');
  const [critParts, setCritParts] = useState('');
  const [critThreshold, setCritThreshold] = useState('0.75');
  const [critMatchField, setCritMatchField] = useState('');

  // Form states: Photo Req
  const [prLabel, setPrLabel] = useState('');
  const [prAngle, setPrAngle] = useState('');
  const [prInstr, setPrInstr] = useState('');
  const [prMin, setPrMin] = useState('1');
  const [prMax, setPrMax] = useState('1');
  const [prCameraOnly, setPrCameraOnly] = useState(true);

  // Form states: Smart Generator
  const [smartPrompt, setSmartPrompt] = useState('');
  const [smartGenerating, setSmartGenerating] = useState(false);

  // Form states: Category
  const [catCode, setCatCode] = useState('');
  const [catName, setCatName] = useState('');
  const [catAffectsVeh, setCatAffectsVeh] = useState(true);

  useEffect(() => {
    const sub = Dimensions.addEventListener('change', ({ window }) => setScreenWidth(window.width));
    AsyncStorage.getItem('user').then(s => s && setUser(JSON.parse(s)));
    return () => sub?.remove();
  }, []);

  useSubpageBackHandler({
    navigation,
    user,
    modals: [
      { isOpen: showItemModal, close: () => setShowItemModal(false) },
      { isOpen: showRuleModal, close: () => setShowRuleModal(false) },
      { isOpen: showPhotoModal, close: () => setShowPhotoModal(false) },
      { isOpen: showSmartModal, close: () => setShowSmartModal(false) },
      { isOpen: showCatModal, close: () => setShowCatModal(false) }
    ]
  });

  const loadData = useCallback(async (targetVersionId = null) => {
    try {
      setLoading(true);
      const [versList, catsList] = await Promise.all([
        fetchChecklistVersions(),
        fetchCategories()
      ]);
      setVersions(versList);
      setCategories(catsList);

      const pickId = targetVersionId || selectedVersion?.id || versList.find(v => v.status === 'DRAFT')?.id || versList[0]?.id;
      if (pickId) {
        const detail = await fetchChecklistVersionDetail(pickId);
        setSelectedVersion(detail);
        if (selectedItem) {
          const updatedItem = detail.items?.find(i => i.id === selectedItem.id) || null;
          setSelectedItem(updatedItem);
        }
      }
    } catch (err) {
      Toast.show({ type: 'error', text1: 'Gagal Memuat DIIS Studio', text2: err?.response?.data?.error || err.message });
    } finally {
      setLoading(false);
    }
  }, [selectedVersion?.id, selectedItem]);

  useEffect(() => {
    loadData();
  }, []);

  const isDraft = selectedVersion?.status === 'DRAFT';

  const handleCreateDraft = async () => {
    if (!selectedVersion) return;
    try {
      const draft = await createDraftFromVersion(selectedVersion.id);
      Toast.show({ type: 'success', text1: 'Draft Dibuat', text2: `Versi v${draft.versionNumber} siap diedit.` });
      await loadData(draft.id);
    } catch (err) {
      Toast.show({ type: 'error', text1: 'Gagal', text2: err?.response?.data?.error || err.message });
    }
  };

  const handlePublishDraft = async () => {
    if (!isDraft) return;
    try {
      const pub = await publishChecklistVersion(selectedVersion.id);
      Toast.show({ type: 'success', text1: 'Versi Diterbitkan', text2: `Versi v${pub.versionNumber} kini aktif untuk inspeksi baru.` });
      await loadData(pub.id);
    } catch (err) {
      Toast.show({ type: 'error', text1: 'Gagal Publish', text2: err?.response?.data?.error || err.message });
    }
  };

  const handleSaveItem = async () => {
    if (!isDraft || !itemName.trim()) return;
    try {
      await createItemInDraft(selectedVersion.id, {
        name: itemName.trim(),
        category: itemCat,
        severity: itemCat === 'B' ? '-' : itemSev,
        appliesToType: itemAppliesTo,
        vehicleType: itemVehicleType.trim() || null,
        instruction: itemInstruction.trim() || null,
        aiValidationEnabled: itemAiEnabled,
        maxRetries: parseInt(itemMaxRetries, 10) || 3
      });
      setShowItemModal(false);
      setItemName('');
      setItemInstruction('');
      Toast.show({ type: 'success', text1: 'Item Ditambahkan' });
      await loadData(selectedVersion.id);
    } catch (err) {
      Toast.show({ type: 'error', text1: 'Gagal', text2: err?.response?.data?.error || err.message });
    }
  };

  const handleSaveCriterion = async () => {
    if (!isDraft || !selectedItem || !critName.trim()) return;
    try {
      await createCriterion(selectedItem.id, {
        name: critName.trim(),
        validationType: critType,
        photoInstruction: critPhotoInstr.trim() || null,
        requiredObjects: critObjects.split(',').map(s => s.trim()).filter(Boolean),
        requiredVisibleParts: critParts.split(',').map(s => s.trim()).filter(Boolean),
        confidenceThreshold: parseFloat(critThreshold) || 0.75,
        matchField: critMatchField.trim() || null
      });
      setShowRuleModal(false);
      setCritName('');
      setCritPhotoInstr('');
      setCritObjects('');
      setCritParts('');
      Toast.show({ type: 'success', text1: 'Kriteria AI Disimpan' });
      await loadData(selectedVersion.id);
    } catch (err) {
      Toast.show({ type: 'error', text1: 'Gagal', text2: err?.response?.data?.error || err.message });
    }
  };

  const handleSavePhotoReq = async () => {
    if (!isDraft || !selectedItem || !prLabel.trim()) return;
    try {
      await createPhotoRequirement(selectedItem.id, {
        label: prLabel.trim(),
        requiredAngle: prAngle.trim() || 'Tampak Jelas',
        instruction: prInstr.trim() || null,
        minPhotos: parseInt(prMin, 10) || 1,
        maxPhotos: parseInt(prMax, 10) || 1,
        cameraOnly: prCameraOnly,
        isRequired: true
      });
      setShowPhotoModal(false);
      setPrLabel('');
      setPrAngle('');
      setPrInstr('');
      Toast.show({ type: 'success', text1: 'Persyaratan Foto Ditambahkan' });
      await loadData(selectedVersion.id);
    } catch (err) {
      Toast.show({ type: 'error', text1: 'Gagal', text2: err?.response?.data?.error || err.message });
    }
  };

  const handleRunSmartGenerator = async () => {
    if (!isDraft || !smartPrompt.trim()) return;
    setSmartGenerating(true);
    try {
      await generateSmartChecklistDraft({
        prompt: smartPrompt.trim(),
        category: 'A',
        severity: 'Major',
        versionId: selectedVersion.id,
        saveAsDraft: true
      });
      setShowSmartModal(false);
      setSmartPrompt('');
      Toast.show({ type: 'success', text1: 'Draft AI Berhasil Dibuat', text2: 'Periksa kriteria sebelum menerbitkan versi.' });
      await loadData(selectedVersion.id);
    } catch (err) {
      Toast.show({ type: 'error', text1: 'Smart Generator Gagal', text2: err?.response?.data?.error || err.message });
    } finally {
      setSmartGenerating(false);
    }
  };

  const handleAddCategory = async () => {
    if (!catCode.trim() || !catName.trim()) return;
    try {
      await createCategory({ code: catCode.trim().toUpperCase(), name: catName.trim(), affectsVehicleStatus: catAffectsVeh });
      setShowCatModal(false);
      setCatCode('');
      setCatName('');
      Toast.show({ type: 'success', text1: 'Kategori Disimpan' });
      await loadData(selectedVersion?.id);
    } catch (err) {
      Toast.show({ type: 'error', text1: 'Gagal', text2: err?.response?.data?.error || err.message });
    }
  };

  return (
    <View style={tw`flex-1 bg-[#F4F7FA]`}>
      <SafeAreaView style={tw`flex-1 ${isLargeScreen ? 'flex-row' : 'flex-col'}`}>
        {isLargeScreen && (
          <WebSidebar
            user={user}
            activeMenu="Checklist"
            navigation={navigation}
            handleLogout={() => handleLogoutAndReset(navigation)}
          />
        )}

        <View style={[tw`flex-1`, Platform.OS === 'web' ? { height: '100vh', overflow: 'hidden' } : {}]}>
          <WebNavbar
            user={user}
            title="DIIS Rule & Versioning Studio"
            subtitle="Kelola versi checklist, persyaratan foto, dan kriteria validasi AI dinamis"
            navigation={navigation}
            showBack={true}
            onBack={() => navigation.goBack()}
          />

          {loading ? (
            <View style={tw`flex-1 items-center justify-center`}>
              <ActivityIndicator size="large" color="#0055A5" />
            </View>
          ) : (
            <ScrollView contentContainerStyle={tw`p-5 pb-16`}>
              {/* Version Selector Bar */}
              <View style={tw`bg-white rounded-2xl p-4 border border-gray-100 shadow-sm mb-4`}>
                <View style={tw`flex-row flex-wrap justify-between items-center gap-2 mb-3`}>
                  <Text style={tw`text-gray-800 font-extrabold text-sm`}>Versi Standar Checklist</Text>
                  <View style={tw`flex-row gap-2`}>
                    <TouchableOpacity onPress={() => setShowCatModal(true)} style={tw`bg-slate-100 px-3 py-2 rounded-xl`}>
                      <Text style={tw`text-slate-700 font-bold text-xs`}>+ Kategori</Text>
                    </TouchableOpacity>
                    {!isDraft ? (
                      <TouchableOpacity onPress={handleCreateDraft} style={tw`bg-[#0055A5] px-3 py-2 rounded-xl`}>
                        <Text style={tw`text-white font-bold text-xs`}>Buat Draft Baru</Text>
                      </TouchableOpacity>
                    ) : (
                      <TouchableOpacity onPress={handlePublishDraft} style={tw`bg-[#00A651] px-3 py-2 rounded-xl`}>
                        <Text style={tw`text-white font-bold text-xs`}>Terbitkan (Publish) v{selectedVersion?.versionNumber}</Text>
                      </TouchableOpacity>
                    )}
                  </View>
                </View>

                <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                  {versions.map(v => {
                    const active = v.id === selectedVersion?.id;
                    return (
                      <TouchableOpacity
                        key={v.id}
                        onPress={() => loadData(v.id)}
                        style={tw`mr-2 px-3.5 py-2 rounded-xl border ${active ? 'bg-[#0055A5] border-[#0055A5]' : 'bg-gray-50 border-gray-200'}`}
                      >
                        <Text style={tw`font-extrabold text-xs ${active ? 'text-white' : 'text-gray-700'}`}>
                          v{v.versionNumber} • {v.status}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </ScrollView>

                {!isDraft && selectedVersion && (
                  <View style={tw`mt-3 bg-amber-50 border border-amber-200 rounded-xl p-2.5 flex-row items-center`}>
                    <Ionicons name="lock-closed" size={14} color="#B45309" style={tw`mr-2`} />
                    <Text style={tw`text-amber-800 text-xs flex-1`}>
                      Versi {selectedVersion.status} bersifat immutable agar histori handover lama tetap sah. Klik "Buat Draft Baru" untuk mengubah aturan.
                    </Text>
                  </View>
                )}
              </View>

              {/* Draft Actions */}
              {isDraft && (
                <View style={tw`flex-row flex-wrap gap-2 mb-4`}>
                  <TouchableOpacity onPress={() => setShowItemModal(true)} style={tw`bg-[#0055A5] px-4 py-2.5 rounded-xl flex-row items-center`}>
                    <Ionicons name="add-circle-outline" size={16} color="white" style={tw`mr-1.5`} />
                    <Text style={tw`text-white font-bold text-xs`}>Tambah Item Checklist</Text>
                  </TouchableOpacity>
                  <TouchableOpacity onPress={() => setShowSmartModal(true)} style={tw`bg-purple-600 px-4 py-2.5 rounded-xl flex-row items-center`}>
                    <Ionicons name="sparkles" size={16} color="white" style={tw`mr-1.5`} />
                    <Text style={tw`text-white font-bold text-xs`}>Smart Checklist Generator (AI)</Text>
                  </TouchableOpacity>
                </View>
              )}

              {/* Items List */}
              {(selectedVersion?.items || []).map(item => {
                const isSel = selectedItem?.id === item.id;
                return (
                  <View key={item.id} style={tw`bg-white rounded-2xl p-4 mb-3 border ${isSel ? 'border-[#0055A5]' : 'border-gray-100'} shadow-sm`}>
                    <TouchableOpacity onPress={() => setSelectedItem(isSel ? null : item)} style={tw`flex-row justify-between items-center`}>
                      <View style={tw`flex-1 pr-3`}>
                        <View style={tw`flex-row flex-wrap gap-1.5 mb-1`}>
                          <View style={tw`bg-blue-100 px-2 py-0.5 rounded`}>
                            <Text style={tw`text-blue-800 text-[10px] font-black`}>KAT {item.category}</Text>
                          </View>
                          <View style={tw`bg-slate-100 px-2 py-0.5 rounded`}>
                            <Text style={tw`text-slate-700 text-[10px] font-bold`}>{item.itemKind}</Text>
                          </View>
                          {item.aiValidationEnabled && (
                            <View style={tw`bg-purple-100 px-2 py-0.5 rounded`}>
                              <Text style={tw`text-purple-800 text-[10px] font-black`}>AI VISION AKTIF</Text>
                            </View>
                          )}
                        </View>
                        <Text style={tw`text-gray-800 font-bold text-sm`}>{item.name}</Text>
                        <Text style={tw`text-gray-500 text-xs mt-0.5`}>
                          Foto: {(item.photoRequirements || []).length} aturan • Kriteria AI: {(item.criteria || []).length} aturan • Berlaku: {item.appliesToType}
                        </Text>
                      </View>
                      <View style={tw`flex-row items-center gap-2`}>
                        {isDraft && (
                          <TouchableOpacity
                            onPress={async () => {
                              await deleteItemInDraft(item.id);
                              loadData(selectedVersion.id);
                            }}
                            style={tw`p-2 bg-red-50 rounded-lg`}
                          >
                            <Feather name="trash-2" size={16} color="#ED1C24" />
                          </TouchableOpacity>
                        )}
                        <Ionicons name={isSel ? 'chevron-up' : 'chevron-down'} size={18} color="#64748B" />
                      </View>
                    </TouchableOpacity>

                    {isSel && (
                      <View style={tw`mt-3 pt-3 border-t border-gray-100`}>
                        <Text style={tw`text-gray-600 text-xs mb-2`}>Instruksi: {item.instruction || '-'}</Text>

                        {/* Photo Requirements */}
                        <View style={tw`flex-row justify-between items-center mb-1.5 mt-2`}>
                          <Text style={tw`text-gray-800 font-bold text-xs uppercase`}>Persyaratan Foto ({(item.photoRequirements || []).length})</Text>
                          {isDraft && (
                            <TouchableOpacity onPress={() => setShowPhotoModal(true)} style={tw`bg-blue-50 px-2.5 py-1 rounded-lg`}>
                              <Text style={tw`text-[#0055A5] font-bold text-[11px]`}>+ Tambah Foto Wajib</Text>
                            </TouchableOpacity>
                          )}
                        </View>
                        {(item.photoRequirements || []).map(pr => (
                          <View key={pr.id} style={tw`bg-slate-50 p-2.5 rounded-xl mb-1.5 flex-row justify-between items-center`}>
                            <View style={tw`flex-1`}>
                              <Text style={tw`text-gray-800 font-bold text-xs`}>{pr.label} (Sudut: {pr.requiredAngle || '-'})</Text>
                              <Text style={tw`text-gray-500 text-[11px]`}>Jumlah: {pr.minPhotos}-{pr.maxPhotos} • {pr.cameraOnly ? 'Camera-Only' : 'Bebas'}</Text>
                            </View>
                            {isDraft && (
                              <TouchableOpacity onPress={async () => { await deletePhotoRequirement(pr.id); loadData(selectedVersion.id); }}>
                                <Feather name="x-circle" size={16} color="#EF4444" />
                              </TouchableOpacity>
                            )}
                          </View>
                        ))}

                        {/* Criteria AI */}
                        <View style={tw`flex-row justify-between items-center mb-1.5 mt-3`}>
                          <Text style={tw`text-gray-800 font-bold text-xs uppercase`}>Kriteria AI Rule Builder ({(item.criteria || []).length})</Text>
                          {isDraft && (
                            <TouchableOpacity onPress={() => setShowRuleModal(true)} style={tw`bg-purple-50 px-2.5 py-1 rounded-lg`}>
                              <Text style={tw`text-purple-700 font-bold text-[11px]`}>+ Tambah Kriteria AI</Text>
                            </TouchableOpacity>
                          )}
                        </View>
                        {(item.criteria || []).map(cr => (
                          <View key={cr.id} style={tw`bg-purple-50/50 border border-purple-100 p-2.5 rounded-xl mb-1.5 flex-row justify-between items-center`}>
                            <View style={tw`flex-1`}>
                              <Text style={tw`text-gray-800 font-bold text-xs`}>{cr.name} [{cr.validationType}]</Text>
                              <Text style={tw`text-gray-600 text-[11px]`}>
                                Threshold: {Math.round((cr.confidenceThreshold || 0.75) * 100)}% • {cr.isRequired ? 'Wajib' : 'Opsional'}
                              </Text>
                            </View>
                            {isDraft && (
                              <TouchableOpacity onPress={async () => { await deleteCriterion(cr.id); loadData(selectedVersion.id); }}>
                                <Feather name="trash" size={15} color="#EF4444" />
                              </TouchableOpacity>
                            )}
                          </View>
                        ))}
                      </View>
                    )}
                  </View>
                );
              })}
            </ScrollView>
          )}
        </View>
      </SafeAreaView>

      {/* Modal Tambah Item */}
      <Modal visible={showItemModal} transparent animationType="fade">
        <View style={tw`flex-1 bg-black/50 justify-center items-center p-4`}>
          <View style={tw`bg-white rounded-3xl p-5 w-full max-w-md`}>
            <Text style={tw`font-extrabold text-base text-gray-800 mb-3`}>Tambah Item Checklist (Draft)</Text>
            <TextInput placeholder="Nama item (misal: Kondisi Segel Tangki)" value={itemName} onChangeText={setItemName} style={tw`border border-gray-200 rounded-xl p-3 mb-2.5 text-sm`} />
            <Text style={tw`text-xs font-bold text-gray-600 mb-1`}>Kategori:</Text>
            <ScrollView horizontal style={tw`mb-2.5`}>
              {categories.map(c => (
                <TouchableOpacity key={c.code} onPress={() => setItemCat(c.code)} style={tw`mr-2 px-3 py-1.5 rounded-lg ${itemCat === c.code ? 'bg-[#0055A5]' : 'bg-gray-100'}`}>
                  <Text style={tw`text-xs font-bold ${itemCat === c.code ? 'text-white' : 'text-gray-700'}`}>{c.code}</Text>
                </TouchableOpacity>
              ))}
            </ScrollView>
            <TextInput placeholder="Instruksi pemeriksaan untuk AMT" value={itemInstruction} onChangeText={setItemInstruction} style={tw`border border-gray-200 rounded-xl p-3 mb-2.5 text-sm`} multiline />
            <TextInput placeholder="Jenis kendaraan opsional (misal: Tangki 16KL)" value={itemVehicleType} onChangeText={setItemVehicleType} style={tw`border border-gray-200 rounded-xl p-3 mb-2.5 text-sm`} />
            <View style={tw`flex-row justify-between items-center mb-3`}>
              <Text style={tw`text-xs font-bold text-gray-700`}>Aktifkan Validasi AI Vision</Text>
              <Switch value={itemAiEnabled} onValueChange={setItemAiEnabled} />
            </View>
            <View style={tw`flex-row gap-2`}>
              <TouchableOpacity onPress={() => setShowItemModal(false)} style={tw`flex-1 bg-gray-100 py-3 rounded-xl items-center`}><Text style={tw`font-bold text-gray-600 text-xs`}>Batal</Text></TouchableOpacity>
              <TouchableOpacity onPress={handleSaveItem} style={tw`flex-1 bg-[#0055A5] py-3 rounded-xl items-center`}><Text style={tw`font-bold text-white text-xs`}>Simpan Item</Text></TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* Modal Tambah Kriteria AI */}
      <Modal visible={showRuleModal} transparent animationType="fade">
        <View style={tw`flex-1 bg-black/50 justify-center items-center p-4`}>
          <View style={tw`bg-white rounded-3xl p-5 w-full max-w-md`}>
            <Text style={tw`font-extrabold text-base text-gray-800 mb-3`}>AI Rule Builder — Tambah Kriteria</Text>
            <TextInput placeholder="Nama kriteria (misal: Nomor Segel Terlihat Jelas)" value={critName} onChangeText={setCritName} style={tw`border border-gray-200 rounded-xl p-3 mb-2 text-sm`} />
            <View style={tw`flex-row flex-wrap gap-1.5 mb-2.5`}>
              {['VISUAL', 'OCR', 'DATABASE_MATCH', 'MEASUREMENT'].map(t => (
                <TouchableOpacity key={t} onPress={() => setCritType(t)} style={tw`px-2.5 py-1.5 rounded-lg ${critType === t ? 'bg-purple-600' : 'bg-gray-100'}`}>
                  <Text style={tw`text-[11px] font-bold ${critType === t ? 'text-white' : 'text-gray-700'}`}>{t}</Text>
                </TouchableOpacity>
              ))}
            </View>
            <TextInput placeholder="Instruksi pengambilan foto untuk AI" value={critPhotoInstr} onChangeText={setCritPhotoInstr} style={tw`border border-gray-200 rounded-xl p-3 mb-2 text-sm`} />
            <TextInput placeholder="Objek wajib (pisahkan koma, misal: segel, gembok)" value={critObjects} onChangeText={setCritObjects} style={tw`border border-gray-200 rounded-xl p-3 mb-2 text-sm`} />
            <TextInput placeholder="Bagian wajib terlihat (pisahkan koma)" value={critParts} onChangeText={setCritParts} style={tw`border border-gray-200 rounded-xl p-3 mb-2 text-sm`} />
            <TextInput placeholder="Field pencocokan DB (opsional: vehicle.sealNumber)" value={critMatchField} onChangeText={setCritMatchField} style={tw`border border-gray-200 rounded-xl p-3 mb-2 text-sm`} />
            <TextInput placeholder="Ambang confidence (0.1 - 1.0, default 0.75)" value={critThreshold} onChangeText={setCritThreshold} keyboardType="numeric" style={tw`border border-gray-200 rounded-xl p-3 mb-3 text-sm`} />
            <View style={tw`flex-row gap-2`}>
              <TouchableOpacity onPress={() => setShowRuleModal(false)} style={tw`flex-1 bg-gray-100 py-3 rounded-xl items-center`}><Text style={tw`font-bold text-gray-600 text-xs`}>Batal</Text></TouchableOpacity>
              <TouchableOpacity onPress={handleSaveCriterion} style={tw`flex-1 bg-purple-600 py-3 rounded-xl items-center`}><Text style={tw`font-bold text-white text-xs`}>Simpan Kriteria</Text></TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* Modal Tambah Photo Requirement */}
      <Modal visible={showPhotoModal} transparent animationType="fade">
        <View style={tw`flex-1 bg-black/50 justify-center items-center p-4`}>
          <View style={tw`bg-white rounded-3xl p-5 w-full max-w-md`}>
            <Text style={tw`font-extrabold text-base text-gray-800 mb-3`}>Tambah Persyaratan Foto</Text>
            <TextInput placeholder="Label foto (misal: Foto Segel Tangki)" value={prLabel} onChangeText={setPrLabel} style={tw`border border-gray-200 rounded-xl p-3 mb-2 text-sm`} />
            <TextInput placeholder="Sudut wajib (misal: Samping & Telapak Ban)" value={prAngle} onChangeText={setPrAngle} style={tw`border border-gray-200 rounded-xl p-3 mb-2 text-sm`} />
            <TextInput placeholder="Instruksi foto" value={prInstr} onChangeText={setPrInstr} style={tw`border border-gray-200 rounded-xl p-3 mb-2 text-sm`} />
            <View style={tw`flex-row justify-between items-center mb-3`}>
              <Text style={tw`text-xs font-bold text-gray-700`}>Wajib Live Capture (Camera-Only)</Text>
              <Switch value={prCameraOnly} onValueChange={setPrCameraOnly} />
            </View>
            <View style={tw`flex-row gap-2`}>
              <TouchableOpacity onPress={() => setShowPhotoModal(false)} style={tw`flex-1 bg-gray-100 py-3 rounded-xl items-center`}><Text style={tw`font-bold text-gray-600 text-xs`}>Batal</Text></TouchableOpacity>
              <TouchableOpacity onPress={handleSavePhotoReq} style={tw`flex-1 bg-[#0055A5] py-3 rounded-xl items-center`}><Text style={tw`font-bold text-white text-xs`}>Simpan Foto Wajib</Text></TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* Modal Smart Generator */}
      <Modal visible={showSmartModal} transparent animationType="fade">
        <View style={tw`flex-1 bg-black/50 justify-center items-center p-4`}>
          <View style={tw`bg-white rounded-3xl p-5 w-full max-w-md`}>
            <Text style={tw`font-extrabold text-base text-gray-800 mb-2`}>Smart Checklist Generator (AI)</Text>
            <Text style={tw`text-xs text-gray-500 mb-3`}>Hasil AI disimpan sebagai DRAFT agar admin tetap memegang kendali sebelum publish.</Text>
            <TextInput placeholder="Contoh: Pemeriksaan kondisi ban dan baut roda kendaraan" value={smartPrompt} onChangeText={setSmartPrompt} style={tw`border border-gray-200 rounded-xl p-3 mb-3 text-sm`} multiline />
            <View style={tw`flex-row gap-2`}>
              <TouchableOpacity onPress={() => setShowSmartModal(false)} style={tw`flex-1 bg-gray-100 py-3 rounded-xl items-center`}><Text style={tw`font-bold text-gray-600 text-xs`}>Batal</Text></TouchableOpacity>
              <TouchableOpacity onPress={handleRunSmartGenerator} disabled={smartGenerating} style={tw`flex-1 bg-purple-600 py-3 rounded-xl items-center`}>
                <Text style={tw`font-bold text-white text-xs`}>{smartGenerating ? 'Menyusun...' : 'Generate Draft'}</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* Modal Kategori Baru */}
      <Modal visible={showCatModal} transparent animationType="fade">
        <View style={tw`flex-1 bg-black/50 justify-center items-center p-4`}>
          <View style={tw`bg-white rounded-3xl p-5 w-full max-w-md`}>
            <Text style={tw`font-extrabold text-base text-gray-800 mb-3`}>Tambah Kategori Checklist</Text>
            <TextInput placeholder="Kode (misal: SAFETY)" value={catCode} onChangeText={setCatCode} style={tw`border border-gray-200 rounded-xl p-3 mb-2 text-sm`} />
            <TextInput placeholder="Nama Kategori" value={catName} onChangeText={setCatName} style={tw`border border-gray-200 rounded-xl p-3 mb-2 text-sm`} />
            <View style={tw`flex-row justify-between items-center mb-3`}>
              <Text style={tw`text-xs font-bold text-gray-700`}>Mempengaruhi Status Operasional Truk</Text>
              <Switch value={catAffectsVeh} onValueChange={setCatAffectsVeh} />
            </View>
            <View style={tw`flex-row gap-2`}>
              <TouchableOpacity onPress={() => setShowCatModal(false)} style={tw`flex-1 bg-gray-100 py-3 rounded-xl items-center`}><Text style={tw`font-bold text-gray-600 text-xs`}>Batal</Text></TouchableOpacity>
              <TouchableOpacity onPress={handleAddCategory} style={tw`flex-1 bg-[#0055A5] py-3 rounded-xl items-center`}><Text style={tw`font-bold text-white text-xs`}>Simpan</Text></TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}
