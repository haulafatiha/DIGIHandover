import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  FlatList,
  ActivityIndicator,
  RefreshControl,
  Dimensions,
} from 'react-native';
import tw from 'twrnc';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons, Feather } from '@expo/vector-icons';
import WebSidebar from '../../components/WebSidebar';
import WebNavbar from '../../components/WebNavbar';
import { handleLogoutAndReset } from '../../utils/authHelper';
import { getSosList, getSosSummary } from '../../utils/sosService';
import {
  SOS_FILTER_OPTIONS,
  formatSosTimestamp,
  getSosStatusInfo,
  isResponderRole,
} from '../../utils/sosHelper';

const POLLING_INTERVAL_MS = 12000;

export default function EmergencyDashboardScreen({ navigation }) {
  const [user, setUser] = useState(null);
  const [summary, setSummary] = useState({ active: 0, responding: 0, resolved: 0, openTotal: 0 });
  const [sosList, setSosList] = useState([]);
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [page, setPage] = useState(1);
  const [pagination, setPagination] = useState({ page: 1, limit: 20, total: 0, totalPages: 1 });
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [errorMsg, setErrorMsg] = useState(null);
  const [accessDenied, setAccessDenied] = useState(false);
  const [screenWidth, setScreenWidth] = useState(Dimensions.get('window').width);

  const isFetchingRef = useRef(false);
  const isMountedRef = useRef(true);
  const pollingRef = useRef(null);

  useEffect(() => {
    isMountedRef.current = true;
    const sub = Dimensions.addEventListener('change', ({ window }) => setScreenWidth(window.width));
    return () => {
      isMountedRef.current = false;
      sub?.remove();
    };
  }, []);

  const isLargeScreen = screenWidth > 768;

  const fetchDashboardData = useCallback(async ({ silent = false, targetFilter = statusFilter, targetPage = page } = {}) => {
    if (isFetchingRef.current) return;
    isFetchingRef.current = true;

    if (!silent) {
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
      if (!isMountedRef.current) return;
      setUser(parsedUser);

      if (!isResponderRole(parsedUser.role)) {
        setAccessDenied(true);
        setSosList([]);
        return;
      }
      setAccessDenied(false);

      const [sumRes, listRes] = await Promise.all([
        getSosSummary(),
        getSosList({ status: targetFilter, page: targetPage, limit: 20 }),
      ]);

      if (!isMountedRef.current) return;
      setSummary(sumRes);
      setSosList(listRes.data);
      setPagination(listRes.pagination);
    } catch (err) {
      if (!isMountedRef.current) return;
      if (!silent) {
        setErrorMsg(err?.message || 'Gagal memuat dashboard darurat SOS.');
      }
    } finally {
      isFetchingRef.current = false;
      if (isMountedRef.current) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, [navigation, statusFilter, page]);

  const stopPolling = useCallback(() => {
    if (pollingRef.current) {
      clearInterval(pollingRef.current);
      pollingRef.current = null;
    }
  }, []);

  const startPolling = useCallback(() => {
    stopPolling();
    pollingRef.current = setInterval(() => {
      fetchDashboardData({ silent: true });
    }, POLLING_INTERVAL_MS);
  }, [fetchDashboardData, stopPolling]);

  useEffect(() => {
    fetchDashboardData({ silent: false, targetFilter: statusFilter, targetPage: page });
  }, [statusFilter, page, fetchDashboardData]);

  useEffect(() => {
    const unsubFocus = navigation.addListener('focus', () => {
      fetchDashboardData({ silent: true });
      startPolling();
    });
    const unsubBlur = navigation.addListener('blur', () => {
      stopPolling();
    });

    startPolling();

    return () => {
      unsubFocus();
      unsubBlur();
      stopPolling();
    };
  }, [navigation, fetchDashboardData, startPolling, stopPolling]);

  const handleRefresh = () => {
    setRefreshing(true);
    fetchDashboardData({ silent: true, targetFilter: statusFilter, targetPage: page });
  };

  const handleSelectFilter = (nextFilter) => {
    setPage(1);
    setStatusFilter(nextFilter);
  };

  const handleLogout = async () => {
    stopPolling();
    await handleLogoutAndReset(navigation);
  };

  const renderSosCard = ({ item }) => {
    const statusInfo = getSosStatusInfo(item.status);
    const isActive = item.status === 'ACTIVE';

    return (
      <TouchableOpacity
        activeOpacity={0.85}
        onPress={() => navigation.navigate('SosDetail', { sosId: item.id })}
        style={[
          tw`bg-white rounded-3xl p-5 mb-4 border shadow-sm`,
          isActive ? tw`border-red-300 bg-red-50/30` : tw`border-gray-100`,
        ]}
      >
        <View style={tw`flex-row items-center justify-between mb-2.5`}>
          <View style={tw`flex-row items-center flex-1 mr-2`}>
            <View style={[tw`w-9 h-9 rounded-xl items-center justify-center mr-2.5`, isActive ? tw`bg-red-100` : tw`bg-slate-100`]}>
              <Ionicons name={isActive ? 'warning' : 'shield-checkmark'} size={18} color={isActive ? '#ED1C24' : '#475569'} />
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

        {/* Nama Pelapor */}
        <View style={tw`flex-row items-center mb-2`}>
          <Feather name="user" size={14} color="#374151" style={tw`mr-1.5`} />
          <Text style={tw`text-gray-900 font-bold text-sm`} numberOfLines={1}>
            {item.reporter?.name || 'AMT'}
          </Text>
          {item.amtRole ? (
            <Text style={tw`text-gray-500 text-xs ml-1.5`}>({item.amtRole})</Text>
          ) : null}
        </View>

        {/* Deskripsi */}
        <Text style={tw`text-gray-700 text-sm leading-5 mb-3`} numberOfLines={2}>
          {item.description ? item.description : 'Tidak ada deskripsi kejadian.'}
        </Text>

        {/* Metadata Kendaraan & Shift */}
        <View style={tw`flex-row flex-wrap items-center justify-between`}>
          <View style={tw`flex-row flex-wrap flex-1`}>
            {item.noPolisi ? (
              <View style={tw`bg-blue-50 border border-blue-100 px-3 py-1 rounded-xl mr-2 mb-1 flex-row items-center`}>
                <Feather name="truck" size={12} color="#0055A5" style={tw`mr-1.5`} />
                <Text style={tw`text-[#0055A5] text-xs font-bold`}>{item.noPolisi}</Text>
              </View>
            ) : null}

            {item.shift ? (
              <View style={tw`bg-slate-100 border border-slate-200 px-3 py-1 rounded-xl mr-2 mb-1 flex-row items-center`}>
                <Feather name="clock" size={12} color="#475569" style={tw`mr-1.5`} />
                <Text style={tw`text-slate-700 text-xs font-semibold`}>{item.shift}</Text>
              </View>
            ) : null}
          </View>

          <View style={tw`flex-row items-center`}>
            <Text style={tw`text-[#0055A5] text-xs font-bold mr-1`}>Detail</Text>
            <Feather name="chevron-right" size={16} color="#0055A5" />
          </View>
        </View>
      </TouchableOpacity>
    );
  };

  if (accessDenied) {
    return (
      <SafeAreaView style={tw`flex-1 bg-[#F4F7FA] justify-center items-center px-6`}>
        <View style={tw`w-16 h-16 rounded-full bg-red-100 items-center justify-center mb-4`}>
          <Ionicons name="lock-closed" size={30} color="#ED1C24" />
        </View>
        <Text style={tw`text-gray-900 font-black text-lg text-center mb-2`}>Akses Ditolak</Text>
        <Text style={tw`text-gray-600 text-sm text-center mb-5`}>
          Pusat Darurat SOS hanya tersedia untuk Pengawas, Admin, dan Super Admin.
        </Text>
        <TouchableOpacity
          onPress={() => navigation.goBack()}
          style={tw`bg-[#0055A5] px-6 py-3 rounded-2xl`}
        >
          <Text style={tw`text-white font-bold text-sm`}>Kembali</Text>
        </TouchableOpacity>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={tw`flex-1 bg-[#F4F7FA]`} edges={['top', 'left', 'right']}>
      <View style={tw`flex-1 flex-row`}>
        {isLargeScreen && user && (
          <WebSidebar
            user={user}
            activeMenu="EmergencyDashboard"
            navigation={navigation}
            handleLogout={handleLogout}
          />
        )}

        <View style={tw`flex-1`}>
          {isLargeScreen && user ? (
            <WebNavbar
              user={user}
              title="Pusat Darurat SOS"
              subtitle="Pemantauan & penanganan laporan darurat armada secara langsung"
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
              <Text style={tw`text-lg font-black text-gray-900`}>Pusat Darurat SOS</Text>
              <TouchableOpacity
                onPress={handleRefresh}
                disabled={loading || refreshing}
                style={tw`w-10 h-10 rounded-full bg-red-50 items-center justify-center`}
              >
                <Feather name="refresh-cw" size={18} color="#ED1C24" />
              </TouchableOpacity>
            </View>
          )}

          <FlatList
            data={loading ? [] : sosList}
            keyExtractor={(item) => item.id}
            renderItem={renderSosCard}
            contentContainerStyle={tw`p-5 pb-20`}
            refreshControl={
              <RefreshControl
                refreshing={refreshing}
                onRefresh={handleRefresh}
                colors={['#ED1C24']}
                tintColor="#ED1C24"
              />
            }
            ListHeaderComponent={
              <View style={tw`mb-4`}>
                {/* Ringkasan 3 Status */}
                <View style={tw`flex-row justify-between mb-4`}>
                  <View style={tw`flex-1 bg-red-50 border border-red-200 rounded-2xl p-3.5 mr-2`}>
                    <Text style={tw`text-red-700 text-[10px] font-black uppercase tracking-wider`}>
                      ACTIVE
                    </Text>
                    <Text style={tw`text-[#ED1C24] text-2xl font-black mt-1`}>
                      {summary.active}
                    </Text>
                  </View>

                  <View style={tw`flex-1 bg-amber-50 border border-amber-200 rounded-2xl p-3.5 mx-1`}>
                    <Text style={tw`text-amber-700 text-[10px] font-black uppercase tracking-wider`}>
                      RESPONDING
                    </Text>
                    <Text style={tw`text-amber-600 text-2xl font-black mt-1`}>
                      {summary.responding}
                    </Text>
                  </View>

                  <View style={tw`flex-1 bg-green-50 border border-green-200 rounded-2xl p-3.5 ml-2`}>
                    <Text style={tw`text-green-700 text-[10px] font-black uppercase tracking-wider`}>
                      RESOLVED
                    </Text>
                    <Text style={tw`text-[#00A651] text-2xl font-black mt-1`}>
                      {summary.resolved}
                    </Text>
                  </View>
                </View>

                {/* Filter Tabs */}
                <View style={tw`flex-row flex-wrap mb-2`}>
                  {SOS_FILTER_OPTIONS.map((opt) => {
                    const selected = statusFilter === opt.key;
                    return (
                      <TouchableOpacity
                        key={opt.key}
                        onPress={() => handleSelectFilter(opt.key)}
                        style={[
                          tw`px-4 py-2 rounded-full mr-2 mb-2 border`,
                          selected
                            ? tw`bg-[#0055A5] border-[#0055A5]`
                            : tw`bg-white border-gray-200`,
                        ]}
                      >
                        <Text style={[tw`text-xs font-bold`, selected ? tw`text-white` : tw`text-gray-700`]}>
                          {opt.label}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              </View>
            }
            ListEmptyComponent={
              loading ? (
                <View style={tw`py-16 items-center`}>
                  <ActivityIndicator size="large" color="#ED1C24" />
                  <Text style={tw`text-gray-500 text-sm font-semibold mt-3`}>Memuat daftar SOS...</Text>
                </View>
              ) : errorMsg ? (
                <View style={tw`bg-white rounded-3xl p-6 items-center border border-red-200`}>
                  <Ionicons name="alert-circle" size={32} color="#ED1C24" style={tw`mb-2`} />
                  <Text style={tw`text-gray-900 font-bold text-sm text-center mb-3`}>{errorMsg}</Text>
                  <TouchableOpacity
                    onPress={() => fetchDashboardData({ silent: false })}
                    style={tw`bg-[#0055A5] px-5 py-2.5 rounded-xl`}
                  >
                    <Text style={tw`text-white font-bold text-xs`}>Coba Lagi</Text>
                  </TouchableOpacity>
                </View>
              ) : (
                <View style={tw`bg-white rounded-3xl p-8 items-center border border-gray-100`}>
                  <Ionicons name="shield-checkmark-outline" size={36} color="#00A651" style={tw`mb-2`} />
                  <Text style={tw`text-gray-900 font-bold text-base text-center mb-1`}>
                    Tidak Ada Laporan SOS
                  </Text>
                  <Text style={tw`text-gray-500 text-xs text-center`}>
                    Belum ada laporan SOS untuk filter yang dipilih.
                  </Text>
                </View>
              )
            }
            ListFooterComponent={
              pagination.totalPages > 1 ? (
                <View style={tw`flex-row items-center justify-between mt-3 px-2`}>
                  <TouchableOpacity
                    disabled={page <= 1}
                    onPress={() => setPage((p) => Math.max(1, p - 1))}
                    style={[tw`px-4 py-2 rounded-xl bg-white border border-gray-200`, page <= 1 ? { opacity: 0.4 } : null]}
                  >
                    <Text style={tw`text-xs font-bold text-gray-700`}>Sebelumnya</Text>
                  </TouchableOpacity>
                  <Text style={tw`text-xs font-bold text-gray-600`}>
                    Halaman {pagination.page} / {pagination.totalPages}
                  </Text>
                  <TouchableOpacity
                    disabled={page >= pagination.totalPages}
                    onPress={() => setPage((p) => Math.min(pagination.totalPages, p + 1))}
                    style={[tw`px-4 py-2 rounded-xl bg-white border border-gray-200`, page >= pagination.totalPages ? { opacity: 0.4 } : null]}
                  >
                    <Text style={tw`text-xs font-bold text-gray-700`}>Berikutnya</Text>
                  </TouchableOpacity>
                </View>
              ) : null
            }
          />
        </View>
      </View>
    </SafeAreaView>
  );
}
