import React, { useEffect, useRef, useState } from 'react';
import {
  Modal,
  View,
  Text,
  TouchableOpacity,
  TextInput,
  ActivityIndicator,
  ScrollView,
  Platform,
  Image,
} from 'react-native';
import tw from 'twrnc';
import * as Location from 'expo-location';
import { Ionicons, Feather } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import SosCameraModal from './SosCameraModal';
import { createSosWithAttachments } from '../utils/sosService';
import { reverseGeocodeCoords } from '../utils/geocodingHelper';
import {
  MAX_SOS_ATTACHMENTS,
  validateSosAttachment,
  formatFileSize,
} from '../utils/sosHelper';

export default function SosTriggerModal({ visible, onClose, onSuccess }) {
  const [description, setDescription] = useState('');
  const [gpsStatus, setGpsStatus] = useState('idle'); // idle | loading | ready | unavailable
  const [coords, setCoords] = useState(null);
  const [locationAddress, setLocationAddress] = useState(null);
  const [photos, setPhotos] = useState([]);
  const [cameraVisible, setCameraVisible] = useState(false);
  const [photoError, setPhotoError] = useState(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState(null);
  const [submitWarning, setSubmitWarning] = useState(null);
  const [createdSos, setCreatedSos] = useState(null);

  const isSubmittingRef = useRef(false);
  const isMountedRef = useRef(true);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (!visible) return;

    // Reset state modal saat dibuka
    setDescription('');
    setCoords(null);
    setLocationAddress(null);
    setPhotos([]);
    setCameraVisible(false);
    setPhotoError(null);
    setSubmitError(null);
    setSubmitWarning(null);
    setCreatedSos(null);
    setIsSubmitting(false);
    isSubmittingRef.current = false;

    let cancelled = false;

    const fetchLocationAsync = async () => {
      setGpsStatus('loading');
      try {
        const { status } = await Location.requestForegroundPermissionsAsync();
        if (cancelled || !isMountedRef.current) return;
        if (status !== 'granted') {
          setGpsStatus('unavailable');
          return;
        }

        const serviceEnabled = await Location.hasServicesEnabledAsync().catch(() => true);
        if (cancelled || !isMountedRef.current) return;
        if (!serviceEnabled) {
          setGpsStatus('unavailable');
          return;
        }

        let pos = await Location.getLastKnownPositionAsync({ maxAge: 60000 }).catch(() => null);
        if (!pos) {
          pos = await Promise.race([
            Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }),
            new Promise((_, reject) => setTimeout(() => reject(new Error('GPS timeout')), 6000)),
          ]);
        }

        if (cancelled || !isMountedRef.current) return;
        if (pos?.coords?.latitude != null && pos?.coords?.longitude != null) {
          const nextCoords = {
            latitude: pos.coords.latitude,
            longitude: pos.coords.longitude,
          };
          setCoords(nextCoords);
          setGpsStatus('ready');

          // Reverse geocoding opsional tanpa memblokir pengiriman SOS
          reverseGeocodeCoords(nextCoords.latitude, nextCoords.longitude)
            .then((geo) => {
              if (!cancelled && isMountedRef.current && geo?.isSuccess && geo?.address) {
                setLocationAddress(geo.address);
              }
            })
            .catch(() => {});
        } else {
          setGpsStatus('unavailable');
        }
      } catch (_) {
        if (!cancelled && isMountedRef.current) {
          setGpsStatus('unavailable');
        }
      }
    };

    fetchLocationAsync();

    return () => {
      cancelled = true;
    };
  }, [visible]);

  const handleTakePhoto = () => {
    if (photos.length >= MAX_SOS_ATTACHMENTS) {
      setPhotoError(`Maksimal ${MAX_SOS_ATTACHMENTS} foto lampiran.`);
      return;
    }
    setPhotoError(null);
    setCameraVisible(true);
  };

  const handleCameraCapture = (asset) => {
    const validation = validateSosAttachment(asset, photos.length);
    if (!validation.valid) {
      setPhotoError(validation.error);
      return;
    }
    setPhotos((prev) => [...prev, asset]);
    setPhotoError(null);
  };

  const handleRemovePhoto = (index) => {
    setPhotos((prev) => prev.filter((_, i) => i !== index));
    setPhotoError(null);
  };

  const handleConfirmSos = async () => {
    if (isSubmittingRef.current) return;
    isSubmittingRef.current = true;
    setIsSubmitting(true);
    setSubmitError(null);
    setSubmitWarning(null);

    try {
      const res = await createSosWithAttachments(
        {
          description,
          locationLat: coords?.latitude ?? null,
          locationLng: coords?.longitude ?? null,
          locationAddress: locationAddress ?? null,
        },
        photos
      );

      if (!isMountedRef.current) return;
      setCreatedSos(res?.sos || { sosNo: 'Terkirim' });
      if (res?.warning) {
        setSubmitWarning(res.warning);
      }
      if (typeof onSuccess === 'function') {
        onSuccess(res?.sos, res?.warning);
      }
    } catch (err) {
      if (!isMountedRef.current) return;
      setSubmitError(err?.message || 'Gagal mengirim laporan SOS. Silakan coba lagi.');
    } finally {
      isSubmittingRef.current = false;
      if (isMountedRef.current) {
        setIsSubmitting(false);
      }
    }
  };

  const handleClose = () => {
    if (isSubmitting) return;
    onClose?.();
  };

  const isMaxPhotos = photos.length >= MAX_SOS_ATTACHMENTS;

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={handleClose}
    >
      <View style={[tw`flex-1 justify-center items-center px-5`, { backgroundColor: 'rgba(15, 23, 42, 0.65)' }]}>
        <View style={[tw`w-full max-w-md bg-white rounded-[28px] overflow-hidden shadow-2xl`, Platform.OS === 'web' ? { maxHeight: '92%' } : { maxHeight: '90%' }]}>
          {/* Header Darurat */}
          <LinearGradient colors={['#ED1C24', '#991B1B']} style={tw`px-6 py-5 flex-row items-center justify-between`}>
            <View style={tw`flex-row items-center flex-1`}>
              <View style={tw`w-11 h-11 rounded-2xl bg-white/20 items-center justify-center mr-3`}>
                <Ionicons name={createdSos ? 'checkmark-circle' : 'warning'} size={24} color="#FFFFFF" />
              </View>
              <View style={tw`flex-1`}>
                <Text style={tw`text-red-100 text-[11px] font-bold uppercase tracking-widest`}>
                  Panggilan Darurat
                </Text>
                <Text style={tw`text-white text-xl font-black tracking-tight`}>
                  {createdSos ? 'SOS Terkirim' : 'Kirim SOS'}
                </Text>
              </View>
            </View>
            {!isSubmitting && (
              <TouchableOpacity onPress={handleClose} style={tw`w-9 h-9 rounded-full bg-white/15 items-center justify-center`}>
                <Feather name="x" size={20} color="#FFFFFF" />
              </TouchableOpacity>
            )}
          </LinearGradient>

          <ScrollView contentContainerStyle={tw`p-6`} keyboardShouldPersistTaps="handled">
            {createdSos ? (
              <View style={tw`items-center py-2`}>
                <View style={tw`w-16 h-16 rounded-full bg-green-100 items-center justify-center mb-4`}>
                  <Ionicons name="checkmark-circle" size={40} color="#00A651" />
                </View>
                <Text style={tw`text-gray-900 font-black text-lg text-center mb-2`}>
                  Laporan SOS Berhasil Terkirim
                </Text>
                {createdSos.sosNo && (
                  <View style={tw`bg-gray-100 px-4 py-1.5 rounded-full mb-3`}>
                    <Text style={tw`text-gray-800 font-bold text-xs`}>{createdSos.sosNo}</Text>
                  </View>
                )}
                {submitWarning ? (
                  <View style={tw`bg-amber-50 border border-amber-200 rounded-xl p-3 mb-4 w-full`}>
                    <Text style={tw`text-amber-800 text-xs font-semibold leading-5 text-center`}>
                      {submitWarning}
                    </Text>
                  </View>
                ) : (
                  <Text style={tw`text-gray-600 text-sm text-center leading-5 mb-6`}>
                    Notifikasi darurat telah diteruskan kepada Pengawas, Admin, dan Super Admin untuk segera ditindaklanjuti.
                  </Text>
                )}
                <TouchableOpacity
                  onPress={handleClose}
                  style={tw`w-full bg-[#0055A5] py-3.5 rounded-2xl items-center`}
                >
                  <Text style={tw`text-white font-bold text-base`}>Tutup</Text>
                </TouchableOpacity>
              </View>
            ) : (
              <>
                {/* Peringatan Penerima */}
                <View style={tw`bg-red-50 border border-red-200 rounded-2xl p-4 mb-4 flex-row items-start`}>
                  <Ionicons name="notifications" size={20} color="#ED1C24" style={tw`mr-3 mt-0.5`} />
                  <Text style={tw`flex-1 text-red-900 text-xs font-semibold leading-5`}>
                    Laporan SOS ini akan langsung diteruskan kepada Pengawas, Admin, dan Super Admin beserta data handover/kendaraan aktif Anda (jika ada).
                  </Text>
                </View>

                {/* Status GPS */}
                <View style={tw`bg-slate-50 border border-slate-200 rounded-2xl p-3.5 mb-4 flex-row items-center`}>
                  {gpsStatus === 'loading' ? (
                    <>
                      <ActivityIndicator size="small" color="#0055A5" style={tw`mr-3`} />
                      <Text style={tw`flex-1 text-slate-600 text-xs font-semibold`}>
                        Mengambil lokasi GPS...
                      </Text>
                    </>
                  ) : gpsStatus === 'ready' && coords ? (
                    <>
                      <Ionicons name="location" size={18} color="#00A651" style={tw`mr-3`} />
                      <View style={tw`flex-1`}>
                        <Text style={tw`text-emerald-800 text-xs font-bold`}>Lokasi GPS Siap</Text>
                        <Text style={tw`text-slate-600 text-[11px] mt-0.5`} numberOfLines={2}>
                          {locationAddress || `${coords.latitude.toFixed(5)}, ${coords.longitude.toFixed(5)}`}
                        </Text>
                      </View>
                    </>
                  ) : (
                    <>
                      <Ionicons name="location-outline" size={18} color="#D97706" style={tw`mr-3`} />
                      <Text style={tw`flex-1 text-amber-800 text-xs font-semibold`}>
                        Lokasi GPS tidak tersedia — SOS tetap dapat dikirim tanpa GPS.
                      </Text>
                    </>
                  )}
                </View>

                {/* Input Deskripsi Opsional */}
                <Text style={tw`text-gray-700 text-xs font-bold uppercase tracking-wider mb-2`}>
                  Deskripsi Kejadian (Opsional)
                </Text>
                <TextInput
                  value={description}
                  onChangeText={setDescription}
                  placeholder="Contoh: Ban pecah di KM 12, mogok, atau kondisi darurat lainnya..."
                  placeholderTextColor="#9CA3AF"
                  multiline
                  numberOfLines={3}
                  maxLength={1000}
                  editable={!isSubmitting}
                  style={[
                    tw`border border-gray-300 rounded-2xl px-4 py-3 text-gray-900 text-sm bg-white mb-4`,
                    { minHeight: 76, textAlignVertical: 'top' },
                  ]}
                />

                {/* LAMPIRAN FOTO KONDISI DARURAT */}
                <View style={tw`mb-4`}>
                  <View style={tw`flex-row items-center justify-between mb-1.5`}>
                    <Text style={tw`text-gray-800 text-xs font-bold uppercase tracking-wider`}>
                      Lampiran Foto Kondisi Darurat
                    </Text>
                    <View style={tw`bg-gray-100 px-2.5 py-0.5 rounded-full`}>
                      <Text style={tw`text-gray-600 font-bold text-[11px]`}>
                        {photos.length}/{MAX_SOS_ATTACHMENTS}
                      </Text>
                    </View>
                  </View>
                  <Text style={tw`text-gray-500 text-xs leading-4 mb-3`}>
                    Tambahkan foto langsung dari kamera untuk membantu petugas memahami kondisi darurat yang Anda alami.
                  </Text>

                  {/* Tombol Ambil Foto (Khusus Kamera Langsung, Tanpa Galeri) */}
                  <View style={tw`mb-3`}>
                    <TouchableOpacity
                      onPress={handleTakePhoto}
                      disabled={isSubmitting || isMaxPhotos}
                      style={[
                        tw`w-full py-3 px-4 rounded-xl border border-blue-200 bg-blue-50/60 flex-row items-center justify-center`,
                        (isSubmitting || isMaxPhotos) ? tw`opacity-50` : null,
                      ]}
                    >
                      <Ionicons name="camera" size={18} color="#0055A5" style={tw`mr-2`} />
                      <Text style={tw`text-[#0055A5] font-bold text-xs`}>
                        {isMaxPhotos ? 'Kuota Foto Penuh (3/3)' : 'Ambil Foto (Kamera)'}
                      </Text>
                    </TouchableOpacity>
                  </View>

                  {/* Error Foto */}
                  {photoError && (
                    <View style={tw`bg-red-50 border border-red-200 rounded-xl p-2.5 mb-2.5 flex-row items-center`}>
                      <Ionicons name="alert-circle" size={16} color="#DC2626" style={tw`mr-2`} />
                      <Text style={tw`flex-1 text-red-700 text-xs font-medium`}>{photoError}</Text>
                    </View>
                  )}

                  {/* Preview Thumbnail Strip */}
                  {photos.length > 0 && (
                    <View style={tw`flex-row gap-2.5 flex-wrap`}>
                      {photos.map((item, index) => (
                        <View
                          key={item.uri || String(index)}
                          style={tw`relative w-20 h-20 rounded-2xl overflow-hidden border border-gray-200 bg-gray-100 shadow-sm`}
                        >
                          <Image
                            source={{ uri: item.uri }}
                            style={tw`w-full h-full`}
                            resizeMode="cover"
                          />
                          {!isSubmitting && (
                            <TouchableOpacity
                              onPress={() => handleRemovePhoto(index)}
                              style={tw`absolute top-1 right-1 w-6 h-6 rounded-full bg-black/60 items-center justify-center`}
                              accessibilityLabel="Hapus foto"
                            >
                              <Ionicons name="close" size={14} color="#FFFFFF" />
                            </TouchableOpacity>
                          )}
                          {item.fileSize != null && (
                            <View style={tw`absolute bottom-0 inset-x-0 bg-black/50 py-0.5 items-center`}>
                              <Text style={tw`text-white text-[9px] font-semibold`}>
                                {formatFileSize(item.fileSize)}
                              </Text>
                            </View>
                          )}
                        </View>
                      ))}
                    </View>
                  )}
                </View>

                {/* Error Alert jika submit gagal */}
                {submitError && (
                  <View style={tw`bg-red-50 border border-red-300 rounded-2xl p-3.5 mb-4 flex-row items-start`}>
                    <Ionicons name="alert-circle" size={18} color="#DC2626" style={tw`mr-2.5 mt-0.5`} />
                    <Text style={tw`flex-1 text-red-700 text-xs font-semibold leading-4`}>
                      {submitError}
                    </Text>
                  </View>
                )}

                {/* Tombol Aksi */}
                <View style={tw`flex-row justify-between mt-1`}>
                  <TouchableOpacity
                    onPress={handleClose}
                    disabled={isSubmitting}
                    style={[
                      tw`flex-1 mr-2 py-3.5 rounded-2xl bg-gray-100 items-center justify-center`,
                      isSubmitting ? { opacity: 0.5 } : null,
                    ]}
                  >
                    <Text style={tw`text-gray-700 font-bold text-sm`}>Batal</Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    onPress={handleConfirmSos}
                    disabled={isSubmitting}
                    style={[
                      tw`flex-1 ml-2 py-3.5 rounded-2xl bg-[#ED1C24] items-center justify-center flex-row shadow-md`,
                      isSubmitting ? { opacity: 0.75 } : null,
                    ]}
                  >
                    {isSubmitting ? (
                      <>
                        <ActivityIndicator size="small" color="#FFFFFF" style={tw`mr-2`} />
                        <Text style={tw`text-white font-bold text-sm`}>Mengirim...</Text>
                      </>
                    ) : (
                      <>
                        <Ionicons name="send" size={16} color="#FFFFFF" style={tw`mr-2`} />
                        <Text style={tw`text-white font-bold text-sm`}>
                          {submitError ? 'Coba Lagi' : 'Kirim SOS'}
                        </Text>
                      </>
                    )}
                  </TouchableOpacity>
                </View>
              </>
            )}
          </ScrollView>
        </View>
      </View>

      <SosCameraModal
        visible={cameraVisible}
        onClose={() => setCameraVisible(false)}
        onCapture={handleCameraCapture}
        photoCount={photos.length}
        maxPhotos={MAX_SOS_ATTACHMENTS}
        coords={coords}
        locationAddress={locationAddress}
      />
    </Modal>
  );
}
