import React, { useEffect, useState, useCallback } from 'react';
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  ActivityIndicator,
  Dimensions,
  Platform
} from 'react-native';
import tw from 'twrnc';
import { SafeAreaView } from 'react-native-safe-area-context';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Ionicons } from '@expo/vector-icons';
import WebSidebar from '../../components/WebSidebar';
import WebNavbar from '../../components/WebNavbar';
import { useRoleGuard } from '../../hooks/useRoleGuard';
import { handleLogoutAndReset } from '../../utils/authHelper';
import { fetchDiisAnalytics, fetchProviderStatus } from '../../utils/diisService';

export default function DiisAnalyticsScreen({ navigation }) {
  useRoleGuard(['SUPER_ADMIN', 'ADMIN']);
  const [user, setUser] = useState(null);
  const [screenWidth, setScreenWidth] = useState(Dimensions.get('window').width);
  const isLargeScreen = screenWidth > 768;

  const [days, setDays] = useState(30);
  const [loading, setLoading] = useState(true);
  const [analytics, setAnalytics] = useState(null);
  const [providerStatus, setProviderStatus] = useState(null);

  useEffect(() => {
    const sub = Dimensions.addEventListener('change', ({ window }) => setScreenWidth(window.width));
    AsyncStorage.getItem('user').then(s => s && setUser(JSON.parse(s)));
    return () => sub?.remove();
  }, []);

  const loadAnalytics = useCallback(async (selectedDays = days) => {
    try {
      setLoading(true);
      const [ana, prov] = await Promise.all([
        fetchDiisAnalytics({ days: selectedDays }),
        fetchProviderStatus()
      ]);
      setAnalytics(ana);
      setProviderStatus(prov);
    } catch (err) {
      console.error('Error loading DIIS analytics:', err?.message);
    } finally {
      setLoading(false);
    }
  }, [days]);

  useEffect(() => {
    loadAnalytics(days);
  }, [days]);

  const summary = analytics?.summary || {};
  const comparison = analytics?.periodComparison || {};

  return (
    <View style={tw`flex-1 bg-[#F4F7FA]`}>
      <SafeAreaView style={tw`flex-1 ${isLargeScreen ? 'flex-row' : 'flex-col'}`}>
        {isLargeScreen && (
          <WebSidebar
            user={user}
            activeMenu="DiisAnalytics"
            navigation={navigation}
            handleLogout={() => handleLogoutAndReset(navigation)}
          />
        )}

        <View style={[tw`flex-1`, Platform.OS === 'web' ? { height: '100vh', overflow: 'hidden' } : {}]}>
          <WebNavbar
            user={user}
            title="AI Inspection Analytics (DIIS)"
            subtitle="Statistik validasi foto AI aktual, tingkat penolakan, dan kesehatan provider"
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
              {/* Provider Status Card */}
              <View style={tw`bg-white rounded-2xl p-4 border border-gray-100 shadow-sm mb-4`}>
                <View style={tw`flex-row items-center justify-between mb-2`}>
                  <Text style={tw`text-gray-800 font-extrabold text-sm`}>Status AI Vision Provider</Text>
                  <View style={tw`px-3 py-1 rounded-full ${providerStatus?.available ? 'bg-green-100' : 'bg-red-100'}`}>
                    <Text style={tw`text-xs font-extrabold ${providerStatus?.available ? 'text-green-800' : 'text-red-800'}`}>
                      {providerStatus?.available ? 'TERHUBUNG' : 'BELUM TERKONFIGURASI'}
                    </Text>
                  </View>
                </View>
                <Text style={tw`text-gray-600 text-xs`}>
                  Provider: {providerStatus?.provider || '-'} • Model: {providerStatus?.model || '-'} • Queue Mode: {providerStatus?.queueMode || 'auto'}
                </Text>
                {!providerStatus?.available && providerStatus?.reason && (
                  <Text style={tw`text-red-600 text-xs mt-1 font-semibold`}>{providerStatus.reason}</Text>
                )}
              </View>

              {/* Period Filter */}
              <View style={tw`flex-row gap-2 mb-4`}>
                {[7, 30, 90].map(d => (
                  <TouchableOpacity
                    key={d}
                    onPress={() => setDays(d)}
                    style={tw`px-4 py-2 rounded-xl border ${days === d ? 'bg-[#0055A5] border-[#0055A5]' : 'bg-white border-gray-200'}`}
                  >
                    <Text style={tw`text-xs font-bold ${days === d ? 'text-white' : 'text-gray-700'}`}>{d} Hari Terakhir</Text>
                  </TouchableOpacity>
                ))}
              </View>

              {/* KPI Grid */}
              <View style={tw`flex-row flex-wrap gap-3 mb-4`}>
                {[
                  { label: 'Total Foto Diperiksa', value: summary.total ?? 0, color: '#0055A5' },
                  { label: 'Foto Diterima (VALID)', value: summary.valid ?? 0, color: '#00A651' },
                  { label: 'Foto Ditolak / Retake', value: summary.retakeRequired ?? 0, color: '#F59E0B' },
                  { label: 'AI_ERROR', value: summary.aiError ?? 0, color: '#ED1C24' },
                  { label: 'Acceptance Rate', value: `${summary.acceptanceRate ?? 0}%`, color: '#0055A5' },
                  { label: 'Rata-rata Waktu AI', value: `${summary.avgValidationLatencyMs ?? 0} ms`, color: '#6366F1' },
                  { label: 'Total Retry AI', value: summary.totalRetries ?? 0, color: '#475569' }
                ].map((kpi, idx) => (
                  <View key={idx} style={tw`bg-white rounded-2xl p-4 border border-gray-100 shadow-sm min-w-[155px] flex-1`}>
                    <Text style={tw`text-gray-500 text-xs font-bold`}>{kpi.label}</Text>
                    <Text style={[tw`text-2xl font-black mt-1`, { color: kpi.color }]}>{kpi.value}</Text>
                  </View>
                ))}
              </View>

              {/* Period Comparison */}
              <View style={tw`bg-white rounded-2xl p-4 border border-gray-100 shadow-sm mb-4`}>
                <Text style={tw`text-gray-800 font-extrabold text-sm mb-2`}>Perbandingan Periode ({days} Hari)</Text>
                <Text style={tw`text-gray-600 text-xs`}>
                  Total Foto Periode Ini: {comparison.current?.total ?? 0} vs Periode Sebelumnya: {comparison.previous?.total ?? 0} (Delta: {comparison.totalDelta >= 0 ? `+${comparison.totalDelta}` : comparison.totalDelta})
                </Text>
                <Text style={tw`text-gray-600 text-xs mt-1`}>
                  Selisih Acceptance Rate: {comparison.acceptanceRateDelta >= 0 ? `+${comparison.acceptanceRateDelta}%` : `${comparison.acceptanceRateDelta}%`}
                </Text>
              </View>

              {/* Rejection Breakdown */}
              <View style={tw`bg-white rounded-2xl p-4 border border-gray-100 shadow-sm mb-4`}>
                <Text style={tw`text-gray-800 font-extrabold text-sm mb-2`}>Jenis Kesalahan Foto</Text>
                {Object.keys(analytics?.rejectionByType || {}).length === 0 ? (
                  <Text style={tw`text-gray-400 text-xs`}>Belum ada penolakan pada periode ini.</Text>
                ) : (
                  Object.entries(analytics.rejectionByType).map(([k, v]) => (
                    <View key={k} style={tw`flex-row justify-between py-1.5 border-b border-gray-100`}>
                      <Text style={tw`text-gray-700 font-bold text-xs`}>{k}</Text>
                      <Text style={tw`text-gray-900 font-extrabold text-xs`}>{v} foto</Text>
                    </View>
                  ))
                )}
              </View>

              {/* Top Rejected Items */}
              <View style={tw`bg-white rounded-2xl p-4 border border-gray-100 shadow-sm mb-4`}>
                <Text style={tw`text-gray-800 font-extrabold text-sm mb-2`}>Checklist dengan Penolakan Tertinggi</Text>
                {(analytics?.topRejectedItems || []).length === 0 ? (
                  <Text style={tw`text-gray-400 text-xs`}>Belum ada data pemeriksaan foto pada periode ini.</Text>
                ) : (
                  analytics.topRejectedItems.map((it, idx) => (
                    <View key={idx} style={tw`flex-row justify-between py-2 border-b border-gray-100`}>
                      <View style={tw`flex-1 pr-2`}>
                        <Text style={tw`text-gray-800 font-bold text-xs`}>{it.itemName}</Text>
                        <Text style={tw`text-gray-500 text-[11px]`}>Total: {it.total} • Valid: {it.valid} • Temuan FAIL: {it.findingsFail}</Text>
                      </View>
                      <Text style={tw`text-orange-700 font-extrabold text-xs`}>{it.rejectionRate}% ditolak</Text>
                    </View>
                  ))
                )}
              </View>

              {/* Top Failed Criteria */}
              <View style={tw`bg-white rounded-2xl p-4 border border-gray-100 shadow-sm mb-4`}>
                <Text style={tw`text-gray-800 font-extrabold text-sm mb-2`}>Kriteria Paling Sering Gagal</Text>
                {(analytics?.topFailedCriteria || []).length === 0 ? (
                  <Text style={tw`text-gray-400 text-xs`}>Belum ada kriteria yang gagal pada periode ini.</Text>
                ) : (
                  analytics.topFailedCriteria.map((cr, idx) => (
                    <View key={idx} style={tw`flex-row justify-between py-2 border-b border-gray-100`}>
                      <Text style={tw`text-gray-800 font-bold text-xs flex-1 pr-2`}>{cr.criterionName} [{cr.validationType}]</Text>
                      <Text style={tw`text-red-700 font-extrabold text-xs`}>{cr.failCount} FAIL / {cr.unableCount} UNABLE</Text>
                    </View>
                  ))
                )}
              </View>

              {/* Vehicle Stats */}
              <View style={tw`bg-white rounded-2xl p-4 border border-gray-100 shadow-sm`}>
                <Text style={tw`text-gray-800 font-extrabold text-sm mb-2`}>Statistik Berdasarkan Kendaraan</Text>
                {(analytics?.vehicleStatistics || []).length === 0 ? (
                  <Text style={tw`text-gray-400 text-xs`}>Belum ada statistik kendaraan pada periode ini.</Text>
                ) : (
                  analytics.vehicleStatistics.map((vs, idx) => (
                    <View key={idx} style={tw`flex-row justify-between py-2 border-b border-gray-100`}>
                      <Text style={tw`text-gray-800 font-bold text-xs`}>{vs.noPolisi}</Text>
                      <Text style={tw`text-gray-600 text-xs`}>
                        {vs.totalPhotos} foto • {vs.valid} valid • {vs.damageFindings} temuan FAIL
                      </Text>
                    </View>
                  ))
                )}
              </View>
            </ScrollView>
          )}
        </View>
      </SafeAreaView>
    </View>
  );
}
