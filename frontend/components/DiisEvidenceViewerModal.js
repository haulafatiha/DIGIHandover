import React from 'react';
import { Modal, View, Text, ScrollView, TouchableOpacity } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import tw from 'twrnc';
import { Ionicons } from '@expo/vector-icons';
import AuthenticatedEvidenceImage from './AuthenticatedEvidenceImage';
import {
  translateEvidenceStatus,
  translateInspectionFinding,
  getEvidenceStatusColors
} from '../utils/diisHelper';

export default function DiisEvidenceViewerModal({ visible, evidence, onClose }) {
  if (!visible || !evidence) return null;

  const statusColors = getEvidenceStatusColors(evidence.validationStatus, evidence.inspectionFinding);
  const latestVr = evidence.validationResults?.[0] || null;
  const checks = latestVr?.criteriaChecks || [];
  const damages = evidence.damageIndications || latestVr?.damageDetections || [];
  const attempts = evidence.validationAttempts || [];

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="fullScreen" onRequestClose={onClose}>
      <SafeAreaView style={tw`flex-1 bg-[#0F172A]`}>
        {/* Header */}
        <View style={tw`flex-row items-center justify-between px-5 py-4 border-b border-white/10`}>
          <View style={tw`flex-1 pr-3`}>
            <Text style={tw`text-white font-extrabold text-base`} numberOfLines={1}>
              {evidence.partName || 'Bukti Foto Inspeksi'}
            </Text>
            <Text style={tw`text-slate-400 text-xs mt-0.5`}>
              Sudut: {evidence.angle || '-'} • ID: {evidence.id}
            </Text>
          </View>
          <TouchableOpacity onPress={onClose} style={tw`bg-white/10 p-2.5 rounded-full`}>
            <Ionicons name="close" size={22} color="#FFFFFF" />
          </TouchableOpacity>
        </View>

        <ScrollView contentContainerStyle={tw`p-5 pb-12`}>
          {/* Preview Image */}
          <View style={tw`w-full h-72 rounded-2xl overflow-hidden bg-black border border-white/10 mb-4`}>
            <AuthenticatedEvidenceImage
              evidenceId={evidence.id}
              variant="preview"
              style={tw`w-full h-full bg-black`}
              resizeMode="contain"
            />
          </View>

          {/* Status & Finding Badges */}
          <View style={tw`flex-row flex-wrap gap-2 mb-4`}>
            <View style={[tw`px-3 py-1.5 rounded-full border`, { backgroundColor: statusColors.bg, borderColor: statusColors.border }]}>
              <Text style={[tw`text-xs font-extrabold`, { color: statusColors.text }]}>
                Bukti: {translateEvidenceStatus(evidence.validationStatus)}
              </Text>
            </View>
            {evidence.inspectionFinding && (
              <View style={tw`px-3 py-1.5 rounded-full ${evidence.inspectionFinding === 'FAIL' ? 'bg-red-500/20 border border-red-400' : 'bg-emerald-500/20 border border-emerald-400'}`}>
                <Text style={tw`text-xs font-extrabold ${evidence.inspectionFinding === 'FAIL' ? 'text-red-300' : 'text-emerald-300'}`}>
                  {translateInspectionFinding(evidence.inspectionFinding)}
                </Text>
              </View>
            )}
            {evidence.isDuplicateSuspect && (
              <View style={tw`px-3 py-1.5 rounded-full bg-amber-500/20 border border-amber-400`}>
                <Text style={tw`text-xs font-extrabold text-amber-300`}>
                  Terindikasi Duplikat Foto
                </Text>
              </View>
            )}
          </View>

          {/* Metadata Audit */}
          <View style={tw`bg-slate-800/80 rounded-2xl p-4 border border-white/10 mb-4`}>
            <Text style={tw`text-slate-300 font-bold text-xs uppercase tracking-wider mb-2`}>
              Integritas & Audit Bukti
            </Text>
            <Text style={tw`text-slate-300 text-xs mb-1`}>
              Provider / Model: <Text style={tw`text-white font-semibold`}>{evidence.aiProvider || '-'} / {evidence.aiModel || '-'}</Text>
            </Text>
            <Text style={tw`text-slate-300 text-xs mb-1`}>
              Confidence Global: <Text style={tw`text-white font-semibold`}>{evidence.confidence != null ? `${Math.round(evidence.confidence * 100)}%` : '-'}</Text>
            </Text>
            <Text style={tw`text-slate-300 text-xs mb-1`}>
              Latency AI: <Text style={tw`text-white font-semibold`}>{latestVr?.latencyMs != null ? `${latestVr.latencyMs} ms` : '-'}</Text>
            </Text>
            <Text style={tw`text-slate-400 text-[11px] mt-1`} numberOfLines={2}>
              SHA-256: {evidence.sha256Hash || '-'}
            </Text>
          </View>

          {/* Alasan Penolakan / Retake */}
          {evidence.rejectionReason && (
            <View style={tw`bg-orange-950/60 rounded-2xl p-4 border border-orange-500/40 mb-4`}>
              <Text style={tw`text-orange-300 font-bold text-xs uppercase mb-1`}>Alasan Penolakan Bukti</Text>
              <Text style={tw`text-white text-xs leading-5`}>{evidence.rejectionReason}</Text>
              {(evidence.retakeInstructions || []).map((inst, idx) => (
                <Text key={idx} style={tw`text-orange-200 text-xs mt-1`}>• {inst}</Text>
              ))}
            </View>
          )}

          {/* Indikasi Kerusakan Visual */}
          {damages.length > 0 && (
            <View style={tw`bg-red-950/60 rounded-2xl p-4 border border-red-500/40 mb-4`}>
              <Text style={tw`text-red-300 font-bold text-xs uppercase mb-2`}>Indikasi Kerusakan Terdeteksi AI (Visual)</Text>
              {damages.map((d, idx) => (
                <View key={idx} style={tw`bg-black/30 rounded-xl p-3 mb-2 border border-white/5`}>
                  <Text style={tw`text-white font-bold text-xs`}>{d.object} • {d.damageType}</Text>
                  <Text style={tw`text-red-200 text-xs mt-0.5`}>Lokasi: {d.visualLocation || '-'} ({d.confidence != null ? `${Math.round(d.confidence * 100)}%` : '-'})</Text>
                  <Text style={tw`text-slate-300 text-xs mt-1`}>{d.description}</Text>
                </View>
              ))}
            </View>
          )}

          {/* Evaluasi Per-Kriteria Admin */}
          {checks.length > 0 && (
            <View style={tw`bg-slate-800/80 rounded-2xl p-4 border border-white/10 mb-4`}>
              <Text style={tw`text-slate-300 font-bold text-xs uppercase tracking-wider mb-2`}>
                Hasil Evaluasi Kriteria Admin ({checks.length})
              </Text>
              {checks.map((c, idx) => (
                <View key={idx} style={tw`py-2 border-b border-white/10`}>
                  <View style={tw`flex-row justify-between items-center`}>
                    <Text style={tw`text-white font-bold text-xs flex-1 pr-2`}>{c.criterionName || c.criterionId}</Text>
                    <View style={tw`px-2 py-0.5 rounded ${c.status === 'PASS' ? 'bg-emerald-500/20' : c.status === 'FAIL' ? 'bg-red-500/20' : 'bg-amber-500/20'}`}>
                      <Text style={tw`text-[10px] font-bold ${c.status === 'PASS' ? 'text-emerald-300' : c.status === 'FAIL' ? 'text-red-300' : 'text-amber-300'}`}>
                        {c.status}
                      </Text>
                    </View>
                  </View>
                  <Text style={tw`text-slate-400 text-[11px] mt-1`}>{c.reason}</Text>
                </View>
              ))}
            </View>
          )}

          {/* Riwayat Percobaan AI */}
          {attempts.length > 0 && (
            <View style={tw`bg-slate-800/80 rounded-2xl p-4 border border-white/10`}>
              <Text style={tw`text-slate-300 font-bold text-xs uppercase tracking-wider mb-2`}>
                Riwayat Percobaan Validasi AI ({attempts.length})
              </Text>
              {attempts.map((a, idx) => (
                <Text key={idx} style={tw`text-slate-300 text-xs py-1`}>
                  Attempt #{a.attemptNumber}: {a.status} ({a.queueMode || 'inline'}) {a.evidenceStatus ? `→ ${a.evidenceStatus}` : ''} {a.latencyMs ? `[${a.latencyMs}ms]` : ''}
                </Text>
              ))}
            </View>
          )}
        </ScrollView>
      </SafeAreaView>
    </Modal>
  );
}
