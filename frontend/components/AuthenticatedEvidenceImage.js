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
import * as FileSystem from 'expo-file-system/legacy';
import { Ionicons } from '@expo/vector-icons';
import { API_URL } from '../config';
import { buildEvidenceFileUrl } from '../utils/diisHelper';

/**
 * Komponen rendering foto bukti inspeksi DIIS secara terotentikasi.
 * Selalu menggunakan Authorization Bearer header (tidak pernah ?token= di URL).
 */
export default function AuthenticatedEvidenceImage({
  evidenceId,
  variant = 'thumb', // 'thumb' | 'preview' | 'original'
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

    if (!evidenceId) {
      setError('ID bukti tidak ditemukan');
      setLoading(false);
      return;
    }

    setLoading(true);
    setError(null);
    setImageUri(null);
    revokeActiveBlobUrl();

    try {
      const token = await AsyncStorage.getItem('token');
      if (!token) throw new Error('Sesi tidak ditemukan');

      const downloadUrl = buildEvidenceFileUrl(API_URL, evidenceId, variant);
      if (!downloadUrl) throw new Error('URL bukti tidak valid');

      if (Platform.OS === 'web') {
        const response = await fetch(downloadUrl, {
          method: 'GET',
          headers: { Authorization: `Bearer ${token}` },
        });
        if (!response.ok) throw new Error(`Gagal memuat (${response.status})`);
        const blob = await response.blob();
        const objectUrl = URL.createObjectURL(blob);
        if (!isMountedRef.current || requestSeqRef.current !== seq) {
          try { URL.revokeObjectURL(objectUrl); } catch (_) {}
          return;
        }
        activeBlobUrlRef.current = objectUrl;
        setImageUri(objectUrl);
        setLoading(false);
      } else {
        const baseDir = FileSystem.cacheDirectory || FileSystem.documentDirectory;
        if (!baseDir) throw new Error('Cache perangkat tidak tersedia');
        const cacheDir = `${baseDir}diis_evidences/`;
        const dirInfo = await FileSystem.getInfoAsync(cacheDir).catch(() => ({ exists: false }));
        if (!dirInfo.exists) {
          await FileSystem.makeDirectoryAsync(cacheDir, { intermediates: true }).catch(() => {});
        }
        const safeId = String(evidenceId).replace(/[^a-zA-Z0-9_-]/g, '');
        const safeVar = ['original', 'preview', 'thumb'].includes(variant) ? variant : 'thumb';
        const localUri = `${cacheDir}ev_${safeId}_${safeVar}.img`;

        const fileInfo = await FileSystem.getInfoAsync(localUri).catch(() => ({ exists: false }));
        const exists = Boolean(fileInfo.exists && (fileInfo.size == null || fileInfo.size > 0));

        if (!exists) {
          const dlRes = await FileSystem.downloadAsync(downloadUrl, localUri, {
            headers: { Authorization: `Bearer ${token}` },
          });
          if (dlRes.status >= 400) {
            await FileSystem.deleteAsync(localUri, { idempotent: true }).catch(() => {});
            throw new Error(`Unduhan gagal (${dlRes.status})`);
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
  }, [evidenceId, variant, revokeActiveBlobUrl]);

  useEffect(() => {
    loadImage();
  }, [loadImage]);

  const content = (
    <View style={[tw`bg-gray-100 overflow-hidden items-center justify-center`, style]}>
      {loading && <ActivityIndicator size="small" color="#0055A5" />}
      {!loading && error && (
        <TouchableOpacity onPress={loadImage} style={tw`items-center justify-center p-2`}>
          <Ionicons name="image-outline" size={20} color="#9CA3AF" />
          <Text style={tw`text-[10px] text-gray-500 mt-1 text-center`}>
            {fallbackText || 'Muat ulang'}
          </Text>
        </TouchableOpacity>
      )}
      {!loading && !error && imageUri && (
        <Image source={{ uri: imageUri }} style={[tw`w-full h-full`, imageStyle]} resizeMode={resizeMode} />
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
