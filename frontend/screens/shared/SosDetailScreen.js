import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  ScrollView,
  ActivityIndicator,
  Modal,
  TextInput,
} from 'react-native';
import tw from 'twrnc';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons, Feather } from '@expo/vector-icons';
import Toast from 'react-native-toast-message';
import AuthenticatedSosImage from '../../components/AuthenticatedSosImage';
import SosPhotoViewerModal from '../../components/SosPhotoViewerModal';
import { handleLogoutAndReset } from '../../utils/authHelper';
import { acknowledgeSos, getSosDetail, resolveSos } from '../../utils/sosService';
import {
  formatSosTimestamp,
  getSosStatusInfo,
  isResponderRole,
  isSosConflictError,
} from '../../utils/sosHelper';

export default function SosDetailScreen({ route, navigation }) {
  const { sosId } = route.params || {};
  const [user, setUser] = useState(null);
  const [sos, setSos] = useState(null);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState(null);

  const [confirmMode, setConfirmMode] = useState(null); // null | 'acknowledge' | 'resolve'
  const [resolutionNotes, setResolutionNotes] = useState('');
  const [actionLoading, setActionLoading] = useState(false);
  const [viewerVisible, setViewerVisible] = useState(false);
  const [viewerInitialIndex, setViewerInitialIndex] = useState(0);

  const handleOpenPhoto = (index) => {
    setViewerInitialIndex(index);
    setViewerVisible(true);
  };

  const isActionSubmittingRef = useRef(false);
  const isMountedRef = useRef(true);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const loadDetail = useCallback(async () => {
    if (!sosId) {
      setErrorMsg('ID laporan SOS tidak ditemukan.');
      setLoading(false);
      return;
    }

    setLoading(true);
    setErrorMsg(null);
    try {
      const userStr = await AsyncStorage.getItem('user');
      if (!userStr) {
        await handleLogoutAndReset(navigation);
        return;
      }
      const parsedUser = JSON.parse(userStr);
      if (!isMountedRef.current) return;
      setUser(parsedUser);

      const detail = await getSosDetail(sosId);
      if (!isMountedRef.current) return;
      setSos(detail);
    } catch (err) {
      if (!isMountedRef.current) return;
      setErrorMsg(err?.message || 'Gagal memuat detail SOS.');
    } finally {
      if (isMountedRef.current) {
        setLoading(false);
      }
    }
  }, [sosId, navigation]);

  useEffect(() => {
    loadDetail();
  }, [loadDetail]);

  const handleConfirmAction = async () => {
    if (isActionSubmittingRef.current || !sos?.id || !confirmMode) return;
    isActionSubmittingRef.current = true;
    setActionLoading(true);

    try {
      if (confirmMode === 'acknowledge') {
        const updated = await acknowledgeSos(sos.id);
        if (!isMountedRef.current) return;
        setSos((prev) => ({ ...prev, ...updated }));
        setConfirmMode(null);
        Toast.show({
          type: 'success',
          text1: 'SOS Ditangani',
          text2: 'Status laporan diperbarui menjadi Sedang Ditangani.',
        });
      } else if (confirmMode === 'resolve') {
        const updated = await resolveSos(sos.id, resolutionNotes);
        if (!isMountedRef.current) return;
        setSos((prev) => ({ ...prev, ...updated }));
        setConfirmMode(null);
        setResolutionNotes('');
        Toast.show({
          type: 'success',
          text1: 'SOS Selesai',
          text2: 'Laporan SOS telah ditandai selesai.',
        });
      }
    } catch (err) {
      if (!isMountedRef.current) return;
      setConfirmMode(null);

      if (isSosConflictError(err?.status)) {
        Toast.show({
          type: 'info',
          text1: 'Status Sudah Diperbarui',
          text2: err?.message || 'Laporan SOS sudah ditangani petugas lain.',
        });
        await loadDetail();
      } else {
        Toast.show({
          type: 'error',
          text1: 'Gagal Memperbarui SOS',
          text2: err?.message || 'Terjadi kesalahan saat memproses tindakan.',
        });
      }
    } finally {
      isActionSubmittingRef.current = false;
      if (isMountedRef.current) {
        setActionLoading(false);
      }
    }
  };

  const canRespond = isResponderRole(user?.role);
  const statusInfo = getSosStatusInfo(sos?.status);

  return (
    <SafeAreaView style={tw`flex-1 bg-[#F4F7FA]`} edges={['top', 'left', 'right']}>
      {/* Header */}
      <View style={tw`flex-row items-center justify-between px-5 py-4 bg-white border-b border-gray-200`}>
        <TouchableOpacity
          onPress={() => navigation.goBack()}
          style={tw`w-10 h-10 rounded-full bg-gray-100 items-center justify-center`}
        >
          <Feather name="arrow-left" size={20} color="#1F2937" />
        </TouchableOpacity>
        <Text style={tw`text-lg font-black text-gray-900`}>Detail Laporan SOS</Text>
        <TouchableOpacity
          onPress={loadDetail}
          disabled={loading}
          style={tw`w-10 h-10 rounded-full bg-blue-50 items-center justify-center`}
        >
          <Feather name="refresh-cw" size={18} color="#0055A5" />
        </TouchableOpacity>
      </View>

      {loading ? (
        <View style={tw`flex-1 justify-center items-center`}>
          <ActivityIndicator size="large" color="#ED1C24" />
          <Text style={tw`text-gray-500 text-sm font-semibold mt-3`}>Memuat detail SOS...</Text>
        </View>
      ) : errorMsg || !sos ? (
        <View style={tw`flex-1 justify-center items-center px-6`}>
          <Ionicons name="alert-circle" size={36} color="#ED1C24" style={tw`mb-3`} />
          <Text style={tw`text-gray-900 font-bold text-base text-center mb-2`}>
            {errorMsg || 'Data SOS tidak ditemukan.'}
          </Text>
          <TouchableOpacity onPress={loadDetail} style={tw`bg-[#0055A5] px-6 py-3 rounded-2xl mt-2`}>
            <Text style={tw`text-white font-bold text-sm`}>Muat Ulang</Text>
          </TouchableOpacity>
        </View>
      ) : (
        <ScrollView contentContainerStyle={tw`p-5 pb-28`}>
          {/* Header Card */}
          <View style={tw`bg-white rounded-3xl p-5 mb-4 border border-gray-100 shadow-sm`}>
            <View style={tw`flex-row items-center justify-between mb-3`}>
              <Text style={tw`text-gray-900 font-black text-lg`}>{sos.sosNo || sos.id}</Text>
              <View
                style={[
                  tw`px-3.5 py-1.5 rounded-full border flex-row items-center`,
                  { backgroundColor: statusInfo.bgColor, borderColor: statusInfo.borderColor },
                ]}
              >
                <Ionicons name={statusInfo.icon} size={14} color={statusInfo.textColor} style={tw`mr-1`} />
                <Text style={[tw`text-xs font-bold`, { color: statusInfo.textColor }]}>
                  {statusInfo.label}
                </Text>
              </View>
            </View>
            <Text style={tw`text-gray-500 text-xs`}>
              Waktu Kejadian: {formatSosTimestamp(sos.triggeredAt || sos.createdAt)}
            </Text>
          </View>

          {/* Informasi Pelapor */}
          <View style={tw`bg-white rounded-3xl p-5 mb-4 border border-gray-100 shadow-sm`}>
            <Text style={tw`text-gray-500 text-xs font-black uppercase tracking-wider mb-3`}>
              Informasi Pelapor
            </Text>
            <Text style={tw`text-gray-900 font-bold text-base`}>
              {sos.reporter?.name || '-'}
            </Text>
            <Text style={tw`text-gray-600 text-xs mt-1`}>
              Username: {sos.reporter?.username || '-'} • Jabatan: {sos.reporter?.jabatan || sos.reporter?.role || '-'}
            </Text>
            {sos.amtRole ? (
              <Text style={tw`text-gray-600 text-xs mt-1`}>Peran Handover: {sos.amtRole}</Text>
            ) : null}
            {sos.partnerName ? (
              <Text style={tw`text-gray-600 text-xs mt-1`}>Partner Kru: {sos.partnerName}</Text>
            ) : null}
          </View>

          {/* Deskripsi & Armada */}
          <View style={tw`bg-white rounded-3xl p-5 mb-4 border border-gray-100 shadow-sm`}>
            <Text style={tw`text-gray-500 text-xs font-black uppercase tracking-wider mb-2`}>
              Deskripsi Kejadian
            </Text>
            <Text style={tw`text-gray-800 text-sm leading-5 mb-4`}>
              {sos.description ? sos.description : 'Tidak ada deskripsi kejadian.'}
            </Text>

            {(sos.noPolisi || sos.shift) && (
              <View style={tw`border-t border-gray-100 pt-3`}>
                {sos.noPolisi ? (
                  <Text style={tw`text-gray-700 text-xs font-semibold mb-1`}>
                    Nomor Polisi: {sos.noPolisi}
                  </Text>
                ) : null}
                {sos.shift ? (
                  <Text style={tw`text-gray-700 text-xs font-semibold`}>
                    Shift: {sos.shift}
                  </Text>
                ) : null}
              </View>
            )}
          </View>

          {/* Lokasi GPS */}
          {(sos.locationLat != null && sos.locationLng != null) || sos.locationAddress ? (
            <View style={tw`bg-white rounded-3xl p-5 mb-4 border border-gray-100 shadow-sm`}>
              <Text style={tw`text-gray-500 text-xs font-black uppercase tracking-wider mb-2`}>
                Lokasi Kejadian
              </Text>
              {sos.locationAddress ? (
                <Text style={tw`text-gray-800 text-sm leading-5 mb-1`}>{sos.locationAddress}</Text>
              ) : null}
              {sos.locationLat != null && sos.locationLng != null ? (
                <Text style={tw`text-gray-500 text-xs`}>
                  Koordinat: {Number(sos.locationLat).toFixed(5)}, {Number(sos.locationLng).toFixed(5)}
                </Text>
              ) : null}
            </View>
          ) : null}

          {/* Lampiran Foto Kondisi Darurat */}
          <View style={tw`bg-white rounded-3xl p-5 mb-4 border border-gray-100 shadow-sm`}>
            <View style={tw`flex-row items-center justify-between mb-3`}>
              <Text style={tw`text-gray-500 text-xs font-black uppercase tracking-wider`}>
                Lampiran Foto Kondisi Darurat
              </Text>
              {sos.attachments && sos.attachments.length > 0 && (
                <View style={tw`bg-red-50 px-2.5 py-0.5 rounded-full border border-red-100`}>
                  <Text style={tw`text-[#ED1C24] text-[11px] font-bold`}>
                    {sos.attachments.length} Foto
                  </Text>
                </View>
              )}
            </View>

            {sos.attachments && sos.attachments.length > 0 ? (
              <>
                <View style={tw`flex-row flex-wrap gap-3`}>
                  {sos.attachments.map((att, idx) => (
                    <TouchableOpacity
                      key={att.id || String(idx)}
                      onPress={() => handleOpenPhoto(idx)}
                      activeOpacity={0.8}
                      style={tw`w-24 h-24 rounded-2xl overflow-hidden border border-gray-200 bg-gray-100 shadow-sm`}
                    >
                      <AuthenticatedSosImage
                        sosId={sos.id}
                        attachmentId={att.id}
                        variant="thumb"
                        style={tw`w-full h-full`}
                        resizeMode="cover"
                      />
                    </TouchableOpacity>
                  ))}
                </View>
                <Text style={tw`text-gray-400 text-[11px] mt-2.5`}>
                  Ketuk foto untuk membuka tampilan layar penuh.
                </Text>
              </>
            ) : (
              <View style={tw`flex-row items-center py-2`}>
                <Ionicons name="image-outline" size={16} color="#9CA3AF" style={tw`mr-2`} />
                <Text style={tw`text-gray-400 text-xs`}>Tidak ada foto yang dilampirkan pada laporan ini.</Text>
              </View>
            )}
          </View>

          {/* Informasi Penanganan */}
          {(sos.acknowledgedBy || sos.resolvedBy || sos.resolutionNotes) && (
            <View style={tw`bg-white rounded-3xl p-5 mb-4 border border-gray-100 shadow-sm`}>
              <Text style={tw`text-gray-500 text-xs font-black uppercase tracking-wider mb-3`}>
                Riwayat Penanganan
              </Text>
              {sos.acknowledgedBy ? (
                <Text style={tw`text-gray-700 text-xs mb-1.5`}>
                  Ditangani oleh: <Text style={tw`font-bold`}>{sos.acknowledgedBy.name}</Text> ({sos.acknowledgedBy.role}) • {formatSosTimestamp(sos.acknowledgedAt)}
                </Text>
              ) : null}
              {sos.resolvedBy ? (
                <Text style={tw`text-gray-700 text-xs mb-1.5`}>
                  Diselesaikan oleh: <Text style={tw`font-bold`}>{sos.resolvedBy.name}</Text> ({sos.resolvedBy.role}) • {formatSosTimestamp(sos.resolvedAt)}
                </Text>
              ) : null}
              {sos.resolutionNotes ? (
                <View style={tw`mt-2 bg-green-50 border border-green-200 rounded-2xl p-3`}>
                  <Text style={tw`text-green-800 text-[11px] font-bold uppercase mb-0.5`}>
                    Catatan Penyelesaian
                  </Text>
                  <Text style={tw`text-green-900 text-xs leading-4`}>{sos.resolutionNotes}</Text>
                </View>
              ) : null}
            </View>
          )}

          {/* Tombol Aksi Petugas (Hanya PENGAWAS, ADMIN, SUPER_ADMIN) */}
          {canRespond && sos.status !== 'RESOLVED' && (
            <View style={tw`mt-2`}>
              {sos.status === 'ACTIVE' && (
                <TouchableOpacity
                  onPress={() => setConfirmMode('acknowledge')}
                  style={tw`w-full bg-amber-500 py-4 rounded-2xl items-center mb-3 shadow-sm`}
                >
                  <Text style={tw`text-white font-black text-sm tracking-wide uppercase`}>
                    TANGANI SOS
                  </Text>
                </TouchableOpacity>
              )}

              <TouchableOpacity
                onPress={() => {
                  setResolutionNotes('');
                  setConfirmMode('resolve');
                }}
                style={tw`w-full bg-[#00A651] py-4 rounded-2xl items-center shadow-sm`}
              >
                <Text style={tw`text-white font-black text-sm tracking-wide uppercase`}>
                  SELESAIKAN SOS
                </Text>
              </TouchableOpacity>
            </View>
          )}
        </ScrollView>
      )}

      {/* Modal Konfirmasi Acknowledge / Resolve */}
      <Modal
        visible={Boolean(confirmMode)}
        transparent
        animationType="fade"
        onRequestClose={() => !actionLoading && setConfirmMode(null)}
      >
        <View style={[tw`flex-1 justify-center items-center px-5`, { backgroundColor: 'rgba(15, 23, 42, 0.6)' }]}>
          <View style={tw`w-full max-w-md bg-white rounded-3xl p-6`}>
            <Text style={tw`text-gray-900 font-black text-lg mb-2`}>
              {confirmMode === 'acknowledge' ? 'Konfirmasi Penanganan SOS' : 'Selesaikan Laporan SOS'}
            </Text>
            <Text style={tw`text-gray-600 text-sm leading-5 mb-4`}>
              {confirmMode === 'acknowledge'
                ? 'Status laporan SOS akan diubah menjadi Sedang Ditangani atas nama Anda.'
                : 'Status laporan SOS akan ditutup menjadi Selesai. Anda dapat menambahkan catatan penyelesaian.'}
            </Text>

            {confirmMode === 'resolve' && (
              <TextInput
                value={resolutionNotes}
                onChangeText={setResolutionNotes}
                placeholder="Catatan penyelesaian (opsional)..."
                placeholderTextColor="#9CA3AF"
                multiline
                numberOfLines={3}
                maxLength={1000}
                editable={!actionLoading}
                style={[
                  tw`border border-gray-300 rounded-2xl px-4 py-3 text-gray-900 text-sm mb-4`,
                  { minHeight: 80, textAlignVertical: 'top' },
                ]}
              />
            )}

            <View style={tw`flex-row justify-between`}>
              <TouchableOpacity
                disabled={actionLoading}
                onPress={() => setConfirmMode(null)}
                style={tw`flex-1 mr-2 py-3.5 rounded-2xl bg-gray-100 items-center`}
              >
                <Text style={tw`text-gray-700 font-bold text-sm`}>Batal</Text>
              </TouchableOpacity>

              <TouchableOpacity
                disabled={actionLoading}
                onPress={handleConfirmAction}
                style={[
                  tw`flex-1 ml-2 py-3.5 rounded-2xl items-center flex-row justify-center`,
                  confirmMode === 'acknowledge' ? tw`bg-amber-500` : tw`bg-[#00A651]`,
                ]}
              >
                {actionLoading ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <Text style={tw`text-white font-bold text-sm`}>
                    {confirmMode === 'acknowledge' ? 'Ya, Tangani' : 'Ya, Selesaikan'}
                  </Text>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* Fullscreen Photo Viewer */}
      <SosPhotoViewerModal
        visible={viewerVisible}
        onClose={() => setViewerVisible(false)}
        attachments={sos?.attachments || []}
        initialIndex={viewerInitialIndex}
        sosId={sos?.id}
      />
    </SafeAreaView>
  );
}
