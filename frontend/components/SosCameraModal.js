import React, { useEffect, useRef, useState } from 'react';
import {
  Modal,
  View,
  Text,
  Image,
  TouchableOpacity,
  ActivityIndicator,
  Platform,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { CameraView, useCameraPermissions } from 'expo-camera';
import * as Location from 'expo-location';
import { LinearGradient } from 'expo-linear-gradient';
import tw from 'twrnc';
import { Ionicons } from '@expo/vector-icons';
import CameraFlashControl from './CameraFlashControl';
import { FLASH_MODES } from '../utils/cameraFlashHelper';
import { reverseGeocodeCoords } from '../utils/geocodingHelper';
import { extractDataUriMime } from '../utils/sosHelper';

const formatCameraTimestamp = (date = new Date()) => {
  const dd = String(date.getDate()).padStart(2, '0');
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const yyyy = date.getFullYear();
  const hh = String(date.getHours()).padStart(2, '0');
  const min = String(date.getMinutes()).padStart(2, '0');
  return `${dd}/${mm}/${yyyy} ${hh}:${min}`;
};

export default function SosCameraModal({
  visible,
  onClose,
  onCapture,
  photoCount = 0,
  maxPhotos = 3,
  coords = null,
  locationAddress = null,
}) {
  const [permission, requestPermission] = useCameraPermissions();
  const [flashMode, setFlashMode] = useState(FLASH_MODES.OFF);
  const [capturing, setCapturing] = useState(false);
  const [previewPhoto, setPreviewPhoto] = useState(null);
  const [cameraError, setCameraError] = useState(null);
  const cameraRef = useRef(null);
  const isMountedRef = useRef(true);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (visible) {
      setCapturing(false);
      setPreviewPhoto(null);
      setCameraError(null);
      setFlashMode(FLASH_MODES.OFF);
    }
  }, [visible]);

  const handleTakePicture = async () => {
    if (capturing || !cameraRef.current) return;
    setCapturing(true);
    setCameraError(null);

    try {
      const photo = await cameraRef.current.takePictureAsync({
        quality: 0.8,
      });

      if (!isMountedRef.current) return;

      if (!photo?.uri) {
        setCameraError('Gagal menangkap gambar dari kamera. Silakan coba lagi.');
        setCapturing(false);
        return;
      }

      const dataMime = extractDataUriMime(photo.uri);
      const mimeType = dataMime || 'image/jpeg';
      const ext = mimeType === 'image/png' ? 'png' : (mimeType === 'image/webp' ? 'webp' : 'jpg');
      const timestampStr = formatCameraTimestamp(new Date());

      // Gunakan koordinat dari SosTriggerModal atau fallback cepat dari last known position
      let activeCoords = coords;
      if (!activeCoords) {
        const lastPos = await Location.getLastKnownPositionAsync({ maxAge: 120000 }).catch(() => null);
        if (lastPos?.coords?.latitude != null && lastPos?.coords?.longitude != null) {
          activeCoords = {
            latitude: lastPos.coords.latitude,
            longitude: lastPos.coords.longitude,
          };
        }
      }

      if (!isMountedRef.current) return;

      const locStr = activeCoords
        ? `Lat: ${Number(activeCoords.latitude).toFixed(5)}, Lng: ${Number(activeCoords.longitude).toFixed(5)}`
        : 'Lokasi tidak ditemukan';

      const initialAddress = locationAddress || (activeCoords ? 'Alamat sedang dideteksi...' : 'Alamat tidak tersedia');

      setPreviewPhoto({
        uri: photo.uri,
        width: photo.width,
        height: photo.height,
        mimeType,
        fileName: `sos_cam_${Date.now()}.${ext}`,
        locStr,
        addressStr: initialAddress,
        timestampStr,
      });
      setCapturing(false);

      if (activeCoords && !locationAddress) {
        reverseGeocodeCoords(activeCoords.latitude, activeCoords.longitude)
          .then((geo) => {
            if (!isMountedRef.current) return;
            const resolved = geo?.isSuccess && geo?.address ? geo.address : 'Alamat tidak tersedia';
            setPreviewPhoto((prev) => (prev ? { ...prev, addressStr: resolved } : prev));
          })
          .catch(() => {
            if (!isMountedRef.current) return;
            setPreviewPhoto((prev) => (prev ? { ...prev, addressStr: 'Alamat tidak tersedia' } : prev));
          });
      }
    } catch (err) {
      if (!isMountedRef.current) return;
      setCameraError('Gagal mengambil foto: ' + (err?.message || 'terjadi kesalahan kamera'));
      setCapturing(false);
    }
  };

  const handleSavePreview = () => {
    if (!previewPhoto) return;
    onCapture?.(previewPhoto);
    setPreviewPhoto(null);
    onClose?.();
  };

  if (!visible) return null;

  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="fullScreen"
      onRequestClose={onClose}
    >
      <SafeAreaView style={tw`flex-1 bg-black`} edges={['top', 'bottom', 'left', 'right']}>
        {!permission ? (
          <View style={tw`flex-1 bg-black justify-center items-center`}>
            <ActivityIndicator size="large" color="#FFFFFF" />
          </View>
        ) : !permission.granted ? (
          <View style={tw`flex-1 justify-center items-center bg-black px-6`}>
            <View style={tw`w-16 h-16 rounded-full bg-white/10 items-center justify-center mb-4`}>
              <Ionicons name="camera-outline" size={32} color="#FFFFFF" />
            </View>
            <Text style={tw`text-white text-center font-bold text-base mb-2`}>
              Izin Kamera Diperlukan
            </Text>
            <Text style={tw`text-gray-300 text-center text-xs leading-5 mb-6`}>
              DIGI Handover memerlukan akses kamera untuk mengambil foto kondisi darurat secara langsung.
            </Text>
            <TouchableOpacity
              onPress={requestPermission}
              style={tw`bg-[#0055A5] px-6 py-3.5 rounded-2xl mb-3 w-full max-w-xs items-center`}
            >
              <Text style={tw`text-white font-bold text-sm`}>Berikan Izin Kamera</Text>
            </TouchableOpacity>
            <TouchableOpacity
              onPress={onClose}
              style={tw`bg-white/15 px-6 py-3 rounded-2xl w-full max-w-xs items-center`}
            >
              <Text style={tw`text-white font-semibold text-sm`}>Batal</Text>
            </TouchableOpacity>
          </View>
        ) : previewPhoto ? (
          <View style={tw`flex-1 bg-black relative`}>
            <Image
              source={{ uri: previewPhoto.uri }}
              style={tw`w-full h-full absolute inset-0`}
              resizeMode="contain"
            />

            {/* WATERMARK OVERLAY LOKASI & WAKTU PADA PREVIEW */}
            <View style={tw`absolute bottom-36 left-6 right-6 bg-black/75 p-4 rounded-2xl border border-white/20 shadow-2xl`}>
              <View style={tw`flex-row items-center mb-1`}>
                <Ionicons name="location" size={14} color="#2ECC71" style={tw`mr-1.5`} />
                <Text style={tw`text-white font-bold text-xs flex-1`}>{previewPhoto.locStr}</Text>
              </View>
              {previewPhoto.addressStr ? (
                <Text style={tw`text-emerald-300 font-semibold text-[11px] mb-1.5 leading-snug`} numberOfLines={2}>
                  📍 {previewPhoto.addressStr}
                </Text>
              ) : null}
              <View style={tw`flex-row items-center`}>
                <Ionicons name="time" size={14} color="#2ECC71" style={tw`mr-1.5`} />
                <Text style={tw`text-white font-bold text-xs`}>{previewPhoto.timestampStr}</Text>
              </View>
            </View>

            {/* TOMBOL BATAL / TUTUP PREVIEW */}
            <TouchableOpacity
              style={tw`absolute top-12 left-6 bg-black/50 p-3 rounded-full border border-white/20 z-10`}
              onPress={() => {
                setPreviewPhoto(null);
                onClose?.();
              }}
            >
              <Ionicons name="close" size={24} color="white" />
            </TouchableOpacity>

            <View style={tw`absolute top-12 left-0 right-0 items-center px-4`} pointerEvents="none">
              <LinearGradient
                colors={['#00A651', '#007A3D']}
                style={tw`px-6 py-3 rounded-full shadow-2xl border border-white/20`}
              >
                <Text style={tw`text-white font-extrabold tracking-wider text-xs`}>
                  HASIL FOTO DARURAT ({Math.min(photoCount + 1, maxPhotos)}/{maxPhotos})
                </Text>
              </LinearGradient>
            </View>

            <View style={tw`absolute bottom-10 w-full px-6 flex-row justify-between gap-4`}>
              <TouchableOpacity
                style={tw`flex-1 bg-white/10 py-4 rounded-2xl items-center border border-white/20 flex-row justify-center`}
                onPress={() => setPreviewPhoto(null)}
              >
                <Ionicons name="refresh" size={22} color="white" style={tw`mr-2`} />
                <Text style={tw`text-white font-extrabold text-base tracking-wide`}>ULANGI</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={tw`flex-1 rounded-2xl overflow-hidden shadow-2xl`}
                onPress={handleSavePreview}
              >
                <LinearGradient
                  colors={['#00A651', '#007A3D']}
                  style={tw`py-4 items-center flex-row justify-center h-full`}
                >
                  <Ionicons name="checkmark-done" size={22} color="white" style={tw`mr-2`} />
                  <Text style={tw`text-white font-extrabold text-base tracking-wide`}>SIMPAN</Text>
                </LinearGradient>
              </TouchableOpacity>
            </View>
          </View>
        ) : (
          <View
            style={[
              tw`flex-1 bg-black relative`,
              Platform.OS === 'web' ? { height: '100vh', maxHeight: '100vh', overflow: 'hidden' } : {},
            ]}
          >
            <CameraView
              style={tw`absolute inset-0`}
              facing="back"
              ref={cameraRef}
              enableTorch={flashMode === FLASH_MODES.ON}
              flash={flashMode === FLASH_MODES.AUTO ? 'auto' : (flashMode === FLASH_MODES.ON ? 'on' : 'off')}
            />

            {/* Tombol Kembali pojok kiri atas (gaya ScannerScreen) */}
            <TouchableOpacity
              style={tw`absolute top-12 left-6 bg-black/50 p-3 rounded-full flex-row items-center z-20`}
              onPress={onClose}
              disabled={capturing}
            >
              <Ionicons name="arrow-back" size={24} color="white" />
            </TouchableOpacity>

            {/* Badge counter foto di tengah atas */}
            <View style={tw`absolute top-13 left-0 right-0 items-center z-10`} pointerEvents="none">
              <View style={tw`bg-black/60 px-4 py-1.5 rounded-full`}>
                <Text style={tw`text-white font-bold text-xs`}>
                  Foto Kondisi Darurat ({Math.min(photoCount + 1, maxPhotos)}/{maxPhotos})
                </Text>
              </View>
            </View>

            {/* Kontrol Flash/Senter pojok kanan atas (gaya ScannerScreen) */}
            <CameraFlashControl
              mode={flashMode}
              onModeChange={setFlashMode}
              style={tw`absolute top-12 right-6 z-20`}
            />

            {/* Pesan error jika kamera gagal capture */}
            {cameraError && (
              <View style={tw`absolute bottom-36 left-6 right-6 items-center z-20`}>
                <View style={tw`bg-red-600/90 px-4 py-2.5 rounded-2xl`}>
                  <Text style={tw`text-white text-xs font-semibold text-center`}>
                    {cameraError}
                  </Text>
                </View>
              </View>
            )}

            {/* Tombol Shutter di tengah bawah */}
            <View style={tw`absolute bottom-12 w-full flex-row justify-center items-center z-20`}>
              <TouchableOpacity
                onPress={handleTakePicture}
                disabled={capturing}
                style={[
                  tw`w-20 h-20 bg-white rounded-full border-4 border-gray-300 shadow-lg items-center justify-center`,
                  capturing ? tw`opacity-60` : null,
                ]}
                accessibilityLabel="Ambil Foto"
              >
                {capturing ? (
                  <ActivityIndicator size="small" color="#0055A5" />
                ) : (
                  <View style={tw`w-15 h-15 rounded-full bg-white border-2 border-gray-400`} />
                )}
              </TouchableOpacity>
            </View>
          </View>
        )}
      </SafeAreaView>
    </Modal>
  );
}
