import React, { useEffect, useRef, useState } from 'react';
import {
  Modal,
  View,
  Text,
  Image,
  TouchableOpacity,
  ActivityIndicator,
  ScrollView
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { LinearGradient } from 'expo-linear-gradient';
import tw from 'twrnc';
import { Ionicons } from '@expo/vector-icons';
import CameraFlashControl from './CameraFlashControl';
import { FLASH_MODES } from '../utils/cameraFlashHelper';
import {
  uploadSessionEvidence,
  retakeEvidence,
  retryEvidenceValidation,
  fetchEvidenceStatus
} from '../utils/diisService';
import {
  translateEvidenceStatus,
  translateInspectionFinding,
  getEvidenceStatusColors,
  isEvidenceRejected
} from '../utils/diisHelper';

/**
 * Smart Camera Per-Item DIIS (Camera-Only Live Capture).
 * Menampilkan instruksi admin, sudut wajib, indikator kualitas, preview, upload privat,
 * status validasi AI real-time, serta tombol Retake / Retry tanpa jalur bypass manual.
 */
export default function DiisSmartCameraModal({
  visible,
  onClose,
  sessionId,
  itemVersion,
  photoRequirement,
  existingEvidence = null,
  location = null,
  locationAddress = null,
  onEvidenceUpdated
}) {
  const [permission, requestPermission] = useCameraPermissions();
  const [flashMode, setFlashMode] = useState(FLASH_MODES.OFF);
  const [capturing, setCapturing] = useState(false);
  const [previewPhoto, setPreviewPhoto] = useState(null);
  const [pipelineStage, setPipelineStage] = useState('IDLE'); // IDLE | UPLOADING | POLLING | RESULT
  const [currentEvidence, setCurrentEvidence] = useState(existingEvidence);
  const [errorMsg, setErrorMsg] = useState(null);
  const cameraRef = useRef(null);
  const isMountedRef = useRef(true);
  const pollTimerRef = useRef(null);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      if (pollTimerRef.current) clearInterval(pollTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (visible) {
      setCapturing(false);
      setPreviewPhoto(null);
      setErrorMsg(null);
      setFlashMode(FLASH_MODES.OFF);
      setCurrentEvidence(existingEvidence);
      setPipelineStage(existingEvidence ? 'RESULT' : 'IDLE');
    } else if (pollTimerRef.current) {
      clearInterval(pollTimerRef.current);
    }
  }, [visible, existingEvidence]);

  const startStatusPolling = (evId) => {
    if (pollTimerRef.current) clearInterval(pollTimerRef.current);
    setPipelineStage('POLLING');

    let ticks = 0;
    pollTimerRef.current = setInterval(async () => {
      ticks++;
      try {
        const res = await fetchEvidenceStatus(evId);
        if (!isMountedRef.current) return;
        setCurrentEvidence(prev => ({
          ...(prev || {}),
          id: evId,
          validationStatus: res.validationStatus,
          inspectionFinding: res.inspectionFinding,
          confidence: res.confidence,
          rejectionReason: res.rejectionReason,
          retakeInstructions: res.retakeInstructions || [],
          damageIndications: res.damageIndications || []
        }));

        if (res.validationStatus !== 'PROCESSING' && res.validationStatus !== 'PENDING') {
          clearInterval(pollTimerRef.current);
          setPipelineStage('RESULT');
          onEvidenceUpdated?.(res);
        } else if (ticks >= 25) {
          clearInterval(pollTimerRef.current);
          setPipelineStage('RESULT');
          onEvidenceUpdated?.(res);
        }
      } catch (_) {
        if (ticks >= 25) {
          clearInterval(pollTimerRef.current);
          setPipelineStage('RESULT');
        }
      }
    }, 1500);
  };

  const handleCapture = async () => {
    if (capturing || !cameraRef.current) return;
    setCapturing(true);
    setErrorMsg(null);
    try {
      const photo = await cameraRef.current.takePictureAsync({ quality: 0.8 });
      if (!isMountedRef.current) return;
      if (!photo?.uri) {
        setErrorMsg('Gagal menangkap foto dari kamera.');
        setCapturing(false);
        return;
      }
      setPreviewPhoto({
        uri: photo.uri,
        mimeType: 'image/jpeg',
        fileName: `diis_${Date.now()}.jpg`,
        captureTimestamp: new Date().toISOString()
      });
      setCapturing(false);
    } catch (err) {
      if (!isMountedRef.current) return;
      setErrorMsg(err?.message || 'Gagal mengambil foto');
      setCapturing(false);
    }
  };

  const handleUploadAndValidate = async () => {
    if (!previewPhoto || !sessionId || !itemVersion) return;
    setPipelineStage('UPLOADING');
    setErrorMsg(null);

    try {
      const payload = {
        itemVersionId: itemVersion.id,
        photoRequirementId: photoRequirement?.id || null,
        angle: photoRequirement?.requiredAngle || 'Sesuai Instruksi',
        partName: photoRequirement?.label || itemVersion.name,
        gpsLat: location?.latitude ?? null,
        gpsLng: location?.longitude ?? null,
        gpsAddress: locationAddress || null,
        captureTimestamp: previewPhoto.captureTimestamp,
        photo: previewPhoto
      };

      const uploadedEv = currentEvidence?.id && isEvidenceRejected(currentEvidence.validationStatus)
        ? await retakeEvidence(currentEvidence.id, payload)
        : await uploadSessionEvidence(sessionId, payload);

      if (!isMountedRef.current) return;
      setCurrentEvidence(uploadedEv);
      setPreviewPhoto(null);

      if (uploadedEv.validationStatus === 'PROCESSING' || uploadedEv.validationStatus === 'PENDING') {
        startStatusPolling(uploadedEv.id);
      } else {
        setPipelineStage('RESULT');
        onEvidenceUpdated?.(uploadedEv);
      }
    } catch (err) {
      if (!isMountedRef.current) return;
      setErrorMsg(err?.response?.data?.error || err?.message || 'Gagal mengunggah bukti foto.');
      setPipelineStage('IDLE');
    }
  };

  const handleRetryValidation = async () => {
    if (!currentEvidence?.id) return;
    setErrorMsg(null);
    setPipelineStage('POLLING');
    try {
      const updated = await retryEvidenceValidation(currentEvidence.id);
      if (!isMountedRef.current) return;
      setCurrentEvidence(updated);
      if (updated.validationStatus === 'PROCESSING' || updated.validationStatus === 'PENDING') {
        startStatusPolling(updated.id);
      } else {
        setPipelineStage('RESULT');
        onEvidenceUpdated?.(updated);
      }
    } catch (err) {
      if (!isMountedRef.current) return;
      setErrorMsg(err?.response?.data?.error || err?.message || 'Gagal mengulangi validasi AI.');
      setPipelineStage('RESULT');
    }
  };

  if (!visible || !itemVersion) return null;

  const statusColors = currentEvidence
    ? getEvidenceStatusColors(currentEvidence.validationStatus, currentEvidence.inspectionFinding)
    : getEvidenceStatusColors('WAIT_UPLOAD');

  const requiredAngle = photoRequirement?.requiredAngle || 'Sesuai Instruksi';
  const instructionText = photoRequirement?.instruction || itemVersion.instruction || `Ambil foto jelas bagian ${itemVersion.name}.`;

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="fullScreen" onRequestClose={onClose}>
      <SafeAreaView style={tw`flex-1 bg-black`} edges={['top', 'bottom', 'left', 'right']}>
        {!permission ? (
          <View style={tw`flex-1 bg-black justify-center items-center`}>
            <ActivityIndicator size="large" color="#FFFFFF" />
          </View>
        ) : !permission.granted ? (
          <View style={tw`flex-1 justify-center items-center bg-black px-6`}>
            <Ionicons name="camera-outline" size={44} color="#FFFFFF" style={tw`mb-3`} />
            <Text style={tw`text-white font-bold text-base text-center mb-2`}>Izin Kamera Wajib Diperlukan</Text>
            <Text style={tw`text-slate-300 text-xs text-center mb-6 leading-5`}>
              DIIS hanya mengizinkan pengambilan foto langsung dari kamera aplikasi (tidak melalui galeri).
            </Text>
            <TouchableOpacity onPress={requestPermission} style={tw`bg-[#0055A5] px-6 py-3 rounded-2xl mb-3`}>
              <Text style={tw`text-white font-bold text-sm`}>Berikan Izin Kamera</Text>
            </TouchableOpacity>
            <TouchableOpacity onPress={onClose} style={tw`bg-white/10 px-6 py-3 rounded-2xl`}>
              <Text style={tw`text-white font-semibold text-sm`}>Tutup</Text>
            </TouchableOpacity>
          </View>
        ) : pipelineStage === 'UPLOADING' || pipelineStage === 'POLLING' || (pipelineStage === 'RESULT' && currentEvidence) ? (
          <View style={tw`flex-1 bg-[#0F172A]`}>
            <View style={tw`flex-row items-center justify-between px-5 py-4 border-b border-white/10`}>
              <Text style={tw`text-white font-extrabold text-base flex-1`} numberOfLines={1}>
                {itemVersion.name}
              </Text>
              <TouchableOpacity onPress={onClose} style={tw`bg-white/10 p-2 rounded-full`}>
                <Ionicons name="close" size={20} color="#FFFFFF" />
              </TouchableOpacity>
            </View>

            <ScrollView contentContainerStyle={tw`p-5 pb-12`}>
              <View style={[tw`rounded-2xl p-5 border mb-4`, { backgroundColor: statusColors.bg, borderColor: statusColors.border }]}>
                <View style={tw`flex-row items-center mb-2`}>
                  {(pipelineStage === 'UPLOADING' || pipelineStage === 'POLLING') && (
                    <ActivityIndicator size="small" color={statusColors.text} style={tw`mr-2`} />
                  )}
                  <Text style={[tw`font-extrabold text-sm`, { color: statusColors.text }]}>
                    {pipelineStage === 'UPLOADING'
                      ? 'Mengunggah Bukti Foto...'
                      : pipelineStage === 'POLLING'
                        ? (currentEvidence?.validationStatus === 'PENDING' ? 'Menunggu AI' : 'AI Memeriksa Foto...')
                        : translateEvidenceStatus(currentEvidence?.validationStatus)}
                  </Text>
                </View>

                {currentEvidence?.inspectionFinding && (
                  <Text style={tw`text-slate-900 font-bold text-xs mb-1`}>
                    Hasil Pemeriksaan: {translateInspectionFinding(currentEvidence.inspectionFinding)}
                  </Text>
                )}

                {currentEvidence?.rejectionReason && (
                  <Text style={tw`text-slate-800 text-xs mt-1 leading-5`}>
                    Alasan: {currentEvidence.rejectionReason}
                  </Text>
                )}

                {(currentEvidence?.retakeInstructions || []).map((ri, idx) => (
                  <Text key={idx} style={tw`text-slate-800 text-xs mt-1`}>• {ri}</Text>
                ))}
              </View>

              {errorMsg && (
                <View style={tw`bg-red-900/60 border border-red-400 rounded-xl p-3 mb-4`}>
                  <Text style={tw`text-red-200 text-xs font-semibold`}>{errorMsg}</Text>
                </View>
              )}

              {(currentEvidence?.damageIndications || []).length > 0 && (
                <View style={tw`bg-amber-950/70 border border-amber-400/50 rounded-2xl p-4 mb-4`}>
                  <Text style={tw`text-amber-300 font-bold text-xs uppercase mb-1`}>
                    Indikasi Kerusakan Visual Ditemukan
                  </Text>
                  <Text style={tw`text-amber-100 text-xs mb-2`}>
                    Bukti foto DITERIMA (VALID), dan temuan kerusakan otomatis dicatat pada inspeksi.
                  </Text>
                  {currentEvidence.damageIndications.map((d, idx) => (
                    <Text key={idx} style={tw`text-white text-xs mt-1`}>
                      • {d.object} ({d.damageType}): {d.description}
                    </Text>
                  ))}
                </View>
              )}

              <View style={tw`flex-row gap-3 mt-2`}>
                <TouchableOpacity
                  onPress={() => {
                    setPreviewPhoto(null);
                    setPipelineStage('IDLE');
                  }}
                  style={tw`flex-1 bg-white/10 py-3.5 rounded-2xl items-center border border-white/20`}
                >
                  <Text style={tw`text-white font-bold text-sm`}>Ambil Foto Ulang</Text>
                </TouchableOpacity>

                {currentEvidence?.validationStatus === 'AI_ERROR' && (
                  <TouchableOpacity
                    onPress={handleRetryValidation}
                    style={tw`flex-1 bg-[#0055A5] py-3.5 rounded-2xl items-center`}
                  >
                    <Text style={tw`text-white font-bold text-sm`}>Coba Validasi Ulang</Text>
                  </TouchableOpacity>
                )}

                {currentEvidence?.validationStatus === 'VALID' && (
                  <TouchableOpacity
                    onPress={onClose}
                    style={tw`flex-1 bg-[#00A651] py-3.5 rounded-2xl items-center`}
                  >
                    <Text style={tw`text-white font-bold text-sm`}>Selesai & Lanjut</Text>
                  </TouchableOpacity>
                )}
              </View>
            </ScrollView>
          </View>
        ) : previewPhoto ? (
          <View style={tw`flex-1 bg-black relative`}>
            <Image source={{ uri: previewPhoto.uri }} style={tw`w-full h-full absolute inset-0`} resizeMode="contain" />
            <View style={tw`absolute top-12 left-5 right-5 bg-black/75 p-3.5 rounded-2xl border border-white/20`}>
              <Text style={tw`text-white font-bold text-xs`}>{itemVersion.name}</Text>
              <Text style={tw`text-emerald-300 text-[11px] mt-0.5`}>Sudut: {requiredAngle}</Text>
            </View>
            <View style={tw`absolute bottom-10 w-full px-6 flex-row gap-4`}>
              <TouchableOpacity
                onPress={() => setPreviewPhoto(null)}
                style={tw`flex-1 bg-white/15 py-4 rounded-2xl items-center border border-white/25`}
              >
                <Text style={tw`text-white font-extrabold text-sm`}>ULANGI</Text>
              </TouchableOpacity>
              <TouchableOpacity onPress={handleUploadAndValidate} style={tw`flex-1 rounded-2xl overflow-hidden`}>
                <LinearGradient colors={['#00A651', '#007A3D']} style={tw`py-4 items-center justify-center`}>
                  <Text style={tw`text-white font-extrabold text-sm`}>UNGGAH & VALIDASI AI</Text>
                </LinearGradient>
              </TouchableOpacity>
            </View>
          </View>
        ) : (
          <View style={tw`flex-1 bg-black relative`}>
            <CameraView
              style={tw`absolute inset-0`}
              facing="back"
              ref={cameraRef}
              enableTorch={flashMode === FLASH_MODES.ON}
              flash={flashMode === FLASH_MODES.AUTO ? 'auto' : (flashMode === FLASH_MODES.ON ? 'on' : 'off')}
            />

            <TouchableOpacity onPress={onClose} style={tw`absolute top-12 left-5 bg-black/60 p-3 rounded-full z-20`}>
              <Ionicons name="arrow-back" size={22} color="white" />
            </TouchableOpacity>

            <CameraFlashControl mode={flashMode} onModeChange={setFlashMode} style={tw`absolute top-12 right-5 z-20`} />

            {/* Panduan Item & Sudut Admin */}
            <View style={tw`absolute top-26 left-5 right-5 bg-black/75 p-4 rounded-2xl border border-white/20 z-10`}>
              <Text style={tw`text-white font-extrabold text-sm`}>{itemVersion.name}</Text>
              <Text style={tw`text-emerald-300 font-bold text-xs mt-1`}>Sudut Wajib: {requiredAngle}</Text>
              <Text style={tw`text-slate-200 text-xs mt-1 leading-4`}>{instructionText}</Text>
              <Text style={tw`text-sky-300 text-[11px] font-bold mt-2`}>
                AI: {itemVersion.aiValidationEnabled ? 'Menunggu Foto (Live Capture Wajib)' : 'Foto Dokumentasi Wajib'}
              </Text>
            </View>

            {errorMsg && (
              <View style={tw`absolute bottom-36 left-6 right-6 bg-red-600/90 p-3 rounded-2xl z-20`}>
                <Text style={tw`text-white text-xs text-center font-bold`}>{errorMsg}</Text>
              </View>
            )}

            <View style={tw`absolute bottom-10 w-full items-center z-20`}>
              <TouchableOpacity
                onPress={handleCapture}
                disabled={capturing}
                style={tw`w-20 h-20 bg-white rounded-full border-4 border-gray-300 items-center justify-center`}
              >
                {capturing ? (
                  <ActivityIndicator size="small" color="#0055A5" />
                ) : (
                  <View style={tw`w-14 h-14 rounded-full bg-white border-2 border-gray-400`} />
                )}
              </TouchableOpacity>
            </View>
          </View>
        )}
      </SafeAreaView>
    </Modal>
  );
}
