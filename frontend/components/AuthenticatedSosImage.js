import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  View,
  Image,
  ActivityIndicator,
  TouchableOpacity,
  Text,
  Platform,
} from 'react-native';
import tw from 'twrnc';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as FileSystem from 'expo-file-system';
import { Ionicons } from '@expo/vector-icons';
import { API_URL } from '../config';
import { buildSosAttachmentFileUrl } from '../utils/sosHelper';

/**
 * Komponen rendering foto SOS terotentikasi.
 * TIDAK PERNAH mengirim JWT token di query parameter (?token=).
 * - Web: Menggunakan fetch dengan Authorization Bearer header, URL.createObjectURL, dan URL.revokeObjectURL saat unmount.
 * - Mobile (Android/iOS): Menggunakan FileSystem.downloadAsync dengan header Authorization Bearer ke direktori cache lokal.
 */
export default function AuthenticatedSosImage({
  sosId,
  attachmentId,
  variant = 'thumb', // 'thumb' | 'full'
  style,
  imageStyle,
  resizeMode = 'cover',
  onPress,
  fallbackText,
}) {
  const [imageUri, setImageUri] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const isMountedRef = useRef(true);
  const activeBlobUrlRef = useRef(null);
  const requestSeqRef = useRef(0);

  const revokeActiveBlobUrl = useCallback(() => {
    if (activeBlobUrlRef.current && Platform.OS === 'web' && typeof URL !== 'undefined') {
      try {
        URL.revokeObjectURL(activeBlobUrlRef.current);
      } catch (_) {}
      activeBlobUrlRef.current = null;
    }
  }, []);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      revokeActiveBlobUrl();
    };
  }, [revokeActiveBlobUrl]);

  const loadImage = useCallback(async () => {
    const seq = ++requestSeqRef.current;

    if (!sosId || !attachmentId) {
      setError('Parameter foto tidak lengkap');
      setLoading(false);
      return;
    }

    setLoading(true);
    setError(null);
    setImageUri(null);
    revokeActiveBlobUrl();

    try {
      const token = await AsyncStorage.getItem('token');
      if (!token) {
        throw new Error('Sesi tidak ditemukan');
      }

      const downloadUrl = buildSosAttachmentFileUrl(API_URL, sosId, attachmentId, variant);
      if (!downloadUrl) {
        throw new Error('URL lampiran tidak valid');
      }

      if (Platform.OS === 'web') {
        const response = await fetch(downloadUrl, {
          method: 'GET',
          headers: {
            Authorization: `Bearer ${token}`,
          },
        });

        if (!response.ok) {
          throw new Error(`Gagal memuat gambar (${response.status})`);
        }

        const blob = await response.blob();
        const objectUrl = URL.createObjectURL(blob);

        if (!isMountedRef.current || requestSeqRef.current !== seq) {
          try {
            URL.revokeObjectURL(objectUrl);
          } catch (_) {}
          return;
        }

        activeBlobUrlRef.current = objectUrl;
        setImageUri(objectUrl);
        setLoading(false);
      } else {
        // Native Android / iOS menggunakan FileSystem cache
        const baseCacheDir = FileSystem.cacheDirectory || FileSystem.documentDirectory;
        if (!baseCacheDir) {
          throw new Error('Direktori cache perangkat tidak tersedia');
        }

        const cacheDir = `${baseCacheDir}sos_attachments/`;
        if (FileSystem.getInfoAsync) {
          const dirInfo = await FileSystem.getInfoAsync(cacheDir).catch(() => ({ exists: false }));
          if (!dirInfo.exists && FileSystem.makeDirectoryAsync) {
            await FileSystem.makeDirectoryAsync(cacheDir, { intermediates: true }).catch(() => {});
          }
        }

        const safeSosId = String(sosId).replace(/[^a-zA-Z0-9_-]/g, '');
        const safeAttId = String(attachmentId).replace(/[^a-zA-Z0-9_-]/g, '');
        const safeVariant = variant === 'full' ? 'full' : 'thumb';
        const localUri = `${cacheDir}sos_${safeSosId}_${safeAttId}_${safeVariant}.webp`;

        let exists = false;
        if (FileSystem.getInfoAsync) {
          const fileInfo = await FileSystem.getInfoAsync(localUri).catch(() => ({ exists: false }));
          exists = Boolean(fileInfo.exists && (fileInfo.size == null || fileInfo.size > 0));
        }

        if (!exists && FileSystem.downloadAsync) {
          const downloadRes = await FileSystem.downloadAsync(downloadUrl, localUri, {
            headers: {
              Authorization: `Bearer ${token}`,
            },
          });

          if (downloadRes.status >= 400) {
            if (FileSystem.deleteAsync) {
              await FileSystem.deleteAsync(localUri, { idempotent: true }).catch(() => {});
            }
            throw new Error(`Unduhan gagal (${downloadRes.status})`);
          }
        }

        if (!isMountedRef.current || requestSeqRef.current !== seq) return;
        setImageUri(localUri);
        setLoading(false);
      }
    } catch (err) {
      if (!isMountedRef.current || requestSeqRef.current !== seq) return;
      setError(err?.message || 'Gagal memuat foto');
      setLoading(false);
    }
  }, [sosId, attachmentId, variant, revokeActiveBlobUrl]);

  useEffect(() => {
    loadImage();
  }, [loadImage]);

  const content = (
    <View
      style={[
        tw`bg-gray-100 overflow-hidden items-center justify-center`,
        style,
      ]}
    >
      {loading && (
        <View style={tw`items-center justify-center p-2`}>
          <ActivityIndicator size="small" color="#ED1C24" />
        </View>
      )}

      {!loading && error && (
        <TouchableOpacity
          onPress={loadImage}
          activeOpacity={0.7}
          style={tw`items-center justify-center p-2`}
        >
          <Ionicons name="image-outline" size={20} color="#9CA3AF" />
          <Text style={tw`text-[10px] text-gray-500 mt-1 text-center font-medium`}>
            {fallbackText || 'Muat ulang'}
          </Text>
        </TouchableOpacity>
      )}

      {!loading && !error && imageUri && (
        <Image
          source={{ uri: imageUri }}
          style={[tw`w-full h-full`, imageStyle]}
          resizeMode={resizeMode}
        />
      )}
    </View>
  );

  if (onPress) {
    return (
      <TouchableOpacity onPress={onPress} activeOpacity={0.85}>
        {content}
      </TouchableOpacity>
    );
  }

  return content;
}
