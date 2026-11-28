import React, { useCallback, useEffect, useState } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  FlatList,
  ActivityIndicator,
  RefreshControl,
  Platform,
  Dimensions,
} from 'react-native';
import tw from 'twrnc';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons, Feather } from '@expo/vector-icons';
import WebSidebar from '../../components/WebSidebar';
import WebNavbar from '../../components/WebNavbar';
import AuthenticatedSosImage from '../../components/AuthenticatedSosImage';
import SosPhotoViewerModal from '../../components/SosPhotoViewerModal';
import { handleLogoutAndReset } from '../../utils/authHelper';
import { getMySos } from '../../utils/sosService';
import { formatSosTimestamp, getSosStatusInfo, isAmtRole } from '../../utils/sosHelper';

export default function SosHistoryScreen({ navigation }) {
  const [user, setUser] = useState(null);
  const [sosList, setSosList] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [errorMsg, setErrorMsg] = useState(null);
  const [screenWidth, setScreenWidth] = useState(Dimensions.get('window').width);
  const [viewerVisible, setViewerVisible] = useState(false);
  const [activeViewerData, setActiveViewerData] = useState({
    attachments: [],
    initialIndex: 0,
    sosId: null,
  });

  const handleOpenPhotoViewer = (sosId, attachments, initialIndex = 0) => {
    setActiveViewerData({ sosId, attachments, initialIndex });
    setViewerVisible(true);
  };

  useEffect(() => {
    const sub = Dimensions.addEventListener('change', ({ window }) => setScreenWidth(window.width));
    return () => sub?.remove();
  }, []);

  const isLargeScreen = screenWidth > 768;

  const fetchSosHistory = useCallback(async (isRefresh = false) => {
    if (isRefresh) {
      setRefreshing(true);
    } else {
      setLoading(true);
    }
    setErrorMsg(null);

    try {
      const userStr = await AsyncStorage.getItem('user');
      if (!userStr) {
        await handleLogoutAndReset(navigation);
        return;
      }
      const parsedUser = JSON.parse(userStr);
      setUser(parsedUser);

      if (!isAmtRole(parsedUser.role)) {
        setErrorMsg('Halaman Riwayat SOS hanya tersedia untuk role AMT.');
        setSosList([]);
        return;
      }

      const data = await getMySos();
      setSosList(data);
    } catch (err) {
      setErrorMsg(err?.message || 'Gagal memuat riwayat SOS.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [navigation]);

  useEffect(() => {
    fetchSosHistory(false);
  }, [fetchSosHistory]);

  useEffect(() => {
    const unsubscribe = navigation.addListener('focus', () => {
      fetchSosHistory(false);
    });
    return unsubscribe;
  }, [navigation, fetchSosHistory]);

  const handleLogout = async () => {
    await handleLogoutAndReset(navigation);
  };

  const renderSosItem = ({ item }) => {
    const statusInfo = getSosStatusInfo(item.status);

    return (
      <View style={tw`bg-white rounded-3xl p-5 mb-4 border border-gray-100 shadow-sm`}>
        <View style={tw`flex-row items-center justify-between mb-3`}>
          <View style={tw`flex-row items-center flex-1 mr-2`}>
            <View style={tw`w-9 h-9 rounded-xl bg-red-50 items-center justify-center mr-2.5`}>
              <Ionicons name="warning" size={18} color="#ED1C24" />
            </View>
            <View style={tw`flex-1`}>
              <Text style={tw`text-gray-900 font-black text-sm`} numberOfLines={1}>
                {item.sosNo || item.id}
              </Text>
              <Text style={tw`text-gray-500 text-xs mt-0.5`}>
                {formatSosTimestamp(item.triggeredAt || item.createdAt)}
              </Text>
            </View>
          </View>

          <View
            style={[
              tw`px-3 py-1.5 rounded-full border flex-row items-center`,
              { backgroundColor: statusInfo.bgColor, borderColor: statusInfo.borderColor },
            ]}
          >
            <Ionicons name={statusInfo.icon} size={13} color={statusInfo.textColor} style={tw`mr-1`} />
            <Text style={[tw`text-[11px] font-bold`, { color: statusInfo.textColor }]}>
              {statusInfo.label}
            </Text>
          </View>
        </View>

        <Text style={tw`text-gray-800 text-sm leading-5 mb-3`}>
          {item.description ? item.description : 'Tidak ada deskripsi tambahan.'}
        </Text>

        <View style={tw`flex-row flex-wrap`}>
          {item.noPolisi ? (
            <View style={tw`bg-blue-50 border border-blue-100 px-3 py-1 rounded-xl mr-2 mb-1.5 flex-row items-center`}>
              <Feather name="truck" size={12} color="#0055A5" style={tw`mr-1.5`} />
              <Text style={tw`text-[#0055A5] text-xs font-bold`}>{item.noPolisi}</Text>
            </View>
          ) : null}

          {item.shift ? (
            <View style={tw`bg-slate-100 border border-slate-200 px-3 py-1 rounded-xl mr-2 mb-1.5 flex-row items-center`}>
              <Feather name="clock" size={12} color="#475569" style={tw`mr-1.5`} />
              <Text style={tw`text-slate-700 text-xs font-semibold`}>{item.shift}</Text>
            </View>
          ) : null}
        </View>

        {item.attachments && item.attachments.length > 0 ? (
          <View style={tw`mt-3 pt-3 border-t border-gray-100`}>
            <View style={tw`flex-row items-center justify-between mb-2`}>
              <View style={tw`flex-row items-center`}>
                <Ionicons name="images-outline" size={14} color="#6B7280" style={tw`mr-1.5`} />
                <Text style={tw`text-gray-700 text-xs font-bold`}>
                  Foto Lampiran ({item.attachments.length})
                </Text>
              </View>
              <Text style={tw`text-gray-400 text-[10px]`}>Ketuk untuk perbesar</Text>
            </View>
            <View style={tw`flex-row gap-2 flex-wrap`}>
              {item.attachments.map((att, idx) => (
                <TouchableOpacity
                  key={att.id || String(idx)}
                  onPress={() => handleOpenPhotoViewer(item.id, item.attachments, idx)}
                  activeOpacity={0.8}
                  style={tw`w-16 h-16 rounded-xl overflow-hidden border border-gray-200 bg-gray-100 shadow-sm`}
                >
                  <AuthenticatedSosImage
                    sosId={item.id}
                    attachmentId={att.id}
                    variant="thumb"
                    style={tw`w-full h-full`}
                    resizeMode="cover"
                  />
                </TouchableOpacity>
              ))}
            </View>
          </View>
        ) : null}

        {item.status === 'RESOLVED' && item.resolutionNotes ? (
          <View style={tw`mt-2 bg-green-50 border border-green-200 rounded-2xl p-3`}>
            <Text style={tw`text-green-800 text-[11px] font-bold uppercase tracking-wider mb-0.5`}>
              Catatan Penanganan
            </Text>
            <Text style={tw`text-green-900 text-xs leading-4`}>{item.resolutionNotes}</Text>
          </View>
        ) : null}
      </View>
    );
  };

  return (
    <SafeAreaView style={tw`flex-1 bg-[#F4F7FA]`} edges={['top', 'left', 'right']}>
      <View style={tw`flex-1 flex-row`}>
        {isLargeScreen && user && (
          <WebSidebar
            user={user}
            activeMenu="SosHistory"
            navigation={navigation}
            handleLogout={handleLogout}
          />
        )}

        <View style={tw`flex-1`}>
          {isLargeScreen && user ? (
            <WebNavbar
              user={user}
              title="Riwayat SOS"
              subtitle="Pantau status laporan darurat yang pernah Anda kirim"
              navigation={navigation}
              handleLogout={handleLogout}
            />
          ) : (
            <View style={tw`flex-row items-center justify-between px-5 py-4 bg-white border-b border-gray-200`}>
              <TouchableOpacity
                onPress={() => navigation.goBack()}
                style={tw`w-10 h-10 rounded-full bg-gray-100 items-center justify-center`}
              >
                <Feather name="arrow-left" size={20} color="#1F2937" />
              </TouchableOpacity>
              <Text style={tw`text-lg font-black text-gray-900`}>Riwayat SOS Saya</Text>
              <TouchableOpacity
                onPress={() => fetchSosHistory(true)}
                disabled={loading || refreshing}
                style={tw`w-10 h-10 rounded-full bg-blue-50 items-center justify-center`}
              >
                <Feather name="refresh-cw" size={18} color="#0055A5" />
              </TouchableOpacity>
            </View>
          )}

          {loading ? (
            <View style={tw`flex-1 justify-center items-center px-6`}>
              <ActivityIndicator size="large" color="#ED1C24" />
              <Text style={tw`text-gray-500 text-sm font-semibold mt-3`}>Memuat riwayat SOS...</Text>
            </View>
          ) : errorMsg ? (
            <View style={tw`flex-1 justify-center items-center px-6`}>
              <View style={tw`w-16 h-16 rounded-full bg-red-100 items-center justify-center mb-4`}>
                <Ionicons name="alert-circle" size={32} color="#ED1C24" />
              </View>
              <Text style={tw`text-gray-900 font-bold text-base text-center mb-2`}>
                Tidak Dapat Memuat Riwayat
              </Text>
              <Text style={tw`text-gray-600 text-sm text-center mb-5`}>{errorMsg}</Text>
              <TouchableOpacity
                onPress={() => fetchSosHistory(false)}
                style={tw`bg-[#0055A5] px-6 py-3 rounded-2xl flex-row items-center`}
              >
                <Feather name="refresh-cw" size={16} color="#FFFFFF" style={tw`mr-2`} />
                <Text style={tw`text-white font-bold text-sm`}>Coba Lagi</Text>
              </TouchableOpacity>
            </View>
          ) : (
            <FlatList
              data={sosList}
              keyExtractor={(item) => item.id}
              renderItem={renderSosItem}
              contentContainerStyle={tw`p-5 pb-20`}
              refreshControl={
                <RefreshControl
                  refreshing={refreshing}
                  onRefresh={() => fetchSosHistory(true)}
                  colors={['#ED1C24']}
                  tintColor="#ED1C24"
                />
              }
              ListEmptyComponent={
                <View style={tw`bg-white rounded-3xl p-8 items-center border border-gray-100 mt-4`}>
                  <View style={tw`w-16 h-16 rounded-full bg-slate-100 items-center justify-center mb-4`}>
                    <Ionicons name="shield-checkmark-outline" size={32} color="#64748B" />
                  </View>
                  <Text style={tw`text-gray-900 font-bold text-base text-center mb-1`}>
                    Belum Ada Riwayat SOS
                  </Text>
                  <Text style={tw`text-gray-500 text-xs text-center leading-5`}>
                    Anda belum pernah mengirim laporan darurat SOS. Gunakan tombol SOS di Beranda hanya dalam kondisi darurat.
                  </Text>
                </View>
              }
            />
          )}
        </View>
      </View>

      <SosPhotoViewerModal
        visible={viewerVisible}
        onClose={() => setViewerVisible(false)}
        attachments={activeViewerData.attachments}
        initialIndex={activeViewerData.initialIndex}
        sosId={activeViewerData.sosId}
      />
    </SafeAreaView>
  );
}
